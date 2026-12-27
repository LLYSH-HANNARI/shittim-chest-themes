"""Unit & contract tests for adapters/codex (no live browser required)."""

from __future__ import annotations

import json
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

ADAPTER_DIR = Path(__file__).resolve().parent.parent
if str(ADAPTER_DIR) not in sys.path:
    sys.path.insert(0, str(ADAPTER_DIR))

from assets_loader import ASSET_MANIFEST, load_asset_data_uris, load_cursor_fx_source, resolve_core_dir
from config_store import ConfigStore, DEFAULT_CONFIG, normalize_config
from engine import ShittimEngine, is_accepted_page_url
from transport import decode_cdp_frames, encode_cdp_frame


class TestCdpFraming(unittest.TestCase):
    def test_encode_decode_roundtrip_and_chunked_frames(self) -> None:
        m1 = {"id": 1, "method": "Browser.getVersion", "params": {}}
        m2 = {"id": 2, "result": {"title": "什亭之匣"}}
        stream = encode_cdp_frame(m1) + encode_cdp_frame(m2)

        # Split awkwardly across multi-byte UTF-8 and NUL boundaries
        cut1 = len(encode_cdp_frame(m1)) - 3
        cut2 = len(encode_cdp_frame(m1)) + 5

        out1, buf = decode_cdp_frames(b"", stream[:cut1])
        self.assertEqual(out1, [])
        self.assertTrue(len(buf) > 0)

        out2, buf = decode_cdp_frames(buf, stream[cut1:cut2])
        self.assertEqual(out2, [m1])

        out3, buf = decode_cdp_frames(buf, stream[cut2:])
        self.assertEqual(out3, [m2])
        self.assertEqual(buf, b"")


