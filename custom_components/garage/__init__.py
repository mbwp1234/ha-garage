"""Garage: vehicle maintenance tracking against a built-in schedule, with the log kept on a share."""
from __future__ import annotations

import base64
import json
import logging
import re
import time
from dataclasses import dataclass, field
from datetime import timedelta
from pathlib import Path
from typing import Any

import voluptuous as vol

from homeassistant.components import websocket_api
from homeassistant.components.frontend import async_register_built_in_panel, async_remove_panel
from homeassistant.components.http import HomeAssistantView, StaticPathConfig
from homeassistant.config_entries import ConfigEntry
from homeassistant.const import Platform
from homeassistant.core import HomeAssistant, ServiceCall, ServiceResponse, SupportsResponse, callback
from homeassistant.exceptions import HomeAssistantError
from homeassistant.helpers import config_validation as cv
from homeassistant.helpers import device_registry as dr
from homeassistant.helpers import entity_registry as er
from homeassistant.helpers.dispatcher import async_dispatcher_send
from homeassistant.helpers.aiohttp_client import async_get_clientsession
from homeassistant.helpers.event import (
    async_call_later,
    async_track_state_change_event,
    async_track_time_change,
    async_track_time_interval,
)
from homeassistant.util import dt as dt_util

from .const import (
    CONF_BATTERY,
    CONF_FOLDER,
    CONF_FUEL,
    CONF_MOUNT,
    CONF_NAME,
    CONF_ODOMETER,
    CONF_SCHEDULE,
    CONF_TANK,
    DEFAULT_MOUNT,
    DEFAULT_SCHEDULE,
    DOMAIN,
    PANEL_ELEMENT,
    PANEL_ICON,
    PANEL_JS_URL,
    PANEL_TITLE,
    PANEL_URL_PATH,
    SERVICE_LOG,
    SERVICE_EXPORT,
    SERVICE_ODOMETER,
    SERVICE_PROFILE,
    SIGNAL_UPDATED,
)
from .schedule import DEFAULT_ACTION, ItemStatus, compute, load_schedule, pace_per_day, summary
from . import export as gexport
from . import stats as gstats
from . import tires as gtires
from . import tirepoll as gtirepoll
from . import sdlog as gsdlog
from . import days as gdays
from . import motion as gmotion
from . import dongle as gdongle
from .store import RECEIPT_TYPES, GarageError, GarageStore, NotFound, StoreConfig

_LOGGER = logging.getLogger(__name__)

PLATFORMS = [Platform.SENSOR, Platform.BINARY_SENSOR]
FRONTEND_DIR = Path(__file__).parent / "frontend"
PANEL_FILE = FRONTEND_DIR / "garage-panel.js"
IMAGE_NAMES = ("truck.png", "truck.jpg", "truck.webp", "vehicle.png", "vehicle.jpg")
# The same drawing at night (lights on), for a dark theme. Optional: without one the day picture is served.
NIGHT_NAMES = ("truck-night.png", "truck-night.webp", "vehicle-night.png", "vehicle-night.webp")
# The vehicle from straight above, nose up, on a transparent ground: the tires are lit on it. Optional.
TOP_NAMES = ("top.webp", "top.png")

_GLOBALS_REGISTERED = False


@dataclass
class GarageRuntime:
    hass: HomeAssistant
    entry_id: str
    name: str
    schedule: dict[str, Any]
    store: GarageStore
    odometer_entity: str | None
    fuel_entity: str | None
    tank_l: float | None
    odometer: float | None = None           # last known; None = never read (not zero)
    odometer_as_of: str | None = None
    statuses: list[ItemStatus] = field(default_factory=list)
    summary: dict[str, Any] = field(default_factory=dict)
    storage: dict[str, Any] = field(default_factory=dict)
    error: str | None = None
    pace: float | None = None              # miles per day from the log
    battery_entity: str | None = None
    stats: dict[str, Any] = field(default_factory=gstats.empty)
    stats_saved_l: float | None = None
    stats_saved_at: float = 0.0
    batt_last: float | None = None
    assumed_mpg: float | None = None
    points: list[list[Any]] = field(default_factory=list)
    tire_cfg: dict[str, Any] = field(default_factory=dict)   # settings.json "tires"
    sdlog: dict[str, Any] | None = None                      # parsed settings.json "sdlog"
    sd_cfg: Any = None                                       # raw settings.json "sdlog"
    dongle_expect: dict[str, Any] = field(default_factory=dict)   # settings.json "dongle" -> "expect"
    dongle_drift: list[str] | None = None                    # None until the dongle has answered
    dongle_checked: str | None = None
    connected_entity: str | None = None                      # settings.json "presence" -> "connected"
    rest_entity: str | None = None                           # settings.json "presence" -> "rest_voltage"
    rest_last: float | None = None
    maf_mpg: dict[str, Any] | None = None                    # days.maf_economy over 30 days

    def tire_summary(self) -> dict[str, Any]:
        c = self.tire_cfg or {}
        num = lambda x: float(x) if isinstance(x, (int, float)) else None
        return gtires.summary(self.stats.setdefault("tires", gtires.empty()), num(c.get("placard")), num(c.get("light")),
                              dt_util.now().date(), bool(c.get("psi")))

    async def async_refresh(self) -> None:
        def work():
            st = self.store.status()
            entries = self.store.entries() if st["has_log"] else []
            settings = self.store.settings() if st["exists"] else {"profile": {}, "months": {}}
            return st, entries, settings

        try:
            st, entries, settings = await self.hass.async_add_executor_job(work)
            self.error = None
        except GarageError as err:
            self.error = str(err)
            _LOGGER.warning("Garage %s: %s", self.name, err)
            async_dispatcher_send(self.hass, SIGNAL_UPDATED.format(self.entry_id))
            return
        self.storage = st
        self._known_odometer(settings.get("odometer"), entries)
        self.assumed_mpg = settings.get("mpg") if isinstance(settings.get("mpg"), (int, float)) else None
        self.tire_cfg = settings.get("tires") if isinstance(settings.get("tires"), dict) else {}
        self.sd_cfg = settings.get("sdlog")
        self.dongle_expect = gdongle.parse_expect(settings.get("dongle"))
        pres = settings.get("presence") if isinstance(settings.get("presence"), dict) else {}
        self.connected_entity = pres.get("connected") if isinstance(pres.get("connected"), str) else None
        self.rest_entity = pres.get("rest_voltage") if isinstance(pres.get("rest_voltage"), str) else None
        self.statuses = compute(self.schedule, entries, self.odometer, dt_util.now().date(),
                                settings.get("profile", {}), settings.get("months", {}))
        self.summary = summary(self.statuses, len(entries))
        today = dt_util.now().date()
        self.pace = pace_per_day(entries, self.odometer, today)
        self.points = sorted([e["date"], e["odometer"]] for e in entries
                             if e.get("odometer") is not None and e.get("date"))
        try:
            root, d = self.store.root, today.isoformat()
            self.maf_mpg = await self.hass.async_add_executor_job(
                lambda: gdays.maf_economy(gdays.recent(root, d, 30)))
        except Exception as err:  # noqa: BLE001 - the share unreadable: keep the last answer
            _LOGGER.debug("Garage %s: airflow economy not read: %s", self.name, err)
        async_dispatcher_send(self.hass, SIGNAL_UPDATED.format(self.entry_id))

    def _known_odometer(self, typed: Any, entries: list[dict[str, Any]]) -> None:
        """Without a sensor the odometer is the newest thing anyone wrote down: a typed reading or
        the highest logged mileage. With one, a typed reading only ever moves it forward."""
        cands = []
        if isinstance(typed, dict) and isinstance(typed.get("miles"), (int, float)):
            cands.append((float(typed["miles"]), typed.get("at") or typed.get("date")))
        if not self.odometer_entity:
            for e in entries:
                if e.get("odometer") is not None:
                    cands.append((float(e["odometer"]), e.get("date")))
        if not cands:
            return
        miles, when = max(cands, key=lambda c: c[0])
        if self.odometer is None or miles > self.odometer or not self.odometer_entity:
            self.odometer, self.odometer_as_of = miles, when

    def economy(self) -> dict[str, Any]:
        last = self.stats.get("fuel_last") or {}
        e = gstats.economy(self.stats, self.tank_l, self.odometer, last.get("litres"))
        # Airflow (30 days of drives, MAF) is measured every drive; the tank gauge needs a quarter
        # tank between fill-ups and moves in 0.5 L steps. Airflow wins once it has 50 miles.
        mpg_l, basis_l = e["mpg"], "tank"
        if self.maf_mpg and self.maf_mpg.get("mpg"):
            mpg_l, basis_l = self.maf_mpg["mpg"], "airflow"
        mpg, basis = mpg_l, "learned"
        if mpg is None and self.assumed_mpg:
            mpg, basis = self.assumed_mpg, "assumed"
        litres = last.get("litres")
        return {"mpg": mpg_l, "mpg_basis": basis_l if mpg_l is not None else None, "gauge_mpg": e["mpg"],
                "segments": e["segments"], "tanks": e.get("tanks", []), "range": gstats.range_miles(litres, mpg),
                "range_basis": basis if mpg else None, "litres": litres, "as_of": last.get("at"),
                "percent": round(litres / self.tank_l * 100, 1) if litres is not None and self.tank_l else None}

    def device_info(self) -> dict[str, Any]:
        """Join the device that owns the odometer (e.g. the OBD dongle) so the vehicle is one device."""
        ent = er.async_get(self.hass).async_get(self.odometer_entity) if self.odometer_entity else None
        if ent and ent.device_id:
            dev = dr.async_get(self.hass).async_get(ent.device_id)
            if dev and dev.identifiers:
                return {"identifiers": set(dev.identifiers)}
        return {"identifiers": {(DOMAIN, self.entry_id)}, "name": self.name, "manufacturer": "Garage"}


