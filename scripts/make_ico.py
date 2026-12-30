#!/usr/bin/env python3
"""Generate DAVID Kinetic Play app icons, device profile icons, and Windows .ico.

Brand identity:
- Mark: 02 · KINETIC PLAY (outer forward-leaning D-arc + inner play triangle)
- Palette: Broadcast Carbon & Gold
  - Studio Carbon    #0A0B0E
  - Panel Slate      #14171E
  - Hairline         #222631
  - Signal Vermilion #FF4419
  - Indoor Court Gold #D4A359
  - Stark White      #F7F7F5

Outputs (rendered at 4x supersampling via Pillow cubic Bezier sampling):
- frontend/icons/icon-192.png & icon-512.png            (maskable-safe PWA app icons)
- frontend/icons/apple-touch-icon-180.png               (full-bleed iOS home icon)
- frontend/icons/icon-tablet-192.png & icon-tablet-512.png  (DAVID Kabine — gold badge)
- frontend/icons/icon-phone-192.png  & icon-phone-512.png   (DAVID Halle  — vermilion badge)
- installer/windows/david.ico (16, 24, 32, 48, 64, 128, 256 px)
"""
from __future__ import annotations

from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parent.parent
ICONS_DIR = ROOT / "frontend" / "icons"
OUT_ICO = ROOT / "installer" / "windows" / "david.ico"

ICO_SIZES = [(16, 16), (24, 24), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)]

# Broadcast Carbon & Gold palette
STUDIO_CARBON = (10, 11, 14, 255)      # #0A0B0E
PANEL_SLATE = (20, 23, 30, 255)        # #14171E
HAIRLINE = (34, 38, 49, 255)           # #222631
SIGNAL_VERMILION = (255, 68, 25, 255)  # #FF4419
COURT_GOLD = (212, 163, 89, 255)       # #D4A359
STARK_WHITE = (247, 247, 245, 255)     # #F7F7F5
PURE_WHITE = (255, 255, 255, 255)      # #FFFFFF

Point = tuple[float, float]


def cubic_bezier(p0: Point, p1: Point, p2: Point, p3: Point, steps: int = 64) -> list[Point]:
    """Sample a cubic Bezier segment (excluding start point p0 to avoid duplicates)."""
    pts: list[Point] = []
    for i in range(1, steps + 1):
        t = i / steps
        mt = 1.0 - t
        x = (
            mt * mt * mt * p0[0]
            + 3.0 * mt * mt * t * p1[0]
            + 3.0 * mt * t * t * p2[0]
            + t * t * t * p3[0]
        )
        y = (
            mt * mt * mt * p0[1]
            + 3.0 * mt * mt * t * p1[1]
            + 3.0 * mt * t * t * p2[1]
            + t * t * t * p3[1]
        )
        pts.append((x, y))
    return pts


def kinetic_play_polygons(steps: int = 64) -> tuple[list[Point], list[Point]]:
    """Return exact (d_arc_polygon, play_triangle_polygon) in the 120x120 SVG viewBox."""
    # M 24 16 H 56 C 85 16 104 35 104 60 C 104 85 83 104 52 104 H 16
    # L 17.4 89 H 51 C 71 89 82 77 82 60 C 82 43 71 31 53 31 H 22.6 Z
    d_arc: list[Point] = [(24.0, 16.0), (56.0, 16.0)]
    d_arc.extend(cubic_bezier((56.0, 16.0), (85.0, 16.0), (104.0, 35.0), (104.0, 60.0), steps))
    d_arc.extend(cubic_bezier((104.0, 60.0), (104.0, 85.0), (83.0, 104.0), (52.0, 104.0), steps))
    d_arc.extend([(16.0, 104.0), (17.4, 89.0), (51.0, 89.0)])
    d_arc.extend(cubic_bezier((51.0, 89.0), (71.0, 89.0), (82.0, 77.0), (82.0, 60.0), steps))
    d_arc.extend(cubic_bezier((82.0, 60.0), (82.0, 43.0), (71.0, 31.0), (53.0, 31.0), steps))
    d_arc.append((22.6, 31.0))

    # M 22 38 L 71 60 L 18 82 Z
    play_tri: list[Point] = [(22.0, 38.0), (71.0, 60.0), (18.0, 82.0)]
    return d_arc, play_tri


