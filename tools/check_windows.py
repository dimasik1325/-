"""Exercise the actual frozen executable, not just the Python source."""
import json
from pathlib import Path
import subprocess
import sys
import tempfile

exe = str(Path(sys.argv[1]).resolve())
with tempfile.TemporaryDirectory(prefix="Dcode-frozen-test-") as temp:
    directory = Path(temp)
    for mode in ("--self-test", "--smoke-test"):
        report = directory / (mode[2:] + ".json")
        subprocess.run([exe, mode, "--report", str(report), "--data-dir", str(directory / "data")],
                       check=True, timeout=90)
        result = json.loads(report.read_text(encoding="utf-8"))
        assert result["ok"], result
        print(mode, result)
    assert (directory / "data" / "learning.sqlite3").exists()
    assert (directory / "data" / "draft.txt").exists()