def runtimes(hass: HomeAssistant) -> dict[str, GarageRuntime]:
    return hass.data.setdefault(DOMAIN, {})


def _settings(entry: ConfigEntry) -> dict[str, Any]:
    return {**entry.data, **entry.options}


async def async_setup_entry(hass: HomeAssistant, entry: ConfigEntry) -> bool:
    s = _settings(entry)
    schedule = await hass.async_add_executor_job(load_schedule, s.get(CONF_SCHEDULE) or DEFAULT_SCHEDULE)
    store = GarageStore(StoreConfig(mount_path=s.get(CONF_MOUNT) or DEFAULT_MOUNT, folder=s[CONF_FOLDER],
                                    decimals=1 if schedule.get("unit") == "h" else 0),
                        {int(it["n"]) for it in schedule["items"]}, today=lambda: dt_util.now().date())
    tank = float(s.get(CONF_TANK) or 0) or None
    rt = GarageRuntime(hass, entry.entry_id, s.get(CONF_NAME) or entry.title, schedule, store,
                       s.get(CONF_ODOMETER) or None, s.get(CONF_FUEL) or None, tank)
    rt.battery_entity = s.get(CONF_BATTERY) or None
    runtimes(hass)[entry.entry_id] = rt
    try:
        rt.stats = await hass.async_add_executor_job(store.stats)
        gstats.clean(rt.stats)
        last = rt.stats.get("fuel_last") or {}
        rt.stats_saved_l = last.get("litres")
    except GarageError as err:
        _LOGGER.warning("Garage %s: stats unreadable: %s", rt.name, err)

    status = await hass.async_add_executor_job(store.status)
    if not status["mounted"]:
        _LOGGER.warning("Garage storage is not mounted at %s; logging is disabled until it is", status["path"])

    await _async_register_globals(hass)
    # The sensor platform needs to know now whether the vehicle has tires to publish.
    try:
        early = await hass.async_add_executor_job(store.settings) if status["exists"] else {}
        if isinstance(early.get("tires"), dict):
            rt.tire_cfg = early["tires"]
    except GarageError:
        pass
    await hass.config_entries.async_forward_entry_setups(entry, PLATFORMS)
    await rt.async_refresh()   # also reads settings.json "tires", which _track_learning needs

    @callback
    def _midnight(_now) -> None:
        hass.async_create_task(rt.async_refresh())

    entry.async_on_unload(async_track_time_change(hass, _midnight, hour=0, minute=5, second=0))
    _track_learning(hass, entry, rt)
    entry.async_on_unload(entry.add_update_listener(_async_update_listener))
    return True


async def async_unload_entry(hass: HomeAssistant, entry: ConfigEntry) -> bool:
    ok = await hass.config_entries.async_unload_platforms(entry, PLATFORMS)
    if ok:
        runtimes(hass).pop(entry.entry_id, None)
        if not runtimes(hass):
            async_remove_panel(hass, PANEL_URL_PATH)
            global _PANEL_REGISTERED
            _PANEL_REGISTERED = False
    return ok


async def _async_update_listener(hass: HomeAssistant, entry: ConfigEntry) -> None:
    await hass.config_entries.async_reload(entry.entry_id)


# ------------------------------------------------------------------ learning from the sensors

def _num(state) -> float | None:
    if state is None or state.state in ("unknown", "unavailable", "", None):
        return None
    try:
        return float(state.state)
    except ValueError:
        return None


