"""Exercise the actual frozen executable. Keep mock UI and real engine tests distinct."""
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
    assert (directory / "data/chat-draft.txt").exists()
    # Explicit install consent via a testing-only command line flag (no GUI prompt).
    # Test real LoRA offline on tiny Qwen2, then on the exact pretrained model used by users.
    engine_data = directory / "engine-data"
    for real in (False, True):
        report = directory / ("real-model.json" if real else "tiny-lora.json")
        command = [exe, "--llm-self-test", "--report", str(report), "--data-dir", str(engine_data)]
        if real:
            command.append("--real-model")
        try:
            subprocess.run(command, check=True, timeout=1200)
        except Exception:
            for path in (engine_data / "install.log", engine_data / "llm-test.log"):
                if path.exists():
                    print(path, path.read_text(encoding="utf-8", errors="replace")[-18000:])
            if report.exists():
                text = report.read_text(encoding="utf-8")
                print(text)
                print("::error::" + text[-6000:].replace("%", "%25").replace("\n", "%0A").replace("\r", "%0D"))
            raise
        result = json.loads(report.read_text(encoding="utf-8"))
        assert result["ok"] and result["weights_changed"] and result["adapter_restored"], result
        print("REAL ENGINE TEST", result)
        # Persist proof into the release artifact (not user/chat data).
        proof = Path("test-reports")
        proof.mkdir(exist_ok=True)
        (proof / report.name).write_text(json.dumps(result, indent=2), encoding="utf-8")
