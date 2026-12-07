"""stats.py tests: fill-up detection, economy, battery at rest."""
from __future__ import annotations

import importlib.util
import sys
from pathlib import Path

ROOT = Path(__file__).parents[1]
_SPEC = importlib.util.spec_from_file_location("g_stats", ROOT / "custom_components" / "garage" / "stats.py")
stats = importlib.util.module_from_spec(_SPEC)
sys.modules["g_stats"] = stats
_SPEC.loader.exec_module(stats)

TANK = 80.0


from datetime import datetime, timedelta, timezone

T0 = datetime(2026, 12, 2, 7, 0, tzinfo=timezone.utc)


def at(minutes: float) -> str:
    return (T0 + timedelta(minutes=minutes)).isoformat(timespec="seconds")


def drive(s, t, levels, odo):
    """Readings 15 s apart from minute t, as the dongle sends them while the engine runs."""
    ev = None
    for i, l in enumerate(levels):
        ev = stats.on_fuel(s, l, odo, at(t + i * 0.25), TANK) or ev
    return ev


def test_slosh_while_driving_is_never_a_fill_up():
    # 2026-12-02 07:50-08:10, real readings: a low tank swinging 6.5-24 L at 15 s intervals.
    s = stats.empty()
    seq = [16.5, 18.5, 11, 18, 17, 15, 16.5, 18.5, 19, 24, 16.5, 17, 17.5, 18, 16, 18, 12, 10, 16,
           14.5, 15, 14.5, 15.5, 17.5, 14, 13, 11, 20.5, 13, 16.5, 17.5, 16.5, 16, 15.5, 17.5, 11.5,
           21.5, 11, 15.5, 17.5, 15, 14, 12.5, 12, 14.5, 10, 16.5, 14, 8.5, 13, 6.5, 16, 17, 11]
    assert drive(s, 0, seq, 85430) is None
    assert s["refuels"] == []
    assert 13 <= s["fuel_last"]["litres"] <= 17        # the level is a median, not the last swing


def test_a_fill_up_needs_a_stop_and_a_level_that_holds():
    s = stats.empty()
    drive(s, 0, [20, 21, 19, 20], 1000)
    ev = drive(s, 10, [78, 77.5, 78.5, 78], 1002)       # engine off 9 min, then a full tank
    assert ev == {"at": at(10), "odometer": 1002, "before": 20.0, "after": 78.0}


def test_a_rise_across_a_stop_that_does_not_hold_is_dropped():
    s = stats.empty()
    drive(s, 0, [20, 21, 19, 20], 1000)
    assert drive(s, 10, [34, 20, 19, 21], 1002) is None  # one sloshy first reading after a stop
    assert s["refuels"] == []


def test_economy_needs_a_quarter_tank_and_is_none_before():
    s = stats.empty()
    drive(s, 0, [10.0] * 4, 1000)
    drive(s, 10, [78.0] * 4, 1000)
    assert stats.economy(s, TANK, 1050, 74.0)["mpg"] is None          # 4 L used: not enough
    # 37.854 L = 10 gal used over 200 mi -> 20 mpg, from the open segment
    e = stats.economy(s, TANK, 1200, 78.0 - 37.854)
    assert e["mpg"] == 20.0 and e["segments"] == 1


def test_economy_from_closed_segments_weighted_by_miles():
    s = stats.empty()
    drive(s, 0, [10.0] * 4, 0)
    drive(s, 10, [78.0] * 4, 0)                          # fill 1
    drive(s, 20, [78.0 - 37.854] * 4, 200)
    drive(s, 30, [78.0] * 4, 200)                        # fill 2: 10 gal over 200 mi
    drive(s, 40, [78.0 - 37.854] * 4, 500)
    drive(s, 50, [78.0] * 4, 500)                        # fill 3: 10 gal over 300 mi
    e = stats.economy(s, TANK)
    assert e["segments"] == 2 and e["mpg"] == 25.0      # 500 mi / 20 gal


def test_old_slosh_fill_ups_are_cleared_once():
    s = {"version": 1, "rest": [], "refuels": [
        {"at": "2026-12-02T12:58:18+00:00", "odometer": 85431.9, "before": 11, "after": 20.5},
        {"at": "2026-12-02T13:00:48+00:00", "odometer": 85434, "before": 11.5, "after": 21.5},
        {"at": "2026-12-02T13:05:03+00:00", "odometer": 85437.1, "before": 6.5, "after": 16},
        {"at": "2026-12-02T21:24:58+00:00", "odometer": 85452.4, "before": 12, "after": 73}]}
    stats.clean(s)
    assert [r["after"] for r in s["refuels"]] == [73] and s["version"] == 2
    s["refuels"].insert(0, {"at": "2026-12-02T21:00:00+00:00", "odometer": 1, "before": 1, "after": 20})
    stats.clean(s)                                       # version 2: never again
    assert len(s["refuels"]) == 2


def test_battery_rest_rejects_nonsense():
    s = stats.empty()
    stats.on_battery_sleep(s, 12.62, "t1")
    stats.on_battery_sleep(s, 0.0, "t2")
    stats.on_battery_sleep(s, 99.0, "t3")
    assert s["rest"] == [{"at": "t1", "v": 12.62, "off": "t1"}]


def test_range_is_none_without_economy():
    assert stats.range_miles(40.0, None) is None
    assert stats.range_miles(None, 20.0) is None
    assert stats.range_miles(37.854, 20.0) == 200


