import dcode  # Configure BLAS before importing NumPy.
import hashlib
from pathlib import Path
import tempfile
import time
import unittest

import numpy as np
from dcode.instance import InstanceLock
from dcode.model import CodeModel
from dcode.seed import SEED_CODE
from dcode.storage import Store, MAX_CODE_BYTES, atomic_text
from dcode.worker import Learner


class ModelTests(unittest.TestCase):
    def test_training_changes_weights_and_reduces_loss(self):
        model = CodeModel()
        before = model.params["w1"].copy()
        losses = [model.train_step("x = 1\n" * 80) for _ in range(100)]
        self.assertFalse(np.array_equal(before, model.params["w1"]))
        self.assertLess(np.mean(losses[-10:]), np.mean(losses[:10]) * 0.5)
        self.assertTrue(all(np.isfinite(losses)))

    def test_roundtrip_restores_weights_optimizer_and_random_state(self):
        a = CodeModel()
        for _ in range(5):
            a.train_step(SEED_CODE)
        b = CodeModel.load(a.dump())
        self.assertEqual(a.steps, b.steps)
        for group in ("params", "m", "v"):
            for key in a.params:
                np.testing.assert_array_equal(getattr(a, group)[key], getattr(b, group)[key])
        self.assertEqual(a.train_step(SEED_CODE), b.train_step(SEED_CODE))
        np.testing.assert_array_equal(a.params["w1"], b.params["w1"])
        self.assertEqual(a.generate("def ", 40), b.generate("def ", 40))

    def test_generation_is_bounded_safe_text(self):
        model = CodeModel()
        result = model.generate("# Привет\ndef ", 80)
        self.assertEqual(len(result), 80)
        self.assertTrue(all(c in "\t\n" or 32 <= ord(c) < 127 for c in result))
        for length, temperature in ((0, 0.7), (2001, 0.7), (20, 0)):
            with self.assertRaises(ValueError):
                model.generate("", length, temperature)

    def test_invalid_checkpoint_does_not_silently_reset(self):
        with self.assertRaises(Exception):
            CodeModel.load(b"bad data")


class StorageTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.directory = Path(self.temp.name)
        self.store = Store(self.directory)

    def tearDown(self):
        self.store.close()
        self.temp.cleanup()

    def test_deduplication_and_size_limit(self):
        self.assertTrue(self.store.add_sample("print(1)"))
        self.assertFalse(self.store.add_sample("print(1)"))
        self.assertFalse(self.store.add_sample("   "))
        self.assertEqual(self.store.stats(), (1, 0))
        with self.assertRaises(ValueError):
            self.store.add_sample("x" * (MAX_CODE_BYTES + 1))

    def test_checkpoint_and_progress_survive_restart(self):
        self.store.add_sample("return 42", goal=5)
        model = CodeModel()
        model.train_step("return 42")
        self.store.save(model, 1, 1)
        self.store.close()
        self.store = Store(self.directory)
        self.assertEqual(self.store.load_model().steps, 1)
        self.assertEqual(self.store.next_pending()[2:], (1, 5))

    def test_backup_is_complete_and_independent(self):
        self.store.add_sample("def hello(): pass")
        model = CodeModel()
        model.train_step("def hello(): pass")
        self.store.save(model, 1, 1)
        backup = self.directory / "backup.sqlite3"
        self.store.export_backup(backup)
        with tempfile.TemporaryDirectory() as restored:
            import shutil
            shutil.copyfile(backup, Path(restored) / "learning.sqlite3")
            other = Store(Path(restored))
            try:
                self.assertEqual(other.load_model().steps, 1)
                self.assertEqual(other.stats(), (1, 0))
            finally:
                other.close()
        with self.assertRaises(ValueError):
            self.store.export_backup(self.directory / "learning.sqlite3")

    def test_transaction_rolls_back_checkpoint_when_progress_fails(self):
        original = CodeModel()
        self.store.save(original)
        original.train_step("hello")
        self.store.db.execute("CREATE TRIGGER fail_update BEFORE UPDATE ON samples BEGIN SELECT RAISE(ABORT, 'fail'); END")
        self.store.add_sample("hello")
        with self.assertRaises(Exception):
            self.store.save(original, 1, 1)
        self.assertEqual(self.store.load_model().steps, 0)

    def test_atomic_draft_utf8(self):
        path = self.directory / "draft.txt"
        atomic_text(path, "# Привет\nprint(42)\n")
        self.assertEqual(path.read_text(encoding="utf-8"), "# Привет\nprint(42)\n")


class WorkerTests(unittest.TestCase):
    def test_exit_preserves_queue_and_resume_trains_it(self):
        with tempfile.TemporaryDirectory() as temp:
            directory = Path(temp)
            worker = Learner(directory)
            worker.commands.put(("learn", {"text": "# user example\ndef add(a, b):\n    return a + b\n"}))
            worker.stop_requested.set()
            worker.start()
            worker.join(timeout=15)
            self.assertFalse(worker.is_alive())
            store = Store(directory)
            self.assertEqual(store.stats()[0], 2)  # seed and user code
            store.close()
            resumed = Learner(directory)
            resumed.start()
            deadline = time.monotonic() + 20
            trained = False
            try:
                while time.monotonic() < deadline:
                    kind, data = resumed.events.get(timeout=10)
                    if kind == "fatal":
                        self.fail(data["text"])
                    if kind == "stats" and data["done"] == 2:
                        trained = True
                        break
            finally:
                resumed.stop_requested.set()
                resumed.join(timeout=15)
            self.assertFalse(resumed.is_alive())
            self.assertTrue(trained)
            store = Store(directory)
            self.assertEqual(store.load_model().steps, 180)
            store.close()

    def test_manual_repeat_and_pause(self):
        with tempfile.TemporaryDirectory() as temp:
            store = Store(Path(temp))
            model = CodeModel()
            learner = Learner(Path(temp))
            text = "print(42)"
            learner.handle(("learn", {"text": text}), store, model)
            learner.handle(("learn", {"text": text, "repeat": True}), store, model)
            self.assertEqual(store.next_pending()[3], 120)
            learner.handle(("pause", {"value": True}), store, model)
            self.assertTrue(learner.paused)
            store.close()

    def test_corrupt_checkpoint_is_preserved(self):
        with tempfile.TemporaryDirectory() as temp:
            store = Store(Path(temp))
            with store.db:
                store.db.execute("INSERT INTO checkpoint VALUES(1,?)", (b"broken",))
            store.close()
            worker = Learner(Path(temp))
            worker.start()
            worker.join(timeout=10)
            self.assertFalse(worker.is_alive())
            events = []
            while not worker.events.empty():
                events.append(worker.events.get()[0])
            self.assertIn("fatal", events)
            store = Store(Path(temp))
            self.assertEqual(store.db.execute("SELECT data FROM checkpoint").fetchone()[0], b"broken")
            store.close()


class InstanceTests(unittest.TestCase):
    def test_only_one_owner_and_lock_released(self):
        with tempfile.TemporaryDirectory() as temp:
            lock = InstanceLock(Path(temp))
            try:
                with self.assertRaises(RuntimeError):
                    InstanceLock(Path(temp))
            finally:
                lock.close()
            new = InstanceLock(Path(temp))
            new.close()


if __name__ == "__main__":
    unittest.main()
