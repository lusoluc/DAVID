#!/usr/bin/env python3
"""Build a self-contained static offline-PWA bundle into pwa-static/.

Ready to deploy to GitHub Pages (e.g. https://lusoluc.github.io/DAVID/)
or any HTTPS webspace (e.g. https://david.carloslucas.de/).
Zero backend required and ZERO user videos ever leave the user's device.
"""
from __future__ import annotations

import json
import shutil
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
FRONTEND = ROOT / "frontend"
I18N_DIR = ROOT / "i18n"
OUT = ROOT / "pwa-static"


DEPLOY_GUIDE = """# DAVID Kabine & Live-Hallen-Tagger – Deployment-Anleitung (Offline-PWA)

Dieser Ordner (`pwa-static/`) ist eine vollständig eigenständige, statische Web-App (ca. 120–250 KB).
**Es werden NIEMALS Videos, Spielernamen oder Vereinsdaten auf deinen Server hochgeladen!**
Alle `.davidpack`-Videos und `.davidtags`-Protokolle bleiben zu 100 % lokal auf dem iPad, iPhone oder Android-Gerät (IndexedDB & localStorage).

---

## Option A: GitHub Pages (kostenlos, in 5 Schritten)

1. Lege auf GitHub ein öffentliches Repository an (z. B. `DAVID` unter `lusoluc`).
2. Lade den **Inhalt** dieses Ordners (`pwa-static/*`) in das Hauptverzeichnis des Repos (oder in den Branch `gh-pages`) hoch:
   - `index.html`, `live-tag.html`, `manifest.webmanifest`, `sw.js`, `static/`, `i18n/`
3. Öffne im Repo **Settings → Pages**.
4. Wähle unter **Build and deployment**:
   - Source: **Deploy from a branch**
   - Branch: `main` (oder `gh-pages`), Folder: `/ (root)` → **Save**.
5. Nach ca. 1–2 Minuten ist die App unter `https://<dein-name>.github.io/<repo-name>/` per HTTPS erreichbar!
   - Tipp iPad/iPhone: In Safari öffnen → **Teilen → Zum Home-Bildschirm**.
   - Tipp Android: In Chrome öffnen → **Menü → App installieren**.
   - Ab dem ersten Aufruf funktioniert die komplette App **100 % im Flugmodus**!

---

## Option B: Eigener HTTPS-Webspace (z. B. `david.carloslucas.de`)

1. Subdomain anlegen und kostenloses SSL-Zertifikat (Let's Encrypt) aktivieren (HTTPS ist Pflicht für Service Worker & Offline-Modus!).
2. Den kompletten Inhalt von `pwa-static/` per SFTP/FTP ins Root-Verzeichnis der Subdomain kopieren.
3. Stelle sicher, dass `.webmanifest` mit MIME-Type `application/manifest+json` (oder `application/json`) ausgeliefert wird.
4. `https://david.carloslucas.de/` einmal öffnen – danach ist die Kabine & der Live-Hallen-Tagger offline einsatzbereit.
5. Zum Aktualisieren einfach `python scripts/build_static_pwa.py` erneut ausführen und den Ordner ersetzen (der Service Worker `david-kabine-static-v3` aktualisiert sich automatisch).

---

## Datenschutz-Garantie

- **0 User-Videos auf dem Server** (auch keine Uploads, kein Tracking, keine Cookies, keine externen CDNs).
- `.davidpack`-Dateien werden direkt im Browser entpackt und in **IndexedDB** gespeichert.
- Live-Tags & Torwart-3×3-Heatmaps werden lokal in **localStorage** gespeichert und als `.davidtags` geteilt.
"""


def write_text(path: Path, content: str) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(content, encoding="utf-8", newline="\n")