class TestConfigStore(unittest.TestCase):
    def test_normalize_clamps_and_rejects_invalid_values(self) -> None:
        normalized = normalize_config(
            {
                "bootEnabled": "yes",  # invalid non-bool -> fallback True
                "backgroundMode": "invalid",
                "backgroundOpacity": 99.0,
                "uiPanelOpacity": -0.2,
                "mainWashOpacity": 1.8,
                "cursorFxScale": float("nan"),
                "cursorFxOpacity": -5,
                "cursorFxCustomColor": "#AABBCC",
                "glassLevel": "lite",
            }
        )
        self.assertTrue(normalized["bootEnabled"])
        self.assertEqual(normalized["backgroundMode"], "auto")
        self.assertEqual(normalized["backgroundOpacity"], 1.0)
        self.assertEqual(normalized["uiPanelOpacity"], 0.0)
        self.assertEqual(normalized["mainWashOpacity"], 1.0)
        self.assertEqual(normalized["cursorFxScale"], DEFAULT_CONFIG["cursorFxScale"])
        self.assertEqual(normalized["cursorFxOpacity"], 0.2)
        self.assertEqual(normalized["cursorFxCustomColor"], "#aabbcc")
        self.assertEqual(normalized["glassLevel"], "lite")
        self.assertEqual(normalized["sidebarAnimation"], "smart")

    def test_default_opacity_and_sidebar_five_tiers(self) -> None:
        self.assertEqual(DEFAULT_CONFIG["backgroundOpacity"], 1.0)
        self.assertEqual(DEFAULT_CONFIG["uiPanelOpacity"], 0.5)
        self.assertEqual(DEFAULT_CONFIG["mainWashOpacity"], 0.5)
        self.assertEqual(DEFAULT_CONFIG["sidebarAnimation"], "smart")
        for tier in ("off", "lite", "smart", "full", "unleashed"):
            normalized = normalize_config({"sidebarAnimation": tier})
            self.assertEqual(normalized["sidebarAnimation"], tier)
        self.assertEqual(normalize_config({"sidebarAnimation": "turbo"})["sidebarAnimation"], "smart")
        self.assertEqual(normalize_config({"sidebarAnimation": 123})["sidebarAnimation"], "smart")

    def test_atomic_persistence_and_reset(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            cfg_path = Path(tmp) / "codex-config.json"
            store = ConfigStore(cfg_path)
            self.assertEqual(store.values, DEFAULT_CONFIG)
            self.assertEqual(store.revision, 1)

            store.update({"backgroundMode": "night", "backgroundOpacity": 0.75, "cursorFxEnabled": False})
            self.assertEqual(store.revision, 2)
            self.assertTrue(cfg_path.is_file())

            reloaded = ConfigStore(cfg_path)
            self.assertEqual(reloaded.values["backgroundMode"], "night")
            self.assertEqual(reloaded.values["backgroundOpacity"], 0.75)
            self.assertFalse(reloaded.values["cursorFxEnabled"])

            reloaded.reset()
            self.assertEqual(reloaded.values, DEFAULT_CONFIG)


class TestAssetsAndEngineContracts(unittest.TestCase):
    def test_core_assets_and_cursor_fx_load(self) -> None:
        core_dir = resolve_core_dir(ADAPTER_DIR)
        uris = load_asset_data_uris(core_dir)
        self.assertEqual(set(uris.keys()), set(ASSET_MANIFEST.keys()))
        for key, uri in uris.items():
            self.assertTrue(uri.startswith("data:image/"), f"unexpected URI for {key}")
            self.assertIn(";base64,", uri)

        fx_src = load_cursor_fx_source(core_dir)
        self.assertIn("__shittimCursorFx", fx_src)

    def test_accepted_url_allowlist(self) -> None:
        self.assertTrue(is_accepted_page_url("app://-/"))
        self.assertTrue(is_accepted_page_url("app://-/settings"))
        self.assertTrue(is_accepted_page_url("app://-/c/1234"))
        self.assertFalse(is_accepted_page_url("app://-/application-network"))
        self.assertFalse(is_accepted_page_url("app://-/browser"))
        self.assertFalse(is_accepted_page_url("https://chatgpt.com/"))
        self.assertFalse(is_accepted_page_url("file:///C:/Windows/win.ini"))
        self.assertFalse(is_accepted_page_url(""))

    def test_client_js_syntax_and_security_boundaries(self) -> None:
        # Verify generated Isolated World bundle parses cleanly in Node.js without syntax errors.
        with tempfile.TemporaryDirectory() as tmp:
            store = ConfigStore(Path(tmp) / "cfg.json")
            engine = ShittimEngine(None, store)  # type: ignore[arg-type]
            bundle_path = Path(tmp) / "bundle.js"
            bundle_path.write_text(engine._build_bundle_source(play_boot=True), encoding="utf-8")
            proc = subprocess.run(
                ["node", "--check", str(bundle_path)],
                capture_output=True,
                text=True,
                timeout=15,
            )
            self.assertEqual(proc.returncode, 0, f"Bundle JS syntax error: {proc.stderr}")

        # Verify zero references to Antigravity sidecar localhost URLs or app.asar writes.
        for path in (
            ADAPTER_DIR / "client" / "theme.css",
            ADAPTER_DIR / "client" / "theme-runtime.js",
            ADAPTER_DIR / "client" / "boot-overlay.js",
        ):
            text = path.read_text(encoding="utf-8")
            self.assertNotIn("127.0.0.1", text, f"Forbidden localhost URL in {path.name}")
            self.assertNotIn("electronBridge", text, f"Should not touch electronBridge in {path.name}")

        # Regression guards: zero-intrusion sidebar + self-mutation flush + Antigravity 1:1 boot parity.
        runtime_txt = (ADAPTER_DIR / "client" / "theme-runtime.js").read_text(encoding="utf-8")
        self.assertIn("domObserver.takeRecords()", runtime_txt)
        self.assertNotIn("navRoot.parentElement.insertBefore", runtime_txt)
        self.assertIn("buildShittimFolderSvgUri", runtime_txt)
        self.assertIn("buildFolderLatticeSvgUri", runtime_txt)
        self.assertIn("findOutermostComposerAnchor", runtime_txt)
        self.assertIn("resolveFloatingPopups", runtime_txt)
        self.assertIn("data-sc-composer-stack", runtime_txt)
        self.assertIn("data-shittim-hidden-codex-icon", runtime_txt)
        self.assertIn("data-shittim-anim-sleep", runtime_txt)
        self.assertIn("data-shittim-glass-auto-lite", runtime_txt)
        self.assertIn("syncOpacityVarsFast", runtime_txt)
        self.assertIn("isStreamingTextOnlyMutation", runtime_txt)
        self.assertIn("makePerfBlock", runtime_txt)
        self.assertIn("完全解除所有限制，展示所有效果", runtime_txt)
        self.assertIn("mainWashOpacity", runtime_txt)
        self.assertIn("resolveAvatarMountAnchor", runtime_txt)
        self.assertIn("syncMainShellVeil", runtime_txt)
        self.assertIn("syncCodeBlocks", runtime_txt)
        self.assertIn(":popover-open", runtime_txt)
        self.assertIn('CodeSurface-', runtime_txt)
        self.assertIn("data-sc-shell-clear", runtime_txt)
        self.assertNotIn("data-sc-timeline-rail", runtime_txt)
        self.assertIn("PROSE_OR_TURN_SEL", runtime_txt)
        self.assertIn('suggestionMenu-', runtime_txt)
        self.assertNotIn('data-sc-act="lang"', runtime_txt)

        css_txt = (ADAPTER_DIR / "client" / "theme.css").read_text(encoding="utf-8")
        self.assertIn('[data-sc-project-folder="1"]::before', css_txt)
        self.assertIn("skewX(-10deg)", css_txt)
        self.assertIn('[data-sc-composer-stack="top"]', css_txt)
        self.assertIn('[data-sc-doodle-host="1"]::before', css_txt)
        self.assertIn('[data-sc-popup-surface="1"]', css_txt)
        self.assertIn("box-sizing: border-box;", css_txt)
        self.assertIn('[data-shittim-anim-sleep="1"]', css_txt)
        self.assertIn('[data-shittim-glass-auto-lite="1"]', css_txt)
        self.assertIn('[data-shittim-sidebar-anim="unleashed"]', css_txt)
        self.assertIn(".sc-perf-unleashed", css_txt)
        self.assertIn('[data-sc-code-card="1"]', css_txt)
        self.assertIn('[data-sc-code-header="1"]', css_txt)
        self.assertIn('[class*="StickyActionBar-"]', css_txt)
        self.assertIn('[data-shittim-in-settings="1"]', css_txt)
        self.assertNotIn('[data-sc-timeline-rail="1"]', css_txt)
        self.assertIn(".turn-action-controls", css_txt)
        self.assertIn('[class*="suggestionMenu-"]', css_txt)
        self.assertIn("padding: 16px 22px !important;", css_txt)
        self.assertIn("overscroll-behavior-y: auto !important;", css_txt)

        start_txt = (ADAPTER_DIR / "start.py").read_text(encoding="utf-8")
        self.assertIn("MessageBoxW", start_txt)
        self.assertIn("_fallback_log_and_notify", start_txt)

        boot_txt = (ADAPTER_DIR / "client" / "boot-overlay.js").read_text(encoding="utf-8")
        self.assertIn("linear-gradient(180deg, #bfe7fb 17%, #f6d7ef 70%)", boot_txt)
        self.assertIn("WE THIRST FOR IMAGININGS", boot_txt)
        self.assertIn("WE ARE THE KOAN OF JERICHO", boot_txt)
        self.assertNotIn("ESC / CLICK TO SKIP", boot_txt)

        ico_path = ADAPTER_DIR / "assets" / "shittim-codex.ico"
        self.assertTrue(ico_path.is_file(), "shittim-codex.ico must exist for shortcut and EXE icon")
        ico_head = ico_path.read_bytes()[:6]
        self.assertEqual(ico_head[:4], b"\x00\x00\x01\x00", "ICO header must be valid Windows icon")
        self.assertGreaterEqual(int.from_bytes(ico_head[4:6], "little"), 4, "ICO should contain multiple sizes")


if __name__ == "__main__":
    unittest.main()
