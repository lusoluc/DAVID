#!/usr/bin/env python3
"""Build the complete static DAVID 1.0 website bundle inside website/.

Steps:
1. Runs scripts/build_static_pwa.py to ensure pwa-static/ is freshly built.
2. Cleanly syncs pwa-static/ -> website/app/ (preserving relative paths).
3. Cleanly syncs docs/HANDBUCH{,_en,_pt-PT,_pt-BR}.html + docs/images/*.png
   -> website/docs/ (injecting a subtle back-link to david.carloslucas.de
   into the synced copies while leaving docs/ untouched).
4. Generates website/assets/og-david.png (1200x630 OpenGraph preview card)
   via Pillow (2x supersampled) and copies frontend/icons/*.png -> website/assets/.
5. Writes website/CNAME (david.carloslucas.de).
6. Prints a concise file-count and total-MB summary.

Zero backend required, zero external CDNs, and ZERO user videos leave a device.
"""
from __future__ import annotations

import importlib.util
import shutil
import sys
from pathlib import Path

from PIL import Image, ImageDraw, ImageFilter, ImageFont

ROOT = Path(__file__).resolve().parent.parent
FRONTEND_ICONS = ROOT / "frontend" / "icons"
DOCS_DIR = ROOT / "docs"
DOCS_IMAGES = DOCS_DIR / "images"
PWA_STATIC = ROOT / "pwa-static"
WEBSITE = ROOT / "website"
OUT_APP = WEBSITE / "app"
OUT_DOCS = WEBSITE / "docs"
OUT_ASSETS = WEBSITE / "assets"
OUT_DOWNLOADS = WEBSITE / "downloads"
CNAME_PATH = WEBSITE / "CNAME"

SITE_DOMAIN = "david.carloslucas.de"
HANDBUCH_FILES = (
    ("HANDBUCH.html", "de"),
    ("HANDBUCH_en.html", "en"),
    ("HANDBUCH_pt-PT.html", "pt-PT"),
    ("HANDBUCH_pt-BR.html", "pt-BR"),
)
ICON_FILES = (
    "icon-192.png",
    "icon-512.png",
    "apple-touch-icon-180.png",
)

BACKLINK_CSS = """
    /* Injected by scripts/build_website.py for website/docs/ */
    .site-backlink {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      padding: 5px 10px;
      border-radius: 8px;
      border: 1px solid var(--border);
      background: var(--bg);
      color: var(--accent-text);
      text-decoration: none;
      font-size: 12.5px;
      font-weight: 700;
      white-space: nowrap;
      flex-shrink: 0;
      transition: background 0.14s, border-color 0.14s, color 0.14s;
    }
    .site-backlink:hover {
      background: var(--bg-hover);
      border-color: var(--accent);
    }
    @media (max-width: 960px) {
      .site-backlink .site-backlink-domain { display: none; }
    }
    @media print {
      .site-backlink { display: none !important; }
    }
"""


def run_build_static_pwa() -> None:
    """Import and invoke scripts/build_static_pwa.py so pwa-static/ is fresh."""
    script_path = ROOT / "scripts" / "build_static_pwa.py"
    if not script_path.is_file():
        raise FileNotFoundError(f"Missing build script: {script_path}")
    spec = importlib.util.spec_from_file_location("build_static_pwa", script_path)
    if spec is None or spec.loader is None:
        raise RuntimeError(f"Could not load module spec for {script_path}")
    module = importlib.util.module_from_spec(spec)
    sys.modules["build_static_pwa"] = module
    spec.loader.exec_module(module)
    module.main()


def reset_dir(path: Path) -> None:
    if path.exists():
        shutil.rmtree(path)
    path.mkdir(parents=True, exist_ok=True)


