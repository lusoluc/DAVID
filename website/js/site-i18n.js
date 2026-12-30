/**
 * DAVID 1.0 Website i18n Engine & 4-Language Content Dictionary
 * Languages: de (German), en (English), pt-PT (Andebol — FAP), pt-BR (Handebol — CBHb)
 *
 * Exposes window.DavidSiteI18n = {
 *   SUPPORTED, getLang, setLang, init, t, applyDom, getHandbookUrl, onChange, FAQ_CATEGORIES
 * }
 */
(function (global) {
  "use strict";

  const SUPPORTED = ["de", "en", "pt-PT", "pt-BR"];
  const STORAGE_KEY = "david_lang";

  const HANDBOOK_URLS = {
    de: "./docs/HANDBUCH.html",
    en: "./docs/HANDBUCH_en.html",
    "pt-PT": "./docs/HANDBUCH_pt-PT.html",
    "pt-BR": "./docs/HANDBUCH_pt-BR.html",
  };

  const OG_LOCALES = {
    de: "de_DE",
    en: "en_US",
    "pt-PT": "pt_PT",
    "pt-BR": "pt_BR",
  };

  const FAQ_CATEGORIES = {
    q1: "general",
    q2: "tech",
    q3: "general",
    q4: "mobile",
    q5: "mobile",
    q6: "mobile",
    q7: "mobile",
    q8: "mobile",
    q9: "general",
    q10: "general",
    q11: "general",
    q12: "tech",
    q13: "tech",
    q14: "tech",
    q15: "general",
    q16: "tech",
  };

  const MESSAGES = {
    de: {
      // --- Meta Titles & Descriptions ---
      "meta.title_home": "DAVID 1.0 — Handball-Videoanalyse kostenlos für Amateurvereine",
      "meta.title_features": "Funktionen — DAVID 1.0 Handball-Videoanalyse",
      "meta.title_download": "Download & Installation — DAVID 1.0",
      "meta.title_help": "Hilfe, Handbücher & Support — DAVID 1.0",
      "meta.title_faq": "Häufige Fragen (FAQ) — DAVID 1.0",
      "meta.title_imprint": "Impressum & Lizenz — DAVID 1.0",
      "meta.desc_home": "DAVID bringt kostenlose Profi-Handball-Videoanalyse mit Spielzug-Erkennung, Torwart-3×3-Wurfbildern, Offline-Kabinen-App, Live-Hallen-Tagger und Social-Media-Clips auf deinen normalen Vereins-Laptop.",
      "meta.desc_features": "Alle 8 Funktionsbereiche von DAVID: 2-Phasen-KI, Turbo-GIF, Playbook & 4-Punkt-Kalibrierung, Torwart-3×3-Wurfbild, Instagram 9:16 Studio, Saison-Statistiken, Offline-Kabinen-App, QR-Upload und System-Doktor.",
      "meta.desc_download": "DAVID kostenlos für Windows herunterladen oder die Offline-Kabinen-App und den Live-Hallen-Tagger direkt auf iPad & Smartphone öffnen.",
      "meta.desc_help": "Offizielle DAVID Handbücher in 4 Sprachen (DE, EN, PT-PT, PT-BR) mit 15 echten Screenshots, interaktiver Zeig-mir-Hilfe und 1-Klick AI-Debug-Paket.",
      "meta.desc_faq": "Antworten zu Kosten, NVIDIA-GPU, DSGVO, iPad-Kabinen-App, Offline-Betrieb in der Halle, QR-Handy-Upload, Live-Tagger, WhatsApp-Clips und mehr.",
      "meta.desc_imprint": "Impressum gemäß § 5 DDG, Nutzungsbedingungen für den Amateurhandball, Verbot kommerzieller Weitervermarktung, Datenschutz und Kontakt für Feedback & Sponsoring.",

      // --- Common ---
      "common.close": "Schließen",
      "common.zoom": "Vergrößern",
      "common.learn_more": "Mehr erfahren",
      "common.open_handbook": "Handbuch öffnen",
      "common.back_top": "Nach oben",

      // --- Navigation ---
      "nav.home": "Start",
      "nav.features": "Funktionen",
      "nav.download": "Download",
      "nav.help": "Hilfe",
      "nav.faq": "FAQ",
      "nav.imprint": "Impressum",
      "nav.open_app": "Kabinen-App",
      "nav.github": "GitHub",
      "nav.menu_toggle": "Menü öffnen oder schließen",
      "nav.lang_label": "Sprache wählen",

      // --- Footer ---
      "footer.mission": "Profi-Videoanalyse kostenlos für den Amateurhandball weltweit — 100 % lokal, datenschutzfreundlich und ohne teure Spezial-Hardware.",
      "footer.links_title": "Navigation",
      "footer.resources_title": "Ressourcen",
      "footer.legal_title": "Rechtliches & Kontakt",
      "footer.handbook": "Illustriertes Handbuch",
      "footer.live_tagger": "Live-Hallen-Tagger",
      "footer.report_bug": "Fehler melden (GitHub)",
      "footer.contact": "Kontakt per E-Mail",
      "footer.copyright": "© Carlos Lucas · DAVID 1.0 — Kostenlos für nicht-kommerzielle Handballvereine.",
      "footer.privacy_note": "Diese Website speichert keine Tracking-Cookies und lädt keine Nutzervideos hoch.",

      // --- Home Page ---
      "home.hero_badge": "Handball-Videoanalyse · Version 1.0 · 100 % Kostenlos",
      "home.hero_title": "Profi-Videoanalyse für jeden Amateurhandball-Verein.",
      "home.hero_subtitle": "DAVID bringt Spielzug-Erkennung, Torwart-Wurfbilder, Kabinen-App für iPad & Smartphone, Live-Hallen-Tagger und Social-Media-Clips auf deinen normalen Vereins-Laptop — komplett kostenlos und 100 % lokal.",
      "home.cta_download": "Für Windows herunterladen",
      "home.cta_all_devices": "Alle 4 Geräte-Pakete",
      "home.atmo_eyebrow": "Echte Hallen-Atmosphäre",
      "home.atmo_title": "Gebaut für den Moment, in dem das Spiel kippt",
      "home.atmo_1_tag": "01 · Sprungwurf & Angriff",
      "home.atmo_1_title": "Jede Kreuzung & jeder Abschluss im Griff",
      "home.atmo_1_desc": "Erkenne Laufwege, Sperren und Wurfentscheidungen schon beim ersten Durchlauf.",
      "home.atmo_1_alt": "Handball-Sprungwurf am 6-Meter-Kreis über einen Zweierblock",
      "home.atmo_2_tag": "02 · Torwart & 3×3-Wurfbild",
      "home.atmo_2_title": "Paraden lesen, bevor der Gegner wirft",
      "home.atmo_2_desc": "Kompakte 3×3-Torzonen zeigen auf einen Blick, wohin jeder Werfer bevorzugt zielt.",
      "home.atmo_2_alt": "Handball-Torwart in spektakulärer Parade im oberen Winkel",
      "home.atmo_3_tag": "03 · Seitenlinie & Halbzeit",
      "home.atmo_3_title": "Mit dem Daumen taggen, in der Pause liefern",
      "home.atmo_3_desc": "Live-Tagging direkt am Spielfeldrand und sofortige Heatmap auf dem Tablet in der Kabine.",
      "home.atmo_3_alt": "Co-Trainer am Spielfeldrand mit Smartphone beim Live-Tagging",
      "home.cta_app": "Web-App öffnen (Kabine)",
      "home.cta_features": "Alle Funktionen ansehen",
      "home.trust_free": "100 % Kostenlos",
      "home.trust_nogpu": "Keine GPU nötig",
      "home.trust_local": "100 % Lokal & DSGVO",
      "home.trust_langs": "4 Sprachen",
      "home.hero_img_alt": "DAVID 1.0 Hauptoberfläche mit Handball-Videoplayer, Zeitstrahl und Spielzug-Auswertung",
      "home.hero_img_caption": "DAVID 1.0 Studio — Video, Zeitstrahl, Spielzüge & Auswertung auf einen Blick",

      // Tactical Motion Hero Plays, Telemetry Strip & Before/After Vision
      "home.play_0": "1. Kreuzung & Sprungwurf",
      "home.play_1": "2. 6m-Kreis-Durchbruch",
      "home.play_2": "3. Rechtsaußen-Winkel",
      "home.tel_1_label": "Kosten für Amateurvereine",
      "home.tel_1_sub": "Kein Abo, kein Wasserzeichen",
      "home.tel_2_label": "Lokal auf deinem Gerät",
      "home.tel_2_sub": "DSGVO-konform, 0 Cloud-Upload",
      "home.tel_3_label": "Präzise Torzonen-Matrix",
      "home.tel_3_sub": "Paraden & Wurfquoten live",
      "home.tel_4_label": "Authentische Handball-Sprachen",
      "home.tel_4_sub": "DE · EN · PT-PT · PT-BR",
      "home.vision_eyebrow": "Taktik-Vision · Vorher / Nachher",
      "home.vision_title": "Vom schiefen Hallenvideo zur Broadcast-Analyse",
      "home.vision_desc": "Ziehe den Regler und vergleiche eine normale Tribünen-Aufnahme mit der 4-Punkt-Kalibrierung, 3×3-Torzonen und Laufwegen in DAVID.",
      "home.vision_before": "Rohvideo (Tribüne)",
      "home.vision_after": "DAVID Taktik-Vision",
      "home.vision_hint": "Ziehen oder Pfeiltasten nutzen",
      "home.vision_meta_1": "4-Punkt-Homografie ohne KI",
      "home.vision_meta_2": "3×3-Torraster & Wurfwinkel",
      "home.vision_meta_3": "Läuft auf jedem Laptop",

      // DAVID Acronym (English across all languages: Dynamic Assessment, Video, Insights & Data)
      "home.acronym_title": "Wofür steht D · A · V · I · D?",
      "home.acronym_d1_letter": "D",
      "home.acronym_d1_word": "Dynamic",
      "home.acronym_d1_desc": "Schnelle, dynamische Spielanalyse direkt auf Laptop, Tablet oder Handy.",
      "home.acronym_a_letter": "A",
      "home.acronym_a_word": "Assessment",
      "home.acronym_a_desc": "Spielzüge, Abwehr, Torwart-Wurfbilder & On/Off-Statistiken.",
      "home.acronym_v_letter": "V",
      "home.acronym_v_word": "Video",
      "home.acronym_v_desc": "Präzise Szenen-Clips, Taktik-Zeichnungen & 9:16-Reels.",
      "home.acronym_i_letter": "I",
      "home.acronym_i_word": "Insights",
      "home.acronym_i_desc": "Klares Feedback in der Halbzeit, Kabine und per WhatsApp.",
      "home.acronym_d2_letter": "D",
      "home.acronym_d2_word": "Data",
      "home.acronym_d2_desc": "Wurfquoten, Paraden & Saison-Trends — 100 % lokal gespeichert.",

      // David vs. Goliath Story
      "home.story_badge": "Die Idee hinter DAVID",
      "home.story_title": "David gegen Goliath — Profi-Werkzeuge für die Halle von nebenan",
      "home.story_text": "Bundesliga-Clubs geben tausende Euro im Jahr für Videoanalyse-Abos und Kamerasysteme aus. Amateur- und Jugendvereine stehen mit Stativ, Handy-Video und viel Herzblut in der Halle. Genau für sie wurde DAVID gebaut: Kostenlose Profi-Videoanalyse ohne Abo, ohne Cloud-Zwang und ohne teure Grafikkarte.",

      // Role Showcase
      "home.roles_badge": "Für das ganze Team gebaut",
      "home.roles_title": "Ein Werkzeug — vier Perspektiven rund ums Spiel",
      "home.roles_subtitle": "Wähle deine Rolle und sieh, wie DAVID deinen Handball-Alltag sofort leichter macht:",

      "home.role_coach_tab": "Trainer & Co-Trainer",
      "home.role_coach_title": "Schneller analysieren, klarer coachen",
      "home.role_coach_tagline": "Von der Spielaufnahme bis zur fertigen Kabinen-Besprechung in wenigen Minuten.",
      "home.role_coach_b1": "Spielzüge und 4-Punkt-Kalibrierung funktionieren sogar komplett ohne KI und bei schiefer Hallenkamera.",
      "home.role_coach_b2": "Szenen mit Pfeilen, Zonen und Sprachnotizen markieren und als Offline-Kabinenpaket aufs iPad exportieren.",
      "home.role_coach_b3": "On/Off-Plus/Minus, Wurfquoten nach Position (LA, RL, RM, RR, RA, KM) und Saison-Statistiken auf Knopfdruck.",
      "home.role_coach_b4": "Kader, Trikotnummern und Playbook per .davidteam-Datei sekundenschnell mit dem Co-Trainer teilen.",

      "home.role_gk_tab": "Torwart & TW-Trainer",
      "home.role_gk_title": "Jede Ecke lesen, jede Parade vorbereiten",
      "home.role_gk_tagline": "Vom Live-3×3-Wurfbild in der Halbzeit bis zum Gegner-Scouting vor dem Anpfiff.",
      "home.role_gk_b1": "Interaktives 3×3-Torwart-Wurfbild mit Treffer- und Paradenquote je Zone (oben, Mitte, unten).",
      "home.role_gk_b2": "Live-Halbzeit-Heatmap direkt auf dem Tablet oder Handy am Spielfeldrand erfassen — ohne Laptop.",
      "home.role_gk_b3": "Alle Würfe eines bestimmten gegnerischen Werfers (z. B. #9 Rückraum Links) mit einem Klick filtern.",
      "home.role_gk_b4": "Kompakte Video-Szenen der Lieblings-Wurfecken als WhatsApp-Clip direkt aufs Handy des Torwarts senden.",

      "home.role_parent_tab": "Eltern & Jugend",
      "home.role_parent_title": "Einfach filmen, sicher auswerten, positiv fördern",
      "home.role_parent_tagline": "Kein Technik-Stress am Spielfeldrand — und 100 % Datenschutz für Jugendteams.",
      "home.role_parent_b1": "Handy-Video kabellos per QR-Code im Vereins-WLAN direkt an den Trainer-Laptop senden — ohne Kabel oder USB-Stick.",
      "home.role_parent_b2": "Alle Videos bleiben zu 100 % lokal auf dem Vereins-PC — kein Cloud-Upload, volle DSGVO-Kontrolle.",
      "home.role_parent_b3": "Motivierende Kurz-Clips (< 12 MB) mit positivem Trainer-Feedback direkt per WhatsApp an Jugendspieler.",
      "home.role_parent_b4": "Intuitive 4-sprachige Oberfläche und interaktive Hilfe mit „Zeig mir“-Führung für schnellen Einstieg.",

      "home.role_insta_tab": "Social Media & Verein",
      "home.role_insta_title": "Spieltags-Highlights in Minuten statt Stunden",
      "home.role_insta_tagline": "Aus dem normalen Spielvideo werden sofort hochkante Reels, Stories und Vereins-Clips.",
      "home.role_insta_b1": "Integriertes Instagram-9:16-Studio mit automatischem Ausschnitt, Spielstand-Balken und Vereinsfarben.",
      "home.role_insta_b2": "Best-of-Tore, Paraden und Tempogegenstöße direkt aus den gesetzten Tags zu einem Highlight-Reel bündeln.",
      "home.role_insta_b3": "Export in optimaler Größe für Instagram Reels, TikTok, YouTube Shorts und die Mannschafts-WhatsApp-Gruppe.",
      "home.role_insta_b4": "Ideal für Sponsoren-Präsentation, Spieltagsberichte und Nachwuchsgewinnung im Verein.",

      // 6 Highlight Cards
      "home.highlights_badge": "Highlights",
      "home.highlights_title": "Alles drin, was ein Handballteam wirklich braucht",
      "home.highlights_subtitle": "Entwickelt aus der echten Hallenpraxis — ohne Ballast, ohne Abo-Fallen.",

      "home.hl_ai_title": "2-Phasen-KI & Turbo-GIF",
      "home.hl_ai_desc": "Optional zuschaltbare KI-Unterstützung plus pfeilschnelle Vorschau mit roter Spieler-Markierung — ganz ohne NVIDIA-Grafikkarte.",
      "home.hl_playbook_title": "Playbook & 4-Punkt-Kalibrierung",
      "home.hl_playbook_desc": "Zeichne Laufwege und Spielzüge perspektivisch exakt aufs Feld — auch bei schräger Tribünenkamera und ganz ohne KI.",
      "home.hl_kabine_title": "Kabinen-App (iPad & Handy)",
      "home.hl_kabine_desc": "Besprich Szenen im Stehen in der Kabine: Wisch-Steuerung, Taktik-Zeichnen und 100 % Offline-PWA ohne Hallen-WLAN.",
      "home.hl_livetag_title": "Live-Hallen-Tagger",
      "home.hl_livetag_desc": "Tore, Paraden, Gegenstöße und Torwart-3×3-Heatmap live während des Spiels antippen und später sekundengenau mit dem Video synchronisieren.",
      "home.hl_stats_title": "Saison- & On/Off-Statistiken",
      "home.hl_stats_desc": "Wurfquoten, Torwartquoten, technische Fehler, Plus/Minus und Spielberichte über die gesamte Saison auswerten und exportieren.",
      "home.hl_team_title": "QR-Handy-Upload & .davidteam",
      "home.hl_team_desc": "Videos kabellos vom Smartphone auf den PC laden und komplette Mannschafts-Kader sowie Spielzüge als eine Datei teilen.",
      "home.highlights_cta": "Alle 8 Funktionsbereiche im Detail →",

      // 4 Screenshot Showcase
      "home.gallery_badge": "Einblicke",
      "home.gallery_title": "So sieht DAVID 1.0 in der Praxis aus",
      "home.gallery_subtitle": "Klicke auf einen Screenshot, um jedes Detail in voller Größe anzusehen.",
      "home.shot1_title": "Analyse-Studio & Zeitstrahl",
      "home.shot1_caption": "Videoplayer, Schnell-Tags, Spielstand und Szenenliste auf einen Blick.",
      "home.shot1_alt": "Screenshot des DAVID 1.0 Haupt-Studios mit Videoplayer und Tagging-Leiste",
      "home.shot2_title": "Playbook & 4-Punkt-Kalibrierung",
      "home.shot2_caption": "Exakte Spielfeld-Perspektive für Laufwege und Spielzug-Erkennung — selbst ohne KI.",
      "home.shot2_alt": "Screenshot der 4-Punkt-Spielfeldkalibrierung und Taktik-Ansicht in DAVID 1.0",
      "home.shot3_title": "Live-Tagger & Torwart-Heatmap",
      "home.shot3_caption": "3×3-Wurfbild und Live-Events direkt am Spielfeldrand für die Halbzeitansprache.",
      "home.shot3_alt": "Screenshot des Live-Hallen-Taggers mit 3x3-Torwart-Heatmap",
      "home.shot4_title": "Kabinen-App auf Tablet & Handy",
      "home.shot4_caption": "Offline-fähige Präsentation für die Mannschaftsbesprechung in der Kabine.",
      "home.shot4_alt": "Screenshot der DAVID Kabinen-App auf einem Tablet",

      // Final Sponsoring / Feedback Banner
      "home.cta_banner_badge": "Von Handballern für Handballer",
      "home.cta_banner_title": "Bereit für deine nächste Spielanalyse — oder hast du Ideen für DAVID?",
      "home.cta_banner_text": "DAVID bleibt für den Amateurhandball dauerhaft kostenlos. Feedback, Feature-Wünsche, Übersetzungstipps und Vereins-Sponsoring sind jederzeit herzlich willkommen!",
      "home.cta_banner_btn_download": "Jetzt kostenlos starten",
      "home.cta_banner_btn_feedback": "Feedback & Sponsoring",
      "home.cta_banner_btn_github": "Projekt auf GitHub",

      // --- Features Page ---
      "features.badge": "Alle Funktionen im Detail",
      "features.title": "Acht Werkzeuge, die deinen Handball-Alltag verändern",
      "features.intro": "Von der ersten Kameraaufnahme bis zur Halbzeit-Heatmap, Saison-Statistik und dem Instagram-Reel: Jede Funktion in DAVID 1.0 ist auf Geschwindigkeit in echten Amateurvereinen optimiert.",

      "features.f1_badge": "01 · KI & Geschwindigkeit",
      "features.f1_title": "2-Phasen-KI & Turbo-GIF-Vorschau mit roter Box",
      "features.f1_lead": "Du brauchst keinen Gaming-PC: DAVID arbeitet wahlweise komplett ohne KI oder mit ressourcenschonender 2-Phasen-KI auf normaler CPU.",
      "features.f1_b1": "Phase 1 findet blitzschnell relevante Spielszenen; Phase 2 vertieft nur dort, wo du es wirklich willst.",
      "features.f1_b2": "Turbo-GIF-Vorschau zeigt Schützen und markierte Spieler sofort mit klarer roter Box im Schnell-Durchlauf.",
      "features.f1_b3": "Läuft stabil auf jedem modernen Windows-Laptop — keine NVIDIA-Grafikkarte zwingend erforderlich.",
      "features.f1_b4": "Manuelles Schnell-Tagging per Tastaturkürzel bleibt jederzeit die schnellste Alternative.",
      "features.f1_img_alt": "DAVID 1.0 KI-Analyse und Turbo-Vorschau mit Spieler-Markierung",
      "features.f1_img_caption": "2-Phasen-KI & Turbo-GIF mit klarer roter Spieler-Markierung",

      "features.f2_badge": "02 · Taktik & Perspektive",
      "features.f2_title": "Playbook & 4-Punkt-Kalibrierung — auch ohne KI",
      "features.f2_lead": "In fast jeder Sporthalle steht die Kamera leicht schräg auf der Tribüne. Mit 4 Klicks auf die Feldlinien rechnet DAVID die echte Perspektive heraus.",
      "features.f2_b1": "4-Punkt-Homografie kalibriert jedes Spielfeld in 15 Sekunden — unabhängig vom Kamerawinkel.",
      "features.f2_b2": "Eigenes Vereins-Playbook anlegen: Übergänge, Kreuzungen, Sperre/Absetzen und 7-gegen-6-Konzepte.",
      "features.f2_b3": "Szenen direkt im Video mit Laufwegen, Passlinien, Sperren und Zonen-Markierungen versehen.",
      "features.f2_b4": "Funktioniert zu 100 % lokal und komplett ohne KI-Paket.",
      "features.f2_img_alt": "DAVID Playbook und 4-Punkt-Kalibrierung auf einem Handballfeld",
      "features.f2_img_caption": "Präzise 4-Punkt-Kalibrierung und eigenes Vereins-Playbook",

      "features.f3_badge": "03 · Torwart-Analyse",
      "features.f3_title": "Torwart-3×3-Wurfbild & Live-Halbzeit-Heatmap",
      "features.f3_lead": "Erkenne in Sekunden, wohin der gegnerische Rückraum wirft — schon in der Halbzeitpause, nicht erst drei Tage später.",
      "features.f3_b1": "Klassisches 3×3-Torraster mit Treffern, Paraden und Fehlwürfen inkl. Prozentwerten je Ecke.",
      "features.f3_b2": "Filtere nach Werfer-Nummer, Position (LA, RL, RM, RR, RA, KM, 7m, TGS) oder Halbzeit.",
      "features.f3_b3": "Live-Halbzeit-Heatmap direkt im Browser auf Tablet oder Smartphone erfassen.",
      "features.f3_b4": "Wurfbilder als klare Übersicht für Kabine, Torwart-Besprechung und Gegner-Scouting exportieren.",
      "features.f3_img_alt": "Torwart 3x3 Wurfbild und Live-Halbzeit-Heatmap in DAVID 1.0",
      "features.f3_img_caption": "3×3-Torwart-Wurfbild und Live-Heatmap für die Halbzeitpause",

      "features.f4_badge": "04 · Clips & Kommunikation",
      "features.f4_title": "Instagram 9:16 Studio & WhatsApp-Feedback-Clips",
      "features.f4_lead": "Bring deine Analyse direkt aufs Handy der Spieler — und zeig deinen Verein im besten Licht auf Social Media.",
      "features.f4_b1": "WhatsApp-Feedback-Clip komprimiert Szenen automatisch unter 12 MB für sekundenschnellen Versand im Teamchat.",
      "features.f4_b2": "Instagram-9:16-Studio erstellt Hochformat-Reels mit dynamischem Ausschnitt, Fokus-Tracking und Einblendungen.",
      "features.f4_b3": "Einzel-Feedback für Jugendspieler oder Torhüter inkl. gezeichneter Taktik-Standbilder.",
      "features.f4_b4": "Highlight-Playlists aus Toren, Paraden und Tempogegenstößen mit wenigen Klicks zusammenstellen.",
      "features.f4_img_alt": "Instagram 9:16 Clip-Studio und Export-Ansicht in DAVID 1.0",
      "features.f4_img_caption": "9:16-Social-Studio & kompakte WhatsApp-Feedback-Clips (< 12 MB)",

      "features.f5_badge": "05 · Zahlen & Entwicklung",
      "features.f5_title": "Saison-Statistiken, Spielberichte & On/Off-Werte",
      "features.f5_lead": "Bauchgefühl trifft Fakten: Verfolge die Entwicklung deines Teams über die gesamte Saison hinweg.",
      "features.f5_b1": "Automatische Auswertung von Toren, Fehlwürfen, Wurfquote, Paraden, Torwartquote, technischen Fehlern und 2-Minuten-Strafen.",
      "features.f5_b2": "On/Off-Plus/Minus zeigt, welche Aufstellungen und Abwehrformationen wirklich funktionieren.",
      "features.f5_b3": "Unterstützt wechselnde Trikotnummern und Gastspieler sauber pro Spieltag.",
      "features.f5_b4": "Übersichtlicher Spielbericht- und Saison-Export für Trainerteam und Mannschaft.",
      "features.f5_img_alt": "Saison-Statistiken und On/Off-Auswertung in DAVID 1.0",
      "features.f5_img_caption": "Saison-Trends, Wurfquoten & On/Off-Analyse auf einen Blick",

      "features.f6_badge": "06 · Mobil in der Halle",
      "features.f6_title": "Kabinen-App (iPad/Android) & Live-Hallen-Tagger",
      "features.f6_lead": "In vielen Sporthallen gibt es kein WLAN und keinen Mobilfunkempfang. Genau dafür ist DAVIDs Offline-PWA gemacht.",
      "features.f6_b1": "Kabinen-App einmal über den Browser zum Home-Bildschirm hinzufügen — danach komplett offline nutzbar.",
      "features.f6_b2": "Wischgesten für Smartphone & Tablet, Zeitlupe und direktes Malen auf dem Standbild in der Kabine.",
      "features.f6_b3": "Live-Hallen-Tagger mit Stoppuhr für Tore, Paraden, Tempogegenstöße und Torwart-3×3-Würfe.",
      "features.f6_b4": "Exportierte .davidtags-Datei am PC per 1-Klick-Anpfiff-Abgleich exakt aufs Spielvideo legen.",
      "features.f6_img_alt": "DAVID Kabinen-App und Live-Hallen-Tagger auf dem Tablet",
      "features.f6_img_caption": "100 % Offline-Kabinen-App & Live-Hallen-Tagger für iPad und Android",

      "features.f7_badge": "07 · Teamwork & Import",
      "features.f7_title": "Kabelloser QR-Handy-Upload & .davidteam-Austausch",
      "features.f7_lead": "Nie wieder Adapter suchen oder Kader doppelt abtippen: DAVID verbindet Handy, Trainer und Co-Trainer nahtlos.",
      "features.f7_b1": "QR-Code am PC anzeigen, mit dem Smartphone scannen und das Spielvideo direkt im lokalen WLAN hochladen.",
      "features.f7_b2": "Funktioniert ohne App-Installation auf iOS und Android — direkt über die Kamera und den Browser.",
      "features.f7_b3": "Kompletten Kader, Positionen, Spielzüge und Einstellungen als eine .davidteam-Datei exportieren.",
      "features.f7_b4": "Co-Trainer oder Jugendtrainer importieren die Datei mit einem Klick und sind sofort startklar.",
      "features.f7_img_alt": "Kabelloser QR-Code Handy-Upload Dialog in DAVID 1.0",
      "features.f7_img_caption": "QR-Code scannen und Spielvideos kabellos im WLAN übertragen",

      "features.f8_badge": "08 · Zuverlässigkeit & Support",
      "features.f8_title": "60-Sek.-Assistent, System-Doktor, Auto-Backups & 1-Klick-Debug",
      "features.f8_lead": "Technik soll helfen, nicht nerven. DAVID schützt deine Arbeit automatisch und hilft dir sofort, wenn mal etwas klemmt.",
      "features.f8_b1": "60-Sekunden-Einrichtungsassistent führt beim ersten Start entspannt durch Sprache, Team und erste Schritte.",
      "features.f8_b2": "Eingebauter System-Doktor prüft FFmpeg, Speicherplatz, Datenbank und lokale Dienste auf Knopfdruck.",
      "features.f8_b3": "Automatische 7-Tage-Backups sichern deine Datenbank im Hintergrund vor versehentlichem Löschen.",
      "features.f8_b4": "1-Klick „Problem melden“ erstellt ein datenschutzgeprüftes AI-Fix-Ready Debug-Paket (ohne Videos!) für rasche Hilfe.",
      "features.f8_img_alt": "DAVID 1.0 Problem melden Dialog mit AI-Fix-Ready Debug-Paket",
      "features.f8_img_caption": "1-Klick Problem melden, System-Doktor & 7-Tage-Auto-Backups",

      "features.cta_title": "Überzeugt? In 5 Minuten läuft DAVID auf deinem Laptop.",
      "features.cta_text": "Lade DAVID kostenlos herunter oder probiere die Kabinen-App direkt im Browser aus.",
      "features.cta_download": "Zum Download & Setup",
      "features.cta_help": "Handbücher ansehen",

      // --- Download Page ---
      "download.badge": "Download & Schnellstart",
      "download.title": "DAVID 1.0 herunterladen & loslegen",
      "download.intro": "Vollversion für deinen Windows-Laptop plus sofort startbare Web-App (Offline-PWA) für iPad, Android-Tablet und Smartphone — dauerhaft kostenlos für den Amateurhandball.",

      "download.win_badge": "Desktop-Studio · Empfohlen für Analyse & Schnitt",
      "download.win_title": "DAVID 1.0 für Windows PC",
      "download.win_desc": "Das komplette Analyse-Studio läuft lokal auf deinem Rechner. Deine Videos verlassen niemals deinen PC — kein Account, keine Cloud, keine laufenden Kosten.",
      "download.win_btn_github": "Auf GitHub ansehen & Releases",
      "download.win_btn_zip": "Aktuelles ZIP herunterladen",
      "download.win_req_title": "Systemvoraussetzungen",
      "download.win_req_os": "Windows 10 oder Windows 11 (64-Bit)",
      "download.win_req_py": "Python 3.10 oder neuer (kostenlos von python.org)",
      "download.win_req_ffmpeg": "FFmpeg für schnellen Videoschnitt (im Handbuch Schritt für Schritt erklärt)",
      "download.win_req_gpu": "Keine NVIDIA-Grafikkarte nötig — läuft flüssig auf normalen Vereins-Laptops!",
      "download.win_note": "Tipp: Entpacke DAVID am besten in einen kurzen Pfad ohne Sonderzeichen, z. B. C:\\DAVID.",

      "download.steps_title": "In 3 einfachen Schritten startklar",
      "download.steps_subtitle": "Keine komplizierte Server-Konfiguration — einfach entpacken, starten und loslegen.",
      "download.step1_title": "1. Entpacken & Pakete installieren",
      "download.step1_desc": "ZIP-Datei von GitHub entpacken, Terminal im DAVID-Ordner öffnen und einmalig die Basis-Pakete installieren:",
      "download.step1_cmd": "pip install -r requirements.txt",
      "download.step2_title": "2. Mit Doppelklick starten",
      "download.step2_desc": "Starte start.bat für die lokale Nutzung am Laptop — oder start_lan.bat, wenn du Videos kabellos vom Handy (QR-Code) hochladen oder das Tablet im WLAN verbinden möchtest.",
      "download.step2_cmd": "start.bat   (oder start_lan.bat für WLAN / QR-Upload)",
      "download.step3_title": "3. 60-Sekunden-Assistent & optional KI-Stufe B",
      "download.step3_desc": "Dein Browser öffnet DAVID automatisch. Der 60-Sekunden-Assistent richtet Team & Sprache ein. Optional kannst du später jederzeit die KI-Stufe B nachinstallieren.",
      "download.step3_cmd": "http://127.0.0.1:8765",

      "download.pwa_badge": "Mobil & Offline-PWA · Sofort ohne Installation nutzbar",
      "download.pwa_title": "Kabinen-App & Live-Hallen-Tagger (iPad & Smartphone)",
      "download.pwa_desc": "Öffne die Web-App direkt auf deinem Tablet oder Handy und lege sie einmalig auf den Home-Bildschirm. Danach funktioniert sie auch im tiefsten Hallenkeller komplett ohne Internet!",
      "download.pwa_btn_app": "Kabinen-App öffnen",
      "download.pwa_btn_tagger": "Live-Hallen-Tagger öffnen",
      "download.pwa_ios_title": "iPhone & iPad (Safari)",
      "download.pwa_ios_steps": "Link oben in Safari öffnen → auf das Teilen-Symbol tippen → „Zum Home-Bildschirm“ wählen → „Hinzufügen“.",
      "download.pwa_android_title": "Android (Chrome / Edge)",
      "download.pwa_android_steps": "Link oben in Chrome öffnen → Menü (⋮) antippen → „App installieren“ oder „Zum Startbildschirm hinzufügen“ wählen.",
      "download.pwa_offline_note": "Deine gewählte Sprache wird automatisch aus dieser Website in die Kabinen-App übernommen.",

      "download.team_badge": "Für Trainerteams",
      "download.team_title": "Co-Trainer Schnellstart mit .davidteam",
      "download.team_desc": "Du arbeitest im Trainerteam? Nur eine Person muss Kader, Trikotnummern und Spielzüge anlegen — alle anderen importieren sie in 5 Sekunden.",
      "download.team_b1": "Im DAVID-Studio unter Team → „Team exportieren (.davidteam)“ klicken.",
      "download.team_b2": "Die kleine Datei per WhatsApp, E-Mail oder USB an den Co-Trainer senden.",
      "download.team_b3": "Der Co-Trainer importiert die Datei im Assistenten oder Team-Menü — fertig!",

      // Smart device-detected downloads & 4 pre-configured packages
      "download.smart_eyebrow": "Automatisch für dein Gerät erkannt",
      "download.smart_switch_label": "Anderes Gerät wählen:",
      "download.smart_pill_windows": "Windows PC",
      "download.smart_pill_mac": "Mac",
      "download.smart_pill_tablet": "iPad / Tablet",
      "download.smart_pill_phone": "iPhone / Handy",

      "download.smart_win_badge": "Voll-Studio · 1-Klick-Installation ohne Admin-Rechte",
      "download.smart_win_title": "DAVID 1.0 für Windows herunterladen",
      "download.smart_win_desc": "Einfach herunterladen, doppelt anklicken und auf „Installieren“ drücken. Python, FFmpeg und das Desktop-Symbol werden vollautomatisch eingerichtet!",
      "download.smart_win_btn": "DAVID-Setup.exe herunterladen (~140 KB)",
      "download.smart_win_btn_offline": "Offline-Komplettpaket (GitHub Releases)",
      "download.smart_win_s1": "1. Datei starten",
      "download.smart_win_s2": "2. „Installieren“ klicken",
      "download.smart_win_s3": "3. Fertig — loslegen!",
      "download.smart_win_shield_title": "Falls Windows beim ersten Mal blau nachfragt (SmartScreen):",
      "download.smart_win_shield_desc": "Das ist bei neuen kostenlosen Vereinsprogrammen ohne teures Hersteller-Zertifikat normal. Einfach auf „Weitere Informationen“ und dann auf „Trotzdem ausführen“ klicken.",

      "download.smart_mac_badge": "Voll-Studio · Apple Silicon & Intel",
      "download.smart_mac_title": "DAVID 1.0 für Mac herunterladen",
      "download.smart_mac_desc": "Einmal doppelt anklicken: Der Installer richtet DAVID in deinen Programme-Ordner ein (DAVID 1.0.app) und prüft Python & FFmpeg automatisch.",
      "download.smart_mac_btn": "DAVID für Mac herunterladen",
      "download.smart_mac_btn_dmg": "macOS .dmg (GitHub Releases)",
      "download.smart_mac_tip": "Hinweis beim ersten Start: Rechtsklick auf die Datei → „Öffnen“ wählen, falls macOS nachfragt.",

      "download.smart_ipad_badge": "Tablet-Paket · Vorkonfiguriert für die Kabine",
      "download.smart_ipad_title": "DAVID Kabine fürs iPad",
      "download.smart_ipad_desc": "Perfekt für die Halbzeit-Besprechung im Querformat: große Zeichen-Tools für den Finger, Szenen-Clips und komplett offline nutzbar.",
      "download.smart_ipad_btn": "DAVID Kabine öffnen",
      "download.smart_ipad_step1": "1. Tippe oben rechts in Safari auf das Teilen-Symbol (Quadrat mit Pfeil).",
      "download.smart_ipad_step2": "2. Wähle „Zum Home-Bildschirm“ → „Hinzufügen“. Fertig!",

      "download.smart_android_tablet_badge": "Tablet-Paket · Vorkonfiguriert für die Kabine",
      "download.smart_android_tablet_title": "DAVID Kabine fürs Android-Tablet",
      "download.smart_android_tablet_desc": "Große Finger-Bedienung für Taktik & Halbzeit-Video — mit einem Tipp als eigene App auf dem Startbildschirm (100 % offline).",
      "download.smart_android_tablet_btn": "App jetzt installieren",
      "download.smart_android_tablet_open": "DAVID Kabine öffnen",
      "download.smart_android_tablet_tip": "Falls kein Dialog erscheint: Menü (⋮) → „App installieren“ antippen.",

      "download.smart_iphone_badge": "Handy-Paket · Einhand-Bedienung in der Halle",
      "download.smart_iphone_title": "DAVID Halle fürs iPhone",
      "download.smart_iphone_desc": "Sofort startklar am Spielfeldrand: große Daumen-Buttons für Tore, Paraden & 3×3-Wurfecken, plus Halbzeit-Heatmap — 100 % offline!",
      "download.smart_iphone_btn": "DAVID Halle öffnen",
      "download.smart_iphone_step1": "1. Tippe unten in Safari auf das Teilen-Symbol (Quadrat mit Pfeil).",
      "download.smart_iphone_step2": "2. Wähle „Zum Home-Bildschirm“ → „Hinzufügen“. Fertig!",

      "download.smart_android_phone_badge": "Handy-Paket · Einhand-Bedienung in der Halle",
      "download.smart_android_phone_title": "DAVID Halle fürs Android-Handy",
      "download.smart_android_phone_desc": "Optimiert für den Daumen in der Halle: Live-Tagging, Torwart-Wurfbild und QR-Video-Upload — komplett ohne Internet nutzbar.",
      "download.smart_android_phone_btn": "App jetzt installieren",
      "download.smart_android_phone_open": "DAVID Halle öffnen",
      "download.smart_android_phone_tip": "Falls kein Dialog erscheint: Menü (⋮) → „App installieren“ antippen.",

      "download.pkgs_title": "Vier abgestimmte Pakete — für jedes Gerät genau das Richtige",
      "download.pkgs_subtitle": "Schicke deinem Co-Trainer, Torwart-Trainer oder den Eltern einfach das passende Paket.",
      "download.pkg_win_title": "Windows PC (Voll-Studio)",
      "download.pkg_win_desc": "DAVID-Setup.exe mit automatischem Python & FFmpeg, Videoschnitt, 3×3-Wurfbild, Playbook & Reels.",
      "download.pkg_mac_title": "Mac (Voll-Studio)",
      "download.pkg_mac_desc": "1-Klick-Installer legt DAVID 1.0.app direkt im Programme-Ordner an — inklusive Offline-DMG auf GitHub.",
      "download.pkg_tablet_title": "Tablet / iPad — DAVID Kabine",
      "download.pkg_tablet_desc": "Querformat-App mit eigenem Symbol für Taktik-Zeichnungen & Halbzeit-Clips im Flugmodus.",
      "download.pkg_phone_title": "Handy / iPhone — DAVID Halle",
      "download.pkg_phone_desc": "Hochformat-App für den Live-Hallen-Tagger am Spielfeldrand & schnelles Teilen.",
      "download.pkg_open": "Auswählen",

      "download.expert_summary": "Für Profis & IT-Fans: Manuelle ZIP-Installation, Quellcode & optionale KI-Stufe B",

      // --- Help Page ---
      "help.badge": "Hilfe, Handbücher & Support",
      "help.title": "Schnell einsteigen, nachschlagen oder Hilfe holen",
      "help.intro": "Ob erster Start, tiefgehende Taktik-Frage oder unerwarteter Fehler: Hier findest du unsere illustrierten Handbücher in 4 Sprachen und den direkten Draht zum Entwickler.",

      "help.handbooks_badge": "Illustrierte Dokumentation · 15 echte Screenshots",
      "help.handbooks_title": "Offizielle DAVID-Handbücher in 4 Sprachen",
      "help.handbooks_desc": "Jedes Handbuch enthält bebilderte Schritt-für-Schritt-Anleitungen, echte Handball-Fachbegriffe deiner Region und ein praktisches A–Z-Glossar.",
      "help.hb_de_title": "Handbuch Deutsch (DE)",
      "help.hb_de_desc": "Vollständiges deutsches Handbuch mit allen 15 Screenshots & Praxis-Workflows.",
      "help.hb_en_title": "Handbook English (EN)",
      "help.hb_en_desc": "Complete English manual covering studio analysis, playbook, goalkeeper charts & PWA.",
      "help.hb_pt_pt_title": "Manual Português (PT-PT)",
      "help.hb_pt_pt_desc": "Europäisches Portugiesisch mit authentischer Andebol-Fachsprache (FAP).",
      "help.hb_pt_br_title": "Manual Português (PT-BR)",
      "help.hb_pt_br_desc": "Brasilianisches Portugiesisch mit authentischer Handebol-Fachsprache (CBHb).",
      "help.hb_open_current": "Handbuch in meiner Sprache öffnen",
      "help.hb_pdf_tip": "PDF-Tipp: Im geöffneten Handbuch einfach Strg+P (oder Cmd+P) drücken und „Als PDF speichern“ wählen — ideal zum Ausdrucken für die Trainermappe!",

      "help.walkthrough_badge": "Direkt in DAVID eingebaut",
      "help.walkthrough_title": "Interaktive „Zeig mir“-Hilfe direkt in der App",
      "help.walkthrough_desc": "Du musst nicht einmal das Handbuch durchblättern: Klicke in DAVID oben rechts auf „Hilfe“ und starte zu jedem Thema den interaktiven „Zeig mir“-Rundgang.",
      "help.walkthrough_b1": "Markiert den genauen Button direkt auf deinem Bildschirm und führt Schritt für Schritt ans Ziel.",
      "help.walkthrough_b2": "Durchsuchbares A–Z-Lexikon und Fehlerbehebung (Troubleshooting) in allen 4 Sprachen eingebaut.",
      "help.walkthrough_b3": "Jederzeit offline verfügbar — auch ohne Internetverbindung in der Halle.",

      "help.quickstart_title": "Dein erster Spieltag in 4 Schritten",
      "help.quickstart_subtitle": "So kommst du vom fertigen Spielvideo zur ersten Kabinenbesprechung:",
      "help.qs1_title": "1. Spielvideo laden",
      "help.qs1_desc": "Video per Datei-Auswahl öffnen oder kabellos per QR-Code direkt vom Smartphone übertragen.",
      "help.qs2_title": "2. Szenen & Würfe taggen",
      "help.qs2_desc": "Tore, Paraden, Gegenstöße, Spielzüge oder eine Live-Datei (.davidtags) in Minuten markieren.",
      "help.qs3_title": "3. Auswerten & Zeichnen",
      "help.qs3_desc": "Torwart-3×3-Wurfbild prüfen, Taktik-Pfeile einzeichnen und die wichtigsten 8–12 Szenen auswählen.",
      "help.qs4_title": "4. Teilen & Besprechen",
      "help.qs4_desc": "Als Kabinenpaket fürs iPad exportieren oder gezielte WhatsApp-Feedback-Clips (< 12 MB) senden.",

      "help.support_badge": "Support & Fehler melden",
      "help.support_title": "Etwas klappt nicht? Mit 1 Klick melden — wir helfen schnell!",
      "help.support_desc": "In DAVID ist eine spezielle „Problem melden“-Funktion integriert. Sie sammelt automatisch alle technischen Diagnosedaten in einem AI-Fix-Ready Debug-Paket, damit Fehler blitzschnell gefunden und behoben werden können.",
      "help.bug_howto_title": "So funktioniert das 1-Klick-Debug-Paket",
      "help.bug_howto_desc": "Klicke in DAVID auf „Hilfe → Problem melden“, wähle kurz das Symptom, kopiere den Bericht mit einem Klick oder lade die ZIP-Diagnose herunter und schicke sie per E-Mail oder als GitHub Issue.",
      "help.bug_privacy_title": "Datenschutz-Garantie",
      "help.bug_privacy_desc": "Das Debug-Paket enthält niemals deine Videos, Spielerfotos oder privaten Spielernamen — nur anonymisierte System-, Log- und Fehlerdaten.",
      "help.bug_btn_email": "E-Mail senden (scrum@carloslucas.de)",
      "help.bug_btn_github": "GitHub Issue öffnen",
      "help.bug_btn_faq": "Häufige Fragen (FAQ) prüfen",
      "help.bug_img_alt": "Screenshot des Problem-melden-Dialogs in DAVID 1.0",
      "help.bug_img_caption": "1-Klick „Problem melden“ mit Datenschutz-Garantie & AI-Fix-Ready Paket",

      // --- FAQ Page ---
      "faq.badge": "Häufige Fragen",
      "faq.title": "Antworten rund um DAVID 1.0",
      "faq.intro": "Alles Wichtige zu Kosten, Hardware, Datenschutz, iPad-Nutzung, Hallen-WLAN und Video-Workflows. Nutze die Suche oder die Themen-Filter:",
      "faq.search_placeholder": "Frage oder Stichwort suchen (z. B. GPU, iPad, DSGVO, WhatsApp)...",
      "faq.search_label": "FAQ durchsuchen",
      "faq.cat_all": "Alle Fragen",
      "faq.cat_general": "Allgemein & Verein",
      "faq.cat_tech": "Technik & PC",
      "faq.cat_mobile": "Mobil & Halle",
      "faq.count_label": "{count} Fragen gefunden",
      "faq.empty_title": "Keine passende Frage gefunden",
      "faq.empty_text": "Probiere ein anderes Stichwort oder schreib uns deine Frage direkt per E-Mail!",
      "faq.empty_reset": "Filter zurücksetzen",
      "faq.bottom_cta_title": "Deine Frage war nicht dabei?",
      "faq.bottom_cta_text": "Schau ins illustrierte Handbuch oder schreib uns direkt — wir antworten gern und nehmen gute Fragen hier auf.",
      "faq.bottom_cta_help": "Zu Hilfe & Handbüchern",
      "faq.bottom_cta_email": "Frage per E-Mail stellen",

      "faq.q1": "Ist DAVID wirklich kostenlos — und wie sieht es mit kommerzieller Nutzung aus?",
      "faq.a1": "Ja! DAVID 1.0 ist zu 100 % kostenlos für gemeinnützige Amateur- und Jugendhandballvereine, ehrenamtliche Trainer, Schiedsrichter und Schulen weltweit. Es gibt kein Abo, keine versteckten Pro-Schranken und keine Wasserzeichen. Eine kommerzielle Nutzung, Weitervermarktung oder Integration in kostenpflichtige Produkte ist ohne vorherige schriftliche Genehmigung von Carlos Lucas jedoch ausdrücklich untersagt.",

      "faq.q2": "Brauche ich eine teure NVIDIA-Grafikkarte?",
      "faq.a2": "Nein! Das war eine der wichtigsten Design-Entscheidungen für DAVID. Alle Kernfunktionen — Videoplayer, Tagging, Playbook, 4-Punkt-Kalibrierung, Torwart-3×3-Wurfbilder, Statistiken, Kabinen-Export, Instagram 9:16 und WhatsApp-Clips — laufen flüssig auf jedem normalen Windows-Laptop mit integrierter Grafik. Sogar die optionale 2-Phasen-KI funktioniert auf der CPU.",

      "faq.q3": "Wo liegen meine Videos — ist DAVID DSGVO-konform?",
      "faq.a3": "Alle Videos, Datenbanken, Spielernamen und Statistiken bleiben zu 100 % lokal auf deinem eigenen Rechner oder deinem eigenen USB-Laufwerk. DAVID lädt niemals Videos in eine Cloud hoch, verwendet kein Tracking und benötigt keinen Online-Account. Damit behält dein Verein jederzeit die volle Datenhoheit nach DSGVO — besonders wichtig im Jugendbereich.",

      "faq.q4": "Funktioniert DAVID auf iPad und Android-Tablets?",
      "faq.a4": "Ja! Für die Kabine und den Spielfeldrand gibt es die speziell optimierte Kabinen-App und den Live-Hallen-Tagger als moderne Web-App (PWA). Sie funktionieren auf jedem iPad, iPhone und Android-Gerät direkt im Browser oder als App-Symbol auf dem Home-Bildschirm. Die schwere Video-Bearbeitung und KI-Analyse laufen weiterhin auf dem Windows-PC.",

      "faq.q5": "Funktioniert die Kabinen-App auch ohne WLAN in der Sporthalle?",
      "faq.a5": "Ja, zu 100 %! Sobald du die Kabinen-App oder den Live-Hallen-Tagger einmal mit Internetverbindung geöffnet und zum Home-Bildschirm hinzugefügt hast, speichert dein Gerät die App offline. Deine vorbereiteten Kabinen-Pakete lädst du lokal auf das Tablet und kannst sie auch im tiefsten Hallenkeller komplett ohne WLAN oder Mobilfunk präsentieren.",

      "faq.q6": "Wie bekomme ich ein Handy-Video ohne Kabel auf meinen PC?",
      "faq.a6": "Starte DAVID einfach über start_lan.bat im selben WLAN wie dein Smartphone und öffne im Menü „Kabine → Video vom Handy (QR)“. Scanne den QR-Code mit der Handykamera, wähle das Video aus — fertig! Das Video wandert direkt und lokal über dein WLAN auf den Laptop, ganz ohne Kabel, Cloud-Upload oder App-Installation.",

      "faq.q7": "Was ist der Live-Hallen-Tagger und die Halbzeit-Heatmap?",
      "faq.a7": "Mit dem Live-Hallen-Tagger (/live-tag) tippst du schon während des Spiels auf dem Tablet oder Handy Tore, Paraden, Gegenstöße und im zweiten Tab die genauen Wurfecken im 3×3-Torraster an. In der Halbzeitpause hast du sofort eine fertige Live-Heatmap pro gegnerischem Werfer! Nach dem Spiel importierst du die .davidtags-Datei am PC und richtest sie mit einem Klick exakt am Anpfiff des Videos aus.",

      "faq.q8": "Wie funktionieren WhatsApp-Feedback-Clips?",
      "faq.a8": "Wähle einfach eine oder mehrere getaggte Szenen (optional mit gezeichneten Taktik-Markierungen) aus und klicke auf „WhatsApp-Feedback-Clip“. DAVID schneidet die Szene sauber zu und komprimiert sie automatisch auf unter 12 MB bei knackiger Bildqualität — so kannst du individuelles Feedback direkt im Spieler- oder Teamchat teilen.",

      "faq.q9": "Was ist der Unterschied zwischen PT-PT (Andebol) und PT-BR (Handebol)?",
      "faq.a9": "Portugiesisch in Portugal und Brasilien unterscheidet sich im Handball enorm — vom Namen der Sportart bis zu fast jeder Position und Aktion. Deshalb pflegt DAVID strikt getrennte Fachglossare: PT-PT nutzt offizielle portugiesische Andebol-Begriffe (FAP), während PT-BR authentische brasilianische Handebol-Begriffe (CBHb) verwendet — komplett ohne Vermischung.",

      "faq.q10": "Wie teile ich Kader und Spielzüge mit meinem Co-Trainer (.davidteam)?",
      "faq.a10": "Exportiere dein Team in DAVID einfach als kompakte .davidteam-Datei. Sie enthält Kader, Positionen, Standard-Trikotnummern und dein Vereins-Playbook (ohne riesige Videodateien). Dein Co-Trainer importiert diese Datei mit einem Klick und arbeitet sofort mit exakt derselben Struktur.",

      "faq.q11": "Was passiert bei wechselnden Trikotnummern oder Gastspielern?",
      "faq.a11": "Im Amateur- und Jugendhandball ändern sich Trikotnummern ständig — oder ein Spieler aus der A-Jugend hilft kurzfristig aus. DAVID trennt deshalb die Spieler-Identität sauber von der Tages-Trikotnummer: Du kannst pro Spieltag Nummern anpassen und Gastspieler hinzufügen, ohne deine Saison-Statistik zu verfälschen.",

      "faq.q12": "Funktioniert die Spielzug-Erkennung auch ohne KI und bei schiefer Kamera?",
      "faq.a12": "Ja! Über die 4-Punkt-Kalibrierung klickst du einmalig vier markante Feldpunkte an. DAVID korrigiert dadurch selbst stark schräge Tribünen-Perspektiven. Spielzüge kannst du sowohl manuell per Schnell-Tagging als auch mit dem Playbook-Werkzeug komplett ohne KI-Installation zuordnen und auswerten.",

      "faq.q13": "Wie spare ich Speicherplatz bei großen Spielvideos (Google Drive / USB)?",
      "faq.a13": "Ein komplettes Handballspiel in Full-HD ist oft mehrere Gigabyte groß. Du kannst Originalvideos problemlos auf einer externen USB-Festplatte oder im Vereins-Google-Drive archivieren und in DAVID nur die fertigen Kurz-Clips, Statistiken und Kabinenpakete behalten. Der eingebaute Speicher-Überblick hilft dir dabei, große Dateien im Blick zu behalten.",

      "faq.q14": "Was mache ich, wenn ein Fehler auftritt oder etwas kaputt wirkt?",
      "faq.a14": "Zuerst hilft oft ein Blick in den eingebauten System-Doktor (prüft FFmpeg, Datenbank & Backups) oder die automatischen 7-Tage-Backups. Wenn das Problem bleibt, klicke auf „Hilfe → Problem melden“: DAVID erzeugt mit einem Klick ein anonymisiertes AI-Fix-Ready Debug-Paket (ohne Videos!), das du direkt per E-Mail an scrum@carloslucas.de oder als GitHub Issue schicken kannst.",

      "faq.q15": "Wie kann ich Feedback geben, neue Features wünschen oder das Projekt unterstützen?",
      "faq.a15": "Feedback aus echten Handballhallen ist der wichtigste Motor für DAVID! Schreib jederzeit eine E-Mail an scrum@carloslucas.de oder erstelle einen Vorschlag auf GitHub. Auch Vereins-Partnerschaften, Übersetzungs-Feedback oder freiwilliges Sponsoring, um die kostenlose Weiterentwicklung langfristig abzusichern, sind herzlich willkommen.",

      "faq.q16": "Auf welchen Betriebssystemen läuft DAVID?",
      "faq.a16": "Das Desktop-Studio mit den fertigen Start-Skripten (start.bat / start_lan.bat) ist primär für Windows 10 und Windows 11 (64-Bit) optimiert. Da der Kern auf Python, FastAPI und Standard-Webtechnik basiert, lässt sich DAVID von erfahrenen Nutzern auch unter macOS oder Linux starten. Die Kabinen-App und der Live-Hallen-Tagger laufen plattformunabhängig auf iOS, iPadOS, Android, Windows, macOS und Linux im Browser.",

      // --- Imprint Page ---
      "imprint.badge": "Rechtliches & Transparenz",
      "imprint.title": "Impressum & Nutzungsbedingungen",
      "imprint.intro": "Angaben gemäß § 5 DDG sowie unsere klare Haltung zu kostenloser Amateurhandball-Nutzung, Haftung, Datenschutz und Projekt-Unterstützung.",

      "imprint.operator_title": "Verantwortlich für Inhalt & Projekt",
      "imprint.operator_name": "Carlos Lucas",
      "imprint.operator_co": "c/o MDC#2385",
      "imprint.operator_street": "Welserstraße 3",
      "imprint.operator_city": "87463 Dietmannsried, Deutschland",
      "imprint.contact_title": "Kontakt",
      "imprint.contact_email_label": "E-Mail:",
      "imprint.contact_web_label": "Website:",

      "imprint.mission_title": "Mission: Kostenlos für den Amateurhandball weltweit",
      "imprint.mission_text": "DAVID 1.0 ist ein leidenschaftliches Non-Profit-Projekt für den Amateur-, Breiten- und Jugendhandball weltweit. Vereine, Trainerinnen und Trainer, Torwarttrainer, Jugendbetreuer sowie Schulen dürfen DAVID dauerhaft kostenlos für ihre nicht-kommerzielle Trainings- und Spielanalyse einsetzen.",

      "imprint.commercial_title": "Verbot kommerzieller Weitervermarktung",
      "imprint.commercial_text": "Jegliche kommerzielle Nutzung, der Weiterverkauf, die Vermietung, das Angebot als kostenpflichtiger Dienst (SaaS/Hosting) oder die Integration in kommerzielle Software- und Analyseprodukte ist ohne ausdrückliche vorherige schriftliche Genehmigung von Carlos Lucas untersagt.",

      "imprint.warranty_title": "Haftungsausschluss & Gewährleistung",
      "imprint.warranty_text": "DAVID 1.0 wird kostenlos „wie besehen“ („as is“) ohne jegliche ausdrückliche oder stillschweigende Gewährleistung bereitgestellt. Trotz größter Sorgfalt und automatischer Backup-Funktionen wird keine Haftung für Datenverlust, Ausfälle, fehlerhafte Statistiken oder mittelbare Schäden übernommen. Bitte sichere wichtige Vereinsvideos und Datenbanken zusätzlich regelmäßig selbst.",

      "imprint.privacy_title": "Datenschutz auf dieser Website",
      "imprint.privacy_text": "Diese Projekt-Website ist 100 % statisch, verwendet keine externen Tracking-Skripte, keine Werbe-Cookies und keine Drittanbieter-Schriftarten (Google Fonts etc.). Lediglich deine gewählte Spracheinstellung wird lokal im Browser (localStorage) gespeichert. Nutzervideos werden niemals auf einen Server hochgeladen.",

      "imprint.sponsor_title": "Feedback, Feature-Wünsche & Sponsoring",
      "imprint.sponsor_text": "Du nutzt DAVID in deinem Verein und hast Ideen für neue Funktionen, Verbesserungsvorschläge oder möchtest das Projekt als Sponsor bzw. Partner unterstützen? Ich freue mich über jede Nachricht!",
      "imprint.sponsor_btn_email": "Nachricht an scrum@carloslucas.de",
      "imprint.sponsor_btn_github": "GitHub-Repository besuchen",
    },

    en: {
      // --- Meta Titles & Descriptions ---
      "meta.title_home": "DAVID 1.0 — Free Handball Video Analysis for Amateur Clubs",
      "meta.title_features": "Features — DAVID 1.0 Handball Video Analysis",
      "meta.title_download": "Download & Setup — DAVID 1.0",
      "meta.title_help": "Help, Handbooks & Support — DAVID 1.0",
      "meta.title_faq": "Frequently Asked Questions (FAQ) — DAVID 1.0",
      "meta.title_imprint": "Imprint & License — DAVID 1.0",
      "meta.desc_home": "Free handball video analysis for amateur clubs: play recognition, 3×3 goalkeeper shot charts, offline locker-room PWA, live tagger & 9:16 reels — 100% local.",
      "meta.desc_features": "All 8 DAVID 1.0 tools: 2-phase CPU AI, Turbo-GIF, 4-point court calibration, 3×3 goalkeeper shot charts, 9:16 reels, season stats, offline PWA & QR upload.",
      "meta.desc_download": "Download DAVID 1.0 free for Windows or Mac, or open the offline Locker-Room App and Live Arena Tagger directly on iPad, Android tablets, and smartphones.",
      "meta.desc_help": "Official DAVID 1.0 handbooks in 4 languages (DE, EN, PT-PT, PT-BR) with 15 real screenshots, interactive 'Show me' guides, and 1-click AI debug support.",
      "meta.desc_faq": "16 answers on DAVID 1.0 pricing, CPU-only performance, GDPR privacy, offline iPad locker-room app, QR phone upload, live tagger, WhatsApp clips & OS support.",
      "meta.desc_imprint": "Legal notice (§ 5 DDG), free non-commercial amateur handball license, commercial resale ban, zero-tracking privacy policy, and contact details for Carlos Lucas.",

      // --- Common ---
      "common.close": "Close",
      "common.zoom": "Zoom in",
      "common.learn_more": "Learn more",
      "common.open_handbook": "Open handbook",
      "common.back_top": "Back to top",

      // --- Navigation ---
      "nav.home": "Home",
      "nav.features": "Features",
      "nav.download": "Download",
      "nav.help": "Help",
      "nav.faq": "FAQ",
      "nav.imprint": "Imprint",
      "nav.open_app": "Locker-Room App",
      "nav.github": "GitHub",
      "nav.menu_toggle": "Open or close navigation menu",
      "nav.lang_label": "Select language",

      // --- Footer ---
      "footer.mission": "Pro-grade video analysis, free for amateur handball worldwide — 100% local, privacy-first, and built for everyday club laptops.",
      "footer.links_title": "Navigation",
      "footer.resources_title": "Resources",
      "footer.legal_title": "Legal & Contact",
      "footer.handbook": "Illustrated Handbook",
      "footer.live_tagger": "Live Arena Tagger",
      "footer.report_bug": "Report a Bug (GitHub)",
      "footer.contact": "Contact via E-Mail",
      "footer.copyright": "© Carlos Lucas · DAVID 1.0 — Free for non-commercial handball clubs.",
      "footer.privacy_note": "This website sets zero tracking cookies and never uploads user videos.",

      // --- Home Page ---
      "home.hero_badge": "Handball Video Analysis · Version 1.0 · 100% Free",
      "home.hero_title": "Pro-grade video analysis for every amateur handball club.",
      "home.hero_subtitle": "DAVID brings playbook analysis, goalkeeper shot charts, an offline iPad & phone locker-room app, a live arena tagger, and social reels to your everyday club laptop — completely free and 100% local.",
      "home.cta_download": "Download for Windows",
      "home.cta_all_devices": "All 4 device packages",
      "home.atmo_eyebrow": "Real Arena Atmosphere",
      "home.atmo_title": "Built for the moment the match turns",
      "home.atmo_1_tag": "01 · Jump Shot & Offense",
      "home.atmo_1_title": "Own every crossing play and release",
      "home.atmo_1_desc": "Spot run paths, screens, and shooting decisions on the very first pass.",
      "home.atmo_1_alt": "Handball jump shot over a two-player defensive block at the 6m line",
      "home.atmo_2_tag": "02 · Goalkeeper & 3×3 Chart",
      "home.atmo_2_title": "Read saves before the shooter releases",
      "home.atmo_2_desc": "Clean 3×3 goal zones reveal every opponent shooter's preferred corners instantly.",
      "home.atmo_2_alt": "Handball goalkeeper making a dramatic top-corner save",
      "home.atmo_3_tag": "03 · Sideline & Halftime",
      "home.atmo_3_title": "Tag with one thumb, adjust at halftime",
      "home.atmo_3_desc": "Live courtside tagging plus instant heatmaps ready on your tablet inside the locker room.",
      "home.atmo_3_alt": "Assistant coach courtside holding a smartphone during a fast break",
      "home.cta_app": "Open Web App (Locker Room)",
      "home.cta_features": "Explore all features",
      "home.trust_free": "100% Free",
      "home.trust_nogpu": "No GPU Required",
      "home.trust_local": "100% Local & GDPR",
      "home.trust_langs": "4 Languages",
      "home.hero_img_alt": "DAVID 1.0 main workspace showing handball video player, timeline, and play breakdown",
      "home.hero_img_caption": "DAVID 1.0 Studio — Video, timeline, plays & match insights in one clean view",

      // Tactical Motion Hero Plays, Telemetry Strip & Before/After Vision
      "home.play_0": "1. Cross & Jump Shot",
      "home.play_1": "2. 6m Line Breakthrough",
      "home.play_2": "3. Right-Wing Angle",
      "home.tel_1_label": "Cost for amateur clubs",
      "home.tel_1_sub": "No subscription, no watermark",
      "home.tel_2_label": "Local on your device",
      "home.tel_2_sub": "GDPR-safe, 0 cloud uploads",
      "home.tel_3_label": "Precision goal zone matrix",
      "home.tel_3_sub": "Saves & shot efficiency live",
      "home.tel_4_label": "Authentic handball languages",
      "home.tel_4_sub": "DE · EN · PT-PT · PT-BR",
      "home.vision_eyebrow": "Tactical Vision · Before / After",
      "home.vision_title": "From tilted hall footage to broadcast analysis",
      "home.vision_desc": "Drag the slider to compare raw sideline footage with DAVID's 4-point calibration, 3×3 goal zones, and player run paths.",
      "home.vision_before": "Raw Footage (Stand)",
      "home.vision_after": "DAVID Tactical Vision",
      "home.vision_hint": "Drag or use arrow keys",
      "home.vision_meta_1": "4-point homography without AI",
      "home.vision_meta_2": "3×3 goal grid & shot angle",
      "home.vision_meta_3": "Runs on any standard laptop",

      // DAVID Acronym (English across all languages: Dynamic Assessment, Video, Insights & Data)
      "home.acronym_title": "What does D · A · V · I · D stand for?",
      "home.acronym_d1_letter": "D",
      "home.acronym_d1_word": "Dynamic",
      "home.acronym_d1_desc": "Fast, dynamic match review right on your laptop, tablet, or phone.",
      "home.acronym_a_letter": "A",
      "home.acronym_a_word": "Assessment",
      "home.acronym_a_desc": "Plays, defense, goalkeeper shot charts & on/off stats.",
      "home.acronym_v_letter": "V",
      "home.acronym_v_word": "Video",
      "home.acronym_v_desc": "Frame-accurate clips, tactical drawings & 9:16 social reels.",
      "home.acronym_i_letter": "I",
      "home.acronym_i_word": "Insights",
      "home.acronym_i_desc": "Clear feedback at halftime, in the locker room & via WhatsApp.",
      "home.acronym_d2_letter": "D",
      "home.acronym_d2_word": "Data",
      "home.acronym_d2_desc": "Shooting efficiency, saves & season trends — stored 100% locally.",

      // David vs. Goliath Story
      "home.story_badge": "The Story Behind DAVID",
      "home.story_title": "David vs. Goliath — Pro tools for your neighborhood sports hall",
      "home.story_text": "Top professional clubs spend thousands every season on subscription analysis suites and fixed arena cameras. Amateur and youth clubs show up with a tripod, a smartphone video, and pure passion. DAVID was built for them: pro-grade video analysis with zero subscriptions, zero cloud lock-in, and no expensive GPU required.",

      // Role Showcase
      "home.roles_badge": "Built for the Whole Club",
      "home.roles_title": "One tool — four perspectives on matchday",
      "home.roles_subtitle": "Pick your role to see how DAVID simplifies your handball routine immediately:",

      "home.role_coach_tab": "Head & Assistant Coach",
      "home.role_coach_title": "Analyze faster, coach clearer",
      "home.role_coach_tagline": "Go from raw match footage to a ready-to-present locker-room session in minutes.",
      "home.role_coach_b1": "Playbook recognition and 4-point court calibration work even without AI and with angled stand cameras.",
      "home.role_coach_b2": "Draw arrows, zones, and notes onto clips and export an offline locker-room package straight to your iPad.",
      "home.role_coach_b3": "On/Off plus-minus, shooting efficiency by position (LW, LB, CB, RB, RW, PV), and season stats in one click.",
      "home.role_coach_b4": "Share rosters, jersey numbers, and your playbook with assistant coaches via a single .davidteam file.",

      "home.role_gk_tab": "Goalkeeper & GK Coach",
      "home.role_gk_title": "Read every corner, prepare every save",
      "home.role_gk_tagline": "From a live 3×3 shot chart at halftime to pre-match shooter scouting.",
      "home.role_gk_b1": "Interactive 3×3 goalkeeper shot chart displaying goals, saves, and efficiency per goal zone.",
      "home.role_gk_b2": "Capture a live halftime heatmap courtside on your tablet or phone — no laptop needed.",
      "home.role_gk_b3": "Filter every shot from a specific opponent shooter (e.g. #9 Left Back) in a single click.",
      "home.role_gk_b4": "Send compact video clips of favorite shot corners directly to your goalkeeper via WhatsApp.",

      "home.role_parent_tab": "Parents & Youth Teams",
      "home.role_parent_title": "Film easily, protect privacy, coach positively",
      "home.role_parent_tagline": "Zero tech headaches on the bleachers — and 100% GDPR privacy for youth players.",
      "home.role_parent_b1": "Send phone videos wirelessly via QR code over local Wi-Fi straight to the coach's laptop — no cables or USB sticks.",
      "home.role_parent_b2": "All videos stay 100% local on the club PC — zero cloud uploads and full privacy compliance.",
      "home.role_parent_b3": "Share encouraging short clips (< 12 MB) with coach feedback directly via WhatsApp.",
      "home.role_parent_b4": "Clean 4-language interface plus built-in interactive 'Show me' guidance for effortless onboarding.",

      "home.role_insta_tab": "Social Media & Club PR",
      "home.role_insta_title": "Matchday highlights in minutes, not hours",
      "home.role_insta_tagline": "Turn regular match footage into vertical reels, stories, and club highlight packages.",
      "home.role_insta_b1": "Built-in Instagram 9:16 Studio with smart vertical framing, scoreboard overlay, and club colors.",
      "home.role_insta_b2": "Bundle your best goals, saves, and fast breaks directly from match tags into one highlight reel.",
      "home.role_insta_b3": "Export ready-to-post clips for Instagram Reels, TikTok, YouTube Shorts, and team chats.",
      "home.role_insta_b4": "Perfect for sponsor visibility, match recaps, and attracting new youth players.",

      // 6 Highlight Cards
      "home.highlights_badge": "Highlights",
      "home.highlights_title": "Everything a handball team actually needs",
      "home.highlights_subtitle": "Designed from real courtside workflows — zero bloat, zero subscription traps.",

      "home.hl_ai_title": "2-Phase AI & Turbo-GIF",
      "home.hl_ai_desc": "Optional lightweight AI plus blazing-fast preview clips with a red player highlight box — no NVIDIA GPU required.",
      "home.hl_playbook_title": "Playbook & 4-Point Calibration",
      "home.hl_playbook_desc": "Draw perspective-accurate runs and plays directly on the court — even with angled cameras and zero AI.",
      "home.hl_kabine_title": "Locker-Room App (iPad & Phone)",
      "home.hl_kabine_desc": "Present clips standing in the locker room: swipe navigation, telestrator drawing, and 100% offline PWA without hall Wi-Fi.",
      "home.hl_livetag_title": "Live Arena Tagger",
      "home.hl_livetag_desc": "Tap goals, saves, fast breaks, and a live 3×3 goalkeeper heatmap during the match, then sync frame-accurately with video.",
      "home.hl_stats_title": "Season & On/Off Stats",
      "home.hl_stats_desc": "Track shooting efficiency, goalkeeper efficiency, technical faults, plus/minus, and match reports across the whole season.",
      "home.hl_team_title": "QR Phone Upload & .davidteam",
      "home.hl_team_desc": "Transfer match footage wirelessly from smartphones and share full rosters and playbooks in one tiny file.",
      "home.highlights_cta": "Explore all 8 feature areas in detail →",

      // 4 Screenshot Showcase
      "home.gallery_badge": "Screenshots",
      "home.gallery_title": "See DAVID 1.0 in action",
      "home.gallery_subtitle": "Click any screenshot to inspect every detail at full resolution.",
      "home.shot1_title": "Analysis Studio & Timeline",
      "home.shot1_caption": "Video player, quick tags, live score, and clip list in one crisp workspace.",
      "home.shot1_alt": "Screenshot of the DAVID 1.0 main analysis studio with video player and tagging bar",
      "home.shot2_title": "Playbook & 4-Point Calibration",
      "home.shot2_caption": "Perspective-accurate court mapping for runs and plays — even without AI.",
      "home.shot2_alt": "Screenshot of 4-point court calibration and playbook view in DAVID 1.0",
      "home.shot3_title": "Live Tagger & Goalkeeper Heatmap",
      "home.shot3_caption": "3×3 shot chart and live events captured courtside for instant halftime talks.",
      "home.shot3_alt": "Screenshot of the Live Arena Tagger with 3x3 goalkeeper heatmap",
      "home.shot4_title": "Locker-Room App on Tablet & Phone",
      "home.shot4_caption": "Offline-ready team presentation designed for touchscreens in the locker room.",
      "home.shot4_alt": "Screenshot of the DAVID Locker-Room App running on a tablet",

      // Final Sponsoring / Feedback Banner
      "home.cta_banner_badge": "Built by Handball People for Handball People",
      "home.cta_banner_title": "Ready for your next match review — or got ideas for DAVID?",
      "home.cta_banner_text": "DAVID stays free forever for amateur handball. Feedback, feature requests, translation notes, and club sponsorships are always warmly welcome!",
      "home.cta_banner_btn_download": "Get Started Free",
      "home.cta_banner_btn_feedback": "Feedback & Sponsoring",
      "home.cta_banner_btn_github": "View on GitHub",

      // --- Features Page ---
      "features.badge": "Deep Feature Tour",
      "features.title": "Eight tools built to upgrade your handball week",
      "features.intro": "From initial filming to halftime heatmaps, season analytics, and Instagram reels: every module in DAVID 1.0 is engineered for speed in real amateur clubs.",

      "features.f1_badge": "01 · AI & Speed",
      "features.f1_title": "2-Phase AI & Turbo-GIF Preview with Red Box",
      "features.f1_lead": "No gaming rig required: run DAVID completely without AI or enable our lightweight 2-Phase AI right on a standard CPU.",
      "features.f1_b1": "Phase 1 scans for key game moments quickly; Phase 2 runs deep tracking only where you actually want it.",
      "features.f1_b2": "Turbo-GIF preview highlights shooters and tracked players with a crisp red box for rapid scanning.",
      "features.f1_b3": "Runs smoothly on everyday Windows laptops — no NVIDIA graphics card required.",
      "features.f1_b4": "Fast keyboard-shortcut manual tagging is always available whenever you want instant control.",
      "features.f1_img_alt": "DAVID 1.0 AI analysis and Turbo-GIF preview with red player box",
      "features.f1_img_caption": "2-Phase AI & Turbo-GIF preview with crisp red player highlight box",

      "features.f2_badge": "02 · Tactics & Perspective",
      "features.f2_title": "Playbook & 4-Point Calibration — Works Without AI",
      "features.f2_lead": "Most sports halls force you to film from an angled balcony. Four clicks on the court lines give DAVID true perspective geometry.",
      "features.f2_b1": "4-point homography calibrates any court in 15 seconds — regardless of camera height or angle.",
      "features.f2_b2": "Build your club's playbook: crossings, screens, pivot movements, and 7v6 empty-goal concepts.",
      "features.f2_b3": "Annotate video frames with movement arrows, passing lanes, screens, and defensive zones.",
      "features.f2_b4": "Works 100% locally and completely without installing optional AI packages.",
      "features.f2_img_alt": "DAVID playbook and 4-point court calibration overlay on a handball match",
      "features.f2_img_caption": "Accurate 4-point court calibration and custom team playbook",

      "features.f3_badge": "03 · Goalkeeper Analytics",
      "features.f3_title": "Goalkeeper 3×3 Shot Chart & Live Halftime Heatmap",
      "features.f3_lead": "Spot where opponent shooters finish in seconds — right at halftime instead of three days later.",
      "features.f3_b1": "Classic 3×3 goal grid tracking goals, saves, and missed shots with efficiency percentages per zone.",
      "features.f3_b2": "Filter by shooter jersey number, position (LW, LB, CB, RB, RW, PV, 7m, FB), or half.",
      "features.f3_b3": "Capture a live halftime heatmap directly on a tablet or smartphone from the bench.",
      "features.f3_b4": "Export clean shot charts for locker-room talks, goalkeeper coaching, and opponent scouting.",
      "features.f3_img_alt": "Goalkeeper 3x3 shot chart and live halftime heatmap in DAVID 1.0",
      "features.f3_img_caption": "3×3 goalkeeper shot chart and live heatmap for halftime coaching",

      "features.f4_badge": "04 · Clips & Sharing",
      "features.f4_title": "Instagram 9:16 Studio & WhatsApp Feedback Clips",
      "features.f4_lead": "Put actionable coaching clips straight onto players' phones — and showcase your club on social media.",
      "features.f4_b1": "WhatsApp Feedback Clip automatically compresses clips below 12 MB for instant sharing in team chats.",
      "features.f4_b2": "Instagram 9:16 Studio renders vertical reels with dynamic framing, player focus, and clean overlays.",
      "features.f4_b3": "Send personal feedback clips to youth players or goalkeepers including drawn tactical freeze-frames.",
      "features.f4_b4": "Compile highlight reels of goals, saves, and fast breaks straight from your match tags.",
      "features.f4_img_alt": "Instagram 9:16 clip studio and export options in DAVID 1.0",
      "features.f4_img_caption": "9:16 social studio & compact WhatsApp feedback clips (< 12 MB)",

      "features.f5_badge": "05 · Numbers & Growth",
      "features.f5_title": "Season Stats, Match Reports & On/Off Analytics",
      "features.f5_lead": "Pair coaching instinct with objective numbers: track how your squad improves all season long.",
      "features.f5_b1": "Automatic breakdown of goals, missed shots, shooting efficiency, saves, goalkeeper efficiency, technical faults, and 2-minute suspensions.",
      "features.f5_b2": "On/Off plus-minus reveals which lineups and defensive systems truly deliver.",
      "features.f5_b3": "Handles changing jersey numbers and guest players cleanly per matchday.",
      "features.f5_b4": "Export crisp match reports and season summaries for coaches and players.",
      "features.f5_img_alt": "Season statistics and on/off performance breakdown in DAVID 1.0",
      "features.f5_img_caption": "Season trends, shooting efficiency & On/Off lineup stats at a glance",

      "features.f6_badge": "06 · Courtside Mobile",
      "features.f6_title": "Locker-Room App (iPad/Android) & Live Arena Tagger",
      "features.f6_lead": "Many sports halls have zero Wi-Fi and weak mobile reception. DAVID's offline PWA is built specifically for that.",
      "features.f6_b1": "Add the Locker-Room App to your home screen once — then run it 100% offline in any arena.",
      "features.f6_b2": "Swipe navigation for phones and tablets, slow-motion scrubbing, and touch drawing in the locker room.",
      "features.f6_b3": "Live Arena Tagger with match stopwatch for goals, saves, fast breaks, and 3×3 goalkeeper shots.",
      "features.f6_b4": "Import the exported .davidtags file on PC with 1-click throw-off sync onto your match video.",
      "features.f6_img_alt": "DAVID Locker-Room App and Live Arena Tagger on a tablet",
      "features.f6_img_caption": "100% offline Locker-Room App & Live Arena Tagger for iPad and Android",

      "features.f7_badge": "07 · Teamwork & Transfer",
      "features.f7_title": "Wireless QR Phone Upload & .davidteam Sharing",
      "features.f7_lead": "Stop hunting for cables or re-typing rosters: DAVID connects phones, head coaches, and assistants effortlessly.",
      "features.f7_b1": "Display a QR code on your PC, scan it with any smartphone, and send match videos straight over local Wi-Fi.",
      "features.f7_b2": "Works on iOS and Android without installing an app — right through the camera and browser.",
      "features.f7_b3": "Export your entire roster, positions, playbook, and settings into a single .davidteam file.",
      "features.f7_b4": "Assistant or youth coaches import the file in one click and are ready immediately.",
      "features.f7_img_alt": "Wireless QR code phone upload modal in DAVID 1.0",
      "features.f7_img_caption": "Scan the QR code to transfer match footage wirelessly over Wi-Fi",

      "features.f8_badge": "08 · Reliability & Support",
      "features.f8_title": "60s Setup Wizard, System Doctor, Auto-Backups & 1-Click Debug",
      "features.f8_lead": "Tech should help, never block you. DAVID protects your data automatically and makes troubleshooting painless.",
      "features.f8_b1": "60-second setup wizard guides you smoothly through language, team setup, and your first clip.",
      "features.f8_b2": "Built-in System Doctor checks FFmpeg, disk space, database health, and local services in one click.",
      "features.f8_b3": "Automatic 7-day rolling backups protect your match database quietly in the background.",
      "features.f8_b4": "1-Click 'Report Issue' packages a privacy-safe AI-Fix-Ready debug bundle (zero videos!) for fast support.",
      "features.f8_img_alt": "DAVID 1.0 Report Issue dialog with AI-Fix-Ready debug bundle",
      "features.f8_img_caption": "1-Click Report Issue, System Doctor & 7-Day Auto-Backups",

      "features.cta_title": "Ready to try it? DAVID runs on your laptop in 5 minutes.",
      "features.cta_text": "Download DAVID for free or launch the Locker-Room App straight in your browser.",
      "features.cta_download": "Go to Download & Setup",
      "features.cta_help": "Browse Handbooks",

      // --- Download Page ---
      "download.badge": "Download & Quick Start",
      "download.title": "Download DAVID 1.0 & Get Started",
      "download.intro": "Full desktop studio for Windows plus an instant offline-capable Web App (PWA) for iPad, Android tablets, and phones — permanently free for amateur handball.",

      "download.win_badge": "Desktop Studio · Recommended for Analysis & Editing",
      "download.win_title": "DAVID 1.0 for Windows PC",
      "download.win_desc": "The full analysis studio runs locally on your computer. Your match videos never leave your PC — no account, no cloud, no subscription.",
      "download.win_btn_github": "View on GitHub & Releases",
      "download.win_btn_zip": "Download Latest ZIP",
      "download.win_req_title": "System Requirements",
      "download.win_req_os": "Windows 10 or Windows 11 (64-bit)",
      "download.win_req_py": "Python 3.10 or newer (free from python.org)",
      "download.win_req_ffmpeg": "FFmpeg for fast video clipping (step-by-step guide in the handbook)",
      "download.win_req_gpu": "No NVIDIA GPU required — runs smoothly on everyday club laptops!",
      "download.win_note": "Tip: Extract DAVID into a short folder path without special characters, e.g. C:\\DAVID.",

      "download.steps_title": "Up and running in 3 simple steps",
      "download.steps_subtitle": "No complicated server setup — just extract, launch, and start analyzing.",
      "download.step1_title": "1. Extract & install requirements",
      "download.step1_desc": "Unzip the GitHub download, open a terminal inside the DAVID folder, and install the core dependencies once:",
      "download.step1_cmd": "pip install -r requirements.txt",
      "download.step2_title": "2. Launch with a double-click",
      "download.step2_desc": "Run start.bat for local analysis on your laptop — or start_lan.bat to enable wireless QR phone uploads and tablet access on your local Wi-Fi.",
      "download.step2_cmd": "start.bat   (or start_lan.bat for Wi-Fi / QR upload)",
      "download.step3_title": "3. 60-second wizard & optional AI Stage B",
      "download.step3_desc": "Your browser opens DAVID automatically. The 60-second setup wizard configures your language and team. You can optionally install AI Stage B anytime later.",
      "download.step3_cmd": "http://127.0.0.1:8765",

      "download.pwa_badge": "Mobile & Offline PWA · Ready Instantly",
      "download.pwa_title": "Locker-Room App & Live Arena Tagger (iPad & Phone)",
      "download.pwa_desc": "Open the Web App on your tablet or phone and add it to your Home Screen once. After that, it works 100% offline even in basement locker rooms without Wi-Fi!",
      "download.pwa_btn_app": "Open Locker-Room App",
      "download.pwa_btn_tagger": "Open Live Arena Tagger",
      "download.pwa_ios_title": "iPhone & iPad (Safari)",
      "download.pwa_ios_steps": "Open the link above in Safari → tap the Share icon → choose 'Add to Home Screen' → tap 'Add'.",
      "download.pwa_android_title": "Android (Chrome / Edge)",
      "download.pwa_android_steps": "Open the link above in Chrome → tap the menu (⋮) → choose 'Install app' or 'Add to Home screen'.",
      "download.pwa_offline_note": "Your chosen language carries over automatically from this website into the Locker-Room App.",

      "download.team_badge": "For Coaching Staffs",
      "download.team_title": "Assistant Coach Quick-Start with .davidteam",
      "download.team_desc": "Coaching as a team? Only one coach needs to set up the roster, jersey numbers, and playbook — everyone else imports it in 5 seconds.",
      "download.team_b1": "In DAVID Studio, open Team → click 'Export Team (.davidteam)'.",
      "download.team_b2": "Send the tiny file via WhatsApp, email, or USB to your assistant coach.",
      "download.team_b3": "Your assistant imports the file in the wizard or Team menu — done!",

      // Smart device-detected downloads & 4 pre-configured packages
      "download.smart_eyebrow": "Automatically detected for your device",
      "download.smart_switch_label": "Choose another device:",
      "download.smart_pill_windows": "Windows PC",
      "download.smart_pill_mac": "Mac",
      "download.smart_pill_tablet": "iPad / Tablet",
      "download.smart_pill_phone": "iPhone / Phone",

      "download.smart_win_badge": "Full Studio · 1-Click Setup, no admin rights",
      "download.smart_win_title": "Download DAVID 1.0 for Windows",
      "download.smart_win_desc": "Just download, double-click, and press 'Install Now'. Python, FFmpeg, and your Desktop icon are set up completely automatically!",
      "download.smart_win_btn": "Download DAVID-Setup.exe (~140 KB)",
      "download.smart_win_btn_offline": "Offline Complete Bundle (GitHub Releases)",
      "download.smart_win_s1": "1. Open the file",
      "download.smart_win_s2": "2. Click 'Install Now'",
      "download.smart_win_s3": "3. Done — ready to go!",
      "download.smart_win_shield_title": "If Windows shows a blue SmartScreen prompt:",
      "download.smart_win_shield_desc": "That is normal for new free community tools without an expensive commercial certificate. Simply click 'More info' and then 'Run anyway'.",

      "download.smart_mac_badge": "Full Studio · Apple Silicon & Intel",
      "download.smart_mac_title": "Download DAVID 1.0 for Mac",
      "download.smart_mac_desc": "One double-click installs DAVID into your Applications folder (DAVID 1.0.app) and checks Python & FFmpeg automatically.",
      "download.smart_mac_btn": "Download DAVID for Mac",
      "download.smart_mac_btn_dmg": "macOS .dmg (GitHub Releases)",
      "download.smart_mac_tip": "First-launch tip: Right-click the file → 'Open' if macOS asks for confirmation.",

      "download.smart_ipad_badge": "Tablet Package · Pre-configured for the locker room",
      "download.smart_ipad_title": "DAVID Cabin for iPad",
      "download.smart_ipad_desc": "Built for landscape halftime reviews: large finger-drawing tools, video clips, and 100% offline playback.",
      "download.smart_ipad_btn": "Open DAVID Cabin",
      "download.smart_ipad_step1": "1. In Safari, tap the Share button (top right, square with arrow).",
      "download.smart_ipad_step2": "2. Choose 'Add to Home Screen' → 'Add'. Done!",

      "download.smart_android_tablet_badge": "Tablet Package · Pre-configured for the locker room",
      "download.smart_android_tablet_title": "DAVID Cabin for Android Tablet",
      "download.smart_android_tablet_desc": "Large touch controls for tactics & halftime video — install as a standalone offline app on your home screen.",
      "download.smart_android_tablet_btn": "Install App Now",
      "download.smart_android_tablet_open": "Open DAVID Cabin",
      "download.smart_android_tablet_tip": "If no prompt appears: tap the browser menu (⋮) → 'Install app'.",

      "download.smart_iphone_badge": "Phone Package · One-handed sideline mode",
      "download.smart_iphone_title": "DAVID Court for iPhone",
      "download.smart_iphone_desc": "Ready at courtside: thumb-friendly buttons for goals, saves & 3×3 shot corners plus halftime heatmaps — 100% offline!",
      "download.smart_iphone_btn": "Open DAVID Court",
      "download.smart_iphone_step1": "1. In Safari, tap the Share button (bottom bar, square with arrow).",
      "download.smart_iphone_step2": "2. Choose 'Add to Home Screen' → 'Add'. Done!",

      "download.smart_android_phone_badge": "Phone Package · One-handed sideline mode",
      "download.smart_android_phone_title": "DAVID Court for Android Phone",
      "download.smart_android_phone_desc": "Optimized for one-hand thumb control courtside: live tagging, goalkeeper shot chart & QR upload — works offline.",
      "download.smart_android_phone_btn": "Install App Now",
      "download.smart_android_phone_open": "Open DAVID Court",
      "download.smart_android_phone_tip": "If no prompt appears: tap the browser menu (⋮) → 'Install app'.",

      "download.pkgs_title": "Four tailored packages — the right setup for every device",
      "download.pkgs_subtitle": "Simply share the matching package with your assistant coach, goalkeeper coach, or parents.",
      "download.pkg_win_title": "Windows PC (Full Studio)",
      "download.pkg_win_desc": "DAVID-Setup.exe with automatic Python & FFmpeg, video editing, 3×3 shot chart, playbook & reels.",
      "download.pkg_mac_title": "Mac (Full Studio)",
      "download.pkg_mac_desc": "1-click installer puts DAVID 1.0.app right in Applications — plus offline DMG on GitHub.",
      "download.pkg_tablet_title": "Tablet / iPad — DAVID Cabin",
      "download.pkg_tablet_desc": "Landscape app with its own icon for tactical drawings & halftime clips in airplane mode.",
      "download.pkg_phone_title": "Phone / iPhone — DAVID Court",
      "download.pkg_phone_desc": "Portrait app built for live courtside tagging & quick sharing.",
      "download.pkg_open": "Select",

      "download.expert_summary": "For advanced users: Manual ZIP setup, source code & optional AI Stage B",

      // --- Help Page ---
      "help.badge": "Help, Handbooks & Support",
      "help.title": "Get started fast, look things up, or reach out for help",
      "help.intro": "Whether it's your first match, a tactical workflow question, or an unexpected issue: browse our illustrated handbooks in 4 languages or contact the developer directly.",

      "help.handbooks_badge": "Illustrated Documentation · 15 Real Screenshots",
      "help.handbooks_title": "Official DAVID Handbooks in 4 Languages",
      "help.handbooks_desc": "Each handbook includes illustrated step-by-step guides, authentic regional handball terminology, and a handy A–Z reference.",
      "help.hb_de_title": "German Handbook (DE)",
      "help.hb_de_desc": "Full German manual with all 15 screenshots and real-world club workflows.",
      "help.hb_en_title": "English Handbook (EN)",
      "help.hb_en_desc": "Complete English manual covering studio analysis, playbook, goalkeeper charts & PWA.",
      "help.hb_pt_pt_title": "Portuguese Handbook (PT-PT)",
      "help.hb_pt_pt_desc": "European Portuguese tailored strictly to official Portuguese Andebol terminology (FAP).",
      "help.hb_pt_br_title": "Portuguese Handbook (PT-BR)",
      "help.hb_pt_br_desc": "Brazilian Portuguese tailored strictly to official Brazilian Handebol terminology (CBHb).",
      "help.hb_open_current": "Open handbook in my language",
      "help.hb_pdf_tip": "PDF tip: Inside any handbook, press Ctrl+P (or Cmd+P) and select 'Save as PDF' — great for printing or keeping in your coaching folder!",

      "help.walkthrough_badge": "Built Right Into DAVID",
      "help.walkthrough_title": "Interactive 'Show Me' Walkthrough Inside the App",
      "help.walkthrough_desc": "You don't even have to leave the app: click 'Help' in the top-right bar and launch an interactive 'Show me' tour for any workflow.",
      "help.walkthrough_b1": "Highlights the exact button right on your screen and guides you step by step.",
      "help.walkthrough_b2": "Includes a searchable A–Z glossary and troubleshooting guide in all 4 languages.",
      "help.walkthrough_b3": "Works completely offline — even without internet in the sports hall.",

      "help.quickstart_title": "Your first matchday in 4 steps",
      "help.quickstart_subtitle": "From raw match video to your first locker-room review:",
      "help.qs1_title": "1. Load match video",
      "help.qs1_desc": "Pick a local video file or transfer it wirelessly via QR code from a smartphone.",
      "help.qs2_title": "2. Tag scenes & shots",
      "help.qs2_desc": "Mark goals, saves, fast breaks, plays, or import a live .davidtags file in minutes.",
      "help.qs3_title": "3. Analyze & annotate",
      "help.qs3_desc": "Review the 3×3 goalkeeper shot chart, draw tactical arrows, and select 8–12 key clips.",
      "help.qs4_title": "4. Share & present",
      "help.qs4_desc": "Export an offline locker-room package for iPad or send focused WhatsApp feedback clips (< 12 MB).",

      "help.support_badge": "Support & Bug Reporting",
      "help.support_title": "Something broken? Report it in 1 click — we help fast!",
      "help.support_desc": "DAVID includes a dedicated 'Report Issue' tool. It automatically gathers technical diagnostics into an AI-Fix-Ready debug bundle so bugs can be pinned down and fixed rapidly.",
      "help.bug_howto_title": "How the 1-Click Debug Bundle works",
      "help.bug_howto_desc": "Inside DAVID, open 'Help → Report Issue', pick a quick symptom, copy the report in one click or download the ZIP bundle, and send it by email or as a GitHub Issue.",
      "help.bug_privacy_title": "Privacy Guarantee",
      "help.bug_privacy_desc": "The debug bundle never includes your match videos, player photos, or private player names — only sanitized system, log, and error details.",
      "help.bug_btn_email": "Email scrum@carloslucas.de",
      "help.bug_btn_github": "Open a GitHub Issue",
      "help.bug_btn_faq": "Check the FAQ first",
      "help.bug_img_alt": "Screenshot of the Report Issue dialog in DAVID 1.0",
      "help.bug_img_caption": "1-Click 'Report Issue' with Privacy Guarantee & AI-Fix-Ready bundle",

      // --- FAQ Page ---
      "faq.badge": "Frequently Asked Questions",
      "faq.title": "Answers about DAVID 1.0",
      "faq.intro": "Everything you need to know about pricing, hardware, privacy, iPads, hall Wi-Fi, and video workflows. Use search or filter by topic:",
      "faq.search_placeholder": "Search questions or keywords (e.g. GPU, iPad, GDPR, WhatsApp)...",
      "faq.search_label": "Search FAQ",
      "faq.cat_all": "All Questions",
      "faq.cat_general": "General & Clubs",
      "faq.cat_tech": "Tech & PC",
      "faq.cat_mobile": "Mobile & Arena",
      "faq.count_label": "{count} questions shown",
      "faq.empty_title": "No matching question found",
      "faq.empty_text": "Try a different keyword or email your question directly — we're happy to help!",
      "faq.empty_reset": "Reset filters",
      "faq.bottom_cta_title": "Didn't find your answer?",
      "faq.bottom_cta_text": "Check the illustrated handbook or drop us an email — we love helping clubs and expanding this FAQ.",
      "faq.bottom_cta_help": "Open Help & Handbooks",
      "faq.bottom_cta_email": "Ask via E-Mail",

      "faq.q1": "Is DAVID really free — and what about commercial use?",
      "faq.a1": "Yes! DAVID 1.0 is 100% free for non-profit amateur and youth handball clubs, volunteer coaches, referees, and schools worldwide. There are no subscriptions, no paywalls, and no watermarks. Commercial use, resale, paid hosting, or integration into commercial products is strictly prohibited without prior written permission from Carlos Lucas.",

      "faq.q2": "Do I need an expensive NVIDIA graphics card?",
      "faq.a2": "No! That was a core design goal for DAVID. Every essential tool — video player, tagging, playbook, 4-point calibration, 3×3 goalkeeper shot charts, season stats, locker-room export, Instagram 9:16 Studio, and WhatsApp clips — runs smoothly on any regular Windows laptop with integrated graphics. Even the optional 2-Phase AI runs on CPU.",

      "faq.q3": "Where are my videos stored — is DAVID GDPR compliant?",
      "faq.a3": "All videos, databases, player names, and statistics stay 100% local on your own computer or USB drive. DAVID never uploads footage to the cloud, uses zero analytics tracking, and requires no online account. Your club keeps full GDPR control at all times — especially vital for youth teams.",

      "faq.q4": "Does DAVID work on iPad and Android tablets?",
      "faq.a4": "Yes! For the locker room and courtside bench, DAVID provides a dedicated Locker-Room App and Live Arena Tagger as a modern Web App (PWA). Both run on iPad, iPhone, and Android right in the browser or as a home-screen app. Heavy video clipping and optional AI stay on your Windows PC.",

      "faq.q5": "Does the Locker-Room App work without Wi-Fi in the sports hall?",
      "faq.a5": "Yes, 100%! Once you open the Locker-Room App or Live Arena Tagger online and add it to your Home Screen, your device caches the app offline. Load your prepared locker-room package locally on your tablet and present clips in any basement locker room with zero Wi-Fi or cell signal.",

      "faq.q6": "How do I transfer a smartphone video to my PC without cables?",
      "faq.a6": "Launch DAVID with start_lan.bat on the same Wi-Fi network as your phone and open 'Locker Room → Video from Phone (QR)'. Scan the QR code with your phone's camera, pick your video, and hit upload — the footage travels directly over your local Wi-Fi onto your laptop with no cables, cloud accounts, or app installs.",

      "faq.q7": "What are the Live Arena Tagger and the Halftime Heatmap?",
      "faq.a7": "With the Live Arena Tagger (/live-tag), you tap goals, saves, and fast breaks on a tablet or phone during the match — and record shot corners on the 3×3 goalkeeper grid in Tab 2. By halftime, you already have a live heatmap broken down per shooter! After the game, import the .davidtags file on PC and align it to throw-off in one click.",

      "faq.q8": "How do WhatsApp Feedback Clips work?",
      "faq.a8": "Select one or more tagged clips (with optional tactical drawings) and click 'WhatsApp Feedback Clip'. DAVID trims the clip cleanly and compresses it automatically below 12 MB while keeping sharp picture quality — ready to drop straight into player or team chats.",

      "faq.q9": "What is the difference between PT-PT (Andebol) and PT-BR (Handebol)?",
      "faq.a9": "Handball terminology in Portugal and Brazil differs substantially — from the name of the sport itself to almost every position and action. DAVID maintains two strictly separate glossaries: PT-PT uses official Portuguese federation terms (FAP), while PT-BR uses authentic Brazilian federation terms (CBHb), with zero cross-mixing.",

      "faq.q10": "How do I share rosters and plays with my assistant coach (.davidteam)?",
      "faq.a10": "Export your team inside DAVID as a compact .davidteam file. It bundles your roster, positions, default jersey numbers, and club playbook (without huge video files). Your assistant coach imports it in one click and works with the exact same setup immediately.",

      "faq.q11": "What happens when jersey numbers change or guest players join?",
      "faq.a11": "In amateur and youth handball, jersey numbers change constantly and youth players frequently help out. DAVID separates player identity from matchday jersey numbers so you can adjust numbers per match and add guest players without breaking your season stats.",

      "faq.q12": "Does play analysis work without AI and with an angled camera?",
      "faq.a12": "Yes! Using 4-point court calibration, you click four reference court points once so DAVID corrects even steeply angled balcony cameras. You can tag, organize, and review plays manually and with the Playbook tools completely without installing AI.",

      "faq.q13": "How can I save disk space with large match videos (Google Drive / USB)?",
      "faq.a13": "A full HD handball match easily takes several gigabytes. You can archive original full-game recordings on an external USB drive or your club's Google Drive while keeping your finished clips, stats, and locker-room packages lean inside DAVID. The built-in storage overview helps you spot large files quickly.",

      "faq.q14": "What should I do if an error happens or something seems broken?",
      "faq.a14": "Start by checking the built-in System Doctor (verifies FFmpeg, database, and backups) or restoring one of the automatic 7-day backups. If the issue persists, click 'Help → Report Issue': DAVID generates an anonymized AI-Fix-Ready debug bundle (zero videos!) in one click to email to scrum@carloslucas.de or attach to a GitHub Issue.",

      "faq.q15": "How can I give feedback, request features, or support/sponsor the project?",
      "faq.a15": "Feedback from real handball halls drives DAVID forward! Email scrum@carloslucas.de anytime or open an idea on GitHub. Club partnerships, translation feedback, and voluntary sponsorships to keep DAVID free and evolving are always warmly appreciated.",

      "faq.q16": "Which operating systems does DAVID run on?",
      "faq.a16": "The Desktop Studio with one-click launchers (start.bat / start_lan.bat) is primarily optimized for Windows 10 and Windows 11 (64-bit). Because the core uses Python, FastAPI, and standard web tech, experienced users can also run it on macOS or Linux. The Locker-Room App and Live Arena Tagger run cross-platform in any modern browser on iOS, iPadOS, Android, Windows, macOS, and Linux.",

      // --- Imprint Page ---
      "imprint.badge": "Legal & Transparency",
      "imprint.title": "Imprint & Terms of Use",
      "imprint.intro": "Legal notice pursuant to § 5 DDG (German Digital Services Act) along with our commitment to free amateur handball, disclaimer, privacy policy, and project support.",

      "imprint.operator_title": "Responsible for Content & Project",
      "imprint.operator_name": "Carlos Lucas",
      "imprint.operator_co": "c/o MDC#2385",
      "imprint.operator_street": "Welserstraße 3",
      "imprint.operator_city": "87463 Dietmannsried, Germany",
      "imprint.contact_title": "Contact",
      "imprint.contact_email_label": "E-Mail:",
      "imprint.contact_web_label": "Website:",

      "imprint.mission_title": "Mission: Free for Amateur Handball Worldwide",
      "imprint.mission_text": "DAVID 1.0 is a non-profit passion project built for amateur, grassroots, and youth handball worldwide. Clubs, coaches, goalkeeper coaches, youth volunteers, and schools may use DAVID permanently free of charge for non-commercial training and match analysis.",

      "imprint.commercial_title": "No Commercial Resale or Integration",
      "imprint.commercial_text": "Any commercial use, resale, rental, paid SaaS/hosting offering, or integration into commercial software or analytics products is strictly prohibited without prior express written permission from Carlos Lucas.",

      "imprint.warranty_title": "Disclaimer & No Warranty",
      "imprint.warranty_text": "DAVID 1.0 is provided free of charge 'as is', without warranty of any kind, express or implied. Despite careful testing and built-in auto-backups, no liability is assumed for data loss, downtime, inaccurate statistics, or indirect damages. Please keep regular independent backups of your important club videos and databases.",

      "imprint.privacy_title": "Website Privacy Notice",
      "imprint.privacy_text": "This project website is 100% static and uses zero external tracking scripts, zero advertising cookies, and zero third-party font CDNs. Only your preferred interface language is stored locally in your browser (localStorage). User videos are never uploaded to any server.",

      "imprint.sponsor_title": "Feedback, Feature Requests & Sponsoring",
      "imprint.sponsor_text": "Using DAVID at your club and have feature ideas, feedback, or interest in sponsoring or partnering with the project? I would love to hear from you!",
      "imprint.sponsor_btn_email": "Write to scrum@carloslucas.de",
      "imprint.sponsor_btn_github": "Visit GitHub Repository",
    },

    "pt-PT": {
      // --- Meta Titles & Descriptions ---
      "meta.title_home": "DAVID 1.0 — Análise de Vídeo de Andebol gratuita para clubes amadores",
      "meta.title_features": "Funcionalidades — DAVID 1.0 Análise de Vídeo de Andebol",
      "meta.title_download": "Descarregar e Instalar — DAVID 1.0",
      "meta.title_help": "Ajuda, Manuais e Suporte — DAVID 1.0",
      "meta.title_faq": "Perguntas Frequentes (FAQ) — DAVID 1.0",
      "meta.title_imprint": "Aviso Legal e Licença — DAVID 1.0",
      "meta.desc_home": "Análise de vídeo de andebol gratuita para clubes amadores: jogadas, mapa de remates 3×3 do guarda-redes, app de balneário offline, análise em direto e Reels.",
      "meta.desc_features": "As 8 funcionalidades do DAVID: IA em 2 fases, Turbo-GIF, calibração 4 pontos, mapa 3×3 do guarda-redes, Estúdio 9:16, estatísticas, app de balneário e envio QR.",
      "meta.desc_download": "Descarrega o DAVID 1.0 gratuitamente para Windows ou Mac, ou abre a App de Balneário offline e a Análise em Direto no iPad, tablet Android e telemóvel.",
      "meta.desc_help": "Manuais oficiais do DAVID em 4 idiomas (DE, EN, PT-PT, PT-BR) com 15 capturas de ecrã reais, guia interativo «Mostra-me» e pacote de diagnóstico 1-clique.",
      "meta.desc_faq": "16 respostas sobre o DAVID: custos, CPU sem NVIDIA, RGPD, App de Balneário offline no iPad, envio QR por telemóvel, análise em direto e clipes WhatsApp.",
      "meta.desc_imprint": "Aviso legal (§ 5 DDG), licença gratuita para o andebol amador sem fins lucrativos, proibição de uso comercial, privacidade sem rastreamento e contacto.",

      // --- Common ---
      "common.close": "Fechar",
      "common.zoom": "Ampliar",
      "common.learn_more": "Saber mais",
      "common.open_handbook": "Abrir manual",
      "common.back_top": "Voltar ao topo",

      // --- Navigation ---
      "nav.home": "Início",
      "nav.features": "Funcionalidades",
      "nav.download": "Descarregar",
      "nav.help": "Ajuda",
      "nav.faq": "FAQ",
      "nav.imprint": "Aviso Legal",
      "nav.open_app": "App de Balneário",
      "nav.github": "GitHub",
      "nav.menu_toggle": "Abrir ou fechar menu",
      "nav.lang_label": "Escolher idioma",

      // --- Footer ---
      "footer.mission": "Análise de vídeo de nível profissional gratuita para o andebol amador em todo o mundo — 100 % local, focada na privacidade e sem hardware caro.",
      "footer.links_title": "Navegação",
      "footer.resources_title": "Recursos",
      "footer.legal_title": "Legal e Contacto",
      "footer.handbook": "Manual Ilustrado",
      "footer.live_tagger": "Análise em Direto",
      "footer.report_bug": "Reportar erro (GitHub)",
      "footer.contact": "Contacto por e-mail",
      "footer.copyright": "© Carlos Lucas · DAVID 1.0 — Gratuito para clubes de andebol sem fins lucrativos.",
      "footer.privacy_note": "Este website não utiliza cookies de rastreamento nem envia vídeos de utilizadores.",

      // --- Home Page ---
      "home.hero_badge": "Análise de Vídeo de Andebol · Versão 1.0 · 100 % Gratuito",
      "home.hero_title": "Análise de vídeo profissional para todos os clubes de andebol amador.",
      "home.hero_subtitle": "O DAVID traz análise de jogadas, mapas de remates de guarda-redes, aplicação de balneário offline para iPad e telemóvel, análise em direto no pavilhão e vídeos para redes sociais para o portátil do teu clube — 100 % gratuito e local.",
      "home.cta_download": "Descarregar para Windows",
      "home.cta_all_devices": "Todos os 4 pacotes",
      "home.atmo_eyebrow": "Atmosfera Real de Pavilhão",
      "home.atmo_title": "Criado para o momento em que o jogo muda",
      "home.atmo_1_tag": "01 · Remate em Suspensão",
      "home.atmo_1_title": "Domina cada cruzamento e cada remate",
      "home.atmo_1_desc": "Identifica trajetórias, bloqueios e decisões de remate logo na primeira visualização.",
      "home.atmo_1_alt": "Remate em suspensão de andebol sobre bloco defensivo aos 6 metros",
      "home.atmo_2_tag": "02 · Guarda-redes e Baliza 3×3",
      "home.atmo_2_title": "Lê a defesa antes de o adversário rematar",
      "home.atmo_2_desc": "Zonas 3×3 da baliza mostram num segundo os cantos preferidos de cada atirador.",
      "home.atmo_2_alt": "Guarda-redes de andebol em grande defesa no ângulo superior",
      "home.atmo_3_tag": "03 · Banco e Balneário",
      "home.atmo_3_title": "Marca ao vivo, ajusta ao intervalo",
      "home.atmo_3_desc": "Marcação rápida no telemóvel junto ao campo e mapa de calor pronto no tablet no balneário.",
      "home.atmo_3_alt": "Treinador adjunto junto ao campo com telemóvel em contra-ataque",
      "home.cta_app": "Abrir Web-App (Balneário)",
      "home.cta_features": "Ver todas as funcionalidades",
      "home.trust_free": "100 % Gratuito",
      "home.trust_nogpu": "Sem GPU necessária",
      "home.trust_local": "100 % Local e RGPD",
      "home.trust_langs": "4 Idiomas",
      "home.hero_img_alt": "Interface principal do DAVID 1.0 com leitor de vídeo de andebol, linha temporal e análise de jogadas",
      "home.hero_img_caption": "Estúdio DAVID 1.0 — Vídeo, linha temporal, jogadas e dados num só ecrã",

      // Tactical Motion Hero Plays, Telemetry Strip & Before/After Vision
      "home.play_0": "1. Cruzamento e Remate",
      "home.play_1": "2. Penetração aos 6m",
      "home.play_2": "3. Ângulo Ponta Direita",
      "home.tel_1_label": "Custo para clubes amadores",
      "home.tel_1_sub": "Sem subscrição, sem marca de água",
      "home.tel_2_label": "Local no teu equipamento",
      "home.tel_2_sub": "Conforme RGPD, 0 envios para a nuvem",
      "home.tel_3_label": "Matriz precisa da baliza",
      "home.tel_3_sub": "Defesas e eficácia ao vivo",
      "home.tel_4_label": "Idiomas técnicos de Andebol",
      "home.tel_4_sub": "DE · EN · PT-PT · PT-BR",
      "home.vision_eyebrow": "Visão Tática · Antes / Depois",
      "home.vision_title": "Do vídeo inclinado do pavilhão à análise televisiva",
      "home.vision_desc": "Arrasta o controlo para comparar a filmagem normal do pavilhão com a calibração de 4 pontos, zonas 3×3 e trajetórias no DAVID.",
      "home.vision_before": "Vídeo bruto (Bancada)",
      "home.vision_after": "Visão Tática DAVID",
      "home.vision_hint": "Arrastar ou usar as setas",
      "home.vision_meta_1": "Homografia de 4 pontos sem IA",
      "home.vision_meta_2": "Grelha 3×3 da baliza e ângulo",
      "home.vision_meta_3": "Corre em qualquer portátil",

      // DAVID Acronym (English across all languages: Dynamic Assessment, Video, Insights & Data)
      "home.acronym_title": "O que significa D · A · V · I · D?",
      "home.acronym_d1_letter": "D",
      "home.acronym_d1_word": "Dynamic",
      "home.acronym_d1_desc": "Análise de jogo dinâmica e rápida no portátil, tablet ou telemóvel.",
      "home.acronym_a_letter": "A",
      "home.acronym_a_word": "Assessment",
      "home.acronym_a_desc": "Jogadas ofensivas, defesa, mapa de remates do GR e estatísticas On/Off.",
      "home.acronym_v_letter": "V",
      "home.acronym_v_word": "Video",
      "home.acronym_v_desc": "Cortes precisos, desenhos táticos no ecrã e vídeos verticais 9:16.",
      "home.acronym_i_letter": "I",
      "home.acronym_i_word": "Insights",
      "home.acronym_i_desc": "Informação clara ao intervalo, no balneário e por WhatsApp.",
      "home.acronym_d2_letter": "D",
      "home.acronym_d2_word": "Data",
      "home.acronym_d2_desc": "Eficácia de remate, defesas e tendências da época guardadas localmente.",

      // David vs. Goliath Story
      "home.story_badge": "A História do DAVID",
      "home.story_title": "David contra Golias — Ferramentas profissionais para o pavilhão do teu clube",
      "home.story_text": "Os clubes de topo gastam milhares de euros por época em subscrições de análise de vídeo e câmaras fixas. Os clubes amadores e de formação entram no pavilhão com um tripé, um telemóvel e muita paixão pelo andebol. O DAVID nasceu para eles: análise profissional gratuita, sem subscrições, sem nuvem obrigatória e sem placa gráfica dispendiosa.",

      // Role Showcase
      "home.roles_badge": "Feito para Todo o Clube",
      "home.roles_title": "Uma ferramenta — quatro perspetivas do dia de jogo",
      "home.roles_subtitle": "Escolhe o teu papel e descobre como o DAVID simplifica o teu dia a dia no andebol:",

      "home.role_coach_tab": "Treinador e Adjunto",
      "home.role_coach_title": "Analisar mais depressa, treinar com clareza",
      "home.role_coach_tagline": "Da gravação do jogo à reunião no balneário pronta em poucos minutos.",
      "home.role_coach_b1": "Playbook e calibração de 4 pontos funcionam mesmo sem IA e com câmara inclinada na bancada.",
      "home.role_coach_b2": "Desenha setas, zonas e notas nos lances e exporta um pacote offline para apresentar no iPad no balneário.",
      "home.role_coach_b3": "Estatísticas On/Off (+/-), eficácia de remate por posição (PE, LE, C, LD, PD, PV) e balanço da época num clique.",
      "home.role_coach_b4": "Partilha plantéis, dorsais e jogadas com o treinador adjunto num único ficheiro .davidteam.",

      "home.role_gk_tab": "Guarda-redes e Treinador de GR",
      "home.role_gk_title": "Ler cada canto da baliza, preparar cada defesa",
      "home.role_gk_tagline": "Do mapa de remates 3×3 em direto ao intervalo até ao estudo do adversário.",
      "home.role_gk_b1": "Mapa de remates 3×3 interativo com golos sofridos, defesas e eficácia do guarda-redes por zona.",
      "home.role_gk_b2": "Regista o mapa de calor em direto no tablet ou telemóvel junto ao banco — sem precisar de portátil.",
      "home.role_gk_b3": "Filtra todos os remates de um adversário específico (ex.: #9 Lateral Esquerdo) com um só clique.",
      "home.role_gk_b4": "Envia clipes curtos dos cantos preferidos dos rematadores diretamente por WhatsApp para o guarda-redes.",

      "home.role_parent_tab": "Pais e Formação",
      "home.role_parent_title": "Filmar sem complicações, proteger a privacidade",
      "home.role_parent_tagline": "Zero stress técnico na bancada — e 100 % proteção RGPD para escalões de formação.",
      "home.role_parent_b1": "Envia o vídeo do telemóvel sem fios por código QR no Wi-Fi do pavilhão diretamente para o portátil do treinador.",
      "home.role_parent_b2": "Todos os vídeos ficam 100 % locais no computador do clube — zero envios para a nuvem.",
      "home.role_parent_b3": "Clipes motivadores (< 12 MB) com feedback construtivo do treinador diretamente por WhatsApp.",
      "home.role_parent_b4": "Interface intuitiva em 4 idiomas com guia interativo «Mostra-me» para aprender rapidamente.",

      "home.role_insta_tab": "Redes Sociais e Clube",
      "home.role_insta_title": "Melhores momentos em minutos, não em horas",
      "home.role_insta_tagline": "Transforma a gravação normal do jogo em Reels verticais, Stories e resumos do clube.",
      "home.role_insta_b1": "Estúdio Instagram 9:16 integrado com enquadramento vertical inteligente, marcador e cores do clube.",
      "home.role_insta_b2": "Junta os melhores golos, defesas e contra-ataques diretamente a partir das etiquetas do jogo.",
      "home.role_insta_b3": "Exportação otimizada para Instagram Reels, TikTok, YouTube Shorts e grupos de WhatsApp.",
      "home.role_insta_b4": "Ideal para valorizar patrocinadores, divulgar jornadas e captar novos atletas para o andebol.",

      // 6 Highlight Cards
      "home.highlights_badge": "Destaques",
      "home.highlights_title": "Tudo o que uma equipa de andebol precisa realmente",
      "home.highlights_subtitle": "Criado a partir da rotina real de pavilhão — sem peso desnecessário nem subscrições.",

      "home.hl_ai_title": "IA em 2 Fases e Turbo-GIF",
      "home.hl_ai_desc": "Apoio opcional de IA e pré-visualização ultra-rápida com caixa vermelha no atleta — sem placa gráfica NVIDIA.",
      "home.hl_playbook_title": "Playbook e Calibração 4 Pontos",
      "home.hl_playbook_desc": "Desenha trajetórias e jogadas com perspetiva real no campo — mesmo sem IA e com câmara de bancada.",
      "home.hl_kabine_title": "App de Balneário (iPad e Telemóvel)",
      "home.hl_kabine_desc": "Apresenta lances de pé no balneário: gestos de deslizar, desenho tático no ecrã e PWA 100 % offline.",
      "home.hl_livetag_title": "Análise em Direto no Pavilhão",
      "home.hl_livetag_desc": "Regista golos, defesas, contra-ataques e mapa 3×3 do guarda-redes durante o jogo e sincroniza depois com o vídeo.",
      "home.hl_stats_title": "Estatísticas da Época e On/Off",
      "home.hl_stats_desc": "Acompanha eficácia de remate, eficácia do guarda-redes, falhas técnicas, +/- e boletim de jogo ao longo da época.",
      "home.hl_team_title": "Envio QR por Telemóvel e .davidteam",
      "home.hl_team_desc": "Transfere vídeos sem fios do telemóvel para o PC e partilha plantéis e jogadas num único ficheiro.",
      "home.highlights_cta": "Explorar as 8 áreas de funcionalidades em detalhe →",

      // 4 Screenshot Showcase
      "home.gallery_badge": "Capturas de Ecrã",
      "home.gallery_title": "Vê o DAVID 1.0 na prática",
      "home.gallery_subtitle": "Clica em qualquer imagem para ver todos os pormenores em ecrã inteiro.",
      "home.shot1_title": "Estúdio de Análise e Linha Temporal",
      "home.shot1_caption": "Leitor de vídeo, etiquetas rápidas, marcador e lista de lances num só ecrã.",
      "home.shot1_alt": "Captura de ecrã do estúdio principal do DAVID 1.0 com vídeo e barra de análise",
      "home.shot2_title": "Playbook e Calibração de 4 Pontos",
      "home.shot2_caption": "Perspetiva rigorosa do campo para jogadas e movimentações — mesmo sem IA.",
      "home.shot2_alt": "Captura de ecrã da calibração de 4 pontos e vista tática no DAVID 1.0",
      "home.shot3_title": "Análise em Direto e Mapa do GR",
      "home.shot3_caption": "Mapa de remates 3×3 e eventos em direto prontos para a palestra do intervalo.",
      "home.shot3_alt": "Captura de ecrã da análise em direto com mapa de remates 3x3 do guarda-redes",
      "home.shot4_title": "App de Balneário em Tablet e Telemóvel",
      "home.shot4_caption": "Apresentação tática pronta a funcionar sem internet no balneário.",
      "home.shot4_alt": "Captura de ecrã da aplicação de balneário DAVID num tablet",

      // Final Sponsoring / Feedback Banner
      "home.cta_banner_badge": "De Gente do Andebol para o Andebol",
      "home.cta_banner_title": "Pronto para analisar o próximo jogo — ou tens ideias para o DAVID?",
      "home.cta_banner_text": "O DAVID continuará gratuito para o andebol amador. Feedback, sugestões de funcionalidades, melhorias de tradução e patrocínios são sempre muito bem-vindos!",
      "home.cta_banner_btn_download": "Começar gratuitamente",
      "home.cta_banner_btn_feedback": "Feedback e Patrocínio",
      "home.cta_banner_btn_github": "Ver no GitHub",

      // --- Features Page ---
      "features.badge": "Funcionalidades em Detalhe",
      "features.title": "Oito ferramentas criadas para elevar a tua semana de andebol",
      "features.intro": "Da primeira gravação ao mapa de calor ao intervalo, estatísticas da época e Reels para Instagram: cada módulo do DAVID 1.0 foi pensado para a rapidez dos clubes amadores.",

      "features.f1_badge": "01 · IA e Velocidade",
      "features.f1_title": "IA em 2 Fases e Turbo-GIF com Caixa Vermelha",
      "features.f1_lead": "Não precisas de um computador de topo: usa o DAVID sem IA ou ativa a IA leve em 2 fases num processador normal.",
      "features.f1_b1": "A Fase 1 deteta rapidamente momentos relevantes; a Fase 2 aprofunda apenas onde realmente precisas.",
      "features.f1_b2": "A pré-visualização Turbo-GIF assinala rematadores e atletas com uma caixa vermelha nítida para revisão veloz.",
      "features.f1_b3": "Funciona de forma fluida em portáteis Windows comuns — sem placa gráfica NVIDIA obrigatória.",
      "features.f1_b4": "A marcação manual rápida por atalhos de teclado está sempre pronta para controlo imediato.",
      "features.f1_img_alt": "Análise IA do DAVID 1.0 e pré-visualização Turbo-GIF com caixa vermelha",
      "features.f1_img_caption": "IA em 2 Fases e Turbo-GIF com caixa vermelha sobre o atleta",

      "features.f2_badge": "02 · Tática e Perspetiva",
      "features.f2_title": "Playbook e Calibração de 4 Pontos — Sem Precisar de IA",
      "features.f2_lead": "Na maioria dos pavilhões a câmara fica de lado na bancada. Com 4 cliques nas linhas do campo, o DAVID corrige a perspetiva.",
      "features.f2_b1": "A homografia de 4 pontos calibra qualquer campo em 15 segundos, seja qual for o ângulo da câmara.",
      "features.f2_b2": "Cria o playbook do clube: cruzamentos, bloqueios ofensivos, entradas do pivô e ataque 7x6 em baliza aberta.",
      "features.f2_b3": "Anota lances com trajetórias, linhas de passe, bloco defensivo e zonas de ataque.",
      "features.f2_b4": "Funciona 100 % localmente e sem instalar módulos opcionais de IA.",
      "features.f2_img_alt": "Playbook e calibração de 4 pontos num campo de andebol no DAVID",
      "features.f2_img_caption": "Calibração de 4 pontos rigorosa e playbook personalizado do clube",

      "features.f3_badge": "03 · Análise de Guarda-redes",
      "features.f3_title": "Mapa de Remates 3×3 e Mapa de Calor em Direto ao Intervalo",
      "features.f3_lead": "Descobre em segundos para onde remata a primeira linha adversária — logo no intervalo e não três dias depois.",
      "features.f3_b1": "Grelha clássica 3×3 na baliza com golos, defesas e remates falhados, incluindo percentagens por zona.",
      "features.f3_b2": "Filtra por dorsal do rematador, posição (PE, LE, C, LD, PD, PV, 7m, CA) ou 1.ª e 2.ª parte.",
      "features.f3_b3": "Regista o mapa de calor em direto no tablet ou telemóvel diretamente no pavilhão.",
      "features.f3_b4": "Exporta mapas claros para o balneário, treino específico de guarda-redes e preparação de jogos.",
      "features.f3_img_alt": "Mapa de remates 3x3 do guarda-redes e mapa de calor ao intervalo no DAVID 1.0",
      "features.f3_img_caption": "Mapa de remates 3×3 do guarda-redes e análise em direto ao intervalo",

      "features.f4_badge": "04 · Clipes e Comunicação",
      "features.f4_title": "Estúdio Instagram 9:16 e Clipes de Feedback WhatsApp",
      "features.f4_lead": "Leva o feedback diretamente ao telemóvel dos atletas e dá visibilidade profissional ao teu clube nas redes sociais.",
      "features.f4_b1": "O Clipe de Feedback WhatsApp comprime automaticamente abaixo de 12 MB para envio instantâneo nos grupos da equipa.",
      "features.f4_b2": "O Estúdio Instagram 9:16 gera vídeos verticais com recorte dinâmico, foco na jogada e marcador.",
      "features.f4_b3": "Feedback individual para atletas da formação ou guarda-redes, incluindo pausas com desenho tático.",
      "features.f4_b4": "Reúne os melhores golos, defesas e contra-ataques num resumo pronto a publicar.",
      "features.f4_img_alt": "Estúdio Instagram 9:16 e exportação de clipes no DAVID 1.0",
      "features.f4_img_caption": "Estúdio vertical 9:16 e clipes compactos para WhatsApp (< 12 MB)",

      "features.f5_badge": "05 · Números e Evolução",
      "features.f5_title": "Estatísticas da Época, Boletim de Jogo e On/Off",
      "features.f5_lead": "Une a intuição de treinador aos números reais: acompanha a evolução da equipa ao longo de toda a época.",
      "features.f5_b1": "Cálculo automático de golos, remates falhados, eficácia de remate, defesas, eficácia do guarda-redes, falhas técnicas e exclusões (2 min).",
      "features.f5_b2": "Indicadores On/Off (+/-) mostram que combinações e sistemas defensivos realmente resultam.",
      "features.f5_b3": "Lida facilmente com trocas de dorsais e atletas convidados em cada jornada.",
      "features.f5_b4": "Exportação limpa de estatísticas e resumo compatível com o boletim de jogo.",
      "features.f5_img_alt": "Estatísticas da época e análise On/Off no DAVID 1.0",
      "features.f5_img_caption": "Tendências da época, eficácia de remate e análise On/Off num só ecrã",

      "features.f6_badge": "06 · Mobilidade no Pavilhão",
      "features.f6_title": "App de Balneário (iPad/Android) e Análise em Direto",
      "features.f6_lead": "Muitos pavilhões não têm Wi-Fi nem rede móvel no balneário. A PWA offline do DAVID foi criada exatamente para isso.",
      "features.f6_b1": "Adiciona a App de Balneário ao ecrã inicial uma vez — depois funciona 100 % offline em qualquer pavilhão.",
      "features.f6_b2": "Navegação por gestos em telemóvel e tablet, câmara lenta e desenho tático direto com o dedo.",
      "features.f6_b3": "Análise em Direto com cronómetro para golos, defesas, contra-ataques, descontos de tempo e remates 3×3.",
      "features.f6_b4": "Importa o ficheiro .davidtags no PC e sincroniza com o apito inicial do vídeo em 1 clique.",
      "features.f6_img_alt": "App de Balneário DAVID e Análise em Direto num tablet",
      "features.f6_img_caption": "App de Balneário 100 % offline e Análise em Direto para iPad e Android",

      "features.f7_badge": "07 · Trabalho em Equipa",
      "features.f7_title": "Envio QR sem Fios pelo Telemóvel e Partilha .davidteam",
      "features.f7_lead": "Esquece cabos perdidos e plantéis reescritos à mão: o DAVID liga telemóvel, treinador principal e adjunto sem esforço.",
      "features.f7_b1": "Mostra o código QR no PC, lê com a câmara do telemóvel e transfere o vídeo do jogo pelo Wi-Fi local.",
      "features.f7_b2": "Funciona em iOS e Android sem instalar nenhuma aplicação extra — diretamente no navegador.",
      "features.f7_b3": "Exporta o plantel completo, posições, jogadas e definições num só ficheiro .davidteam.",
      "features.f7_b4": "O treinador adjunto importa o ficheiro num clique e fica pronto a trabalhar de imediato.",
      "features.f7_img_alt": "Janela de envio de vídeo sem fios por código QR no DAVID 1.0",
      "features.f7_img_caption": "Lê o código QR e envia vídeos do telemóvel pelo Wi-Fi local",

      "features.f8_badge": "08 · Fiabilidade e Suporte",
      "features.f8_title": "Assistente de 60s, Doutor do Sistema, Cópias de 7 Dias e Debug 1-Clique",
      "features.f8_lead": "A tecnologia deve ajudar e nunca empatar. O DAVID protege os teus dados automaticamente e facilita qualquer pedido de ajuda.",
      "features.f8_b1": "Assistente inicial de 60 segundos configura idioma, equipa e primeiros passos sem complicações.",
      "features.f8_b2": "Doutor do Sistema integrado verifica FFmpeg, espaço em disco, base de dados e serviços locais num clique.",
      "features.f8_b3": "Cópias de segurança automáticas de 7 dias protegem a base de dados em segundo plano.",
      "features.f8_b4": "«Reportar problema» em 1 clique cria um pacote de diagnóstico AI-Fix-Ready sem vídeos para suporte rápido.",
      "features.f8_img_alt": "Janela de reportar problema do DAVID 1.0 com pacote de diagnóstico",
      "features.f8_img_caption": "Reportar problema em 1 clique, Doutor do Sistema e cópias automáticas de 7 dias",

      "features.cta_title": "Convencido? Em 5 minutos o DAVID corre no teu portátil.",
      "features.cta_text": "Descarrega o DAVID gratuitamente ou experimenta já a App de Balneário no navegador.",
      "features.cta_download": "Ir para Descarregar e Instalar",
      "features.cta_help": "Consultar Manuais",

      // --- Download Page ---
      "download.badge": "Descarregar e Início Rápido",
      "download.title": "Descarregar o DAVID 1.0 e começar",
      "download.intro": "Versão completa de estúdio para Windows mais Web-App offline (PWA) imediata para iPad, tablet Android e telemóvel — sempre gratuita para o andebol amador.",

      "download.win_badge": "Estúdio Desktop · Recomendado para Análise e Corte",
      "download.win_title": "DAVID 1.0 para Windows PC",
      "download.win_desc": "O estúdio completo corre localmente no teu computador. Os vídeos nunca saem do teu PC — sem conta, sem nuvem e sem custos recorrentes.",
      "download.win_btn_github": "Ver no GitHub e Versões",
      "download.win_btn_zip": "Descarregar ZIP mais recente",
      "download.win_req_title": "Requisitos do Sistema",
      "download.win_req_os": "Windows 10 ou Windows 11 (64 bits)",
      "download.win_req_py": "Python 3.10 ou superior (gratuito em python.org)",
      "download.win_req_ffmpeg": "FFmpeg para cortes rápidos de vídeo (explicado passo a passo no manual)",
      "download.win_req_gpu": "Sem placa gráfica NVIDIA necessária — funciona bem em portáteis comuns!",
      "download.win_note": "Dica: Extrai o DAVID para uma pasta curta sem carateres especiais, por exemplo C:\\DAVID.",

      "download.steps_title": "Pronto a funcionar em 3 passos simples",
      "download.steps_subtitle": "Sem definições complexas de servidor — basta extrair, iniciar e analisar.",
      "download.step1_title": "1. Extrair e instalar dependências",
      "download.step1_desc": "Extrai o ficheiro ZIP do GitHub, abre o terminal na pasta do DAVID e instala os pacotes base uma única vez:",
      "download.step1_cmd": "pip install -r requirements.txt",
      "download.step2_title": "2. Iniciar com duplo clique",
      "download.step2_desc": "Executa start.bat para uso local no portátil — ou start_lan.bat para enviar vídeos sem fios pelo telemóvel (código QR) e ligar tablets no Wi-Fi local.",
      "download.step2_cmd": "start.bat   (ou start_lan.bat para Wi-Fi / envio QR)",
      "download.step3_title": "3. Assistente de 60s e IA Nível B opcional",
      "download.step3_desc": "O navegador abre o DAVID automaticamente. O assistente de 60 segundos configura idioma e equipa. Podes adicionar a IA Nível B opcional quando quiseres.",
      "download.step3_cmd": "http://127.0.0.1:8765",

      "download.pwa_badge": "Móvel e PWA Offline · Sem Instalação na Loja",
      "download.pwa_title": "App de Balneário e Análise em Direto (iPad e Telemóvel)",
      "download.pwa_desc": "Abre a Web-App no teu tablet ou telemóvel e adiciona-a ao ecrã inicial uma vez. A partir daí funciona 100 % offline mesmo num balneário sem rede!",
      "download.pwa_btn_app": "Abrir App de Balneário",
      "download.pwa_btn_tagger": "Abrir Análise em Direto",
      "download.pwa_ios_title": "iPhone e iPad (Safari)",
      "download.pwa_ios_steps": "Abre a ligação acima no Safari → toca no ícone Partilhar → escolhe «Ecrã principal» → toca em «Adicionar».",
      "download.pwa_android_title": "Android (Chrome / Edge)",
      "download.pwa_android_steps": "Abre a ligação acima no Chrome → toca no menu (⋮) → escolhe «Instalar aplicação» ou «Adicionar ao ecrã inicial».",
      "download.pwa_offline_note": "O idioma escolhido neste website é herdado automaticamente pela App de Balneário.",

      "download.team_badge": "Para Equipas Técnicas",
      "download.team_title": "Arranque rápido para o Adjunto com .davidteam",
      "download.team_desc": "Trabalham em equipa técnica? Só um treinador precisa de criar o plantel, dorsais e jogadas — os restantes importam tudo em 5 segundos.",
      "download.team_b1": "No estúdio DAVID, abre Equipa → clica em «Exportar equipa (.davidteam)».",
      "download.team_b2": "Envia o pequeno ficheiro por WhatsApp, e-mail ou pen USB ao treinador adjunto.",
      "download.team_b3": "O adjunto importa o ficheiro no assistente ou no menu Equipa — pronto!",

      // Smart device-detected downloads & 4 pre-configured packages (PT-PT Andebol)
      "download.smart_eyebrow": "Detetado automaticamente para o teu dispositivo",
      "download.smart_switch_label": "Escolher outro dispositivo:",
      "download.smart_pill_windows": "Windows PC",
      "download.smart_pill_mac": "Mac",
      "download.smart_pill_tablet": "iPad / Tablet",
      "download.smart_pill_phone": "iPhone / Telemóvel",

      "download.smart_win_badge": "Estúdio Completo · 1 Clique sem administrador",
      "download.smart_win_title": "Transferir DAVID 1.0 para Windows",
      "download.smart_win_desc": "Basta transferir, fazer duplo clique e carregar em «Instalar Agora». O Python, o FFmpeg e o atalho no Ambiente de Trabalho ficam configurados automaticamente!",
      "download.smart_win_btn": "Transferir DAVID-Setup.exe (~140 KB)",
      "download.smart_win_btn_offline": "Pacote Offline Completo (GitHub Releases)",
      "download.smart_win_s1": "1. Abrir ficheiro",
      "download.smart_win_s2": "2. Clicar «Instalar Agora»",
      "download.smart_win_s3": "3. Pronto a usar!",
      "download.smart_win_shield_title": "Se o Windows mostrar um aviso azul (SmartScreen):",
      "download.smart_win_shield_desc": "É normal em programas gratuitos novos sem certificado comercial caro. Clica em «Mais informações» e depois em «Executar na mesma».",

      "download.smart_mac_badge": "Estúdio Completo · Apple Silicon & Intel",
      "download.smart_mac_title": "Transferir DAVID 1.0 para Mac",
      "download.smart_mac_desc": "Um duplo clique instala o DAVID na pasta Aplicações (DAVID 1.0.app) e verifica o Python e o FFmpeg automaticamente.",
      "download.smart_mac_btn": "Transferir DAVID para Mac",
      "download.smart_mac_btn_dmg": "macOS .dmg (GitHub Releases)",
      "download.smart_mac_tip": "Dica no primeiro arranque: botão direito no ficheiro → «Abrir», caso o macOS peça confirmação.",

      "download.smart_ipad_badge": "Pacote Tablet · Pré-configurado para o Balneário",
      "download.smart_ipad_title": "DAVID Balneário para iPad",
      "download.smart_ipad_desc": "Pensado para o intervalo na horizontal: ferramentas grandes de desenho tático com o dedo, clips e uso 100 % offline.",
      "download.smart_ipad_btn": "Abrir DAVID Balneário",
      "download.smart_ipad_step1": "1. No Safari, toca em Partilhar (canto superior direito).",
      "download.smart_ipad_step2": "2. Escolhe «Adicionar ao ecrã principal» → «Adicionar». Pronto!",

      "download.smart_android_tablet_badge": "Pacote Tablet · Pré-configurado para o Balneário",
      "download.smart_android_tablet_title": "DAVID Balneário para Tablet Android",
      "download.smart_android_tablet_desc": "Controlos grandes para tática e vídeo ao intervalo — instala como aplicação própria offline no ecrã principal.",
      "download.smart_android_tablet_btn": "Instalar App agora",
      "download.smart_android_tablet_open": "Abrir DAVID Balneário",
      "download.smart_android_tablet_tip": "Se não surgir diálogo: toca no menu (⋮) → «Instalar aplicação».",

      "download.smart_iphone_badge": "Pacote Telemóvel · Uso com uma mão no Pavilhão",
      "download.smart_iphone_title": "DAVID Pavilhão para iPhone",
      "download.smart_iphone_desc": "Pronto junto à linha: botões grandes para golos, defesas e cantos da baliza 3×3 mais mapa de calor ao intervalo — 100 % offline!",
      "download.smart_iphone_btn": "Abrir DAVID Pavilhão",
      "download.smart_iphone_step1": "1. No Safari, toca em Partilhar (barra inferior).",
      "download.smart_iphone_step2": "2. Escolhe «Adicionar ao ecrã principal» → «Adicionar». Pronto!",

      "download.smart_android_phone_badge": "Pacote Telemóvel · Uso com uma mão no Pavilhão",
      "download.smart_android_phone_title": "DAVID Pavilhão para Telemóvel Android",
      "download.smart_android_phone_desc": "Otimizado para usar com o polegar no pavilhão: marcação ao vivo, mapa de remates do guarda-redes e envio QR — 100 % offline.",
      "download.smart_android_phone_btn": "Instalar App agora",
      "download.smart_android_phone_open": "Abrir DAVID Pavilhão",
      "download.smart_android_phone_tip": "Se não surgir diálogo: toca no menu (⋮) → «Instalar aplicação».",

      "download.pkgs_title": "Quatro pacotes dedicados — o formato certo para cada equipamento",
      "download.pkgs_subtitle": "Partilha facilmente o pacote ideal com o treinador adjunto, treinador de guarda-redes ou pais.",
      "download.pkg_win_title": "Windows PC (Estúdio Completo)",
      "download.pkg_win_desc": "DAVID-Setup.exe com Python e FFmpeg automáticos, corte de vídeo, mapa 3×3, jogadas e vídeos 9:16.",
      "download.pkg_mac_title": "Mac (Estúdio Completo)",
      "download.pkg_mac_desc": "Instalador de 1 clique cria DAVID 1.0.app em Aplicações — inclui DMG offline no GitHub.",
      "download.pkg_tablet_title": "Tablet / iPad — DAVID Balneário",
      "download.pkg_tablet_desc": "App horizontal com ícone próprio para desenhos táticos e clips ao intervalo em modo avião.",
      "download.pkg_phone_title": "Telemóvel / iPhone — DAVID Pavilhão",
      "download.pkg_phone_desc": "App vertical para marcação ao vivo no pavilhão e partilha rápida.",
      "download.pkg_open": "Escolher",

      "download.expert_summary": "Para utilizadores avançados: instalação ZIP manual, código-fonte e opção IA Fase B",

      // --- Help Page ---
      "help.badge": "Ajuda, Manuais e Suporte",
      "help.title": "Começa depressa, consulta o manual ou pede ajuda",
      "help.intro": "Quer seja o teu primeiro jogo, uma dúvida tática ou um erro inesperado: consulta os nossos manuais ilustrados em 4 idiomas ou fala diretamente com o criador.",

      "help.handbooks_badge": "Documentação Ilustrada · 15 Capturas Reais",
      "help.handbooks_title": "Manuais Oficiais do DAVID em 4 Idiomas",
      "help.handbooks_desc": "Cada manual traz guias passo a passo com imagens, terminologia autêntica da tua região e um prático glossário de A a Z.",
      "help.hb_de_title": "Manual Alemão (DE)",
      "help.hb_de_desc": "Manual completo em alemão com 15 capturas de ecrã e fluxos práticos.",
      "help.hb_en_title": "Manual Inglês (EN)",
      "help.hb_en_desc": "Manual completo em inglês sobre estúdio, playbook, mapas de guarda-redes e PWA.",
      "help.hb_pt_pt_title": "Manual Português de Portugal (PT-PT)",
      "help.hb_pt_pt_desc": "Português europeu rigoroso com terminologia oficial de Andebol (FAP).",
      "help.hb_pt_br_title": "Manual Português do Brasil (PT-BR)",
      "help.hb_pt_br_desc": "Versão dedicada ao Brasil com a terminologia oficial brasileira da modalidade.",
      "help.hb_open_current": "Abrir manual no meu idioma",
      "help.hb_pdf_tip": "Dica PDF: No manual aberto, prime Ctrl+P (ou Cmd+P) e escolhe «Guardar como PDF» — perfeito para imprimir ou levar para o pavilhão!",

      "help.walkthrough_badge": "Integrado no DAVID",
      "help.walkthrough_title": "Guia Interativo «Mostra-me» dentro da Aplicação",
      "help.walkthrough_desc": "Nem precisas de sair do ecrã de trabalho: clica em «Ajuda» no topo direito e inicia o percurso interativo «Mostra-me» para qualquer tarefa.",
      "help.walkthrough_b1": "Destaca o botão exato no teu ecrã e orienta-te passo a passo até ao resultado.",
      "help.walkthrough_b2": "Inclui glossário pesquisável de A a Z e resolução de problemas nos 4 idiomas.",
      "help.walkthrough_b3": "Disponível 100 % offline — mesmo sem ligação à internet no pavilhão.",

      "help.quickstart_title": "A tua primeira jornada em 4 passos",
      "help.quickstart_subtitle": "Do vídeo do jogo até à primeira palestra no balneário:",
      "help.qs1_title": "1. Carregar o vídeo do jogo",
      "help.qs1_desc": "Escolhe o ficheiro no computador ou transfere-o sem fios por código QR a partir do telemóvel.",
      "help.qs2_title": "2. Marcar lances e remates",
      "help.qs2_desc": "Regista golos, defesas, contra-ataques e jogadas — ou importa o ficheiro .davidtags da análise em direto.",
      "help.qs3_title": "3. Analisar e desenhar",
      "help.qs3_desc": "Consulta o mapa de remates 3×3 do guarda-redes, desenha setas táticas e seleciona 8 a 12 lances-chave.",
      "help.qs4_title": "4. Partilhar e apresentar",
      "help.qs4_desc": "Exporta um pacote de balneário para o iPad ou envia clipes de feedback por WhatsApp (< 12 MB).",

      "help.support_badge": "Suporte e Reporte de Erros",
      "help.support_title": "Algo não funciona? Reporta em 1 clique — ajudamos depressa!",
      "help.support_desc": "O DAVID traz a ferramenta «Reportar problema», que recolhe automaticamente os dados técnicos num pacote AI-Fix-Ready para corrigir qualquer falha rapidamente.",
      "help.bug_howto_title": "Como funciona o Pacote de Diagnóstico 1-Clique",
      "help.bug_howto_desc": "No DAVID, abre «Ajuda → Reportar problema», escolhe o sintoma, copia o relatório num clique ou descarrega o ficheiro ZIP e envia por e-mail ou GitHub Issue.",
      "help.bug_privacy_title": "Garantia de Privacidade",
      "help.bug_privacy_desc": "O pacote de diagnóstico nunca inclui vídeos, fotos de atletas nem nomes privados — apenas registos técnicos e erros anonimizados.",
      "help.bug_btn_email": "Enviar e-mail (scrum@carloslucas.de)",
      "help.bug_btn_github": "Abrir GitHub Issue",
      "help.bug_btn_faq": "Ver Perguntas Frequentes",
      "help.bug_img_alt": "Captura de ecrã da janela de reportar problema no DAVID 1.0",
      "help.bug_img_caption": "«Reportar problema» em 1 clique com Garantia de Privacidade e pacote AI-Fix-Ready",

      // --- FAQ Page ---
      "faq.badge": "Perguntas Frequentes",
      "faq.title": "Respostas sobre o DAVID 1.0",
      "faq.intro": "Tudo o que precisas de saber sobre custos, hardware, privacidade, iPad, Wi-Fi no pavilhão e fluxos de vídeo. Usa a pesquisa ou filtra por tema:",
      "faq.search_placeholder": "Pesquisar pergunta ou palavra-chave (ex.: GPU, iPad, RGPD, WhatsApp)...",
      "faq.search_label": "Pesquisar nas FAQ",
      "faq.cat_all": "Todas",
      "faq.cat_general": "Geral e Clube",
      "faq.cat_tech": "Técnica e PC",
      "faq.cat_mobile": "Móvel e Pavilhão",
      "faq.count_label": "{count} perguntas apresentadas",
      "faq.empty_title": "Nenhuma pergunta encontrada",
      "faq.empty_text": "Experimenta outro termo ou envia-nos a tua dúvida diretamente por e-mail!",
      "faq.empty_reset": "Limpar filtros",
      "faq.bottom_cta_title": "Não encontraste a tua resposta?",
      "faq.bottom_cta_text": "Consulta o manual ilustrado ou escreve-nos — teremos todo o gosto em ajudar e atualizar esta lista.",
      "faq.bottom_cta_help": "Abrir Ajuda e Manuais",
      "faq.bottom_cta_email": "Perguntar por e-mail",

      "faq.q1": "O DAVID é mesmo gratuito — e quanto ao uso comercial?",
      "faq.a1": "Sim! O DAVID 1.0 é 100 % gratuito para clubes amadores e de formação de andebol sem fins lucrativos, treinadores voluntários, árbitros e escolas em todo o mundo. Não existem subscrições, bloqueios pagos nem marcas de água. No entanto, a utilização comercial, revenda ou integração em produtos pagos é expressamente proibida sem autorização escrita prévia de Carlos Lucas.",

      "faq.q2": "Preciso de uma placa gráfica NVIDIA cara?",
      "faq.a2": "Não! Essa foi uma das prioridades do DAVID. Todas as ferramentas essenciais — leitor de vídeo, marcação, playbook, calibração de 4 pontos, mapa de remates 3×3 do guarda-redes, estatísticas, pacote de balneário, Estúdio 9:16 e clipes WhatsApp — correm fluidamente num portátil Windows normal com gráfica integrada. Até a IA em 2 fases opcional funciona em CPU.",

      "faq.q3": "Onde ficam guardados os meus vídeos — o DAVID cumpre o RGPD?",
      "faq.a3": "Todos os vídeos, bases de dados, nomes de atletas e estatísticas permanecem 100 % locais no teu computador ou disco externo. O DAVID nunca carrega vídeos para a nuvem, não faz rastreamento e não exige conta online. O clube mantém controlo total segundo o RGPD — essencial nos escalões de formação.",

      "faq.q4": "O DAVID funciona em iPad e tablets Android?",
      "faq.a4": "Sim! Para o balneário e para o banco no pavilhão existem a App de Balneário e a Análise em Direto como Web-App moderna (PWA). Funcionam em iPad, iPhone e Android diretamente no navegador ou como ícone no ecrã inicial. A edição pesada de vídeo e a IA opcional correm no PC Windows.",

      "faq.q5": "A App de Balneário funciona mesmo sem Wi-Fi no pavilhão?",
      "faq.a5": "Sim, a 100 %! Depois de abrires a App de Balneário ou a Análise em Direto uma vez com internet e a adicionares ao ecrã inicial, o dispositivo guarda a aplicação offline. Carregas o pacote preparado localmente no tablet e apresentas os lances no balneário mesmo sem Wi-Fi nem rede móvel.",

      "faq.q6": "Como passo um vídeo do telemóvel para o PC sem cabos?",
      "faq.a6": "Inicia o DAVID com start_lan.bat na mesma rede Wi-Fi do telemóvel e abre «Balneário → Vídeo do telemóvel (QR)». Lê o código QR com a câmara do telemóvel, escolhe o vídeo e envia: o ficheiro segue diretamente pelo Wi-Fi local para o portátil, sem cabos, sem nuvem e sem instalar aplicações.",

      "faq.q7": "O que são a Análise em Direto no Pavilhão e o Mapa de Calor ao Intervalo?",
      "faq.a7": "Com a Análise em Direto (/live-tag), registas no tablet ou telemóvel durante o jogo golos, defesas, contra-ataques e, no segundo separador, os cantos de cada remate na grelha 3×3 da baliza. Ao intervalo já tens um mapa de calor pronto por rematador adversário! Depois do jogo importas o ficheiro .davidtags no PC e sincronizas com o início da 1.ª parte num clique.",

      "faq.q8": "Como funcionam os Clipes de Feedback para WhatsApp?",
      "faq.a8": "Seleciona um ou vários lances marcados (com ou sem desenhos táticos) e clica em «Clipe de Feedback WhatsApp». O DAVID corta o lance com precisão e comprime-o automaticamente abaixo de 12 MB mantendo excelente nitidez — pronto a enviar no grupo da equipa ou diretamente ao atleta.",

      "faq.q9": "Qual é a diferença entre Português de Portugal (PT-PT) e Português do Brasil (PT-BR)?",
      "faq.a9": "A linguagem técnica da modalidade varia muito entre Portugal e o Brasil. Por isso o DAVID mantém dois glossários totalmente independentes: a versão PT-PT segue rigorosamente o vocabulário oficial da Federação de Andebol de Portugal (FAP) — como Andebol, Guarda-redes (GR), Lateral Esquerdo/Direito, Remate, Golos, 1.ª/2.ª parte, Desconto de tempo, Boletim de jogo e Baliza aberta — enquanto a versão PT-BR utiliza a terminologia oficial brasileira, sem misturar os dois mundos.",

      "faq.q10": "Como partilho plantel e jogadas com o meu treinador adjunto (.davidteam)?",
      "faq.a10": "Exporta a equipa no DAVID como um pequeno ficheiro .davidteam. Inclui o plantel, posições, dorsais habituais e todo o playbook do clube (sem ficheiros de vídeo pesados). O treinador adjunto importa esse ficheiro num clique e trabalha logo com a mesma estrutura.",

      "faq.q11": "O que acontece quando mudam os dorsais ou jogam atletas convidados?",
      "faq.a11": "No andebol amador e de formação os dorsais mudam frequentemente e há atletas de outros escalões a reforçar a equipa. O DAVID separa a identidade do atleta do dorsal de cada jornada: podes ajustar números jogo a jogo e adicionar convidados sem distorcer as estatísticas da época.",

      "faq.q12": "A análise de jogadas funciona sem IA e com câmara inclinada?",
      "faq.a12": "Sim! Com a calibração de 4 pontos clicas uma vez em quatro referências do campo e o DAVID corrige mesmo perspetivas muito inclinadas da bancada. Podes marcar, organizar e rever jogadas com o Playbook completamente sem instalar IA.",

      "faq.q13": "Como poupo espaço em disco com vídeos grandes (Google Drive / disco USB)?",
      "faq.a13": "Um jogo completo em Full HD ocupa facilmente vários gigabytes. Podes arquivar as gravações originais num disco USB externo ou no Google Drive do clube e manter no DAVID apenas os clipes curtos, estatísticas e pacotes de balneário. O painel de armazenamento integrado ajuda-te a gerir ficheiros grandes.",

      "faq.q14": "O que faço se surgir um erro ou algo parecer avariado?",
      "faq.a14": "Começa por abrir o Doutor do Sistema integrado (verifica FFmpeg, base de dados e cópias de segurança) ou restaura uma das cópias automáticas dos últimos 7 dias. Se o erro continuar, clica em «Ajuda → Reportar problema»: o DAVID gera em 1 clique um pacote de diagnóstico AI-Fix-Ready anonimizado (sem vídeos!) para enviares para scrum@carloslucas.de ou abrires um GitHub Issue.",

      "faq.q15": "Como posso dar feedback, sugerir funcionalidades ou patrocinar o projeto?",
      "faq.a15": "O feedback de quem vive no pavilhão é o motor do DAVID! Envia e-mail para scrum@carloslucas.de ou abre uma sugestão no GitHub. Parcerias com clubes, revisões de tradução e patrocínios voluntários para manter o desenvolvimento gratuito são sempre muito bem-vindos.",

      "faq.q16": "Em que sistemas operativos funciona o DAVID?",
      "faq.a16": "O Estúdio Desktop com arranque direto (start.bat / start_lan.bat) está otimizado principalmente para Windows 10 e Windows 11 (64 bits). Como assenta em Python, FastAPI e tecnologia web aberta, utilizadores experientes também podem executá-lo em macOS ou Linux. A App de Balneário e a Análise em Direto correm no navegador em iOS, iPadOS, Android, Windows, macOS e Linux.",

      // --- Imprint Page ---
      "imprint.badge": "Legal e Transparência",
      "imprint.title": "Aviso Legal e Condições de Utilização",
      "imprint.intro": "Informações legais nos termos do § 5 DDG (Lei Alemã dos Serviços Digitais), juntamente com o nosso compromisso com o andebol amador gratuito, isenção de responsabilidade e privacidade.",

      "imprint.operator_title": "Responsável pelo Conteúdo e Projeto",
      "imprint.operator_name": "Carlos Lucas",
      "imprint.operator_co": "c/o MDC#2385",
      "imprint.operator_street": "Welserstraße 3",
      "imprint.operator_city": "87463 Dietmannsried, Alemanha",
      "imprint.contact_title": "Contacto",
      "imprint.contact_email_label": "E-mail:",
      "imprint.contact_web_label": "Website:",

      "imprint.mission_title": "Missão: Gratuito para o Andebol Amador Mundial",
      "imprint.mission_text": "O DAVID 1.0 é um projeto sem fins lucrativos dedicado ao andebol amador, comunitário e de formação em todo o mundo. Clubes, treinadores, treinadores de guarda-redes, dirigentes voluntários e escolas podem utilizar o DAVID gratuitamente e sem limite de tempo para análise não comercial de treinos e jogos.",

      "imprint.commercial_title": "Proibição de Revenda ou Integração Comercial",
      "imprint.commercial_text": "Qualquer utilização comercial, revenda, aluguer, oferta como serviço pago (SaaS/alojamento) ou integração em software comercial de análise é estritamente proibida sem autorização expressa prévia por escrito de Carlos Lucas.",

      "imprint.warranty_title": "Isenção de Responsabilidade e Sem Garantia",
      "imprint.warranty_text": "O DAVID 1.0 é disponibilizado gratuitamente «tal como está» («as is»), sem qualquer garantia expressa ou implícita. Apesar do cuidado no desenvolvimento e das cópias de segurança automáticas, não é assumida responsabilidade por perda de dados, falhas técnicas, estatísticas incorretas ou danos indiretos. Guarda regularmente cópias independentes dos vídeos e bases de dados importantes do teu clube.",

      "imprint.privacy_title": "Privacidade neste Website",
      "imprint.privacy_text": "Este website é 100 % estático e não utiliza scripts de rastreamento, cookies publicitários nem tipos de letra de servidores externos. Apenas o idioma escolhido é guardado localmente no teu navegador (localStorage). Os vídeos dos utilizadores nunca são enviados para qualquer servidor.",

      "imprint.sponsor_title": "Feedback, Sugestões e Patrocínios",
      "imprint.sponsor_text": "Usas o DAVID no teu clube e tens ideias para novas funcionalidades, feedback prático ou interesse em patrocinar ou apoiar o projeto? Terei todo o gosto em receber a tua mensagem!",
      "imprint.sponsor_btn_email": "Escrever para scrum@carloslucas.de",
      "imprint.sponsor_btn_github": "Visitar Repositório GitHub",
    },

    "pt-BR": {
      // --- Meta Titles & Descriptions ---
      "meta.title_home": "DAVID 1.0 — Análise de Vídeo de Handebol gratuita para clubes amadores",
      "meta.title_features": "Recursos — DAVID 1.0 Análise de Vídeo de Handebol",
      "meta.title_download": "Download e Instalação — DAVID 1.0",
      "meta.title_help": "Ajuda, Manuais e Suporte — DAVID 1.0",
      "meta.title_faq": "Perguntas Frequentes (FAQ) — DAVID 1.0",
      "meta.title_imprint": "Aviso Legal e Licença — DAVID 1.0",
      "meta.desc_home": "Análise de vídeo de handebol gratuita para clubes amadores: jogadas, mapa de arremessos 3×3 do goleiro, app de vestiário offline, análise ao vivo e Reels.",
      "meta.desc_features": "Os 8 recursos do DAVID 1.0: IA em 2 fases, Turbo-GIF, calibração 4 pontos, mapa 3×3 do goleiro, Estúdio 9:16, estatísticas, app de vestiário e envio QR.",
      "meta.desc_download": "Baixe o DAVID 1.0 gratuitamente para Windows ou Mac, ou abra o App de Vestiário offline e a Análise ao Vivo no iPad, tablet Android e celular.",
      "meta.desc_help": "Manuais oficiais do DAVID em 4 idiomas (DE, EN, PT-PT, PT-BR) com 15 capturas de tela reais, guia interativo “Mostre-me” e pacote de diagnóstico 1-clique.",
      "meta.desc_faq": "16 respostas sobre o DAVID: gratuidade, CPU sem NVIDIA, LGPD, App de Vestiário offline no iPad, envio QR pelo celular, análise ao vivo e clipes WhatsApp.",
      "meta.desc_imprint": "Aviso legal (§ 5 DDG), licença gratuita para o handebol amador sem fins lucrativos, proibição de uso comercial, privacidade sem rastreamento e contato.",

      // --- Common ---
      "common.close": "Fechar",
      "common.zoom": "Ampliar",
      "common.learn_more": "Saiba mais",
      "common.open_handbook": "Abrir manual",
      "common.back_top": "Voltar ao topo",

      // --- Navigation ---
      "nav.home": "Início",
      "nav.features": "Recursos",
      "nav.download": "Download",
      "nav.help": "Ajuda",
      "nav.faq": "FAQ",
      "nav.imprint": "Aviso Legal",
      "nav.open_app": "App de Vestiário",
      "nav.github": "GitHub",
      "nav.menu_toggle": "Abrir ou fechar menu",
      "nav.lang_label": "Selecionar idioma",

      // --- Footer ---
      "footer.mission": "Análise de vídeo de nível profissional gratuita para o handebol amador no mundo todo — 100% local, focada em privacidade e sem hardware caro.",
      "footer.links_title": "Navegação",
      "footer.resources_title": "Recursos",
      "footer.legal_title": "Legal e Contato",
      "footer.handbook": "Manual Ilustrado",
      "footer.live_tagger": "Análise ao Vivo",
      "footer.report_bug": "Reportar erro (GitHub)",
      "footer.contact": "Contato por e-mail",
      "footer.copyright": "© Carlos Lucas · DAVID 1.0 — Gratuito para clubes de handebol sem fins lucrativos.",
      "footer.privacy_note": "Este site não usa cookies de rastreamento nem envia vídeos de usuários.",

      // --- Home Page ---
      "home.hero_badge": "Análise de Vídeo de Handebol · Versão 1.0 · 100% Gratuito",
      "home.hero_title": "Análise de vídeo profissional para todo clube de handebol amador.",
      "home.hero_subtitle": "O DAVID traz análise de jogadas, mapa de arremessos para goleiros, aplicativo de vestiário offline para iPad e celular, análise ao vivo no ginásio e vídeos para redes sociais no notebook comum do seu clube — 100% gratuito e local.",
      "home.cta_download": "Baixar para Windows",
      "home.cta_all_devices": "Todos os 4 pacotes",
      "home.atmo_eyebrow": "Atmosfera Real de Ginásio",
      "home.atmo_title": "Feito para o momento em que o jogo vira",
      "home.atmo_1_tag": "01 · Arremesso em Suspensão",
      "home.atmo_1_title": "Domine cada cruzamento e finalização",
      "home.atmo_1_desc": "Identifique movimentações, bloqueios e tomadas de decisão logo na primeira análise.",
      "home.atmo_1_alt": "Arremesso em suspensão de handebol sobre bloqueio defensivo nos 6 metros",
      "home.atmo_2_tag": "02 · Goleiro e Gol 3×3",
      "home.atmo_2_title": "Leia a defesa antes do arremesso sair",
      "home.atmo_2_desc": "A matriz 3×3 do gol revela em segundos os cantos favoritos de cada arremessador.",
      "home.atmo_2_alt": "Goleiro de handebol em defesa espetacular no ângulo superior",
      "home.atmo_3_tag": "03 · Quadra e Vestiário",
      "home.atmo_3_title": "Marque ao vivo, ajuste no intervalo",
      "home.atmo_3_desc": "Marcação rápida no celular à beira da quadra e mapa de calor pronto no tablet no vestiário.",
      "home.atmo_3_alt": "Auxiliar técnico na quadra com celular durante contra-ataque",
      "home.cta_app": "Abrir Web-App (Vestiário)",
      "home.cta_features": "Ver todos os recursos",
      "home.trust_free": "100% Gratuito",
      "home.trust_nogpu": "Sem GPU necessária",
      "home.trust_local": "100% Local e LGPD/RGPD",
      "home.trust_langs": "4 Idiomas",
      "home.hero_img_alt": "Interface principal do DAVID 1.0 com player de vídeo de handebol, linha do tempo e análise de jogadas",
      "home.hero_img_caption": "Estúdio DAVID 1.0 — Vídeo, linha do tempo, jogadas e dados em uma só tela",

      // Tactical Motion Hero Plays, Telemetry Strip & Before/After Vision
      "home.play_0": "1. Cruzamento e Arremesso",
      "home.play_1": "2. Infiltração nos 6m",
      "home.play_2": "3. Ângulo Ponta Direita",
      "home.tel_1_label": "Custo para clubes amadores",
      "home.tel_1_sub": "Sem assinatura, sem marca d'água",
      "home.tel_2_label": "Local no seu aparelho",
      "home.tel_2_sub": "Privacidade total, 0 envios à nuvem",
      "home.tel_3_label": "Matriz precisa do gol",
      "home.tel_3_sub": "Defesas e aproveitamento ao vivo",
      "home.tel_4_label": "Idiomas técnicos de Handebol",
      "home.tel_4_sub": "DE · EN · PT-PT · PT-BR",
      "home.vision_eyebrow": "Visão Tática · Antes / Depois",
      "home.vision_title": "Do vídeo inclinado do ginásio à análise profissional",
      "home.vision_desc": "Arraste o controle para comparar a filmagem comum do ginásio com a calibração de 4 pontos, zonas 3×3 e trajetórias no DAVID.",
      "home.vision_before": "Vídeo bruto (Arquibancada)",
      "home.vision_after": "Visão Tática DAVID",
      "home.vision_hint": "Arrastar ou usar as setas",
      "home.vision_meta_1": "Homografia de 4 pontos sem IA",
      "home.vision_meta_2": "Grade 3×3 do gol e ângulo",
      "home.vision_meta_3": "Roda em qualquer notebook",

      // DAVID Acronym (English across all languages: Dynamic Assessment, Video, Insights & Data)
      "home.acronym_title": "O que significa D · A · V · I · D?",
      "home.acronym_d1_letter": "D",
      "home.acronym_d1_word": "Dynamic",
      "home.acronym_d1_desc": "Análise de jogo dinâmica e rápida no notebook, tablet ou celular.",
      "home.acronym_a_letter": "A",
      "home.acronym_a_word": "Assessment",
      "home.acronym_a_desc": "Jogadas ofensivas, defesa, mapa de arremessos do GOL e estatísticas On/Off.",
      "home.acronym_v_letter": "V",
      "home.acronym_v_word": "Video",
      "home.acronym_v_desc": "Cortes precisos, desenhos táticos na tela e Reels verticais 9:16.",
      "home.acronym_i_letter": "I",
      "home.acronym_i_word": "Insights",
      "home.acronym_i_desc": "Feedback claro no intervalo, no vestiário e direto no WhatsApp.",
      "home.acronym_d2_letter": "D",
      "home.acronym_d2_word": "Data",
      "home.acronym_d2_desc": "Aproveitamento de arremesso, defesas e tendências da temporada salvos localmente.",

      // David vs. Goliath Story
      "home.story_badge": "A História do DAVID",
      "home.story_title": "Davi contra Golias — Ferramentas profissionais para o ginásio do seu bairro",
      "home.story_text": "Clubes de elite gastam milhares por temporada em assinaturas de análise de vídeo e câmeras fixas. Clubes amadores e categorias de base vão para o ginásio com um tripé, um celular e muita paixão pelo handebol. O DAVID foi feito para eles: análise profissional gratuita, sem assinatura, sem nuvem obrigatória e sem placa de vídeo cara.",

      // Role Showcase
      "home.roles_badge": "Feito para Todo o Clube",
      "home.roles_title": "Uma ferramenta — quatro olhares sobre o dia de jogo",
      "home.roles_subtitle": "Escolha o seu papel e veja como o DAVID facilita sua rotina no handebol agora mesmo:",

      "home.role_coach_tab": "Técnico e Auxiliar",
      "home.role_coach_title": "Analisar mais rápido, orientar com clareza",
      "home.role_coach_tagline": "Da filmagem da partida até a preleção no vestiário pronta em poucos minutos.",
      "home.role_coach_b1": "Playbook e calibração de 4 pontos funcionam mesmo sem IA e com câmera inclinada na arquibancada.",
      "home.role_coach_b2": "Desenhe setas, zonas e anotações nos lances e exporte um pacote offline para apresentar no iPad no vestiário.",
      "home.role_coach_b3": "Plus/Minus On/Off, aproveitamento de arremesso por posição (PE, AE, C, AD, PD, PV) e números da temporada em um clique.",
      "home.role_coach_b4": "Compartilhe elenco, numeração e playbook com o auxiliar técnico em um único arquivo .davidteam.",

      "home.role_gk_tab": "Goleiro e Treinador de GOL",
      "home.role_gk_title": "Ler cada canto do gol, preparar cada defesa",
      "home.role_gk_tagline": "Do mapa de arremessos 3×3 ao vivo no intervalo até o estudo do adversário.",
      "home.role_gk_b1": "Mapa de arremessos 3×3 interativo mostrando gols sofridos, defesas e aproveitamento do goleiro por quadrante.",
      "home.role_gk_b2": "Registre o mapa de calor ao vivo no tablet ou celular na beira da quadra — sem precisar de notebook.",
      "home.role_gk_b3": "Filtre todos os arremessos de um adversário específico (ex.: #9 Armador Esquerdo) com um clique.",
      "home.role_gk_b4": "Envie clipes curtos com os cantos preferidos dos arremessadores direto no WhatsApp do goleiro.",

      "home.role_parent_tab": "Pais e Categorias de Base",
      "home.role_parent_title": "Filmar fácil, proteger a privacidade, incentivar",
      "home.role_parent_tagline": "Zero dor de cabeça técnica na arquibancada — e 100% privacidade para a base.",
      "home.role_parent_b1": "Envie o vídeo do celular sem fio via código QR no Wi-Fi local direto para o notebook do técnico — sem cabos nem pen drive.",
      "home.role_parent_b2": "Todos os vídeos ficam 100% locais no computador do clube — zero upload para a nuvem.",
      "home.role_parent_b3": "Clipes curtos e motivadores (< 12 MB) com feedback positivo do técnico direto pelo WhatsApp.",
      "home.role_parent_b4": "Interface intuitiva em 4 idiomas com guia interativo “Mostre-me” para começar rápido.",

      "home.role_insta_tab": "Redes Sociais e Clube",
      "home.role_insta_title": "Melhores momentos em minutos, não em horas",
      "home.role_insta_tagline": "Transforme a gravação comum do jogo em Reels verticais, Stories e clipes do clube.",
      "home.role_insta_b1": "Estúdio Instagram 9:16 integrado com enquadramento vertical dinâmico, placar e cores do clube.",
      "home.role_insta_b2": "Reúna os melhores gols, defesas e contra-ataques direto das marcações feitas durante a análise.",
      "home.role_insta_b3": "Exportação pronta para Instagram Reels, TikTok, YouTube Shorts e grupos de WhatsApp do time.",
      "home.role_insta_b4": "Perfeito para valorizar patrocinadores, divulgar jogos e atrair novos atletas para o handebol.",

      // 6 Highlight Cards
      "home.highlights_badge": "Destaques",
      "home.highlights_title": "Tudo o que um time de handebol realmente precisa",
      "home.highlights_subtitle": "Construído a partir da rotina real de ginásio — sem excessos e sem pegadinhas de assinatura.",

      "home.hl_ai_title": "IA em 2 Fases e Turbo-GIF",
      "home.hl_ai_desc": "Apoio opcional de IA mais prévia super rápida com caixa vermelha no atleta — sem placa de vídeo NVIDIA.",
      "home.hl_playbook_title": "Playbook e Calibração 4 Pontos",
      "home.hl_playbook_desc": "Desenhe movimentações e jogadas com perspectiva real na quadra — mesmo sem IA e com câmera inclinada.",
      "home.hl_kabine_title": "App de Vestiário (iPad e Celular)",
      "home.hl_kabine_desc": "Apresente lances em pé no vestiário: gestos de deslizar, desenho tático na tela e PWA 100% offline.",
      "home.hl_livetag_title": "Análise ao Vivo no Ginásio",
      "home.hl_livetag_desc": "Marque gols, defesas, contra-ataques e o mapa 3×3 do goleiro durante o jogo e sincronize depois com o vídeo.",
      "home.hl_stats_title": "Estatísticas da Temporada e On/Off",
      "home.hl_stats_desc": "Acompanhe aproveitamento de arremesso, aproveitamento do goleiro, erros técnicos, +/- e súmula em toda a temporada.",
      "home.hl_team_title": "Envio QR pelo Celular e .davidteam",
      "home.hl_team_desc": "Transfira vídeos sem fio do celular para o PC e compartilhe elenco e jogadas em um único arquivo.",
      "home.highlights_cta": "Explorar as 8 áreas de recursos em detalhes →",

      // 4 Screenshot Showcase
      "home.gallery_badge": "Telas do Sistema",
      "home.gallery_title": "Veja o DAVID 1.0 na prática",
      "home.gallery_subtitle": "Clique em qualquer captura de tela para ver cada detalhe em tamanho real.",
      "home.shot1_title": "Estúdio de Análise e Linha do Tempo",
      "home.shot1_caption": "Player de vídeo, marcações rápidas, placar e lista de clipes em uma só tela.",
      "home.shot1_alt": "Captura de tela do estúdio principal do DAVID 1.0 com player de vídeo e barra de marcação",
      "home.shot2_title": "Playbook e Calibração de 4 Pontos",
      "home.shot2_caption": "Perspectiva precisa da quadra para jogadas e deslocamentos — mesmo sem IA.",
      "home.shot2_alt": "Captura de tela da calibração de 4 pontos e visão tática no DAVID 1.0",
      "home.shot3_title": "Análise ao Vivo e Mapa do Goleiro",
      "home.shot3_caption": "Mapa de arremessos 3×3 e eventos ao vivo prontos para a conversa do intervalo.",
      "home.shot3_alt": "Captura de tela da análise ao vivo com mapa de arremessos 3x3 do goleiro",
      "home.shot4_title": "App de Vestiário no Tablet e Celular",
      "home.shot4_caption": "Apresentação tática pronta para rodar offline no vestiário.",
      "home.shot4_alt": "Captura de tela do aplicativo de vestiário DAVID em um tablet",

      // Final Sponsoring / Feedback Banner
      "home.cta_banner_badge": "De Quem Vive o Handebol para o Handebol",
      "home.cta_banner_title": "Pronto para sua próxima análise — ou tem ideias para o DAVID?",
      "home.cta_banner_text": "O DAVID continuará gratuito para o handebol amador. Feedback, pedidos de novos recursos, sugestões de tradução e patrocínios de clubes são sempre muito bem-vindos!",
      "home.cta_banner_btn_download": "Começar gratuitamente",
      "home.cta_banner_btn_feedback": "Feedback e Patrocínio",
      "home.cta_banner_btn_github": "Ver no GitHub",

      // --- Features Page ---
      "features.badge": "Recursos em Detalhes",
      "features.title": "Oito ferramentas criadas para transformar sua semana no handebol",
      "features.intro": "Da primeira gravação ao mapa de calor no intervalo, estatísticas da temporada e Reels no Instagram: cada módulo do DAVID 1.0 foi feito para agilidade em clubes amadores.",

      "features.f1_badge": "01 · IA e Velocidade",
      "features.f1_title": "IA em 2 Fases e Turbo-GIF com Caixa Vermelha",
      "features.f1_lead": "Você não precisa de um PC gamer: use o DAVID totalmente sem IA ou ative a IA leve em 2 fases em um processador comum.",
      "features.f1_b1": "A Fase 1 identifica rapidamente lances relevantes; a Fase 2 aprofunda só onde você realmente precisa.",
      "features.f1_b2": "A prévia Turbo-GIF destaca arremessadores e atletas com uma caixa vermelha nítida para revisão acelerada.",
      "features.f1_b3": "Roda de forma fluida em notebooks Windows comuns — sem placa de vídeo NVIDIA obrigatória.",
      "features.f1_b4": "A marcação manual por atalhos de teclado está sempre pronta para controle instantâneo.",
      "features.f1_img_alt": "Análise IA do DAVID 1.0 e prévia Turbo-GIF com caixa vermelha",
      "features.f1_img_caption": "IA em 2 Fases e Turbo-GIF com caixa vermelha nítida sobre o atleta",

      "features.f2_badge": "02 · Tática e Perspectiva",
      "features.f2_title": "Playbook e Calibração de 4 Pontos — Mesmo sem IA",
      "features.f2_lead": "Na maioria dos ginásios a câmera fica inclinada na arquibancada. Com 4 cliques nas linhas da quadra, o DAVID corrige a perspectiva.",
      "features.f2_b1": "A homografia de 4 pontos calibra qualquer quadra em 15 segundos, em qualquer ângulo de câmera.",
      "features.f2_b2": "Monte o playbook do clube: cruzamentos, bloqueios ofensivos, pivô e ataque 7x6 com gol vazio.",
      "features.f2_b3": "Desenhe trajetórias, linhas de passe, bloqueio defensivo e zonas diretamente sobre o vídeo.",
      "features.f2_b4": "Funciona 100% localmente e sem instalar pacotes opcionais de IA.",
      "features.f2_img_alt": "Playbook e calibração de 4 pontos em uma quadra de handebol no DAVID",
      "features.f2_img_caption": "Calibração de 4 pontos precisa e playbook personalizado do time",

      "features.f3_badge": "03 · Análise de Goleiros",
      "features.f3_title": "Mapa de Arremessos 3×3 e Mapa de Calor ao Vivo no Intervalo",
      "features.f3_lead": "Descubra em segundos onde a armação adversária costuma finalizar — já no intervalo, e não três dias depois.",
      "features.f3_b1": "Grade clássica 3×3 do gol com gols, defesas e arremessos errados, exibindo percentuais por quadrante.",
      "features.f3_b2": "Filtre por número da camisa do arremessador, posição (PE, AE, C, AD, PD, PV, 7m, CA) ou 1º e 2º tempo.",
      "features.f3_b3": "Registre o mapa de calor ao vivo no tablet ou celular direto do banco de reservas.",
      "features.f3_b4": "Exporte mapas limpos para o vestiário, treino específico de goleiros e estudo de adversários.",
      "features.f3_img_alt": "Mapa de arremessos 3x3 do goleiro e mapa de calor ao vivo no DAVID 1.0",
      "features.f3_img_caption": "Mapa de arremessos 3×3 do goleiro e mapa de calor para o intervalo",

      "features.f4_badge": "04 · Clipes e Compartilhamento",
      "features.f4_title": "Estúdio Instagram 9:16 e Clipes de Feedback no WhatsApp",
      "features.f4_lead": "Leve feedback direto para o celular dos atletas e mostre seu clube com cara profissional nas redes sociais.",
      "features.f4_b1": "O Clipe de Feedback WhatsApp comprime automaticamente abaixo de 12 MB para envio instantâneo no grupo do time.",
      "features.f4_b2": "O Estúdio Instagram 9:16 gera Reels verticais com recorte dinâmico, foco no lance e placar.",
      "features.f4_b3": "Envie feedback individual para atletas da base ou goleiros, incluindo pausas com desenhos táticos.",
      "features.f4_b4": "Monte melhores momentos de gols, defesas e contra-ataques em poucos cliques.",
      "features.f4_img_alt": "Estúdio Instagram 9:16 e opções de exportação no DAVID 1.0",
      "features.f4_img_caption": "Estúdio vertical 9:16 e clipes compactos para WhatsApp (< 12 MB)",

      "features.f5_badge": "05 · Números e Evolução",
      "features.f5_title": "Estatísticas da Temporada, Súmula e Análise On/Off",
      "features.f5_lead": "Junte olho de treinador com dados concretos: acompanhe a evolução do elenco durante toda a temporada.",
      "features.f5_b1": "Apuração automática de gols, arremessos errados, aproveitamento de arremesso, defesas, aproveitamento do goleiro, erros técnicos e exclusões (2 min).",
      "features.f5_b2": "O Plus/Minus On/Off mostra quais formações e sistemas defensivos realmente funcionam.",
      "features.f5_b3": "Lida facilmente com troca de numeração e atletas convidados em cada jogo.",
      "features.f5_b4": "Exportação clara de estatísticas e resumo alinhado à súmula da partida.",
      "features.f5_img_alt": "Estatísticas da temporada e análise On/Off no DAVID 1.0",
      "features.f5_img_caption": "Tendências da temporada, aproveitamento de arremesso e análise On/Off",

      "features.f6_badge": "06 · Mobilidade no Ginásio",
      "features.f6_title": "App de Vestiário (iPad/Android) e Análise ao Vivo",
      "features.f6_lead": "Muitos ginásios não têm Wi-Fi nem sinal de celular no vestiário. A PWA offline do DAVID foi feita exatamente para isso.",
      "features.f6_b1": "Adicione o App de Vestiário à tela inicial uma vez — depois ele funciona 100% offline em qualquer ginásio.",
      "features.f6_b2": "Navegação por gestos no celular e tablet, câmera lenta e desenho tático com o dedo no vestiário.",
      "features.f6_b3": "Análise ao Vivo com cronômetro para gols, defesas, contra-ataques, pedidos de tempo e arremessos 3×3.",
      "features.f6_b4": "Importe o arquivo .davidtags no PC e sincronize com o apito inicial do vídeo em 1 clique.",
      "features.f6_img_alt": "App de Vestiário DAVID e Análise ao Vivo em um tablet",
      "features.f6_img_caption": "App de Vestiário 100% offline e Análise ao Vivo para iPad e Android",

      "features.f7_badge": "07 · Trabalho em Equipe",
      "features.f7_title": "Envio QR sem Fio pelo Celular e Compartilhamento .davidteam",
      "features.f7_lead": "Chega de procurar cabos ou redigitar elencos: o DAVID conecta celular, técnico principal e auxiliar sem complicação.",
      "features.f7_b1": "Mostre o código QR no PC, aponte a câmera do celular e transfira o vídeo do jogo pelo Wi-Fi local.",
      "features.f7_b2": "Funciona no iOS e no Android sem instalar aplicativo extra — direto pela câmera e navegador.",
      "features.f7_b3": "Exporte elenco completo, posições, jogadas e configurações em um único arquivo .davidteam.",
      "features.f7_b4": "O auxiliar técnico importa o arquivo em um clique e já sai trabalhando com tudo pronto.",
      "features.f7_img_alt": "Janela de envio de vídeo sem fio por código QR no DAVID 1.0",
      "features.f7_img_caption": "Escaneie o código QR e transfira vídeos do celular via Wi-Fi local",

      "features.f8_badge": "08 · Confiabilidade e Suporte",
      "features.f8_title": "Assistente de 60s, Doutor do Sistema, Backups de 7 Dias e Debug 1-Clique",
      "features.f8_lead": "Tecnologia existe para ajudar, nunca para travar o treino. O DAVID protege seus dados automaticamente e agiliza qualquer suporte.",
      "features.f8_b1": "Assistente inicial de 60 segundos configura idioma, equipe e primeiros passos sem esforço.",
      "features.f8_b2": "Doutor do Sistema integrado verifica FFmpeg, espaço em disco, banco de dados e serviços locais em 1 clique.",
      "features.f8_b3": "Backups automáticos de 7 dias protegem seu banco de dados silenciosamente em segundo plano.",
      "features.f8_b4": "“Reportar problema” em 1 clique monta um pacote de diagnóstico AI-Fix-Ready sem vídeos para correção rápida.",
      "features.f8_img_alt": "Janela de reportar problema do DAVID 1.0 com pacote de diagnóstico",
      "features.f8_img_caption": "Reportar problema em 1 clique, Doutor do Sistema e backups de 7 dias",

      "features.cta_title": "Gostou? Em 5 minutos o DAVID já roda no seu notebook.",
      "features.cta_text": "Baixe o DAVID gratuitamente ou teste o App de Vestiário direto no navegador.",
      "features.cta_download": "Ir para Download e Instalação",
      "features.cta_help": "Ver Manuais",

      // --- Download Page ---
      "download.badge": "Download e Início Rápido",
      "download.title": "Baixar o DAVID 1.0 e começar agora",
      "download.intro": "Estúdio desktop completo para Windows mais Web-App offline (PWA) instantâneo para iPad, tablet Android e celular — sempre gratuito para o handebol amador.",

      "download.win_badge": "Estúdio Desktop · Recomendado para Análise e Corte",
      "download.win_title": "DAVID 1.0 para Windows PC",
      "download.win_desc": "O estúdio completo roda localmente no seu computador. Seus vídeos nunca saem do PC — sem conta, sem nuvem e sem mensalidades.",
      "download.win_btn_github": "Ver no GitHub e Versões",
      "download.win_btn_zip": "Baixar ZIP mais recente",
      "download.win_req_title": "Requisitos do Sistema",
      "download.win_req_os": "Windows 10 ou Windows 11 (64 bits)",
      "download.win_req_py": "Python 3.10 ou superior (gratuito em python.org)",
      "download.win_req_ffmpeg": "FFmpeg para cortes rápidos de vídeo (passo a passo no manual)",
      "download.win_req_gpu": "Sem placa de vídeo NVIDIA necessária — roda leve em notebooks comuns!",
      "download.win_note": "Dica: Extraia o DAVID em uma pasta curta sem acentos ou caracteres especiais, como C:\\DAVID.",

      "download.steps_title": "Pronto para usar em 3 passos simples",
      "download.steps_subtitle": "Nada de configuração complicada de servidor — basta extrair, iniciar e analisar.",
      "download.step1_title": "1. Extrair e instalar pacotes",
      "download.step1_desc": "Extraia o arquivo ZIP do GitHub, abra o terminal na pasta do DAVID e instale os pacotes básicos uma única vez:",
      "download.step1_cmd": "pip install -r requirements.txt",
      "download.step2_title": "2. Iniciar com duplo clique",
      "download.step2_desc": "Execute start.bat para uso local no notebook — ou start_lan.bat para enviar vídeos sem fio do celular (código QR) e conectar tablets no Wi-Fi local.",
      "download.step2_cmd": "start.bat   (ou start_lan.bat para Wi-Fi / envio QR)",
      "download.step3_title": "3. Assistente de 60s e IA Nível B opcional",
      "download.step3_desc": "O navegador abre o DAVID automaticamente. O assistente de 60 segundos ajusta idioma e time. Depois, se quiser, instale a IA Nível B opcional quando preferir.",
      "download.step3_cmd": "http://127.0.0.1:8765",

      "download.pwa_badge": "Celular e PWA Offline · Pronto na Hora",
      "download.pwa_title": "App de Vestiário e Análise ao Vivo (iPad e Celular)",
      "download.pwa_desc": "Abra o Web-App no tablet ou celular e adicione-o à tela inicial uma vez. Depois disso ele funciona 100% offline mesmo no vestiário sem internet!",
      "download.pwa_btn_app": "Abrir App de Vestiário",
      "download.pwa_btn_tagger": "Abrir Análise ao Vivo",
      "download.pwa_ios_title": "iPhone e iPad (Safari)",
      "download.pwa_ios_steps": "Abra o link acima no Safari → toque no ícone Compartilhar → escolha “Adicionar à Tela de Início” → toque em “Adicionar”.",
      "download.pwa_android_title": "Android (Chrome / Edge)",
      "download.pwa_android_steps": "Abra o link acima no Chrome → toque no menu (⋮) → escolha “Instalar aplicativo” ou “Adicionar à tela inicial”.",
      "download.pwa_offline_note": "O idioma escolhido neste site é aplicado automaticamente ao abrir o App de Vestiário.",

      "download.team_badge": "Para Comissões Técnicas",
      "download.team_title": "Início rápido para o Auxiliar com .davidteam",
      "download.team_desc": "Trabalha em comissão técnica? Só uma pessoa precisa cadastrar elenco, camisas e jogadas — os demais importam tudo em 5 segundos.",
      "download.team_b1": "No estúdio DAVID, abra Time → clique em “Exportar time (.davidteam)”.",
      "download.team_b2": "Envie o arquivo leve por WhatsApp, e-mail ou pen drive ao auxiliar técnico.",
      "download.team_b3": "O auxiliar importa o arquivo no assistente ou no menu Time — pronto!",

      // Smart device-detected downloads & 4 pre-configured packages (PT-BR Handebol)
      "download.smart_eyebrow": "Detectado automaticamente para o seu dispositivo",
      "download.smart_switch_label": "Escolher outro dispositivo:",
      "download.smart_pill_windows": "Windows PC",
      "download.smart_pill_mac": "Mac",
      "download.smart_pill_tablet": "iPad / Tablet",
      "download.smart_pill_phone": "iPhone / Celular",

      "download.smart_win_badge": "Estúdio Completo · 1 Clique sem administrador",
      "download.smart_win_title": "Baixar DAVID 1.0 para Windows",
      "download.smart_win_desc": "É só baixar, dar duplo clique e clicar em “Instalar Agora”. Python, FFmpeg e o ícone na Área de Trabalho são configurados automaticamente!",
      "download.smart_win_btn": "Baixar DAVID-Setup.exe (~140 KB)",
      "download.smart_win_btn_offline": "Pacote Offline Completo (GitHub Releases)",
      "download.smart_win_s1": "1. Abrir o arquivo",
      "download.smart_win_s2": "2. Clicar em “Instalar Agora”",
      "download.smart_win_s3": "3. Pronto para usar!",
      "download.smart_win_shield_title": "Se o Windows mostrar uma tela azul (SmartScreen):",
      "download.smart_win_shield_desc": "Isso é normal em programas gratuitos novos sem certificado comercial caro. Basta clicar em “Mais informações” e depois em “Executar assim mesmo”.",

      "download.smart_mac_badge": "Estúdio Completo · Apple Silicon & Intel",
      "download.smart_mac_title": "Baixar DAVID 1.0 para Mac",
      "download.smart_mac_desc": "Um duplo clique instala o DAVID em Aplicativos (DAVID 1.0.app) e verifica o Python e o FFmpeg automaticamente.",
      "download.smart_mac_btn": "Baixar DAVID para Mac",
      "download.smart_mac_btn_dmg": "macOS .dmg (GitHub Releases)",
      "download.smart_mac_tip": "Dica na primeira vez: clique com o botão direito no arquivo → “Abrir”, se o macOS pedir confirmação.",

      "download.smart_ipad_badge": "Pacote Tablet · Pré-configurado para o Vestiário",
      "download.smart_ipad_title": "DAVID Vestiário para iPad",
      "download.smart_ipad_desc": "Feito para a conversa de intervalo na horizontal: ferramentas grandes para desenhar tática com o dedo, clipes e uso 100 % offline.",
      "download.smart_ipad_btn": "Abrir DAVID Vestiário",
      "download.smart_ipad_step1": "1. No Safari, toque em Compartilhar (canto superior direito).",
      "download.smart_ipad_step2": "2. Escolha “Adicionar à Tela de Início” → “Adicionar”. Pronto!",

      "download.smart_android_tablet_badge": "Pacote Tablet · Pré-configurado para o Vestiário",
      "download.smart_android_tablet_title": "DAVID Vestiário para Tablet Android",
      "download.smart_android_tablet_desc": "Controles grandes para tática e vídeo no intervalo — instale como aplicativo próprio offline na tela inicial.",
      "download.smart_android_tablet_btn": "Instalar App agora",
      "download.smart_android_tablet_open": "Abrir DAVID Vestiário",
      "download.smart_android_tablet_tip": "Se não abrir aviso automático: toque no menu (⋮) → “Instalar aplicativo”.",

      "download.smart_iphone_badge": "Pacote Celular · Uso com uma mão no Ginásio",
      "download.smart_iphone_title": "DAVID Ginásio para iPhone",
      "download.smart_iphone_desc": "Pronto na quadra: botões grandes para gols, defesas e cantos do gol 3×3 mais mapa de calor no intervalo — 100 % offline!",
      "download.smart_iphone_btn": "Abrir DAVID Ginásio",
      "download.smart_iphone_step1": "1. No Safari, toque em Compartilhar (barra inferior).",
      "download.smart_iphone_step2": "2. Escolha “Adicionar à Tela de Início” → “Adicionar”. Pronto!",

      "download.smart_android_phone_badge": "Pacote Celular · Uso com uma mão no Ginásio",
      "download.smart_android_phone_title": "DAVID Ginásio para Celular Android",
      "download.smart_android_phone_desc": "Otimizado para o polegar no ginásio: marcação ao vivo, mapa de arremessos do goleiro e envio QR — funciona 100 % offline.",
      "download.smart_android_phone_btn": "Instalar App agora",
      "download.smart_android_phone_open": "Abrir DAVID Ginásio",
      "download.smart_android_phone_tip": "Se não abrir aviso automático: toque no menu (⋮) → “Instalar aplicativo”.",

      "download.pkgs_title": "Quatro pacotes dedicados — o formato certo para cada aparelho",
      "download.pkgs_subtitle": "Compartilhe facilmente o pacote ideal com o auxiliar técnico, treinador de goleiros ou pais.",
      "download.pkg_win_title": "Windows PC (Estúdio Completo)",
      "download.pkg_win_desc": "DAVID-Setup.exe com Python e FFmpeg automáticos, corte de vídeo, mapa 3×3, jogadas e Reels 9:16.",
      "download.pkg_mac_title": "Mac (Estúdio Completo)",
      "download.pkg_mac_desc": "Instalador de 1 clique cria DAVID 1.0.app em Aplicativos — inclui DMG offline no GitHub.",
      "download.pkg_tablet_title": "Tablet / iPad — DAVID Vestiário",
      "download.pkg_tablet_desc": "App horizontal com ícone próprio para desenhos táticos e clipes de intervalo no modo avião.",
      "download.pkg_phone_title": "Celular / iPhone — DAVID Ginásio",
      "download.pkg_phone_desc": "App vertical para marcação ao vivo no ginásio e compartilhamento rápido.",
      "download.pkg_open": "Escolher",

      "download.expert_summary": "Para usuários avançados: instalação manual via ZIP, código-fonte e opção IA Fase B",

      // --- Help Page ---
      "help.badge": "Ajuda, Manuais e Suporte",
      "help.title": "Comece rápido, consulte o manual ou peça ajuda",
      "help.intro": "Seja seu primeiro jogo, uma dúvida tática ou um erro inesperado: acesse nossos manuais ilustrados em 4 idiomas ou fale direto com o desenvolvedor.",

      "help.handbooks_badge": "Documentação Ilustrada · 15 Capturas Reais",
      "help.handbooks_title": "Manuais Oficiais do DAVID em 4 Idiomas",
      "help.handbooks_desc": "Cada manual traz guias ilustrados passo a passo, terminologia autêntica da sua região e um glossário prático de A a Z.",
      "help.hb_de_title": "Manual Alemão (DE)",
      "help.hb_de_desc": "Manual completo em alemão com 15 capturas de tela e fluxos práticos.",
      "help.hb_en_title": "Manual Inglês (EN)",
      "help.hb_en_desc": "Manual completo em inglês cobrindo estúdio, playbook, mapas de goleiro e PWA.",
      "help.hb_pt_pt_title": "Manual Português de Portugal (PT-PT)",
      "help.hb_pt_pt_desc": "Versão dedicada a Portugal com a terminologia oficial portuguesa da modalidade.",
      "help.hb_pt_br_title": "Manual Português do Brasil (PT-BR)",
      "help.hb_pt_br_desc": "Português do Brasil autêntico com terminologia oficial de Handebol (CBHb).",
      "help.hb_open_current": "Abrir manual no meu idioma",
      "help.hb_pdf_tip": "Dica de PDF: Com o manual aberto, pressione Ctrl+P (ou Cmd+P) e escolha “Salvar como PDF” — ótimo para imprimir ou levar para o ginásio!",

      "help.walkthrough_badge": "Integrado no DAVID",
      "help.walkthrough_title": "Guia Interativo “Mostre-me” dentro do Aplicativo",
      "help.walkthrough_desc": "Você nem precisa sair da tela: clique em “Ajuda” no canto superior direito e inicie o tour interativo “Mostre-me” para qualquer tarefa.",
      "help.walkthrough_b1": "Destaca o botão exato na sua tela e guia você passo a passo até concluir.",
      "help.walkthrough_b2": "Inclui glossário pesquisável de A a Z e solução de problemas nos 4 idiomas.",
      "help.walkthrough_b3": "Funciona 100% offline — mesmo sem internet no ginásio.",

      "help.quickstart_title": "Seu primeiro jogo em 4 passos",
      "help.quickstart_subtitle": "Do vídeo gravado até a primeira conversa no vestiário:",
      "help.qs1_title": "1. Carregar o vídeo do jogo",
      "help.qs1_desc": "Selecione o arquivo no PC ou transfira sem fio via código QR direto do celular.",
      "help.qs2_title": "2. Marcar lances e arremessos",
      "help.qs2_desc": "Registre gols, defesas, contra-ataques e jogadas — ou importe o arquivo .davidtags da análise ao vivo.",
      "help.qs3_title": "3. Analisar e desenhar",
      "help.qs3_desc": "Revise o mapa de arremessos 3×3 do goleiro, desenhe setas táticas e selecione 8 a 12 clipes-chave.",
      "help.qs4_title": "4. Compartilhar e apresentar",
      "help.qs4_desc": "Exporte um pacote de vestiário para o iPad ou envie clipes de feedback pelo WhatsApp (< 12 MB).",

      "help.support_badge": "Suporte e Reporte de Erros",
      "help.support_title": "Algo deu errado? Reporte em 1 clique — ajudamos rápido!",
      "help.support_desc": "O DAVID conta com a ferramenta “Reportar problema”, que reúne automaticamente os dados técnicos em um pacote AI-Fix-Ready para diagnosticar e corrigir falhas rapidamente.",
      "help.bug_howto_title": "Como funciona o Pacote de Diagnóstico 1-Clique",
      "help.bug_howto_desc": "No DAVID, abra “Ajuda → Reportar problema”, escolha o sintoma, copie o relatório em um clique ou baixe o arquivo ZIP e envie por e-mail ou GitHub Issue.",
      "help.bug_privacy_title": "Garantia de Privacidade",
      "help.bug_privacy_desc": "O pacote de diagnóstico nunca inclui vídeos, fotos de atletas ou nomes privados — apenas logs técnicos e informações de erro anonimizadas.",
      "help.bug_btn_email": "Enviar e-mail (scrum@carloslucas.de)",
      "help.bug_btn_github": "Abrir GitHub Issue",
      "help.bug_btn_faq": "Consultar Perguntas Frequentes",
      "help.bug_img_alt": "Captura de tela da janela de reportar problema no DAVID 1.0",
      "help.bug_img_caption": "“Reportar problema” em 1 clique com Garantia de Privacidade e pacote AI-Fix-Ready",

      // --- FAQ Page ---
      "faq.badge": "Perguntas Frequentes",
      "faq.title": "Respostas sobre o DAVID 1.0",
      "faq.intro": "Tudo o que você precisa saber sobre gratuidade, hardware, privacidade, iPad, Wi-Fi no ginásio e fluxo de vídeos. Use a busca ou filtre por assunto:",
      "faq.search_placeholder": "Buscar pergunta ou palavra-chave (ex.: GPU, iPad, LGPD, WhatsApp)...",
      "faq.search_label": "Buscar nas FAQ",
      "faq.cat_all": "Todas",
      "faq.cat_general": "Geral e Clube",
      "faq.cat_tech": "Técnica e PC",
      "faq.cat_mobile": "Celular e Ginásio",
      "faq.count_label": "{count} perguntas exibidas",
      "faq.empty_title": "Nenhuma pergunta encontrada",
      "faq.empty_text": "Tente outra palavra-chave ou mande sua dúvida diretamente por e-mail!",
      "faq.empty_reset": "Limpar filtros",
      "faq.bottom_cta_title": "Sua dúvida não estava aqui?",
      "faq.bottom_cta_text": "Confira o manual ilustrado ou mande um e-mail — adoramos ajudar clubes e melhorar esta lista.",
      "faq.bottom_cta_help": "Abrir Ajuda e Manuais",
      "faq.bottom_cta_email": "Perguntar por e-mail",

      "faq.q1": "O DAVID é realmente gratuito — e como funciona o uso comercial?",
      "faq.a1": "Sim! O DAVID 1.0 é 100% gratuito para clubes amadores e de base de handebol sem fins lucrativos, técnicos voluntários, árbitros e escolas no mundo todo. Não há assinaturas, bloqueios pagos nem marcas d'água. Porém, o uso comercial, revenda ou integração em produtos pagos é expressamente proibido sem autorização prévia por escrito de Carlos Lucas.",

      "faq.q2": "Preciso de uma placa de vídeo NVIDIA cara?",
      "faq.a2": "Não! Essa foi uma das decisões centrais do DAVID. Todos os recursos principais — player de vídeo, marcação, playbook, calibração de 4 pontos, mapa de arremessos 3×3 do goleiro, estatísticas, pacote de vestiário, Estúdio 9:16 e clipes WhatsApp — rodam com fluidez em um notebook Windows comum com vídeo integrado. Até a IA em 2 fases opcional funciona na CPU.",

      "faq.q3": "Onde ficam salvos meus vídeos — o DAVID protege a privacidade?",
      "faq.a3": "Todos os vídeos, bancos de dados, nomes de atletas e estatísticas ficam 100% locais no seu próprio computador ou HD externo. O DAVID nunca envia vídeos para a nuvem, não faz rastreamento e não exige conta online. O clube mantém controle total da privacidade (LGPD/RGPD) — fundamental para categorias de base.",

      "faq.q4": "O DAVID funciona em iPad e tablets Android?",
      "faq.a4": "Sim! Para o vestiário e a beira da quadra existem o App de Vestiário e a Análise ao Vivo em formato Web-App moderno (PWA). Eles rodam em iPad, iPhone e Android direto no navegador ou como ícone na tela inicial. A edição pesada de vídeo e a IA opcional ficam no PC Windows.",

      "faq.q5": "O App de Vestiário funciona mesmo sem Wi-Fi no ginásio?",
      "faq.a5": "Sim, 100%! Depois de abrir o App de Vestiário ou a Análise ao Vivo uma vez com internet e adicioná-lo à tela inicial, o aparelho salva o aplicativo offline. Você carrega o pacote preparado localmente no tablet e apresenta os clipes no vestiário mesmo sem Wi-Fi ou sinal de celular.",

      "faq.q6": "Como passo um vídeo do celular para o PC sem cabos?",
      "faq.a6": "Inicie o DAVID com start_lan.bat na mesma rede Wi-Fi do celular e abra “Vestiário → Vídeo do celular (QR)”. Aponte a câmera do celular para o código QR, selecione o vídeo e envie: o arquivo vai direto pelo Wi-Fi local para o notebook, sem cabos, sem nuvem e sem instalar aplicativos.",

      "faq.q7": "O que são a Análise ao Vivo no Ginásio e o Mapa de Calor no Intervalo?",
      "faq.a7": "Com a Análise ao Vivo (/live-tag), você marca no tablet ou celular durante a partida gols, defesas, contra-ataques e, na segunda aba, os quadrantes de cada arremesso na grade 3×3 do gol. No intervalo você já tem o mapa de calor pronto por arremessador adversário! Depois do jogo, importe o arquivo .davidtags no PC e alinhe ao início do 1º tempo em um clique.",

      "faq.q8": "Como funcionam os Clipes de Feedback para WhatsApp?",
      "faq.a8": "Selecione um ou mais lances marcados (com ou sem desenhos táticos) e clique em “Clipe de Feedback WhatsApp”. O DAVID recorta o lance com precisão e comprime automaticamente abaixo de 12 MB mantendo ótima nitidez — pronto para compartilhar no grupo do time ou no privado do atleta.",

      "faq.q9": "Qual é a diferença entre Português do Brasil (PT-BR) e Português de Portugal (PT-PT)?",
      "faq.a9": "O vocabulário técnico do esporte muda muito entre o Brasil e Portugal. Por isso o DAVID mantém dois glossários totalmente separados: a versão PT-BR segue com rigor os termos oficiais da Confederação Brasileira de Handebol (CBHb) — como Handebol, Goleiro (GOL), Armador Esquerdo/Direito, Arremesso, Gols, 1º/2º tempo, Pedido de tempo, Súmula e Gol vazio — enquanto a versão PT-PT adota a terminologia oficial de Portugal, sem misturar os dois padrões.",

      "faq.q10": "Como compartilho elenco e jogadas com meu auxiliar técnico (.davidteam)?",
      "faq.a10": "Exporte sua equipe no DAVID como um arquivo leve .davidteam. Ele reúne elenco, posições, numeração padrão e todo o playbook do clube (sem arquivos pesados de vídeo). Seu auxiliar importa o arquivo em um clique e começa a trabalhar com exatamente a mesma estrutura.",

      "faq.q11": "O que acontece quando mudam os números de camisa ou entram atletas convidados?",
      "faq.a11": "No handebol amador e de base a numeração muda com frequência e atletas de outra categoria costumam completar o time. O DAVID separa a identidade do atleta do número usado em cada jogo: você ajusta camisas partida por partida e inclui convidados sem bagunçar as estatísticas da temporada.",

      "faq.q12": "A análise de jogadas funciona sem IA e com câmera inclinada?",
      "faq.a12": "Sim! Com a calibração de 4 pontos você clica uma vez em quatro pontos de referência da quadra e o DAVID corrige até ângulos bem inclinados da arquibancada. Você pode marcar, organizar e revisar jogadas com o Playbook completamente sem instalar IA.",

      "faq.q13": "Como economizo espaço em disco com vídeos grandes (Google Drive / HD USB)?",
      "faq.a13": "Uma partida inteira em Full HD ocupa facilmente vários gigabytes. Você pode arquivar as gravações originais em um HD externo USB ou no Google Drive do clube e manter no DAVID apenas os clipes curtos, estatísticas e pacotes de vestiário. O resumo de armazenamento integrado ajuda a controlar arquivos grandes.",

      "faq.q14": "O que faço se aparecer um erro ou algo parecer quebrado?",
      "faq.a14": "Primeiro vale rodar o Doutor do Sistema integrado (checa FFmpeg, banco de dados e backups) ou restaurar um dos backups automáticos dos últimos 7 dias. Se o problema continuar, clique em “Ajuda → Reportar problema”: o DAVID cria em 1 clique um pacote de diagnóstico AI-Fix-Ready anonimizado (sem vídeos!) para enviar para scrum@carloslucas.de ou abrir um GitHub Issue.",

      "faq.q15": "Como posso enviar feedback, sugerir recursos ou patrocinar o projeto?",
      "faq.a15": "O feedback de quem está todo dia no ginásio é o que move o DAVID! Escreva quando quiser para scrum@carloslucas.de ou abra uma sugestão no GitHub. Parcerias com clubes, sugestões de tradução e patrocínios voluntários para manter o projeto gratuito em evolução são muito bem-vindos.",

      "faq.q16": "Em quais sistemas operacionais o DAVID funciona?",
      "faq.a16": "O Estúdio Desktop com inicializadores rápidos (start.bat / start_lan.bat) é otimizado principalmente para Windows 10 e Windows 11 (64 bits). Como a base usa Python, FastAPI e padrões web abertos, usuários experientes também conseguem rodar no macOS ou Linux. Já o App de Vestiário e a Análise ao Vivo rodam no navegador em iOS, iPadOS, Android, Windows, macOS e Linux.",

      // --- Imprint Page ---
      "imprint.badge": "Legal e Transparência",
      "imprint.title": "Aviso Legal e Termos de Uso",
      "imprint.intro": "Informações legais conforme § 5 DDG (Lei Alemã de Serviços Digitais), junto com nosso compromisso com o handebol amador gratuito, isenção de responsabilidade e privacidade.",

      "imprint.operator_title": "Responsável pelo Conteúdo e Projeto",
      "imprint.operator_name": "Carlos Lucas",
      "imprint.operator_co": "c/o MDC#2385",
      "imprint.operator_street": "Welserstraße 3",
      "imprint.operator_city": "87463 Dietmannsried, Alemanha",
      "imprint.contact_title": "Contato",
      "imprint.contact_email_label": "E-mail:",
      "imprint.contact_web_label": "Site:",

      "imprint.mission_title": "Missão: Gratuito para o Handebol Amador no Mundo Todo",
      "imprint.mission_text": "O DAVID 1.0 é um projeto sem fins lucrativos dedicado ao handebol amador, comunitário e de base no mundo todo. Clubes, técnicos, treinadores de goleiros, voluntários e escolas podem usar o DAVID gratuitamente e sem prazo determinado para análise não comercial de treinos e jogos.",

      "imprint.commercial_title": "Proibição de Revenda ou Integração Comercial",
      "imprint.commercial_text": "Qualquer uso comercial, revenda, aluguel, oferta como serviço pago (SaaS/hospedagem) ou integração em softwares comerciais de análise é estritamente proibido sem autorização prévia e expressa por escrito de Carlos Lucas.",

      "imprint.warranty_title": "Isenção de Responsabilidade e Sem Garantia",
      "imprint.warranty_text": "O DAVID 1.0 é fornecido gratuitamente “no estado em que se encontra” (“as is”), sem garantia expressa ou implícita de qualquer tipo. Apesar do cuidado no desenvolvimento e dos backups automáticos, não assumimos responsabilidade por perda de dados, indisponibilidade, estatísticas imprecisas ou danos indiretos. Mantenha sempre cópias independentes dos vídeos e bancos de dados importantes do seu clube.",

      "imprint.privacy_title": "Privacidade neste Site",
      "imprint.privacy_text": "Este site do projeto é 100% estático e não usa scripts externos de rastreamento, cookies de publicidade nem fontes hospedadas em terceiros. Apenas o idioma escolhido é salvo localmente no seu navegador (localStorage). Vídeos de usuários nunca são enviados para nenhum servidor.",

      "imprint.sponsor_title": "Feedback, Sugestões e Patrocínios",
      "imprint.sponsor_text": "Usa o DAVID no seu clube e tem ideias de novos recursos, feedback prático ou interesse em patrocinar ou apoiar o projeto? Será um prazer receber sua mensagem!",
      "imprint.sponsor_btn_email": "Escrever para scrum@carloslucas.de",
      "imprint.sponsor_btn_github": "Visitar Repositório GitHub",
    },
  };

  let currentLang = "de";
  const listeners = new Set();

  function normalizeLang(raw) {
    if (!raw || typeof raw !== "string") return null;
    const cleaned = raw.trim().replace(/_/g, "-");
    if (!cleaned) return null;
    const lower = cleaned.toLowerCase();
    if (lower === "de" || lower.startsWith("de-")) return "de";
    if (lower === "en" || lower.startsWith("en-")) return "en";
    if (lower === "pt-br" || lower === "ptbr" || lower.startsWith("pt-br-")) return "pt-BR";
    if (lower === "pt-pt" || lower === "ptpt" || lower.startsWith("pt-pt-") || lower === "pt") return "pt-PT";
    return null;
  }

  function readUrlLang() {
    try {
      if (typeof window === "undefined" || !window.location || !window.location.search) return null;
      const params = new URLSearchParams(window.location.search);
      return normalizeLang(params.get("lang"));
    } catch (_) {
      return null;
    }
  }

  function readStoredLang() {
    try {
      if (typeof localStorage === "undefined") return null;
      return normalizeLang(localStorage.getItem(STORAGE_KEY));
    } catch (_) {
      return null;
    }
  }

  function readNavigatorLang() {
    try {
      if (typeof navigator === "undefined") return null;
      const candidates = [];
      if (Array.isArray(navigator.languages)) {
        for (let i = 0; i < navigator.languages.length; i += 1) {
          candidates.push(navigator.languages[i]);
        }
      }
      if (navigator.language) candidates.push(navigator.language);
      for (let i = 0; i < candidates.length; i += 1) {
        const match = normalizeLang(candidates[i]);
        if (match) return match;
      }
      return null;
    } catch (_) {
      return null;
    }
  }

  function resolveInitialLang() {
    return readUrlLang() || readStoredLang() || readNavigatorLang() || "de";
  }

  function interpolate(text, vars) {
    if (!vars || typeof vars !== "object") return text;
    return String(text).replace(/\{([a-zA-Z_][a-zA-Z0-9_]*)\}/g, function (match, name) {
      return Object.prototype.hasOwnProperty.call(vars, name) ? String(vars[name]) : match;
    });
  }

  function t(key, varsOrFallback, fallback) {
    const dict = MESSAGES[currentLang] || MESSAGES.de;
    let raw = Object.prototype.hasOwnProperty.call(dict, key)
      ? dict[key]
      : Object.prototype.hasOwnProperty.call(MESSAGES.de, key)
        ? MESSAGES.de[key]
        : null;

    if (raw === null) {
      if (typeof varsOrFallback === "string") return varsOrFallback;
      if (typeof fallback === "string") return fallback;
      return key;
    }

    if (varsOrFallback && typeof varsOrFallback === "object") {
      return interpolate(raw, varsOrFallback);
    }
    return raw;
  }

  function getLang() {
    return currentLang;
  }

  function getHandbookUrl(lang) {
    const target = normalizeLang(lang) || currentLang;
    return HANDBOOK_URLS[target] || HANDBOOK_URLS.de;
  }

  function updateHandbookLinks(root, lang) {
    if (!root || typeof root.querySelectorAll !== "function") return;
    const url = getHandbookUrl(lang);
    const links = root.querySelectorAll("a[data-handbook-link]");
    for (let i = 0; i < links.length; i += 1) {
      const link = links[i];
      const attrLang = normalizeLang(link.getAttribute("data-handbook-lang") || link.getAttribute("data-handbook-link"));
      link.setAttribute("href", attrLang ? getHandbookUrl(attrLang) : url);
    }
  }

  function syncLangButtons(root, lang) {
    if (!root || typeof root.querySelectorAll !== "function") return;
    const buttons = root.querySelectorAll("[data-site-lang]");
    for (let i = 0; i < buttons.length; i += 1) {
      const btn = buttons[i];
      const btnLang = normalizeLang(btn.getAttribute("data-site-lang"));
      const isActive = btnLang === lang;
      btn.classList.toggle("active", isActive);
      btn.classList.toggle("is-active", isActive);
      btn.setAttribute("aria-pressed", isActive ? "true" : "false");
    }
  }

  function applyDom(root) {
    const scope = root || (typeof document !== "undefined" ? document : null);
    if (!scope || typeof scope.querySelectorAll !== "function") return;

    const textEls = scope.querySelectorAll("[data-s18n]");
    for (let i = 0; i < textEls.length; i += 1) {
      const el = textEls[i];
      const key = el.getAttribute("data-s18n");
      if (key) el.textContent = t(key);
    }

    const htmlEls = scope.querySelectorAll("[data-s18n-html]");
    for (let i = 0; i < htmlEls.length; i += 1) {
      const el = htmlEls[i];
      const key = el.getAttribute("data-s18n-html");
      if (key) el.innerHTML = t(key);
    }

    const phEls = scope.querySelectorAll("[data-s18n-placeholder]");
    for (let i = 0; i < phEls.length; i += 1) {
      const el = phEls[i];
      const key = el.getAttribute("data-s18n-placeholder");
      if (key) el.setAttribute("placeholder", t(key));
    }

    const titleEls = scope.querySelectorAll("[data-s18n-title]");
    for (let i = 0; i < titleEls.length; i += 1) {
      const el = titleEls[i];
      const key = el.getAttribute("data-s18n-title");
      if (key) el.setAttribute("title", t(key));
    }

    const altEls = scope.querySelectorAll("[data-s18n-alt]");
    for (let i = 0; i < altEls.length; i += 1) {
      const el = altEls[i];
      const key = el.getAttribute("data-s18n-alt");
      if (key) el.setAttribute("alt", t(key));
    }

    const ariaEls = scope.querySelectorAll("[data-s18n-aria-label]");
    for (let i = 0; i < ariaEls.length; i += 1) {
      const el = ariaEls[i];
      const key = el.getAttribute("data-s18n-aria-label");
      if (key) el.setAttribute("aria-label", t(key));
    }

    updateHandbookLinks(scope, currentLang);
    syncLangButtons(scope, currentLang);
  }

  function setMetaContent(selector, value) {
    if (!value || typeof document === "undefined" || typeof document.querySelector !== "function") return;
    const el = document.querySelector(selector);
    if (el && typeof el.setAttribute === "function") {
      el.setAttribute("content", value);
    }
  }

  function setLang(lang) {
    const prevLang = currentLang;
    const normalized = normalizeLang(lang) || "de";
    currentLang = normalized;

    try {
      if (typeof localStorage !== "undefined") {
        localStorage.setItem(STORAGE_KEY, normalized);
      }
    } catch (_) {
      // Ignore storage errors in restricted environments
    }

    if (typeof document !== "undefined") {
      if (document.documentElement) {
        document.documentElement.lang = normalized;
      }
      applyDom(document);
      if (document.body && document.body.dataset) {
        if (document.body.dataset.pageTitleKey) {
          const titleKey = document.body.dataset.pageTitleKey;
          const resolvedTitle = t(titleKey, "");
          if (resolvedTitle) {
            document.title = resolvedTitle;
            setMetaContent('meta[property="og:title"]', resolvedTitle);
            setMetaContent('meta[name="twitter:title"]', resolvedTitle);
          }
        }
        if (document.body.dataset.pageDescKey) {
          const descKey = document.body.dataset.pageDescKey;
          const resolvedDesc = t(descKey, "");
          if (resolvedDesc) {
            setMetaContent('meta[name="description"]', resolvedDesc);
            setMetaContent('meta[property="og:description"]', resolvedDesc);
            setMetaContent('meta[name="twitter:description"]', resolvedDesc);
          }
        }
      }
      setMetaContent('meta[property="og:locale"]', OG_LOCALES[normalized] || "de_DE");
    }

    listeners.forEach(function (fn) {
      try {
        fn(normalized, prevLang);
      } catch (err) {
        if (typeof console !== "undefined" && console.error) {
          console.error("[DavidSiteI18n] onChange listener error:", err);
        }
      }
    });

    return normalized;
  }

  function init() {
    const initial = resolveInitialLang();
    return setLang(initial);
  }

  function onChange(listener) {
    if (typeof listener !== "function") {
      return function () {};
    }
    listeners.add(listener);
    return function unsubscribe() {
      listeners.delete(listener);
    };
  }

  const api = {
    SUPPORTED: SUPPORTED.slice(),
    FAQ_CATEGORIES: Object.assign({}, FAQ_CATEGORIES),
    getLang: getLang,
    setLang: setLang,
    init: init,
    t: t,
    applyDom: applyDom,
    getHandbookUrl: getHandbookUrl,
    onChange: onChange,
  };

  if (typeof global !== "undefined") {
    global.DavidSiteI18n = api;
  }
  if (typeof module !== "undefined" && module.exports) {
    module.exports = Object.assign({ MESSAGES: MESSAGES }, api);
  }
})(typeof window !== "undefined" ? window : globalThis);
