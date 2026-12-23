"""How each drive was driven (motion.py), from SPEED / PEDAL / IMU_* rows on the card."""
import importlib.util, json, pathlib, os

ROOT = pathlib.Path(__file__).parents[1] / "custom_components" / "garage"
spec = importlib.util.spec_from_file_location("motion", ROOT / "motion.py")
mo = importlib.util.module_from_spec(spec); spec.loader.exec_module(mo)
INIT = (ROOT / "__init__.py").read_text()

T0 = 1_796_000_000.0
MPH = 1 / 0.621371          # km/h per mph


def ramp(t, mph0, mph1, secs, step=2.0):
    """SPEED rows every `step` s, moving linearly from mph0 to mph1 over `secs`."""
    n = int(secs // step)
    return [[t + i * step, "SPEED", (mph0 + (mph1 - mph0) * i / n) * MPH] for i in range(n + 1)]


def cruise(t, mph, secs, step=2.0):
    return ramp(t, mph, mph, secs, step)


def town(t=T0):
    """Stop, a steady pull through 60 at 10 s (to 66 at 11 s), cruise 5 min, gentle stop."""
    rows = cruise(t, 0, 10) + ramp(t + 10, 0, 66, 11, step=1.0) + cruise(t + 22, 66, 300) + ramp(t + 324, 66, 0, 34)
    return rows + cruise(t + 356, 0, 10)


def test_a_launch_is_timed_from_the_last_standing_reading():
    s = mo.summarize(town())
    d, = s["drives"]
    assert abs(d["launch"]["60"] - 10.0) < 0.3
    assert abs(d["launch"]["30"] - 5.0) < 0.3
    assert d["max_mph"] == 66


def test_a_crawl_is_not_a_launch():
    rows = cruise(T0, 0, 6) + ramp(T0 + 6, 0, 31, 30) + cruise(T0 + 38, 31, 120)
    d, = mo.summarize(rows)["drives"]
    assert d["launch"]["30"] is None


def test_hard_braking_counts_and_spills_the_coffee():
    # 60 -> 0 in 6 s is ~0.46 g
    rows = cruise(T0, 60, 300) + ramp(T0 + 302, 60, 0, 6) + cruise(T0 + 310, 0, 10)
    d, = mo.summarize(rows)["drives"]
    assert d["brake"]["hard"] >= 1 and d["brake"]["peak"] > 0.4
    assert d["coffee"] is False
    assert d["smooth"] < mo.summarize(town())["drives"][0]["smooth"]


def test_gentle_driving_keeps_the_coffee_and_scores_high():
    rows = cruise(T0, 0, 6) + ramp(T0 + 6, 0, 40, 30) + cruise(T0 + 38, 40, 600) + ramp(T0 + 640, 40, 0, 40)
    d, = mo.summarize(rows)["drives"]
    assert d["coffee"] is True and d["accel"]["hard"] == 0
    assert d["smooth"] >= 95


def test_bumps_unrecorded_is_none_not_zero():
    """A day with no IMU rows at all says bump logging was off: None, never 0 bumps."""
    d, = mo.summarize(town())["drives"]
    assert d["bumps"] is None
    s = mo.summarize(town() + [[T0 + 5, "IMU_MOTION", "active"]])
    assert s["logged"] is True and s["drives"][0]["bumps"] == {"n": 0, "max": None, "per_mi": 0.0}


def test_bumps_split_between_the_drive_and_the_parked_car():
    rows = town() + [[T0 + 100, "IMU_BUMP", 0.31], [T0 + 200, "IMU_BUMP", 0.7],
                     [T0 + 5000, "IMU_BUMP", "${g}"]]           # parked, live data off: no strength
    s = mo.summarize(rows)
    d, = s["drives"]
    assert d["bumps"]["n"] == 2 and d["bumps"]["max"] == 0.7
    assert d["coffee"] is False                                    # a 0.7 g pothole
    assert s["parked_bumps"] == [{"t": round(T0 + 5000), "g": None}]


def test_pedal_only_when_the_car_reports_it():
    assert mo.summarize(town())["drives"][0]["pedal"] is None
    rows = town() + [[T0 + 12 + i * 2, "PEDAL", 20.0 + i] for i in range(10)]
    assert mo.summarize(rows)["drives"][0]["pedal"]["max"] == 29.0


def test_a_day_of_only_parked_speed_is_no_drive():
    assert mo.summarize(cruise(T0, 0, 600))["drives"] == []
    assert mo.summarize([[T0, "batt_voltage", 12.4]]) is None


def test_records_streak_and_best_launch():
    clean = town()
    spill = cruise(T0 + 4000, 60, 300) + ramp(T0 + 4302, 60, 0, 6) + cruise(T0 + 4310, 0, 10)
    later = town(T0 + 9000)
    r = mo.records([mo.summarize(clean + spill + later)])
    assert r["drives"] == 3 and r["coffee"] == {"streak": 1, "longest": 1, "clean": 2}
    assert abs(r["launch"]["60"]["s"] - 10.0) < 0.3
    assert r["bumps_per_mi"] is None                              # never logged: unknown


def test_day_cache_is_rebuilt_when_the_card_file_is_newer(tmp_path):
    (tmp_path / "sdlog").mkdir()
    src = tmp_path / "sdlog" / "2026-12-22.jsonl"
    src.write_text("\n".join(json.dumps(r) for r in town()))
    a = mo.day(tmp_path, "2026-12-22")
    assert a["d"] == "2026-12-22" and len(a["drives"]) == 1
    src.write_text("\n".join(json.dumps(r) for r in town() + town(T0 + 2000)))
    st = src.stat(); os.utime(src, (st.st_atime, st.st_mtime + 10))
    assert len(mo.day(tmp_path, "2026-12-22")["drives"]) == 2


def test_a_cache_that_cannot_be_written_still_answers(tmp_path):
    (tmp_path / "sdlog").mkdir()
    (tmp_path / "sdlog" / "2026-12-22.jsonl").write_text("\n".join(json.dumps(r) for r in town()))
    (tmp_path / "sdlog" / "motion").write_text("a file where the folder should be")
    assert len(mo.day(tmp_path, "2026-12-22")["drives"]) == 1


def test_motion_websocket_is_registered_and_ranks_only_vehicles_with_a_card():
    assert "async_register_command(hass, ws_motion)" in INIT
    body = INIT.split("async def ws_motion")[1]
    assert "if not other.sdlog:" in body and 'if not r["drives"]:' in body