def _track_learning(hass: HomeAssistant, entry: ConfigEntry, rt: GarageRuntime) -> None:
    """Fill-ups from the tank sensor, the battery at rest from the voltage sensor."""

    async def save(force: bool = False) -> None:
        last = (rt.stats.get("fuel_last") or {}).get("litres")
        now = time.monotonic()
        moved = last is not None and (rt.stats_saved_l is None or abs(last - rt.stats_saved_l) >= 2.0)
        if not (force or moved or now - rt.stats_saved_at > 900):
            return
        try:
            await hass.async_add_executor_job(rt.store.save_stats, rt.stats)
            rt.stats_saved_l, rt.stats_saved_at = last, now
        except GarageError as err:
            _LOGGER.debug("Garage %s: stats not saved: %s", rt.name, err)

    @callback
    def fuel_changed(event) -> None:
        litres = _num(event.data.get("new_state"))
        if litres is None:
            if _num(event.data.get("old_state")) is not None:   # the truck went to sleep
                hass.async_create_task(save(force=True))
            return
        unit = (event.data["new_state"].attributes or {}).get("unit_of_measurement")
        if unit in ("gal", "US gal"):
            litres *= gstats.L_PER_GAL
        ev = gstats.on_fuel(rt.stats, litres, rt.odometer, dt_util.utcnow().isoformat(timespec="seconds"), rt.tank_l)
        if ev:
            _LOGGER.info("Garage %s: fill-up %.1f L -> %.1f L at %s", rt.name, ev["before"], ev["after"], ev["odometer"])
        hass.async_create_task(save(force=bool(ev)))
        async_dispatcher_send(hass, SIGNAL_UPDATED.format(rt.entry_id))

    @callback
    def battery_changed(event) -> None:
        v = _num(event.data.get("new_state"))
        if v is not None:
            rt.batt_last = v
            if gstats.on_battery_reading(rt.stats, v):
                hass.async_create_task(save(force=True))
            return
        if rt.connected_entity:                  # asleep is the connected sensor's to say
            return
        if rt.batt_last is not None and _num(event.data.get("old_state")) is not None:
            gstats.on_battery_sleep(rt.stats, rt.batt_last, dt_util.utcnow().isoformat(timespec="seconds"))
            rt.batt_last = None
            hass.async_create_task(save(force=True))
            async_dispatcher_send(hass, SIGNAL_UPDATED.format(rt.entry_id))

    if rt.fuel_entity:
        if not rt.stats.get("fuel_last"):
            litres = _num(hass.states.get(rt.fuel_entity))
            if litres is not None:
                gstats.on_fuel(rt.stats, litres, rt.odometer, dt_util.utcnow().isoformat(timespec="seconds"), rt.tank_l)
                hass.async_create_task(save(force=True))
                # The sensors have already published by now; tell them the tank is known.
                async_dispatcher_send(hass, SIGNAL_UPDATED.format(rt.entry_id))
        entry.async_on_unload(async_track_state_change_event(hass, [rt.fuel_entity], fuel_changed))
    if rt.battery_entity:
        rt.batt_last = _num(hass.states.get(rt.battery_entity))
        entry.async_on_unload(async_track_state_change_event(hass, [rt.battery_entity], battery_changed))

    # Since 2026-12-06 the dongle's integration keeps its last values while it sleeps
    # (keep_last_values), so nothing goes unavailable any more: asleep is the connected
    # sensor going off. The battery at rest reads the dongle's own voltage, which it measures
    # on every hourly wake; the ECU's LV_V freezes at shutdown once AutoPID pauses, so its
    # last value is surface charge minutes after the drive, never the battery at rest.
    if rt.rest_entity:
        rt.rest_last = _num(hass.states.get(rt.rest_entity))

        @callback
        def rest_changed(event) -> None:
            v = _num(event.data.get("new_state"))
            if v is not None:
                rt.rest_last = v

        entry.async_on_unload(async_track_state_change_event(hass, [rt.rest_entity], rest_changed))

    if rt.connected_entity:
        @callback
        def connected_changed(event) -> None:
            old, new = event.data.get("old_state"), event.data.get("new_state")
            if not (old is not None and old.state == "on" and new is not None and new.state != "on"):
                return
            v = rt.rest_last if rt.rest_entity else rt.batt_last
            if v is not None:
                gstats.on_battery_sleep(rt.stats, v, dt_util.utcnow().isoformat(timespec="seconds"))
            hass.async_create_task(save(force=True))
            async_dispatcher_send(hass, SIGNAL_UPDATED.format(rt.entry_id))

        entry.async_on_unload(async_track_state_change_event(hass, [rt.connected_entity], connected_changed))

    # Tires: settings.json "tires" {"psi": {fl, fr, rl, rr: entity}, "temp": {...}, "placard", "light"}.
    # Read once here: a changed entity map needs the entry reloaded (placard edits do not).
    cfg = rt.tire_cfg or {}
    by_entity: dict[str, tuple[str, str]] = {}
    for kind, key in (("psi", "psi"), ("temp", "temp")):
        for pos, ent in (cfg.get(key) or {}).items():
            if isinstance(ent, str) and pos in gtires.POS:
                by_entity[ent] = (kind, pos)

    @callback
    def tire_changed(event) -> None:
        kind, pos = by_entity[event.data["entity_id"]]
        new = event.data.get("new_state")
        v = _num(new)
        if v is None:
            if _num(event.data.get("old_state")) is not None:     # asleep: keep the drive on disk
                hass.async_create_task(save(force=True))
            return
        feed_tire(kind, pos, v, (new.attributes or {}).get("unit_of_measurement"))

    @callback
    def feed_tire(kind: str, pos: str, v: float, unit: str | None) -> None:
        v = gtires.to_psi(v, unit) if kind == "psi" else gtires.to_f(v, unit)
        now = dt_util.now()
        tstate = rt.stats.setdefault("tires", gtires.empty())
        before = (tstate.get("drive") or {}).get("started")
        gtires.on_reading(tstate, kind, pos, v, now, now.date().isoformat())
        if (tstate.get("drive") or {}).get("started") != before:
            hass.async_create_task(save(force=True))             # a new drive: its cold start is the record
        async_dispatcher_send(hass, SIGNAL_UPDATED.format(rt.entry_id))

    if by_entity:
        entry.async_on_unload(async_track_state_change_event(hass, list(by_entity), tire_changed))

    # Tires asked for directly ("poll"), for a dongle whose own loop cannot read them.
    # Only while the engine runs: once at start, then at most every `every_h` hours.
    poll = gtirepoll.parse_config(cfg.get("poll"))
    if poll and rt.battery_entity:
        # have: tires with a pressure since the engine started; tries: start reads asked so far.
        last: dict[str, Any] = {"at": None, "busy": False, "have": set(), "tries": 0, "good": None}

        async def ask_tires() -> None:
            if last["busy"]:
                return
            last["busy"] = True
            try:
                session = async_get_clientsession(hass)
                got = 0
                for req in poll["requests"]:
                    vals = None
                    for url in gtirepoll.order(poll["urls"], last["good"]):
                        try:
                            vals = await gtirepoll.fetch(session, poll, req, url)
                        except Exception as err:   # not on this network, timeout: the next address
                            _LOGGER.debug("Tire poll %s via %s failed: %s", req["cmd"], url, err)
                            continue
                        last["good"] = url
                        break
                    if vals is None:
                        continue
                    for pos, v in vals.items():
                        feed_tire(req["kind"], pos, v, req.get("unit"))
                        got += 1
                        if req["kind"] == "psi":
                            last["have"].add(pos)
                if got:
                    last["at"] = dt_util.utcnow()
            finally:
                last["busy"] = False
            # Some tires not heard from yet (a parked sensor transmits rarely): ask again
            # shortly, while the engine still runs, until all have answered.
            gone = gtirepoll.missing(poll, last["have"])
            if gone and last["tries"] < poll["retries"]:
                last["tries"] += 1
                _LOGGER.debug("Tire poll: no reading yet from %s, retry %s", sorted(gone), last["tries"])
                entry.async_on_unload(async_call_later(hass, poll["retry_s"], retry_later))

        @callback
        def engine_watch(event) -> None:
            old_v, new_v = _num(event.data.get("old_state")), _num(event.data.get("new_state"))
            if gtirepoll.started(old_v, new_v):
                last["have"], last["tries"] = set(), 0
                # Give the module a moment to hear from all four sensors.
                entry.async_on_unload(async_call_later(hass, poll["delay_s"], ask_later))

        # async_call_later runs a plain lambda in a worker thread, where async_create_task
        # raises: it must be an @callback so it runs on the event loop.
        @callback
        def ask_later(_now) -> None:
            hass.async_create_task(ask_tires())

        @callback
        def retry_later(_now) -> None:
            v = _num(hass.states.get(rt.battery_entity))
            if v is not None and v >= gtirepoll.RUNNING_V:      # never wake a parked vehicle
                hass.async_create_task(ask_tires())

        @callback
        def still_running(_now) -> None:
            v = _num(hass.states.get(rt.battery_entity))
            if v is not None and v >= gtirepoll.RUNNING_V and gtirepoll.due(last["at"], dt_util.utcnow(), poll["every_h"]):
                hass.async_create_task(ask_tires())

        entry.async_on_unload(async_track_state_change_event(hass, [rt.battery_entity], engine_watch))
        entry.async_on_unload(async_track_time_interval(hass, still_running, timedelta(minutes=15)))

    # The dongle's SD-card log, copied onto the share to fill the charts' gaps (sdlog.py).
    # Pulled a few minutes after the engine stops and hourly while parked; never while the
    # engine runs, so it never competes with the dongle's own polling or the tire reads.
    rt.sdlog = gsdlog.parse_config(rt.sd_cfg, cfg.get("poll"))
    if rt.sdlog and rt.battery_entity:
        sd = rt.sdlog
        busy = {"on": False}

        async def pull_sd() -> None:
            if busy["on"]:
                return
            busy["on"] = True
            try:
                n = await _sd_pull(hass, rt, sd)
                if n:
                    _LOGGER.debug("Garage %s: %s card-log rows copied", rt.name, n)
                    await rt.async_refresh()      # new drives: the airflow economy moves
                if rt.dongle_expect:
                    await _dongle_check(hass, rt, sd)
            except Exception as err:      # away from home, asleep, busy: the next pull catches up
                _LOGGER.debug("Garage %s: card-log pull failed: %s", rt.name, err)
            finally:
                busy["on"] = False

        def running() -> bool:
            v = _num(hass.states.get(rt.battery_entity))
            return v is not None and v >= gtirepoll.RUNNING_V

        @callback
        def pull_later(_now) -> None:
            if not running():
                hass.async_create_task(pull_sd())

        @callback
        def sd_engine_watch(event) -> None:
            old_v, new_v = _num(event.data.get("old_state")), _num(event.data.get("new_state"))
            if old_v is not None and old_v >= gtirepoll.RUNNING_V and (new_v is None or new_v < gtirepoll.RUNNING_V):
                entry.async_on_unload(async_call_later(hass, sd["after_stop_s"], pull_later))

        entry.async_on_unload(async_track_state_change_event(hass, [rt.battery_entity], sd_engine_watch))
        entry.async_on_unload(async_track_time_interval(hass, pull_later, timedelta(minutes=sd["every_min"])))
        entry.async_on_unload(async_call_later(hass, 300, pull_later))


