# Deployment-Anleitung für `david.carloslucas.de`

Der Ordner `website/` enthält die komplette, einsatzbereite Projekt-Website von **DAVID 1.0** inklusive:
- Startseite, Features, Download, Hilfe, FAQ & Impressum (4 Sprachen: `DE · EN · PT-PT · PT-BR`)
- **Offline-PWA** unter `website/app/` (Kabine & Live-Hallen-Tagger)
- **Illustrierte Handbücher** unter `website/docs/` (alle 4 Sprachen + alle 15 Screenshots)
- **OpenGraph-Vorschaubild & App-Icons** unter `website/assets/`

> **100 % statisch · 0 € Betriebskosten · 100 % DSGVO-konform**
> - Es wird **kein PHP, kein Python, keine Datenbank und kein Backend-Server** benötigt.
> - Es landen **0 Nutzervideos, 0 Spielernamen und 0 Vereinsdaten** auf dem Webserver – alle `.davidpack`-Videos und `.davidtags`-Protokolle bleiben ausschließlich lokal auf dem Gerät der Trainer/Spieler.
> - **0 externe CDNs, 0 Google Fonts, 0 Tracking-Cookies.**

---

## Weg A: Kostenlos über GitHub Pages + eigene Subdomain `david.carloslucas.de` (empfohlen)

### Schritt 1: Inhalt von `website/` auf GitHub hochladen
1. Lege auf GitHub ein öffentliches Repository an (z. B. `github.com/lusoluc/david-website` – oder nutze den Branch `gh-pages` in deinem bestehenden DAVID-Repo).
2. Lade den **kompletten Inhalt** des Ordners `website/` direkt in das Hauptverzeichnis dieses Repos bzw. Branches hoch:
   - `CNAME` (enthält bereits `david.carloslucas.de`)
   - `index.html`, `features.html`, `download.html`, `help.html`, `faq.html`, `impressum.html`
   - `css/`, `js/`, `assets/`, `app/`, `docs/`

### Schritt 2: DNS-Eintrag beim Domain-Hoster von `carloslucas.de` setzen
Öffne das Kundenmenü deines Domain-Hosters (z. B. IONOS, Strato, All-Inkl, Cloudflare, Dogado o. Ä.) und lege in den **DNS-Einstellungen** von `carloslucas.de` folgenden Eintrag an:

| Feld | Wert |
|---|---|
| **Typ** | `CNAME` |
| **Host / Name / Subdomain** | `david` |
| **Ziel / Wert** | `lusoluc.github.io` |
| **TTL** | Standard (z. B. `3600` oder „Automatisch“) |

> **Hinweis:** Manche Hoster erwarten am Ende einen Punkt (`lusoluc.github.io.`). Das System zeigt dir im Zweifel direkt die richtige Schreibweise an.

### Schritt 3: GitHub Pages aktivieren & HTTPS einschalten
1. Öffne im GitHub-Repository **Settings → Pages**.
2. Wähle unter **Build and deployment**:
   - **Source:** `Deploy from a branch`
   - **Branch:** `main` (bzw. `gh-pages`), **Folder:** `/ (root)` → **Save**
3. Trage unter **Custom domain** exakt `david.carloslucas.de` ein → **Save** (falls nicht schon automatisch aus der Datei `CNAME` übernommen).
4. Warte ca. 5–30 Minuten, bis die DNS-Prüfung grün ist (`DNS check successful`).
5. Setze den Haken bei **Enforce HTTPS**.
   - **Wichtig:** HTTPS ist Pflicht, damit der Offline-Service-Worker der PWA (`website/app/`) im Flugmodus und als Home-Screen-App auf iPad, iPhone & Android funktioniert!

Fertig! Danach ist die komplette Website inklusive Live-Tagger, Kabine und 4-sprachigem Handbuch weltweit und dauerhaft kostenlos unter **`https://david.carloslucas.de/`** erreichbar.

---

## Weg B: Eigener Webspace / FTP-Server bei `carloslucas.de`

Falls du `carloslucas.de` bereits auf einem eigenen Webspace (z. B. Strato, IONOS, All-Inkl, netcup, Hetzner) hostest, brauchst du kein GitHub Pages:

1. Lege im Hosting-Panel eine neue Subdomain **`david.carloslucas.de`** an und zeige sie auf ein eigenes leeres Verzeichnis (z. B. `/david/`).
2. Aktiviere für diese Subdomain unbedingt das kostenlose **SSL-Zertifikat (Let's Encrypt / HTTPS)** und leite `http://` automatisch auf `https://` um.
   - *Ohne HTTPS funktionieren Service Worker & Offline-PWA im Browser nicht.*
3. Lade den **Inhalt** von `website/` per **SFTP oder FTP** (z. B. mit FileZilla oder WinSCP) direkt in das Subdomain-Verzeichnis hoch.
   - Die Datei `CNAME` wird auf eigenem Webspace ignoriert und stört nicht.
4. *(Optional, aber empfohlen)* Prüfe im Hosting-Panel oder per `.htaccess`, dass `.webmanifest` mit dem MIME-Type `application/manifest+json` ausgeliefert wird:
   ```apache
   AddType application/manifest+json .webmanifest
   ```
5. Öffne `https://david.carloslucas.de/` einmal im Browser – und teste anschließend `https://david.carloslucas.de/app/` (Kabine & Live-Tagger).

---

## Website nach künftigen DAVID-Updates in 1 Sekunde aktualisieren

Immer wenn du etwas an den Handbüchern, Screenshots, Übersetzungen (`i18n/`) oder der Kabinen-/Live-Tagger-PWA änderst, genügt **ein einziger Befehl** im Projektordner `DAVID 1.0`:

```bash
python scripts/build_website.py
```

Das Skript erledigt automatisch in ca. 1 Sekunde:
1. Baut `pwa-static/` komplett frisch (`scripts/build_static_pwa.py`)
2. Synchronisiert `pwa-static/` sauber nach `website/app/` (alte Dateien werden entfernt)
3. Synchronisiert alle 4 HTML-Handbücher + alle 15 Screenshots nach `website/docs/` (inkl. `← david.carloslucas.de`-Zurück-Link)
4. Erzeugt `website/assets/og-david.png` (`1200×630`) und kopiert alle App-Icons nach `website/assets/`
5. Schreibt `website/CNAME` und gibt eine Datei- & MB-Übersicht aus

Danach einfach:
- **Bei Weg A (GitHub Pages):** den aktualisierten Ordner `website/` committen & pushen (`git add .`, `git commit`, `git push`) – GitHub Pages aktualisiert automatisch in ca. 1 Minute.
- **Bei Weg B (eigener Webspace):** die geänderten Dateien (oder einfach den gesamten Inhalt von `website/`) per FTP/SFTP überschreiben.

> Der Service Worker (`david-kabine-static-v3`) aktualisiert die installierte Offline-App auf iPads & Smartphones automatisch beim nächsten Online-Aufruf.

---

## Schnelle Checkliste nach dem Livegang

- [ ] `https://david.carloslucas.de/` lädt mit gültigem Schloss-Symbol (HTTPS)
- [ ] Sprachumschalter `DE / EN / PT-PT / PT-BR` funktioniert auf allen Seiten
- [ ] `https://david.carloslucas.de/app/` öffnet die Offline-PWA (Kabine & Live-Tagger)
- [ ] `https://david.carloslucas.de/docs/HANDBUCH.html` öffnet das Handbuch mit allen 15 Bildern + `← david.carloslucas.de`-Link
- [ ] Link-Vorschau in WhatsApp/Signal zeigt `website/assets/og-david.png`
