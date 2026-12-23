"""Read-only asset loader packaging shared core/ visuals as CSP-safe data URIs.

ChatGPT desktop's ``webview/index.html`` enforces ``img-src 'self' app: blob: data: https:``,
which blocks localhost HTTP image URLs. Encoding shared ``core/assets`` images into
in-memory ``data:`` URIs lets the Isolated World inject all Shittim Chest art without
running any local HTTP sidecar or modifying ``webview.asar``.
"""

from __future__ import annotations

import base64
from pathlib import Path

ADAPTER_DIR = Path(__file__).resolve().parent

ASSET_MANIFEST: dict[str, tuple[str, str]] = {
    "bgDay": ("assets/BG_AronaRoom.jpg", "image/jpeg"),
    "bgNight": ("assets/BG_AronaRoom_Night.jpg", "image/jpeg"),
    "schaleMark": ("assets/schale-mark.png", "image/png"),
    "avatarArona": ("assets/A.R.O.N.A-Arona-avatar.png", "image/png"),
    "avatarPlana": ("assets/A.R.O.N.A-Plana-avatar.png", "image/png"),
    "bootHalo": ("assets/arona-halo.png", "image/png"),
    "bootHeart": ("assets/arona-heart.png", "image/png"),
    "newSessionDay": ("assets/Emblem_BG_BattlePass_2.png", "image/png"),
    "newSessionNight": ("assets/Emblem_BG_BattlePass_1.png", "image/png"),
    "composerDoodles": ("assets/Image_Attend_Event20Days_1015.png", "image/png"),
    "catWink": ("assets/crayon-deco-cat-wink.png", "image/png"),
    "catSmile": ("assets/crayon-deco-cat-smile.png", "image/png"),
    "catHappy": ("assets/crayon-deco-cat-happy.png", "image/png"),
    "catLove": ("assets/crayon-deco-cat-love.png", "image/png"),
    "catSleep": ("assets/crayon-deco-cat-sleep.png", "image/png"),
    "chickNotes": ("assets/crayon-deco-chick-notes.png", "image/png"),
    "cherryCone": ("assets/crayon-deco-cherry-cone.png", "image/png"),
    "small01": ("assets/Event_CgCollection_836_Deco_Small_01.png", "image/png"),
    "small02": ("assets/Event_CgCollection_836_Deco_Small_02.png", "image/png"),
    "small03": ("assets/Event_CgCollection_836_Deco_Small_03.png", "image/png"),
    "small04": ("assets/Event_CgCollection_836_Deco_Small_04.png", "image/png"),
}


def resolve_core_dir(adapter_dir: Path | None = None) -> Path:
    """Resolve ``core/`` from a bundled local directory first, then the repo root."""
    base = (adapter_dir or ADAPTER_DIR).resolve()
    candidates = (
        base / "core",
        base.parent.parent / "core",
    )
    for candidate in candidates:
        if (candidate / "assets").is_dir():
            return candidate
    raise FileNotFoundError(
        f"Unable to locate core/assets directory from {base}."
    )


def load_asset_data_uris(core_dir: Path | None = None) -> dict[str, str]:
    """Load all allowlisted Shittim Chest art assets as ``data:<mime>;base64,...``."""
    root = core_dir or resolve_core_dir()
    uris: dict[str, str] = {}
    missing: list[str] = []
    for key, (rel_path, mime) in ASSET_MANIFEST.items():
        full_path = root / rel_path
        if not full_path.is_file():
            missing.append(rel_path)
            continue
        raw = full_path.read_bytes()
        b64 = base64.b64encode(raw).decode("ascii")
        uris[key] = f"data:{mime};base64,{b64}"
    if missing:
        raise FileNotFoundError(
            "Missing required core assets: " + ", ".join(missing)
        )
    return uris


def load_cursor_fx_source(core_dir: Path | None = None) -> str:
    """Read the shared ``core/fx/cursor-fx.runtime.js`` source for lazy injection."""
    root = core_dir or resolve_core_dir()
    fx_path = root / "fx" / "cursor-fx.runtime.js"
    if not fx_path.is_file():
        raise FileNotFoundError(f"Missing cursor FX runtime: {fx_path}")
    return fx_path.read_text(encoding="utf-8")
