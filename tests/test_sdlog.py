"""The SD-card log: parsing the dongle's export, its clock journal, and the copy on the share."""
from datetime import datetime, timezone
import importlib.util, pathlib, json

spec = importlib.util.spec_from_file_location(
    "sdlog", pathlib.Path(__file__).parents[1] / "custom_components/garage/sdlog.py")
sd = importlib.util.module_from_spec(spec); spec.loader.exec_module(sd)

ROOT = pathlib.Path(__file__).parents[1] / "custom_components" / "garage"
INIT = (ROOT / "__init__.py").read_text()
JS = (ROOT / "frontend" / "garage-panel.js").read_text()
UTC = timezone.utc

# The shape the dongle answered with on 2026-12-03 (values made up).
PAGE = "\n".join([
    '{"_file":"dl_1700000000.jsonl"}',
    '{"ts":1700000010000,"param":"device.batt_voltage","value":12.57}',
    '{"ts":1700000020000,"param":"car.ODOMETER","value":137000.5}',
    '{"ts":1700000030000,"param":"car.FUEL_L","value":"n/a"}',
    '{"_cursor":"1700000000:399","more":true}',
])


def test_config_falls_back_to_the_tire_poll_dongle():
    assert sd.parse_config(None) is None
    assert sd.parse_config({"enabled": False}, {"url": "http://d"}) is None
    c = sd.parse_config({"map": {"ODOMETER": "sensor.x_odometer", "bad": 3}}, {"url": "http://d/", "password": "pw"})
    assert c["url"] == "http://d" and c["password"] == "pw" and c["map"] == {"ODOMETER": "sensor.x_odometer"}
    assert c["every_min"] == 60 and c["after_stop_s"] == 180


def test_a_page_gives_rows_cursor_and_drops_non_numbers():
    rows, cur, more, f = sd.parse_page(PAGE, None, {}, 0)
    assert cur == "1700000000:399" and more is True and f == "dl_1700000000.jsonl"
    assert rows == [[1700000010.0, "batt_voltage", 12.57], [1700000020.0, "ODOMETER", 137000.5]]


def test_an_error_answer_is_no_rows_and_no_cursor():
    rows, cur, more, _ = sd.parse_page("params stream is not jsonl or csv", None, {}, 0)
    assert rows == [] and cur is None and more is False


def test_clock_steps_shift_rows_written_before_them():
    j = sd.parse_journal("\n".join([
        '{"ev":"boot","boot":1,"ts":1700000000000,"up_ms":5000,"valid":false,"source":"rtc"}',
        '{"ev":"step","boot":1,"ts_before":1700000050000,"ts_after":1700000110000,"delta_ms":60000,"files":["dl_1700000000.jsonl"]}',
    ]))
    assert sd.shift(j, "dl_1700000000.jsonl", 1700000010000) == 1700000070000   # before the step: moved
    assert sd.shift(j, "dl_1700000000.jsonl", 1700000200000) == 1700000200000   # after it: untouched
    assert sd.shift(j, "dl_other.jsonl", 1700000010000) == 1700000010000        # step didn't touch that file
    rows, *_ = sd.parse_page(PAGE, None, j, 0)
    assert rows[0][0] == 1700000070.0


def test_device_clock_offset():
    now = datetime(2026, 12, 3, 22, 17, 32, tzinfo=UTC)
    assert sd.rtc_offset_ms({"time": "2026-12-03T22:17:30Z"}, now) == 2000
    assert sd.rtc_offset_ms(None, now) == 0


def test_cursor_starts_at_the_oldest_file_and_notices_a_rolled_one():
    ls = {"entries": [{"name": "dl_20.jsonl"}, {"name": "clock.jsonl"}, {"name": "dl_10.jsonl"}, {"name": "dl_5.db"}]}
    assert sd.first_cursor(ls) == "10:0"
    assert sd.cursor_file_alive("20:399", ls) and not sd.cursor_file_alive("7:12", ls)
    assert sd.first_cursor({"entries": []}) is None


