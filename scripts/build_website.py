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

import html
import importlib.util
import json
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
SITE_URL = f"https://{SITE_DOMAIN}"
SEO_LASTMOD = "2026-12-30"
OG_IMAGE_URL = f"{SITE_URL}/assets/og-david.png"
INDEXNOW_KEY_FILE = "7d4a9e2b5c1f8043a6e2d9c0b1f7483a.txt"
PRESERVED_WEBSITE_FILES = (
    "robots.txt",
    "sitemap.xml",
    "llms.txt",
    "llms-full.txt",
    "_headers",
    INDEXNOW_KEY_FILE,
)
HANDBUCH_FILES = (
    ("HANDBUCH.html", "de"),
    ("HANDBUCH_en.html", "en"),
    ("HANDBUCH_pt-PT.html", "pt-PT"),
    ("HANDBUCH_pt-BR.html", "pt-BR"),
)
HANDBUCH_SEO = {
    "de": {
        "filename": "HANDBUCH.html",
        "title": "DAVID 1.0 – Illustriertes Handbuch (Trainer, Torwart, Eltern & Ehrenamt)",
        "headline": "DAVID 1.0 – Illustriertes Handbuch für Handball",
        "description": (
            "Offizielles Handbuch für DAVID (Dynamic Assessment, Video, Insights & Data): "
            "100 % lokale Handball-Videoanalyse, Torwart 3×3, Taktik und Offline-Kabinen-App."
        ),
        "og_locale": "de_DE",
        "image_alt": "DAVID — 100 % lokale Handball-Videoanalyse für Amateurvereine",
        "about": "Handball-Videoanalyse",
        "crumb_home": "Startseite",
        "crumb_help": "Hilfe & Handbücher",
        "crumb_doc": "Handbuch (Deutsch)",
    },
    "en": {
        "filename": "HANDBUCH_en.html",
        "title": "DAVID 1.0 – Illustrated Manual (Coaches, Goalkeepers, Parents & Volunteers)",
        "headline": "DAVID 1.0 – Illustrated Handball Manual",
        "description": (
            "Official manual for DAVID (Dynamic Assessment, Video, Insights & Data): "
            "100% local IHF handball video analysis, goalkeeper 3×3 shot maps, tactics and offline locker-room PWA."
        ),
        "og_locale": "en_US",
        "image_alt": "DAVID — 100% local handball video analysis for amateur clubs",
        "about": "IHF Handball video analysis",
        "crumb_home": "Home",
        "crumb_help": "Help & Manuals",
        "crumb_doc": "Manual (English)",
    },
    "pt-PT": {
        "filename": "HANDBUCH_pt-PT.html",
        "title": "DAVID 1.0 – Manual Ilustrado de Andebol (Treinadores, Guarda-redes, Pais e Voluntários)",
        "headline": "DAVID 1.0 – Manual Ilustrado de Andebol",
        "description": (
            "Manual oficial do DAVID (Dynamic Assessment, Video, Insights & Data): "
            "análise de vídeo de andebol (FAP) 100 % local, guarda-redes 3×3, tática e app de balneário offline. Transferir grátis."
        ),
        "og_locale": "pt_PT",
        "image_alt": "DAVID — Análise de vídeo de andebol 100 % local para clubes amadores",
        "about": "Análise de vídeo de andebol (FAP)",
        "crumb_home": "Início",
        "crumb_help": "Ajuda e Manuais",
        "crumb_doc": "Manual (Português)",
    },
    "pt-BR": {
        "filename": "HANDBUCH_pt-BR.html",
        "title": "DAVID 1.0 – Manual Ilustrado de Handebol (Técnicos, Goleiros, Pais e Voluntários)",
        "headline": "DAVID 1.0 – Manual Ilustrado de Handebol",
        "description": (
            "Manual oficial do DAVID (Dynamic Assessment, Video, Insights & Data): "
            "análise de vídeo de handebol (CBHb) 100 % local, goleiro 3×3, tática e app de vestiário offline. Baixar grátis."
        ),
        "og_locale": "pt_BR",
        "image_alt": "DAVID — Análise de vídeo de handebol 100 % local para clubes amadores",
        "about": "Análise de vídeo de handebol (CBHb)",
        "crumb_home": "Início",
        "crumb_help": "Ajuda e Manuais",
        "crumb_doc": "Manual (Português do Brasil)",
    },
}
PWA_SEO = {
    "index.html": {
        "canonical": f"{SITE_URL}/app/",
        "description": (
            "DAVID Kabine — 100 % lokale Offline-PWA für iPad und Android: "
            ".davidpack-Pakete öffnen, Szenen im Spiel pausieren und ohne WLAN in der Kabine analysieren."
        ),
    },
    "tablet.html": {
        "canonical": f"{SITE_URL}/app/tablet",
        "description": (
            "DAVID Kabine (Tablet-Profil) — Offline-Videoanalyse und Taktikboard für iPad und Android-Tablets "
            "im Handball-Vereinsalltag. 100 % lokal ohne Cloud."
        ),
    },
    "phone.html": {
        "canonical": f"{SITE_URL}/app/phone",
        "description": (
            "DAVID Halle (Smartphone-Profil) — Live-Hallen-Tagger und Torwart-3×3-Erfassung direkt von der "
            "Seitenlinie, offline nutzbar und kostenlos für Amateurhandball."
        ),
    },
    "live-tag.html": {
        "canonical": f"{SITE_URL}/app/live-tag",
        "description": (
            "DAVID Live-Hallen-Tagger (Offline) — Spielzeit, Aktionen und Torwart-Würfe live am Spielfeldrand "
            "markieren und später direkt in die Desktop-Analyse übernehmen."
        ),
    },
}
ICON_FILES = (
    "icon-192.png",
    "icon-512.png",
    "apple-touch-icon-180.png",
)
SVG_BRAND_FILES = (
    "logo-kinetic-play.svg",
    "logo-kinetic-play-dark.svg",
    "favicon.svg",
    "logo-lockup-dark.svg",
    "logo-lockup-light.svg",
)

