"""Absolute package import for the PyInstaller executable."""
from dcode.__main__ import main

if __name__ == "__main__":
    raise SystemExit(main())
