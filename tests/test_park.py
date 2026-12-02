"""Where the vehicle is parked: parkSpans in the panel, run by node against fixture drives."""
import shutil
import subprocess
from pathlib import Path

import pytest

HERE = Path(__file__).parent


@pytest.mark.skipif(not shutil.which("node"), reason="needs node")
def test_park_spans():
    r = subprocess.run(["node", str(HERE / "park_check.js")], capture_output=True, text=True)
    assert r.returncode == 0, r.stdout + r.stderr
    assert r.stdout.count("ok  ") >= 10, r.stdout      # the checks ran, not just the file


def test_park_reads_the_stop_not_the_bluetooth_drop():
    js = (HERE.parent / "custom_components/garage/frontend/garage-panel.js").read_text()
    assert "var anchor = r.stop || r.back ||" in js    # earbuds outlast the walk away
    assert "this._park(" not in js                     # the voltage-only guess is gone
