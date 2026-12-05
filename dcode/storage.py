"""Local transactional storage. Only the worker thread owns this connection."""
from __future__ import annotations

import hashlib
import os
from pathlib import Path
import sqlite3
from contextlib import closing
from .model import CodeModel

MAX_CODE_BYTES = 256 * 1024


def data_directory() -> Path:
    override = os.environ.get("DCODE_DATA_DIR")
    if override:
        return Path(override).expanduser()
    if os.name == "nt":
        return Path(os.environ.get("LOCALAPPDATA", str(Path.home()))) / "Dcode"
    return Path(os.environ.get("XDG_DATA_HOME", str(Path.home() / ".local/share"))) / "Dcode"


def atomic_text(path: Path, text: str):
    temp = path.with_suffix(path.suffix + ".tmp")
    with temp.open("w", encoding="utf-8", newline="") as stream:
        stream.write(text)
        stream.flush()
        os.fsync(stream.fileno())
    os.replace(temp, path)


class Store:
    def __init__(self, directory: Path):
        directory.mkdir(parents=True, exist_ok=True)
        self.db = sqlite3.connect(directory / "learning.sqlite3")
        self.db.execute("PRAGMA journal_mode=WAL")
        self.db.execute("PRAGMA synchronous=FULL")
        self.db.executescript("""
        CREATE TABLE IF NOT EXISTS samples (
            id INTEGER PRIMARY KEY, digest TEXT UNIQUE NOT NULL, text TEXT NOT NULL,
            progress INTEGER NOT NULL DEFAULT 0, goal INTEGER NOT NULL,
            created TEXT DEFAULT CURRENT_TIMESTAMP
        );
        CREATE TABLE IF NOT EXISTS checkpoint (
            id INTEGER PRIMARY KEY CHECK(id=1), data BLOB NOT NULL
        );
        """)

    def load_model(self):
        row = self.db.execute("SELECT data FROM checkpoint WHERE id=1").fetchone()
        # Never silently discard an unreadable checkpoint.
        return CodeModel.load(row[0]) if row else CodeModel()

    def add_sample(self, text: str, goal: int = 60) -> bool:
        raw = text.encode("utf-8")
        if not text.strip():
            return False
        if len(raw) > MAX_CODE_BYTES:
            raise ValueError("Пример слишком большой. Максимум — 256 КиБ.")
        digest = hashlib.sha256(raw).hexdigest()
        with self.db:
            cursor = self.db.execute(
                "INSERT OR IGNORE INTO samples(digest,text,goal) VALUES(?,?,?)",
                (digest, text, goal))
        return bool(cursor.rowcount)

    def next_pending(self):
        return self.db.execute(
            "SELECT id,text,progress,goal FROM samples WHERE progress<goal ORDER BY id LIMIT 1"
        ).fetchone()

    def replay_text(self, excluded_id: int):
        row = self.db.execute(
            "SELECT text FROM samples WHERE progress>=goal AND id!=? ORDER BY RANDOM() LIMIT 1",
            (excluded_id,)).fetchone()
        return row[0] if row else None

    def save(self, model: CodeModel, sample_id=None, progress=None):
        blob = model.dump()
        # Weights, Adam state and progress become durable together.
        with self.db:
            self.db.execute("INSERT OR REPLACE INTO checkpoint VALUES(1,?)", (blob,))
            if sample_id is not None:
                self.db.execute("UPDATE samples SET progress=? WHERE id=?", (progress, sample_id))

    def stats(self):
        total, done = self.db.execute(
            "SELECT COUNT(*),COALESCE(SUM(progress>=goal),0) FROM samples").fetchone()
        return total, done

    def export_backup(self, path: Path):
        if path.resolve() == Path(self.db.execute("PRAGMA database_list").fetchone()[2]).resolve():
            raise ValueError("Выберите другой файл для резервной копии.")
        with closing(sqlite3.connect(path)) as backup:
            self.db.backup(backup)

    def close(self):
        self.db.close()
