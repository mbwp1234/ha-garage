"""The panel is plain JS with no test runner here, so these read its source: a feature that is
written but never wired (no click handler, no sheet branch) is the failure they catch."""
import json
import re
from pathlib import Path

ROOT = Path(__file__).parents[1] / "custom_components" / "garage"
JS = (ROOT / "frontend" / "garage-panel.js").read_text()
INIT = (ROOT / "__init__.py").read_text()


def test_vehicle_switcher_is_drawn_and_handled():
    assert "this._tabs(d)" in JS and "_tabs(d) {" in JS
    assert "a === 'veh'" in JS and "this._entry = id" in JS
    assert '"summary": {k: r.summary.get(k, 0) for k in ("over", "soon", "nolog")}' in INIT


def test_typed_mileage_is_wired_end_to_end():
    assert "a === 'odo'" in JS and "a === 'odosave'" in JS
    assert "s.kind === 'odo' ? this._odoSheet()" in JS
    assert "type: 'garage/set_odometer'" in JS
    assert '"garage/set_odometer"' in INIT and "register_command(hass, ws_odometer)" in INIT


def test_picture_tile_follows_the_theme():
    rule = re.search(r"'\.garage\{[^']*\}'", JS).group(0)
    assert "var(--imgbg)" in rule and "#0B0F16" not in rule
    assert JS.count("--imgbg:") == 2      # one per theme


def test_month_limits_are_shown_where_intervals_are():
    assert JS.count("st.months ?") >= 2


def test_new_vehicle_hero_never_says_all_good():
    assert "never logged" in JS and "var fresh0 =" in JS


def test_every_label_fits_the_list_column():
    # "Rear diff ch…": a truncated label is a missing label. The Tacoma's longest short is 12.
    for f in (ROOT / "schedules").glob("*.json"):
        for it in json.loads(f.read_text())["items"]:
            assert len(it["short"]) <= 12, (f.name, it["short"])


def test_dashboard_deep_link_switches_vehicle_on_navigation():
    assert "window.addEventListener('location-changed', this._onNav)" in JS
    assert "removeEventListener('location-changed', this._onNav)" in JS
    assert "_fromUrl() {" in JS and JS.count("._fromUrl()") >= 2


def test_header_renders_before_any_data():
    """HA sets `narrow` before garage/get answers, so the header (and its tabs) renders with
    no data. v0.7.0-0.7.1 read d.vehicles off null there and the panel never opened."""
    body = JS.split("_tabs(d) {")[1].split("\n  }\n")[0]
    assert "(d && d.vehicles)" in body and "d && d.vehicle && d.vehicle.entry_id" in body


def test_harness_sets_hass_before_narrow_like_home_assistant():
    shoot = (ROOT.parents[1] / "dev" / "shoot.py").read_text()
    assert "el.hass = hass; el.narrow = __NARROW__;" in shoot


def test_map_groups_visits_by_due_distance_not_pixels():
    """v0.7: stops were buckets 9% of the strip wide (~5k mi), so "Next stop 85.7k - 92.0k"
    sold ten months of driving as one visit. Visits are now grouped by due distance."""
    body = JS.split("  _road(v) {")[1].split("\n  _list(v) {")[0]
    assert "i.due_at - last.at <= 1000 && days <= 30" in body
    assert "'Next visits'" in body and "<b>Next known</b>" in body
    assert "mi/day" not in body            # the Pace tile owns pace
    assert 'class="nologrow"' not in body  # the list owns never-logged


def test_never_logged_folds_and_toggles():
    assert "data-act=\"nolog\"" in JS and "a === 'nolog'" in JS
    assert "this._showNolog = false" in JS


def test_hero_does_not_repeat_the_list():
    body = JS.split("  _hero(v) {")[1].split("\n  _layoutPills() {")[0]
    branch = body.split("} else if (s.over || s.soon) {")[1].split("} else if (fresh0) {")[0]
    assert "chips = [];" in branch


def test_dark_theme_asks_for_the_night_picture_and_refetches_on_a_flip():
    assert "'?night=1'" in JS and "this._imgFor = key" in JS
    assert "this.toggleAttribute('dark', dark); if (!first) this._loadImage();" in JS
    # the server falls back to the day picture when a vehicle has no night one
    assert 'NIGHT_NAMES + IMAGE_NAMES) if request.query.get("night") == "1" else IMAGE_NAMES' in INIT


def test_tires_are_drawn_opened_and_repaired_end_to_end():
    assert "this._hero(v) + this._tiresCard(v)" in JS
    assert "s.kind === 'tire' ? this._tireSheet(s)" in JS
    assert "type: 'garage/tire_repaired'" in JS
    assert '"garage/tire_repaired"' in INIT and "register_command(hass, ws_tire_repaired)" in INIT
    assert '"tires": rt.tire_summary()' in INIT
    # phone order: the tires card sits right under the picture
    # v0.21.0: the overdue list sits between the hero and the tires
    assert ".hero{order:1}.list.lead{order:2}.tires{order:3}" in JS
    # live stats before the service map: read every visit, the map maybe monthly
    assert "#tiles{order:4}.roadcard{order:5}" in JS
    assert "this._tiresCard(v) + this._tiles() + this._road(v)" in JS