# Broadcast Carbon & Gold palette
BRAND_CARBON = (10, 11, 14, 255)       # #0A0B0E
BRAND_SLATE = (20, 23, 30, 255)        # #14171E
BRAND_HAIRLINE = (34, 38, 49, 255)     # #222631
BRAND_VERMILION = (255, 68, 25, 255)   # #FF4419
BRAND_GOLD = (212, 163, 89, 255)       # #D4A359
BRAND_WHITE = (247, 247, 245, 255)     # #F7F7F5
BRAND_MUTED = (168, 176, 188, 255)     # #A8B0BC


def _cubic_bezier(
    p0: tuple[float, float],
    p1: tuple[float, float],
    p2: tuple[float, float],
    p3: tuple[float, float],
    steps: int = 48,
) -> list[tuple[float, float]]:
    pts: list[tuple[float, float]] = []
    for i in range(1, steps + 1):
        t = i / steps
        mt = 1.0 - t
        x = mt**3 * p0[0] + 3 * mt**2 * t * p1[0] + 3 * mt * t**2 * p2[0] + t**3 * p3[0]
        y = mt**3 * p0[1] + 3 * mt**2 * t * p1[1] + 3 * mt * t**2 * p2[1] + t**3 * p3[1]
        pts.append((x, y))
    return pts


def draw_kinetic_play_mark(
    draw: ImageDraw.ImageDraw,
    x0: float,
    y0: float,
    size: float,
    arc_color: tuple[int, int, int, int] = (255, 255, 255, 255),
    play_color: tuple[int, int, int, int] = BRAND_VERMILION,
) -> None:
    """Draw the exact KINETIC PLAY mark from logo-2-kinetic-play.svg scaled into (x0, y0, size)."""
    s = size / 120.0
    d_arc: list[tuple[float, float]] = [(24.0, 16.0), (56.0, 16.0)]
    d_arc.extend(_cubic_bezier((56.0, 16.0), (85.0, 16.0), (104.0, 35.0), (104.0, 60.0)))
    d_arc.extend(_cubic_bezier((104.0, 60.0), (104.0, 85.0), (83.0, 104.0), (52.0, 104.0)))
    d_arc.extend([(16.0, 104.0), (17.4, 89.0), (51.0, 89.0)])
    d_arc.extend(_cubic_bezier((51.0, 89.0), (71.0, 89.0), (82.0, 77.0), (82.0, 60.0)))
    d_arc.extend(_cubic_bezier((82.0, 60.0), (82.0, 43.0), (71.0, 31.0), (53.0, 31.0)))
    d_arc.append((22.6, 31.0))

    play_tri = [(22.0, 38.0), (71.0, 60.0), (18.0, 82.0)]
    draw.polygon([(x0 + px * s, y0 + py * s) for px, py in d_arc], fill=arc_color)
    draw.polygon([(x0 + px * s, y0 + py * s) for px, py in play_tri], fill=play_color)