def test_rows_round_trip_through_the_share_by_local_day(tmp_path):
    t = datetime(2026, 12, 3, 23, 59, tzinfo=UTC).timestamp()
    rows = [[t, "ODOMETER", 1.0], [t + 120, "ODOMETER", 2.0], [t + 120, "ODOMETER", 2.0], [t + 60, "LV_V", 13.9]]
    assert sd.append_rows(tmp_path, rows, UTC) == 4
    assert sorted(p.name for p in (tmp_path / "sdlog").iterdir()) == ["2026-12-03.jsonl", "2026-12-04.jsonl"]
    got = sd.read_window(tmp_path, {"ODOMETER"}, t - 1, t + 600, UTC)
    assert got == {"ODOMETER": [[t, 1.0], [t + 120, 2.0]]}                     # duplicate copied twice: once
    assert sd.read_window(tmp_path, {"ODOMETER"}, t, t + 120, UTC) == {"ODOMETER": []}   # strictly inside


def test_state_survives_and_thinning_keeps_the_ends(tmp_path):
    sd.write_state(tmp_path, {"cursor": "1:2"})
    assert sd.read_state(tmp_path) == {"cursor": "1:2"}
    pts = [[i, i] for i in range(5000)]
    th = sd.thin(pts, 100)
    assert len(th) == 100 and th[0] == [0, 0] and th[-1] == [4999, 4999]


def test_it_is_wired_and_never_touches_live_states():
    assert "register_command(hass, ws_sdlog)" in INIT and '"garage/sdlog"' in INIT
    assert "async_call_later(hass, sd[\"after_stop_s\"], pull_later)" in INIT
    assert "_sd_pull(hass, rt, sd)" in INIT
    block = INIT[INIT.index("async def _sd_pull"):INIT.index("def _items_arg")]
    for bad in ("async_set", "async_import_statistics", "async_add_external_statistics", "states.async"):
        assert bad not in block


def test_only_the_chart_sheets_are_filled():
    assert "this._hist(ids, days, !haOnly)" in JS and "return self._sdFill(out, t0, ids)" in JS
    assert "type: 'garage/sdlog'" in JS
    assert "this._need(s, [be, t.audio, t.phone, t.place, v.odometer_entity], 8, true)" in JS     # Parked: HA alone (+ the card's days apart)
    assert "this._hist([v.battery_entity, t.audio, t.phone, t.place], 8)" in JS  # Parked tile: HA alone


def test_the_integration_compiles():
    # v0.16.0 shipped an `await` inside the sync _track_learning: a SyntaxError only an import
    # finds, and every vehicle went down with it. Nothing else here imports __init__.py.
    for f in ROOT.glob("*.py"):
        compile(f.read_text(), str(f), "exec")


# ------------------------------------------------------------------ dongle settings drift
spec2 = importlib.util.spec_from_file_location("dongle", ROOT / "dongle.py")
dg = importlib.util.module_from_spec(spec2); spec2.loader.exec_module(dg)
BIN = (ROOT / "binary_sensor.py").read_text()


def test_drift_names_only_the_expected_keys_that_changed():
    exp = dg.parse_expect({"expect": {"data_logger": {"enabled": True, "format": "jsonl"},
                                      "ha_webhooks": {"data_mode": "full"}, "_note": {"x": 1}, "bad": 3}})
    assert set(exp) == {"data_logger", "ha_webhooks"}
    good = {"data_logger": {"enabled": True, "format": "jsonl", "max_files": 9}, "ha_webhooks": {"data_mode": "full"}}
    assert dg.drift(exp, good) == []
    reset = {"data_logger": {"enabled": False, "format": "sqlite"}, "ha_webhooks": {"data_mode": "full"}}
    assert dg.drift(exp, reset) == ["data_logger.enabled", "data_logger.format"]
    assert dg.drift(exp, {"ha_webhooks": {"data_mode": "min"}}) == ["ha_webhooks.data_mode"]   # unanswered = unknown
    assert dg.parse_expect(None) == {} and dg.parse_expect({"expect": []}) == {}


