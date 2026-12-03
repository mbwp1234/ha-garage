"""v0.14: a vehicle that runs on engine hours (the jet ski), time-only items, and receipt files."""
from __future__ import annotations

import importlib.util
import sys
from datetime import date
from pathlib import Path

import pytest

ROOT = Path(__file__).parents[1] / "custom_components" / "garage"


def _load(name):
    spec = importlib.util.spec_from_file_location(f"g_{name}", ROOT / f"{name}.py")
    mod = importlib.util.module_from_spec(spec)
    sys.modules[f"g_{name}"] = mod
    spec.loader.exec_module(mod)
    return mod


sched = _load("schedule")
store = _load("store")
ex = _load("export")

SPARK = sched.load_schedule("seadoo_spark_900ace")
TODAY = date(2026, 12, 3)


def by_id(statuses):
    return {s.id: s for s in statuses}


# ------------------------------------------------------------ the schedule
def test_spark_schedule_matches_the_operators_guide():
    it = {i["id"]: i for i in SPARK["items"]}
    assert SPARK["unit"] == "h"
    assert (it["oil"]["normal"], it["oil"]["months"]) == (100, 12)
    assert (it["check"]["normal"], it["check"]["months"], it["check"]["kind"]) == (100, 12, "inspect")
    assert (it["plugs"]["normal"], it["plugs"]["months"]) == (200, 24)
    assert (it["splines"]["normal"], it["splines"]["months"]) == (200, 24)
    assert (it["coolant"]["normal"], it["coolant"]["months"]) == (300, 60)
    assert it["winterize"]["normal"] is None and it["winterize"]["months"] == 12


def test_nothing_logged_is_never_logged_not_zero():
    st = by_id(sched.compute(SPARK, [], 42.6, TODAY))
    # Oil at 42.6 h of 100: not yet due by hours, but with no record the clock is unknown.
    assert st["oil"].remaining == pytest.approx(57.4)
    assert st["winterize"].status == "nolog"          # time only, never logged
    assert st["winterize"].remaining is None


def test_hours_keep_a_tenth_and_months_can_win():
    log = [{"id": "a", "date": "2026-10-18", "odometer": 38.0,
            "items": [{"n": 1, "action": "changed"}, {"n": 3, "action": "changed"}]}]
    st = by_id(sched.compute(SPARK, log, 42.6, TODAY))
    assert st["oil"].due_at == pytest.approx(138.0)
    assert st["oil"].remaining == pytest.approx(95.4)
    assert st["oil"].due_date == "2027-10-18"
    assert st["oil"].status == "ok"
    assert st["winterize"].status == "ok" and st["winterize"].due_date == "2027-10-18"
    assert st["winterize"].due_at is None


def test_time_only_item_goes_soon_and_over_by_date():
    log = [{"id": "a", "date": "2025-10-01", "odometer": 30, "items": [{"n": 3, "action": "changed"}]}]
    assert by_id(sched.compute(SPARK, log, 40, date(2026, 9, 15)))["winterize"].status == "soon"
    assert by_id(sched.compute(SPARK, log, 40, date(2026, 10, 2)))["winterize"].status == "over"


def test_hours_soon_window_is_a_tenth_of_the_interval():
    assert sched.soon_window(100, "h") == (10, 30)
    assert sched.soon_window(300, "h") == (30, 30)
    assert sched.soon_window(None, "h") == (0, 30)
    assert sched.soon_window(5000) == (500, 30)          # miles unchanged
    log = [{"id": "a", "date": "2026-11-01", "odometer": 0, "items": [{"n": 1, "action": "changed"}]}]
    assert by_id(sched.compute(SPARK, log, 91, TODAY))["oil"].status == "soon"
    assert by_id(sched.compute(SPARK, log, 89, TODAY))["oil"].status == "ok"


def test_miles_vehicle_still_rounds_to_whole_miles():
    tac = sched.load_schedule("toyota_tacoma_3g")
    log = [{"id": "a", "date": "2026-06-12", "odometer": 82050, "items": [{"n": 1, "action": "changed"}]}]
    oil = sched.compute(tac, log, 85396.4, TODAY)[0]
    assert isinstance(oil.remaining, int) and isinstance(oil.due_at, int)


def test_poster_columns_skip_time_only_items():
    cols = sched.poster_columns(SPARK, upto=300, step=100)
    assert all(3 not in c["normal"] for c in cols.values())


# ------------------------------------------------------------ the store
@pytest.fixture
def mount(tmp_path):
    (tmp_path / "share").mkdir()
    return tmp_path / "share"


def _gs(mount, decimals=0, folder="spark"):
    cfg = store.StoreConfig(mount_path=str(mount), folder=folder, require_mount=False, decimals=decimals)
    return store.GarageStore(cfg, {1, 2, 3, 4, 5, 6}, today=lambda: TODAY)


