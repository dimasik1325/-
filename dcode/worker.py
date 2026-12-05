"""One background thread owns all neural weights and SQLite access."""
from __future__ import annotations

from pathlib import Path
from queue import Empty, Queue
from threading import Event, Thread
import traceback

from .seed import SEED_CODE
from .storage import Store


class Learner(Thread):
    def __init__(self, directory: Path):
        super().__init__(name="Dcode learner", daemon=False)
        self.directory = directory
        self.commands = Queue()
        self.events = Queue()
        self.stop_requested = Event()
        self.paused = False

    def post(self, kind, **payload):
        self.events.put((kind, payload))

    def stats(self, store, model):
        total, done = store.stats()
        self.post("stats", steps=model.steps, loss=model.loss, total=total,
                  done=done, parameters=model.parameter_count, paused=self.paused)

    def handle(self, command, store, model):
        kind, payload = command
        if kind == "learn":
            try:
                added = store.add_sample(payload["text"])
                if not added and payload.get("repeat"):
                    import hashlib
                    digest = hashlib.sha256(payload["text"].encode("utf-8")).hexdigest()
                    with store.db:
                        store.db.execute("UPDATE samples SET goal=goal+60 WHERE digest=?", (digest,))
                    added = True
                if added:
                    self.post("log", text="Пример сохранён в очередь обучения.")
                else:
                    self.post("log", text="Этот пример уже сохранён; дубликат пропущен.")
                self.stats(store, model)
            except ValueError as exc:
                self.post("error", text=str(exc))
        elif kind == "generate":
            self.post("activity", text="Генерация…")
            try:
                result = model.generate(payload["prompt"], payload["length"],
                                        payload["temperature"], self.stop_requested)
                self.post("generated", text=result)
            finally:
                self.post("generation_done")
        elif kind == "pause":
            self.paused = payload["value"]
            self.stats(store, model)
        elif kind == "backup":
            try:
                store.save(model)
                store.export_backup(Path(payload["path"]))
                self.post("log", text="Резервная копия обучения сохранена.")
            except Exception as exc:
                self.post("error", text="Не удалось создать копию: " + str(exc))

    def run(self):
        store = None
        try:
            store = Store(self.directory)
            model = store.load_model()
            store.add_sample(SEED_CODE, goal=120)
            store.save(model)
            self.post("ready")
            self.stats(store, model)
            while not self.stop_requested.is_set():
                # Bound command handling so a busy UI cannot starve learning.
                for _ in range(8):
                    try:
                        command = self.commands.get_nowait()
                    except Empty:
                        break
                    self.handle(command, store, model)
                    if self.stop_requested.is_set():
                        break
                if self.stop_requested.is_set():
                    break
                pending = None if self.paused else store.next_pending()
                if pending:
                    sample_id, text, progress, goal = pending
                    replay = store.replay_text(sample_id)
                    self.post("activity", text=f"Обучение примера #{sample_id}: {progress}/{goal}")
                    for _ in range(min(10, goal - progress)):
                        if self.stop_requested.is_set():
                            break
                        # Replay some past examples to reduce catastrophic forgetting.
                        source = replay if replay and model.rng.random() < 0.25 else text
                        model.train_step(source)
                        progress += 1
                    store.save(model, sample_id, progress)
                    self.stats(store, model)
                else:
                    self.post("activity", text="Обучение на паузе" if self.paused else "Готов к новому коду")
                    try:
                        command = self.commands.get(timeout=0.3)
                    except Empty:
                        continue
                    self.handle(command, store, model)
            # Drain accepted edits on normal exit: they remain pending for next launch.
            while True:
                try:
                    command = self.commands.get_nowait()
                except Empty:
                    break
                if command[0] == "learn":
                    self.handle(command, store, model)
            store.save(model)
        except Exception:
            detail = traceback.format_exc()
            try:
                (self.directory / "error.log").write_text(detail, encoding="utf-8")
            except OSError:
                pass
            self.post("fatal", text="Ошибка обучения. Существующие данные не сброшены.\n"
                      "Подробности: " + str(self.directory / "error.log") + "\n\n" + detail.splitlines()[-1])
        finally:
            if store is not None:
                store.close()
            self.post("stopped")
