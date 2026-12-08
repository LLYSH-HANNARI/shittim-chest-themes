#!/usr/bin/env python3
"""Generate the DSH sidebar decorations from the shared Shittim Chest assets.

Produces:
  assets/sidebar-tri-a-{day,night}.png  — 240px triangle tile, layer A
  assets/sidebar-tri-b-{day,night}.png  — 180px triangle + dot tile, layer B
  assets/sidebar-schale-{day,night}.png — tinted Schale watermark

The triangle tiles mirror the Antigravity theme's seeded layer generator so the
DSH sidebar keeps the same floating-shard look. Run with the bundled Python:

  <dsh python> adapters/dsh/tools/generate-sidebar-art.py
"""
from __future__ import annotations

import base64
from pathlib import Path
from urllib.parse import quote

from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parents[3]
CORE_ASSETS = ROOT / "core" / "assets"
OUT = ROOT / "adapters" / "dsh" / "assets"
CSS_FILE = ROOT / "adapters" / "dsh" / "styles" / "shittim-chest.css"
SUPERSAMPLE = 4
BEGIN_MARKER = "/* BEGIN GENERATED SIDEBAR ART */"
END_MARKER = "/* END GENERATED SIDEBAR ART */"
LATTICE_BEGIN = "/* BEGIN GENERATED FOLDER LATTICE */"
LATTICE_END = "/* END GENERATED FOLDER LATTICE */"

DAY_FILL = [(18, 138, 250), (77, 194, 255), (255, 136, 188)]
DAY_STROKE = [(18, 138, 250), (255, 136, 188)]
NIGHT_FILL = [(194, 168, 255), (159, 123, 255), (110, 231, 255)]
NIGHT_STROKE = [(194, 168, 255), (110, 231, 255)]


def make_rand(seed: int):
    state = seed

    def rand() -> float:
        nonlocal state
        state = (state * 1103515245 + 12345) & 0x7FFFFFFF
        return state / 0x7FFFFFFF

    return rand


def tri_points(cx: float, cy: float, size: float, direction: int):
    height = size * 0.866
    half = size / 2
    half_height = height / 2
    if direction == 0:
        return [(cx - half, cy + half_height), (cx, cy - half_height), (cx + half, cy + half_height)]
    if direction == 2:
        return [(cx - half, cy - half_height), (cx, cy + half_height), (cx + half, cy - half_height)]
    if direction == 1:
        return [(cx - half_height, cy - half), (cx + half_height, cy), (cx - half_height, cy + half)]
    return [(cx + half_height, cy - half), (cx - half_height, cy), (cx + half_height, cy + half)]


def wrap_offsets(coord: float, margin: float, tile: int):
    offsets = [0.0]
    if coord < margin:
        offsets.append(float(tile))
    if coord > tile - margin:
        offsets.append(float(-tile))
    return offsets


