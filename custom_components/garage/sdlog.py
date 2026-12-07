"""Readings the dongle wrote to its own SD card, pulled onto the share to fill gaps.

The live path is untouched: the dongle pushes to its HA integration, which owns the
`sensor.*` entities, the recorder history and every automation. This module never writes an
HA state or a recorder statistic. It copies the card's parameter log into the vehicle folder
(`sdlog/<YYYY-MM-DD>.jsonl`, one `[epoch_s, "PARAM", value]` per line, the dongle's native
units) and answers one question for the panel's charts: what did the card record inside a
span where HA has no reading (the sensor was unavailable)?

The WiCAN Pro's logger must write JSON lines or CSV for this: its export endpoint refuses
its SQLite and binary formats. Its protocol, as its own web UI uses it:

    GET /api/logger/export?stream=params&since=<file_epoch>:<byte>&limit=<n>[&name=<param>]
      {"_file": "dl_<epoch>.jsonl"}                       the file the rows below come from
      {"ts": <device ms>, "param": "<prefix>.<NAME>", "value": <number>}
      {"_cursor": "<file_epoch>:<byte>", "more": true|false}
    GET /api/fs/download?path=/sd/logs/clock.jsonl        clock journal (boots, steps)
    GET /api/rtc                                          {"time": iso, "valid": bool}

A row's `ts` is the device clock when it was written. The clock journal records each step
(an SNTP sync moving the clock by delta_ms) and which files it touched; a row written before
a step is shifted by it, exactly as the dongle's UI does (`journalShift`).

settings.json "sdlog" (all optional; url/password default to "tires" -> "poll"):

    {"url": "http://<dongle>", "password": "...", "every_min": 60, "after_stop_s": 180,
     "map": {"ODOMETER": "sensor.<vehicle>_odometer", "batt_voltage": "sensor.<...>", ...}}

Plain Python apart from the fetches, which take an aiohttp session.
"""
from __future__ import annotations

import base64
import json
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Iterable

DIR = "sdlog"
STATE_FILE = "state.json"
PAGE_ROWS = 2000
MAX_PAGES = 400            # one pull reads at most 800k rows; the rest waits for the next pull
MAX_POINTS = 800           # per entity per answer: a chart is ~300 px wide


def parse_config(cfg: Any, fallback: Any = None) -> dict[str, Any] | None:
    """The usable part of an "sdlog" block, or None when there is no dongle to ask."""
    cfg = cfg if isinstance(cfg, dict) else {}
    fb = fallback if isinstance(fallback, dict) else {}
    if cfg.get("enabled") is False:
        return None
    url = cfg.get("url") or fb.get("url")
    if not isinstance(url, str) or not url.strip():
        return None
    pw = cfg.get("password") if "password" in cfg else fb.get("password")
    mp = {str(k): v for k, v in (cfg.get("map") or {}).items() if isinstance(v, str) and v}
    try:
        every = max(10.0, float(cfg.get("every_min", 60)))
        after = max(0.0, float(cfg.get("after_stop_s", 180)))
    except (TypeError, ValueError):
        return None
    return {"url": url.strip().rstrip("/"), "password": pw or "", "every_min": every,
            "after_stop_s": after, "map": mp}


def short(param: str) -> str:
    """`car.ODOMETER` -> `ODOMETER`: map keys are the name after the last dot."""
    return param.rsplit(".", 1)[-1]


# ------------------------------------------------------------------ clock

def parse_journal(text: str) -> dict[str, list[dict[str, float | None]]]:
    """{file: [step...]} from clock.jsonl, as the dongle's UI builds it."""
    out: dict[str, list[dict[str, float | None]]] = {}
    origin: float | None = None
    for line in (text or "").splitlines():
        line = line.strip()
        if not line:
            continue
        try:
            e = json.loads(line)
        except ValueError:
            continue
        if not isinstance(e, dict):
            continue
        if e.get("ev") == "boot":
            origin = _f(e.get("ts"), 0.0) - _f(e.get("up_ms"), 0.0)
            continue
        if e.get("ev") not in ("valid", "step"):
            continue
        delta = _f(e.get("delta_ms"), 0.0)
        for f in e.get("files") or []:
            out.setdefault(str(f), []).append({"before": _f(e.get("ts_before"), None), "delta": delta,
                                                "origin": origin})
        if origin is not None:
            origin += delta
    return out


