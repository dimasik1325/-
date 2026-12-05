from __future__ import annotations

import argparse
import json
from pathlib import Path
import sys
import tempfile


def self_test():
    from .model import CodeModel
    from .storage import Store
    import numpy as np
    with tempfile.TemporaryDirectory(prefix="dcode-test-") as temp:
        store = Store(Path(temp))
        model = store.load_model()
        before = model.params["w1"].copy()
        store.add_sample("def hello():\n    return 42\n")
        for _ in range(3):
            model.train_step("def hello():\n    return 42\n")
        store.save(model, 1, 3)
        store.close()
        store = Store(Path(temp))
        restored = store.load_model()
        assert restored.steps == 3
        assert not np.array_equal(before, restored.params["w1"])
        np.testing.assert_array_equal(model.params["w1"], restored.params["w1"])
        generated = restored.generate("def ", 20)
        assert len(generated) == 20
        assert store.next_pending()[2] == 3
        store.close()
        return {"ok": True, "steps": 3, "parameters": model.parameter_count,
                "persistence": True, "generation": True}


def main():
    parser = argparse.ArgumentParser(description="Dcode — локальная обучаемая нейросеть для кода")
    parser.add_argument("--self-test", action="store_true")
    parser.add_argument("--report", type=Path)
    parser.add_argument("--smoke-test", action="store_true", help="Open and close the GUI for packaging tests")
    parser.add_argument("--data-dir", type=Path, help="Custom local data directory")
    args = parser.parse_args()
    if args.self_test:
        try:
            result = self_test()
        except Exception as exc:
            result = {"ok": False, "error": str(exc)}
        if args.report:
            args.report.write_text(json.dumps(result, indent=2), encoding="utf-8")
        if sys.stdout is not None:
            print(json.dumps(result))
        return 0 if result["ok"] else 1

    import tkinter as tk
    from tkinter import messagebox
    from .app import DcodeApp
    from .instance import InstanceLock
    from .storage import data_directory
    directory = args.data_dir or data_directory()
    lock = None
    root = tk.Tk()
    root.withdraw()
    try:
        directory.mkdir(parents=True, exist_ok=True)
        lock = InstanceLock(directory)
        app = DcodeApp(root, directory, testing=args.smoke_test)
        root.deiconify()
        smoke_result = {"ok": False, "gui": False}
        if args.smoke_test:
            # Wait for an actual initialized worker, then exercise generation and close.
            polls = [0]
            def check_ready():
                polls[0] += 1
                if app.failed or polls[0] > 200:
                    app.close()
                elif app.ready:
                    app.length.set(40)
                    app.generate()
                    root.after(800, check_generated)
                else:
                    root.after(100, check_ready)
            def check_generated():
                if app.failed or polls[0] > 400:
                    app.close()
                elif app.generating:
                    polls[0] += 1
                    root.after(100, check_generated)
                else:
                    result = app.output.get("1.0", "end-1c")
                    smoke_result.update(ok=len(result) == 40, gui=True, generation=len(result))
                    app.close()
            root.after(100, check_ready)
        root.mainloop()
        if args.smoke_test:
            if args.report:
                args.report.write_text(json.dumps(smoke_result), encoding="utf-8")
            return 0 if smoke_result["ok"] else 1
        return 0
    except Exception as exc:
        if args.smoke_test:
            if args.report:
                args.report.write_text(json.dumps({"ok": False, "error": str(exc)}), encoding="utf-8")
        else:
            messagebox.showerror("Не удалось запустить Dcode", str(exc), parent=root)
        root.destroy()
        return 1
    finally:
        if lock:
            lock.close()


if __name__ == "__main__":
    raise SystemExit(main())