def rewrite_html(text: str, is_live_tag: bool = False) -> str:
    out = (
        text.replace('href="/manifest.webmanifest"', 'href="./manifest.webmanifest"')
        .replace('href="/static/', 'href="./static/')
        .replace('src="/static/', 'src="./static/')
        .replace('href="/i18n/', 'href="./i18n/')
        .replace('href="/live-tag"', 'href="./live-tag.html"')
        .replace('href="/session"', 'href="./index.html"')
    )
    if is_live_tag:
        out = out.replace("DAVID Live-Hallen-Tagger", "DAVID Live-Hallen-Tagger (Offline)")
    return out


def rewrite_sw(text: str) -> str:
    assets = [
        "./",
        "./index.html",
        "./tablet.html",
        "./phone.html",
        "./live-tag.html",
        "./static/css/session.css",
        "./static/css/live-tag.css",
        "./static/js/i18n.js",
        "./static/js/draw-renderer.js",
        "./static/js/session-canvas.js",
        "./static/js/session.js",
        "./static/js/live-tag.js",
        "./i18n/glossary/de.json",
        "./i18n/glossary/en.json",
        "./i18n/glossary/pt-PT.json",
        "./i18n/glossary/pt-BR.json",
        "./i18n/locales/de.json",
        "./i18n/locales/en.json",
        "./i18n/locales/pt-PT.json",
        "./i18n/locales/pt-BR.json",
        "./manifest.webmanifest",
        "./manifest-tablet.webmanifest",
        "./manifest-phone.webmanifest",
        "./static/icons/icon-192.png",
        "./static/icons/icon-512.png",
        "./static/icons/icon-tablet-192.png",
        "./static/icons/icon-tablet-512.png",
        "./static/icons/icon-phone-192.png",
        "./static/icons/icon-phone-512.png",
        "./static/icons/apple-touch-icon-180.png",
    ]
    assets_js = ",\n".join(f'  "{a}"' for a in assets)
    return f"""/* DAVID Kabine & Live-Tag — Static Offline PWA Service Worker */
"use strict";

const CACHE_NAME = "david-kabine-static-v4";
const SHELL_ASSETS = [
{assets_js},
];

self.addEventListener("install", (event) => {{
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) =>
      Promise.all(
        SHELL_ASSETS.map((url) =>
          cache.add(new Request(url, {{ cache: "reload" }})).catch(() => null)
        )
      )
    )
  );
  self.skipWaiting();
}});

self.addEventListener("activate", (event) => {{
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((k) => k.startsWith("david-kabine-") && k !== CACHE_NAME)
          .map((k) => caches.delete(k))
      )
    )
  );
  self.clients.claim();
}});

self.addEventListener("fetch", (event) => {{
  const req = event.request;
  if (req.method !== "GET") return;
  if (req.headers.has("range")) return;

  let url;
  try {{
    url = new URL(req.url);
  }} catch {{
    return;
  }}
  if (url.origin !== self.location.origin) return;

  if (req.mode === "navigate") {{
    let fallbackKey = "./index.html";
    if (url.pathname.endsWith("/phone.html")) {{
      fallbackKey = "./phone.html";
    }} else if (url.pathname.endsWith("/tablet.html")) {{
      fallbackKey = "./tablet.html";
    }} else if (url.pathname.endsWith("/live-tag.html") || url.pathname.endsWith("/live-tag")) {{
      fallbackKey = "./live-tag.html";
    }}
    event.respondWith(
      fetch(req)
        .then((res) => {{
          if (res && res.ok) {{
            const copy = res.clone();
            caches.open(CACHE_NAME).then((c) => c.put(fallbackKey, copy)).catch(() => {{}});
          }}
          return res;
        }})
        .catch(() => caches.match(fallbackKey).then((m) => m || caches.match("./index.html")))
    );
    return;
  }}

  event.respondWith(
    caches.match(req).then((cached) => {{
      const net = fetch(req)
        .then((res) => {{
          if (res && res.ok) {{
            const copy = res.clone();
            caches.open(CACHE_NAME).then((c) => c.put(req, copy)).catch(() => {{}});
          }}
          return res;
        }})
        .catch(() => cached);
      return cached || net;
    }})
  );
}});
"""


