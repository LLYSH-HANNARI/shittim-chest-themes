"""Windowless shortcut entrypoint for pythonw.exe -I -B start.py."""

from __future__ import annotations

import ctypes
import os
import sys
import time
import traceback
from pathlib import Path

_ADAPTER_DIR = str(Path(__file__).resolve().parent)
if _ADAPTER_DIR not in sys.path:
    sys.path.insert(0, _ADAPTER_DIR)


def _fallback_log_and_notify(err: BaseException) -> None:
    """Ensure pythonw.exe never swallows startup crashes silently."""
    log_path: Path | None = None
    try:
        base = os.environ.get("LOCALAPPDATA")
        log_dir = (Path(base) / "ShittimChest") if base else (Path.home() / ".shittim-chest")
        log_dir.mkdir(parents=True, exist_ok=True)
        log_path = log_dir / "codex-launcher.log"
        stamp = time.strftime("%Y-%m-%d %H:%M:%S")
        with log_path.open("a", encoding="utf-8") as handle:
            handle.write(f"[{stamp}] start.py fatal: {type(err).__name__}: {err}\n")
            handle.write(traceback.format_exc() + "\n")
    except OSError:
        log_path = None

    detail = f"{type(err).__name__}: {err}"
    hint = f"\n日志位置：{log_path}" if log_path else ""
    msg = (
        f"什亭之匣 · ChatGPT 启动入口初始化失败。\n\n"
        f"原因：{detail}{hint}\n\n"
        f"请确认仓库目录完整且未被移动，您仍可直接点击原版 ChatGPT 图标打开。"
    )
    try:
        ctypes.windll.user32.MessageBoxW(0, msg, "什亭之匣 · ChatGPT", 0x30)
    except Exception:
        pass


def _run() -> None:
    try:
        import launch

        launch.run_cli()
    except SystemExit:
        raise
    except BaseException as err:
        _fallback_log_and_notify(err)
        raise SystemExit(1) from None


if __name__ == "__main__":
    _run()