# ------------------------------------------------------------------ panel, API, services

_PANEL_REGISTERED = False


def _panel_file_info() -> tuple[int, str] | None:
    if not PANEL_FILE.exists():
        return None
    text = PANEL_FILE.read_text(encoding="utf-8")
    m = re.search(r"var VERSION = '([0-9A-Za-z.]+)';", text)
    return int(PANEL_FILE.stat().st_mtime), (m.group(1) if m else "0")


async def _async_register_globals(hass: HomeAssistant) -> None:
    global _GLOBALS_REGISTERED, _PANEL_REGISTERED
    # Claimed BEFORE the first await: with two vehicles both entries set up at once, and a
    # flag set after the await let both through — the second died on "GET is already
    # registered" and that vehicle's entities went unavailable (v0.7.0, first restart).
    if not _GLOBALS_REGISTERED:
        _GLOBALS_REGISTERED = True
        websocket_api.async_register_command(hass, ws_get)
        websocket_api.async_register_command(hass, ws_add)
        websocket_api.async_register_command(hass, ws_update)
        websocket_api.async_register_command(hass, ws_delete)
        websocket_api.async_register_command(hass, ws_profile)
        websocket_api.async_register_command(hass, ws_export)
        websocket_api.async_register_command(hass, ws_odometer)
        websocket_api.async_register_command(hass, ws_tire_repaired)
        websocket_api.async_register_command(hass, ws_sdlog)
        websocket_api.async_register_command(hass, ws_days)
        websocket_api.async_register_command(hass, ws_motion)
        hass.http.register_view(GarageImageView())
        hass.http.register_view(GarageRecordView())
        hass.http.register_view(GarageReceiptView())
        hass.http.register_view(GarageReceiptUploadView())
        # Registered even before a panel file exists: routes can't be added later without a restart.
        await hass.http.async_register_static_paths([StaticPathConfig(PANEL_JS_URL, str(PANEL_FILE), False)])
        _register_services(hass)
    if not _PANEL_REGISTERED:
        _PANEL_REGISTERED = True
        info = await hass.async_add_executor_job(_panel_file_info)
        if info:
            stamp, version = info
            # Per-version element name: a browser can't redefine a custom element, and HA caches
            # the manifest until restart, so the version is read from the panel file itself.
            async_register_built_in_panel(
                hass, component_name="custom", sidebar_title=PANEL_TITLE, sidebar_icon=PANEL_ICON,
                frontend_url_path=PANEL_URL_PATH,
                config={"_panel_custom": {"name": f"{PANEL_ELEMENT}-{version.replace('.', '-')}",
                                          "js_url": f"{PANEL_JS_URL}?v={stamp}"}},
                require_admin=False, update=True,
            )
        else:
            _PANEL_REGISTERED = False          # no panel file yet: try again on the next setup


def _rt(hass: HomeAssistant, entry_id: str | None) -> GarageRuntime:
    rts = runtimes(hass)
    if entry_id:
        if entry_id in rts:
            return rts[entry_id]
        for rt in rts.values():                    # accept the vehicle name too
            if rt.name.lower() == str(entry_id).lower():
                return rt
        raise HomeAssistantError(f"No vehicle {entry_id!r}.")
    if len(rts) == 1:
        return next(iter(rts.values()))
    raise HomeAssistantError("Say which vehicle (entry_id).")


