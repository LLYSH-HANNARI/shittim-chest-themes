"""User-launched Shittim Chest runner for Microsoft Store ChatGPT/Codex on Windows.

- Verifies Microsoft Store package identity (``OpenAI.Codex_2p2nqsd0c76g0``) at launch time.
- Never modifies ``WindowsApps``, ``app.asar``, ``webview.asar``, or official shortcuts.
- Never force-kills an already running ChatGPT process; shows a gentle Retry/Cancel prompt.
"""

from __future__ import annotations

import argparse
import ctypes
import datetime
import json
import os
import subprocess
import sys
import time
from pathlib import Path
from typing import Any

from config_store import ConfigStore
from engine import ADAPTER_VERSION, ShittimEngine
from transport import CdpPipeClient, CdpTimeoutError, CdpTransportError

STORE_PACKAGE_NAME = "OpenAI.Codex"
STORE_PACKAGE_FAMILY = "OpenAI.Codex_2p2nqsd0c76g0"
MUTEX_NAME = r"Local\ShittimChestCodexV1"
APPS_FOLDER_AUMID = rf"shell:AppsFolder\{STORE_PACKAGE_FAMILY}!App"
STARTUP_REPLY_SECONDS = 30.0
PROBE_READY_SECONDS = 60.0
LAUNCH_READY_SECONDS = 90.0


class StartupError(RuntimeError):
    """Raised when launching or attaching to the Store ChatGPT process fails."""


def _log_path() -> Path:
    base = os.environ.get("LOCALAPPDATA")
    root = Path(base) / "ShittimChest" if base else Path.home() / ".shittim-chest"
    root.mkdir(parents=True, exist_ok=True)
    return root / "codex-launcher.log"


def write_log(message: str) -> None:
    try:
        stamp = datetime.datetime.now().isoformat(timespec="seconds")
        with _log_path().open("a", encoding="utf-8") as fh:
            fh.write(f"{stamp} {message}\n")
    except OSError:
        pass


def show_notice(message: str, flags: int = 0x40) -> int:
    """Show a native Win32 dialog without spawning a console window."""
    return int(
        ctypes.windll.user32.MessageBoxW(
            None,
            message,
            "什亭之匣 · ChatGPT (Codex)",
            flags | 0x10000,
        )
    )


def locate_store_chatgpt() -> dict[str, Any]:
    """Locate and verify the Microsoft Store ``OpenAI.Codex`` package and running count."""
    script = rf"""
$ErrorActionPreference = 'Stop'
$env:PSModulePath = "$PSHOME\Modules;" + $env:PSModulePath
$pkg = Get-AppxPackage -Name '{STORE_PACKAGE_NAME}' | Select-Object -First 1
if (-not $pkg) {{ throw 'not_installed' }}
if ($pkg.SignatureKind -ne 'Store' -or $pkg.PackageFamilyName -ne '{STORE_PACKAGE_FAMILY}') {{
    throw 'unverified_package'
}}
$exe = Join-Path $pkg.InstallLocation 'app\ChatGPT.exe'
if (-not (Test-Path -LiteralPath $exe)) {{ throw 'missing_executable' }}
$alias = Join-Path $env:LOCALAPPDATA 'Microsoft\WindowsApps\{STORE_PACKAGE_FAMILY}\chatgpt-desktop.exe'
$launchExe = if (Test-Path -LiteralPath $alias) {{ $alias }} else {{ $exe }}
$running = @(
    Get-Process -Name ChatGPT -ErrorAction SilentlyContinue |
    Where-Object {{ $_.Path -like '*\WindowsApps\{STORE_PACKAGE_NAME}_*__{STORE_PACKAGE_FAMILY.split("_")[-1]}\app\ChatGPT.exe' }}
).Count
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)
[pscustomobject]@{{
    exe = $launchExe
    installExe = $exe
    version = [string]$pkg.Version
    packageFullName = [string]$pkg.PackageFullName
    running = [int]$running
}} | ConvertTo-Json -Compress
"""
    shell = Path(os.environ["SystemRoot"]) / "System32" / "WindowsPowerShell" / "v1.0" / "powershell.exe"
    try:
        raw = subprocess.check_output(
            [str(shell), "-NonInteractive", "-NoProfile", "-Command", script],
            creationflags=subprocess.CREATE_NO_WINDOW,
            timeout=20,
        ).decode("utf-8-sig")
    except subprocess.CalledProcessError as exc:
        raise StartupError("未检测到有效的微软商店版 ChatGPT / Codex 安装包。") from exc
    return json.loads(raw)