def draw_kinetic_play(
    draw: ImageDraw.ImageDraw,
    cx: float,
    cy: float,
    box_size: float,
    arc_color: tuple[int, int, int, int] = PURE_WHITE,
    play_color: tuple[int, int, int, int] = SIGNAL_VERMILION,
    steps: int = 64,
) -> None:
    """Draw the exact KINETIC PLAY mark centered at (cx, cy) scaled from 120x120 viewBox."""
    scale = box_size / 120.0
    ox = cx - 60.0 * scale
    oy = cy - 60.0 * scale
    d_arc, play_tri = kinetic_play_polygons(steps=steps)
    draw.polygon([(ox + x * scale, oy + y * scale) for x, y in d_arc], fill=arc_color)
    draw.polygon([(ox + x * scale, oy + y * scale) for x, y in play_tri], fill=play_color)


def _load_bold_font(size: int) -> ImageFont.FreeTypeFont | ImageFont.ImageFont:
    candidates = [
        "C:/Windows/Fonts/segoeuib.ttf",
        "C:/Windows/Fonts/arialbd.ttf",
        "C:/Windows/Fonts/calibrib.ttf",
        "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
        "/System/Library/Fonts/Supplemental/Arial Bold.ttf",
    ]
    for path in candidates:
        p = Path(path)
        if p.is_file():
            try:
                return ImageFont.truetype(str(p), size=size)
            except OSError:
                continue
    return ImageFont.load_default()


def render_main_icon(
    size: int,
    *,
    rounded: bool = False,
    mark_ratio: float = 0.78,
    border: bool = False,
    supersample: int = 4,
) -> Image.Image:
    """Render a crisp 4x-supersampled KINETIC PLAY icon on Studio Carbon #0A0B0E."""
    s = size * supersample
    if rounded:
        canvas = Image.new("RGBA", (s, s), (0, 0, 0, 0))
        draw = ImageDraw.Draw(canvas)
        pad = max(0, int(round(s * (2.0 / 120.0)))) if border else 0
        radius = int(round(s * (26.0 / 120.0)))
        stroke_w = max(1, int(round(s * (2.0 / 120.0)))) if border else 0
        draw.rounded_rectangle(
            [pad, pad, s - 1 - pad, s - 1 - pad],
            radius=radius,
            fill=STUDIO_CARBON,
            outline=HAIRLINE if border else None,
            width=stroke_w,
        )
    else:
        canvas = Image.new("RGBA", (s, s), STUDIO_CARBON)
        draw = ImageDraw.Draw(canvas)

    draw_kinetic_play(
        draw,
        cx=s / 2.0,
        cy=s / 2.0,
        box_size=s * mark_ratio,
        arc_color=PURE_WHITE,
        play_color=SIGNAL_VERMILION,
        steps=64,
    )
    return canvas.resize((size, size), resample=Image.Resampling.LANCZOS)


def render_profile_icon(
    size: int,
    accent: tuple[int, int, int, int],
    label: str,
    supersample: int = 4,
) -> Image.Image:
    """Render a crisp 4x-supersampled device-profile icon (KABINE / HALLE)."""
    s = size * supersample
    canvas = Image.new("RGBA", (s, s), STUDIO_CARBON)
    draw = ImageDraw.Draw(canvas)

    # Panel Slate inner rounded tile with profile accent border ring
    pad = int(round(s * 0.055))
    radius = int(round(s * 0.20))
    ring_w = max(4, int(round(s * 0.026)))
    draw.rounded_rectangle(
        [pad, pad, s - 1 - pad, s - 1 - pad],
        radius=radius,
        fill=PANEL_SLATE,
        outline=accent,
        width=ring_w,
    )

    # Subtle top hairline tick in accent for broadcast polish
    tick_w = int(round(s * 0.22))
    tick_h = max(2, int(round(s * 0.012)))
    tick_x0 = (s - tick_w) // 2
    tick_y0 = int(round(s * 0.11))
    draw.rounded_rectangle(
        [tick_x0, tick_y0, tick_x0 + tick_w, tick_y0 + tick_h],
        radius=tick_h // 2,
        fill=(accent[0], accent[1], accent[2], 140),
    )

    # Crisp Kinetic Play mark anchored cleanly above the bottom label pill
    draw_kinetic_play(
        draw,
        cx=s / 2.0,
        cy=s * 0.415,
        box_size=s * 0.62,
        arc_color=PURE_WHITE,
        play_color=SIGNAL_VERMILION,
        steps=64,
    )

    # Bottom profile label pill ("KABINE" in Court Gold / "HALLE" in Signal Vermilion)
    pill_h = int(round(s * 0.175))
    pill_w = int(round(s * 0.74))
    px0 = (s - pill_w) // 2
    py0 = int(round(s * 0.715))
    draw.rounded_rectangle(
        [px0, py0, px0 + pill_w, py0 + pill_h],
        radius=pill_h // 2,
        fill=accent,
    )

    lbl_font = _load_bold_font(int(round(s * 0.105)))
    bbox = draw.textbbox((0, 0), label, font=lbl_font)
    tw, th = bbox[2] - bbox[0], bbox[3] - bbox[1]
    draw.text(
        (px0 + (pill_w - tw) / 2.0 - bbox[0], py0 + (pill_h - th) / 2.0 - bbox[1]),
        label,
        font=lbl_font,
        fill=STUDIO_CARBON,
    )

    return canvas.resize((size, size), resample=Image.Resampling.LANCZOS)