def render_layer(layer: int, night: bool) -> Image.Image:
    tile = 240 if layer == 0 else 180
    scale = SUPERSAMPLE
    image = Image.new("RGBA", (tile * scale, tile * scale), (0, 0, 0, 0))
    draw = ImageDraw.Draw(image)
    rand = make_rand(17 if layer == 0 else 61)
    fills = NIGHT_FILL if night else DAY_FILL
    strokes = NIGHT_STROKE if night else DAY_STROKE
    count = 7 if layer == 0 else 6

    for index in range(count):
        cx = rand() * tile
        cy = rand() * tile
        size = (22 + rand() * 22) if layer == 0 else (11 + rand() * 11)
        direction = int(rand() * 4)
        is_stroke = index >= (5 if layer == 0 else 3)
        xs = wrap_offsets(cx, size * 0.65, tile)
        ys = wrap_offsets(cy, size * 0.65, tile)

        if is_stroke:
            color = strokes[index % len(strokes)]
            width = 1.1 if layer == 0 else 1.0
            alpha = (0.42 if night else 0.38) if layer == 0 else (0.40 + rand() * 0.10)
            for dx in xs:
                for dy in ys:
                    points = [(x * scale, y * scale) for x, y in tri_points(cx + dx, cy + dy, size, direction)]
                    draw.line(points + [points[0]], fill=(*color, round(alpha * 255)),
                              width=max(1, round(width * scale)), joint="curve")
        else:
            color = fills[index % len(fills)]
            alpha = (0.22 + rand() * 0.14) if layer == 0 else (0.28 + rand() * 0.12)
            for dx in xs:
                for dy in ys:
                    points = [(x * scale, y * scale) for x, y in tri_points(cx + dx, cy + dy, size, direction)]
                    draw.polygon(points, fill=(*color, round(alpha * 255)))

    if layer == 1:
        for index in range(6):
            sx = rand() * tile
            sy = rand() * tile
            radius = 0.9 + rand() * 0.8
            color = fills[index % len(fills)]
            alpha = 0.40 + rand() * 0.15
            for dx in wrap_offsets(sx, 3, tile):
                for dy in wrap_offsets(sy, 3, tile):
                    draw.ellipse(
                        [
                            (sx + dx - radius) * scale,
                            (sy + dy - radius) * scale,
                            (sx + dx + radius) * scale,
                            (sy + dy + radius) * scale,
                        ],
                        fill=(*color, round(alpha * 255)),
                    )

    return image.resize((tile, tile), Image.LANCZOS)


def render_schale(name: str, color: tuple[int, int, int], opacity: float) -> None:
    source = Image.open(CORE_ASSETS / "schale-mark.png").convert("RGBA")
    alpha = source.getchannel("A").point(lambda value: round(value * opacity))
    tinted = Image.new("RGBA", source.size, (*color, 0))
    tinted.putalpha(alpha)
    tinted.save(OUT / f"sidebar-schale-{name}.png", optimize=True)


def data_uri(path: Path) -> str:
    encoded = base64.b64encode(path.read_bytes()).decode("ascii")
    return f'url("data:image/png;base64,{encoded}")'


def folder_lattice(night: bool, active: bool) -> str:
    """Port of the Antigravity 140x34 triangular folder lattice."""
    size = 12.0
    height = size * 0.866
    half = size / 2
    seed = 73

    def rand() -> float:
        nonlocal seed
        seed = (seed * 1103515245 + 12345) & 0x7FFFFFFF
        return seed / 0x7FFFFFFF

    palette = ["#C2A8FF", "#9F7BFF", "#6EE7FF"] if night else ["#128AFA", "#4DC2FF", "#FF88BC"]
    max_fill = 0.26 if active else 0.15
    max_stroke = (0.28 if active else 0.16) if night else (0.24 if active else 0.14)
    cells: list[str] = []

    for row in range(3):
        y0 = row * height + 1.4
        y1 = y0 + height
        for col in range(6, 24):
            cx = col * half
            t = max(0.0, min(1.0, (cx - 34) / 106))
            fade = t ** 1.55
            rnd = rand()
            if t <= 0.04 or fade * (0.55 + rnd * 0.75) < 0.09:
                continue
            point_up = (row + col) % 2 == 0
            xl = cx - half
            xr = cx + half
            if point_up:
                path = f"M{cx:.1f},{y0:.1f} L{xr:.1f},{y1:.1f} L{xl:.1f},{y1:.1f} Z"
            else:
                path = f"M{xl:.1f},{y0:.1f} L{xr:.1f},{y0:.1f} L{cx:.1f},{y1:.1f} Z"
            color = palette[2] if rnd > 0.84 else (palette[1] if (row + col) % 3 == 0 else palette[0])
            fill = max_fill * fade * (0.48 + rnd * 0.62)
            stroke = ""
            if t > 0.56 and rnd > 0.35:
                stroke = f' stroke="{color}" stroke-opacity="{max_stroke * fade:.3f}" stroke-width="0.6" stroke-linejoin="round"'
            cells.append(f'<path d="{path}" fill="{color}" fill-opacity="{fill:.3f}"{stroke}/>')

    svg = (
        '<svg xmlns="http://www.w3.org/2000/svg" width="140" height="34" viewBox="0 0 140 34" '
        'preserveAspectRatio="xMaxYMid slice" fill="none">' + "".join(cells) + "</svg>"
    )
    return 'url("data:image/svg+xml,' + quote(svg, safe="") + '")'