def _acquire_single_instance_mutex() -> tuple[int, bool]:
    kernel32 = ctypes.WinDLL("kernel32", use_last_error=True)
    kernel32.CreateMutexW.restype = ctypes.c_void_p
    handle = kernel32.CreateMutexW(None, False, MUTEX_NAME)
    if not handle:
        raise OSError("CreateMutexW failed")
    already_exists = ctypes.get_last_error() == 183
    return int(handle), already_exists


def run_session(
    exe_path: str,
    *,
    probe: bool = False,
    probe_dom: bool = False,
    screenshot_path: str | None = None,
    probe_wait_extra: float = 0.0,
) -> dict[str, Any]:
    """Launch ``ChatGPT.exe`` over an anonymous CDP pipe and keep Shittim Chest synced."""
    config_store = ConfigStore()
    pipe = CdpPipeClient(exe_path, isolated=probe, hidden=probe and screenshot_path is None)
    engine = ShittimEngine(pipe, config_store)
    loaded = False
    summary: dict[str, Any] = {
        "adapterVersion": ADAPTER_VERSION,
        "probe": probe,
        "ready": False,
        "devToolsPortFile": False,
        "statuses": [],
    }

    try:
        version_info = pipe.call("Browser.getVersion", timeout=STARTUP_REPLY_SECONDS, stage="browser handshake")
        summary["protocolVersion"] = version_info.get("protocolVersion")
        summary["browserProduct"] = version_info.get("product")

        first_targets = pipe.call(
            "Target.getTargets",
            timeout=STARTUP_REPLY_SECONDS,
            stage="initial target discovery",
        ).get("targetInfos", [])

        pipe.reply_timeout = STARTUP_REPLY_SECONDS
        pipe.reply_deadline = time.monotonic() + (PROBE_READY_SECONDS if probe else LAUNCH_READY_SECONDS)
        last_log_state = ""
        was_panel_open = False
        cooldown_until = 0.0
        idle_interval = 1.0

        while pipe.proc.poll() is None and pipe.is_pipe_alive():
            targets_arg = first_targets
            first_targets = None
            try:
                statuses = engine.tick(targets_arg)
            except (CdpTimeoutError, CdpTransportError) as err:
                if probe or not loaded:
                    raise StartupError(f"主题初始化通信失败：{err}") from None
                if pipe.proc.poll() is None and pipe.is_pipe_alive():
                    pipe.wait_event(0.7)
                    continue
                break

            ready_now = any(isinstance(s, dict) and s.get("ready") and s.get("cssLoaded") for s in statuses)
            if ready_now:
                loaded = True
                pipe.reply_timeout = CdpPipeClient.DEFAULT_REPLY_SECONDS
                if not probe:
                    pipe.reply_deadline = None

            state_tag = "ready" if ready_now else ("waiting-page" if not engine.saw_theme_page else "hydrating")
            if state_tag != last_log_state:
                write_log(f"{'probe ' if probe else ''}state={state_tag}")
                last_log_state = state_tag

            if probe and ready_now:
                if probe_wait_extra > 0:
                    deadline = time.monotonic() + probe_wait_extra
                    while time.monotonic() < deadline and pipe.proc.poll() is None and pipe.is_pipe_alive():
                        pipe.wait_event(min(0.35, max(0.0, deadline - time.monotonic())))
                        statuses = engine.tick()
                summary["ready"] = True
                summary["statuses"] = statuses
                summary["devToolsPortFile"] = bool(
                    pipe.profile_dir and (pipe.profile_dir / "DevToolsActivePort").exists()
                )
                if probe_dom:
                    summary["dom"] = engine.dump_dom_skeleton()
                if screenshot_path:
                    saved = engine.capture_screenshot(screenshot_path)
                    summary["screenshot"] = str(saved) if saved else None
                return summary

            if pipe.reply_deadline is not None and time.monotonic() >= pipe.reply_deadline:
                detail = "已发现应用页面但样式未能就绪" if engine.saw_theme_page else "超时未发现 app://-/ 页面"
                raise StartupError(f"等待主题就绪超时：{detail}")

            has_panel_open = any(isinstance(s, dict) and s.get("panelOpen") for s in statuses)
            now = time.monotonic()
            # Keep 0.5s cooldown after panel close or config writes so 120ms debounced slider saves commit promptly.
            if (was_panel_open and not has_panel_open) or engine.last_had_action:
                cooldown_until = now + 1.0
            was_panel_open = has_panel_open

            if has_panel_open:
                interval = 0.25
                idle_interval = 1.0
            elif probe or not loaded:
                interval = 0.45
                idle_interval = 1.0
            elif now < cooldown_until:
                interval = 0.5
                idle_interval = 1.0
            else:
                interval = idle_interval
                idle_interval = min(2.5, idle_interval + 0.5)

            if pipe.wait_event(interval):
                idle_interval = 1.0

        if not loaded:
            code = pipe.proc.poll()
            raise StartupError(f"主题就绪前 ChatGPT 进程已退出（退出码 {code}）。")
        return summary
    finally:
        if probe:
            pipe.terminate_isolated()
        else:
            try:
                if loaded and pipe.proc.poll() is None:
                    pipe.proc.wait()
            finally:
                pipe.close()


