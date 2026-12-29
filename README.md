# DAVID 1.0 – Handball Video-Analyse & Schnitt (CPU-optimiert)

**DAVID 1.0** ist ein kostenloses, lokales, speziell für den Amateurhandball entwickeltes Video-Editier-, Analyse- und Kabinen-Präsentationstool. Es läuft komplett auf deinem Windows-PC – **ohne NVIDIA-Grafikkarte** – und passt sich per Rollen-Auswahl direkt an **Trainer, Torwart-Trainer, Eltern/Einzelspieler und Instagram/Social-Media-Teams** an.

## Illustrierte Handbücher (Offline & PDF-fähig)

Alle Handbücher sind auch direkt in der App über **`❓ Hilfe → 📖 Handbuch mit Bildern`** (oder `/handbuch`) erreichbar:

- 🇩🇪 **Deutsch:** [`docs/HANDBUCH.html`](docs/HANDBUCH.html) · [`docs/HANDBUCH.md`](docs/HANDBUCH.md)
- 🇬🇧 **English (IHF):** [`docs/HANDBUCH_en.html`](docs/HANDBUCH_en.html) · [`docs/HANDBUCH_en.md`](docs/HANDBUCH_en.md)
- 🇵🇹 **Português Europeu (Andebol / FAP):** [`docs/HANDBUCH_pt-PT.html`](docs/HANDBUCH_pt-PT.html) · [`docs/HANDBUCH_pt-PT.md`](docs/HANDBUCH_pt-PT.md)
- 🇧🇷 **Português do Brasil (Handebol / CBHb):** [`docs/HANDBUCH_pt-BR.html`](docs/HANDBUCH_pt-BR.html) · [`docs/HANDBUCH_pt-BR.md`](docs/HANDBUCH_pt-BR.md)

## Schnellstart

1. **Normal am PC / Beamer:** Doppelklick auf `start.bat` (oder `python app.py --open`) → öffnet `http://127.0.0.1:8765` (automatischer Port-Fallback `8766–8780`).
2. **Mit iPad / Android-Tablet im WLAN:** Doppelklick auf `start_lan.bat` (oder `python app.py --lan --open`) und den **QR-Code** unter **`📱 Kabine ▾`** scannen.
3. Beim ersten Start führt dich der **60-Sekunden-Einrichtungsassistent** automatisch durch PC-Check (CPU/RAM/Speicher), Sprache, Team, Labels und Speicherort.

## Zentrale Funktionen

- **4 Sprachen live umschaltbar (`DE`, `EN`, `PT-PT Andebol`, `PT-BR Handebol`):**
  - Verbindliche Handball-Glossare in `i18n/glossary/*.json`, App-Texte in `i18n/locales/*.json` und automatischer Terminologie- & Kontaminations-Wächter (`python i18n/check_i18n.py --docs`).
  - Sprachneutrale Datenbank-Codes – Teams, `.davidteam`- und `.davidpack`-Pakete funktionieren nahtlos über Ländergrenzen hinweg.
- **2-Phasen-Auto-Analyse & Turbo-Zuordnung (CPU-optimiert):**
  - **Stufe A (ohne Extra-Pakete):** Pfiffe, Torjubel, Pausen & Angriffsseiten-Wechsel in Sekunden.
  - **Stufe B (optional, `install_ai_cpu.bat`):** YOLOv8n + ByteTrack + OCR inkl. **Turbo-Zuordnung mit 6-Bilder-Bewegungs-GIF & rotem Zielkasten**, Top-3-Vorschlägen und Selbstlernen.
- **Trainer & Gegner-Playbook (ohne KI):** Spielzüge anlegen/bearbeiten, **Vorbereitungs-/Umbau-Früherkennung**, 4-Punkte-Spielfeld-Kalibrierung, Taktik-Zeichnungen, Auto-Spotlight, Freeze-Frames & Fokus-Crop.
- **Torwart-Trainer-Modus:** 3×3-Wurfbild-Matrix (`OL`–`UR`), Wurfpositionen (`LA`–`7m`), Fangquoten-Heatmap & Zeitlupe.
- **Instagram- / Promo-Studio:** Separater 9:16- / 4:5-Modus mit wiederverwendbaren Vereins-Layout-Templates & Fokus-Crop.
- **Saison- & On/Off-Statistik:** Multi-Spiel-Trends nach Labels, Spielerentwicklung über mehrere Mannschaften (Verein + Auswahl), **Mit/Ohne-Spieler-Analyse (Stints)** & lokalisierter CSV-Export.
- **Kabinen- & Trainersession für iPad & Android:** Dedizierte Touch-App (`/session`), **live ohne Export** per QR-Code, 720p/540p-Cache, 2-Ebenen Finger-/Apple-Pencil-Taktikstift, Beamer-/TV-Modus & **100 % Offline-PWA (`.davidpack`)**.
- **Team-Starter-Paket (`.davidteam`):** Kader, Spielzüge, Farben, Labels & gelernte Muster in 10 Sekunden per E-Mail mit Co-Trainern teilen (Smart-Merge ohne Duplikate).
- **Sicherheit, Selbstheilung & Interaktive Hilfe:** Zentrale `⚙ Einstellungen`, **System-Doktor & Auto-Reparatur**, tägliche WAL-sichere **Auto-Backups (7 Tage)**, anonymisiertes **Diagnose-Paket (`.zip`)**, atomare Writes, Klick-Flut-Schutz & interaktiver **In-App-Wegweiser (`❓ Hilfe → 🎯 Zeig mir`)**.

## Tastenkürzel im Überblick

| Taste | Aktion |
|---|---|
| `Leertaste` | Play / Pause |
| `,` / `.` oder `←` / `→` | 1 Bild zurück / vor |
| `Shift` + `←` / `→` | 5 Sekunden zurück / vor |
| `I` / `O` | In- / Out-Punkt setzen |
| `C` | Clip mit gelernter Vor-/Nachlaufzeit anlegen |
| `1`–`9` | Schnell-Tag-Clip (in Turbo-Zuordnung: `1`–`3` Vorschlag, `G` Ignorieren, `S`/`→` Weiter, `V` Video) |
| `L` | Clip-Schleife (Loop) umschalten |
| `Esc` | Auswahl-Werkzeug / Dialog oder Wegweiser schließen |

## Voraussetzungen

- Windows 10/11, Python 3.10+ mit Paketen aus `requirements.txt` (`fastapi`, `uvicorn`, `pillow`, `pydantic`)
- `ffmpeg` im System-PATH
- Optional für Stufe B (KI): `install_ai_cpu.bat`

## Nutzung & Lizenzhinweis

**Kostenlos für den Amateurhandball weltweit** – ohne Gewährleistung/Haftung. Eine kostenpflichtige Weitergabe oder der Einbau in kommerzielle Produkte ist ohne ausdrückliche Erlaubnis untersagt.

Kontakt, Feedback & Feature-Anfragen: **Carlos Lucas** · `scrum@carloslucas.de` · [carloslucas.de](https://carloslucas.de) (vollständige Angaben im dreisprachigen Impressum in der App).