def shift(journal: dict[str, list[dict[str, Any]]], file: str | None, ts: float) -> float:
    t = ts
    for s in journal.get(file or "", []):
        before = s.get("before")
        if before is None:
            continue
        if t <= before and (s.get("origin") is None or t >= s["origin"] - 5000):
            t += s["delta"]
    return t


def rtc_offset_ms(rtc: Any, now: datetime) -> float:
    """How far the device clock is behind the wall clock right now (0 when it can't be read)."""
    if not isinstance(rtc, dict) or not isinstance(rtc.get("time"), str):
        return 0.0
    try:
        dev = datetime.fromisoformat(rtc["time"].replace("Z", "+00:00"))
    except ValueError:
        return 0.0
    return (now - dev).total_seconds() * 1000.0


# ------------------------------------------------------------------ export pages

def parse_page(text: str, file: str | None, journal: dict[str, Any], offset_ms: float,
               ) -> tuple[list[list[Any]], str | None, bool, str | None]:
    """(rows, cursor, more, file) from one export answer. A row is [epoch_s, PARAM, value].

    A value that is not a number is left out, never zeroed."""
    rows: list[list[Any]] = []
    cursor, more = None, False
    for line in (text or "").splitlines():
        if not line or line[0] != "{":
            continue
        try:
            o = json.loads(line)
        except ValueError:
            continue
        if "_cursor" in o:
            cursor, more = o.get("_cursor"), bool(o.get("more"))
            continue
        if "_file" in o:
            file = o.get("_file")
            continue
        ts, v, p = o.get("ts"), o.get("value"), o.get("param")
        if not _num(ts) or not _num(v) or not isinstance(p, str):
            continue
        wall = (shift(journal, file, float(ts)) + offset_ms) / 1000.0
        rows.append([round(wall, 3), short(p), v])
    return rows, cursor, more, file


def first_cursor(listing: Any, ext: str = ".jsonl") -> str | None:
    """`<epoch>:0` of the oldest log file on the card, from /api/fs/list?path=/sd/logs."""
    names = [e.get("name") for e in (listing or {}).get("entries", []) if isinstance(e, dict)]
    epochs = []
    for n in names:
        if isinstance(n, str) and n.startswith("dl_") and n.endswith(ext):
            try:
                epochs.append(int(n[3:-len(ext)]))
            except ValueError:
                pass
    return f"{min(epochs)}:0" if epochs else None


def cursor_file_alive(cursor: str | None, listing: Any) -> bool:
    """False when the file a saved cursor points into was deleted (the card rolled past it)."""
    if not cursor:
        return False
    epoch = cursor.split(":", 1)[0]
    names = [e.get("name") for e in (listing or {}).get("entries", []) if isinstance(e, dict)]
    return any(isinstance(n, str) and n.startswith(f"dl_{epoch}.") for n in names)


# ------------------------------------------------------------------ the share

def day_of(epoch_s: float, tz) -> str:
    return datetime.fromtimestamp(epoch_s, tz).date().isoformat()


def append_rows(root: Path, rows: Iterable[list[Any]], tz) -> int:
    """Append rows to their local day's file. Returns how many were written."""
    by_day: dict[str, list[str]] = {}
    for r in rows:
        by_day.setdefault(day_of(r[0], tz), []).append(json.dumps(r, separators=(",", ":")))
    n = 0
    if by_day:
        (root / DIR).mkdir(parents=True, exist_ok=True)
    for day, lines in by_day.items():
        with open(root / DIR / f"{day}.jsonl", "a", encoding="utf-8") as fh:
            fh.write("\n".join(lines) + "\n")
        n += len(lines)
    return n


DUP_S = 1.5    # the same parameter at the same value this close to its last reading: a copy


def dedupe_rows(rows: Iterable[tuple[float, str, float]]) -> list[list[Any]]:
    """Rows sorted by time with copies dropped. A card page pulled twice (an interrupted pull,
    before the cursor was saved per page) came back with a re-read clock offset, about a
    second later than the first copy, so the copies are near, not exact: a parameter repeating
    its own last value within DUP_S is the copy. A real repeat that close carries nothing new."""
    out: list[list[Any]] = []
    last: dict[str, tuple[float, float]] = {}
    for t, name, v in sorted(rows, key=lambda r: r[0]):
        prev = last.get(name)
        if prev is not None and prev[1] == v and t - prev[0] <= DUP_S:
            continue
        last[name] = (t, v)
        out.append([t, name, v])
    return out


