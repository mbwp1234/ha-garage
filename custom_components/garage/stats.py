"""Fuel economy, fill-ups and the battery at rest, learned from the vehicle's own sensors.

Plain Python, no Home Assistant imports. The state is a small dict the integration keeps
in `stats.json` beside the log:

    fuel_last   the last real tank reading {litres, odometer, at}; survives the dongle sleeping
    refuels     detected fill-ups {at, odometer, before, after}
    rest        battery voltage at rest {at, v}: the last reading before the dongle slept

Nothing here is ever a zero standing in for a missing reading: a value that cannot be
known yet is None, and the caller draws it as missing.
"""
from __future__ import annotations

from typing import Any

L_PER_GAL = 3.785411784
MAX_REFUELS = 60
MAX_REST = 120


def empty() -> dict[str, Any]:
    return {"version": 2, "fuel_last": None, "refuels": [], "rest": []}


def refuel_threshold(tank_l: float | None) -> float:
    """A rise this big between two readings is a fill-up, not fuel sloshing in the tank."""
    return max(8.0, 0.10 * tank_l) if tank_l else 8.0


STOP_S = 180          # readings only stop while the engine is off; pumping takes longer than this
CONFIRM = 4           # readings after a stop whose median must hold the rise
RECENT = 9            # readings the level is the median of


def _ts(at: Any) -> float | None:
    from datetime import datetime
    try:
        return datetime.fromisoformat(str(at).replace("Z", "+00:00")).timestamp()
    except ValueError:
        return None


