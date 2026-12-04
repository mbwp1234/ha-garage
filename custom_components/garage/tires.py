"""Tire pressures learned from the vehicle's TPMS sensors.

Plain Python, no Home Assistant imports. The state lives in `stats.json` under "tires":

    drive    the drive in progress or last seen: start, whether the vehicle had rested before it
             (`rested`), the first reading of each tire (`start`), the latest (`warm`), temps
    days     one record per local day: `cold` (the first reading after a 3 h rest, the number a
             placard is written for), `warm` (the last reading that day), `temp`
    repairs  {pos, d}: a repaired tire's leak history starts again from that day
    parked   the newest reading taken with the engine off: {at, psi, temp}
    reads    every engine-off reading, newest last (capped): {at, pos, kind, v}

A tire is only compared with the other three: a cold morning drops all four together, and
that is weather, not a leak. Nothing here is ever a zero standing in for a missing reading.
"""
from __future__ import annotations

from datetime import date, datetime, timedelta
from statistics import median
from typing import Any

POS = ("fl", "fr", "rl", "rr")
NAMES = {"fl": "Front left", "fr": "Front right", "rl": "Rear left", "rr": "Rear right"}
COLD_REST = timedelta(hours=3)        # sat this long: the tires are at air temperature
NEW_DRIVE = timedelta(minutes=45)     # a gap this long is a new drive (readings arrive only on change)
MAX_DAYS = 60
WINDOW_DAYS = 30
LEAK_PSI = 3.0                        # this much more than the other three have lost
LOW_UNDER = 4.0                       # this far under the placard, cold, is low

KPA_PER_PSI = 6.894757


def to_psi(value: float, unit: str | None) -> float:
    u = (unit or "").lower()
    if u == "kpa":
        return value / KPA_PER_PSI
    if u == "bar":
        return value * 14.5037738
    return value


def to_f(value: float, unit: str | None) -> float:
    return value * 9 / 5 + 32 if unit in ("°C", "C", "degC") else value


def empty() -> dict[str, Any]:
    return {"drive": None, "days": [], "repairs": []}


def _dt(s: str | None) -> datetime | None:
    try:
        return datetime.fromisoformat(s) if s else None
    except ValueError:
        return None


def _day(state: dict[str, Any], d: str) -> dict[str, Any]:
    days = state.setdefault("days", [])
    if days and days[-1]["d"] == d:
        return days[-1]
    for rec in days:
        if rec["d"] == d:
            return rec
    rec = {"d": d, "cold": {}, "warm": {}, "temp": {}}
    days.append(rec)
    days.sort(key=lambda r: r["d"])
    del days[:-MAX_DAYS]
    return rec


def on_reading(state: dict[str, Any], kind: str, pos: str, value: float, at: datetime, local_day: str) -> None:
    """Feed one real reading: kind "psi" (already in psi) or "temp" (already in °F)."""
    if pos not in POS or value is None:
        return
    if kind == "psi" and not 1.0 <= value <= 90.0:
        return
    drive = state.get("drive")
    last = _dt(drive.get("last_at")) if drive else None
    if drive is None or last is None or at - last > NEW_DRIVE:
        # The very first reading ever has no rest behind it that we saw: not called cold.
        rested = last is not None and at - last >= COLD_REST
        drive = {"started": at.isoformat(timespec="seconds"), "rested": rested, "start": {}, "warm": {}, "temp": {}}
        state["drive"] = drive
    drive["last_at"] = at.isoformat(timespec="seconds")
    rec = _day(state, local_day)
    v = round(value, 1)
    if kind == "temp":
        drive["temp"][pos] = v
        rec["temp"][pos] = v
        return
    first = pos not in drive["start"]
    if first:
        drive["start"][pos] = v
        if drive["rested"] and pos not in rec["cold"]:
            rec["cold"][pos] = v
    drive["warm"][pos] = v
    rec["warm"][pos] = v