def test_tires_card_is_four_corner_tiles():
    """v0.13: a tile per corner, laid out like the truck, the wheel sagging with its pressure."""
    card = JS.split("  _tiresCard(v) {")[1].split("\n  _tireSheet(")[0]
    assert "tile('fl') + tile('fr') + tile('rl') + tile('rr')" in card
    # every tile is tappable when the tires report, and opens that tire's sheet
    assert 'data-act="tire" data-pos="\' + p + \'"' in card
    glyph = JS.split("  _tireSvg(psi, placard, w, street) {")[1].split("\n  _tireState(")[0]
    # round at the placard, pancaked at half of it
    assert "(placard - psi) / (placard * 0.5)" in glyph
    # the TRD wheel rides the sagging axle; a car gets street tread
    assert "TRD_WHEEL" in glyph and "c.body === 'car'" in card
    # no reading is a hatched outline and a dash, never a zero
    assert 'fill="url(#gth)"' in glyph and '<span class="psi miss">—</span>' in card
    # the old top-down truck is gone
    assert "_tireBody" not in JS and ".tires .tgrid" not in JS


def test_every_tile_opens_a_sheet():
    """v0.9: tiles painted a value and nothing bound a tap, so Fuel or Battery opened nothing."""
    tt = re.search(r"var TT = \{(.*?)\};", JS, re.S).group(1)
    kinds = set(re.findall(r"(\w+): \['", tt))
    drawn = set(re.findall(r"t\.kind === '(\w+)'", JS.split("  _tile(t) {")[1].split("\n  _arc(")[0]))
    assert drawn <= kinds, drawn - kinds
    for k in kinds:
        assert f"  _ts_{k}(t, s) {{" in JS, k
    assert "data-act=\"tile\" data-i=\"' + i + '\"" in JS and "a === 'tile'" in JS
    assert "s.kind === 'tile' ? this._tileSheet(s)" in JS
    assert "a === 'trange'" in JS and "a === 'moreinfo'" in JS and "'hass-more-info'" in JS


def test_charts_can_be_scrubbed_and_the_binding_is_called():
    assert "  _bindScrub() {" in JS and "this._bindScrub();" in JS
    assert JS.count("this._scrubPts = ") >= 3


def test_every_history_call_sends_end_time():
    for chunk in JS.split("'history/period/'")[1:]:
        assert "end_time=" in chunk.split(";")[0], chunk[:120]


def test_related_items_name_real_schedule_ids():
    ids = {it["id"] for f in (ROOT / "schedules").glob("*.json") for it in json.loads(f.read_text())["items"]}
    for call in re.findall(r"this\._rel\(([^)]*)\)", JS):
        named = re.findall(r"'(\w+)'", call)
        if named:
            assert ids & set(named), call


def test_rest_never_draws_a_charging_voltage():
    assert JS.count("x.v < 13.0") >= 3     # tile sparkline, battery sheet, parked row


def test_hours_vehicle_page_is_wired():
    # Each piece written AND called from the render, not just defined.
    for fn in ("_hhero(v) {", "_season(v) {", "_hlist(v) {", "_hItemBody(st, sc, v, n) {"):
        assert fn in JS
    assert "this._hhero(v) + this._season(v)" in JS and "this._hlist(v) + this._logCard" in JS
    assert "if (UNIT === 'h') return html + this._hItemBody(st, sc, v, n);" in JS
    assert "UNIT = (v.schedule && v.schedule.unit) || 'mi';" in JS
    assert JS.count("UNIT === 'h'") >= 8


def test_receipts_are_wired_end_to_end():
    assert "s.kind === 'receipt' ? this._receiptSheet(s)" in JS
    assert "a === 'receipt'" in JS and "a === 'ropen'" in JS
    assert "t.dataset.rfor) self._uploadReceipt(t)" in JS            # the file input's change event
    assert "'/api/garage/' + v.entry_id + '/receipt', { method: 'POST'" in JS
    assert "this._rslot(e.id)" in JS and "rcs[e.id]" in JS              # entry sheet + log row mark
    assert '"receipts": receipts' in INIT
    assert "register_view(GarageReceiptView())" in INIT and "register_view(GarageReceiptUploadView())" in INIT
    assert 'url = "/api/garage/{entry_id}/receipt/{name}"' in INIT and 'url = "/api/garage/{entry_id}/receipt"' in INIT


def test_receipt_close_returns_to_its_entry():
    assert "(this._sheet.kind === 'receipt' || this._sheet.kind === 'day') && this._sheet.back) { this._open(this._sheet.back)" in JS


def test_home_orb_goes_back_to_skylight_on_a_phone():
    assert '<button class="homeorb" data-act="home" hidden>' in JS
    assert "querySelector('.homeorb').hidden = !this._narrow" in JS  # phone only, bottom left
    assert "if (a === 'home') {" in JS and "window.PurdyHouseDrawer.home() : '/skylight-phone'" in JS
    assert "new Event('location-changed'" in JS


