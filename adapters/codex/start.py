"""Windowless shortcut entrypoint for pythonw.exe -I -B start.py."""

from __future__ import annotations

import sys
from pathlib import Path

_ADAPTER_DIR = str(Path(__file__).resolve().parent)
if _ADAPTER_DIR not in sys.path:
    sys.path.insert(0, _ADAPTER_DIR)

import launch

if __name__ == "__main__":
    launch.run_cli()
