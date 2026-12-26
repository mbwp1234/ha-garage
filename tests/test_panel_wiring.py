"""The panel is plain JS with no test runner here, so these read its source: a feature that is
written but never wired (no click handler, no sheet branch) is the failure they catch."""
import json
import re
from pathlib import Path

ROOT = Path(__file__).parents[1] / "custom_components" / "garage"
JS = (ROOT / "frontend" / "garage-panel.js").read_text()
INIT = (ROOT / "__init__.py").read_text()


def test_vehicle_switcher_is_drawn_and_handled():
    assert "  _houseBar() {" in JS and "  _veh(id) {" in JS and "this._entry = id" in JS
    assert '"summary": {k: r.summary.get(k, 0) for k in ("over", "soon", "nolog")}' in INIT
    assert '"unit": r.schedule.get("unit", "mi")' in INIT


def test_typed_mileage_is_wired_end_to_end():
    assert "a === 'odo'" in JS and "a === 'odosave'" in JS
    assert "s.kind === 'odo' ? this._odoSheet()" in JS
    assert "type: 'garage/set_odometer'" in JS
    assert '"garage/set_odometer"' in INIT and "register_command(hass, ws_odometer)" in INIT


def test_picture_tile_follows_the_theme():
    rule = re.search(r"'\.sk-veh\{[^']*\}", JS).group(0)
    assert "var(--imgbg)" in rule and "#0B0F16" not in rule
    assert JS.count("--imgbg:") == 2      # one per theme


def test_month_limits_are_shown_where_intervals_are():
    assert JS.count("st.months ?") >= 2


def test_new_vehicle_hero_never_says_all_good():
    hero = JS.split("  _hero(v) {")[1].split("\n  }\n")[0]
    assert "this._fresh0() || !lead" in hero and "never logged" in hero and "Catch up" in hero
    assert "All good" not in hero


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
    body = JS.split("_houseBar() {")[1].split("\n  }\n")[0]
    assert "(d && d.vehicles)" in body and "d && d.vehicle && d.vehicle.entry_id" in body


def test_harness_sets_hass_before_narrow_like_home_assistant():
    shoot = (ROOT.parents[1] / "dev" / "shoot.py").read_text()
    assert "el.hass = hass; el.narrow = __NARROW__;" in shoot


def test_map_groups_visits_by_due_distance_not_pixels():
    """v0.7: stops were buckets 9% of the strip wide (~5k mi), so "Next stop 85.7k - 92.0k"
    sold ten months of driving as one visit. Visits are grouped by due distance."""
    assert "i.due_at - last.at <= 1000 && days <= 30" in JS
    # the road and the service list draw the same visits, so they can never disagree
    for f in ("  _road(v) {", "  _serviceBody(s, inline) {"):
        body = JS.split(f)[1].split("\n  }\n")[0]
        assert "this._visits()" in body and "mi/day" not in body


def test_never_logged_has_its_own_tab():
    body = JS.split("  _serviceBody(s, inline) {")[1].split("\n  }\n")[0]
    assert "i.status === 'nolog'" in body and "'never'" in body
    assert "a === 'stab'" in JS and 'data-act="stab"' in JS


def test_hero_names_one_item_and_no_more():
    """The hero carries the next item alone; the count chip is the roll-up beside it."""
    body = JS.split("  _hero(v) {")[1].split("\n  }\n")[0]
    assert "this._byNeed()[0]" in body and body.count("lead.name") == 1
    assert "' overdue'" in body and "' soon'" in body


def test_dark_theme_asks_for_the_night_picture_and_refetches_on_a_flip():
    assert "'?night=1'" in JS and "this._imgFor = key" in JS
    assert "this.toggleAttribute('dark', dark); if (!first) this._loadImage();" in JS
    # the server falls back to the day picture when a vehicle has no night one
    assert 'NIGHT_NAMES + IMAGE_NAMES) if request.query.get("night") == "1" else IMAGE_NAMES' in INIT


def test_tires_are_drawn_opened_and_repaired_end_to_end():
    assert "this._live('tires')" in JS and "this._gauges(v) + this._road(v)" in JS
    assert "s.kind === 'tire' ? this._tireSheet(s)" in JS
    assert "type: 'garage/tire_repaired'" in JS
    assert '"garage/tire_repaired"' in INIT and "register_command(hass, ws_tire_repaired)" in INIT
    assert '"tires": rt.tire_summary()' in INIT


def test_tires_card_is_the_vehicle_from_above():
    """v0.29: one number per corner around the overhead; the marked tire is the low one."""
    card = JS.split("  _lvTires() {")[1].split("\n  }\n")[0]
    assert "this._over(104, marks)" in card
    assert "Math.round(r.psi) : '—'" in card       # no reading is a dash, never a zero
    assert "'No reading'" in card
    # the card opens on the tire that needs looking at
    assert "data-pos=\"' + (marks[0] || 'fl') + '\"" in JS
    # and the sheet switches between all four
    sheet = JS.split("  _tireSheet(s) {")[1].split("\n  }\n")[0]
    assert 'data-act="tpos" data-pos="' in sheet and "a === 'tpos'" in JS


