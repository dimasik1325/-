"""OS-released lock: two windows must not overwrite each other's learned weights."""
from pathlib import Path


class InstanceLock:
    def __init__(self, directory: Path):
        self.file = (directory / "instance.lock").open("a+b")
        self.file.seek(0, 2)
        if self.file.tell() == 0:
            self.file.write(b"0")
            self.file.flush()
        self.file.seek(0)
        try:
            import os
            if os.name == "nt":
                import msvcrt
                msvcrt.locking(self.file.fileno(), msvcrt.LK_NBLCK, 1)
            else:
                import fcntl
                fcntl.flock(self.file.fileno(), fcntl.LOCK_EX | fcntl.LOCK_NB)
        except OSError:
            self.file.close()
            raise RuntimeError("Dcode уже запущен для этой папки данных. Закройте другое окно.") from None

    def close(self):
        self.file.close()