def test_battery_rest_rejects_the_alternator():
    """The dongle also goes quiet mid-drive (out of Wi-Fi with the engine running): its last
    reading was 13.8 V, which is charging, not rest. Two such samples were stored before v0.10.0."""
    s = stats.empty()
    stats.on_battery_sleep(s, 13.81, "drive")
    stats.on_battery_sleep(s, 12.95, "rest")
    assert s["rest"] == [{"at": "rest", "v": 12.95, "off": "rest"}]
    s["rest"] = [{"at": "a", "v": 12.52}, {"at": "b", "v": 13.81}, {"at": "c", "v": 13.82}, {"at": "d", "v": 12.6}]
    stats.clean(s)
    assert [r["at"] for r in s["rest"]] == ["a", "d"]


def test_economy_lists_each_measured_tank():
    s = stats.empty()
    for at, odo, before, after in [("t0", 1000, 10, 75), ("t1", 1300, 20, 76), ("t2", 1700, 12, 74)]:
        s["refuels"].append({"at": at, "odometer": odo, "before": before, "after": after})
    e = stats.economy(s, TANK)
    assert [t["at"] for t in e["tanks"]] == ["t1", "t2"]
    assert e["tanks"][0]["miles"] == 300 and e["tanks"][0]["mpg"] == round(300 / (55 / stats.L_PER_GAL), 1)
    assert stats.economy(stats.empty(), TANK)["tanks"] == []


def test_one_rest_sample_per_parked_spell():
    # v0.17.1: the dongle wakes hourly while parked, so it goes quiet many times per spell.
    s = {}
    stats.on_battery_sleep(s, 12.62, "t1")
    stats.on_battery_sleep(s, 12.51, "t2")             # hourly wake: replaces, settles lower
    stats.on_battery_sleep(s, 12.48, "t3")
    assert s["rest"] == [{"at": "t3", "v": 12.48, "off": "t1"}]
    assert stats.on_battery_reading(s, 12.48) is False  # still parked
    assert stats.on_battery_reading(s, 14.1) is True    # engine running: spell over
    assert stats.on_battery_reading(s, 14.1) is False
    stats.on_battery_sleep(s, 12.70, "t4")
    assert [r["v"] for r in s["rest"]] == [12.48, 12.70]


def test_a_charging_reading_closes_the_spell_in_the_integration():
    src = (ROOT / "custom_components/garage/__init__.py").read_text()
    blk = src[src.index("def battery_changed"):src.index("gstats.on_battery_sleep(")]
    assert "gstats.on_battery_reading(rt.stats, v)" in blk


def test_a_wake_zero_and_a_second_stop_do_not_fake_or_swallow_a_fill_up():
    # 2026-12-05: 8.5 L parked, 0.0 at an hourly wake, 10 L at engine start (19:04),
    # then the pump (19:14) to ~72.6 L. v0.21.0 logged 0 -> 41.2 L at 19:04 instead.
    s = stats.empty()
    def at(m): return (T0 + timedelta(minutes=m)).isoformat()
    stats.on_fuel(s, 8.5, 100.0, at(0), TANK)
    evs = [stats.on_fuel(s, v, 100.0, at(m), TANK) for m, v in
           [(92, 0.0), (97, 10.0), (97.5, 9.5), (107, 73.0), (107.25, 72.5), (107.5, 72.8), (108, 72.5)]]
    got = [e for e in evs if e]
    assert len(got) == 1 and got[0]["before"] == 9.8 and 72 < got[0]["after"] < 73
    assert got[0]["at"] == at(107)


def test_a_wake_zero_is_not_a_level():
    s = stats.empty()
    def at(m): return (T0 + timedelta(minutes=m)).isoformat()
    stats.on_fuel(s, 8.5, 100.0, at(0), TANK)
    assert stats.on_fuel(s, 0.0, 100.0, at(60), TANK) is None
    evs = [stats.on_fuel(s, v, 100.0, at(m), TANK) for m, v in [(65, 10.0), (65.5, 9.5), (66, 9.7), (66.5, 9.6)]]
    assert not any(evs) and s["fuel_last"]["litres"] > 9


def test_a_second_stop_is_judged_on_its_own():
    s = stats.empty()
    def at(m): return (T0 + timedelta(minutes=m)).isoformat()
    stats.on_fuel(s, 10.0, 100.0, at(0), TANK)
    stats.on_fuel(s, 19.0, 100.0, at(10), TANK)          # a restart reading high: pending
    stats.on_fuel(s, 10.5, 100.0, at(10.5), TANK)
    evs = [stats.on_fuel(s, v, 100.0, at(m), TANK) for m, v in [(20, 73.0), (20.5, 72.5), (21, 72.8), (21.5, 72.5)]]
    got = [e for e in evs if e]
    assert len(got) == 1 and got[0]["at"] == at(20) and got[0]["after"] > 72


def test_rest_waits_out_the_surface_charge():
    s = stats.empty()
    stats.on_battery_sleep(s, 12.79, at(10))        # 10 min after shutdown: surface charge
    assert s["rest"][-1]["off"] == at(10) and not stats.settled(s["rest"][-1])
    stats.on_battery_sleep(s, 12.41, at(200))       # an hourly wake later, same parked spell
    r = stats.rest_now(s)
    assert r["v"] == 12.41 and r["off"] == at(10) and stats.settled(r)
    stats.on_battery_reading(s, 14.1)               # next drive
    stats.on_battery_sleep(s, 12.75, at(400))       # minutes after it: not yet the battery
    assert stats.rest_now(s)["v"] == 12.41          # the settled one stands until it is replaced


def test_sleep_is_the_connected_sensor_once_values_are_kept():
    init = (ROOT / "custom_components" / "garage" / "__init__.py").read_text()
    assert "def connected_changed" in init and "rt.connected_entity], connected_changed" in init
    assert "if rt.connected_entity:                  # asleep is the connected sensor's to say" in init