def draw_david_wordmark(
    img: Image.Image,
    x0: float,
    y0: float,
    height: float,
    color: tuple[int, int, int, int] = (255, 255, 255, 255),
) -> float:
    """Draw the exact geometric DAVID wordmark (no '1.0') using even-odd counter cutouts."""
    s = height / 36.0
    width_px = int(round(180.0 * s)) + 4
    height_px = int(round(height)) + 4
    mask = Image.new("L", (width_px, height_px), 0)
    md = ImageDraw.Draw(mask)

    def _d_contours(dx: float) -> tuple[list[tuple[float, float]], list[tuple[float, float]]]:
        outer: list[tuple[float, float]] = [(dx, 0.0), (dx + 15.0, 0.0)]
        outer.extend(_cubic_bezier((dx + 15.0, 0.0), (dx + 25.5, 0.0), (dx + 31.0, 6.8), (dx + 31.0, 18.0)))
        outer.extend(_cubic_bezier((dx + 31.0, 18.0), (dx + 31.0, 29.2), (dx + 25.5, 36.0), (dx + 15.0, 36.0)))
        outer.append((dx, 36.0))

        inner: list[tuple[float, float]] = [(dx + 7.0, 6.5), (dx + 7.0, 29.5), (dx + 14.5, 29.5)]
        inner.extend(_cubic_bezier((dx + 14.5, 29.5), (dx + 20.8, 29.5), (dx + 23.8, 25.2), (dx + 23.8, 18.0)))
        inner.extend(_cubic_bezier((dx + 23.8, 18.0), (dx + 23.8, 10.8), (dx + 20.8, 6.5), (dx + 14.5, 6.5)))
        return outer, inner

    def _scale(pts: list[tuple[float, float]]) -> list[tuple[float, float]]:
        return [(px * s, py * s) for px, py in pts]

    # D (left)
    d1_out, d1_in = _d_contours(0.0)
    md.polygon(_scale(d1_out), fill=255)
    md.polygon(_scale(d1_in), fill=0)

    # A
    a_out = [(55.2, 0.0), (62.8, 0.0), (76.0, 36.0), (68.4, 36.0), (65.4, 27.6), (52.6, 27.6), (49.6, 36.0), (42.0, 36.0)]
    a_in = [(54.6, 21.4), (63.4, 21.4), (59.0, 8.8)]
    md.polygon(_scale(a_out), fill=255)
    md.polygon(_scale(a_in), fill=0)

    # V
    v_out = [(84.0, 0.0), (91.8, 0.0), (101.0, 26.8), (110.2, 0.0), (118.0, 0.0), (104.8, 36.0), (97.2, 36.0)]
    md.polygon(_scale(v_out), fill=255)

    # I
    i_out = [(129.0, 0.0), (136.5, 0.0), (136.5, 36.0), (129.0, 36.0)]
    md.polygon(_scale(i_out), fill=255)

    # D (right)
    d2_out, d2_in = _d_contours(149.0)
    md.polygon(_scale(d2_out), fill=255)
    md.polygon(_scale(d2_in), fill=0)

    solid = Image.new("RGBA", (width_px, height_px), color)
    layer = Image.new("RGBA", (width_px, height_px), (0, 0, 0, 0))
    layer.paste(solid, (0, 0), mask)
    img.alpha_composite(layer, (int(round(x0)), int(round(y0))))
    return 180.0 * s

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


