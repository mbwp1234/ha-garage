"""Render the panel in headless Chromium against a vehicle folder and take screenshots.

    python dev/shoot.py <vehicle-folder> <odometer> [--tiles states.json]

The folder holds log.json / settings.json / truck.png exactly as on the share. Nothing is
written back. Shots land in dev/out/ (git-ignored: they show real data).
Needs playwright (pip install playwright; playwright install chromium).
"""
from __future__ import annotations

import argparse
import importlib.util
import json
import os
import sys
from datetime import date
from pathlib import Path

ROOT = Path(__file__).parents[1]
COMP = ROOT / "custom_components" / "garage"
OUT = ROOT / "dev" / "out"


def _load(name):
    spec = importlib.util.spec_from_file_location(f"g_{name}", COMP / f"{name}.py")
    mod = importlib.util.module_from_spec(spec)
    sys.modules[f"g_{name}"] = mod
    spec.loader.exec_module(mod)
    return mod


def fixture(folder: Path, odometer: float | None, schedule_id: str, states: dict, battery: str | None = None,
            name: str | None = None, typed: bool = False, others: list | None = None) -> dict:
    sched = _load("schedule")
    s = sched.load_schedule(schedule_id)
    log = json.loads((folder / "log.json").read_text())["entries"] if (folder / "log.json").exists() else []
    log = [e for e in log if not e.get("deleted")]
    settings = json.loads((folder / "settings.json").read_text()) if (folder / "settings.json").exists() else {}
    today = date.today()
    st = sched.compute(s, log, odometer, today, settings.get("profile", {}), settings.get("months", {}))
    pace = sched.pace_per_day(log, odometer, today)
    gst = _load("stats")
    st_file = folder / "stats.json"
    stats = json.loads(st_file.read_text()) if st_file.exists() else gst.empty()
    last = stats.get("fuel_last") or {}
    eco = gst.economy(stats, TANK_L, odometer, last.get("litres"))
    mpg = eco["mpg"] or settings.get("mpg")
    vehicle = {
        "entry_id": "dev", "name": name or ("Tacoma" if "taco" in folder.name.lower() else "Example"), "error": None,
        "storage": {"mounted": True, "exists": True, "has_log": True}, "odometer": odometer,
        "odometer_as_of": "2026-01-01T00:00:00+00:00", "odometer_entity": None if typed else ODO_ENTITY,
        "fuel_entity": None if typed else FUEL_ENTITY, "tank_l": TANK_L,
        "fuel": None, "schedule": s, "summary": sched.summary(st, len(log)), "pace": None if pace is None else round(pace, 1),
        "points": sorted([e["date"], e["odometer"]] for e in log if e.get("odometer") is not None),
        "items": [x.as_dict() for x in st],
        "economy": {"mpg": eco["mpg"], "segments": eco["segments"], "range": gst.range_miles(last.get("litres"), mpg),
                    "range_basis": ("learned" if eco["mpg"] else "assumed") if mpg else None, "litres": last.get("litres"),
                    "as_of": last.get("at"), "percent": None},
        "refuels": stats.get("refuels", [])[-12:], "rest": stats.get("rest", [])[-40:], "battery_entity": battery,
    }
    vehicle["tires"] = _tires_fixture(stats, settings, TIRES_DEMO)
    # The card's day summaries, as garage/days answers (read from the folder's sdlog copy).
    vehicle["_days"] = _load("days").recent(folder, today.isoformat(), 90) if (folder / "sdlog").is_dir() else []
    # garage/motion, for this vehicle and (on the board) any sibling folder with a card copy.
    _mo = _load("motion")
    def _rec(f): return _mo.records(_mo.recent(f, today.isoformat(), 30))
    _board = []
    for f in sorted(x for x in folder.parent.iterdir() if (x / "sdlog").is_dir()):
        r = _rec(f)
        if r["drives"]:
            _board.append({"name": f.name.title(), "entry_id": "dev" if f == folder else f.name, "smooth": r["smooth"], "coffee": r["coffee"]["streak"]})
    vehicle["_motion"] = {"days": _mo.recent(folder, today.isoformat(), 60), "records": _rec(folder),
                          "board": sorted(_board, key=lambda b: -b["smooth"])}
    _td = {r.get("d"): r for r in (stats.get("tires") or {}).get("days", [])}
    for _d in vehicle["_days"]:
        if _d["d"] in _td:
            _d["tires"] = {"cold": _td[_d["d"]].get("cold") or {}, "warm": _td[_d["d"]].get("warm") or {}}
    me = {"entry_id": "dev", "name": vehicle["name"], "summary": vehicle["summary"]}
    vs = [me] + [{"entry_id": f"other{i}", "name": o[0], "summary": {"over": o[1], "soon": o[2], "nolog": o[3]}}
                 for i, o in enumerate(others or [])]
    rc = json.loads((folder / "receipts.json").read_text()) if (folder / "receipts.json").exists() else {}
    return {"vehicles": vs, "vehicle": vehicle, "log": log,
            "settings": settings, "states": states, "receipts": rc}


