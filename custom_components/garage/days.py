"""A day of driving, read from the dongle's SD-card copy (`sdlog/<YYYY-MM-DD>.jsonl`).

The card is the one record that has every drive: HA hears the truck only when the dongle can
reach it, so a drive on a network that cannot (the phone hotspot off) is a hole in HA and a
line in the card. A day here is what a person would say about it: how far, how long behind
the wheel, how many trips, the fuel it took, and the hottest the engine ran.

Plain Python, no Home Assistant imports. Units in, as the card writes them: ODOMETER km,
FUEL_L litres, COOLANT_TMP degrees C, batt_voltage volts. Out: miles, gallons, degrees F.

A summary is cached beside the day's file (`sdlog/days/<day>.json`) and rebuilt whenever the
day file is newer, so a finished day is read once and today is re-read after every pull.

    {"d": "2026-12-05", "mi": 199.5, "drive_s": 15900, "starts": 15,
     "drives": [{"a": epoch_s, "b": epoch_s, "mi": 79.0, "gal": 4.2|None}, ...],
     "gal": 15.5|None, "mpg": 12.9|None, "cool_max_f": 212|None,
     "volt_min": 11.55|None, "volt_max": 13.97|None, "from": epoch_s, "through": epoch_s, "v": VERSION}

`from` is the card's first reading that day: a day it started recording part-way through
(the first day, a card swapped) does not know the morning, and the panel says so.

A zero and a missing reading never look the same: no fuel readings is `gal: None`, not 0,
and a day the card has no file for is absent, not a day of zero miles.
"""
from __future__ import annotations

import json
from pathlib import Path
from typing import Any

VERSION = 3
KM = 0.621371
GAL = 3.785411784
GAP_S = 180            # silence between two ignition-on readings longer than this ends a run
MIN_DRIVE_MI = 0.2     # a run that covered less than this was a start, not a drive
EDGE = 8               # fuel readings averaged at each end of a drive: the tank sloshes
# Fuel from the mass airflow sensor (PID 0110, g/s): grams of air / stoichiometric ratio
# (14.7, closed loop) / grams per US gallon of gasoline (~2,800). An estimate, drawn with ≈,
# but it measures every drive, where the cluster's tank sender moves in 0.5 L steps.
AFR = 14.7
G_PER_GAL = 2800.0
MAF_GAP_S = 30         # two MAF readings further apart than this are not integrated across


def _rows(p: Path):
    with open(p, encoding="utf-8") as fh:
        for line in fh:
            try:
                t, name, v = json.loads(line)
            except (ValueError, TypeError):
                continue
            if isinstance(t, (int, float)) and isinstance(v, (int, float)) and not isinstance(v, bool):
                yield float(t), name, float(v)