def parse_args(argv: list[str] | None = None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="Launch Microsoft Store ChatGPT/Codex with Shittim Chest theme.")
    parser.add_argument("--check", action="store_true", help="Run isolated blank-profile smoke test.")
    parser.add_argument("--probe-dom", action="store_true", help="Dump privacy-safe DOM skeleton during --check.")
    parser.add_argument("--screenshot", type=str, default=None, help="Save PNG screenshot during --check.")
    parser.add_argument("--wait-extra", type=float, default=1.5, help="Extra seconds after ready in --check mode.")
    return parser.parse_args(argv)


def main(argv: list[str] | None = None) -> int:
    args = parse_args(argv)
    if args.check:
        spec = locate_store_chatgpt()
        summary = run_session(
            spec["exe"],
            probe=True,
            probe_dom=args.probe_dom,
            screenshot_path=args.screenshot,
            probe_wait_extra=max(0.0, args.wait_extra),
        )
        summary["package"] = spec
        print(json.dumps(summary, ensure_ascii=False, indent=2), flush=True)
        return 0 if summary.get("ready") else 1

    _, already_running = _acquire_single_instance_mutex()
    if already_running:
        os.startfile(APPS_FOLDER_AUMID)
        return 0

    spec = locate_store_chatgpt()
    while spec["running"] > 0:
        # MB_RETRYCANCEL (0x05) | MB_ICONWARNING (0x30) = 0x35; IDRETRY = 4
        choice = show_notice(
            "检测到 ChatGPT / Codex 正在运行。\n\n"
            "为避免打断当前对话或丢失未保存内容，什亭之匣不会强制关闭现有进程。\n"
            "请先保存工作并从系统托盘完全退出 ChatGPT，然后点击“重试”。",
            0x35,
        )
        if choice != 4:
            return 0
        spec = locate_store_chatgpt()

    write_log(f"launching {spec['packageFullName']} ({spec['version']})")
    run_session(spec["exe"], probe=False)
    return 0


def run_cli() -> None:
    try:
        raise SystemExit(main())
    except StartupError as err:
        write_log(f"startup-error: {err}")
        if "--check" in sys.argv:
            print(f"ERROR: {err}", file=sys.stderr)
            raise SystemExit(1) from None
        show_notice(f"{err}\n\n您仍可直接点击原版 ChatGPT 图标恢复官方界面。", 0x30)
        raise SystemExit(1) from None
    except Exception as err:
        write_log(f"unexpected-error: {type(err).__name__}: {err}")
        if "--check" in sys.argv:
            raise
        show_notice(f"什亭之匣启动失败（{type(err).__name__}）。\n请使用原版 ChatGPT 图标打开。", 0x30)
        raise SystemExit(1) from None


if __name__ == "__main__":
    run_cli()
