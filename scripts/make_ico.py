#!/usr/bin/env python3
"""Generate Windows multi-res .ico and device-specific PWA profile icons via Pillow.

Outputs:
- installer/windows/david.ico (16, 24, 32, 48, 64, 128, 256 px)
- frontend/icons/icon-tablet-192.png & icon-tablet-512.png  (DAVID Kabine — cyan tactics badge)
- frontend/icons/icon-phone-192.png  & icon-phone-512.png   (DAVID Halle  — amber live-tag badge)
"""
from __future__ import annotations

from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parent.parent
ICONS_DIR = ROOT / "frontend" / "icons"
SRC_512 = ICONS_DIR / "icon-512.png"
OUT_ICO = ROOT / "installer" / "windows" / "david.ico"

ICO_SIZES = [(16, 16), (24, 24), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)]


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


def build_windows_ico() -> Path:
    if not SRC_512.is_file():
        raise FileNotFoundError(f"Missing source icon: {SRC_512}")
    OUT_ICO.parent.mkdir(parents=True, exist_ok=True)
    img = Image.open(SRC_512).convert("RGBA")
    img.save(str(OUT_ICO), format="ICO", sizes=ICO_SIZES)
    print(f"Generated {OUT_ICO} ({OUT_ICO.stat().st_size} bytes)")
    return OUT_ICO


def _draw_rounded_badge(size: int, bg_accent: tuple[int, int, int, int], ring: tuple[int, int, int, int], label: str, glyph: str) -> Image.Image:
    """Create a crisp 2x-supersampled device-profile icon matching DAVID's #0b1220 theme."""
    s = size * 2
    canvas = Image.new("RGBA", (s, s), (11, 18, 32, 255))
    draw = ImageDraw.Draw(canvas)

    # Subtle outer rounded square frame
    pad = int(s * 0.04)
    radius = int(s * 0.21)
    draw.rounded_rectangle(
        [pad, pad, s - pad, s - pad],
        radius=radius,
        fill=(15, 23, 42, 255),
        outline=ring,
        width=max(4, int(s * 0.028)),
    )

    # Top glowing band / court line accent
    if glyph == "tablet":
        # Stylized tactical half-court lines inside
        cx = s // 2
        cy = int(s * 0.44)
        cw = int(s * 0.62)
        ch = int(s * 0.34)
        x0, y0, x1, y1 = cx - cw // 2, cy - ch // 2, cx + cw // 2, cy + ch // 2
        draw.rounded_rectangle([x0, y0, x1, y1], radius=int(s * 0.04), outline=(56, 189, 248, 130), width=max(3, int(s * 0.015)))
        # Center goal arc
        arc_r = int(s * 0.13)
        draw.arc([cx - arc_r, y0 - arc_r // 2, cx + arc_r, y0 + arc_r], start=0, end=180, fill=(56, 189, 248, 170), width=max(3, int(s * 0.015)))
        # Tactical pass arrow line
        draw.line([(x0 + int(cw * 0.22), y1 - int(ch * 0.22)), (cx + int(cw * 0.18), y0 + int(ch * 0.38))], fill=(245, 158, 11, 220), width=max(4, int(s * 0.018)))
        draw.ellipse([x0 + int(cw * 0.16), y1 - int(ch * 0.30), x0 + int(cw * 0.28), y1 - int(ch * 0.12)], fill=(56, 189, 248, 255))
    else:
        # Stylized stopwatch / live-tag circle
        cx = s // 2
        cy = int(s * 0.44)
        r = int(s * 0.19)
        draw.ellipse([cx - r, cy - r, cx + r, cy + r], outline=(245, 158, 11, 230), width=max(4, int(s * 0.024)))
        # Crown button
        draw.rounded_rectangle([cx - int(r * 0.28), cy - r - int(s * 0.055), cx + int(r * 0.28), cy - r - int(s * 0.012)], radius=int(s * 0.015), fill=(245, 158, 11, 255))
        # Clock hands
        draw.line([(cx, cy), (cx, cy - int(r * 0.62))], fill=(248, 250, 252, 255), width=max(4, int(s * 0.02)))
        draw.line([(cx, cy), (cx + int(r * 0.48), cy + int(r * 0.2))], fill=(34, 197, 94, 255), width=max(4, int(s * 0.02)))
        # Live red/green dot
        dr = int(s * 0.036)
        draw.ellipse([cx + r - dr, cy - r - dr, cx + r + dr, cy - r + dr], fill=(34, 197, 94, 255), outline=(11, 18, 32, 255), width=max(2, int(s * 0.008)))

    # Bold "D" monogram top-left subtle pill + bottom profile pill
    d_font = _load_bold_font(int(s * 0.15))
    d_badge = int(s * 0.19)
    bx0, by0 = int(s * 0.10), int(s * 0.09)
    draw.rounded_rectangle([bx0, by0, bx0 + d_badge, by0 + d_badge], radius=int(s * 0.05), fill=bg_accent)
    bbox_d = draw.textbbox((0, 0), "D", font=d_font)
    dw, dh = bbox_d[2] - bbox_d[0], bbox_d[3] - bbox_d[1]
    draw.text(
        (bx0 + (d_badge - dw) / 2 - bbox_d[0], by0 + (d_badge - dh) / 2 - bbox_d[1]),
        "D",
        font=d_font,
        fill=(11, 18, 32, 255),
    )

    # Bottom label pill ("KABINE" / "HALLE")
    pill_h = int(s * 0.19)
    pill_w = int(s * 0.78)
    px0 = (s - pill_w) // 2
    py0 = int(s * 0.72)
    draw.rounded_rectangle([px0, py0, px0 + pill_w, py0 + pill_h], radius=pill_h // 2, fill=bg_accent)

    lbl_font = _load_bold_font(int(s * 0.115))
    bbox = draw.textbbox((0, 0), label, font=lbl_font)
    tw, th = bbox[2] - bbox[0], bbox[3] - bbox[1]
    draw.text(
        (px0 + (pill_w - tw) / 2 - bbox[0], py0 + (pill_h - th) / 2 - bbox[1]),
        label,
        font=lbl_font,
        fill=(11, 18, 32, 255),
    )

    return canvas.resize((size, size), resample=Image.Resampling.LANCZOS)


def build_profile_icons() -> list[Path]:
    ICONS_DIR.mkdir(parents=True, exist_ok=True)
    generated: list[Path] = []
    specs = [
        ("tablet", (56, 189, 248, 255), (56, 189, 248, 210), "KABINE"),
        ("phone", (245, 158, 11, 255), (245, 158, 11, 220), "HALLE"),
    ]
    for kind, accent, ring, label in specs:
        for sz in (192, 512):
            out = ICONS_DIR / f"icon-{kind}-{sz}.png"
            img = _draw_rounded_badge(sz, accent, ring, label, kind)
            img.save(str(out), format="PNG", optimize=True)
            generated.append(out)
            print(f"Generated {out} ({out.stat().st_size} bytes)")
    return generated


def main() -> None:
    build_windows_ico()
    build_profile_icons()


if __name__ == "__main__":
    main()