def test_drift_check_is_wired_read_only_and_exposed():
    assert "await _dongle_check(hass, rt, sd)" in INIT
    block = INIT[INIT.index("async def _dongle_check"):INIT.index("SECRET_KEYS =")]
    assert "session.get(" in block and ".put(" not in block and ".post(" not in block
    assert "DongleSettings(rt)" in BIN and '"drift": self.rt.dongle_drift' in BIN


def test_the_panel_never_receives_a_password():
    assert '"settings": _public_settings(settings)' in INIT
    ns = {}
    src = INIT[INIT.index("SECRET_KEYS ="):INIT.index("def _sd_convert")]
    exec("from typing import Any\n" + src, ns)
    got = ns["_public_settings"]({"tires": {"poll": {"url": "u", "password": "pw"}},
                                  "sdlog": {"Password": "x", "map": {"A": "s"}}, "l": [{"token": 1, "k": 2}]})
    assert got == {"tires": {"poll": {"url": "u"}}, "sdlog": {"map": {"A": "s"}}, "l": [{"k": 2}]}
    assert "pw" not in json.dumps(got)


def test_long_windows_read_one_reading_per_minute(tmp_path):
    t = datetime(2026, 12, 3, 12, 0, tzinfo=UTC).timestamp()
    rows = [[t + i * 2, "LV_V", 14.0 + i / 1000] for i in range(300)]   # 10 minutes at 2 s
    sd.append_rows(tmp_path, rows, UTC)
    fine = sd.read_window(tmp_path, {"LV_V"}, t - 1, t + 3600, UTC)["LV_V"]
    coarse = sd.read_window(tmp_path, {"LV_V"}, t - 3 * 86400, t + 3600, UTC)["LV_V"]
    assert len(fine) == 300 and len(coarse) == 10
    assert coarse[-1] == fine[-1]                                           # each minute's last reading
    assert (tmp_path / "sdlog" / "min" / "2026-12-03.json").is_file()
    sd.append_rows(tmp_path, [[t + 900, "LV_V", 12.0]], UTC)               # the day grew: rebuilt
    import os, time; later = time.time() + 3600                          # newer than the cache, whenever this runs
    os.utime(tmp_path / "sdlog" / "2026-12-03.jsonl", (later, later))
    assert sd.read_window(tmp_path, {"LV_V"}, t - 3 * 86400, t + 3600, UTC)["LV_V"][-1] == [t + 900, 12.0]


def test_the_card_covers_the_time_before_the_recorder_begins():
    assert "self._sdFill(out, t0, ids)" in JS
    assert "if (t0 != null && first - t0 > 3600000) g.unshift([t0, first]);" in JS
    assert "if (!out[id].length) delete out[id];" in JS                   # nothing either side stays absent


def test_a_page_copied_twice_a_second_late_is_dropped():
    first = [(100.0 + 2 * i, "ODOMETER", 1000.0 + i * 0.1) for i in range(20)]
    copy = [(t + 1.0, n, v) for t, n, v in first]
    kept = sd.dedupe_rows(first + copy + [(200.0, "batt_voltage", 12.4)])
    assert [r[0] for r in kept if r[1] == "ODOMETER"] == [t for t, _, _ in first]
    assert len(kept) == 21


def test_a_real_change_inside_the_window_is_kept():
    kept = sd.dedupe_rows([(0.0, "FUEL_L", 50.0), (1.0, "FUEL_L", 49.5), (2.0, "FUEL_L", 50.0)])
    assert len(kept) == 3


def test_dedupe_day_rewrites_sorted_once(tmp_path):
    (tmp_path / "sdlog").mkdir()
    p = tmp_path / "sdlog" / "2026-12-05.jsonl"
    p.write_text("[5,\"A\",1]\n[1,\"A\",1]\n[1.5,\"A\",1]\n")
    assert sd.dedupe_day(tmp_path, "2026-12-05") == 1
    assert [json.loads(l)[0] for l in p.read_text().splitlines()] == [1, 5]
    assert sd.dedupe_day(tmp_path, "2026-12-05") == 0


def test_the_pull_dedupes_the_days_it_touched():
    assert "touched |= gsdlog.days_of(rows, tz)" in INIT
    assert "gsdlog.dedupe_day, root, d" in INIT