TIRES_DEMO = "file"
FUEL_ENTITY = "sensor.dev_fuel"
TANK_L = 79.9
ODO_ENTITY = "sensor.dev_odometer"


def _tires_fixture(stats, settings, demo):
    """--tires ok|leak|none builds 30 days through tires.py itself; 'file' uses stats.json."""
    from datetime import datetime, timedelta, timezone
    gt = _load("tires")
    c = settings.get("tires") or {}
    t = stats.get("tires") or gt.empty()
    if demo in ("ok", "leak"):
        t = gt.empty()
        now = datetime.now(timezone.utc).replace(hour=12, minute=42, second=0, microsecond=0)
        for i in range(31, -1, -1):
            at = now - timedelta(days=i)
            day = at.date().isoformat()
            wx = [0, 0, -1, -1, 0, 1, 0, -1, -2, -1, 0, 0, 1, 0, 0, -1, 0, 0, 0, 1, 0, 0, -1, 0, 0, 0, 1, 0, 0, 0, 0, 0][i]
            base = {"fl": 31 + wx, "fr": 31 + wx, "rl": 30 + wx, "rr": 31 + wx}
            if demo == "leak" and i <= 9:
                base["rr"] = 31 + wx - round((9 - i) * 0.75)
            for pos, v in base.items():
                gt.on_reading(t, "psi", pos, v, at, day)
                gt.on_reading(t, "temp", pos, 38, at, day)
            for pos, v in base.items():
                gt.on_reading(t, "psi", pos, v + 2, at + timedelta(minutes=20), day)
    num = lambda x: float(x) if isinstance(x, (int, float)) else None
    if demo == "none":
        return gt.summary(gt.empty(), num(c.get("placard")), num(c.get("light")), date.today(), False)
    return gt.summary(t, num(c.get("placard")), num(c.get("light")), date.today(), bool(c.get("psi")))


HARNESS = """<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<style>html,body{margin:0;height:100%}</style></head><body>
<script src="/panel.js"></script>
<script>
var FIX = __FIX__;
function st(v, unit, age){ var t = new Date(Date.now() - (age || 0) * 1000).toISOString(); return {state: v == null ? 'unavailable' : String(v), attributes: {unit_of_measurement: unit}, last_updated: t, last_reported: t}; }
var states = {}; Object.keys(FIX.states).forEach(function(k){ var x = FIX.states[k]; states[k] = st(x[0], x[1], x[2]); });
var hass = { states: states, themes: {darkMode: __DARK__},
  callWS: async function(m){ if (m.type === 'garage/get') return FIX; if (m.type === 'garage/motion') return FIX.vehicle._motion || {days: [], records: null, board: []}; if (m.type === 'garage/days') return {days: FIX.vehicle._days || []}; return {result: {id: 'x'}, vehicle: FIX.vehicle}; },
  callApi: async function(method, path){ if (__LIVE__ && path.indexOf('history/period/') === 0) { var r = await fetch('/api/' + path); return r.json(); } return []; },
  fetchWithAuth: function(u){ return fetch(u.indexOf('top=1') >= 0 ? '/top.webp' : u.indexOf('night=1') >= 0 ? '/truck-night.png' : '/truck.png'); } };
var tag = [...document.querySelectorAll('script')].length && Object.keys(window).length;
customElements.whenDefined('__TAG__').then(function(){
  var el = document.createElement('__TAG__'); el.hass = hass; el.narrow = __NARROW__; document.body.appendChild(el); window.el = el; });
</script></body></html>"""