def snapshot(rt: GarageRuntime) -> dict[str, Any]:
    fuel = None
    if rt.fuel_entity:
        st = rt.hass.states.get(rt.fuel_entity)
        if st is not None:
            try:
                litres = float(st.state)
                fuel = {"litres": litres, "percent": round(litres / rt.tank_l * 100, 1) if rt.tank_l else None,
                        "as_of": st.last_updated.isoformat()}
            except ValueError:
                fuel = None
    return {
        "entry_id": rt.entry_id, "name": rt.name, "error": rt.error, "storage": rt.storage,
        "odometer": rt.odometer, "odometer_as_of": rt.odometer_as_of, "odometer_entity": rt.odometer_entity,
        "fuel_entity": rt.fuel_entity, "tank_l": rt.tank_l, "fuel": fuel,
        "schedule": rt.schedule, "summary": rt.summary,
        "pace": None if rt.pace is None else round(rt.pace, 1), "points": rt.points,
        "economy": rt.economy(), "battery_entity": rt.battery_entity,
        "refuels": (rt.stats.get("refuels") or [])[-12:], "rest": (rt.stats.get("rest") or [])[-40:],
        "items": [s.as_dict() for s in rt.statuses],
        "tires": rt.tire_summary(),
        # Entities whose gaps the card log can fill (the panel asks garage/sdlog for those).
        "sdlog": sorted(set(rt.sdlog["map"].values())) if rt.sdlog else [],
    }


async def _sd_pull(hass: HomeAssistant, rt: GarageRuntime, sd: dict[str, Any]) -> int:
    """Copy new card-log rows onto the share. Returns how many rows were written."""
    import aiohttp

    session = async_get_clientsession(hass)
    hdrs = gsdlog.headers(sd["password"])
    tmo = aiohttp.ClientTimeout(total=20)

    async def get(path: str) -> tuple[int, str]:
        async with session.get(sd["url"] + path, headers=hdrs, timeout=tmo) as resp:
            return resp.status, await resp.text()

    def as_json(st_text):
        st, text = st_text
        if st != 200:
            return None
        try:
            return json.loads(text)
        except ValueError:
            return None

    root = rt.store.root
    state = await hass.async_add_executor_job(gsdlog.read_state, root)
    listing = as_json(await get("/api/fs/list?path=/sd/logs"))
    if listing is None:
        return 0
    cursor = state.get("cursor")
    if not gsdlog.cursor_file_alive(cursor, listing):
        if cursor:
            _LOGGER.warning("Garage %s: the card rolled past the last copied file; some rows were lost", rt.name)
        cursor = gsdlog.first_cursor(listing)
    if not cursor:
        return 0
    st, text = await get("/api/fs/download?path=/sd/logs/clock.jsonl")
    journal = gsdlog.parse_journal(text) if st == 200 else {}
    offset = gsdlog.rtc_offset_ms(as_json(await get("/api/rtc")), dt_util.utcnow())
    units = dict(state.get("units") or {})
    cfgj = as_json(await get("/api/autopid/config"))
    for row in (cfgj or {}).get("pids", []) if isinstance(cfgj, dict) else []:
        for p in row.get("parameters") or []:
            if isinstance(p, dict) and p.get("name"):
                units[p["name"]] = p.get("unit") or ""
    units.setdefault("batt_voltage", "V")
    tz = dt_util.DEFAULT_TIME_ZONE
    total, file = 0, None
    touched: set[str] = set()
    if int(state.get("deduped") or 0) < 1:
        # Once: the days copied before v0.23.0, some with a stretch copied twice.
        def all_days():
            return sorted(p.stem for p in (root / gsdlog.DIR).glob("*.jsonl"))
        touched |= set(await hass.async_add_executor_job(all_days))
    for _ in range(gsdlog.MAX_PAGES):
        st, text = await get(f"/api/logger/export?stream=params&since={cursor}&limit={gsdlog.PAGE_ROWS}")
        if st != 200:
            break
        rows, nxt, more, file = gsdlog.parse_page(text, file, journal, offset)
        if rows:
            total += await hass.async_add_executor_job(gsdlog.append_rows, root, rows, tz)
            touched |= gsdlog.days_of(rows, tz)
        if not nxt or nxt == cursor:
            break
        cursor = nxt
        # Saved after every page: a pull cut short never copies the same rows twice.
        state.update(cursor=cursor, units=units, pulled_at=dt_util.utcnow().isoformat(),
                     rows=int(state.get("rows") or 0) + len(rows))
        await hass.async_add_executor_job(gsdlog.write_state, root, state)
        if not more:
            break
    dropped = 0
    for d in sorted(touched):
        dropped += await hass.async_add_executor_job(gsdlog.dedupe_day, root, d)
    if dropped:
        _LOGGER.info("Garage %s: %s copied card-log rows dropped", rt.name, dropped)
    if touched and int(state.get("deduped") or 0) < 1:
        state["deduped"] = 1
        await hass.async_add_executor_job(gsdlog.write_state, root, state)
    return total


async def _dongle_check(hass: HomeAssistant, rt: GarageRuntime, sd: dict[str, Any]) -> None:
    """Read each expected settings component and record what has drifted (dongle.py).
    Read-only: GET /api/settings/<component>; nothing is ever written back."""
    import aiohttp

    session = async_get_clientsession(hass)
    got: dict[str, Any] = {}
    for comp in rt.dongle_expect:
        try:
            async with session.get(f"{sd['url']}/api/settings/{comp}", headers=gsdlog.headers(sd["password"]),
                                   timeout=aiohttp.ClientTimeout(total=10)) as resp:
                if resp.status == 200:
                    got[comp] = await resp.json(content_type=None)
        except Exception:                 # unreachable: unknown, not drifted
            pass
    if not got:
        return
    rt.dongle_drift = gdongle.drift(rt.dongle_expect, got)
    rt.dongle_checked = dt_util.utcnow().isoformat()
    async_dispatcher_send(hass, SIGNAL_UPDATED.format(rt.entry_id))


SECRET_KEYS = {"password", "token", "api_key", "secret"}


def _public_settings(data: Any) -> Any:
    """settings.json as the panel may see it: every password/token anywhere in it removed.
    Any signed-in user can open the panel; the dongle's admin password stays server-side."""
    if isinstance(data, dict):
        return {k: _public_settings(v) for k, v in data.items() if k.lower() not in SECRET_KEYS}
    if isinstance(data, list):
        return [_public_settings(v) for v in data]
    return data


def _sd_convert(v: float, src: str | None, dst: str | None) -> float | None:
    """A card value in the entity's unit. None when the two units can't be matched: a chart
    with the wrong unit is worse than a gap."""
    if (src or "") == (dst or ""):
        return v
    if not src or not dst:
        return None
    from homeassistant.util import unit_conversion as uc
    for conv in (uc.TemperatureConverter, uc.DistanceConverter, uc.VolumeConverter,
                 uc.PressureConverter, uc.SpeedConverter, uc.ElectricPotentialConverter):
        if src in conv.VALID_UNITS and dst in conv.VALID_UNITS:
            return conv.convert(v, src, dst)
    return None


def _items_arg(rt: GarageRuntime, raw: list[Any]) -> list[dict[str, Any]]:
    """Accept [1, 2], ["oil", "Rotate"] or [{"n": 1, "action": ...}]."""
    lookup: dict[str, dict[str, Any]] = {}
    for it in rt.schedule["items"]:
        for key in (str(it["n"]), it["id"], it["short"].lower(), it["name"].lower()):
            lookup[key] = it
    out = []
    for r in raw:
        if isinstance(r, dict):
            it = lookup.get(str(r.get("n", "")).lower())
            if it is None:
                raise HomeAssistantError(f"Unknown item {r.get('n')!r}.")
            row = {"n": it["n"], "action": r.get("action") or DEFAULT_ACTION[it["kind"]]}
            if r.get("measure") not in (None, ""):
                row["measure"] = r["measure"]
            out.append(row)
        else:
            it = lookup.get(str(r).strip().lower())
            if it is None:
                raise HomeAssistantError(f"Unknown item {r!r}.")
            out.append({"n": it["n"], "action": DEFAULT_ACTION[it["kind"]]})
    return out


