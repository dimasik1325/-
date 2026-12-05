"""Persistent chat + atomic LoRA checkpoints. No torch dependency in this module."""
from pathlib import Path
import sqlite3
from contextlib import closing


class ChatStore:
    def __init__(self, directory: Path):
        directory.mkdir(parents=True, exist_ok=True)
        self.db = sqlite3.connect(directory / "chat.sqlite3")
        self.db.execute("PRAGMA journal_mode=WAL")
        self.db.execute("PRAGMA synchronous=FULL")
        self.db.executescript("""
          CREATE TABLE IF NOT EXISTS turns (
            id INTEGER PRIMARY KEY, prompt TEXT NOT NULL, answer TEXT NOT NULL,
            progress INTEGER NOT NULL DEFAULT 0, goal INTEGER NOT NULL DEFAULT 0,
            created TEXT DEFAULT CURRENT_TIMESTAMP);
          CREATE TABLE IF NOT EXISTS adapter (
            id INTEGER PRIMARY KEY CHECK(id=1), weights BLOB NOT NULL,
            steps INTEGER NOT NULL, loss REAL NOT NULL);
        """)

    def add(self, prompt, answer, learn=False):
        with self.db:
            cur = self.db.execute("INSERT INTO turns(prompt,answer,goal) VALUES(?,?,?)",
                                  (prompt, answer, 1 if learn else 0))
        return cur.lastrowid

    def correct(self, turn_id, answer):
        if not answer.strip():
            raise ValueError("Исправленный ответ пуст.")
        with self.db:
            cur = self.db.execute("UPDATE turns SET answer=?,goal=goal+1 WHERE id=?",
                                  (answer, turn_id))
        if not cur.rowcount:
            raise ValueError("Ответ не найден.")

    def history(self, limit=12):
        return self.db.execute("SELECT id,prompt,answer FROM (SELECT id,prompt,answer FROM turns ORDER BY id DESC LIMIT ?) ORDER BY id", (limit,)).fetchall()

    def pending(self):
        return self.db.execute("SELECT id,prompt,answer,progress FROM turns WHERE progress<goal ORDER BY id LIMIT 1").fetchone()

    def checkpoint(self):
        return self.db.execute("SELECT weights,steps,loss FROM adapter WHERE id=1").fetchone()

    def save(self, weights, steps, loss, turn_id=None, progress=None):
        with self.db:
            self.db.execute("INSERT OR REPLACE INTO adapter VALUES(1,?,?,?)", (weights, steps, loss))
            if turn_id is not None:
                self.db.execute("UPDATE turns SET progress=? WHERE id=?", (progress, turn_id))

    def stats(self):
        row = self.db.execute("SELECT steps,loss FROM adapter WHERE id=1").fetchone()
        count, pending = self.db.execute("SELECT COUNT(*),COALESCE(SUM(progress<goal),0) FROM turns").fetchone()
        return dict(steps=row[0] if row else 0, loss=row[1] if row else None,
                    turns=count, pending=pending)

    def backup(self, destination):
        source = Path(self.db.execute("PRAGMA database_list").fetchone()[2])
        if Path(destination).resolve() == source.resolve():
            raise ValueError("Нельзя заменить рабочую базу её же копией.")
        with closing(sqlite3.connect(destination)) as other:
            self.db.backup(other)

    def close(self):
        self.db.close()