def test_every_tile_opens_a_sheet():
    """v0.9: tiles painted a value and nothing bound a tap, so Fuel or Battery opened nothing."""
    tt = re.search(r"var TT = \{(.*?)\};", JS, re.S).group(1)
    kinds = set(re.findall(r"(\w+): \['", tt))
    drawn = set(re.findall(r"_tileAt\('(\w+)'\)", JS))
    assert len(drawn) >= 8
    assert drawn <= kinds, drawn - kinds
    for k in kinds:
        assert f"  _ts_{k}(t, s) {{" in JS, k
    assert "data-act=\"tile\" data-i=\"' + c.i + '\"" in JS and "a === 'tile'" in JS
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
    for fn in ("_season() {", "_hrows() {", "_hItemBody(st, sc, v, n) {"):
        assert fn in JS
    page = JS.split("  _page(v, log) {")[1].split("\n  }\n")[0]
    assert page.count("this._season()") == 2 and page.count("this._hrows()") == 2   # phone and desktop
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


def test_close_returns_to_the_sheet_it_came_from():
    assert "if (this._sheet && this._sheet.back) { this._open(this._sheet.back); return; }" in JS
    assert "SECTIONS[from.kind] && !SECTIONS[sheet.kind] && !sheet.back) sheet.back = from;" in JS


def test_vehicles_live_in_the_house_bar():
    """0.28.0: Home, one tab per vehicle and Apps, along the bottom; nothing at the top."""
    assert "/* house-nav v3 BEGIN" in JS and "house-nav v3 END */" in JS
    assert "window.PurdyHouse.bar(o)" in JS and "onTab: function (k) { self._veh(k); }" in JS
    assert "badge: over || ''" in JS
    assert "homeorb" not in JS and "vtab" not in JS and "_menuShown" not in JS
    assert "if (this._bar) { this._bar.remove(); this._bar = null; }" in JS  # leaves with the panel


def test_catch_up_rows_do_not_inherit_the_button_height():
    # .cu is both the 44px "Catch up" button and a catch-up sheet row: the row clipped its own text.
    assert "'.cus .cu{height:auto;" in JS


def test_a_missing_reading_is_never_a_zero():
    fuel = JS.split("  _lvFuel() {")[1].split("\n  }\n")[0]
    assert "No reading" in fuel
    for f in ("  _lvDrives() {", "  _lvMpg() {"):
        assert "'—'" in JS.split(f)[1].split("}\n")[0]


def test_a_car_is_not_drawn_as_the_truck():
    """v0.24: the Kona wore the Tacoma's wheel, sidewall and pickup glyph."""
    over = JS.split("  _over(H, marks) {")[1].split("\n  }\n")[0]
    assert "body === 'car' ? 'car' : 'truck'" in over and "TOP_TIRES[body]" in over
    # the no-picture fallback follows the body, never I.truck outright
    assert "' + I.truck + '" not in JS and "this._glyph()" in JS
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
    score = JS.split("  _score() {")[1].split("\n  }\n")[0]
    assert "mo === undefined" in score and "r.smooth != null ? r.smooth : null" in score
    assert "this._live('drives')" in JS
    day = JS.split("  _daySheet(s) {")[1].split("\n  }\n")[0]
    assert "z.a < x.b && z.b > x.a" in day and "q.smooth" in day
    # Left out on purpose: no launch times and no bumps on the page
    sheet = JS.split("  _ts_driving(t, s) {")[1].split("\n  }\n")[0]
    assert "launch" not in sheet and "bump" not in sheet


def test_parked_time_survives_a_restart():
    # last_updated is re-stamped by every restart; the integration's own date is not
    asof = JS.split("var asOf = ")[1].split(";")[0]
    assert asof.index("v.odometer_as_of") < asof.index("src.last_updated")


def test_the_overhead_picture_is_asked_for_and_served():
    assert JS.count("this._loadTop();") == 1 and "/image?top=1" in JS
    assert 'TOP_NAMES = ("top.webp", "top.png")' in INIT


def test_section_sheets_open_and_stay_live():
    for k, f in (("service", "_serviceSheet(s)"), ("health", "_healthSheet()"), ("drives", "_drivesSheet()"), ("loglist", "_logListSheet()")):
        assert f"s.kind === '{k}' ? this.{f}" in JS, k
        assert f"  {f} {{" in JS
        assert f"{k}: 1" in JS.split("var LIVE_SHEETS = {")[1].split("}")[0], k


def test_every_tile_kind_still_has_a_door():
    """The old page had a tile per reading. Each one must still open from somewhere."""
    kinds = set(re.findall(r"(\w+): \['", re.search(r"var TT = \{(.*?)\};", JS, re.S).group(1)))
    page = JS.split("  _head(v) {")[1].split("\n  _render() {")[0] + JS.split("  _healthSheet() {")[1].split("\n  _logListSheet() {")[0]
    for k in kinds:
        assert f"'{k}'" in page or f"{k}:" in page, k


def test_the_overdue_stop_does_not_borrow_an_old_class():
    """`.now` is the old season marker, absolutely positioned: reusing it dropped the overdue
    group on top of the tabs. Only real data with something overdue showed it."""
    assert JS.count("(x.over ? ' sk-od' : '')") == 2
    assert "? ' now'" not in JS
    assert ".sk-vst.sk-od > i{" in JS and ".sk-road .st.sk-od{" in JS


def test_the_phone_page_does_not_count_the_clock_twice():
    """The HA app already starts the panel below the clock. Padding the whole inset again pushed
    the bottom tiles under the dock; `dev/shoot.py --only-phone` measures the result."""
    app = re.findall(r"'\.app\{max-width:560px[^']*'", JS)
    assert "calc(env(safe-area-inset-top,0px) - var(--g-top,0px))" in app[-1]      # the later rule wins
    assert JS.count("this._onTop()") == 2      # when it mounts, and on each render
    assert "addEventListener('resize', this._onTop)" in JS and "removeEventListener('resize', this._onTop)" in JS