def sync_pwa_to_app() -> int:
    """Cleanly mirror pwa-static/ into website/app/."""
    reset_dir(OUT_APP)
    count = 0
    for src in sorted(PWA_STATIC.rglob("*")):
        rel = src.relative_to(PWA_STATIC)
        dst = OUT_APP / rel
        if src.is_dir():
            dst.mkdir(parents=True, exist_ok=True)
        else:
            dst.parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(src, dst)
            count += 1
    return count


def inject_site_backlink(html: str, lang: str) -> str:
    """Add a subtle ← david.carloslucas.de link into website/docs/ copies only."""
    if "site-backlink" in html:
        return html

    labels = {
        "de": "Zurück zur Website david.carloslucas.de",
        "en": "Back to website david.carloslucas.de",
        "pt-PT": "Voltar ao site david.carloslucas.de",
        "pt-BR": "Voltar ao site david.carloslucas.de",
    }
    title = labels.get(lang, labels["en"])
    link_html = (
        f'<a class="site-backlink" href="../index.html?lang={lang}" title="{title}">'
        f'← <span class="site-backlink-domain">{SITE_DOMAIN}</span></a>\n    '
    )

    if "</style>" in html:
        html = html.replace("</style>", f"{BACKLINK_CSS}  </style>", 1)

    target = '<nav class="lang-switch"'
    if target in html:
        html = html.replace(target, f"{link_html}{target}", 1)
    return html


def sync_docs() -> tuple[int, int]:
    """Cleanly mirror the 4 HTML handbooks and all docs/images/*.png into website/docs/."""
    reset_dir(OUT_DOCS)
    html_count = 0
    for filename, lang in HANDBUCH_FILES:
        src = DOCS_DIR / filename
        if not src.is_file():
            raise FileNotFoundError(f"Missing handbook HTML: {src}")
        raw = src.read_text(encoding="utf-8")
        patched = inject_site_backlink(raw, lang)
        (OUT_DOCS / filename).write_text(patched, encoding="utf-8", newline="\n")
        html_count += 1

    out_images = OUT_DOCS / "images"
    out_images.mkdir(parents=True, exist_ok=True)
    img_count = 0
    for img in sorted(DOCS_IMAGES.glob("*.png")):
        if img.is_file():
            shutil.copy2(img, out_images / img.name)
            img_count += 1
    return html_count, img_count


def load_font(candidates: list[str], size: int) -> ImageFont.FreeTypeFont | ImageFont.ImageFont:
    """Pick the first available crisp TrueType font on Windows/Linux/macOS."""
    search_dirs = [
        Path("C:/Windows/Fonts"),
        Path("/usr/share/fonts/truetype/dejavu"),
        Path("/usr/share/fonts/truetype/liberation"),
        Path("/System/Library/Fonts"),
    ]
    for name in candidates:
        for base in search_dirs:
            path = base / name
            if path.is_file():
                try:
                    return ImageFont.truetype(str(path), size=size)
                except OSError:
                    continue
        try:
            return ImageFont.truetype(name, size=size)
        except OSError:
            continue
    return ImageFont.load_default()


def draw_dashed_arc(
    draw: ImageDraw.ImageDraw,
    bbox: tuple[int, int, int, int],
    start: float,
    end: float,
    fill: tuple[int, int, int, int],
    width: int,
    dash_deg: float = 5.0,
    gap_deg: float = 4.5,
) -> None:
    angle = start
    while angle < end:
        seg_end = min(angle + dash_deg, end)
        draw.arc(bbox, start=angle, end=seg_end, fill=fill, width=width)
        angle += dash_deg + gap_deg


