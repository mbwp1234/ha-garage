"""How each drive was driven, read from the dongle's SD-card copy (`sdlog/<YYYY-MM-DD>.jsonl`).

Plain Python, no Home Assistant imports. Built from what the card really holds (checked against
the Tacoma's drives of 2026-12-22):

  SPEED       km/h, every ~2 s while the engine runs (both cars)
  PEDAL       accelerator %, every ~2 s (the Kona only; the Tacoma has no such row)
  IMU_BUMP    g, one row per bump the dongle's motion sensor felt (rule `garage_bump`, written by
              tools/wican-bump-log.py); the value is missing/non-numeric when the sensor's live
              data was off, so a bump with no strength still counts as a bump
  IMU_MOTION  a constant 1 each time the car starts or stops moving (rule `garage_motion`): its presence on a day is the proof
              that bump logging was on, so a day without it says "not recorded", never "smooth"

Acceleration and braking are the change in SPEED between two readings ~2 s apart. That
averages a jab of the pedal over two seconds, so the numbers read lower than a peak an
accelerometer would see; they are compared drive to drive and car to car on the same footing.
They measure along the road only: a curvy road does not raise them (cornering is sideways and
the card has no sideways reading), so no route correction is needed for these scores. When
cornering arrives (the live stream), it must be scored against the route's own history.

A drive:
    {"a": epoch_s, "b": epoch_s, "mi": 6.2, "max_mph": 60,
     "accel": {"p95": 0.12, "peak": 0.25, "firm": 2, "hard": 0},     # g; firm >= 0.20, hard >= 0.30
     "brake": {...same, as positive g...},
     "launch": {"30": 8.1, "45": 12.1, "60": None},                    # best from a stop, seconds
     "pedal": {"p95": 38.0, "max": 71.0} | None,                       # None: the car has no pedal row
     "bumps": {"n": 4, "max": 0.62, "per_mi": 0.65} | None,            # None: bump logging was off
     "smooth": 91,                                                      # 0-100, see score()
     "coffee": true}                                                    # no hard jolt, no big bump
Day: {"d", "drives": [...], "parked_bumps": [{"t", "g"}], "logged": bool, "v"}
"""
from __future__ import annotations

import json
from pathlib import Path
from typing import Any
from uuid import uuid4

VERSION = 1
KM = 0.621371
G = 9.80665
GAP_S = 120            # SPEED silence longer than this ends a drive
MAX_DT = 3.5           # two speed readings further apart than this are not differenced
MIN_MI = 0.2
FIRM_G = 0.20
HARD_G = 0.30
COFFEE_G = HARD_G      # a coffee survives anything under a hard jolt...
COFFEE_BUMP_G = 0.5    # ...and any bump under half a g
LAUNCH_MPH = (30, 45, 60)
LAUNCH_MAX_S = {30: 15, 45: 25, 60: 40}   # slower than this from a stop is a crawl, not a launch
PARK_PAD_S = 60        # bumps this close to a drive belong to it, not to the parked car


def _rows(p: Path):
    """[t, name, value] rows; unlike days.py, a non-numeric value is kept (IMU_MOTION, a bump
    logged without its strength)."""
    with open(p, encoding="utf-8") as fh:
        for line in fh:
            try:
                t, name, v = json.loads(line)
            except (ValueError, TypeError):
                continue
            if isinstance(t, (int, float)) and isinstance(name, str):
                yield float(t), name, v


def _num(v):
    if isinstance(v, bool):
        return None
    if isinstance(v, (int, float)):
        return float(v)
    try:
        return float(v)
    except (TypeError, ValueError):
        return None


def _pct(xs: list[float], p: float) -> float | None:
    if not xs:
        return None
    s = sorted(xs)
    return s[min(len(s) - 1, int(p * len(s)))]