def on_parked(state: dict[str, Any], kind: str, pos: str, value: float, at: datetime, local_day: str,
              rested: bool) -> None:
    """Feed one reading taken with the engine OFF (a parked dongle's wake). It never starts or
    extends a drive. `rested`: the engine has been off COLD_REST or longer (the caller knows,
    from the dongle's voltage), which makes it the day's cold reading if the day has none yet.
    Either way it is kept in `parked` and `reads`."""
    if pos not in POS or value is None:
        return
    if kind == "psi" and not 1.0 <= value <= 90.0:
        return
    v = round(value, 1)
    pk = state.get("parked") or {}
    prev = _dt(pk.get("at"))
    if prev is None or at - prev > NEW_DRIVE:        # a new wake: start a fresh set
        pk = {}
    pk = {"at": at.isoformat(timespec="seconds"), "rested": rested,
          "psi": dict(pk.get("psi") or {}), "temp": dict(pk.get("temp") or {})}
    pk["psi" if kind == "psi" else "temp"][pos] = v
    state["parked"] = pk
    reads = state.setdefault("reads", [])
    reads.append({"at": pk["at"], "pos": pos, "kind": kind, "v": v, "rested": rested})
    del reads[:-400]
    rec = _day(state, local_day)
    if kind == "temp":
        rec["temp"].setdefault(pos, v)
        return
    if rested and pos not in rec["cold"]:
        rec["cold"][pos] = v


def mark_repaired(state: dict[str, Any], pos: str, local_day: str) -> None:
    if pos in POS:
        state.setdefault("repairs", []).append({"pos": pos, "d": local_day})
        state["repairs"] = state["repairs"][-40:]


def _repaired_on(state: dict[str, Any], pos: str) -> str:
    ds = [r["d"] for r in state.get("repairs", []) if r.get("pos") == pos]
    return max(ds) if ds else ""


def leak(state: dict[str, Any], today: date) -> dict[str, Any] | None:
    """The tire that has lost the most pressure RELATIVE to the other three, cold to cold,
    over the last 30 days. None when nothing has lost LEAK_PSI more than its siblings."""
    since = (today - timedelta(days=WINDOW_DAYS)).isoformat()
    days = [r for r in state.get("days", []) if r["d"] >= since and r.get("cold")]
    worst = None
    for p in POS:
        cut = _repaired_on(state, p)
        series = [(r["d"], r["cold"][p]) for r in days if p in r["cold"] and r["d"] >= cut]
        if len(series) < 2:
            continue
        latest_d, latest = series[-1]
        peak = max(v for _, v in series[:-1])
        peak_d = max(d for d, v in series[:-1] if v == peak)
        drop = latest - peak
        if drop >= 0:
            continue
        rec_peak = next(r for r in days if r["d"] == peak_d)
        rec_now = next(r for r in days if r["d"] == latest_d)
        others = [rec_now["cold"][q] - rec_peak["cold"][q] for q in POS
                  if q != p and q in rec_now["cold"] and q in rec_peak["cold"]]
        if not others:
            continue                     # nothing to tell weather from a leak with
        rel = drop - median(others)
        if rel <= -LEAK_PSI and (worst is None or rel < worst["rel"]):
            worst = {"pos": p, "drop": round(drop, 1), "rel": round(rel, 1),
                     "days": (date.fromisoformat(latest_d) - date.fromisoformat(peak_d)).days, "from": peak_d}
    return worst


def summary(state: dict[str, Any], placard: float | None, light: float | None, today: date,
            configured: bool) -> dict[str, Any]:
    """What both the panel and the Home card draw. `now[pos]` is the newest COLD reading when one
    exists (the number the placard is written for), else the start of the latest drive with
    `cold: False` so it is labelled for what it is."""
    if light is None and placard:
        light = round(placard * 0.75)
    drive = state.get("drive") or {}
    days = state.get("days", [])
    now: dict[str, Any] = {}
    for p in POS:
        hit = next(((r["d"], r["cold"][p]) for r in reversed(days) if p in r.get("cold", {})), None)
        start = (drive.get("start") or {}).get(p)
        if hit and (start is None or hit[0] >= (drive.get("started") or "")[:10]):
            now[p] = {"psi": hit[1], "cold": True, "d": hit[0]}
        elif start is not None:
            now[p] = {"psi": start, "cold": False, "d": (drive.get("started") or "")[:10]}
        else:
            now[p] = None
    low = []
    for p in POS:
        r = now[p]
        if r and placard and r["cold"] and r["psi"] <= placard - LOW_UNDER:
            low.append(p)
    lk = leak(state, today)
    since = (today - timedelta(days=WINDOW_DAYS)).isoformat()
    hist = [{"d": r["d"], "cold": r.get("cold", {})} for r in days if r["d"] >= since]
    return {
        "configured": configured, "placard": placard, "light": light,
        "now": now, "warm": dict(drive.get("warm") or {}), "temp": dict(drive.get("temp") or {}),
        "drive_at": drive.get("started"), "drive_rested": drive.get("rested"),
        "low": low, "flat": [p for p in POS if now[p] and light and now[p]["psi"] <= light],
        "leak": lk, "days": hist,
    }