def rewrite_manifest(raw: str) -> str:
    data = json.loads(raw)
    data["start_url"] = "./index.html"
    data["scope"] = "./"
    for icon in data.get("icons", []):
        src = str(icon.get("src", ""))
        if src.startswith("/static/"):
            icon["src"] = "." + src
    return json.dumps(data, ensure_ascii=False, indent=2) + "\n"


def rewrite_i18n_js(text: str) -> str:
    # Load static ./i18n/*.json FIRST on GitHub Pages so zero /api/i18n 404 noise occurs!
    old_block = """    let bundle = await fetchJsonSafe(`/api/i18n/${encodeURIComponent(norm)}`);
    if (!bundle || !bundle.messages) {
      const [glossary, messages] = await Promise.all([
        fetchJsonSafe(`/i18n/glossary/${encodeURIComponent(norm)}.json`),
        fetchJsonSafe(`/i18n/locales/${encodeURIComponent(norm)}.json`),
      ]);"""
    new_block = """    let bundle = null;
    {
      const [glossary, messages] = await Promise.all([
        fetchJsonSafe(`./i18n/glossary/${encodeURIComponent(norm)}.json`),
        fetchJsonSafe(`./i18n/locales/${encodeURIComponent(norm)}.json`),
      ]);"""
    return text.replace(old_block, new_block)


def rewrite_session_js(text: str) -> str:
    return (
        text.replace(
            'navigator.serviceWorker.register("/sw.js", { scope: "/" })',
            'navigator.serviceWorker.register("./sw.js", { scope: "./" })',
        )
        .replace(
            'window.history.pushState({}, "", "/session");',
            'window.history.pushState({}, "", window.location.pathname || "./index.html");',
        )
        .replace(
            '`/session?offline=${encodeURIComponent(id)}`',
            '`${window.location.pathname || "./index.html"}?offline=${encodeURIComponent(id)}`',
        )
    )


def rewrite_live_tag_js(text: str) -> str:
    return text.replace(
        'navigator.serviceWorker.register("/sw.js", { scope: "/" })',
        'navigator.serviceWorker.register("./sw.js", { scope: "./" })',
    )


def rewrite_profile_manifest(raw: str, name: str, short_name: str, description: str, start_url: str, orientation: str, icon_prefix: str) -> str:
    data = json.loads(raw)
    data["name"] = name
    data["short_name"] = short_name
    data["description"] = description
    data["start_url"] = start_url
    data["scope"] = "./"
    data["orientation"] = orientation
    data["icons"] = [
        {
            "src": f"./static/icons/{icon_prefix}-192.png",
            "sizes": "192x192",
            "type": "image/png",
            "purpose": "any maskable",
        },
        {
            "src": f"./static/icons/{icon_prefix}-512.png",
            "sizes": "512x512",
            "type": "image/png",
            "purpose": "any maskable",
        },
    ]
    return json.dumps(data, ensure_ascii=False, indent=2) + "\n"


def rewrite_profile_html(html: str, profile: str) -> str:
    if profile == "tablet":
        out = (
            html.replace('href="./manifest.webmanifest"', 'href="./manifest-tablet.webmanifest"')
            .replace('href="./static/icons/apple-touch-icon-180.png"', 'href="./static/icons/icon-tablet-512.png"')
            .replace('content="DAVID Kabine"', 'content="DAVID Kabine"')
            .replace("<body>", '<body class="device-profile-tablet" data-device-profile="tablet">', 1)
            .replace('href="./live-tag.html"', 'href="./phone.html"')
        )
        return out
    # phone profile (one-handed live tagger)
    out = (
        html.replace('href="./manifest.webmanifest"', 'href="./manifest-phone.webmanifest"')
        .replace('href="./static/icons/apple-touch-icon-180.png"', 'href="./static/icons/icon-phone-512.png"')
        .replace('content="DAVID Live-Tag"', 'content="DAVID Halle"')
        .replace("<title>DAVID Live-Hallen-Tagger (Offline)</title>", "<title>DAVID Halle — Live-Hallen-Tagger</title>")
        .replace("<body>", '<body class="device-profile-phone" data-device-profile="phone">', 1)
        .replace('href="./index.html"', 'href="./tablet.html"')
    )
    return out