def draw_handball_court_motif(base: Image.Image, scale: int) -> None:
    """Render subtle pro-sports handball court lines on the right side of the OG card."""
    w, h = base.size
    overlay = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    d = ImageDraw.Draw(overlay)

    line_soft = (56, 189, 248, 62)      # crisp cyan court lines
    line_faint = (148, 163, 184, 38)    # faint slate markings
    line_amber = (245, 158, 11, 95)     # goal/penalty highlight
    fill_zone = (37, 99, 235, 36)       # translucent 6m goal-area fill

    # Right-side half-court anchored off the right edge for clean framing
    pad_y = 66 * scale
    court_right = w - 58 * scale
    court_left = int(w * 0.50)
    mid_y = h // 2

    # Outer half-court sideline frame (open on the left)
    d.line([(court_left, pad_y), (court_right, pad_y)], fill=line_faint, width=2 * scale)
    d.line([(court_left, h - pad_y), (court_right, h - pad_y)], fill=line_faint, width=2 * scale)
    d.line([(court_right, pad_y), (court_right, h - pad_y)], fill=line_soft, width=3 * scale)

    # Center line & center dot (subtle)
    d.line([(court_left, pad_y), (court_left, h - pad_y)], fill=(148, 163, 184, 18), width=2 * scale)

    # 6m goal-area semicircle (anchored on right goal line)
    r6 = 165 * scale
    bbox6 = (court_right - r6, mid_y - r6, court_right + r6, mid_y + r6)
    d.pieslice(bbox6, start=90, end=270, fill=fill_zone, outline=line_soft, width=3 * scale)

    # 9m free-throw dashed arc
    r9 = 258 * scale
    bbox9 = (court_right - r9, mid_y - r9, court_right + r9, mid_y + r9)
    draw_dashed_arc(d, bbox9, start=103, end=257, fill=line_soft, width=3 * scale, dash_deg=6, gap_deg=5)

    # 7m penalty line + 4m goalkeeper restraining line
    x7 = court_right - int(r6 * 1.18)
    d.line([(x7, mid_y - 16 * scale), (x7, mid_y + 16 * scale)], fill=line_amber, width=4 * scale)
    x4 = court_right - int(r6 * 0.66)
    d.line([(x4, mid_y - 8 * scale), (x4, mid_y + 8 * scale)], fill=line_faint, width=3 * scale)

    # Goal rectangle (amber posts)
    goal_w = 24 * scale
    goal_h = 56 * scale
    d.rectangle(
        [court_right, mid_y - goal_h, court_right + goal_w, mid_y + goal_h],
        fill=(245, 158, 11, 24),
        outline=line_amber,
        width=4 * scale,
    )

    # Subtle tactical passing/shot vector arcs into the goal area
    for target_y, alpha in ((mid_y - 26 * scale, 48), (mid_y + 18 * scale, 36)):
        sx, sy = court_right - 295 * scale, mid_y + (target_y - mid_y) * 2
        d.line([(sx, sy), (court_right - 12 * scale, target_y)], fill=(245, 158, 11, alpha), width=2 * scale)
        dot_r = 6 * scale
        d.ellipse([sx - dot_r, sy - dot_r, sx + dot_r, sy + dot_r], fill=(56, 189, 248, 85))

    # Subtle corner handball circle accent near top-right of 6m arc
    ball_cx, ball_cy, ball_r = court_right - 110 * scale, mid_y - 78 * scale, 10 * scale
    d.ellipse(
        [ball_cx - ball_r, ball_cy - ball_r, ball_cx + ball_r, ball_cy + ball_r],
        fill=(245, 158, 11, 180),
        outline=(255, 255, 255, 120),
        width=2 * scale,
    )

    # Mask left edge softly so court lines fade naturally behind typography
    fade = Image.new("L", (w, h), 255)
    fade_draw = ImageDraw.Draw(fade)
    fade_start = int(w * 0.44)
    fade_end = int(w * 0.64)
    fade_draw.rectangle([0, 0, fade_start, h], fill=0)
    for x in range(fade_start, fade_end):
        t = (x - fade_start) / max(1, (fade_end - fade_start))
        fade_draw.line([(x, 0), (x, h)], fill=int(255 * t))

    alpha_ch = overlay.split()[3]
    masked_alpha = Image.eval(alpha_ch, lambda a: a)
    # Multiply existing alpha by horizontal fade mask
    combined = Image.new("L", (w, h), 0)
    combined.paste(masked_alpha, (0, 0), fade)
    overlay.putalpha(combined)

    base.alpha_composite(overlay)


