"""Anonymous inherited-pipe CDP transport for Microsoft Store ChatGPT/Codex.

Launches the unmodified Store binary with Chromium's ``--remote-debugging-pipe``
and ``--remote-debugging-io-pipes`` using Win32 ``PROC_THREAD_ATTRIBUTE_HANDLE_LIST``.
No local TCP port is opened and no ``DevToolsActivePort`` file is created.
"""

from __future__ import annotations

import json
import os
import queue
import shutil
import subprocess
import tempfile
import threading
import time
from collections import deque
from pathlib import Path
from typing import Any


class CdpTransportError(RuntimeError):
    """Raised when CDP pipe communication fails or returns a protocol error."""


class CdpTimeoutError(CdpTransportError):
    """Raised when a CDP call exceeds its reply timeout or startup deadline."""


def encode_cdp_frame(payload: dict[str, Any]) -> bytes:
    """Encode a JSON-RPC CDP message as a NUL-terminated UTF-8 frame."""
    return json.dumps(payload, ensure_ascii=False, separators=(",", ":")).encode("utf-8") + b"\x00"


def decode_cdp_frames(buffer: bytes, chunk: bytes) -> tuple[list[dict[str, Any]], bytes]:
    """Split NUL-delimited CDP frames from buffered stream bytes.

    Returns ``(parsed_messages, trailing_incomplete_bytes)``.
    """
    combined = buffer + chunk
    parts = combined.split(b"\x00")
    remainder = parts.pop()
    messages: list[dict[str, Any]] = []
    for part in parts:
        if not part:
            continue
        messages.append(json.loads(part.decode("utf-8")))
    return messages, remainder


