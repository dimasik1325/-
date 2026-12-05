from pathlib import Path
from contextlib import closing
import sqlite3
import tempfile
import unittest
import zipfile

from dcode.bootstrap import payload_path, safe_extract
from dcode.chat_store import ChatStore


class ChatStoreTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.directory = Path(self.temp.name)
        self.store = ChatStore(self.directory)

    def tearDown(self):
        self.store.close()
        self.temp.cleanup()

    def test_history_persists_and_is_ordered(self):
        for i in range(5):
            self.store.add(f"Задание {i}", f"Код {i}")
        self.store.close()
        self.store = ChatStore(self.directory)
        self.assertEqual([row[1] for row in self.store.history(2)], ["Задание 3", "Задание 4"])
        self.assertEqual(self.store.stats()["steps"], 0)

    def test_auto_learning_and_correction_are_real_pending_jobs(self):
        turn = self.store.add("Напиши калькулятор", "bad code", learn=True)
        row = self.store.pending()
        self.assertEqual(row[0], turn)
        self.store.save(b"adapter-weights", 1, 2.0, turn, 1)
        self.assertIsNone(self.store.pending())
        self.store.correct(turn, "corrected code")
        self.assertEqual(self.store.pending()[2:], ("corrected code", 1))
        self.assertEqual(self.store.checkpoint(), (b"adapter-weights", 1, 2.0))
        self.assertEqual(self.store.stats()["pending"], 1)

    def test_history_alone_is_not_claimed_as_learning(self):
        self.store.add("hello", "world", learn=False)
        self.assertIsNone(self.store.pending())
        self.assertEqual(self.store.stats()["steps"], 0)

    def test_bad_correction_does_not_overwrite(self):
        turn = self.store.add("prompt", "good")
        with self.assertRaises(ValueError):
            self.store.correct(turn, "   ")
        self.assertEqual(self.store.history()[0][2], "good")
        with self.assertRaises(ValueError):
            self.store.correct(999, "answer")

    def test_checkpoint_and_progress_roll_back_together(self):
        turn = self.store.add("a", "b", learn=True)
        self.store.save(b"old", 0, 0)
        self.store.db.execute("CREATE TRIGGER fail BEFORE UPDATE ON turns BEGIN SELECT RAISE(ABORT, 'fail'); END")
        with self.assertRaises(sqlite3.DatabaseError):
            self.store.save(b"new", 1, 1, turn, 1)
        self.assertEqual(self.store.checkpoint()[0], b"old")
        self.assertEqual(self.store.pending()[3], 0)

    def test_backup_keeps_weights_and_examples(self):
        self.store.add("prompt", "answer", learn=True)
        self.store.save(b"weights", 4, 1.5)
        path = self.directory / "backup.sqlite3"
        self.store.backup(path)
        with closing(sqlite3.connect(path)) as other:
            self.assertEqual(other.execute("SELECT steps FROM adapter").fetchone()[0], 4)
            self.assertEqual(other.execute("SELECT prompt FROM turns").fetchone()[0], "prompt")
        with self.assertRaises(ValueError):
            self.store.backup(self.directory / "chat.sqlite3")


class BootstrapTests(unittest.TestCase):
    def test_payload_files_exist(self):
        for name in ("llm_engine.py", "llm_selftest.py", "chat_store.py", "engine-requirements.txt"):
            self.assertTrue(payload_path(name).is_file())

    def test_zip_traversal_is_rejected_before_extraction(self):
        with tempfile.TemporaryDirectory() as temp:
            directory = Path(temp)
            archive = directory / "bad.zip"
            for name in ("../escape.txt", "C:/escape.txt", "foo\\..\\escape.txt"):
                with zipfile.ZipFile(archive, "w") as zf:
                    zf.writestr(name, "bad")
                with self.assertRaises(ValueError):
                    safe_extract(archive, directory / "runtime")
            self.assertFalse((directory / "escape.txt").exists())

    def test_valid_zip_extracts(self):
        with tempfile.TemporaryDirectory() as temp:
            directory = Path(temp)
            archive = directory / "good.zip"
            with zipfile.ZipFile(archive, "w") as zf:
                zf.writestr("Lib/hello.txt", "hello")
            safe_extract(archive, directory / "runtime")
            self.assertEqual((directory / "runtime/Lib/hello.txt").read_text(), "hello")


if __name__ == "__main__":
    unittest.main()
