"""Desktop/process boundary. The engine never runs on the Tk event thread."""
import json
import os
from pathlib import Path
from queue import Queue
import subprocess
from threading import Event, Lock, Thread

from .bootstrap import NO_WINDOW, prepare_runtime


class ChatClient(Thread):
    def __init__(self, directory):
        super().__init__(name="Dcode model manager", daemon=False)
        self.directory = Path(directory)
        self.events = Queue()
        self.cancel = Event()
        self.process = None
        self.engine_active = False
        self.write_lock = Lock()

    def post(self, kind, **payload):
        self.events.put(dict(kind=kind, **payload))

    def send(self, kind, **payload):
        with self.write_lock:
            if not self.engine_active or self.process is None or self.process.poll() is not None:
                return False
            try:
                self.process.stdin.write(json.dumps(dict(kind=kind, **payload), ensure_ascii=False) + "\n")
                self.process.stdin.flush()
                return True
            except (BrokenPipeError, OSError):
                return False

    def stop(self):
        self.cancel.set()
        self.send("exit")

    def force_stop(self):
        self.cancel.set()
        if self.process and self.process.poll() is None:
            self.process.terminate()

    def run(self):
        try:
            # PyInstaller's DLL search path must not leak into a different CPython.
            if os.name == "nt":
                import ctypes
                ctypes.windll.kernel32.SetDllDirectoryW(None)
            python, script = prepare_runtime(
                self.directory, lambda text: self.post("status", text=text), self.cancel,
                lambda p: setattr(self, "process", p))
            if self.cancel.is_set():
                return
            env = os.environ.copy()
            env.pop("PYTHONHOME", None)
            env.pop("PYTHONPATH", None)
            env.update(PYTHONUTF8="1", PYTHONNOUSERSITE="1", HF_HUB_DISABLE_TELEMETRY="1",
                       HF_HUB_DISABLE_XET="1", DO_NOT_TRACK="1")
            with (self.directory / "engine.log").open("a", encoding="utf-8") as log:
                self.process = subprocess.Popen(
                    [str(python), "-u", str(script), "--data-dir", str(self.directory)],
                    stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=log,
                    text=True, encoding="utf-8", bufsize=1, env=env, creationflags=NO_WINDOW)
                self.engine_active = True
                if self.cancel.is_set():
                    self.send("exit")
                for line in self.process.stdout:
                    try:
                        self.events.put(json.loads(line))
                    except ValueError:
                        log.write(line)
                        log.flush()
                self.process.wait()
                if self.process.returncode and not self.cancel.is_set():
                    self.post("error", text="Движок завершился с ошибкой. Проверьте engine.log. Сохранения не удалены.")
        except InterruptedError:
            self.post("status", text="Установка остановлена; её можно повторить.")
        except Exception as exc:
            self.post("error", text=str(exc))
        finally:
            self.engine_active = False
            self.post("stopped")
