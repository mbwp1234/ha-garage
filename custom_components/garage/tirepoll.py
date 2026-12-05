"""Ask an OBD dongle for the tire pressures directly, when its own polling loop cannot.

Some TPMS modules answer too slowly for a dongle's polling loop: the WiCAN Pro's autopid
loop fails every request to a Toyota TPMS module, while the same request through its
`/api/autopid/test` endpoint succeeds every time. So the integration asks for them itself,
and only at moments worth a reading: once when the engine starts (after a rest, that is the
cold reading a placard is written for) and at most every `every_h` hours while it runs.
It never asks while the engine is off: the truck's diagnostic bus is asleep then and nothing
on it answers (tested 2026-12-04: CAN ERROR on a parked wake), so engine-off reads are impossible.

Home Assistant has to reach the dongle to ask, which it can on the home network only. Away
from home the dongle sits behind a phone hotspot, where nothing can reach it, unless both
are on the same VPN: `vpn_url` is the dongle's VPN address, tried when `url` does not answer
(and first, once it is the one that worked last).

settings.json "tires" -> "poll":

    {"url": "http://<dongle>", "vpn_url": "http://<dongle-vpn-address>", "password": "<admin password or empty>",
     "every_h": 12, "delay_s": 60, "retry_s": 60, "retries": 10,
     "requests": [{"kind": "psi", "unit": "kPa", "cmd": "...", "init": "...",
                   "expr": {"fl": "...", "fr": "...", "rl": "...", "rr": "..."}}, ...]}

Plain Python apart from the one fetch, which takes an aiohttp session.
"""
from __future__ import annotations

import base64
from datetime import datetime, timedelta
from typing import Any

POS = ("fl", "fr", "rl", "rr")
RUNNING_V = 13.2           # a charging system is running above this; a resting battery never is


def parse_config(cfg: Any) -> dict[str, Any] | None:
    """The usable part of a "poll" block, or None when it cannot be used."""
    if not isinstance(cfg, dict) or not isinstance(cfg.get("url"), str) or not cfg["url"].strip():
        return None
    reqs = []
    for r in cfg.get("requests") or []:
        if not isinstance(r, dict) or r.get("kind") not in ("psi", "temp"):
            continue
        if not isinstance(r.get("cmd"), str) or not isinstance(r.get("expr"), dict):
            continue
        expr = {p: e for p, e in r["expr"].items() if p in POS and isinstance(e, str) and e}
        if expr:
            reqs.append({"kind": r["kind"], "unit": r.get("unit"), "cmd": r["cmd"],
                         "init": r.get("init") or "", "expr": expr})
    if not reqs:
        return None
    try:
        every = float(cfg.get("every_h", 12))
        delay = float(cfg.get("delay_s", 60))
        retry = float(cfg.get("retry_s", 60))
        retries = int(cfg.get("retries", 10))
    except (TypeError, ValueError):
        return None
    urls = [cfg["url"].strip().rstrip("/")]
    vpn = cfg.get("vpn_url")
    if isinstance(vpn, str) and vpn.strip() and vpn.strip().rstrip("/") not in urls:
        urls.append(vpn.strip().rstrip("/"))
    return {"url": urls[0], "urls": urls, "password": cfg.get("password") or "",
            "every_h": max(1.0, every), "delay_s": max(0.0, delay),
            "retry_s": max(10.0, retry), "retries": max(0, retries), "requests": reqs}


def order(urls: list[str], good: str | None) -> list[str]:
    """The addresses to try, the one that answered last time first (the truck stays on one
    network for a drive, so a known-dead address is not waited on for every request)."""
    return ([good] if good in urls else []) + [u for u in urls if u != good]


def missing(cfg: dict[str, Any], have: set[str]) -> set[str]:
    """Tires the poll asks a pressure for and has not had one from since the engine started.

    A TPMS module only knows a tire once that tire's sensor has transmitted, and a parked
    sensor transmits rarely: a minute after a cold start some tires are still silent
    (2026-12-03: FR and RL at 07:28, FL and RR not yet). So the start read is asked again
    until every tire has answered or the retries run out."""
    want = {p for r in cfg["requests"] if r["kind"] == "psi" for p in r["expr"]}
    return want - have


def started(old_v: float | None, new_v: float | None) -> bool:
    """The engine has just started: the voltage crossed into the running band."""
    return new_v is not None and new_v >= RUNNING_V and (old_v is None or old_v < RUNNING_V)


def due(last: datetime | None, now: datetime, every_h: float) -> bool:
    return last is None or now - last >= timedelta(hours=every_h)


def readings(req: dict[str, Any], body: Any) -> dict[str, float]:
    """{pos: value} from a test-endpoint reply. A missing value is left out, never zeroed."""
    if not isinstance(body, dict) or not body.get("ok"):
        return {}
    vals = body.get("values")
    if not isinstance(vals, list):
        return {}
    out: dict[str, float] = {}
    for pos, v in zip(req["expr"].keys(), vals):
        if isinstance(v, (int, float)) and not isinstance(v, bool):
            out[pos] = float(v)
    # A sensor the module has not heard from yet reads as raw 0, which the formula turns into
    # a negative pressure (or -40 degrees). That is "no reading", not a flat tire.
    if req["kind"] == "psi":
        out = {p: v for p, v in out.items() if v > 0}
    else:
        out = {p: v for p, v in out.items() if v > -40}
    return out


async def fetch(session, cfg: dict[str, Any], req: dict[str, Any], url: str | None = None,
                timeout_s: float = 15) -> dict[str, float]:
    import aiohttp

    headers = {"Content-Type": "application/json"}
    if cfg["password"]:
        tok = base64.b64encode(("garage:" + cfg["password"]).encode()).decode()
        headers["Authorization"] = "Basic " + tok
    payload = {"cmd": req["cmd"], "init": req["init"], "expressions": list(req["expr"].values())}
    # A short connect timeout: an address on the wrong network never answers at all.
    async with session.post((url or cfg["url"]) + "/api/autopid/test", json=payload, headers=headers,
                            timeout=aiohttp.ClientTimeout(total=timeout_s, connect=5)) as resp:
        if resp.status != 200:
            return {}
        return readings(req, await resp.json(content_type=None))
