"""Non-invasive install / check / uninstall manager for Codex Shittim Chest.

- Never modifies ``C:\\Program Files\\WindowsApps``, ``app.asar``, or official shortcuts.
- Creates only an independent Desktop shortcut (``什亭之匣 · ChatGPT.lnk``) invoking
  ``pythonw.exe -I -B start.py``.
- Rollback is instantaneous: quit ChatGPT from the tray and launch the original icon.
"""

from __future__ import annotations

import argparse
import json
import os
import shutil
import subprocess
import sys
from pathlib import Path

ADAPTER_DIR = Path(__file__).resolve().parent
if str(ADAPTER_DIR) not in sys.path:
    sys.path.insert(0, str(ADAPTER_DIR))

from assets_loader import load_asset_data_uris, load_cursor_fx_source, resolve_core_dir
from config_store import default_config_path
from engine import ADAPTER_VERSION
import launch

SHORTCUT_FILENAME = "什亭之匣 · ChatGPT.lnk"
BUNDLED_ICON_PATH = ADAPTER_DIR / "assets" / "shittim-codex.ico"


def _install_state_dir() -> Path:
    base = os.environ.get("LOCALAPPDATA")
    root = Path(base) / "ShittimChest" if base else Path.home() / ".shittim-chest"
    root.mkdir(parents=True, exist_ok=True)
    return root


def _install_meta_path() -> Path:
    return _install_state_dir() / "codex-install.json"


def _sync_shortcut_icon() -> Path | None:
    if not BUNDLED_ICON_PATH.is_file():
        return None
    target = _install_state_dir() / "shittim-codex.ico"
    try:
        shutil.copyfile(BUNDLED_ICON_PATH, target)
        return target
    except OSError:
        return BUNDLED_ICON_PATH


def _desktop_dir() -> Path:
    shell = Path(os.environ["SystemRoot"]) / "System32" / "WindowsPowerShell" / "v1.0" / "powershell.exe"
    out = subprocess.check_output(
        [
            str(shell),
            "-NoProfile",
            "-NonInteractive",
            "-Command",
            "[Console]::OutputEncoding=New-Object System.Text.UTF8Encoding($false);"
            "[Environment]::GetFolderPath('Desktop')",
        ],
        creationflags=subprocess.CREATE_NO_WINDOW,
        timeout=15,
    ).decode("utf-8-sig").strip()
    if not out:
        raise RuntimeError("Unable to resolve Windows Desktop folder.")
    return Path(out)


def _create_shortcut(
    shortcut_path: Path,
    pythonw: Path,
    boot_script: Path,
    working_dir: Path,
    icon_path: Path | None = None,
) -> None:
    shell = Path(os.environ["SystemRoot"]) / "System32" / "WindowsPowerShell" / "v1.0" / "powershell.exe"
    ps = r"""
$ErrorActionPreference = 'Stop'
$ws = New-Object -ComObject WScript.Shell
$s = $ws.CreateShortcut($env:SC_LNK)
$s.TargetPath = $env:SC_PYW
$s.Arguments = '-I -B "' + $env:SC_BOOT + '"'
$s.WorkingDirectory = $env:SC_CWD
if ($env:SC_ICON -and (Test-Path $env:SC_ICON)) {
  $s.IconLocation = $env:SC_ICON + ',0'
}
$s.Description = 'Shittim Chest Theme Launcher for ChatGPT / Codex Desktop (Zero-Patch)'
$s.Save()
"""
    env = os.environ.copy()
    env.update(
        {
            "SC_LNK": str(shortcut_path),
            "SC_PYW": str(pythonw),
            "SC_BOOT": str(boot_script),
            "SC_CWD": str(working_dir),
            "SC_ICON": str(icon_path) if icon_path else "",
        }
    )
    subprocess.check_call(
        [str(shell), "-NoProfile", "-NonInteractive", "-Command", ps],
        env=env,
        creationflags=subprocess.CREATE_NO_WINDOW,
        timeout=20,
    )


def cmd_check(args: argparse.Namespace) -> int:
    core_dir = resolve_core_dir(ADAPTER_DIR)
    assets = load_asset_data_uris(core_dir)
    fx_source = load_cursor_fx_source(core_dir)
    spec = launch.locate_store_chatgpt()
    print(f"[OK] Core assets verified: {len(assets)} images, cursor-fx={len(fx_source)} chars")
    print(f"[OK] Store package verified: {spec['packageFullName']} (v{spec['version']})")
    print(f"[OK] Launch target: {spec['exe']}")

    if args.skip_probe:
        print("[SKIP] Isolated CDP pipe probe skipped (--skip-probe).")
        return 0

    summary = launch.run_session(
        spec["exe"],
        probe=True,
        probe_dom=False,
        screenshot_path=args.screenshot,
        probe_wait_extra=max(0.0, args.wait_extra),
    )
    print(
        f"[OK] Isolated anonymous-pipe CDP probe passed: "
        f"ready={summary['ready']} browser={summary.get('browserProduct')} "
        f"devToolsPortFile={summary['devToolsPortFile']}"
    )
    if summary.get("screenshot"):
        print(f"[OK] Probe screenshot saved: {summary['screenshot']}")
    return 0 if summary.get("ready") else 1


