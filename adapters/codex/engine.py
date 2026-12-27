"""CDP Isolated World orchestrator for Shittim Chest on ChatGPT/Codex desktop.

Strictly visual-only:
- Targets only ``app://-/`` pages (excluding ``/application-network`` and ``/browser``).
- Executes inside a dedicated Isolated World (``ShittimChest.Codex.v1``), leaving
  the page main world and ``window.electronBridge`` untouched.
- Never reads or transmits chat messages, credentials, cookies, or network payloads.
"""

from __future__ import annotations

import base64
import json
from pathlib import Path
from typing import Any
from urllib.parse import urlsplit

from assets_loader import ADAPTER_DIR, load_asset_data_uris, load_cursor_fx_source, resolve_core_dir
from config_store import ConfigStore
from transport import CdpPipeClient, CdpTransportError

ADAPTER_VERSION = "0.1.0"
ISOLATED_WORLD_NAME = "ShittimChest.Codex.v1"
CLIENT_DIR = ADAPTER_DIR / "client"
EXCLUDED_PATHS = frozenset({"/application-network", "/browser"})


def is_accepted_page_url(url: str) -> bool:
    """Allow only the desktop SPA origin ``app://-/`` and exclude auxiliary routes."""
    if not isinstance(url, str) or not url:
        return False
    parsed = urlsplit(url)
    return parsed.scheme == "app" and parsed.netloc == "-" and parsed.path not in EXCLUDED_PATHS


def _safe_json(value: Any) -> str:
    return json.dumps(value, ensure_ascii=False, separators=(",", ":")).replace("<", r"\u003c")