def replace_block(css: str, begin: str, end: str, block: str) -> str:
    if begin in css and end in css:
        head, rest = css.split(begin, 1)
        _old, tail = rest.split(end, 1)
        return head.rstrip() + "\n\n" + block + "\n" + tail.lstrip()
    return css.rstrip() + "\n\n" + block + "\n"


def write_lattice_block() -> None:
    light = [
        ("--shittim-folder-lattice-idle", folder_lattice(False, False)),
        ("--shittim-folder-lattice-open", folder_lattice(False, True)),
    ]
    dark = [
        ("--shittim-folder-lattice-idle", folder_lattice(True, False)),
        ("--shittim-folder-lattice-open", folder_lattice(True, True)),
    ]
    block = "\n".join([
        LATTICE_BEGIN,
        "body[data-dsh-shittim-chest] {",
        *[f"  {name}: {value};" for name, value in light],
        "}",
        "",
        "body[data-dsh-shittim-chest][data-ds-dark-theme] {",
        *[f"  {name}: {value};" for name, value in dark],
        "}",
        LATTICE_END,
    ])
    css = CSS_FILE.read_text(encoding="utf-8")
    CSS_FILE.write_text(replace_block(css, LATTICE_BEGIN, LATTICE_END, block), encoding="utf-8", newline="\n")
    print(f"updated {CSS_FILE.relative_to(ROOT)}")


def write_css_block() -> None:
    light = [
        ("--shittim-tri-a", OUT / "sidebar-tri-a-day.png"),
        ("--shittim-tri-b", OUT / "sidebar-tri-b-day.png"),
        ("--shittim-sidebar-mark", OUT / "sidebar-schale-day.png"),
        ("--shittim-cat-wink", CORE_ASSETS / "crayon-deco-cat-wink.png"),
    ]
    dark = [
        ("--shittim-tri-a", OUT / "sidebar-tri-a-night.png"),
        ("--shittim-tri-b", OUT / "sidebar-tri-b-night.png"),
        ("--shittim-sidebar-mark", OUT / "sidebar-schale-night.png"),
    ]
    lines = [
        BEGIN_MARKER,
        "body[data-dsh-shittim-chest] {",
        *[f"  {name}: {data_uri(path)};" for name, path in light],
        "}",
        "",
        "body[data-dsh-shittim-chest][data-ds-dark-theme] {",
        *[f"  {name}: {data_uri(path)};" for name, path in dark],
        "}",
        END_MARKER,
    ]
    block = "\n".join(lines)
    css = CSS_FILE.read_text(encoding="utf-8")
    if BEGIN_MARKER in css and END_MARKER in css:
        head, rest = css.split(BEGIN_MARKER, 1)
        _old, tail = rest.split(END_MARKER, 1)
        css = head.rstrip() + "\n\n" + block + "\n" + tail.lstrip()
    else:
        css = css.rstrip() + "\n\n" + block + "\n"
    CSS_FILE.write_text(css, encoding="utf-8", newline="\n")
    print(f"updated {CSS_FILE.relative_to(ROOT)}")


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    for layer, prefix in ((0, "a"), (1, "b")):
        for night, suffix in ((False, "day"), (True, "night")):
            image = render_layer(layer, night)
            target = OUT / f"sidebar-tri-{prefix}-{suffix}.png"
            image.save(target, optimize=True)
            print(f"wrote {target.relative_to(ROOT)} ({target.stat().st_size} bytes)")
    render_schale("day", (18, 138, 250), 0.24)
    render_schale("night", (194, 168, 255), 0.3)
    for suffix in ("day", "night"):
        target = OUT / f"sidebar-schale-{suffix}.png"
        print(f"wrote {target.relative_to(ROOT)} ({target.stat().st_size} bytes)")
    write_css_block()
    write_lattice_block()


if __name__ == "__main__":
    main()