def test_hours_store_keeps_a_tenth(mount):
    gs = _gs(mount, decimals=1)
    e = gs.add({"odometer": "42.64", "date": "2026-10-18", "items": [{"n": 1, "action": "changed"}]})
    assert e["odometer"] == 42.6
    assert gs.set_odometer("43.25")["miles"] == pytest.approx(43.2, abs=0.051)


def test_miles_store_still_rounds(mount):
    gs = _gs(mount)
    assert gs.add({"odometer": "12,345.6", "date": "2026-10-18", "items": [{"n": 1, "action": "changed"}]})["odometer"] == 12346


def test_receipts_live_beside_the_vehicle_folders(mount):
    gs = _gs(mount, folder="tacoma")
    assert gs.receipt_root == mount / "receipts" / "tacoma"
    assert gs.receipts() == {}                            # no folder yet: none, not an error


def test_save_and_list_receipts(mount):
    gs = _gs(mount, folder="tacoma")
    e = gs.add({"odometer": 85412, "date": "2026-12-02", "items": [{"n": 1, "action": "changed"}]})
    n1 = gs.save_receipt(e["id"], b"\xff\xd8jpeg", "JPG")
    n2 = gs.save_receipt(e["id"], b"%PDF-1.4", "pdf")
    assert n1 == f"2026-12-02-{e['id']}.jpg"
    assert n2 == f"2026-12-02-{e['id']}-2.pdf"
    assert gs.receipts() == {e["id"]: [n1, n2]}
    assert gs.receipt_path(n1).read_bytes() == b"\xff\xd8jpeg"


def test_receipts_saved_by_the_chat_are_picked_up(mount):
    gs = _gs(mount, folder="kona")
    d = mount / "receipts" / "kona"
    d.mkdir(parents=True)
    (d / "2026-11-20-abc123def456.jpg").write_bytes(b"x")
    (d / "2026-11-20-unlogged.jpg").write_bytes(b"x")     # left alone
    (d / "notes.txt").write_text("x")
    assert gs.receipts() == {"abc123def456": ["2026-11-20-abc123def456.jpg"]}


def test_receipt_names_cannot_escape_the_folder(mount):
    gs = _gs(mount, folder="tacoma")
    (mount / "tacoma").mkdir()
    (mount / "tacoma" / "settings.json").write_text("{}")
    for bad in ("../tacoma/settings.json", "settings.json", "2026-12-02-abc123.exe", "", "..", "2026-12-02-ABC123.jpg/x"):
        assert gs.receipt_path(bad) is None


def test_receipt_refuses_unknown_entry_and_bad_files(mount):
    gs = _gs(mount, folder="tacoma")
    e = gs.add({"odometer": 1, "date": "2026-12-02", "items": [{"n": 1, "action": "changed"}]})
    with pytest.raises(store.NotFound):
        gs.save_receipt("deadbeef0000", b"x", "jpg")
    with pytest.raises(store.GarageError):
        gs.save_receipt(e["id"], b"x", "exe")
    with pytest.raises(store.GarageError):
        gs.save_receipt(e["id"], b"", "jpg")


# ------------------------------------------------------------ the record
def test_record_speaks_hours_and_months():
    log = [{"id": "a", "date": "2026-10-18", "odometer": 38.0, "by": "self", "notes": "",
            "items": [{"n": 1, "action": "changed"}, {"n": 3, "action": "changed"}]}]
    sts = sched.compute(SPARK, log, 42.6, TODAY)
    page = ex.build_html(SPARK, log, sts, "Spark", 42.6, TODAY)
    assert "42.6 h" in page
    assert "100 h or 12 mo" in page
    assert "every 12 mo" in page                          # winterize, time only
    assert "138 h" in page                                # oil due
    assert " mi<" not in page and " mi " not in page
    assert "<th class=num>Hours</th>" in page
    rows = list(ex.build_csv(SPARK, log).splitlines())
    assert rows[0].startswith("Date,Hours,") and ",38.0," in rows[1]


def test_record_prints_receipts_at_the_back():
    log = [{"id": "a", "date": "2026-10-18", "odometer": 38.0, "items": [{"n": 1, "action": "changed"}]}]
    sts = sched.compute(SPARK, log, 42.6, TODAY)
    rc = [{"date": "2026-10-18", "work": "Oil", "name": "2026-10-18-a.jpg", "mime": "image/jpeg", "data": "AAAA"},
          {"date": "2026-10-18", "work": "Oil", "name": "2026-10-18-a-2.pdf", "mime": "application/pdf"}]
    page = ex.build_html(SPARK, log, sts, "Spark", 42.6, TODAY, receipts=rc)
    assert page.index("Receipts</h2>") > page.index("Service history</h2>")
    assert 'src="data:image/jpeg;base64,AAAA"' in page
    assert "2026-10-18-a-2.pdf (kept on file)" in page
    assert "Receipts</h2>" not in ex.build_html(SPARK, log, sts, "Spark", 42.6, TODAY)
