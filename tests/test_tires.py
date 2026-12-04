"""tires.py tests: cold vs warm, weather vs a leak, repairs, missing never zero."""
from __future__ import annotations

import importlib.util
import sys
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

ROOT = Path(__file__).parents[1]
_SPEC = importlib.util.spec_from_file_location("g_tires", ROOT / "custom_components" / "garage" / "tires.py")
tires = importlib.util.module_from_spec(_SPEC)
sys.modules["g_tires"] = tires
_SPEC.loader.exec_module(tires)

T0 = datetime(2026, 11, 1, 7, 40, tzinfo=timezone.utc)


def drive(s, at, psi, warm_add=2.0):
    """One drive: the four readings at the start, then warmer ones 15 minutes in."""
    d = at.date().isoformat()
    for p, v in psi.items():
        tires.on_reading(s, "psi", p, v, at, d)
    for p, v in psi.items():
        tires.on_reading(s, "psi", p, v + warm_add, at + timedelta(minutes=8), d)
        tires.on_reading(s, "psi", p, v + warm_add, at + timedelta(minutes=15), d)


def all4(v, rr=None):
    return {"fl": v, "fr": v, "rl": v, "rr": v if rr is None else rr}


def test_first_reading_ever_is_not_called_cold():
    s = tires.empty()
    drive(s, T0, all4(31))
    sm = tires.summary(s, 30, None, T0.date(), True)
    assert sm["days"][0]["cold"] == {}
    assert sm["now"]["fl"] == {"psi": 31, "cold": False, "d": "2026-11-01"}
    assert sm["low"] == []          # only a cold reading can be called low


def test_after_a_rest_the_first_reading_is_cold_and_the_last_is_warm():
    s = tires.empty()
    drive(s, T0, all4(31))
    drive(s, T0 + timedelta(days=1), all4(30))
    sm = tires.summary(s, 30, None, (T0 + timedelta(days=1)).date(), True)
    assert sm["now"]["rr"] == {"psi": 30, "cold": True, "d": "2026-11-02"}
    assert sm["warm"]["rr"] == 32
    assert sm["light"] == 22         # ≈ 25% under a 30 psi placard


def test_a_short_stop_is_not_a_cold_start():
    s = tires.empty()
    drive(s, T0, all4(31))
    drive(s, T0 + timedelta(days=1), all4(30))
    later = T0 + timedelta(days=1, hours=1)            # an hour's errand, tires still warm
    drive(s, later, all4(33))
    rec = s["days"][-1]
    assert rec["cold"]["fl"] == 30 and rec["warm"]["fl"] == 35


def test_weather_drops_all_four_and_is_not_a_leak():
    s = tires.empty()
    drive(s, T0, all4(31))
    for i, v in enumerate([31, 31, 30, 29, 28, 27, 26]):
        drive(s, T0 + timedelta(days=i + 1), all4(v))
    assert tires.leak(s, (T0 + timedelta(days=7)).date()) is None


def test_one_tire_falling_alone_is_a_leak_with_its_drop_and_days():
    s = tires.empty()
    drive(s, T0, all4(31))
    rr = [31, 31, 30, 29, 28, 27, 26, 25, 24]
    for i, v in enumerate(rr):
        drive(s, T0 + timedelta(days=i + 1), all4(31, rr=v))
    today = (T0 + timedelta(days=len(rr))).date()
    lk = tires.leak(s, today)
    assert lk["pos"] == "rr" and lk["drop"] == -7 and lk["days"] == 7
    sm = tires.summary(s, 30, None, today, True)
    assert sm["low"] == ["rr"] and sm["flat"] == []


def test_a_repair_starts_the_leak_history_again():
    s = tires.empty()
    drive(s, T0, all4(31))
    for i, v in enumerate([31, 29, 27, 25]):
        drive(s, T0 + timedelta(days=i + 1), all4(31, rr=v))
    today = (T0 + timedelta(days=4)).date()
    assert tires.leak(s, today)["pos"] == "rr"
    tires.mark_repaired(s, "rr", today.isoformat())
    assert tires.leak(s, today) is None


def test_a_tire_never_read_is_none_not_zero():
    s = tires.empty()
    tires.on_reading(s, "psi", "fl", 31, T0, "2026-11-01")
    sm = tires.summary(s, 30, None, T0.date(), True)
    assert sm["now"]["rr"] is None
    tires.on_reading(s, "psi", "rr", 0.0, T0, "2026-11-01")    # a dead sensor's 0 is not a reading
    assert tires.summary(s, 30, None, T0.date(), True)["now"]["rr"] is None


def test_units():
    assert round(tires.to_psi(206.8, "kPa"), 1) == 30.0
    assert round(tires.to_psi(2.07, "bar"), 1) == 30.0
    assert tires.to_psi(30, "psi") == 30
    assert tires.to_f(0, "°C") == 32


def test_parked_reading_is_cold_only_when_rested_and_never_a_drive():
    s = tires.empty()
    drive(s, T0, {"fl": 30, "fr": 30, "rl": 30, "rr": 30})
    started = s["drive"]["started"]
    night = T0 + timedelta(hours=16)                  # next day, parked overnight
    d2 = night.date().isoformat()
    tires.on_parked(s, "psi", "fl", 28.0, night, d2, rested=False)
    assert "fl" not in tires._day(s, d2)["cold"]      # not rested: kept, not called cold
    tires.on_parked(s, "psi", "fl", 27.5, night + timedelta(hours=6), d2, rested=True)
    tires.on_parked(s, "psi", "fl", 27.0, night + timedelta(hours=7), d2, rested=True)
    assert tires._day(s, d2)["cold"]["fl"] == 27.5    # the day's FIRST rested reading
    assert s["drive"]["started"] == started           # parked readings never start a drive
    assert s["parked"]["psi"]["fl"] == 27.0 and len(s["reads"]) == 3
    tires.on_parked(s, "psi", "rr", 0.0, night, d2, rested=True)   # a silent sensor is no reading
    assert "rr" not in tires._day(s, d2)["cold"]