async def _user_name(hass: HomeAssistant, user_id: str | None) -> str:
    if not user_id:
        return ""
    user = await hass.auth.async_get_user(user_id)
    return user.name if user and user.name else ""


def _register_services(hass: HomeAssistant) -> None:
    async def log_service(call: ServiceCall) -> ServiceResponse:
        rt = _rt(hass, call.data.get("vehicle"))
        data = {
            "items": _items_arg(rt, call.data["items"]),
            "odometer": call.data.get("odometer", rt.odometer),
            "date": call.data.get("date"),
            "notes": call.data.get("notes"),
            "cost": call.data.get("cost"),
            "by": call.data.get("by", ""),
        }
        name = await _user_name(hass, call.context.user_id)
        try:
            entry = await hass.async_add_executor_job(rt.store.add, data, "service", name)
        except GarageError as err:
            raise HomeAssistantError(str(err)) from err
        await rt.async_refresh()
        return {"entry": entry}

    async def set_profile(call: ServiceCall) -> None:
        rt = _rt(hass, call.data.get("vehicle"))
        n = _items_arg(rt, [call.data["item"]])[0]["n"]
        try:
            await hass.async_add_executor_job(rt.store.set_profile, n, call.data["profile"])
        except GarageError as err:
            raise HomeAssistantError(str(err)) from err
        await rt.async_refresh()

    hass.services.async_register(
        DOMAIN, SERVICE_LOG, log_service,
        schema=vol.Schema({
            vol.Optional("vehicle"): cv.string,
            vol.Required("items"): vol.All(cv.ensure_list, [vol.Any(cv.string, int, dict)]),
            vol.Optional("odometer"): vol.Coerce(float),
            vol.Optional("date"): cv.date,
            vol.Optional("notes"): cv.string,
            vol.Optional("cost"): vol.Coerce(float),
            vol.Optional("by"): vol.In(["self", "dealer", "shop", ""]),
        }),
        supports_response=SupportsResponse.OPTIONAL,
    )
    async def set_odometer(call: ServiceCall) -> None:
        rt = _rt(hass, call.data.get("vehicle"))
        try:
            await hass.async_add_executor_job(rt.store.set_odometer, call.data["miles"])
        except GarageError as err:
            raise HomeAssistantError(str(err)) from err
        await rt.async_refresh()

    hass.services.async_register(
        DOMAIN, SERVICE_ODOMETER, set_odometer,
        schema=vol.Schema({vol.Optional("vehicle"): cv.string, vol.Required("miles"): vol.Coerce(float)}),
    )

    async def export_record(call: ServiceCall) -> ServiceResponse:
        rt = _rt(hass, call.data.get("vehicle"))
        r = await async_export(rt, call.data.get("costs", False), True)
        if r["save_error"]:
            raise HomeAssistantError(f"Service record not saved: {r['save_error']}")
        return {"folder": r["saved"], "files": list(r["names"].values())}

    hass.services.async_register(
        DOMAIN, SERVICE_EXPORT, export_record,
        schema=vol.Schema({vol.Optional("vehicle"): cv.string, vol.Optional("costs", default=False): cv.boolean}),
        supports_response=SupportsResponse.OPTIONAL,
    )
    hass.services.async_register(
        DOMAIN, SERVICE_PROFILE, set_profile,
        schema=vol.Schema({
            vol.Optional("vehicle"): cv.string,
            vol.Required("item"): vol.Any(cv.string, int),
            vol.Required("profile"): vol.In(["normal", "severe"]),
        }),
    )


@websocket_api.websocket_command({vol.Required("type"): "garage/get", vol.Optional("entry_id"): str})
@websocket_api.async_response
async def ws_get(hass, connection, msg):
    rts = runtimes(hass)
    vehicles = [{"entry_id": r.entry_id, "name": r.name,
                 "summary": {k: r.summary.get(k, 0) for k in ("over", "soon", "nolog")},
                 "unit": r.schedule.get("unit", "mi")} for r in rts.values()]
    if not rts:
        connection.send_result(msg["id"], {"vehicles": [], "vehicle": None})
        return
    try:
        rt = _rt(hass, msg.get("entry_id") or next(iter(rts)))
    except HomeAssistantError as err:
        connection.send_error(msg["id"], "not_found", str(err))
        return
    log = await hass.async_add_executor_job(rt.store.entries) if rt.storage.get("has_log") else []
    settings = await hass.async_add_executor_job(rt.store.settings) if rt.storage.get("exists") else {}
    try:
        receipts = await hass.async_add_executor_job(rt.store.receipts)
    except OSError:
        receipts = {}
    connection.send_result(msg["id"], {"vehicles": vehicles, "vehicle": snapshot(rt),
                                       "log": log, "settings": _public_settings(settings), "receipts": receipts})


async def _ws_write(hass, connection, msg, work):
    try:
        rt = _rt(hass, msg.get("entry_id"))
        name = await _user_name(hass, connection.user.id if connection.user else None)
        result = await hass.async_add_executor_job(work, rt, name)
    except (GarageError, HomeAssistantError) as err:
        connection.send_error(msg["id"], "failed", str(err))
        return
    await rt.async_refresh()
    connection.send_result(msg["id"], {"result": result, "vehicle": snapshot(rt)})


@websocket_api.websocket_command({vol.Required("type"): "garage/add", vol.Optional("entry_id"): str,
                                  vol.Required("entry"): dict})
@websocket_api.async_response
async def ws_add(hass, connection, msg):
    def work(rt, name):
        data = dict(msg["entry"])
        data["items"] = _items_arg(rt, data.get("items") or [])
        return rt.store.add(data, "app", name)
    await _ws_write(hass, connection, msg, work)


# NOT "id": the websocket protocol owns that key (it is the message counter), so a
# command field named id is silently replaced by an integer before it reaches us.
@websocket_api.websocket_command({vol.Required("type"): "garage/update", vol.Optional("entry_id"): str,
                                  vol.Required("log_id"): str, vol.Required("entry"): dict})
@websocket_api.async_response
async def ws_update(hass, connection, msg):
    def work(rt, name):
        data = dict(msg["entry"])
        if "items" in data:
            data["items"] = _items_arg(rt, data["items"] or [])
        return rt.store.update(msg["log_id"], data, name)
    await _ws_write(hass, connection, msg, work)


@websocket_api.websocket_command({vol.Required("type"): "garage/delete", vol.Optional("entry_id"): str,
                                  vol.Required("log_id"): str})
@websocket_api.async_response
async def ws_delete(hass, connection, msg):
    await _ws_write(hass, connection, msg, lambda rt, name: rt.store.delete(msg["log_id"], name))