def _env(path: str | None, url: str | None) -> dict:
    """HOMEASSISTANT_URL / HOMEASSISTANT_TOKEN from a .env (never from the command line)."""
    cand = [Path(path)] if path else [d / ".env" for d in [Path.cwd(), *Path.cwd().parents]]
    for f in cand:
        if f.is_file():
            env = {}
            for line in f.read_text().splitlines():
                if "=" in line and not line.lstrip().startswith("#"):
                    k, v = line.split("=", 1)
                    env[k.strip()] = v.strip().strip("'\"")
            if env.get("HOMEASSISTANT_TOKEN"):
                return {"url": (url or env.get("HOMEASSISTANT_URL", "")).rstrip("/"), "token": env["HOMEASSISTANT_TOKEN"]}
    raise SystemExit("no .env with HOMEASSISTANT_TOKEN found; pass --env")


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("folder")
    ap.add_argument("odometer", help="miles, or 'none' for no reading")
    ap.add_argument("--name")
    ap.add_argument("--typed", action="store_true", help="no odometer sensor: mileage is typed in")
    ap.add_argument("--other", action="append", default=[], help="another vehicle for the tabs: Name:over:soon:nolog")
    ap.add_argument("--schedule", default="toyota_tacoma_3g")
    ap.add_argument("--tiles", help="JSON {entity_id: [value, unit, age_seconds?]} for the stat tiles")
    ap.add_argument("--item", type=int, default=1, help="which item's sheet to shoot")
    ap.add_argument("--days", type=int, default=3, help="shoot the day sheet for this many of the card's latest driving days")
    ap.add_argument("--tires", default="file", choices=["file", "ok", "leak", "none"], help="tire fixture")
    ap.add_argument("--battery", help="the dongle supply-voltage entity (battery_entity option)")
    ap.add_argument("--only-phone", action="store_true", help="just the two in-app iPhone shots, and whether the page fits")
    ap.add_argument("--live-history", action="store_true",
                    help="answer history calls from live HA (HOMEASSISTANT_URL/_TOKEN from a .env above cwd, or --env)")
    ap.add_argument("--tank", type=float, default=79.9, help="tank size in litres")
    ap.add_argument("--fuel-entity", default="sensor.dev_fuel")
    ap.add_argument("--odo-entity", default="sensor.dev_odometer")
    ap.add_argument("--env", help="path to the .env holding HOMEASSISTANT_URL and HOMEASSISTANT_TOKEN")
    ap.add_argument("--url", help="HA address, overriding the .env one")
    ap.add_argument("--tile", action="append", default=[], help="shoot this tile's sheet (index into settings tiles); repeatable, 'all' for every one")
    a = ap.parse_args()
    global TIRES_DEMO
    TIRES_DEMO = a.tires
    global FUEL_ENTITY, ODO_ENTITY, TANK_L
    FUEL_ENTITY, ODO_ENTITY, TANK_L = a.fuel_entity, a.odo_entity, a.tank
    from playwright.sync_api import sync_playwright

    folder = Path(a.folder)
    states = json.loads(Path(a.tiles).read_text()) if a.tiles else {}
    odo = None if a.odometer.lower() == "none" else float(a.odometer)
    others = [[o.split(":")[0]] + [int(x) for x in o.split(":")[1:4]] for o in a.other]
    fix = fixture(folder, odo, a.schedule, states, a.battery, a.name, a.typed, others)
    panel = (COMP / "frontend" / "garage-panel.js").read_text()
    ver = panel.split("var VERSION = '")[1].split("'")[0]
    tag = "garage-panel-" + ver.replace(".", "-")
    img = next((folder / n for n in ("truck.png", "truck.jpg", "vehicle.png", "vehicle.jpg") if (folder / n).exists()), None)
    night = next((folder / n for n in ("truck-night.png", "vehicle-night.png") if (folder / n).exists()), img)
    top = next((folder / n for n in ("top.webp", "top.png") if (folder / n).exists()), None)
    OUT.mkdir(parents=True, exist_ok=True)
    live = _env(a.env, a.url) if a.live_history else None

    def page_for(pw_page, dark, narrow):
        html = (HARNESS.replace("__FIX__", json.dumps(fix)).replace("__LIVE__", "true" if live else "false").replace("__DARK__", "true" if dark else "false")
                .replace("__NARROW__", "true" if narrow else "false").replace("__TAG__", tag))

        def route(r):
            u = r.request.url
            if u.endswith("/panel.js"):
                r.fulfill(body=panel, content_type="application/javascript")
            elif u.endswith("/truck-night.png") and night:
                r.fulfill(body=night.read_bytes(), content_type="image/png")
            elif u.endswith("/truck.png") and img:
                r.fulfill(body=img.read_bytes(), content_type="image/png")
            elif u.endswith("/top.webp"):
                r.fulfill(status=200 if top else 404, body=top.read_bytes() if top else b"", content_type="image/webp")
            elif live and "/api/history/period/" in u:
                import urllib.request
                q = u.split("/api/", 1)[1]
                req = urllib.request.Request(live["url"] + "/api/" + q, headers={"Authorization": "Bearer " + live["token"]})
                r.fulfill(body=urllib.request.urlopen(req, timeout=30).read(), content_type="application/json")
            elif u.startswith("http://garage.test/"):
                r.fulfill(body=html, content_type="text/html")
            else:
                r.continue_()
        pw_page.route("**/*", route)
        errors = []
        pw_page.on("pageerror", lambda e: errors.append(str(e)))
        pw_page.on("console", lambda m: m.type == "error" and errors.append(m.text))
        pw_page.goto("http://garage.test/index.html")
        pw_page.wait_for_timeout(900)
        return errors

    with sync_playwright() as p:
        b = p.chromium.launch(executable_path=os.environ.get("CHROME") or None)
        shots = []
        for name, w, h, dark, narrow in [("phone-light", 390, 844, False, True), ("phone-dark", 390, 844, True, True),
                                         ("desktop", 1280, 800, False, False), ("desktop-dark", 1280, 800, True, False)] if not a.only_phone else []:
            pg = b.new_page(viewport={"width": w, "height": h}, device_scale_factor=2 if w < 500 else 1)
            errs = page_for(pg, dark, narrow)
            sw = pg.evaluate("() => { const r = el.shadowRoot.querySelector('.scroll'); return [r.scrollWidth, r.clientWidth]; }")
            pg.screenshot(path=str(OUT / f"{name}.png"))
            shots.append((name, errs, sw))
            pg.close()
        # The HA app on an iPhone: HA pads the page below the clock, and the insets are real.
        for name, w, h, inset in [("phone-app", 390, 844, 47), ("phone-app-tall", 440, 956, 62)]:
            pg = b.new_page(viewport={"width": w, "height": h}, device_scale_factor=2)
            pg.context.new_cdp_session(pg).send("Emulation.setSafeAreaInsetsOverride", {"insets": {"top": inset, "bottom": 34}})
            pg.add_init_script("addEventListener('DOMContentLoaded',()=>{document.body.style.paddingTop='%dpx'})" % inset)
            errs = page_for(pg, True, True)
            pg.wait_for_timeout(300)
            pg.screenshot(path=str(OUT / f"{name}.png"))
            print(name, errs, pg.evaluate("""() => { const q = s => el.shadowRoot.querySelector(s), b = getComputedStyle(document.documentElement).getPropertyValue('--house-b');
              const d = document.createElement('div'); d.style.cssText = 'position:fixed;height:' + b; document.body.appendChild(d); const dock = innerHeight - d.offsetHeight; d.remove();
              const last = q('.sk-page').lastElementChild.getBoundingClientRect().bottom, sc = q('.scroll');
              return {top: el.style.getPropertyValue('--g-top'), title: Math.round(q('.sk-hd').getBoundingClientRect().top), last: Math.round(last), dock: dock, picture: q('.sk-veh').offsetHeight, scrolls: sc.scrollHeight - sc.clientHeight, fits: last <= dock}; }"""))
            pg.close()
        if a.only_phone:
            return
        pg = b.new_page(viewport={"width": 390, "height": 844}, device_scale_factor=2)
        errs = page_for(pg, False, True)
        for nm, sel in [("sheet-item", f"[data-act=item][data-n='{a.item}']"), ("sheet-log", "[data-act=log]"),
                        ("sheet-map", "[data-act=poster]"), ("sheet-catchup", "[data-act=catchup]"),
                        ("sheet-edit", "[data-act=edit]"), ("sheet-odo", "[data-act=odo]"),
                        ("sheet-tire", "[data-act=tire][data-pos=rr]")]:
            if nm == "sheet-item":  # any item, even one the list has folded away
                pg.evaluate("n => el._open({ kind: 'item', n: n })", a.item)
            else:
                if not pg.evaluate("s => !!el.shadowRoot.querySelector(s)", sel):
                    continue
                pg.evaluate("s => el.shadowRoot.querySelector(s).click()", sel)
            pg.wait_for_timeout(500)
            pg.screenshot(path=str(OUT / f"{nm}.png"))
            pg.evaluate("() => el._close()")
            pg.wait_for_timeout(400)
        for nm, sh in [("section-next", {"kind": "service"}), ("section-later", {"kind": "service", "tab": "later"}),
                       ("section-never", {"kind": "service", "tab": "never"}), ("section-health", {"kind": "health"}),
                       ("section-drives", {"kind": "drives"}), ("section-log", {"kind": "loglist"})]:
            if nm in ("section-health", "section-drives") and fix["vehicle"]["schedule"].get("unit") == "h":
                continue
            pg.evaluate("s => el._open(s)", sh)
            pg.wait_for_timeout(2500 if live else 500)
            pg.screenshot(path=str(OUT / f"{nm}.png"))
            pg.evaluate("() => el._close()")
            pg.wait_for_timeout(350)
        # A receipt: open the first entry that has one, then its picture.
        rid = next((e["id"] for e in fix["log"] if fix["receipts"].get(e["id"])), None)
        if rid:
            pg.evaluate("() => el._open({ kind: 'loglist' })")
            pg.wait_for_timeout(400)
            pg.evaluate("id => el.shadowRoot.querySelector('[data-act=edit][data-id=\"' + id + '\"]').click()", rid)
            pg.wait_for_timeout(600)
            pg.screenshot(path=str(OUT / "sheet-edit-receipt.png"))
            pg.evaluate("() => el.shadowRoot.querySelector('[data-act=receipt]').click()")
            pg.wait_for_timeout(600)
            pg.screenshot(path=str(OUT / "sheet-receipt.png"))
            pg.evaluate("() => el.shadowRoot.querySelector('.sheet [data-act=close]').click()")
            pg.wait_for_timeout(400)
            back = pg.evaluate("() => el._sheet && el._sheet.kind")
            shots.append(("receipt-close-returns-to", [] if back == "log" else ["closed to " + str(back)], None))
            pg.evaluate("() => el._close()")
            pg.wait_for_timeout(300)
        tiles = fix["settings"].get("tiles") or []
        want = range(len(tiles)) if "all" in a.tile else [int(x) for x in a.tile]
        for i in want:
            for dark in (False, True):
                pg.evaluate("d => { el.toggleAttribute('dark', d); }", dark)
                pg.evaluate("i => { const b = el.shadowRoot.querySelector('[data-act=tile][data-i=\"' + i + '\"]'); if (b) b.click(); else el._open({ kind: 'tile', i: i }); }", i)
                pg.wait_for_timeout(2500 if live else 500)
                nm = f"tile-{i}-{tiles[i]['kind']}{'-dark' if dark else ''}"
                pg.screenshot(path=str(OUT / f"{nm}.png"))
                segs = pg.evaluate("() => [...el.shadowRoot.querySelectorAll('[data-act=trange]')].map(b => b.dataset.r)")
                for r_ in segs[1:] if not dark else []:
                    pg.evaluate("r => el.shadowRoot.querySelector('[data-act=trange][data-r=\"' + r + '\"]').click()", r_)
                    pg.wait_for_timeout(2500 if live else 500)
                    pg.screenshot(path=str(OUT / f"{nm}-{r_}.png"))
                pg.evaluate("() => el._close()")
                pg.wait_for_timeout(350)
            pg.evaluate("() => el.removeAttribute('dark')")
        # Each day the card has, newest first (the parked tile's rows open these).
        for d in [x["d"] for x in fix["vehicle"].get("_days", []) if x.get("mi")][-a.days:]:
            pg.evaluate("d => el._open({ kind: 'day', d: d })", d)
            pg.wait_for_timeout(500)
            pg.screenshot(path=str(OUT / f"day-{d}.png"))
            pg.evaluate("() => el._close()")
            pg.wait_for_timeout(350)
        shots.append(("sheets", errs, None))
        b.close()
    for name, errs, sw in shots:
        print(name, "errors:", errs or "none", "scroll(w,client):", sw)


if __name__ == "__main__":
    main()
