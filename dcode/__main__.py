from __future__ import annotations

import argparse
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
from threading import Event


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
        assert len(restored.generate("def ", 20)) == 20
        assert store.next_pending()[2] == 3
        store.close()
        return {"ok": True, "legacy_lab": True, "steps": 3, "parameters": model.parameter_count,
                "persistence": True, "generation": True}


def run_llm_test(args):
    from .bootstrap import prepare_runtime, NO_WINDOW
    from .storage import data_directory
    directory = args.data_dir or data_directory()
    directory.mkdir(parents=True, exist_ok=True)
    if args.report is None:
        raise ValueError("--llm-self-test requires --report")
    if os.name == "nt":
        import ctypes
        ctypes.windll.kernel32.SetDllDirectoryW(None)
    with (directory / "llm-test.log").open("w", encoding="utf-8") as log:
        def status(text):
            log.write(text + "\n")
            log.flush()
        try:
            python, script = prepare_runtime(directory, status, Event())
            command = [str(python), "-u", str(script.with_name("llm_selftest.py")), "--report", str(args.report.resolve())]
            if args.real_model:
                command.append("--real-model")
            env = os.environ.copy()
            env.pop("PYTHONHOME", None)
            env.pop("PYTHONPATH", None)
            env.update(PYTHONUTF8="1", HF_HUB_DISABLE_TELEMETRY="1", HF_HUB_DISABLE_XET="1")
            result = subprocess.run(command, stdout=log, stderr=subprocess.STDOUT, env=env,
                                    creationflags=NO_WINDOW, timeout=1200)
            return result.returncode
        except Exception as exc:
            args.report.write_text(json.dumps(dict(ok=False, error=str(exc))), encoding="utf-8")
            return 1


def main():
    parser = argparse.ArgumentParser(description="Dcode 2 — чат-программист с локальным LoRA-обучением")
    parser.add_argument("--self-test", action="store_true", help="Legacy byte-model tests")
    parser.add_argument("--llm-self-test", action="store_true", help="Install isolated engine and test real LoRA")
    parser.add_argument("--real-model", action="store_true", help="Download and test shipped pretrained model")
    parser.add_argument("--report", type=Path)
    parser.add_argument("--smoke-test", action="store_true", help="GUI test with explicitly mocked chat transport")
    parser.add_argument("--lab", action="store_true", help="Open the old experimental byte-model editor")
    parser.add_argument("--data-dir", type=Path)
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
    if args.llm_self_test:
        return run_llm_test(args)

    import tkinter as tk
    from tkinter import messagebox
    from .app import DcodeApp
    from .chat_app import ChatApp
    from .instance import InstanceLock
    from .storage import data_directory
    directory = args.data_dir or data_directory()
    lock, app = None, None
    root = tk.Tk()
    root.withdraw()
    result = dict(ok=False, gui=False, mocked_transport=args.smoke_test)
    try:
        directory.mkdir(parents=True, exist_ok=True)
        lock = InstanceLock(directory)
        if args.lab:
            app = DcodeApp(root, directory, testing=args.smoke_test)
        elif args.smoke_test:
            from .testing import FakeChatClient
            app = ChatApp(root, directory, testing=True, client_factory=FakeChatClient)
            app.start_model(ask=False)
        else:
            app = ChatApp(root, directory)
        root.deiconify()
        if args.smoke_test:
            polls = [0]
            sent = [False]
            def check_chat():
                polls[0] += 1
                if polls[0] > 300:
                    app.close()
                elif args.lab:
                    if app.ready:
                        result.update(ok=True, gui=True, legacy_lab=True)
                        app.close()
                    else:
                        root.after(100, check_chat)
                elif app.ready and not sent[0]:
                    sent[0] = True
                    app.prompt.insert("1.0", "Напиши функцию сложения двух чисел на Python")
                    app.send_prompt()
                    root.after(200, check_chat)
                elif sent[0] and app.last_id is not None:
                    answer = app.correction.get("1.0", "end-1c")
                    result.update(ok="def add" in answer, gui=True, prompt_to_answer_ui=True)
                    app.train_correction()
                    app.close()
                else:
                    root.after(100, check_chat)
            root.after(100, check_chat)
        root.mainloop()
        if args.smoke_test:
            if args.report:
                args.report.write_text(json.dumps(result), encoding="utf-8")
            return 0 if result["ok"] else 1
        return 0
    except Exception as exc:
        if args.smoke_test:
            if args.report:
                args.report.write_text(json.dumps({"ok": False, "error": str(exc)}), encoding="utf-8")
        else:
            messagebox.showerror("Не удалось запустить Dcode", str(exc), parent=root)
        if app is not None:
            if args.lab:
                app.worker.stop_requested.set()
                app.worker.join(timeout=10)
            elif app.client:
                app.client.stop()
                app.client.force_stop()
                app.client.join(timeout=10)
        root.destroy()
        return 1
    finally:
        if lock:
            lock.close()


if __name__ == "__main__":
    raise SystemExit(main())
