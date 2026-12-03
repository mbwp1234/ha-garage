"""Has anyone (a firmware update, a factory reset, a stray click) changed the dongle's settings?

Every Garage feature that reads the truck leans on a handful of dongle settings: the HA
webhook in "full" mode, the SD logger writing JSON lines, the sleep threshold. A reset puts
them back to defaults silently and the first sign is weeks of missing data. settings.json
"dongle" -> "expect" names the values that matter, per settings component:

    {"expect": {"data_logger": {"enabled": true, "format": "jsonl"},
                "ha_webhooks": {"enabled": true, "data_mode": "full"}}}

Only the keys listed are compared; everything else on the dongle may change freely.
"""
from __future__ import annotations

from typing import Any


def parse_expect(cfg: Any) -> dict[str, dict[str, Any]]:
    exp = (cfg or {}).get("expect") if isinstance(cfg, dict) else None
    if not isinstance(exp, dict):
        return {}
    return {str(c): v for c, v in exp.items() if isinstance(v, dict) and v and not str(c).startswith("_")}


def drift(expect: dict[str, dict[str, Any]], got: dict[str, Any]) -> list[str]:
    """`component.key` for every expected value the dongle doesn't hold. A component the
    dongle didn't answer for is not drift (unknown, not wrong): it is left out of `got`."""
    out: list[str] = []
    for comp, keys in expect.items():
        actual = got.get(comp)
        if not isinstance(actual, dict):
            continue
        for k, want in keys.items():
            if actual.get(k) != want:
                out.append(f"{comp}.{k}")
    return out