def _median(xs: list[float]) -> float:
    s = sorted(xs)
    n = len(s)
    return s[n // 2] if n % 2 else (s[n // 2 - 1] + s[n // 2]) / 2


def summarize(rows) -> dict[str, Any] | None:
    """One day's rows ([t, name, value], any order) -> the summary, or None when the card
    has nothing for it but a sleeping battery."""
    odo: list[tuple[float, float]] = []
    run_t: list[tuple[float, float]] = []
    fuel: list[tuple[float, float]] = []
    cool: list[float] = []
    volt: list[float] = []
    maf: list[tuple[float, float]] = []
    last = first = None
    for t, name, v in rows:
        last = t if last is None or t > last else last
        first = t if first is None or t < first else first
        if name == "ODOMETER" and v > 0:
            odo.append((t, v))
        elif name == "ENGINE_RUNTIME":
            run_t.append((t, v))
        elif name == "FUEL_L" and v > 0:          # a wake-up reads 0 before the gauge settles
            fuel.append((t, v))
        elif name == "COOLANT_TMP" and -40 < v < 150:
            cool.append(v)
        elif name == "batt_voltage" and 6 < v < 17:
            volt.append(v)
        elif name == "MAF" and 0 <= v < 700:
            maf.append((t, v))
    if last is None:
        return None
    odo.sort()
    run_t.sort()
    fuel.sort()
    maf.sort()
    # Odometers do not run backwards. The ECU's PID 01A6 steps back 0.1-0.4 km now and then,
    # and a card page copied twice (before v0.23.0) spliced in a stretch from minutes earlier:
    # keep the highest reading so far, so neither shows up as negative or doubled miles.
    mono, top = [], None
    for t, v in odo:
        if top is None or v >= top:
            top = v
            mono.append((t, v))
    odo = mono

    # Ignition-on spans: the odometer is only read with the ignition on. A run ends at a
    # silence, or where the engine's own run timer goes back to zero (a restart).
    spans: list[list[float]] = []
    for t, _ in odo:
        if spans and t - spans[-1][1] <= GAP_S:
            spans[-1][1] = t
        else:
            spans.append([t, t])
    cuts = [t for (t0, a), (t, b) in zip(run_t, run_t[1:]) if b + 5 < a and t - t0 <= GAP_S]
    for c in cuts:
        for i, sp in enumerate(spans):
            if sp[0] < c <= sp[1]:
                spans[i:i + 1] = [[sp[0], c - 0.001], [c, sp[1]]]
                break

    def odo_in(a, b):
        return [v for t, v in odo if a <= t <= b]

    def fuel_in(a, b):
        return [v for t, v in fuel if a <= t <= b]

    def maf_gal(a, b):
        pts = [(t, v) for t, v in maf if a <= t <= b]
        if len(pts) < 2:
            return None
        grams = sum((t1 - t0) * (v0 + v1) / 2 for (t0, v0), (t1, v1) in zip(pts, pts[1:]) if t1 - t0 <= MAF_GAP_S)
        return grams / AFR / G_PER_GAL

    drives = []
    for a, b in spans:
        o = odo_in(a, b)
        mi = (max(o) - min(o)) * KM if o else 0.0
        if mi < MIN_DRIVE_MI:
            continue
        f = fuel_in(a, b)
        gal = None
        if len(f) >= 2 * EDGE:
            gal = max(0.0, _median(f[:EDGE]) - _median(f[-EDGE:])) / GAL
        gm = maf_gal(a, b)
        drives.append({"a": round(a), "b": round(b), "mi": round(mi, 1),
                       "gal": None if gal is None else round(gal, 2),
                       "gal_maf": None if gm is None else round(gm, 3)})

    mi = sum(d["mi"] for d in drives)
    # Miles also move between runs the card split (a restart mid-trip); the odometer's own
    # first and last reading of the day is the truth for the total.
    if odo:
        mi = max(mi, (odo[-1][1] - odo[0][1]) * KM) if drives else 0.0
    have = [d["gal"] for d in drives if d["gal"] is not None]
    # No drives on a day the card recorded is a day that burned nothing: a measured zero.
    gal = sum(have) if have else (0.0 if not drives else None)
    measured_mi = sum(d["mi"] for d in drives if d["gal"] is not None)
    mpg = measured_mi / gal if gal and gal > 0.3 and measured_mi > 5 else None
    maf_d = [d for d in drives if d["gal_maf"] is not None]
    gal_maf = sum(d["gal_maf"] for d in maf_d) if maf_d else None
    mi_maf = sum(d["mi"] for d in maf_d)
    return {
        "d": None, "mi": round(mi, 1), "drive_s": int(sum(d["b"] - d["a"] for d in drives)),
        "starts": len(spans), "drives": drives,
        "gal": None if gal is None else round(gal, 1),
        "mpg": None if mpg is None else round(mpg, 1),
        "gal_maf": None if gal_maf is None else round(gal_maf, 3), "mi_maf": round(mi_maf, 1),
        "cool_max_f": round(max(cool) * 9 / 5 + 32) if cool else None,
        "volt_min": round(min(volt), 2) if volt else None,
        "volt_max": round(max(volt), 2) if volt else None,
        "from": round(first), "through": round(last), "v": VERSION,
    }


def day(root: Path, d: str) -> dict[str, Any] | None:
    """The summary for one local day, from the cache when the day file has not changed."""
    src = root / "sdlog" / f"{d}.jsonl"
    if not src.is_file():
        return None
    dst = root / "sdlog" / "days" / f"{d}.json"
    try:
        if dst.stat().st_mtime >= src.stat().st_mtime:
            got = json.loads(dst.read_text(encoding="utf-8"))
            if isinstance(got, dict) and got.get("v") == VERSION:
                return got
    except (OSError, ValueError):
        pass
    s = summarize(_rows(src))
    if s is None:
        return None
    s["d"] = d
    dst.parent.mkdir(parents=True, exist_ok=True)
    tmp = dst.with_suffix(".tmp")
    tmp.write_text(json.dumps(s, separators=(",", ":")), encoding="utf-8")
    tmp.replace(dst)
    return s


def maf_economy(summaries: list[dict[str, Any]], min_mi: float = 50.0) -> dict[str, Any] | None:
    """Miles per gallon over the given days' drives that had airflow readings: None until
    they add up to `min_mi` (a short sample is a guess)."""
    mi = sum(s.get("mi_maf") or 0 for s in summaries if s.get("gal_maf") is not None)
    gal = sum(s.get("gal_maf") or 0 for s in summaries if s.get("gal_maf") is not None)
    if mi < min_mi or gal <= 0:
        return None
    return {"mpg": round(mi / gal, 1), "mi": round(mi), "gal": round(gal, 1),
            "days": sum(1 for s in summaries if s.get("gal_maf") is not None)}


def recent(root: Path, today: str, n: int) -> list[dict[str, Any]]:
    """Summaries for the last n local days that the card has a file for, oldest first."""
    from datetime import date, timedelta
    t = date.fromisoformat(today)
    out = []
    for i in range(n - 1, -1, -1):
        s = day(root, (t - timedelta(days=i)).isoformat())
        if s is not None:
            out.append(s)
    return out