def inject_pwa_seo(doc_html: str, filename: str) -> str:
    """Inject canonical, robots, and description tags into synced website/app/*.html only."""
    meta = PWA_SEO.get(filename)
    if meta is None or "DAVID-PWA-SEO" in doc_html:
        return doc_html
    desc = html.escape(meta["description"], quote=True)
    canonical = html.escape(meta["canonical"], quote=True)
    seo_block = (
        "  <!-- DAVID-PWA-SEO -->\n"
        f'  <meta name="description" content="{desc}">\n'
        '  <meta name="robots" content="index, follow">\n'
        f'  <link rel="canonical" href="{canonical}">\n'
    )
    if "</head>" in doc_html:
        return doc_html.replace("</head>", f"{seo_block}</head>", 1)
    return doc_html


def sync_pwa_to_app() -> int:
    """Cleanly mirror pwa-static/ into website/app/ (never touching root SEO files or assets/media/)."""
    reset_dir(OUT_APP)
    count = 0
    for src in sorted(PWA_STATIC.rglob("*")):
        rel = src.relative_to(PWA_STATIC)
        dst = OUT_APP / rel
        if src.is_dir():
            dst.mkdir(parents=True, exist_ok=True)
        else:
            dst.parent.mkdir(parents=True, exist_ok=True)
            if rel.parent == Path(".") and src.name in PWA_SEO:
                raw = src.read_text(encoding="utf-8")
                patched = inject_pwa_seo(raw, src.name)
                dst.write_text(patched, encoding="utf-8", newline="\n")
            else:
                shutil.copy2(src, dst)
            count += 1
    return count


def build_handbook_seo_head(lang: str) -> str:
    """Build localized SEO meta tags, 4-way hreflang, OG/Twitter tags, and TechArticle JSON-LD."""
    info = HANDBUCH_SEO[lang]
    stem = Path(info["filename"]).stem
    canonical = f"{SITE_URL}/docs/{stem}"
    title_esc = html.escape(info["title"], quote=True)
    desc_esc = html.escape(info["description"], quote=True)
    img_alt_esc = html.escape(info["image_alt"], quote=True)

    lines = [
        "  <!-- DAVID-DOCS-SEO -->",
        f'  <meta name="description" content="{desc_esc}">',
        '  <meta name="robots" content="index, follow, max-image-preview:large, max-snippet:-1">',
        '  <meta name="author" content="Carlos Lucas">',
        f'  <link rel="canonical" href="{canonical}">',
    ]
    for alt_file, alt_lang in HANDBUCH_FILES:
        alt_stem = Path(alt_file).stem
        lines.append(
            f'  <link rel="alternate" hreflang="{alt_lang}" href="{SITE_URL}/docs/{alt_stem}">'
        )
    lines.append(
        f'  <link rel="alternate" hreflang="x-default" href="{SITE_URL}/docs/HANDBUCH_en">'
    )
    lines.extend([
        '  <meta property="og:type" content="article">',
        '  <meta property="og:site_name" content="DAVID">',
        f'  <meta property="og:title" content="{title_esc}">',
        f'  <meta property="og:description" content="{desc_esc}">',
        f'  <meta property="og:url" content="{canonical}">',
        f'  <meta property="og:locale" content="{info["og_locale"]}">',
    ])
    for _, alt_lang in HANDBUCH_FILES:
        if alt_lang != lang:
            lines.append(
                f'  <meta property="og:locale:alternate" content="{HANDBUCH_SEO[alt_lang]["og_locale"]}">'
            )
    lines.extend([
        f'  <meta property="og:image" content="{OG_IMAGE_URL}">',
        '  <meta property="og:image:width" content="1200">',
        '  <meta property="og:image:height" content="630">',
        f'  <meta property="og:image:alt" content="{img_alt_esc}">',
        '  <meta name="twitter:card" content="summary_large_image">',
        f'  <meta name="twitter:title" content="{title_esc}">',
        f'  <meta name="twitter:description" content="{desc_esc}">',
        f'  <meta name="twitter:image" content="{OG_IMAGE_URL}">',
        f'  <meta name="twitter:image:alt" content="{img_alt_esc}">',
    ])

    json_ld = {
        "@context": "https://schema.org",
        "@graph": [
            {
                "@type": "TechArticle",
                "@id": f"{canonical}#article",
                "headline": info["headline"],
                "name": info["title"],
                "description": info["description"],
                "inLanguage": lang,
                "url": canonical,
                "mainEntityOfPage": canonical,
                "image": OG_IMAGE_URL,
                "dateModified": SEO_LASTMOD,
                "license": f"{SITE_URL}/impressum",
                "about": {
                    "@type": "Thing",
                    "name": info["about"],
                },
                "author": {
                    "@type": "Person",
                    "name": "Carlos Lucas",
                    "url": "https://carloslucas.de",
                    "email": "scrum@carloslucas.de",
                    "sameAs": [
                        "https://carloslucas.de",
                        "https://github.com/lusoluc/DAVID",
                    ],
                },
                "publisher": {
                    "@type": "Person",
                    "name": "Carlos Lucas",
                    "url": "https://carloslucas.de",
                },
                "isPartOf": {
                    "@type": "WebSite",
                    "name": "DAVID",
                    "alternateName": "DAVID — Dynamic Assessment, Video, Insights & Data",
                    "url": f"{SITE_URL}/",
                },
            },
            {
                "@type": "BreadcrumbList",
                "@id": f"{canonical}#breadcrumb",
                "itemListElement": [
                    {
                        "@type": "ListItem",
                        "position": 1,
                        "name": info["crumb_home"],
                        "item": f"{SITE_URL}/",
                    },
                    {
                        "@type": "ListItem",
                        "position": 2,
                        "name": info["crumb_help"],
                        "item": f"{SITE_URL}/help",
                    },
                    {
                        "@type": "ListItem",
                        "position": 3,
                        "name": info["crumb_doc"],
                        "item": canonical,
                    },
                ],
            },
        ],
    }
    json_text = json.dumps(json_ld, ensure_ascii=False, indent=2).replace("</", "<\\/")
    lines.append('  <script type="application/ld+json">')
    lines.append(json_text)
    lines.append("  </script>")
    return "\n".join(lines) + "\n"