def _launches(sp: list[tuple[float, float]]) -> dict[str, float | None]:
    """Best time from standing to each of LAUNCH_MPH, interpolated between readings."""
    best: dict[str, float | None] = {str(m): None for m in LAUNCH_MPH}
    for i, (t0, v0) in enumerate(sp):
        if v0 > 0.5:
            continue
        # leave from the LAST zero before the car moves
        if i + 1 < len(sp) and sp[i + 1][1] <= 0.5:
            continue
        prev = (t0, v0)
        for t1, v1 in sp[i + 1:]:
            if t1 - t0 > LAUNCH_MAX_S[60] or v1 <= 0.5 or t1 - prev[0] > MAX_DT:
                break
            for m in LAUNCH_MPH:
                k = m / KM
                if prev[1] < k <= v1:
                    tc = prev[0] + (t1 - prev[0]) * (k - prev[1]) / (v1 - prev[1])
                    s = round(tc - t0, 1)
                    if s > LAUNCH_MAX_S[m]:
                        continue
                    if best[str(m)] is None or s < best[str(m)]:
                        best[str(m)] = s
            if v1 < prev[1] - 3:        # it eased off: the pull is over
                break
            prev = (t1, v1)
    return best


def score(accel: dict, brake: dict, minutes: float) -> int:
    """0-100, higher is smoother. Starts at 100; takes off for a hard-edged typical change
    (the 95th percentile of either direction above 0.15 g) and for firm and hard moments per
    ten minutes of driving. Calibrated on the Tacoma's town drives of 2026-12-22 (no hard
    moment, a few firm ones) scoring 80-90."""
    p = max(accel.get("p95") or 0, brake.get("p95") or 0)
    per10 = 10.0 / max(minutes, 1.0)
    firm = (accel["firm"] + brake["firm"]) * per10
    hard = (accel["hard"] + brake["hard"]) * per10
    s = 100 - 200 * max(0.0, p - 0.15) - 3 * firm - 15 * hard
    return int(max(0, min(100, round(s))))


def _side(gs: list[float]) -> dict[str, Any]:
    return {"p95": None if not gs else round(_pct(gs, 0.95), 3),
            "peak": round(max(gs), 3) if gs else 0.0,
            "firm": sum(1 for g in gs if g >= FIRM_G),
            "hard": sum(1 for g in gs if g >= HARD_G)}


def summarize(rows) -> dict[str, Any] | None:
    sp: list[tuple[float, float]] = []
    pedal: list[tuple[float, float]] = []
    bumps: list[tuple[float, float | None]] = []
    logged = False
    for t, name, v in rows:
        if name == "SPEED":
            n = _num(v)
            if n is not None and 0 <= n < 300:
                sp.append((t, n))
        elif name == "PEDAL":
            n = _num(v)
            if n is not None and 0 <= n <= 100:
                pedal.append((t, n))
        elif name == "IMU_BUMP":
            logged = True
            g = _num(v)
            bumps.append((t, g if g is not None and 0 <= g < 16 else None))
        elif name == "IMU_MOTION":
            logged = True
    if not sp:
        return None
    sp.sort()
    pedal.sort()
    bumps.sort()

    runs: list[list[tuple[float, float]]] = [[sp[0]]]
    for a, b in zip(sp, sp[1:]):
        if b[0] - a[0] > GAP_S:
            runs.append([])
        runs[-1].append(b)

    drives = []
    for r in runs:
        km = sum((b[0] - a[0]) * (a[1] + b[1]) / 2 / 3600 for a, b in zip(r, r[1:]) if b[0] - a[0] <= MAX_DT * 3)
        mi = km * KM
        if mi < MIN_MI:
            continue
        acc, brk = [], []
        for (t0, v0), (t1, v1) in zip(r, r[1:]):
            dt = t1 - t0
            if 0 < dt <= MAX_DT:
                g = (v1 - v0) / 3.6 / dt / G
                (acc if g > 0 else brk).append(abs(g))
        a, b = r[0][0], r[-1][0]
        accel, brake = _side(acc), _side(brk)
        ped = [v for t, v in pedal if a <= t <= b]
        bp = [g for t, g in bumps if a - PARK_PAD_S <= t <= b + PARK_PAD_S]
        bn = [g for g in bp if g is not None]
        bump = None
        if logged:
            bump = {"n": len(bp), "max": round(max(bn), 2) if bn else None,
                    "per_mi": round(len(bp) / mi, 2)}
        coffee = accel["hard"] == 0 and brake["hard"] == 0 and not (bn and max(bn) >= COFFEE_BUMP_G)
        drives.append({
            "a": round(a), "b": round(b), "mi": round(mi, 1),
            "max_mph": round(max(v for _, v in r) * KM),
            "accel": accel, "brake": brake, "launch": _launches(r),
            "pedal": {"p95": round(_pct(ped, 0.95), 1), "max": round(max(ped), 1)} if ped else None,
            "bumps": bump, "smooth": score(accel, brake, (b - a) / 60), "coffee": coffee,
        })

    def near_drive(t):
        return any(d["a"] - PARK_PAD_S <= t <= d["b"] + PARK_PAD_S for d in drives)

    parked = [{"t": round(t), "g": None if g is None else round(g, 2)} for t, g in bumps if not near_drive(t)]
    return {"d": None, "drives": drives, "parked_bumps": parked, "logged": logged, "v": VERSION}