def build_main_icons() -> list[Path]:
    """Generate icon-192.png, icon-512.png (maskable-safe) and apple-touch-icon-180.png."""
    ICONS_DIR.mkdir(parents=True, exist_ok=True)
    generated: list[Path] = []

    for sz in (192, 512):
        out = ICONS_DIR / f"icon-{sz}.png"
        # 0.76 ratio keeps all Kinetic Play corners comfortably inside the 80% maskable safe circle
        img = render_main_icon(sz, rounded=False, mark_ratio=0.76, border=False, supersample=4)
        img.save(str(out), format="PNG", optimize=True)
        generated.append(out)
        print(f"Generated {out} ({out.stat().st_size} bytes)")

    apple_out = ICONS_DIR / "apple-touch-icon-180.png"
    apple_img = render_main_icon(180, rounded=False, mark_ratio=0.78, border=False, supersample=4).convert("RGB")
    apple_img.save(str(apple_out), format="PNG", optimize=True)
    generated.append(apple_out)
    print(f"Generated {apple_out} ({apple_out.stat().st_size} bytes)")

    return generated


def build_windows_ico() -> Path:
    """Generate multi-res Windows .ico with per-size 4x supersampled KINETIC PLAY frames."""
    OUT_ICO.parent.mkdir(parents=True, exist_ok=True)
    frames: list[Image.Image] = []
    for w, _h in ICO_SIZES:
        # Larger mark + skip hairline at tiny sizes so 16x16 & 24x24 stay crisp
        ratio = 0.88 if w <= 24 else 0.82
        border = w >= 32
        frame = render_main_icon(w, rounded=True, mark_ratio=ratio, border=border, supersample=4)
        frames.append(frame)

    # Save largest frame first and pass all smaller exact-rendered frames via append_images
    largest = frames[-1]
    others = frames[:-1]
    largest.save(str(OUT_ICO), format="ICO", append_images=others, sizes=ICO_SIZES)
    print(f"Generated {OUT_ICO} ({OUT_ICO.stat().st_size} bytes)")
    return OUT_ICO


def build_profile_icons() -> list[Path]:
    """Generate device-specific PWA icons for tablet (KABINE/gold) and phone (HALLE/vermilion)."""
    ICONS_DIR.mkdir(parents=True, exist_ok=True)
    generated: list[Path] = []
    specs = (
        ("tablet", COURT_GOLD, "KABINE"),
        ("phone", SIGNAL_VERMILION, "HALLE"),
    )
    for kind, accent, label in specs:
        for sz in (192, 512):
            out = ICONS_DIR / f"icon-{kind}-{sz}.png"
            img = render_profile_icon(sz, accent=accent, label=label, supersample=4)
            img.save(str(out), format="PNG", optimize=True)
            generated.append(out)
            print(f"Generated {out} ({out.stat().st_size} bytes)")
    return generated


def main() -> None:
    build_main_icons()
    build_windows_ico()
    build_profile_icons()


if __name__ == "__main__":
    main()