def main() -> None:
    if OUT.exists():
        shutil.rmtree(OUT)
    OUT.mkdir(parents=True, exist_ok=True)

    # HTML pages (default + device-specific profiles)
    session_html = rewrite_html((FRONTEND / "session.html").read_text(encoding="utf-8"))
    live_tag_html = rewrite_html((FRONTEND / "live-tag.html").read_text(encoding="utf-8"), is_live_tag=True)
    write_text(OUT / "index.html", session_html)
    write_text(OUT / "live-tag.html", live_tag_html)
    write_text(OUT / "tablet.html", rewrite_profile_html(session_html, "tablet"))
    write_text(OUT / "phone.html", rewrite_profile_html(live_tag_html, "phone"))

    # Manifests & Service Worker
    base_manifest = (FRONTEND / "manifest.webmanifest").read_text(encoding="utf-8")
    write_text(OUT / "manifest.webmanifest", rewrite_manifest(base_manifest))
    write_text(
        OUT / "manifest-tablet.webmanifest",
        rewrite_profile_manifest(
            base_manifest,
            name="DAVID Kabine",
            short_name="DAVID Kabine",
            description="Vorkonfigurierte Tablet- & iPad-Kabinenansicht für taktische Handball-Videosessions (Offline).",
            start_url="./tablet.html?profile=tablet",
            orientation="landscape",
            icon_prefix="icon-tablet",
        ),
    )
    write_text(
        OUT / "manifest-phone.webmanifest",
        rewrite_profile_manifest(
            base_manifest,
            name="DAVID Halle",
            short_name="DAVID Halle",
            description="Vorkonfigurierter Smartphone-Live-Tagger für die Einhand-Bedienung in der Handballhalle (Offline).",
            start_url="./phone.html?profile=phone",
            orientation="portrait",
            icon_prefix="icon-phone",
        ),
    )
    write_text(OUT / "sw.js", rewrite_sw((FRONTEND / "sw.js").read_text(encoding="utf-8")))

    # CSS
    for name in ("session.css", "live-tag.css"):
        src = FRONTEND / "css" / name
        dst = OUT / "static" / "css" / name
        dst.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(src, dst)

    # JS
    for name in ("i18n.js", "draw-renderer.js", "session-canvas.js", "session.js", "live-tag.js"):
        raw = (FRONTEND / "js" / name).read_text(encoding="utf-8")
        if name == "i18n.js":
            raw = rewrite_i18n_js(raw)
        elif name == "session.js":
            raw = rewrite_session_js(raw)
        elif name == "live-tag.js":
            raw = rewrite_live_tag_js(raw)
        write_text(OUT / "static" / "js" / name, raw)

    # Icons
    icons_dst = OUT / "static" / "icons"
    icons_dst.mkdir(parents=True, exist_ok=True)
    for icon in (FRONTEND / "icons").glob("*"):
        if icon.is_file():
            shutil.copy2(icon, icons_dst / icon.name)

    # i18n JSON bundles (glossary + locales)
    for sub in ("glossary", "locales"):
        src_dir = I18N_DIR / sub
        dst_dir = OUT / "i18n" / sub
        dst_dir.mkdir(parents=True, exist_ok=True)
        for jf in src_dir.glob("*.json"):
            shutil.copy2(jf, dst_dir / jf.name)

    # Deployment guide
    write_text(OUT / "DEPLOY_ANLEITUNG.md", DEPLOY_GUIDE)

    files = [p for p in OUT.rglob("*") if p.is_file()]
    total_bytes = sum(p.stat().st_size for p in files)
    print(f"Built pwa-static/: {len(files)} files, {total_bytes / 1024:.1f} KB total")


if __name__ == "__main__":
    main()