def day(root: Path, d: str) -> dict[str, Any] | None:
    """One local day, cached in sdlog/motion/<day>.json until the day file changes."""
    src = root / "sdlog" / f"{d}.jsonl"
    if not src.is_file():
        return None
    dst = root / "sdlog" / "motion" / f"{d}.json"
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
    # The cache is a convenience: two screens asking at once, or a share that will not take the
    # write, must not cost the answer.
    tmp = dst.with_suffix(f".{uuid4().hex}.tmp")
    try:
        dst.parent.mkdir(parents=True, exist_ok=True)
        tmp.write_text(json.dumps(s, separators=(",", ":")), encoding="utf-8")
        tmp.replace(dst)
    except OSError:
        pass
    return s


def recent(root: Path, today: str, n: int) -> list[dict[str, Any]]:
    from datetime import date, timedelta
    t = date.fromisoformat(today)
    out = []
    for i in range(n - 1, -1, -1):
        s = day(root, (t - timedelta(days=i)).isoformat())
        if s is not None:
            out.append(s)
    return out


def records(days: list[dict[str, Any]]) -> dict[str, Any]:
    """Roll-ups over the given days (oldest first): best launches, the coffee streak (clean
    drives in a row up to the latest), the average smoothness, bumps per mile."""
    drives = [dv for d in days for dv in d.get("drives", [])]
    best: dict[str, Any] = {}
    for m in LAUNCH_MPH:
        k = str(m)
        got = [(dv["launch"][k], dv["a"]) for dv in drives if dv["launch"].get(k) is not None]
        best[k] = None if not got else {"s": min(got)[0], "at": min(got)[1]}
    streak = 0
    for dv in reversed(drives):
        if not dv["coffee"]:
            break
        streak += 1
    longest = cur = 0
    for dv in drives:
        cur = cur + 1 if dv["coffee"] else 0
        longest = max(longest, cur)
    mi = sum(dv["mi"] for dv in drives)
    smooth = None if not drives else round(sum(dv["smooth"] * dv["mi"] for dv in drives) / mi) if mi else None
    bumped = [dv for dv in drives if dv["bumps"] is not None]
    bmi = sum(dv["mi"] for dv in bumped)
    return {
        "drives": len(drives), "mi": round(mi, 1), "smooth": smooth,
        "launch": best, "coffee": {"streak": streak, "longest": longest,
                                   "clean": sum(1 for dv in drives if dv["coffee"])},
        "bumps_per_mi": round(sum(dv["bumps"]["n"] for dv in bumped) / bmi, 2) if bmi >= 1 else None,
        "bump_mi": round(bmi, 1),
    }