def generate_og_image(dst: Path) -> None:
    """Generate a crisp 1200x630 OpenGraph preview card using 2x supersampling."""
    scale = 2
    final_w, final_h = 1200, 630
    w, h = final_w * scale, final_h * scale

    img = Image.new("RGBA", (w, h), (11, 18, 32, 255))  # #0b1220

    # Ambient radial glows (cyan/blue left-center, warm handball amber right)
    glow = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    gd = ImageDraw.Draw(glow)
    gd.ellipse(
        [-120 * scale, -180 * scale, 780 * scale, 640 * scale],
        fill=(37, 99, 235, 78),
    )
    gd.ellipse(
        [660 * scale, -40 * scale, 1340 * scale, 680 * scale],
        fill=(14, 165, 233, 52),
    )
    gd.ellipse(
        [860 * scale, 220 * scale, 1320 * scale, 700 * scale],
        fill=(245, 158, 11, 34),
    )
    glow = glow.filter(ImageFilter.GaussianBlur(radius=95 * scale))
    img.alpha_composite(glow)

    # Subtle handball court motif on the right half
    draw_handball_court_motif(img, scale)

    d = ImageDraw.Draw(img)

    # Crisp thin border frame & top gradient-ish accent strip
    bar_h = 7 * scale
    seg_w = w // 3
    d.rectangle([0, 0, seg_w, bar_h], fill=(59, 130, 246, 255))        # #3b82f6
    d.rectangle([seg_w, 0, seg_w * 2, bar_h], fill=(56, 189, 248, 255))  # #38bdf8
    d.rectangle([seg_w * 2, 0, w, bar_h], fill=(245, 158, 11, 255))    # #f59e0b
    d.rectangle([1, 1, w - 2, h - 2], outline=(51, 65, 85, 110), width=2 * scale)

    # Load crisp system fonts
    f_bold = ["segoeuib.ttf", "arialbd.ttf", "DejaVuSans-Bold.ttf", "LiberationSans-Bold.ttf"]
    f_semi = ["seguisb.ttf", "segoeuib.ttf", "arialbd.ttf", "DejaVuSans-Bold.ttf"]
    f_reg = ["segoeui.ttf", "arial.ttf", "DejaVuSans.ttf", "LiberationSans-Regular.ttf"]

    font_title = load_font(f_bold, 66 * scale)
    font_headline = load_font(f_bold, 50 * scale)
    font_sub = load_font(f_reg, 26 * scale)
    font_eyebrow = load_font(f_semi, 18 * scale)
    font_pill = load_font(f_bold, 19 * scale)
    font_chip = load_font(f_semi, 18 * scale)
    font_url = load_font(f_bold, 25 * scale)

    margin_x = 76 * scale

    # Top row: DAVID emblem icon + brand wordmark + version/free badge
    icon_size = 112 * scale
    icon_x, icon_y = margin_x, 76 * scale
    icon_path = FRONTEND_ICONS / "icon-512.png"
    if icon_path.is_file():
        icon = Image.open(icon_path).convert("RGBA")
        icon = icon.resize((icon_size, icon_size), Image.Resampling.LANCZOS)
        # Subtle shadow halo behind icon
        halo = Image.new("RGBA", (icon_size + 40 * scale, icon_size + 40 * scale), (0, 0, 0, 0))
        hd = ImageDraw.Draw(halo)
        hd.rounded_rectangle(
            [16 * scale, 18 * scale, icon_size + 24 * scale, icon_size + 26 * scale],
            radius=28 * scale,
            fill=(0, 0, 0, 110),
        )
        halo = halo.filter(ImageFilter.GaussianBlur(radius=10 * scale))
        img.alpha_composite(halo, (icon_x - 20 * scale, icon_y - 20 * scale))
        img.alpha_composite(icon, (icon_x, icon_y))

    brand_x = icon_x + icon_size + 28 * scale
    d.text((brand_x, icon_y + 2 * scale), "DAVID 1.0", font=font_title, fill=(248, 250, 252, 255))

    # Eyebrow badge under brand name (drawn on RGBA overlay for true alpha compositing)
    ui_overlay = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    ud = ImageDraw.Draw(ui_overlay)

    eyebrow_text = "PRO-LEVEL ANALYTICS  ·  100% LOCAL"
    eb = ud.textbbox((0, 0), eyebrow_text, font=font_eyebrow)
    eb_w = (eb[2] - eb[0]) + 32 * scale
    eb_h = 36 * scale
    eyebrow_y = icon_y + 78 * scale
    ud.rounded_rectangle(
        [brand_x, eyebrow_y, brand_x + eb_w, eyebrow_y + eb_h],
        radius=18 * scale,
        fill=(14, 165, 233, 44),
        outline=(56, 189, 248, 175),
        width=2 * scale,
    )
    ud.text(
        (brand_x + 16 * scale, eyebrow_y + (eb_h - (eb[3] - eb[1])) // 2 - eb[1]),
        eyebrow_text,
        font=font_eyebrow,
        fill=(186, 230, 253, 255),
    )

    # Main hero tagline
    tag_y = 248 * scale
    ud.text((margin_x, tag_y), "Handball Video Analysis", font=font_headline, fill=(255, 255, 255, 255))
    ud.text(
        (margin_x, tag_y + 66 * scale),
        "Free for Amateur Handball",
        font=font_headline,
        fill=(245, 158, 11, 255),  # warm handball amber accent
    )

    # Concise value subtitle
    sub_y = tag_y + 144 * scale
    ud.text(
        (margin_x, sub_y),
        "100% local & GDPR-safe  ·  Zero video uploads  ·  Offline PWA",
        font=font_sub,
        fill=(203, 213, 225, 255),
    )

    # Subtle feature chips row
    chip_y = sub_y + 52 * scale
    chip_x = margin_x
    for label in ("Live-Tagger", "Goalkeeper 3×3", "Telestrator", "WhatsApp Clips"):
        cb = ud.textbbox((0, 0), label, font=font_chip)
        cw = (cb[2] - cb[0]) + 30 * scale
        ch = 38 * scale
        ud.rounded_rectangle(
            [chip_x, chip_y, chip_x + cw, chip_y + ch],
            radius=10 * scale,
            fill=(17, 28, 51, 210),
            outline=(71, 85, 105, 185),
            width=2 * scale,
        )
        ud.text(
            (chip_x + 15 * scale, chip_y + (ch - (cb[3] - cb[1])) // 2 - cb[1]),
            label,
            font=font_chip,
            fill=(226, 232, 240, 255),
        )
        chip_x += cw + 12 * scale

    # Bottom divider line
    footer_top = h - 102 * scale
    ud.line([(margin_x, footer_top), (w - margin_x, footer_top)], fill=(71, 85, 105, 145), width=2 * scale)

    # Bottom-left: 4 language pills DE · EN · PT-PT · PT-BR
    pill_y = footer_top + 28 * scale
    pill_x = margin_x
    for code, is_accent in (("DE", True), ("EN", False), ("PT-PT", False), ("PT-BR", False)):
        pb = ud.textbbox((0, 0), code, font=font_pill)
        pw = (pb[2] - pb[0]) + 34 * scale
        ph = 42 * scale
        fill_bg = (37, 99, 235, 235) if is_accent else (30, 41, 59, 225)
        outline_c = (96, 165, 250, 225) if is_accent else (71, 85, 105, 195)
        ud.rounded_rectangle(
            [pill_x, pill_y, pill_x + pw, pill_y + ph],
            radius=21 * scale,
            fill=fill_bg,
            outline=outline_c,
            width=2 * scale,
        )
        tx = pill_x + (pw - (pb[2] - pb[0])) // 2 - pb[0]
        ty = pill_y + (ph - (pb[3] - pb[1])) // 2 - pb[1]
        ud.text((tx, ty), code, font=font_pill, fill=(248, 250, 252, 255))
        pill_x += pw + 12 * scale

    # Bottom-right: david.carloslucas.de URL
    ub = ud.textbbox((0, 0), SITE_DOMAIN, font=font_url)
    uw = ub[2] - ub[0]
    ux = w - margin_x - uw
    uy = pill_y + (42 * scale - (ub[3] - ub[1])) // 2 - ub[1]
    ud.text((ux, uy), SITE_DOMAIN, font=font_url, fill=(56, 189, 248, 255))

    img.alpha_composite(ui_overlay)

    # Downsample cleanly to exact 1200x630 PNG
    final = img.resize((final_w, final_h), Image.Resampling.LANCZOS).convert("RGB")
    dst.parent.mkdir(parents=True, exist_ok=True)
    final.save(dst, format="PNG", optimize=True)


def build_assets() -> int:
    """Generate og-david.png and copy favicon/app icons into website/assets/."""
    OUT_ASSETS.mkdir(parents=True, exist_ok=True)
    count = 0

    og_path = OUT_ASSETS / "og-david.png"
    generate_og_image(og_path)
    count += 1

    for name in ICON_FILES:
        src = FRONTEND_ICONS / name
        if not src.is_file():
            raise FileNotFoundError(f"Missing icon file: {src}")
        shutil.copy2(src, OUT_ASSETS / name)
        count += 1

    return count


def sync_downloads() -> int:
    """Sync compiled Windows Setup EXE and macOS 1-click installer into website/downloads/."""
    OUT_DOWNLOADS.mkdir(parents=True, exist_ok=True)
    count = 0
    win_exe = ROOT / "installer" / "windows" / "build" / "DAVID-Setup.exe"
    if win_exe.is_file():
        shutil.copy2(win_exe, OUT_DOWNLOADS / "DAVID-Setup.exe")
        count += 1
    mac_cmd = ROOT / "installer" / "macos" / "Install-DAVID-Mac.command"
    if mac_cmd.is_file():
        shutil.copy2(mac_cmd, OUT_DOWNLOADS / "Install-DAVID-Mac.command")
        count += 1
    return count


def write_cname() -> None:
    WEBSITE.mkdir(parents=True, exist_ok=True)
    CNAME_PATH.write_text(f"{SITE_DOMAIN}\n", encoding="utf-8", newline="\n")


def main() -> None:
    print("1/6 Building fresh pwa-static/ bundle...")
    run_build_static_pwa()

    print("2/6 Syncing pwa-static/ -> website/app/...")
    app_files = sync_pwa_to_app()

    print("3/6 Syncing handbooks & screenshots -> website/docs/...")
    doc_html, doc_imgs = sync_docs()

    print("4/6 Generating website/assets/og-david.png & copying icons...")
    asset_files = build_assets()

    print("5/6 Syncing installers -> website/downloads/...")
    dl_files = sync_downloads()

    print("6/6 Writing website/CNAME...")
    write_cname()

    all_files = [p for p in WEBSITE.rglob("*") if p.is_file()]
    total_bytes = sum(p.stat().st_size for p in all_files)
    total_mb = total_bytes / (1024 * 1024)

    print("")
    print("=== DAVID 1.0 Website Build Summary ===")
    print(f"  website/app/       : {app_files} files (static offline PWA + tablet/phone profiles)")
    print(f"  website/docs/      : {doc_html} HTML handbooks + {doc_imgs} PNG screenshots")
    print(f"  website/assets/    : {asset_files} files (og-david.png 1200x630 + 3 icons)")
    print(f"  website/downloads/ : {dl_files} installer files")
    print(f"  website/CNAME      : {SITE_DOMAIN}")
    print(f"  TOTAL website/     : {len(all_files)} files, {total_mb:.2f} MB")


if __name__ == "__main__":
    main()
