"""The direct tire poll: config parsing, when it asks, and reading a test-endpoint reply."""
from datetime import datetime, timedelta
import importlib.util, pathlib

spec = importlib.util.spec_from_file_location(
    "tirepoll", pathlib.Path(__file__).parents[1] / "custom_components/garage/tirepoll.py")
tp = importlib.util.module_from_spec(spec); spec.loader.exec_module(tp)

REQ = {"kind": "psi", "unit": "kPa", "cmd": "21302", "init": "x;",
       "expr": {"fl": "a", "fr": "b", "rl": "c", "rr": "d"}}


def test_config_needs_a_url_and_a_usable_request():
    assert tp.parse_config(None) is None
    assert tp.parse_config({"url": "http://d"}) is None
    assert tp.parse_config({"url": "", "requests": [REQ]}) is None
    c = tp.parse_config({"url": "http://d/", "requests": [REQ, {"kind": "bogus"}]})
    assert c["url"] == "http://d" and len(c["requests"]) == 1 and c["every_h"] == 12


def test_it_asks_on_engine_start_only():
    assert tp.started(12.6, 14.1)
    assert tp.started(None, 13.9)
    assert not tp.started(14.0, 14.1)       # already running
    assert not tp.started(12.6, 12.7)       # parked
    assert not tp.started(12.6, None)


def test_due_every_n_hours():
    now = datetime(2026, 12, 2, 12)
    assert tp.due(None, now, 12)
    assert not tp.due(now - timedelta(hours=11), now, 12)
    assert tp.due(now - timedelta(hours=12), now, 12)


def test_a_silent_sensor_is_missing_not_flat():
    # raw 0 from a sensor the module has not heard yet -> (0/58-0.5)*100 = -50 kPa
    got = tp.readings(REQ, {"ok": True, "values": [181.0, 181.0, 179.3, -50.0]})
    assert got == {"fl": 181.0, "fr": 181.0, "rl": 179.3}
    assert "rr" not in got


def test_temps_drop_only_the_raw_zero():
    req = dict(REQ, kind="temp", unit="°C")
    assert tp.readings(req, {"ok": True, "values": [5, -40, 0, None]}) == {"fl": 5.0, "rl": 0.0}


def test_a_failed_reply_reads_nothing():
    assert tp.readings(REQ, {"ok": False, "values": [181]}) == {}
    assert tp.readings(REQ, {"ok": True, "values": [None, None, None, None]}) == {}
    assert tp.readings(REQ, "garbage") == {}


def test_delayed_ask_runs_on_the_event_loop():
    """async_call_later runs a non-@callback target in a worker thread, where
    hass.async_create_task raises: the engine-start tire read never happened (v0.12.1)."""
    import re
    from pathlib import Path
    src = (Path(__file__).parent.parent / "custom_components/garage/__init__.py").read_text()
    calls = re.findall(r"async_call_later\(hass,[^\n]*(?:\n[^\n]*)?", src)
    assert calls
    for c in calls:
        assert "lambda" not in c, c
    assert re.search(r"@callback\s+def ask_later\(", src)


def test_missing_tires_are_asked_again():
    cfg = tp.parse_config({"url": "http://d", "requests": [REQ, dict(REQ, kind="temp")]})
    assert cfg["retry_s"] == 60 and cfg["retries"] == 10
    assert tp.missing(cfg, {"fr", "rl"}) == {"fl", "rr"}      # the 2026-12-03 start read
    assert tp.missing(cfg, {"fl", "fr", "rl", "rr"}) == set()
    assert tp.parse_config({"url": "http://d", "retries": 0, "requests": [REQ]})["retries"] == 0


def test_retry_runs_on_the_event_loop_and_only_while_running():
    src = (pathlib.Path(__file__).parents[1] / "custom_components/garage/__init__.py").read_text()
    i = src.index("def retry_later")
    assert "@callback" in src[i - 40:i]
    assert "RUNNING_V" in src[i:i + 300]
    assert "async_call_later(hass, poll[\"retry_s\"], retry_later)" in src
    assert 'last["have"], last["tries"] = set(), 0' in src


def test_vpn_url_is_a_second_address_and_the_last_good_one_goes_first():
    c = tp.parse_config({"url": "http://lan/", "vpn_url": "http://vpn/", "requests": [REQ]})
    assert c["urls"] == ["http://lan", "http://vpn"] and c["url"] == "http://lan"
    assert tp.parse_config({"url": "http://lan", "requests": [REQ]})["urls"] == ["http://lan"]
    assert tp.parse_config({"url": "http://lan", "vpn_url": "http://lan/", "requests": [REQ]})["urls"] == ["http://lan"]
    assert tp.parse_config({"url": "http://lan", "vpn_url": "", "requests": [REQ]})["urls"] == ["http://lan"]
    assert tp.order(c["urls"], None) == ["http://lan", "http://vpn"]
    assert tp.order(c["urls"], "http://vpn") == ["http://vpn", "http://lan"]
    assert tp.order(c["urls"], "http://gone") == ["http://lan", "http://vpn"]