def _median(xs: list[float]) -> float:
    xs = sorted(xs)
    n = len(xs)
    return xs[n // 2] if n % 2 else (xs[n // 2 - 1] + xs[n // 2]) / 2


def on_fuel(state: dict[str, Any], litres: float, odometer: float | None, at: str,
            tank_l: float | None) -> dict[str, Any] | None:
    """Feed one tank reading. Returns the fill-up event once one is confirmed.

    A tank sender sloshes: on 2026-12-02 a low tank read anywhere from 6.5 to 24 L within
    minutes of driving, and three jumps were taken for fill-ups. So a fill-up must
      1. happen across a STOP: readings only pause while the engine is off (>= STOP_S apart),
         and nobody refuels a moving truck;
      2. hold: the median of the first CONFIRM readings after the stop is still a rise of at
         least the threshold over the level before it.
    The level itself is the median of the last RECENT readings since the engine started.

    A reading of exactly 0 is the dongle waking before the ECU answers (2026-12-05 18:59:
    0.0 between 8.5 L and 10 L), not an empty tank - a truck on 0 L does not run - and it is
    dropped. Taken as a level, it made the next ordinary reading look like a fill-up from 0."""
    if litres is None or litres <= 0:
        return None
    last = state.get("fuel_last")
    recent = list(state.get("fuel_recent") or [])
    pend = state.get("fuel_pending")
    now, prev = _ts(at), _ts(last["at"]) if last else None
    stopped = now is not None and prev is not None and now - prev >= STOP_S
    event = None
    if pend and stopped:
        # Stopped again before the rise was confirmed (2026-12-05: a stop at 19:04, the pump at
        # 19:14). The first stop's rise did not hold long enough to judge; this stop is judged
        # on its own below, or the real fill-up is swallowed into the first one's readings.
        pend = None
    if pend:
        pend["after"].append(litres)
        if len(pend["after"]) >= CONFIRM:
            after = _median(pend["after"])
            if after - pend["before"] >= refuel_threshold(tank_l):
                event = {"at": pend["at"], "odometer": pend["odometer"],
                         "before": round(pend["before"], 1), "after": round(after, 1)}
                state.setdefault("refuels", []).append(event)
                state["refuels"] = state["refuels"][-MAX_REFUELS:]
            pend = None
    elif stopped and last is not None and litres - float(last["litres"]) >= refuel_threshold(tank_l):
        pend = {"at": at, "odometer": odometer, "before": float(last["litres"]), "after": [litres]}
    if stopped:
        recent = []                       # a new drive: the level starts from a still tank
    recent = (recent + [litres])[-RECENT:]
    state["fuel_recent"] = recent
    state["fuel_pending"] = pend
    state["fuel_last"] = {"litres": round(_median(recent), 1), "odometer": odometer, "at": at}
    return event


# A battery at rest reads 12.9 V at most; anything higher is the alternator charging it.
CHARGING_V = 13.0


def on_battery_sleep(state: dict[str, Any], volts: float, at: str) -> None:
    """The dongle's last voltage before it went quiet — normally a few minutes after shutdown.

    It also goes quiet mid-drive, when the truck leaves home Wi-Fi with the engine running;
    that last reading is the alternator (13.8 V), not the battery, and is dropped."""
    if volts is None or not 9.0 <= volts < CHARGING_V:
        return
    rest = state.setdefault("rest", [])
    sample = {"at": at, "v": round(volts, 2)}
    # Since v0.17.1 the dongle wakes every hour while parked, so it goes quiet many times per
    # parked spell. One spell is one sample: each later sleep replaces it with a more settled
    # reading. A charging reading (on_battery_reading) opens the next spell. `off` is the
    # spell's first sleep (about when the engine stopped): a sample under SETTLED_S after it
    # is still surface charge.
    if state.get("rest_open") and rest:
        sample["off"] = rest[-1].get("off") or rest[-1]["at"]
        rest[-1] = sample
    else:
        sample["off"] = at
        rest.append(sample)
    state["rest_open"] = True
    state["rest"] = rest[-MAX_REST:]


SETTLED_S = 2 * 3600       # surface charge is gone a couple of hours after the engine stops


def settled(r: dict[str, Any]) -> bool:
    """A rest sample taken long enough after shutdown to be the battery, not surface charge.
    Samples before v0.23.0 carry no `off` and are taken as they are."""
    a, o = _ts(r.get("at")), _ts(r.get("off"))
    return o is None or a is None or a - o >= SETTLED_S


def rest_now(state: dict[str, Any]) -> dict[str, Any] | None:
    """The newest settled sample, else the newest at all (labelled by `settled`)."""
    rest = state.get("rest") or []
    for r in reversed(rest):
        if settled(r):
            return r
    return rest[-1] if rest else None


def on_battery_reading(state: dict[str, Any], volts: float) -> bool:
    """A live reading. The alternator charging closes the parked spell; True when it did."""
    if volts >= CHARGING_V and state.get("rest_open"):
        state["rest_open"] = False
        return True
    return False


def clean(state: dict[str, Any]) -> dict[str, Any]:
    """Drop rest samples taken while charging (recorded before v0.10.0 checked for it), and,
    once, the fill-ups that were tank slosh (recorded before v0.17.0 required a stop): those
    came in bursts minutes apart, and nobody fills a tank twice inside an hour."""
    state["rest"] = [r for r in state.get("rest", []) if isinstance(r.get("v"), (int, float)) and r["v"] < CHARGING_V]
    if int(state.get("version") or 1) < 2:
        refs = state.get("refuels") or []
        ts = [_ts(r.get("at")) for r in refs]
        burst = set()
        for i in range(len(refs)):
            for j in range(len(refs)):
                if i != j and ts[i] is not None and ts[j] is not None and abs(ts[i] - ts[j]) < 3600:
                    burst.add(i)
        state["refuels"] = [r for i, r in enumerate(refs) if i not in burst]
        state["version"] = 2
    return state


def economy(state: dict[str, Any], tank_l: float | None, odometer: float | None = None,
            litres_now: float | None = None, last_n: int = 3) -> dict[str, Any]:
    """Miles per gallon from tank-to-tank segments that used at least a quarter tank.

    A segment runs from one fill-up (its level AFTER) to the next (its level BEFORE). The
    open segment since the last fill-up counts too once a quarter tank is gone. The newest
    `last_n` segments are averaged weighted by miles. None until a segment qualifies.
    """
    refs = [r for r in state.get("refuels", []) if r.get("odometer") is not None]
    floor_l = 0.25 * tank_l if tank_l else 15.0
    segs: list[tuple[float, float]] = []
    tanks: list[dict[str, Any]] = []
    for a, b in zip(refs, refs[1:]):
        used = float(a["after"]) - float(b["before"])
        miles = float(b["odometer"]) - float(a["odometer"])
        if used >= floor_l and miles > 0:
            segs.append((miles, used))
            tanks.append({"at": b["at"], "miles": round(miles), "mpg": round(miles / (used / L_PER_GAL), 1)})
    if refs and odometer is not None and litres_now is not None:
        a = refs[-1]
        used = float(a["after"]) - float(litres_now)
        miles = float(odometer) - float(a["odometer"])
        if used >= floor_l and miles > 0:
            segs.append((miles, used))
    segs = segs[-last_n:]
    tanks = tanks[-12:]
    if not segs:
        return {"mpg": None, "segments": 0, "tanks": tanks}
    miles = sum(m for m, _ in segs)
    gal = sum(u for _, u in segs) / L_PER_GAL
    return {"mpg": round(miles / gal, 1) if gal > 0 else None, "segments": len(segs), "tanks": tanks}


def range_miles(litres: float | None, mpg: float | None) -> float | None:
    if litres is None or mpg is None:
        return None
    return round(litres / L_PER_GAL * mpg)