def inject_docs_seo(doc_html: str, lang: str) -> str:
    """Inject localized SEO head tags into synced website/docs/HANDBUCH*.html copies only."""
    if "DAVID-DOCS-SEO" in doc_html:
        return doc_html
    seo_block = build_handbook_seo_head(lang)
    if "</head>" in doc_html:
        return doc_html.replace("</head>", f"{seo_block}</head>", 1)
    return doc_html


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
        patched = inject_docs_seo(raw, lang)
        patched = inject_site_backlink(patched, lang)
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

    line_soft = (247, 247, 245, 52)     # crisp Stark White hairline court lines
    line_faint = (247, 247, 245, 28)    # subtle court framing
    line_gold = (212, 163, 89, 110)     # Indoor Court Gold 6m/ball accent
    line_verm = (255, 68, 25, 138)      # Signal Vermilion goal/penalty accent
    fill_zone = (212, 163, 89, 24)      # translucent gold 6m goal-area fill

    # Right-side half-court anchored off the right edge for clean framing
    pad_y = 66 * scale
    court_right = w - 58 * scale
    court_left = int(w * 0.50)
    mid_y = h // 2

    # Outer half-court sideline frame (open on the left)
    d.line([(court_left, pad_y), (court_right, pad_y)], fill=line_faint, width=2 * scale)
    d.line([(court_left, h - pad_y), (court_right, h - pad_y)], fill=line_faint, width=2 * scale)
    d.line([(court_right, pad_y), (court_right, h - pad_y)], fill=line_soft, width=3 * scale)

    # Center line (subtle)
    d.line([(court_left, pad_y), (court_left, h - pad_y)], fill=(247, 247, 245, 16), width=2 * scale)

    # 6m goal-area semicircle (anchored on right goal line)
    r6 = 165 * scale
    bbox6 = (court_right - r6, mid_y - r6, court_right + r6, mid_y + r6)
    d.pieslice(bbox6, start=90, end=270, fill=fill_zone, outline=line_gold, width=3 * scale)

    # 9m free-throw dashed arc
    r9 = 258 * scale
    bbox9 = (court_right - r9, mid_y - r9, court_right + r9, mid_y + r9)
    draw_dashed_arc(d, bbox9, start=103, end=257, fill=line_soft, width=3 * scale, dash_deg=6, gap_deg=5)

    # 7m penalty line + 4m goalkeeper restraining line
    x7 = court_right - int(r6 * 1.18)
    d.line([(x7, mid_y - 16 * scale), (x7, mid_y + 16 * scale)], fill=line_verm, width=4 * scale)
    x4 = court_right - int(r6 * 0.66)
    d.line([(x4, mid_y - 8 * scale), (x4, mid_y + 8 * scale)], fill=line_faint, width=3 * scale)

    # Goal rectangle (Signal Vermilion posts)
    goal_w = 24 * scale
    goal_h = 56 * scale
    d.rectangle(
        [court_right, mid_y - goal_h, court_right + goal_w, mid_y + goal_h],
        fill=(255, 68, 25, 24),
        outline=line_verm,
        width=4 * scale,
    )

    # Subtle tactical passing/shot vector arcs into the goal area
    for target_y, alpha in ((mid_y - 26 * scale, 90), (mid_y + 18 * scale, 56)):
        sx, sy = court_right - 295 * scale, mid_y + (target_y - mid_y) * 2
        d.line([(sx, sy), (court_right - 12 * scale, target_y)], fill=(255, 68, 25, alpha), width=2 * scale)
        dot_r = 6 * scale
        d.ellipse([sx - dot_r, sy - dot_r, sx + dot_r, sy + dot_r], fill=(212, 163, 89, 130))

    # Subtle corner handball circle accent near top-right of 6m arc
    ball_cx, ball_cy, ball_r = court_right - 110 * scale, mid_y - 78 * scale, 10 * scale
    d.ellipse(
        [ball_cx - ball_r, ball_cy - ball_r, ball_cx + ball_r, ball_cy + ball_r],
        fill=(212, 163, 89, 210),
        outline=(255, 255, 255, 160),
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
    """Generate a crisp 1200x630 Broadcast Carbon & Gold OpenGraph card (2x supersampled)."""
    scale = 2
    final_w, final_h = 1200, 630
    w, h = final_w * scale, final_h * scale

    img = Image.new("RGBA", (w, h), BRAND_CARBON)  # #0A0B0E Studio Carbon

    # Optional photorealistic arena jump-shot blend on the right half
    arena_jpg = OUT_ASSETS / "media" / "arena-jumpshot.jpg"
    if arena_jpg.is_file():
        photo = Image.open(arena_jpg).convert("RGBA")
        # Crop/fit nicely into the right 68% of the card
        ph_w, ph_h = int(w * 0.72), h
        pw, ph = photo.size
        target_ratio = ph_w / ph_h
        cur_ratio = pw / ph
        if cur_ratio > target_ratio:
            crop_w = int(ph * target_ratio)
            offset_x = int((pw - crop_w) * 0.48)
            photo = photo.crop((offset_x, 0, offset_x + crop_w, ph))
        else:
            crop_h = int(pw / target_ratio)
            offset_y = int((ph - crop_h) * 0.35)
            photo = photo.crop((0, offset_y, pw, offset_y + crop_h))
        photo = photo.resize((ph_w, ph_h), resample=Image.Resampling.LANCZOS)

        # Horizontal alpha fade: solid carbon left -> 62% vivid dramatic action right
        mask = Image.new("L", (ph_w, ph_h), 0)
        md = ImageDraw.Draw(mask)
        fade_end = int(ph_w * 0.56)
        for x in range(ph_w):
            if x <= fade_end:
                val = int(165 * (x / max(1, fade_end)) ** 1.65)
            else:
                val = 165
            md.line([(x, 0), (x, ph_h)], fill=val)
        photo.putalpha(mask)
        img.alpha_composite(photo, dest=(w - ph_w, 0))

    # Restrained Broadcast studio lighting (subtle Vermilion left accent + Gold right court halo)
    glow = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    gd = ImageDraw.Draw(glow)
    gd.ellipse(
        [-220 * scale, -220 * scale, 640 * scale, 540 * scale],
        fill=(255, 68, 25, 28),
    )
    gd.ellipse(
        [680 * scale, 10 * scale, 1340 * scale, 660 * scale],
        fill=(212, 163, 89, 20),
    )
    glow = glow.filter(ImageFilter.GaussianBlur(radius=95 * scale))
    img.alpha_composite(glow)

    # Subtle handball court motif on the right half
    draw_handball_court_motif(img, scale)

    d = ImageDraw.Draw(img)

    # Broadcast Carbon & Gold top strip & hairline frame
    bar_h = 6 * scale
    split_x = int(w * 0.62)
    d.rectangle([0, 0, split_x, bar_h], fill=BRAND_VERMILION)
    d.rectangle([split_x, 0, w, bar_h], fill=BRAND_GOLD)
    d.rectangle([1, 1, w - 2, h - 2], outline=BRAND_HAIRLINE, width=2 * scale)

    # Load crisp system fonts for UI copy (brand mark + wordmark are pure vector Bezier paths)
    f_bold = ["segoeuib.ttf", "arialbd.ttf", "DejaVuSans-Bold.ttf", "LiberationSans-Bold.ttf"]
    f_semi = ["seguisb.ttf", "segoeuib.ttf", "arialbd.ttf", "DejaVuSans-Bold.ttf"]
    f_reg = ["segoeui.ttf", "arial.ttf", "DejaVuSans.ttf", "LiberationSans-Regular.ttf"]

    font_headline = load_font(f_bold, 50 * scale)
    font_sub = load_font(f_reg, 26 * scale)
    font_eyebrow = load_font(f_semi, 17 * scale)
    font_pill = load_font(f_bold, 19 * scale)
    font_chip = load_font(f_semi, 18 * scale)
    font_url = load_font(f_bold, 25 * scale)

    margin_x = 76 * scale

    # Top row: Standalone KINETIC PLAY icon mark (no wordmark text inside logo!)
    mark_box = 128 * scale
    mark_x = margin_x - int(round(mark_box * (16.0 / 120.0)))  # optically align left edge of D-arc to margin_x
    mark_y = 64 * scale
    draw_kinetic_play_mark(
        d,
        x0=mark_x,
        y0=mark_y,
        size=mark_box,
        arc_color=(255, 255, 255, 255),
        play_color=BRAND_VERMILION,
    )

    # Eyebrow badge directly beneath the standalone mark (RGBA overlay for crisp compositing)
    ui_overlay = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    ud = ImageDraw.Draw(ui_overlay)

    eyebrow_text = "PRO-LEVEL ANALYTICS  ·  100% LOCAL"
    eb = ud.textbbox((0, 0), eyebrow_text, font=font_eyebrow)
    eb_w = (eb[2] - eb[0]) + 32 * scale
    eb_h = 34 * scale
    eyebrow_y = mark_y + mark_box + 20 * scale
    ud.rounded_rectangle(
        [margin_x, eyebrow_y, margin_x + eb_w, eyebrow_y + eb_h],
        radius=17 * scale,
        fill=(20, 23, 30, 230),
        outline=(212, 163, 89, 175),
        width=2 * scale,
    )
    ud.text(
        (margin_x + 16 * scale, eyebrow_y + (eb_h - (eb[3] - eb[1])) // 2 - eb[1]),
        eyebrow_text,
        font=font_eyebrow,
        fill=BRAND_GOLD,
    )

    # Main hero tagline
    tag_y = eyebrow_y + eb_h + 26 * scale
    ud.text((margin_x, tag_y), "Handball Video Analysis", font=font_headline, fill=BRAND_WHITE)
    ud.text(
        (margin_x, tag_y + 66 * scale),
        "Free for Amateur Handball",
        font=font_headline,
        fill=BRAND_VERMILION,
    )

    # Concise value subtitle
    sub_y = tag_y + 140 * scale
    ud.text(
        (margin_x, sub_y),
        "100% local & GDPR-safe  ·  Zero video uploads  ·  Offline PWA",
        font=font_sub,
        fill=BRAND_MUTED,
    )

    # Feature chips row (Panel Slate + Hairline)
    chip_y = sub_y + 52 * scale
    chip_x = margin_x
    for label in ("Live-Tagger", "Goalkeeper 3×3", "Telestrator", "WhatsApp Clips"):
        cb = ud.textbbox((0, 0), label, font=font_chip)
        cw = (cb[2] - cb[0]) + 30 * scale
        ch = 38 * scale
        ud.rounded_rectangle(
            [chip_x, chip_y, chip_x + cw, chip_y + ch],
            radius=8 * scale,
            fill=(20, 23, 30, 235),
            outline=BRAND_HAIRLINE,
            width=2 * scale,
        )
        ud.text(
            (chip_x + 15 * scale, chip_y + (ch - (cb[3] - cb[1])) // 2 - cb[1]),
            label,
            font=font_chip,
            fill=BRAND_WHITE,
        )
        chip_x += cw + 12 * scale

    # Bottom divider line
    footer_top = h - 102 * scale
    ud.line([(margin_x, footer_top), (w - margin_x, footer_top)], fill=BRAND_HAIRLINE, width=2 * scale)

    # Bottom-left: 4 language pills DE · EN · PT-PT · PT-BR
    pill_y = footer_top + 28 * scale
    pill_x = margin_x
    for code, is_accent in (("DE", True), ("EN", False), ("PT-PT", False), ("PT-BR", False)):
        pb = ud.textbbox((0, 0), code, font=font_pill)
        pw = (pb[2] - pb[0]) + 34 * scale
        ph = 42 * scale
        fill_bg = BRAND_VERMILION if is_accent else BRAND_SLATE
        outline_c = BRAND_VERMILION if is_accent else BRAND_HAIRLINE
        text_c = BRAND_CARBON if is_accent else BRAND_WHITE
        ud.rounded_rectangle(
            [pill_x, pill_y, pill_x + pw, pill_y + ph],
            radius=21 * scale,
            fill=fill_bg,
            outline=outline_c,
            width=2 * scale,
        )
        tx = pill_x + (pw - (pb[2] - pb[0])) // 2 - pb[0]
        ty = pill_y + (ph - (pb[3] - pb[1])) // 2 - pb[1]
        ud.text((tx, ty), code, font=font_pill, fill=text_c)
        pill_x += pw + 12 * scale

    # Bottom-right: david.carloslucas.de URL in Indoor Court Gold
    ub = ud.textbbox((0, 0), SITE_DOMAIN, font=font_url)
    uw = ub[2] - ub[0]
    ux = w - margin_x - uw
    uy = pill_y + (42 * scale - (ub[3] - ub[1])) // 2 - ub[1]
    ud.text((ux, uy), SITE_DOMAIN, font=font_url, fill=BRAND_GOLD)

    img.alpha_composite(ui_overlay)

    # Downsample cleanly to exact 1200x630 PNG
    final = img.resize((final_w, final_h), Image.Resampling.LANCZOS).convert("RGB")
    dst.parent.mkdir(parents=True, exist_ok=True)
    final.save(dst, format="PNG", optimize=True)


def build_assets() -> int:
    """Generate og-david.png, copy raster icons, and ensure media/ & brand SVGs are present."""
    OUT_ASSETS.mkdir(parents=True, exist_ok=True)
    (OUT_ASSETS / "media").mkdir(parents=True, exist_ok=True)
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

    for svg_name in SVG_BRAND_FILES:
        svg_path = OUT_ASSETS / svg_name
        if not svg_path.is_file():
            raise FileNotFoundError(f"Missing brand SVG asset: {svg_path}")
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

    preserved_present = [name for name in PRESERVED_WEBSITE_FILES if (WEBSITE / name).is_file()]
    media_dir = OUT_ASSETS / "media"
    media_count = len([p for p in media_dir.iterdir() if p.is_file() and p.name != ".gitkeep"]) if media_dir.is_dir() else 0

    print("")
    print("=== DAVID Website Build Summary ===")
    print(f"  website/app/       : {app_files} files (static offline PWA + tablet/phone profiles + SEO head)")
    print(f"  website/docs/      : {doc_html} HTML handbooks (SEO + 4-way hreflang + JSON-LD) + {doc_imgs} PNG screenshots")
    print(f"  website/assets/    : {asset_files} files (og-david.png 1200x630 + 3 PNG icons + 5 SVGs + media/ {media_count} preserved)")
    print(f"  website/downloads/ : {dl_files} installer files")
    print(f"  website/CNAME      : {SITE_DOMAIN}")
    print(f"  Preserved SEO      : {len(preserved_present)}/{len(PRESERVED_WEBSITE_FILES)} ({', '.join(preserved_present)})")
    print(f"  TOTAL website/     : {len(all_files)} files, {total_mb:.2f} MB")


if __name__ == "__main__":
    main()