class CdpPipeClient:
    """Bi-directional CDP client communicating over inherited OS pipes."""

    DEFAULT_REPLY_SECONDS = 12.0

    def __init__(
        self,
        exe_path: str | Path,
        *,
        isolated: bool = False,
        hidden: bool = False,
    ) -> None:
        if os.name != "nt":
            raise RuntimeError("CdpPipeClient requires Windows (nt) for Win32 handle inheritance.")

        import msvcrt

        self.exe_path = Path(exe_path)
        self.isolated = isolated
        self.reply_timeout = self.DEFAULT_REPLY_SECONDS
        self.reply_deadline: float | None = None

        self._queue: queue.Queue[dict[str, Any] | None] = queue.Queue()
        self._events: deque[dict[str, Any]] = deque(maxlen=256)
        self._event_lock = threading.Lock()
        self._wakeup = threading.Event()
        self._pipe_eof = False
        self._seq = 0
        self._lock = threading.Lock()
        self._closed = False

        self.temp_root: Path | None = None
        self.profile_dir: Path | None = None
        self._write_fd: int | None = None
        self._read_fd: int | None = None
        self._reader_thread: threading.Thread | None = None

        # Strip Codex/OpenAI/Electron env vars during isolated probes so test runs
        # never leak into or read from the user's real profile.
        if isolated:
            env = {
                k: v
                for k, v in os.environ.items()
                if not k.upper().startswith(("CODEX_", "OPENAI_", "ELECTRON_"))
            }
        else:
            env = os.environ.copy()

        opened_fds: list[int] = []
        child_read_fd: int | None = None
        child_write_fd: int | None = None
        try:
            child_read_fd, self._write_fd = os.pipe()
            opened_fds.extend((child_read_fd, self._write_fd))
            self._read_fd, child_write_fd = os.pipe()
            opened_fds.extend((self._read_fd, child_write_fd))

            os.set_inheritable(child_read_fd, True)
            os.set_inheritable(child_write_fd, True)

            handles = [
                msvcrt.get_osfhandle(child_read_fd),
                msvcrt.get_osfhandle(child_write_fd),
            ]
            args = [
                str(self.exe_path),
                "--remote-debugging-pipe",
                f"--remote-debugging-io-pipes={handles[0]},{handles[1]}",
            ]

            startupinfo = subprocess.STARTUPINFO()
            # Restrict handle inheritance strictly to the two CDP pipe endpoints.
            startupinfo.lpAttributeList = {"handle_list": handles}

            if isolated:
                self.temp_root = Path(tempfile.mkdtemp(prefix="ShittimCodexProbe-"))
                self.profile_dir = self.temp_root / "profile"
                home_dir = self.temp_root / "home"
                self.profile_dir.mkdir(parents=True, exist_ok=True)
                home_dir.mkdir(parents=True, exist_ok=True)
                env["CODEX_ELECTRON_USER_DATA_PATH"] = str(self.profile_dir)
                env["CODEX_HOME"] = str(home_dir)
                args.append(f"--user-data-dir={self.profile_dir}")

            if hidden:
                startupinfo.dwFlags |= subprocess.STARTF_USESHOWWINDOW
                startupinfo.wShowWindow = subprocess.SW_HIDE

            self.proc = subprocess.Popen(
                args,
                env=env,
                startupinfo=startupinfo,
                stdin=subprocess.DEVNULL,
                stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL,
            )
        except BaseException:
            for fd in opened_fds:
                try:
                    os.close(fd)
                except OSError:
                    pass
            self._write_fd = None
            self._read_fd = None
            self._cleanup_temp()
            raise

        # Close child-side pipe ends in the parent so EOF fires cleanly on child exit.
        os.close(child_read_fd)
        os.close(child_write_fd)

        self._reader_thread = threading.Thread(target=self._reader_loop, daemon=True)
        self._reader_thread.start()

    def is_pipe_alive(self) -> bool:
        """Return whether the CDP pipe is open and has not reached EOF."""
        return (not self._closed) and (not self._pipe_eof)

    def drain_events(self) -> list[dict[str, Any]]:
        """Drain and return all queued CDP event notifications without blocking."""
        with self._event_lock:
            if not self._events:
                return []
            items = list(self._events)
            self._events.clear()
            return items

    def wait_event(self, timeout: float) -> bool:
        """Sleep up to ``timeout`` seconds, waking early on any CDP event or pipe EOF."""
        with self._event_lock:
            if self._events or self._pipe_eof or self._closed:
                return True
            self._wakeup.clear()
        self._wakeup.wait(max(0.0, timeout))
        with self._event_lock:
            return bool(self._events or self._pipe_eof or self._closed)

    def _reader_loop(self) -> None:
        buf = bytearray()
        read_fd = self._read_fd
        try:
            while read_fd is not None:
                chunk = os.read(read_fd, 65536)
                if not chunk:
                    break
                # Only scan newly appended bytes for NUL terminators to stay O(N) on multi-MB frames.
                search_from = len(buf)
                buf.extend(chunk)
                start = 0
                while True:
                    idx = buf.find(b"\x00", search_from)
                    if idx == -1:
                        break
                    if idx > start:
                        msg = json.loads(bytes(buf[start:idx]).decode("utf-8"))
                        if "id" in msg:
                            self._queue.put(msg)
                        elif "method" in msg:
                            with self._event_lock:
                                self._events.append(msg)
                                self._wakeup.set()
                    start = idx + 1
                    search_from = start
                if start > 0:
                    del buf[:start]
        except (OSError, ValueError):
            pass
        finally:
            if read_fd is not None:
                try:
                    os.close(read_fd)
                except OSError:
                    pass
                self._read_fd = None
            with self._event_lock:
                self._pipe_eof = True
                self._wakeup.set()
            self._queue.put(None)

    def send(
        self,
        method: str,
        params: dict[str, Any] | None = None,
        session_id: str | None = None,
    ) -> int:
        with self._lock:
            if self._write_fd is None:
                raise CdpTransportError("CDP pipe is closed.")
            self._seq += 1
            msg_id = self._seq
            payload: dict[str, Any] = {
                "id": msg_id,
                "method": method,
                "params": params or {},
            }
            if session_id:
                payload["sessionId"] = session_id
            raw = encode_cdp_frame(payload)
            view = memoryview(raw)
            written = 0
            while written < len(raw):
                written += os.write(self._write_fd, view[written:])
            return msg_id

    def call(
        self,
        method: str,
        params: dict[str, Any] | None = None,
        session_id: str | None = None,
        *,
        timeout: float | None = None,
        stage: str | None = None,
    ) -> dict[str, Any]:
        effective_timeout = self.reply_timeout if timeout is None else timeout
        label = f"{stage} ({method})" if stage else method
        now = time.monotonic()
        if self.reply_deadline is not None and now >= self.reply_deadline:
            raise CdpTimeoutError(f"Deadline exceeded before {label}.")

        pending = {self.send(method, params, session_id)}
        started = now
        until = started + effective_timeout
        if self.reply_deadline is not None:
            until = min(until, self.reply_deadline)

        while True:
            remaining = max(0.0, until - time.monotonic())
            try:
                msg = self._queue.get(timeout=remaining)
            except queue.Empty:
                now = time.monotonic()
                # Allow one read-only retry for initial Target.getTargets while startup warms up.
                if (
                    method == "Target.getTargets"
                    and self.reply_deadline is not None
                    and len(pending) == 1
                    and now < self.reply_deadline
                ):
                    pending.add(self.send(method, params, session_id))
                    until = min(now + effective_timeout, self.reply_deadline)
                    continue
                raise CdpTimeoutError(f"{label} timed out after {now - started:.1f}s.") from None

            if msg is None:
                raise CdpTransportError(f"CDP pipe closed while waiting for {label}.")
            if msg.get("id") in pending:
                if "error" in msg:
                    err = msg["error"]
                    detail = err.get("message", "protocol error") if isinstance(err, dict) else str(err)
                    raise CdpTransportError(f"{label}: {detail}")
                result = msg.get("result")
                return result if isinstance(result, dict) else {}

    def close(self) -> None:
        if self._closed:
            return
        self._closed = True
        with self._lock:
            if self._write_fd is not None:
                try:
                    os.close(self._write_fd)
                except OSError:
                    pass
                self._write_fd = None
        with self._event_lock:
            self._wakeup.set()
        self._queue.put(None)
        if self._reader_thread is not None:
            self._reader_thread.join(timeout=1.5)
            self._reader_thread = None

    def terminate_isolated(self) -> None:
        """Terminate an isolated probe process tree and delete its temp directory."""
        try:
            if self.isolated and self.proc.poll() is None:
                # Use taskkill /T on isolated probe PID only so helper GPU/utility
                # processes release locks on the temporary profile directory.
                subprocess.run(
                    ["taskkill", "/PID", str(self.proc.pid), "/T", "/F"],
                    stdout=subprocess.DEVNULL,
                    stderr=subprocess.DEVNULL,
                    creationflags=subprocess.CREATE_NO_WINDOW,
                    timeout=10,
                    check=False,
                )
                try:
                    self.proc.wait(timeout=8)
                except subprocess.TimeoutExpired:
                    pass
        finally:
            self.close()
            self._cleanup_temp()

    def _cleanup_temp(self) -> None:
        if not self.temp_root:
            return
        for _ in range(8):
            if not self.temp_root.exists():
                return
            try:
                shutil.rmtree(self.temp_root, ignore_errors=False)
                return
            except OSError:
                time.sleep(0.25)
        shutil.rmtree(self.temp_root, ignore_errors=True)
