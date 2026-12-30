# DAVID Kabine & Live-Hallen-Tagger – Deployment-Anleitung (Offline-PWA)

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