def cmd_install(_args: argparse.Namespace) -> int:
    pythonw = Path(sys.executable).with_name("pythonw.exe")
    if not pythonw.is_file():
        raise FileNotFoundError(f"pythonw.exe not found next to {sys.executable}")
    boot_script = ADAPTER_DIR / "start.py"
    if not boot_script.is_file():
        raise FileNotFoundError(f"Missing launcher script: {boot_script}")

    # Verify Store package & core assets before creating shortcut.
    spec = launch.locate_store_chatgpt()
    resolve_core_dir(ADAPTER_DIR)

    desktop = _desktop_dir()
    shortcut_path = desktop / SHORTCUT_FILENAME
    icon_path = _sync_shortcut_icon()
    _create_shortcut(shortcut_path, pythonw, boot_script, ADAPTER_DIR, icon_path=icon_path)

    meta = {
        "version": ADAPTER_VERSION,
        "shortcut": str(shortcut_path),
        "icon": str(icon_path) if icon_path else None,
        "adapterDir": str(ADAPTER_DIR),
        "pythonw": str(pythonw),
        "verifiedPackage": spec["packageFullName"],
    }
    _install_meta_path().write_text(json.dumps(meta, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"[OK] Created independent shortcut: {shortcut_path}")
    print("[INFO] Official ChatGPT/Codex shortcut and WindowsApps package were NOT modified.")
    print("[INFO] To launch with Shittim Chest: quit ChatGPT from the tray, then double-click the new shortcut.")
    return 0


def cmd_uninstall(args: argparse.Namespace) -> int:
    meta_path = _install_meta_path()
    removed_shortcut = False
    candidate_paths: list[Path] = []
    if meta_path.is_file():
        try:
            meta = json.loads(meta_path.read_text(encoding="utf-8"))
            if isinstance(meta.get("shortcut"), str):
                candidate_paths.append(Path(meta["shortcut"]))
        except (OSError, ValueError):
            pass
    try:
        candidate_paths.append(_desktop_dir() / SHORTCUT_FILENAME)
    except RuntimeError:
        pass

    seen: set[str] = set()
    for path in candidate_paths:
        norm = str(path).lower()
        if norm in seen:
            continue
        seen.add(norm)
        if path.is_file():
            path.unlink()
            removed_shortcut = True
            print(f"[OK] Removed shortcut: {path}")

    if meta_path.is_file():
        meta_path.unlink()
        print(f"[OK] Removed install metadata: {meta_path}")

    if args.purge_config:
        cfg_path = default_config_path()
        if cfg_path.is_file():
            cfg_path.unlink()
            print(f"[OK] Purged user config: {cfg_path}")
    else:
        print(f"[INFO] User config preserved at: {default_config_path()} (pass --purge-config to remove)")

    if not removed_shortcut:
        print("[INFO] No Shittim Chest shortcut was present on Desktop.")
    return 0


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Manage Shittim Chest for ChatGPT/Codex Desktop.")
    sub = parser.add_subparsers(dest="command", required=True)

    p_check = sub.add_parser("check", help="Verify Store package, core assets, and isolated pipe CDP.")
    p_check.add_argument("--skip-probe", action="store_true", help="Skip spawning isolated ChatGPT probe.")
    p_check.add_argument("--screenshot", type=str, default=None, help="Optional PNG output path for probe.")
    p_check.add_argument("--wait-extra", type=float, default=1.5, help="Extra seconds after ready before probe exit.")
    p_check.set_defaults(func=cmd_check)

    p_install = sub.add_parser("install", help="Create independent Desktop shortcut without touching WindowsApps.")
    p_install.set_defaults(func=cmd_install)

    p_uninstall = sub.add_parser("uninstall", help="Remove Desktop shortcut and install metadata.")
    p_uninstall.add_argument("--purge-config", action="store_true", help="Also delete saved theme config JSON.")
    p_uninstall.set_defaults(func=cmd_uninstall)

    args = parser.parse_args(argv)
    return int(args.func(args))


if __name__ == "__main__":
    raise SystemExit(main())
