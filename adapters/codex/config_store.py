"""Configuration schema, validation, and atomic JSON persistence for Codex Shittim Chest."""

from __future__ import annotations

import json
import os
import re
import tempfile
from pathlib import Path
from typing import Any

HEX_COLOR_RE = re.compile(r"^#[0-9a-fA-F]{6}$")

DEFAULT_CONFIG: dict[str, Any] = {
    "bootEnabled": True,
    "backgroundMode": "auto",  # auto | day | night | off
    "backgroundOpacity": 1.0,  # 0.05 - 1.0
    "uiPanelOpacity": 0.5,  # 0.0 - 1.0 (sidebar opacity)
    "mainWashOpacity": 0.5,  # 0.0 - 1.0 (maps to 0.00 - 0.50 main area reading veil)
    "glassLevel": "standard",  # standard | lite
    "showThemeDecorations": True,
    "showFloatingButton": True,
    "showComposerDoodles": True,
    "showMessageAvatars": True,
    "showMenuDecorations": True,
    "sidebarAnimation": "smart",  # off | lite | smart | full | unleashed
    "cursorFxEnabled": True,
    "cursorFxClickEnabled": True,
    "cursorFxTrailEnabled": True,
    "cursorFxTrailAlways": False,
    "cursorFxColorMode": "auto",  # auto | arona | plana | custom
    "cursorFxCustomColor": "#4ca7ff",
    "cursorFxScale": 1.0,  # 0.5 - 1.8
    "cursorFxOpacity": 0.9,  # 0.2 - 1.0
    "panelLanguage": "auto",  # always auto-follows system/host locale
}

_ENUM_OPTIONS: dict[str, tuple[str, ...]] = {
    "backgroundMode": ("auto", "day", "night", "off"),
    "glassLevel": ("standard", "lite"),
    "sidebarAnimation": ("off", "lite", "smart", "full", "unleashed"),
    "cursorFxColorMode": ("auto", "arona", "plana", "custom"),
    "panelLanguage": ("auto", "zh", "en"),
}

_FLOAT_RANGES: dict[str, tuple[float, float]] = {
    "backgroundOpacity": (0.05, 1.0),
    "uiPanelOpacity": (0.0, 1.0),
    "mainWashOpacity": (0.0, 1.0),
    "cursorFxScale": (0.5, 1.8),
    "cursorFxOpacity": (0.2, 1.0),
}

_BOOL_KEYS: tuple[str, ...] = (
    "bootEnabled",
    "showThemeDecorations",
    "showFloatingButton",
    "showComposerDoodles",
    "showMessageAvatars",
    "showMenuDecorations",
    "cursorFxEnabled",
    "cursorFxClickEnabled",
    "cursorFxTrailEnabled",
    "cursorFxTrailAlways",
)


def _clamp_float(value: Any, low: float, high: float, fallback: float) -> float:
    try:
        num = float(value)
    except (TypeError, ValueError):
        return fallback
    if num != num:  # NaN guard
        return fallback
    clamped = max(low, min(high, num))
    return round(clamped, 3)


def normalize_config(raw: Any) -> dict[str, Any]:
    """Return a clean, fully validated configuration dictionary."""
    source = raw if isinstance(raw, dict) else {}
    out = dict(DEFAULT_CONFIG)

    for key in _BOOL_KEYS:
        if key in source and isinstance(source[key], bool):
            out[key] = source[key]

    for key, allowed in _ENUM_OPTIONS.items():
        val = source.get(key)
        if isinstance(val, str) and val in allowed:
            out[key] = val

    for key, (low, high) in _FLOAT_RANGES.items():
        if key in source:
            out[key] = _clamp_float(source[key], low, high, DEFAULT_CONFIG[key])

    color = source.get("cursorFxCustomColor")
    if isinstance(color, str) and HEX_COLOR_RE.match(color.strip()):
        out["cursorFxCustomColor"] = color.strip().lower()

    return out


def default_config_path() -> Path:
    """Resolve user-local config file path outside the Store app directory."""
    base = os.environ.get("LOCALAPPDATA")
    if base:
        return Path(base) / "ShittimChest" / "codex-config.json"
    return Path.home() / ".shittim-chest" / "codex-config.json"


class ConfigStore:
    """Atomic JSON persistence for user theme preferences."""

    def __init__(self, path: str | Path | None = None) -> None:
        self.path = Path(path) if path is not None else default_config_path()
        self.revision = 1
        self.values = self.load()

    def load(self) -> dict[str, Any]:
        if not self.path.is_file():
            return dict(DEFAULT_CONFIG)
        try:
            raw = json.loads(self.path.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            return dict(DEFAULT_CONFIG)
        return normalize_config(raw)

    def update(self, patch: dict[str, Any]) -> dict[str, Any]:
        if not isinstance(patch, dict):
            return dict(self.values)
        merged = dict(self.values)
        merged.update(patch)
        normalized = normalize_config(merged)
        self._write_atomic(normalized)
        self.values = normalized
        self.revision += 1
        return dict(self.values)

    def reset(self) -> dict[str, Any]:
        normalized = dict(DEFAULT_CONFIG)
        self._write_atomic(normalized)
        self.values = normalized
        self.revision += 1
        return dict(self.values)

    def _write_atomic(self, data: dict[str, Any]) -> None:
        self.path.parent.mkdir(parents=True, exist_ok=True)
        encoded = (json.dumps(data, ensure_ascii=False, indent=2, sort_keys=True) + "\n").encode("utf-8")
        tmp_path: Path | None = None
        try:
            with tempfile.NamedTemporaryFile(
                dir=str(self.path.parent),
                prefix="codex-config-",
                suffix=".tmp",
                delete=False,
            ) as handle:
                tmp_path = Path(handle.name)
                handle.write(encoded)
                handle.flush()
                os.fsync(handle.fileno())
            os.replace(tmp_path, self.path)
            tmp_path = None
        finally:
            if tmp_path is not None:
                try:
                    tmp_path.unlink(missing_ok=True)
                except OSError:
                    pass