class ShittimEngine:
    """Manages CDP sessions, Isolated Worlds, lazy CursorFX loading, and config sync."""

    def __init__(
        self,
        pipe: CdpPipeClient,
        config_store: ConfigStore,
        *,
        core_dir: Path | None = None,
        client_dir: Path | None = None,
    ) -> None:
        self.pipe = pipe
        self.config_store = config_store
        self.core_dir = core_dir or resolve_core_dir()
        self.client_dir = client_dir or CLIENT_DIR

        self._assets: dict[str, str] | None = load_asset_data_uris(self.core_dir)
        self._cursor_fx_source: str | None = None
        self._sessions: dict[str, str] = {}  # targetId -> sessionId
        self._bridges: dict[str, tuple[str, int, str]] = {}  # targetId -> (sessionId, ctxId, objectId)
        self._fx_loaded_contexts: set[tuple[str, int]] = set()
        self._fx_notified_contexts: set[tuple[str, int]] = set()
        self._known_targets: dict[str, dict[str, Any]] = {}
        self._target_discovery_enabled: bool | None = None
        self._boot_played = False
        self.saw_theme_page = False
        self.last_had_action = False

    def _get_assets(self) -> dict[str, str]:
        if self._assets is None:
            try:
                self._assets = load_asset_data_uris(self.core_dir)
            except OSError as err:
                raise CdpTransportError(f"Failed to reload core assets: {err}") from err
        return self._assets

    def _get_cursor_fx_source(self) -> str:
        if self._cursor_fx_source is None:
            try:
                self._cursor_fx_source = load_cursor_fx_source(self.core_dir)
            except OSError as err:
                raise CdpTransportError(f"Failed to reload cursor-fx runtime: {err}") from err
        return self._cursor_fx_source

    def _build_bundle_source(self, *, play_boot: bool = False) -> str:
        try:
            css = (self.client_dir / "theme.css").read_text(encoding="utf-8")
            boot_js = (self.client_dir / "boot-overlay.js").read_text(encoding="utf-8").strip()
            runtime_js = (self.client_dir / "theme-runtime.js").read_text(encoding="utf-8").strip()
        except OSError as err:
            raise CdpTransportError(f"Failed to read client bundle files: {err}") from err
        init_payload = {
            "version": ADAPTER_VERSION,
            "css": css,
            "assets": self._get_assets(),
            "config": self.config_store.values,
            "revision": self.config_store.revision,
            "playBoot": play_boot,
        }
        return (
            "(function(){\n"
            f"const __bootFactory = ({boot_js});\n"
            f"const __runtimeFactory = ({runtime_js});\n"
            f"const __payload = {_safe_json(init_payload)};\n"
            "return __runtimeFactory(__payload, __bootFactory);\n"
            "})()"
        )

    def _ensure_cursor_fx_loaded(self, session_id: str, ctx_id: int) -> bool:
        key = (session_id, ctx_id)
        if key in self._fx_loaded_contexts:
            return True
        fx_source = self._get_cursor_fx_source()
        res = self.pipe.call(
            "Runtime.evaluate",
            {
                "contextId": ctx_id,
                "expression": fx_source + "\n;Boolean(globalThis.__shittimCursorFx);",
                "returnByValue": True,
            },
            session_id,
            stage="load cursor-fx runtime",
        )
        if "exceptionDetails" in res:
            return False
        loaded = bool(res.get("result", {}).get("value"))
        if loaded:
            self._fx_loaded_contexts.add(key)
        return loaded

    def _ensure_cursor_fx_ready(self, bridge: tuple[str, int, str]) -> None:
        session_id, ctx_id, _ = bridge
        key = (session_id, ctx_id)
        if key in self._fx_loaded_contexts and key in self._fx_notified_contexts:
            return
        if self._ensure_cursor_fx_loaded(session_id, ctx_id) and key not in self._fx_notified_contexts:
            self._call_bridge(bridge, "function(){ return this.onCursorFxReady && this.onCursorFxReady(); }")
            self._fx_notified_contexts.add(key)

    def _call_bridge(
        self,
        bridge: tuple[str, int, str],
        fn_declaration: str,
        args: list[Any] | None = None,
    ) -> Any:
        session_id, _, object_id = bridge
        res = self.pipe.call(
            "Runtime.callFunctionOn",
            {
                "objectId": object_id,
                "functionDeclaration": fn_declaration,
                "arguments": [{"value": a} for a in (args or [])],
                "returnByValue": True,
            },
            session_id,
        )
        if "exceptionDetails" in res:
            return None
        return res.get("result", {}).get("value")

    def _drop_target(self, target_id: str) -> None:
        session_id = self._sessions.pop(target_id, None)
        bridge = self._bridges.pop(target_id, None)
        if bridge is not None:
            ctx_key = (bridge[0], bridge[1])
            self._fx_loaded_contexts.discard(ctx_key)
            self._fx_notified_contexts.discard(ctx_key)
        if session_id is not None:
            self._fx_loaded_contexts = {
                item for item in self._fx_loaded_contexts if item[0] != session_id
            }
            self._fx_notified_contexts = {
                item for item in self._fx_notified_contexts if item[0] != session_id
            }

    def _invalidate_bridge(self, target_id: str) -> None:
        bridge = self._bridges.pop(target_id, None)
        if bridge is not None:
            ctx_key = (bridge[0], bridge[1])
            self._fx_loaded_contexts.discard(ctx_key)
            self._fx_notified_contexts.discard(ctx_key)

    def _apply_target_events(self) -> None:
        drain_fn = getattr(self.pipe, "drain_events", None)
        if not callable(drain_fn):
            return
        for ev in drain_fn():
            method = ev.get("method")
            params = ev.get("params") or {}
            if method in ("Target.targetCreated", "Target.targetInfoChanged"):
                info = params.get("targetInfo")
                if isinstance(info, dict) and info.get("targetId"):
                    self._known_targets[str(info["targetId"])] = info
            elif method == "Target.targetDestroyed":
                tid = params.get("targetId")
                if isinstance(tid, str) and tid:
                    self._known_targets.pop(tid, None)
                    self._drop_target(tid)
            elif method == "Target.detachedFromTarget":
                sid = params.get("sessionId")
                if isinstance(sid, str) and sid:
                    for tid, mapped_sid in list(self._sessions.items()):
                        if mapped_sid == sid:
                            self._drop_target(tid)

    def _resolve_targets(self, prefetched_targets: list[dict[str, Any]] | None) -> list[dict[str, Any]]:
        if self._target_discovery_enabled is None:
            try:
                self.pipe.call("Target.setDiscoverTargets", {"discover": True}, stage="enable target discovery")
                self._target_discovery_enabled = True
            except CdpTransportError:
                if hasattr(self.pipe, "is_pipe_alive") and not self.pipe.is_pipe_alive():
                    raise
                self._target_discovery_enabled = False

        if prefetched_targets is not None:
            self._known_targets = {
                str(info["targetId"]): info
                for info in prefetched_targets
                if isinstance(info, dict) and info.get("targetId")
            }
            self._apply_target_events()
        elif self._target_discovery_enabled:
            self._apply_target_events()
            if not self._known_targets:
                fetched = self.pipe.call("Target.getTargets", stage="list targets").get("targetInfos", [])
                self._known_targets = {
                    str(info["targetId"]): info
                    for info in fetched
                    if isinstance(info, dict) and info.get("targetId")
                }
                self._apply_target_events()
        else:
            fetched = self.pipe.call("Target.getTargets", stage="list targets").get("targetInfos", [])
            self._known_targets = {
                str(info["targetId"]): info
                for info in fetched
                if isinstance(info, dict) and info.get("targetId")
            }
            self._apply_target_events()
        return list(self._known_targets.values())

    def tick(self, prefetched_targets: list[dict[str, Any]] | None = None) -> list[dict[str, Any]]:
        """Discover ``app://-/`` pages, mount Shittim Chest in Isolated World, and sync config."""
        self.last_had_action = False
        target_infos = self._resolve_targets(prefetched_targets)
        pages = [
            info
            for info in target_infos
            if info.get("type") == "page" and is_accepted_page_url(info.get("url", ""))
        ]
        if pages:
            self.saw_theme_page = True

        active_ids = {p["targetId"] for p in pages}
        for stale_id in list(self._sessions):
            if stale_id not in active_ids:
                self._drop_target(stale_id)

        statuses: list[dict[str, Any]] = []
        for page in pages:
            target_id = page["targetId"]
            try:
                status = self._sync_page(target_id, page.get("url", ""))
                if isinstance(status, dict):
                    status["targetId"] = target_id
                    statuses.append(status)
            except CdpTransportError:
                if hasattr(self.pipe, "is_pipe_alive") and not self.pipe.is_pipe_alive():
                    raise
                self._drop_target(target_id)
                if self._target_discovery_enabled:
                    self._known_targets.clear()

        # Release resident base64 assets & CursorFX source once all active pages are mounted.
        if pages and all(p["targetId"] in self._bridges for p in pages):
            fx_enabled = bool(self.config_store.values.get("cursorFxEnabled"))
            fx_ready = (not fx_enabled) or all(
                (self._bridges[p["targetId"]][0], self._bridges[p["targetId"]][1]) in self._fx_loaded_contexts
                for p in pages
            )
            if fx_ready:
                self._assets = None
                self._cursor_fx_source = None

        return statuses

    def _finish_bridge_sync(
        self,
        target_id: str,
        bridge: tuple[str, int, str],
        state: dict[str, Any],
    ) -> dict[str, Any]:
        pending_action = state.get("pendingAction")
        if isinstance(pending_action, dict):
            self.last_had_action = True
            kind = pending_action.get("type")
            if kind == "save" and isinstance(pending_action.get("patch"), dict):
                self.config_store.update(pending_action["patch"])
            elif kind == "reset":
                self.config_store.reset()
            self._call_bridge(bridge, "function(){ return this.ackPendingAction(); }")

        if self.config_store.values.get("cursorFxEnabled"):
            if (bridge[0], bridge[1]) not in self._fx_loaded_contexts:
                self._ensure_cursor_fx_ready(bridge)

        # Push latest authoritative config whenever revision differs across any window.
        if state.get("revision") != self.config_store.revision:
            self._call_bridge(
                bridge,
                "function(cfg, rev){ return this.applyConfig(cfg, rev); }",
                [self.config_store.values, self.config_store.revision],
            )
            if self.config_store.values.get("cursorFxEnabled"):
                if (bridge[0], bridge[1]) not in self._fx_loaded_contexts:
                    self._ensure_cursor_fx_ready(bridge)

        return state

    def _sync_page(self, target_id: str, target_url: str = "") -> dict[str, Any]:
        # Steady-state fast path: skip getFrameTree/createIsolatedWorld/probe when bridge is alive.
        existing = self._bridges.get(target_id)
        if existing is not None and (not target_url or is_accepted_page_url(target_url)):
            try:
                fast_state = self._call_bridge(existing, "function(){ return this.pollState(); }")
                if isinstance(fast_state, dict):
                    return self._finish_bridge_sync(target_id, existing, fast_state)
            except CdpTransportError:
                if hasattr(self.pipe, "is_pipe_alive") and not self.pipe.is_pipe_alive():
                    raise
            # Bridge/context invalidated while pipe is still alive: clear and remount in the same tick.
            self._invalidate_bridge(target_id)
            existing = None

        session_id = self._sessions.get(target_id)
        if not session_id:
            attached = self.pipe.call(
                "Target.attachToTarget",
                {"targetId": target_id, "flatten": True},
                stage="attach page",
            )
            session_id = attached["sessionId"]
            self._sessions[target_id] = session_id

        frame_tree = self.pipe.call("Page.getFrameTree", {}, session_id, stage="get frame tree")
        frame = frame_tree.get("frameTree", {}).get("frame", {})
        frame_url = frame.get("url", "")
        frame_id = frame.get("id", "")
        if not frame_id or not is_accepted_page_url(frame_url):
            self._invalidate_bridge(target_id)
            return {"ready": False, "reason": "unaccepted-frame"}

        world = self.pipe.call(
            "Page.createIsolatedWorld",
            {"frameId": frame_id, "worldName": ISOLATED_WORLD_NAME},
            session_id,
            stage="create isolated world",
        )
        ctx_id = int(world["executionContextId"])

        existing = self._bridges.get(target_id)
        if existing is not None and (existing[0] != session_id or existing[1] != ctx_id):
            self._invalidate_bridge(target_id)
            existing = None

        probe_res = self.pipe.call(
            "Runtime.evaluate",
            {
                "contextId": ctx_id,
                "expression": (
                    "location.protocol==='app:' && location.host==='-' && "
                    "Boolean(document.head) && Boolean(document.body) "
                    "? (globalThis.__shittimCodex ? 'mounted' : 'mount') : 'pending'"
                ),
                "returnByValue": True,
            },
            session_id,
            stage="probe page state",
        )
        probe_val = probe_res.get("result", {}).get("value")
        if probe_val == "pending":
            return {"ready": False, "reason": "pending"}

        if probe_val == "mount" or existing is None:
            should_boot = (not self._boot_played) and bool(self.config_store.values.get("bootEnabled"))
            if should_boot:
                self._boot_played = True
            bundle_source = self._build_bundle_source(play_boot=should_boot)
            mount_res = self.pipe.call(
                "Runtime.evaluate",
                {
                    "contextId": ctx_id,
                    "expression": bundle_source,
                    "awaitPromise": True,
                    "returnByValue": False,
                },
                session_id,
                stage="mount shittim runtime",
            )
            if "exceptionDetails" in mount_res:
                desc = mount_res["exceptionDetails"].get("text", "runtime mount error")
                exc_obj = mount_res["exceptionDetails"].get("exception", {})
                if isinstance(exc_obj, dict) and exc_obj.get("description"):
                    desc = str(exc_obj["description"])
                raise CdpTransportError(f"Isolated world mount failed: {desc}")
            obj_id = mount_res.get("result", {}).get("objectId")
            if not obj_id:
                return {"ready": False, "reason": "no-bridge-handle"}
            existing = (session_id, ctx_id, obj_id)
            self._bridges[target_id] = existing

        # Load CursorFX strictly after theme CSS + boot overlay mount, but before pollState().
        if self.config_store.values.get("cursorFxEnabled"):
            self._ensure_cursor_fx_ready(existing)

        state = self._call_bridge(existing, "function(){ return this.pollState(); }")
        if not isinstance(state, dict):
            self._invalidate_bridge(target_id)
            return {"ready": False, "reason": "bridge-lost"}

        return self._finish_bridge_sync(target_id, existing, state)

    def dump_dom_skeleton(self) -> dict[str, Any]:
        """Collect privacy-safe structural DOM metadata (zero text/chat content)."""
        for target_id, (session_id, ctx_id, _) in self._bridges.items():
            expr = r"""(function(){
                const SAFE_ATTR_PREFIXES = ['data-', 'role', 'aria-current', 'aria-modal', 'aria-expanded', 'aria-haspopup', 'contenteditable', 'id'];
                const SAFE_VAL_KEYS = new Set(['data-theme', 'data-codex-os', 'data-codex-window-type', 'data-appearance-preset', 'data-app-shell-active-page', 'data-app-shell-left-panel-appearance', 'data-composer-surface-variant', 'data-message-author-role', 'role', 'aria-current', 'aria-modal', 'contenteditable']);
                const root = document.documentElement;
                const rootAttrs = {};
                for (const a of root.attributes) {
                    if (SAFE_VAL_KEYS.has(a.name) || a.name.startsWith('data-shittim')) {
                        rootAttrs[a.name] = a.value;
                    }
                }
                const dataAttrCounts = {};
                const roleCounts = {};
                const landmarks = [];
                const all = document.querySelectorAll('*');
                for (const el of all) {
                    const role = el.getAttribute('role');
                    if (role) roleCounts[role] = (roleCounts[role] || 0) + 1;
                    const rect = el.getBoundingClientRect();
                    const interesting = {};
                    let hit = false;
                    for (const a of el.attributes) {
                        if (a.name.startsWith('data-') && !a.name.startsWith('data-shittim')) {
                            dataAttrCounts[a.name] = (dataAttrCounts[a.name] || 0) + 1;
                            interesting[a.name] = SAFE_VAL_KEYS.has(a.name) ? a.value : '1';
                            hit = true;
                        } else if (a.name === 'role' || a.name === 'aria-current' || a.name === 'contenteditable') {
                            interesting[a.name] = a.value;
                            hit = true;
                        }
                    }
                    if (hit && rect.width >= 40 && rect.height >= 24 && landmarks.length < 90) {
                        const cls = typeof el.className === 'string'
                            ? el.className.split(/\s+/).filter(c => c && !/[0-9a-f]{5,}|^_/.test(c) && (c.includes('app-shell') || c.includes('composer') || c.includes('sidebar') || c.includes('thread') || c.includes('startup') || c.includes('settings'))).slice(0, 4)
                            : [];
                        landmarks.push({
                            tag: el.tagName.toLowerCase(),
                            classes: cls,
                            attrs: interesting,
                            box: [Math.round(rect.x), Math.round(rect.y), Math.round(rect.width), Math.round(rect.height)]
                        });
                    }
                }
                const rootCs = getComputedStyle(root);
                const bodyCs = getComputedStyle(document.body);
                const cssVars = [];
                for (let i = 0; i < rootCs.length; i++) {
                    const name = rootCs[i];
                    if (name.startsWith('--') && !name.startsWith('--shittim') && cssVars.length < 120) {
                        cssVars.push(name);
                    }
                }
                return {
                    viewport: [window.innerWidth, window.innerHeight],
                    rootAttrs,
                    bodyBg: bodyCs.backgroundColor,
                    totalElements: all.length,
                    roleCounts,
                    dataAttrCounts,
                    cssVars,
                    landmarks
                };
            })()"""
            res = self.pipe.call(
                "Runtime.evaluate",
                {"contextId": ctx_id, "expression": expr, "returnByValue": True},
                session_id,
                stage="dump privacy-safe dom skeleton",
            )
            return {
                "targetId": target_id,
                "skeleton": res.get("result", {}).get("value"),
            }
        return {"targetId": None, "skeleton": None}

    def capture_screenshot(self, out_path: str | Path) -> Path | None:
        """Capture a PNG screenshot of the primary mounted page via CDP."""
        for session_id, _, _ in self._bridges.values():
            res = self.pipe.call(
                "Page.captureScreenshot",
                {"format": "png"},
                session_id,
                stage="capture screenshot",
            )
            data = res.get("data")
            if isinstance(data, str) and data:
                dest = Path(out_path)
                dest.parent.mkdir(parents=True, exist_ok=True)
                dest.write_bytes(base64.b64decode(data))
                return dest
        return None
