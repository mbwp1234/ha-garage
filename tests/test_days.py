"""A day of driving from the SD-card copy (days.py), and the panel wiring that draws it."""
import importlib.util, json, pathlib, os, time

ROOT = pathlib.Path(__file__).parents[1] / "custom_components" / "garage"
spec = importlib.util.spec_from_file_location("days", ROOT / "days.py")
dy = importlib.util.module_from_spec(spec); spec.loader.exec_module(dy)
JS = (ROOT / "frontend" / "garage-panel.js").read_text()
INIT = (ROOT / "__init__.py").read_text()

T0 = 1_796_000_000.0


def drive(t, secs, km0, km1, l0, l1, step=5, run0=0):
    """Rows for one ignition-on run: odometer and fuel every `step` s, the engine timer climbing."""
    out, n = [], int(secs // step) + 1
    for i in range(n):
        f = i / (n - 1)
        out += [[t + i * step, "ODOMETER", km0 + (km1 - km0) * f], [t + i * step, "FUEL_L", l0 + (l1 - l0) * f],
                [t + i * step, "ENGINE_RUNTIME", run0 + i * step], [t + i * step, "COOLANT_TMP", 60 + 30 * f]]
    return out


def test_two_drives_and_a_start_make_two_trips_and_three_starts():
    rows = [[T0, "batt_voltage", 12.5]]
    rows += drive(T0 + 3600, 1200, 1000, 1032.2, 60, 57)          # 20 mi
    rows += drive(T0 + 7200, 60, 1032.2, 1032.2, 57, 57)          # a start that went nowhere
    rows += drive(T0 + 9000, 1800, 1032.2, 1080.5, 57, 51.3)      # 30 mi
    s = dy.summarize(rows)
    assert s["starts"] == 3 and len(s["drives"]) == 2
    assert abs(s["mi"] - 50.0) < 0.2
    assert s["drive_s"] == 3000
    assert abs(s["gal"] - (3 + 5.7) / dy.GAL) < 0.1
    assert s["cool_max_f"] == 194 and s["from"] == round(T0)


def test_a_restart_inside_the_silence_window_is_two_runs():
    rows = drive(T0, 600, 0, 16.1, 50, 49) + drive(T0 + 640, 600, 16.1, 32.2, 49, 48)
    assert dy.summarize(rows)["starts"] == 2


def test_a_wake_up_zero_is_not_fuel_burned():
    rows = drive(T0, 1200, 0, 32.2, 50, 48)
    rows += [[T0 + 3000, "FUEL_L", 0.0], [T0 + 3001, "batt_voltage", 12.4]]
    assert abs(dy.summarize(rows)["gal"] - 2 / dy.GAL) < 0.05


def test_a_parked_day_burned_a_measured_zero_and_a_silent_card_has_no_day():
    s = dy.summarize([[T0, "batt_voltage", 12.5], [T0 + 60, "batt_voltage", 12.4]])
    assert s["mi"] == 0 and s["gal"] == 0.0 and s["drives"] == [] and s["mpg"] is None
    assert dy.summarize([]) is None


def test_day_cache_is_rebuilt_when_the_card_copy_grows(tmp_path):
    d = tmp_path / "sdlog"; d.mkdir()
    f = d / "2026-12-05.jsonl"
    f.write_text("\n".join(json.dumps(r) for r in drive(T0, 600, 0, 16.1, 50, 49)) + "\n")
    a = dy.day(tmp_path, "2026-12-05")
    assert a["d"] == "2026-12-05" and (d / "days" / "2026-12-05.json").is_file()
    time.sleep(0.02)
    with open(f, "a") as fh:
        fh.write("\n".join(json.dumps(r) for r in drive(T0 + 3600, 600, 16.1, 32.2, 49, 48)) + "\n")
    os.utime(f, (time.time() + 5, time.time() + 5))
    assert len(dy.day(tmp_path, "2026-12-05")["drives"]) == 2
    assert dy.day(tmp_path, "2026-12-04") is None
    assert [x["d"] for x in dy.recent(tmp_path, "2026-12-06", 3)] == ["2026-12-05"]


def test_days_are_served_and_drawn():
    assert '"garage/days"' in INIT and "register_command(hass, ws_days)" in INIT
    assert "type: 'garage/days'" in JS
    assert "s.kind === 'day' ? this._daySheet(s)" in JS
    assert "a === 'day'" in JS and 'data-act="day"' in JS
    assert "this._dayMi(cd, h[v.odometer_entity])" in JS and "this._dayMi(cd, (oh || {})[v.odometer_entity])" in JS
    assert "['Day', 'd'], ['Week', 'w']" in JS


def test_fuel_dates_are_local_and_zeros_are_not_levels():
    assert "f.at.slice(0, 10)" not in JS and "lastF.at.slice" not in JS
    assert "dmonth(dlocal(lastF.at))" in JS
    assert "filter(function (r) { return r[1] !== 0; })" in JS
    # the old sum of every dip is gone
    assert "if (i && p[1] < run[i - 1][1]) drop +=" not in JS


def test_an_odometer_step_back_is_not_negative_or_doubled_miles():
    rows = drive(T0, 1200, 1000, 1032.2, 60, 57)
    # a splice from earlier: the odometer reads 13 km back for a minute, then resumes
    rows += [[T0 + 600 + i, "ODOMETER", 1003.0] for i in range(0, 60, 5)]
    s = dy.summarize(rows)
    assert abs(s["mi"] - 20.0) < 0.2


def test_airflow_measures_the_fuel_of_each_drive():
    rows = drive(T0, 1200, 1000, 1032.2, 60, 60)                   # 20 mi, tank gauge flat
    rows += [[T0 + i, "MAF", 20.0] for i in range(0, 1201, 2)]     # 20 g/s for 20 min = 24 kg air
    s = dy.summarize(rows)
    gal = 24000 / dy.AFR / dy.G_PER_GAL
    assert abs(s["drives"][0]["gal_maf"] - gal) < 0.02 and abs(s["gal_maf"] - gal) < 0.02
    assert s["mi_maf"] == 20.0
    e = dy.maf_economy([s, dict(s)], min_mi=30)
    assert abs(e["mpg"] - round(40 / (2 * gal), 1)) < 0.11
    assert dy.maf_economy([s], min_mi=50) is None                  # 20 mi is a guess, not a figure


def test_no_airflow_is_unknown_not_zero():
    s = dy.summarize(drive(T0, 1200, 1000, 1032.2, 60, 57))
    assert s["gal_maf"] is None and s["drives"][0]["gal_maf"] is None