@websocket_api.websocket_command({vol.Required("type"): "garage/set_profile", vol.Optional("entry_id"): str,
                                  vol.Required("n"): int, vol.Required("profile"): vol.In(["normal", "severe"])})
@websocket_api.async_response
async def ws_profile(hass, connection, msg):
    await _ws_write(hass, connection, msg, lambda rt, name: rt.store.set_profile(msg["n"], msg["profile"]))


def _receipts_for_export(rt: GarageRuntime, entries: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Every receipt of a live entry, newest entry first, images inlined so the page stands alone."""
    by_n = {int(it["n"]): it for it in rt.schedule["items"]}
    files = rt.store.receipts()
    out = []
    for e in sorted(entries, key=lambda e: e.get("date") or "", reverse=True):
        for name in files.get(e.get("id"), []):
            ext = name.rsplit(".", 1)[-1].lower()
            mime = RECEIPT_TYPES.get(ext, "")
            r = {"date": e.get("date"), "name": name, "mime": mime,
                 "work": ", ".join(by_n.get(int(i["n"]), {}).get("short", "") for i in e.get("items", []))}
            p = rt.store.receipt_path(name)
            if p is not None and mime.startswith("image/") and ext != "heic":
                r["data"] = base64.b64encode(p.read_bytes()).decode("ascii")
            out.append(r)
    return out


async def async_export(rt: GarageRuntime, costs: bool = False, save: bool = True,
                       receipts: bool = True) -> dict[str, Any]:
    """The service record for a sale: printable HTML and a CSV, also saved under exports/."""
    hass = rt.hass
    # Recompute first: right after a restart the statuses can still be empty, and a record
    # with an empty status table looks like a vehicle with nothing on its schedule.
    await rt.async_refresh()
    if not rt.statuses:
        raise HomeAssistantError(rt.error or "The schedule isn't loaded yet; try again in a moment.")

    def work():
        entries = rt.store.entries() if rt.store.status()["has_log"] else []
        settings = rt.store.settings() if rt.store.status()["exists"] else {}
        try:
            rc = _receipts_for_export(rt, entries) if receipts else []
        except OSError:
            rc = []
        return entries, settings, rc

    entries, settings, rc = await hass.async_add_executor_job(work)
    today = dt_util.now().date()
    info = settings.get("vehicle") if isinstance(settings.get("vehicle"), dict) else {}
    title = gexport.vehicle_title(rt.name, info)
    page = gexport.build_html(rt.schedule, entries, rt.statuses, rt.name, rt.odometer, today, info, costs, rc)
    table = gexport.build_csv(rt.schedule, entries, costs)
    names = {"html": gexport.filename(title, today, "html"), "csv": gexport.filename(title, today, "csv")}
    saved, save_error = None, None
    if save:
        try:
            saved = await hass.async_add_executor_job(
                rt.store.save_export, {names["html"]: page, names["csv"]: table})
        except (GarageError, OSError) as err:
            save_error = str(err)
    return {"html": page, "csv": table, "names": names, "saved": saved, "save_error": save_error,
            "has_costs": gexport.has_costs(entries)}


@websocket_api.websocket_command({vol.Required("type"): "garage/export", vol.Optional("entry_id"): str,
                                  vol.Optional("costs", default=False): bool,
                                  vol.Optional("save", default=True): bool,
                                  vol.Optional("receipts", default=True): bool})
@websocket_api.async_response
async def ws_export(hass, connection, msg):
    try:
        rt = _rt(hass, msg.get("entry_id"))
        result = await async_export(rt, msg["costs"], msg["save"], msg["receipts"])
    except (GarageError, HomeAssistantError) as err:
        connection.send_error(msg["id"], "failed", str(err))
        return
    connection.send_result(msg["id"], result)


@websocket_api.websocket_command({vol.Required("type"): "garage/set_odometer", vol.Optional("entry_id"): str,
                                  vol.Required("miles"): vol.Coerce(float)})
@websocket_api.async_response
async def ws_odometer(hass, connection, msg):
    await _ws_write(hass, connection, msg, lambda rt, name: rt.store.set_odometer(msg["miles"]))


@websocket_api.websocket_command({vol.Required("type"): "garage/tire_repaired", vol.Optional("entry_id"): str,
                                  vol.Required("pos"): vol.In(list(gtires.POS))})
@websocket_api.async_response
async def ws_tire_repaired(hass, connection, msg):
    """A repaired tire's leak history starts again today (the chip and the Home row clear)."""
    try:
        rt = _rt(hass, msg.get("entry_id"))
    except HomeAssistantError as err:
        connection.send_error(msg["id"], "not_found", str(err))
        return
    gtires.mark_repaired(rt.stats.setdefault("tires", gtires.empty()), msg["pos"], dt_util.now().date().isoformat())
    try:
        await hass.async_add_executor_job(rt.store.save_stats, rt.stats)
    except GarageError as err:
        connection.send_error(msg["id"], "failed", str(err))
        return
    async_dispatcher_send(hass, SIGNAL_UPDATED.format(rt.entry_id))
    connection.send_result(msg["id"], {"vehicle": snapshot(rt)})


class GarageRecordView(HomeAssistantView):
    """The service record as a page (or CSV). Opened from the panel through a signed path."""

    url = "/api/garage/{entry_id}/record.{ext}"
    name = "api:garage:record"
    requires_auth = True

    async def get(self, request, entry_id, ext):
        from aiohttp import web

        hass = request.app["hass"]
        rt = runtimes(hass).get(entry_id)
        if rt is None or ext not in ("html", "csv"):
            return web.Response(status=404)
        r = await async_export(rt, request.query.get("costs") == "1", save=False,
                               receipts=request.query.get("receipts") != "0")
        headers = {"Cache-Control": "no-store"}
        if ext == "csv":
            headers["Content-Disposition"] = f'attachment; filename="{r["names"]["csv"]}"'
            return web.Response(text=r["csv"], content_type="text/csv", charset="utf-8", headers=headers)
        return web.Response(text=r["html"], content_type="text/html", charset="utf-8", headers=headers)


class GarageImageView(HomeAssistantView):
    """The vehicle's picture, read from its folder on the share (it is not shipped with the code)."""

    url = "/api/garage/{entry_id}/image"
    name = "api:garage:image"
    requires_auth = True

    async def get(self, request, entry_id):
        from aiohttp import web

        hass = request.app["hass"]
        rt = runtimes(hass).get(entry_id)
        if rt is None:
            return web.Response(status=404)

        names = (NIGHT_NAMES + IMAGE_NAMES) if request.query.get("night") == "1" else IMAGE_NAMES
        if request.query.get("top") == "1":
            names = TOP_NAMES          # never another view of the vehicle in its place

        def find():
            for nm in names:
                p = rt.store.root / nm
                if p.is_file():
                    return p
            return None

        path = await hass.async_add_executor_job(find)
        if path is None:
            return web.Response(status=404)
        return web.FileResponse(path, headers={"Cache-Control": "private, max-age=3600"})


class GarageReceiptView(HomeAssistantView):
    """One receipt file from receipts/<folder>/, by its exact name (nothing else in that folder)."""

    url = "/api/garage/{entry_id}/receipt/{name}"
    name = "api:garage:receipt"
    requires_auth = True

    async def get(self, request, entry_id, name):
        from aiohttp import web

        hass = request.app["hass"]
        rt = runtimes(hass).get(entry_id)
        if rt is None:
            return web.Response(status=404)
        path = await hass.async_add_executor_job(rt.store.receipt_path, name)
        if path is None:
            return web.Response(status=404)
        return web.FileResponse(path, headers={"Cache-Control": "private, max-age=86400"})


class GarageReceiptUploadView(HomeAssistantView):
    """Attach a photo or PDF to a log entry: multipart, fields log_id and file."""

    url = "/api/garage/{entry_id}/receipt"
    name = "api:garage:receipt:upload"
    requires_auth = True

    async def post(self, request, entry_id):
        from aiohttp import web

        hass = request.app["hass"]
        rt = runtimes(hass).get(entry_id)
        if rt is None:
            return self.json_message("No such vehicle.", 404)
        log_id, data, ext = None, b"", ""
        try:
            reader = await request.multipart()
            async for part in reader:
                if part.name == "log_id":
                    log_id = (await part.text()).strip()
                elif part.name == "file":
                    fname = part.filename or ""
                    ext = fname.rsplit(".", 1)[-1] if "." in fname else ""
                    if not ext:
                        ext = {"image/jpeg": "jpg", "image/png": "png", "image/heic": "heic",
                               "image/webp": "webp", "application/pdf": "pdf"}.get(part.headers.get("Content-Type", ""), "")
                    data = await part.read(decode=False)
        except Exception as err:  # noqa: BLE001 - a malformed upload is the sender's problem
            return self.json_message(f"Couldn't read the upload: {err}", 400)
        if not log_id or not re.fullmatch(r"[0-9a-f]{6,32}", log_id):
            return self.json_message("Which entry is this for?", 400)
        try:
            name = await hass.async_add_executor_job(rt.store.save_receipt, log_id, data, ext)
        except NotFound as err:
            return self.json_message(str(err), 404)
        except GarageError as err:
            return self.json_message(str(err), err.status)
        return self.json({"name": name})


@websocket_api.websocket_command({vol.Required("type"): "garage/sdlog", vol.Optional("entry_id"): str,
                                  vol.Required("spans"): {str: [[vol.Coerce(float)]]}})
@websocket_api.async_response
async def ws_sdlog(hass, connection, msg):
    """What the card recorded inside spans where HA had no reading.

    spans: {entity_id: [[start_ms, end_ms], ...]} -> {"points": {entity_id: [[ms, value], ...]}},
    values in the entity's own unit. Read-only: nothing here touches an HA state."""
    try:
        rt = _rt(hass, msg.get("entry_id"))
    except HomeAssistantError as err:
        connection.send_error(msg["id"], "not_found", str(err))
        return
    sd = rt.sdlog
    if not sd:
        connection.send_result(msg["id"], {"points": {}})
        return
    by_entity = {e: p for p, e in sd["map"].items()}
    state = await hass.async_add_executor_job(gsdlog.read_state, rt.store.root)
    units = state.get("units") or {}
    tz = dt_util.DEFAULT_TIME_ZONE
    out: dict[str, list[list[float]]] = {}
    for ent, spans in (msg["spans"] or {}).items():
        param = by_entity.get(ent)
        st = hass.states.get(ent)
        if not param or not isinstance(spans, list):
            continue
        dst = (st.attributes or {}).get("unit_of_measurement") if st else None
        src = units.get(param)
        pts: list[list[float]] = []
        for sp in spans[:200]:
            if len(sp) != 2 or sp[1] <= sp[0]:
                continue
            got = await hass.async_add_executor_job(gsdlog.read_window, rt.store.root, {param},
                                                    sp[0] / 1000.0, sp[1] / 1000.0, tz)
            for t, v in got.get(param, []):
                cv_ = _sd_convert(v, src, dst)
                if cv_ is None:
                    break
                pts.append([round(t * 1000), cv_])
        if pts:
            out[ent] = gsdlog.thin(pts)
    connection.send_result(msg["id"], {"points": out})


@websocket_api.websocket_command({vol.Required("type"): "garage/days", vol.Optional("entry_id"): str,
                                  vol.Optional("days", default=14): vol.All(vol.Coerce(int), vol.Range(min=1, max=120))})
@websocket_api.async_response
async def ws_days(hass, connection, msg):
    """Each of the last N local days the SD card has a file for (days.py), oldest first, with
    that day's cold and warm tire reads. A day the card has no file for is absent: the panel
    says it does not know, never that the truck sat still."""
    try:
        rt = _rt(hass, msg.get("entry_id"))
    except HomeAssistantError as err:
        connection.send_error(msg["id"], "not_found", str(err))
        return
    if not rt.sdlog:
        connection.send_result(msg["id"], {"days": [], "today": dt_util.now().date().isoformat()})
        return
    today = dt_util.now().date().isoformat()
    out = await hass.async_add_executor_job(gdays.recent, rt.store.root, today, msg["days"])
    tires = {r.get("d"): r for r in (rt.stats.get("tires") or {}).get("days", []) if isinstance(r, dict)}
    for d in out:
        t = tires.get(d["d"])
        if t:
            d["tires"] = {"cold": t.get("cold") or {}, "warm": t.get("warm") or {}}
    connection.send_result(msg["id"], {"days": out, "today": today})


@websocket_api.websocket_command({vol.Required("type"): "garage/motion", vol.Optional("entry_id"): str,
                                  vol.Optional("days", default=14): vol.All(vol.Coerce(int), vol.Range(min=1, max=120))})
@websocket_api.async_response
async def ws_motion(hass, connection, msg):
    """How the drives were driven (motion.py): the vehicle's last N card days with each drive's
    smoothness, launches, bumps and coffee verdict, its 30-day records, and a board of every
    vehicle that has a card (30-day smoothness, best 0-60, coffee streak). A vehicle with no
    card is left off the board, never ranked as zero."""
    try:
        rt = _rt(hass, msg.get("entry_id"))
    except HomeAssistantError as err:
        connection.send_error(msg["id"], "not_found", str(err))
        return
    today = dt_util.now().date().isoformat()

    def build():
        out = {"today": today, "days": [], "records": None, "board": []}
        if rt.sdlog:
            out["days"] = gmotion.recent(rt.store.root, today, msg["days"])
            out["records"] = gmotion.records(gmotion.recent(rt.store.root, today, 30))
        for other in runtimes(hass).values():
            if not other.sdlog:
                continue
            r = gmotion.records(gmotion.recent(other.store.root, today, 30))
            if not r["drives"]:
                continue
            out["board"].append({"name": other.name, "entry_id": other.entry_id,
                                 "smooth": r["smooth"], "mi": r["mi"], "drives": r["drives"],
                                 "launch60": r["launch"]["60"], "launch30": r["launch"]["30"],
                                 "coffee": r["coffee"]["streak"]})
        out["board"].sort(key=lambda b: -(b["smooth"] or 0))
        return out

    connection.send_result(msg["id"], await hass.async_add_executor_job(build))