def dedupe_day(root: Path, day: str) -> int:
    """Rewrite a day's file sorted and without copies. Returns how many rows were dropped."""
    p = root / DIR / f"{day}.jsonl"
    if not p.is_file():
        return 0
    rows = list(_day_rows(p))
    keep = dedupe_rows(rows)
    if len(keep) == len(rows) and all(a[0] <= b[0] for a, b in zip(rows, rows[1:])):
        return 0
    tmp = p.with_suffix(".tmp")
    tmp.write_text("".join(json.dumps(r, separators=(",", ":")) + "\n" for r in keep), encoding="utf-8")
    tmp.replace(p)
    return len(rows) - len(keep)


def days_of(rows: Iterable[list[Any]], tz) -> set[str]:
    return {day_of(r[0], tz) for r in rows}


def read_state(root: Path) -> dict[str, Any]:
    p = root / DIR / STATE_FILE
    try:
        return json.loads(p.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}


def write_state(root: Path, state: dict[str, Any]) -> None:
    (root / DIR).mkdir(parents=True, exist_ok=True)
    p = root / DIR / STATE_FILE
    tmp = p.with_suffix(".tmp")
    tmp.write_text(json.dumps(state, indent=2) + "\n", encoding="utf-8")
    tmp.replace(p)


LONG_S = 2 * 86400         # a span longer than this reads the per-minute summaries


def _day_rows(p: Path):
    with open(p, encoding="utf-8") as fh:
        for line in fh:
            try:
                t, name, v = json.loads(line)
            except (ValueError, TypeError):
                continue
            if _num(t) and _num(v):
                yield float(t), name, float(v)


def minute_rows(root: Path, day: str) -> list[list[Any]]:
    """The day's rows, the last reading of each parameter in each minute. Cached beside the
    day's file (`sdlog/min/<day>.json`) and rebuilt when the day file is newer: a 90-day chart
    reads 90 small files instead of every 2-second sample."""
    src = root / DIR / f"{day}.jsonl"
    if not src.is_file():
        return []
    dst = root / DIR / "min" / f"{day}.json"
    try:
        if dst.stat().st_mtime >= src.stat().st_mtime:
            return json.loads(dst.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        pass
    last: dict[tuple[str, int], list[Any]] = {}
    for t, name, v in _day_rows(src):
        last[(name, int(t // 60))] = [t, name, v]
    rows = sorted(last.values(), key=lambda r: r[0])
    dst.parent.mkdir(parents=True, exist_ok=True)
    tmp = dst.with_suffix(".tmp")
    tmp.write_text(json.dumps(rows, separators=(",", ":")), encoding="utf-8")
    tmp.replace(dst)
    return rows


def read_window(root: Path, params: set[str], start_s: float, end_s: float, tz) -> dict[str, list[list[float]]]:
    """{PARAM: [[epoch_s, value], ...]} strictly inside (start, end), sorted, duplicates dropped.
    Over LONG_S the answer is one reading per minute (a chart can't show finer anyway)."""
    out: dict[str, dict[float, float]] = {p: {} for p in params}
    coarse = end_s - start_s > LONG_S
    d0 = datetime.fromtimestamp(start_s, tz).date()
    d1 = datetime.fromtimestamp(end_s, tz).date()
    day = d0
    while day <= d1:
        p = root / DIR / f"{day.isoformat()}.jsonl"
        if p.is_file():
            rows = minute_rows(root, day.isoformat()) if coarse else _day_rows(p)
            for t, name, v in rows:
                if name in out and start_s < t < end_s:
                    out[name][float(t)] = float(v)
        day = date_add(day, 1)
    return {k: sorted([t, v] for t, v in d.items()) for k, d in out.items()}


def thin(points: list[list[float]], n: int = MAX_POINTS) -> list[list[float]]:
    """At most n points, keeping the first and last, evenly spaced by index."""
    if len(points) <= n:
        return points
    step = (len(points) - 1) / (n - 1)
    return [points[round(i * step)] for i in range(n)]


def headers(password: str) -> dict[str, str]:
    if not password:
        return {}
    return {"Authorization": "Basic " + base64.b64encode(("garage:" + password).encode()).decode()}


# ------------------------------------------------------------------ helpers

def date_add(d, days: int):
    from datetime import timedelta
    return d + timedelta(days=days)


def _num(x: Any) -> bool:
    return isinstance(x, (int, float)) and not isinstance(x, bool)


def _f(x: Any, default):
    return float(x) if _num(x) else default


def utc(epoch_s: float) -> datetime:
    return datetime.fromtimestamp(epoch_s, timezone.utc)