def test_catch_up_rows_do_not_inherit_the_button_height():
    # .cu is both the 44px "Catch up" button and a catch-up sheet row: the row clipped its own text.
    assert "'.cus .cu{height:auto;" in JS


def test_menu_button_shows_when_the_sidebar_is_always_hidden():
    assert "_menuShown() { return !!this._narrow || !!(this._hass && this._hass.dockedSidebar === 'always_hidden'); }" in JS
    assert "(this._menuShown() ? '<button class=\"iconbtn\" data-act=\"menu\"" in JS
    assert "if (sbh !== this._sbHidden) { this._sbHidden = sbh; this._render(); return; }" in JS


def test_menu_opens_the_house_drawer_on_a_desk():
    """0.19.0: wide, the menu opens the house drawer; HA's sidebar is its last row and its fallback."""
    assert "/* house-drawer v1 BEGIN" in JS and "/* house-drawer v1 END */" in JS
    assert "if (!this._narrow && window.PurdyHouseDrawer && window.PurdyHouseDrawer.open({ hass: this._hass, onHA: ha })) return;" in JS


def test_unread_tiles_fold_into_one_chip_row():
    """v0.21.0: a tile with no reading is hidden and named in #deadtiles."""
    assert 'data-miss="\' + esc(label) + \'"' in JS
    assert "el.hidden = !!m;" in JS
    assert '<div class="deadrow" id="deadtiles" hidden></div>' in JS
    assert "row.hidden = !dead.length;" in JS
    assert "(lead ? ' lead' : '')" in JS


def test_a_car_is_not_drawn_as_the_truck():
    """v0.24: the Kona wore the Tacoma's TRD wheel, A/T sidewall and pickup glyph."""
    glyph = JS.split("  _tireSvg(psi, placard, w, street) {")[1].split("\n  _tireState(")[0]
    # the car's own wheel, scaled into a low-profile tire, sagging half as far so a flat
    # never pushes the bigger wheel through the ground line
    assert "(street ? CAR_WHEEL : TRD_WHEEL)" in glyph and "scale(1.3)" in glyph
    assert "cy = 37 + (street ? 5 : 10) * d" in glyph and "R - gr - (street ? 2.4 : 5.6)" in glyph
    # the map's "now" marker and the no-picture fallback follow the body, never I.truck outright
    assert "' + I.truck + '" not in JS and JS.count("this._glyph()") == 3
    assert "c.body === 'car' ? I.car : I.truck" in JS
    # sentences a car can reach name a car
    for s in ("after the truck has", "when the truck has", "'truck not reporting'", "'Truck’s reminder'", "The truck’s reminder"):
        assert s not in JS, s


def test_day_fuel_prefers_airflow_over_the_gauge():
    # 2026-12: the gauge-difference day mpg read 10-46 on identical commutes.
    assert "function dayGal(d)" in JS and "function dayMpg(d)" in JS
    assert "day.mpg.toFixed" not in JS and "day.gal.toFixed" not in JS
    assert "return a + x.gal;" not in JS          # weekly use goes through dayGal too
    # run the helpers on a real day's numbers
    import subprocess
    src = JS[JS.index("function dayGal(d)"):JS.index("return d ? d.mpg : null;\n}") + len("return d ? d.mpg : null;\n}")]
    out = subprocess.run(["node", "-e", src + """
      var maf = {gal: 0.7, mpg: 42.0, gal_maf: 1.533, mi_maf: 27.7};
      var old = {gal: 2.0, mpg: 16.5, gal_maf: null, mi_maf: 0};
      console.log(JSON.stringify([dayGal(maf), +dayMpg(maf).toFixed(1), dayGal(old), dayMpg(old)]));"""],
        capture_output=True, text=True, check=True).stdout
    assert json.loads(out) == [1.533, 18.1, 2.0, 16.5]


def test_driving_is_asked_for_drawn_and_refreshed():
    load = JS.split("  async _load() {")[1].split("\n  }\n")[0]
    assert "this._loadMotion();" in load
    body = JS.split("  async _loadMotion() {")[1].split("\n  }\n")[0]
    assert "type: 'garage/motion'" in body and "this._paintTiles();" in body and "this._renderSheet(true)" in body
    # the score is not a zero while it loads, nor when there is nothing to score
    tile = JS.split("if (t.kind === 'driving') {")[1].split("if (t.kind === 'fuel')")[0]
    assert "mo === undefined" in tile and "mr.smooth == null" in tile
    day = JS.split("  _daySheet(s) {")[1].split("\n  }\n")[0]
    assert "z.a < x.b && z.b > x.a" in day and "q.smooth" in day
    # Left out on purpose: no launch times and no bumps on the page
    sheet = JS.split("  _ts_driving(t, s) {")[1].split("\n  }\n")[0]
    assert "launch" not in sheet and "bump" not in sheet


def test_parked_time_survives_a_restart():
    # last_updated is re-stamped by every restart; the integration's own date is not
    head = JS.split("var live = this._running();")[1].split("var html = head;")[0]
    assert head.index("v.odometer_as_of") < head.index("src.last_updated")
