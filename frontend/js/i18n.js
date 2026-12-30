/* DAVID 1.0 - Single-Source-of-Truth Client i18n Runtime (window.DavidI18n) */
/* Loaded FIRST in index.html before resilience.js. Zero external dependencies. */
window.DavidI18n = (() => {
  const SUPPORTED = ["de", "en", "pt-PT", "pt-BR"];
  const DEFAULT_LANG = "de";
  const STORAGE_KEY = "david_lang";

  const LANG_META = {
    de: { code: "de", short: "DE", flag: "🇩🇪", label: "🇩🇪 DE", name: "Deutsch", imprintTab: "de" },
    en: { code: "en", short: "EN", flag: "🇬🇧", label: "🇬🇧 EN", name: "English", imprintTab: "en" },
    "pt-PT": { code: "pt-PT", short: "PT-PT", flag: "🇵🇹", label: "🇵🇹 PT-PT", name: "Português (PT)", imprintTab: "pt" },
    "pt-BR": { code: "pt-BR", short: "PT-BR", flag: "🇧🇷", label: "🇧🇷 PT-BR", name: "Português (BR)", imprintTab: "pt" },
  };

  // Canonical DB position code -> glossary keys
  const POS_TO_ABBR_KEY = {
    TW: "GK", GK: "GK", GR: "GK", GOL: "GK",
    LA: "LW", LW: "LW", PE: "LW",
    RA: "RW", RW: "RW", PD: "RW",
    RL: "LB", LB: "LB", LE: "LB", AE: "LB",
    RM: "CB", CB: "CB", C: "CB",
    RR: "RB", RB: "RB", LD: "RB", AD: "RB",
    KM: "PV", PV: "PV",
    "7M": "7m",
  };

  const POS_TO_NAME_KEY = {
    GK: "goalkeeper",
    LW: "left_wing",
    RW: "right_wing",
    LB: "left_back",
    CB: "center_back",
    RB: "right_back",
    PV: "pivot",
  };

  // Minimal offline fallback glossary & strings in case fetch fails on first boot
  const OFFLINE_FALLBACK = {
    de: {
      glossary: {
        abbreviations: { GK: "TW", LW: "LA", RW: "RA", LB: "RL", CB: "RM", RB: "RR", PV: "KM", FB: "TGS", "7m": "7m", "2min": "2 Min." },
        positions: { goalkeeper: "Torwart", left_wing: "Linksaußen", right_wing: "Rechtsaußen", left_back: "Rückraum Links", center_back: "Rückraum Mitte", right_back: "Rückraum Rechts", pivot: "Kreisläufer" },
      },
      messages: { common: { app_title: "DAVID 1.0 – Handball Video-Analyse & Schnitt" } },
    },
    en: {
      glossary: {
        abbreviations: { GK: "GK", LW: "LW", RW: "RW", LB: "LB", CB: "CB", RB: "RB", PV: "PV", FB: "FB", "7m": "7m", "2min": "2 min" },
        positions: { goalkeeper: "Goalkeeper", left_wing: "Left Wing", right_wing: "Right Wing", left_back: "Left Back", center_back: "Center Back", right_back: "Right Back", pivot: "Pivot" },
      },
      messages: { common: { app_title: "DAVID 1.0 – Handball Video Analysis & Clipping" } },
    },
    "pt-PT": {
      glossary: {
        abbreviations: { GK: "GR", LW: "PE", RW: "PD", LB: "LE", CB: "C", RB: "LD", PV: "PV", FB: "CA", "7m": "7m", "2min": "2 min" },
        positions: { goalkeeper: "Guarda-redes", left_wing: "Ponta Esquerda", right_wing: "Ponta Direita", left_back: "Lateral Esquerdo", center_back: "Central", right_back: "Lateral Direito", pivot: "Pivô" },
      },
      messages: { common: { app_title: "DAVID 1.0 – Análise de Vídeo e Corte de Andebol" } },
    },
    "pt-BR": {
      glossary: {
        abbreviations: { GK: "GOL", LW: "PE", RW: "PD", LB: "AE", CB: "C", RB: "AD", PV: "PV", FB: "CA", "7m": "7m", "2min": "2 min" },
        positions: { goalkeeper: "Goleiro", left_wing: "Ponta Esquerda", right_wing: "Ponta Direita", left_back: "Armador Esquerdo", center_back: "Central", right_back: "Armador Direito", pivot: "Pivô" },
      },
      messages: { common: { app_title: "DAVID 1.0 – Análise de Vídeo e Cortes de Handebol" } },
    },
  };

  // Extra exact German UI strings not strictly 1:1 in locale JSON keys
  // (keeps switching DE <-> EN <-> PT-PT <-> PT-BR seamless even for inline modal captions)
  const EXTRA_PHRASES = {
    en: {
      "Team": "Team",
      "Analyse": "Analysis",
      "Kabine": "Locker Room",
      "Archiv": "Archive",
      "Ansicht": "View",
      "Export": "Export",
      "Hilfe": "Help",
      "Schließen": "Close",
      "Speichern": "Save",
      "Abbrechen": "Cancel",
      "Löschen": "Delete",
      "Bearbeiten": "Edit",
      "Zurück": "Back",
      "Weiter": "Next",
      "Fertig": "Done",
      "Laden": "Load",
      "OK": "OK",
      "Entfernen": "Remove",
      "Neu": "New",
      "+ Neu": "+ New",
      "Verknüpfen": "Link",
      "Spieler": "Player",
      "Spielzug": "Play",
      "Kategorie": "Category",
      "Abwehr": "Defense",
      "Muster": "Pattern",
      "Aktionen": "Actions",
      "Eingesetzt": "Played",
      "Nr. heute": "No. today",
      "Position": "Position",
      "Notiz für dieses Spiel": "Match note",
      "Trikot-Nr.": "Jersey #",
      "Vor- und Nachname": "Full name",
      "Wurfhand": "Shooting hand",
      "Notizen": "Notes",
      "Rolle": "Role",
      "Team:": "Team:",
      "Gegner:": "Opponent:",
      "Format": "Format",
      "Ausschnitt": "Framing",
      "Layout-Stil": "Layout style",
      "Auflösung": "Resolution",
      "Primär": "Primary",
      "Akzent": "Accent",
      "Teamfarben": "Team colors",
      "Überschrift": "Headline",
      "Spiele": "Matches",
      "Tore": "Goals",
      "Fehlwürfe": "Missed shots",
      "Paraden": "Saves",
      "Gegentore": "Goals against",
      "Assists": "Assists",
      "Ballgewinne": "Steals",
      "Gegenstöße": "Fast breaks",
      "Würfe": "Shots",
      "Clips": "Clips",
      "Qualitäts-Score": "Quality Score",
      "Stark-Quote": "Strong %",
      "Fouls / Strafen": "Fouls / Penalties",
      "Manuell": "Manual",
      "KI (offen)": "AI (pending)",
      "KI (alle)": "AI (all)",
      "Alle Bewertungen": "All ratings",
      "Alle Quellen": "All sources",
      "Alle Zustände": "All statuses",
      "Alle Teams": "All teams",
      "KI aus": "AI off",
      "Fokus-Ansicht": "Focus view",
      "Alle Optionen": "All options",
      "Angriff": "Offense",
      "Standard": "Set piece",
      "Rechts": "Right",
      "Links": "Left",
      "720p (schnell)": "720p (fast)",
      "1080p Full-HD": "1080p Full HD",
      "9:16 Reels / Story": "9:16 Reels / Story",
      "4:5 Feed-Post": "4:5 Feed Post",
      "Ganzes Feld (Blur)": "Full court (Blur)",
      "Fokus-Crop (Vollbild)": "Focus crop (Full screen)",
      "Trainer-Fokus": "Coach Focus",
      "Eltern / Spieler": "Parents / Player",
      "Gegenstoß / Tempo": "Fast Break / Pace",
      "Überzahl / 7g6": "Power Play / 7v6",
      "Individuelle Technik": "Individual Technique",
      "Gegner-Scouting": "Opponent Scouting",
      "Nur diesen Gegner zeigen": "Show only this opponent",
      "Spielzug & Vorbereitung": "Play & Setup",
      "Doppelte Nummern überspringen": "Skip duplicate numbers",
      "Weiteres Team zuordnen": "Assign another team",
      "+ Zuordnen": "+ Assign",
      "Auto (Standard)": "Auto (Default)",
      "Tribüne Mitte": "Mid-Stand",
      "Schräg / Ecke": "Corner / Angle",
      "Hinterm Tor": "Behind Goal",
      "Handy / bewegt": "Handheld / Mobile",
      "Qualität wird geprüft…": "Checking quality…",
      "Wackler, Lichtflimmern & schwarze Ränder werden automatisch geprüft.": "Camera shake, flicker & black borders are checked automatically.",
      "Standard-Einstellungen": "Default Settings",
      "Kader": "Roster",
      "Spielzüge & Gegner-Playbook": "Plays & Opponent Playbook",
      "Video-Labels": "Video Labels",
      "Gelernte OCR-/Spielzug-Muster": "Learned OCR/Play Patterns",
      "Instagram-Vorlagen": "Instagram Templates",
      "Standard-Rolle": "Default role",
      "Standard-Fokusthema": "Default focus topic",
      "Standard-Team": "Default team",
      "— Kein Standard-Team —": "— No default team —",
      "Beim Start direkt das zuletzt bearbeitete Video öffnen": "Automatically open the last edited video on startup",
      "💾 Profil speichern": "💾 Save profile",
      "💾 Speichern": "💾 Save",
      "🔄 Aktualisieren": "🔄 Refresh",
      "🔄 Prüfen": "🔄 Check",
      "🔄 Erneut prüfen": "🔄 Check again",
      "↺ Neu": "↺ Reset",
      "✕ Abbrechen": "✕ Cancel",
      "✓ Speichern": "✓ Save",
      "🗑 Entfernen": "🗑 Remove",
      "✕ Schließen": "✕ Close",
      "📋 Kopieren": "📋 Copy",
      "↗ Öffnen": "↗ Open",
      "▶ Öffnen": "▶ Open",
      "↓ Herunterladen": "↓ Download",
      "⬇ Herunterladen": "⬇ Download",
      "♻ Wiederherstellen": "♻ Restore",
      "➕ Jetzt sichern": "➕ Back up now",
      "🔧 Automatisch reparieren": "🔧 Auto-repair",
      "🔄 Neu berechnen": "🔄 Recalculate",
      "🧹 Ausgewählten Cache leeren": "🧹 Clear selected cache",
      "⚙ Labels": "⚙ Labels",
      "📦 Archiv": "📦 Archive",
      "📂 Video hinzufügen": "📂 Add video",
      "⚡ Direkt vom PC öffnen": "⚡ Open directly from PC",
      "📥 Kopie in DAVID hochladen": "📥 Upload copy to DAVID",
      "Empfohlen": "Recommended",
      "Ausblenden ▴": "Hide ▴",
      "Modus wechseln ▾": "Switch mode ▾",
      "0 auf dem Feld": "0 on court",
      "0 Clips (0s)": "0 clips (0s)",
      "0 Clips ausgewählt": "0 clips selected",
      "Kandidat 0 von 0": "Candidate 0 of 0",
      "Analyse läuft...": "Analysis running…",
      "Bitte kurz warten...": "Please wait…",
      "Exportiert...": "Exporting…",
      "Läuft...": "Running…",
      "Prüfe Netzwerk-Status...": "Checking network status…",
      "720p-Clips werden vorbereitet...": "Preparing 720p clips…",
      "Export läuft...": "Export running…",
      "Anleitung": "Guide",
      "Vorschau": "Preview",
      "Seitenleisten-Bereiche": "Sidebar sections",
      "← Zurück": "← Back",
      "Weiter →": "Next →",
      "🚀 Einrichtung abschließen": "🚀 Finish setup",
      "✓ Bestätigen (Lernen)": "✓ Confirm (Learn)",
      "ℹ Impressum": "ℹ Legal Notice",
      "ℹ Impressum & Lizenz": "ℹ Legal Notice & License",
      "📖 Handbuch mit Bildern": "📖 Illustrated Manual",
      "🐞 Diagnose-Paket": "🐞 Diagnostics Pack",
      "Tipp: Klick auf ein Vorschaubild vergrößert die 6-Bilder-Bewegungsschleife.": "Tip: Click a preview image to enlarge the 6-frame motion loop.",
      "Alle gespeicherten Kabinen-Besprechungen. „Live“ funktioniert sofort ohne Export-Wartezeit!": "All saved locker room meetings. 'Live' works instantly with zero export wait!",
      "Neue Kabinen-Session": "New Locker Room Session",
      "↺ Leeren / Neu": "↺ Clear / New",
      "Standard-PIN übernehmen": "Use default PIN",
      "+ Video-Clips": "+ Video clips",
      "Gespeicherte Offline-Pakete (.davidpack), MP4-ZIPs und Gesamt-MP4s.": "Saved offline packs (.davidpack), MP4 ZIPs and merged MP4s.",
      "⚙ Kabine & WLAN-Autostart anpassen": "⚙ Configure Locker Room & Wi-Fi autostart",
      "Format: .davidpack · ☁ Auto-Archiv": "Format: .davidpack · ☁ Auto-archive",
      "Standard: 720p · Info-Balken · Zeichnungen · Crop": "Default: 720p · Info bar · Drawings · Crop",
      "Optionen für diesen Export anpassen": "Customize options for this export",
      "Einzelclips als ZIP-Archiv": "Individual clips as ZIP",
      "Ein Gesamt-Video (MP4)": "Single merged video (MP4)",
      "✂ Clip-Fokus/Crop anwenden": "✂ Apply clip focus/crop",
      "Notiz / Coaching-Hinweis...": "Note / coaching tip…",
      "Oder neuen Dateipfad einfügen...": "Or paste a new file path…",
      "Suchen...": "Search…",
      "Upload...": "Uploading…",
      "Zurücksetzen unter": "Reset under",
      "⚙ Einstellungen → System & Wartung": "⚙ Settings → System & Maintenance",
      "KI-Spielererkennung optional in": "AI player detection optional in",
      "⚙ KI & Leistung installieren": "⚙ Install in AI & Performance",
      "Schiedsrichterpfiffe, Jubel, Pausen & Spielfeldseite.": "Referee whistles, cheers, breaks & court half.",
      "Prüfe installierte Pakete...": "Checking installed packages…",
      "🔄 Archiv-Ordner prüfen": "🔄 Check archive folder",
      "📦 Archiv-Ordner prüfen": "📦 Check archive folder",
      "Hinweis: Vereinslogo, Intro/Outro & Hintergrundmusik sind im Template schon vorbereitet und können später ergänzt werden.": "Note: Club logo, intro/outro & background music are prepared in the template for future additions.",
      "Lege für genau dieses Spiel die tatsächlichen Trikotnummern fest (z. B. heute #8 statt Standard #5). Dein Stammkader bleibt unverändert!": "Set the actual jersey numbers for this match only (e.g. #8 today instead of default #5). Your master roster stays unchanged!",
      "Ordne denselben Spieler weiteren Mannschaften zu (z. B. Stadt- oder Landesauswahl) mit jeweils eigener Trikotnummer – so muss er niemals doppelt angelegt werden!": "Assign the same player to additional teams (e.g. district or regional selection) with their own jersey number — no duplicates needed!",
      "Team-Starter-Paket (.davidteam) mit Co-Trainer teilen": "Share team starter pack (.davidteam) with assistant coach",
      "Tasten: 1–3 Vorschlag · G Ignorieren · S/→ Weiter · V Video": "Keys: 1–3 Suggestion · G Ignore · S/→ Skip · V Video",
      "💡 Tipp: Sobald du Clips einem Spielzug zuweist, lernt DAVID automatisch ohne KI das Bewegungs- & Umbau-Muster (inkl. Seitenwechsel 1./2. Halbzeit).": "💡 Tip: As soon as you assign clips to a play, DAVID automatically learns the motion & setup pattern without AI (incl. half-time side switch).",
      "DAVID 1.0 — für den Amateurhandball weltweit 🤾": "DAVID 1.0 — for amateur handball worldwide 🤾",
      "In: — | Out: —": "In: — | Out: —",
      "Spieler / Kader": "Players / Roster",
      "Spielzüge": "Plays",
      "Teams": "Teams",
      "Notiz (optional)": "Note (optional)",
      "0.25× Zeitlupe": "0.25× Slow-Mo",
      "0.5× Zeitlupe": "0.5× Slow-Mo",
      "1.0× Normal": "1.0× Normal",
      "2.0× Schnell": "2.0× Fast",
      "↖ Auswahl": "↖ Select",
      "➔ Pfeil": "➔ Arrow",
      "⇢ Pass": "⇢ Pass",
      "╱ Linie": "╱ Line",
      "◯ Kreis": "◯ Circle",
      "◎ Spotlight": "◎ Spotlight",
      "✂ Crop": "✂ Crop",
      "✎ Stift": "✎ Pen",
      "T Text": "T Text",
      "🔍 Zoom→Crop": "🔍 Zoom→Crop",
      "📐 Spielfeld (4 Pkt.)": "📐 Court (4 pts)",
      "➕ Keyframe": "➕ Keyframe",
      "✨ Auto-Spotlight": "✨ Auto-Spotlight",
      "↩ Rückgängig": "↩ Undo",
      "−5s": "−5s",
      "+5s": "+5s",
      "1:1": "1:1",
      "WLAN-IP:": "Wi-Fi IP:",
      "⏳ Erstelle QR-Code…": "⏳ Creating QR code…",
      "📂 Datei auswählen (.davidtags / .json)": "📂 Select file (.davidtags / .json)",
      "Link kopiert!": "Link copied!",
      "Live-Hallen-Tagger": "Live Arena Tagger",
      "QR-Session konnte nicht gestartet werden.": "Could not start QR session.",
      "Löschen fehlgeschlagen.": "Delete failed.",
      "Bitte zuerst Live-Tags aus dem Posteingang oder einer Datei wählen.": "Please select live tags from the inbox or a file first.",
      "Live-Tag-Import fehlgeschlagen.": "Live tag import failed.",
      "WhatsApp-Feedback (<12 MB)": "WhatsApp Feedback (<12 MB)",
      "Zeichnungen eingebrannt": "Drawings burned in",
      "Dateiname:": "Filename:",
      "🐞 Diagnose- & Fehlerpaket (Support & Debugging)": "🐞 Diagnostics & Error Bundle (Support & Debugging)",
      "Was hast du gerade gemacht? (optional)": "What were you doing? (optional)",
      "📦 Diagnose-Paket (.zip) erstellen": "📦 Create diagnostics bundle (.zip)",
      "✉ Per E-Mail melden": "✉ Report via email",
      "📜 Live-Log-Ansicht anzeigen": "📜 Show live log viewer",
      "🔄 Logs aktualisieren": "🔄 Refresh logs",
      "Logs werden beim Öffnen geladen…": "Logs load when opened…",
      "Problem melden": "Report problem",
      "Video vom Handy empfangen": "Receive video from phone",
      "Live-Tags": "Live tags",
    },
    "pt-PT": {
      "Team": "Equipa",
      "Analyse": "Análise",
      "Kabine": "Balneário",
      "Archiv": "Arquivo",
      "Ansicht": "Vista",
      "Export": "Exportar",
      "Hilfe": "Ajuda",
      "Schließen": "Fechar",
      "Speichern": "Guardar",
      "Abbrechen": "Cancelar",
      "Löschen": "Eliminar",
      "Bearbeiten": "Editar",
      "Zurück": "Voltar",
      "Weiter": "Seguinte",
      "Fertig": "Concluído",
      "Laden": "Carregar",
      "OK": "OK",
      "Entfernen": "Remover",
      "Neu": "Novo",
      "+ Neu": "+ Novo",
      "Verknüpfen": "Associar",
      "Spieler": "Jogador",
      "Spielzug": "Jogada",
      "Kategorie": "Categoria",
      "Abwehr": "Defesa",
      "Muster": "Padrão",
      "Aktionen": "Ações",
      "Eingesetzt": "Utilizado",
      "Nr. heute": "N.º hoje",
      "Position": "Posição",
      "Notiz für dieses Spiel": "Nota do jogo",
      "Trikot-Nr.": "N.º Camisola",
      "Vor- und Nachname": "Nome completo",
      "Wurfhand": "Mão de remate",
      "Notizen": "Notas",
      "Rolle": "Função",
      "Team:": "Equipa:",
      "Gegner:": "Adversário:",
      "Format": "Formato",
      "Ausschnitt": "Enquadramento",
      "Layout-Stil": "Estilo de layout",
      "Auflösung": "Resolução",
      "Primär": "Primária",
      "Akzent": "Destaque",
      "Teamfarben": "Cores da equipa",
      "Überschrift": "Título",
      "Spiele": "Jogos",
      "Tore": "Golos",
      "Fehlwürfe": "Remates falhados",
      "Paraden": "Defesas",
      "Gegentore": "Golos sofridos",
      "Assists": "Assistências",
      "Ballgewinne": "Recuperações",
      "Gegenstöße": "Contra-ataques",
      "Würfe": "Remates",
      "Clips": "Clipes",
      "Qualitäts-Score": "Pontuação de Qualidade",
      "Stark-Quote": "% Positivos",
      "Fouls / Strafen": "Faltas / Sanções",
      "Manuell": "Manual",
      "KI (offen)": "IA (pendentes)",
      "KI (alle)": "IA (todos)",
      "Alle Bewertungen": "Todas as avaliações",
      "Alle Quellen": "Todas as origens",
      "Alle Zustände": "Todos os estados",
      "Alle Teams": "Todas as equipas",
      "KI aus": "IA deslig.",
      "Fokus-Ansicht": "Vista de foco",
      "Alle Optionen": "Todas as opções",
      "Angriff": "Ataque",
      "Standard": "Bola parada",
      "Rechts": "Direita",
      "Links": "Esquerda",
      "720p (schnell)": "720p (rápido)",
      "1080p Full-HD": "1080p Full-HD",
      "9:16 Reels / Story": "9:16 Reels / Story",
      "4:5 Feed-Post": "4:5 Publicação Feed",
      "Ganzes Feld (Blur)": "Campo inteiro (Blur)",
      "Fokus-Crop (Vollbild)": "Recorte de foco (Ecrã inteiro)",
      "Trainer-Fokus": "Foco do Treinador",
      "Eltern / Spieler": "Pais / Jogador",
      "Gegenstoß / Tempo": "Contra-ataque / Ritmo",
      "Überzahl / 7g6": "Superioridade / 7x6",
      "Individuelle Technik": "Técnica Individual",
      "Gegner-Scouting": "Scouting do Adversário",
      "Nur diesen Gegner zeigen": "Mostrar apenas este adversário",
      "Spielzug & Vorbereitung": "Jogada e Preparação",
      "Doppelte Nummern überspringen": "Ignorar números duplicados",
      "Weiteres Team zuordnen": "Associar outra equipa",
      "+ Zuordnen": "+ Associar",
      "Auto (Standard)": "Auto (Padrão)",
      "Tribüne Mitte": "Bancada Central",
      "Schräg / Ecke": "Oblíquo / Canto",
      "Hinterm Tor": "Atrás da Baliza",
      "Handy / bewegt": "Telemóvel / em movimento",
      "Qualität wird geprüft…": "A verificar qualidade…",
      "Wackler, Lichtflimmern & schwarze Ränder werden automatisch geprüft.": "Tremores, cintilação e margens pretas são verificados automaticamente.",
      "Standard-Einstellungen": "Definições Padrão",
      "Kader": "Plantel",
      "Spielzüge & Gegner-Playbook": "Jogadas e Playbook do Adversário",
      "Video-Labels": "Etiquetas de Vídeo",
      "Gelernte OCR-/Spielzug-Muster": "Padrões OCR/Jogadas Aprendidos",
      "Instagram-Vorlagen": "Modelos de Instagram",
      "Standard-Rolle": "Função padrão",
      "Standard-Fokusthema": "Tema de foco padrão",
      "Standard-Team": "Equipa padrão",
      "— Kein Standard-Team —": "— Sem equipa padrão —",
      "Beim Start direkt das zuletzt bearbeitete Video öffnen": "Abrir diretamente o último vídeo editado ao iniciar",
      "💾 Profil speichern": "💾 Guardar perfil",
      "💾 Speichern": "💾 Guardar",
      "🔄 Aktualisieren": "🔄 Atualizar",
      "🔄 Prüfen": "🔄 Verificar",
      "🔄 Erneut prüfen": "🔄 Verificar novamente",
      "↺ Neu": "↺ Repor",
      "✕ Abbrechen": "✕ Cancelar",
      "✓ Speichern": "✓ Guardar",
      "🗑 Entfernen": "🗑 Remover",
      "✕ Schließen": "✕ Fechar",
      "📋 Kopieren": "📋 Copiar",
      "↗ Öffnen": "↗ Abrir",
      "▶ Öffnen": "▶ Abrir",
      "⬇ Herunterladen": "⬇ Descarregar",
      "♻ Wiederherstellen": "♻ Restaurar",
      "➕ Jetzt sichern": "➕ Criar cópia agora",
      "🔧 Automatisch reparieren": "🔧 Reparar automaticamente",
      "🔄 Neu berechnen": "🔄 Recalcular",
      "🧹 Ausgewählten Cache leeren": "🧹 Limpar cache selecionada",
      "⚙ Labels": "⚙ Etiquetas",
      "📦 Archiv": "📦 Arquivo",
      "📂 Video hinzufügen": "📂 Adicionar vídeo",
      "⚡ Direkt vom PC öffnen": "⚡ Abrir diretamente do PC",
      "📥 Kopie in DAVID hochladen": "📥 Carregar cópia para o DAVID",
      "Empfohlen": "Recomendado",
      "Ausblenden ▴": "Ocultar ▴",
      "Modus wechseln ▾": "Mudar modo ▾",
      "0 auf dem Feld": "0 em campo",
      "0 Clips (0s)": "0 clipes (0s)",
      "0 Clips ausgewählt": "0 clipes selecionados",
      "Kandidat 0 von 0": "Candidato 0 de 0",
      "Analyse läuft...": "Análise em curso…",
      "Bitte kurz warten...": "Por favor, aguarde…",
      "Exportiert...": "A exportar…",
      "Läuft...": "Em curso…",
      "Prüfe Netzwerk-Status...": "A verificar estado da rede…",
      "720p-Clips werden vorbereitet...": "A preparar clipes 720p…",
      "Export läuft...": "Exportação em curso…",
      "Anleitung": "Guia",
      "Vorschau": "Pré-visualização",
      "Seitenleisten-Bereiche": "Secções da barra lateral",
      "← Zurück": "← Voltar",
      "Weiter →": "Seguinte →",
      "🚀 Einrichtung abschließen": "🚀 Concluir configuração",
      "✓ Bestätigen (Lernen)": "✓ Confirmar (Aprender)",
      "ℹ Impressum": "ℹ Ficha Técnica",
      "ℹ Impressum & Lizenz": "ℹ Ficha Técnica e Licença",
      "📖 Handbuch mit Bildern": "📖 Manual Ilustrado",
      "🐞 Diagnose-Paket": "🐞 Pacote de Diagnóstico",
      "DAVID 1.0 — für den Amateurhandball weltweit 🤾": "DAVID 1.0 — para o andebol amador no mundo 🤾",
      "In: — | Out: —": "In: — | Out: —",
      "Spieler / Kader": "Jogadores / Plantel",
      "Spielzüge": "Jogadas",
      "Teams": "Equipas",
      "Notiz (optional)": "Nota (opcional)",
      "0.25× Zeitlupe": "0.25× Câmara lenta",
      "0.5× Zeitlupe": "0.5× Câmara lenta",
      "1.0× Normal": "1.0× Normal",
      "2.0× Schnell": "2.0× Rápido",
      "↖ Auswahl": "↖ Selecionar",
      "➔ Pfeil": "➔ Seta",
      "⇢ Pass": "⇢ Passe",
      "╱ Linie": "╱ Linha",
      "◯ Kreis": "◯ Círculo",
      "◎ Spotlight": "◎ Destaque",
      "✂ Crop": "✂ Recorte",
      "✎ Stift": "✎ Caneta",
      "T Text": "T Texto",
      "🔍 Zoom→Crop": "🔍 Zoom→Recorte",
      "📐 Spielfeld (4 Pkt.)": "📐 Campo (4 pts)",
      "➕ Keyframe": "➕ Keyframe",
      "✨ Auto-Spotlight": "✨ Auto-Destaque",
      "↩ Rückgängig": "↩ Anular",
      "−5s": "−5s",
      "+5s": "+5s",
      "1:1": "1:1",
      "↓ Herunterladen": "↓ Descarregar",
      "Tipp: Klick auf ein Vorschaubild vergrößert die 6-Bilder-Bewegungsschleife.": "Dica: clique numa pré-visualização para ampliar o ciclo de movimento de 6 imagens.",
      "Alle gespeicherten Kabinen-Besprechungen. „Live“ funktioniert sofort ohne Export-Wartezeit!": "Todas as reuniões de balneário guardadas. \"Em direto\" funciona logo, sem esperar pela exportação!",
      "Neue Kabinen-Session": "Nova Sessão de Balneário",
      "↺ Leeren / Neu": "↺ Limpar / Nova",
      "Standard-PIN übernehmen": "Usar PIN padrão",
      "+ Video-Clips": "+ Clipes de vídeo",
      "Gespeicherte Offline-Pakete (.davidpack), MP4-ZIPs und Gesamt-MP4s.": "Pacotes offline guardados (.davidpack), ZIPs MP4 e MP4s completos.",
      "⚙ Kabine & WLAN-Autostart anpassen": "⚙ Ajustar Balneário e arranque Wi-Fi",
      "Format: .davidpack · ☁ Auto-Archiv": "Formato: .davidpack · ☁ Arquivo automático",
      "Standard: 720p · Info-Balken · Zeichnungen · Crop": "Padrão: 720p · Barra de info · Desenhos · Recorte",
      "Optionen für diesen Export anpassen": "Ajustar opções para esta exportação",
      "Einzelclips als ZIP-Archiv": "Clipes individuais em ZIP",
      "Ein Gesamt-Video (MP4)": "Um vídeo único (MP4)",
      "✂ Clip-Fokus/Crop anwenden": "✂ Aplicar foco/recorte do clipe",
      "Notiz / Coaching-Hinweis...": "Nota / indicação técnica...",
      "Oder neuen Dateipfad einfügen...": "Ou cole um novo caminho do ficheiro...",
      "Suchen...": "Pesquisar...",
      "Upload...": "A carregar...",
      "Zurücksetzen unter": "Repor em",
      "⚙ Einstellungen → System & Wartung": "⚙ Definições → Sistema e Manutenção",
      "KI-Spielererkennung optional in": "Deteção de jogadores por IA opcional em",
      "⚙ KI & Leistung installieren": "⚙ Instalar em IA e Desempenho",
      "Schiedsrichterpfiffe, Jubel, Pausen & Spielfeldseite.": "Apitos do árbitro, festejos, pausas e lado do campo.",
      "Prüfe installierte Pakete...": "A verificar pacotes instalados...",
      "🔄 Archiv-Ordner prüfen": "🔄 Verificar pasta de arquivo",
      "📦 Archiv-Ordner prüfen": "📦 Verificar pasta de arquivo",
      "Hinweis: Vereinslogo, Intro/Outro & Hintergrundmusik sind im Template schon vorbereitet und können später ergänzt werden.": "Nota: logótipo do clube, intro/outro e música de fundo já estão preparados no modelo para adicionar mais tarde.",
      "Lege für genau dieses Spiel die tatsächlichen Trikotnummern fest (z. B. heute #8 statt Standard #5). Dein Stammkader bleibt unverändert!": "Define os números de camisola reais apenas para este jogo (ex.: #8 hoje em vez do #5 padrão). O plantel principal mantém-se inalterado!",
      "Ordne denselben Spieler weiteren Mannschaften zu (z. B. Stadt- oder Landesauswahl) mit jeweils eigener Trikotnummer – so muss er niemals doppelt angelegt werden!": "Associa o mesmo jogador a outras equipas (ex.: seleção distrital ou regional) com o respetivo número — sem criar duplicados!",
      "Team-Starter-Paket (.davidteam) mit Co-Trainer teilen": "Partilhar pacote inicial da equipa (.davidteam) com o adjunto",
      "Tasten: 1–3 Vorschlag · G Ignorieren · S/→ Weiter · V Video": "Teclas: 1–3 Sugestão · G Ignorar · S/→ Seguinte · V Vídeo",
      "💡 Tipp: Sobald du Clips einem Spielzug zuweist, lernt DAVID automatisch ohne KI das Bewegungs- & Umbau-Muster (inkl. Seitenwechsel 1./2. Halbzeit).": "💡 Dica: assim que atribuis clipes a uma jogada, o DAVID aprende automaticamente sem IA o padrão de movimento e preparação (incl. troca de lado da 1.ª/2.ª parte).",
      "WLAN-IP:": "IP Wi-Fi:",
      "⏳ Erstelle QR-Code…": "⏳ A criar código QR…",
      "📂 Datei auswählen (.davidtags / .json)": "📂 Selecionar ficheiro (.davidtags / .json)",
      "Link kopiert!": "Ligação copiada!",
      "Live-Hallen-Tagger": "Marcação em Direto",
      "QR-Session konnte nicht gestartet werden.": "Não foi possível iniciar a sessão QR.",
      "Löschen fehlgeschlagen.": "Falha ao eliminar.",
      "Bitte zuerst Live-Tags aus dem Posteingang oder einer Datei wählen.": "Escolha primeiro marcações da caixa Wi-Fi ou de um ficheiro.",
      "Live-Tag-Import fehlgeschlagen.": "Falha ao importar marcações.",
      "WhatsApp-Feedback (<12 MB)": "Feedback WhatsApp (<12 MB)",
      "Zeichnungen eingebrannt": "Desenhos gravados",
      "Dateiname:": "Nome do ficheiro:",
      "🐞 Diagnose- & Fehlerpaket (Support & Debugging)": "🐞 Pacote de Diagnóstico e Erros (Suporte)",
      "Was hast du gerade gemacht? (optional)": "O que estavas a fazer? (opcional)",
      "📦 Diagnose-Paket (.zip) erstellen": "📦 Criar pacote de diagnóstico (.zip)",
      "✉ Per E-Mail melden": "✉ Enviar por e-mail",
      "📜 Live-Log-Ansicht anzeigen": "📜 Mostrar registos em direto",
      "🔄 Logs aktualisieren": "🔄 Atualizar registos",
      "Logs werden beim Öffnen geladen…": "Os registos são carregados ao abrir…",
      "Problem melden": "Reportar problema",
      "Video vom Handy empfangen": "Receber vídeo do telemóvel",
      "Live-Tags": "Marcações em direto",
    },
    "pt-BR": {
      "Team": "Equipe",
      "Analyse": "Análise",
      "Kabine": "Vestiário",
      "Archiv": "Arquivo",
      "Ansicht": "Visualização",
      "Export": "Exportar",
      "Hilfe": "Ajuda",
      "Schließen": "Fechar",
      "Speichern": "Salvar",
      "Abbrechen": "Cancelar",
      "Löschen": "Excluir",
      "Bearbeiten": "Editar",
      "Zurück": "Voltar",
      "Weiter": "Avançar",
      "Fertig": "Concluído",
      "Laden": "Carregar",
      "OK": "OK",
      "Entfernen": "Remover",
      "Neu": "Novo",
      "+ Neu": "+ Novo",
      "Verknüpfen": "Vincular",
      "Spieler": "Jogador",
      "Spielzug": "Jogada",
      "Kategorie": "Categoria",
      "Abwehr": "Defesa",
      "Muster": "Padrão",
      "Aktionen": "Ações",
      "Eingesetzt": "Escalado",
      "Nr. heute": "Nº hoje",
      "Position": "Posição",
      "Notiz für dieses Spiel": "Anotação do jogo",
      "Trikot-Nr.": "Nº Camisa",
      "Vor- und Nachname": "Nome completo",
      "Wurfhand": "Mão de arremesso",
      "Notizen": "Anotações",
      "Rolle": "Perfil",
      "Team:": "Equipe:",
      "Gegner:": "Adversário:",
      "Format": "Formato",
      "Ausschnitt": "Enquadramento",
      "Layout-Stil": "Estilo de layout",
      "Auflösung": "Resolução",
      "Primär": "Primária",
      "Akzent": "Destaque",
      "Teamfarben": "Cores da equipe",
      "Überschrift": "Título",
      "Spiele": "Jogos",
      "Tore": "Gols",
      "Fehlwürfe": "Arremessos perdidos",
      "Paraden": "Defesas",
      "Gegentore": "Gols sofridos",
      "Assists": "Assistências",
      "Ballgewinne": "Roubadas de bola",
      "Gegenstöße": "Contra-ataques",
      "Würfe": "Arremessos",
      "Clips": "Clipes",
      "Qualitäts-Score": "Pontuação de Qualidade",
      "Stark-Quote": "% Positivos",
      "Fouls / Strafen": "Faltas / Punições",
      "Manuell": "Manual",
      "KI (offen)": "IA (pendentes)",
      "KI (alle)": "IA (todos)",
      "Alle Bewertungen": "Todas as avaliações",
      "Alle Quellen": "Todas as origens",
      "Alle Zustände": "Todos os status",
      "Alle Teams": "Todas as equipes",
      "KI aus": "IA deslig.",
      "Fokus-Ansicht": "Modo foco",
      "Alle Optionen": "Todas as opções",
      "Angriff": "Ataque",
      "Standard": "Bola parada",
      "Rechts": "Direita",
      "Links": "Esquerda",
      "720p (schnell)": "720p (rápido)",
      "1080p Full-HD": "1080p Full-HD",
      "9:16 Reels / Story": "9:16 Reels / Story",
      "4:5 Feed-Post": "4:5 Post Feed",
      "Ganzes Feld (Blur)": "Quadra inteira (Blur)",
      "Fokus-Crop (Vollbild)": "Recorte de foco (Tela cheia)",
      "Trainer-Fokus": "Foco do Técnico",
      "Eltern / Spieler": "Pais / Atleta",
      "Gegenstoß / Tempo": "Contra-ataque / Ritmo",
      "Überzahl / 7g6": "Superioridade / 7x6",
      "Individuelle Technik": "Técnica Individual",
      "Gegner-Scouting": "Scouting do Adversário",
      "Nur diesen Gegner zeigen": "Mostrar apenas este adversário",
      "Spielzug & Vorbereitung": "Jogada e Preparação",
      "Doppelte Nummern überspringen": "Ignorar números duplicados",
      "Weiteres Team zuordnen": "Vincular outra equipe",
      "+ Zuordnen": "+ Vincular",
      "Auto (Standard)": "Auto (Padrão)",
      "Tribüne Mitte": "Arquibancada Central",
      "Schräg / Ecke": "Diagonal / Canto",
      "Hinterm Tor": "Atrás do Gol",
      "Handy / bewegt": "Celular / em movimento",
      "Qualität wird geprüft…": "Verificando qualidade…",
      "Wackler, Lichtflimmern & schwarze Ränder werden automatisch geprüft.": "Tremores, cintilação e bordas pretas são verificados automaticamente.",
      "Standard-Einstellungen": "Configurações Padrão",
      "Kader": "Elenco",
      "Spielzüge & Gegner-Playbook": "Jogadas e Playbook do Adversário",
      "Video-Labels": "Etiquetas de Vídeo",
      "Gelernte OCR-/Spielzug-Muster": "Padrões OCR/Jogadas Aprendidos",
      "Instagram-Vorlagen": "Modelos do Instagram",
      "Standard-Rolle": "Perfil padrão",
      "Standard-Fokusthema": "Tema de foco padrão",
      "Standard-Team": "Equipe padrão",
      "— Kein Standard-Team —": "— Sem equipe padrão —",
      "Beim Start direkt das zuletzt bearbeitete Video öffnen": "Abrir automaticamente o último vídeo editado ao iniciar",
      "💾 Profil speichern": "💾 Salvar perfil",
      "💾 Speichern": "💾 Salvar",
      "🔄 Aktualisieren": "🔄 Atualizar",
      "🔄 Prüfen": "🔄 Verificar",
      "🔄 Erneut prüfen": "🔄 Verificar novamente",
      "↺ Neu": "↺ Redefinir",
      "✕ Abbrechen": "✕ Cancelar",
      "✓ Speichern": "✓ Salvar",
      "🗑 Entfernen": "🗑 Remover",
      "✕ Schließen": "✕ Fechar",
      "📋 Kopieren": "📋 Copiar",
      "↗ Öffnen": "↗ Abrir",
      "▶ Öffnen": "▶ Abrir",
      "⬇ Herunterladen": "⬇ Baixar",
      "♻ Wiederherstellen": "♻ Restaurar",
      "➕ Jetzt sichern": "➕ Fazer backup agora",
      "🔧 Automatisch reparieren": "🔧 Reparar automaticamente",
      "🔄 Neu berechnen": "🔄 Recalcular",
      "🧹 Ausgewählten Cache leeren": "🧹 Limpar cache selecionado",
      "⚙ Labels": "⚙ Etiquetas",
      "📦 Archiv": "📦 Arquivo",
      "📂 Video hinzufügen": "📂 Adicionar vídeo",
      "⚡ Direkt vom PC öffnen": "⚡ Abrir direto do PC",
      "📥 Kopie in DAVID hochladen": "📥 Enviar cópia para o DAVID",
      "Empfohlen": "Recomendado",
      "Ausblenden ▴": "Ocultar ▴",
      "Modus wechseln ▾": "Trocar modo ▾",
      "0 auf dem Feld": "0 em quadra",
      "0 Clips (0s)": "0 clipes (0s)",
      "0 Clips ausgewählt": "0 clipes selecionados",
      "Kandidat 0 von 0": "Candidato 0 de 0",
      "Analyse läuft...": "Análise em andamento…",
      "Bitte kurz warten...": "Aguarde um instante…",
      "Exportiert...": "Exportando…",
      "Läuft...": "Em andamento…",
      "Prüfe Netzwerk-Status...": "Verificando status da rede…",
      "720p-Clips werden vorbereitet...": "Preparando clipes 720p…",
      "Export läuft...": "Exportação em andamento…",
      "Anleitung": "Guia",
      "Vorschau": "Pré-visualização",
      "Seitenleisten-Bereiche": "Seções da barra lateral",
      "← Zurück": "← Voltar",
      "Weiter →": "Avançar →",
      "🚀 Einrichtung abschließen": "🚀 Concluir configuração",
      "✓ Bestätigen (Lernen)": "✓ Confirmar (Aprender)",
      "ℹ Impressum": "ℹ Ficha Técnica",
      "ℹ Impressum & Lizenz": "ℹ Ficha Técnica e Licença",
      "📖 Handbuch mit Bildern": "📖 Manual Ilustrado",
      "🐞 Diagnose-Paket": "🐞 Pacote de Diagnóstico",
      "DAVID 1.0 — für den Amateurhandball weltweit 🤾": "DAVID 1.0 — para o handebol amador no mundo 🤾",
      "In: — | Out: —": "In: — | Out: —",
      "Spieler / Kader": "Jogadores / Elenco",
      "Spielzüge": "Jogadas",
      "Teams": "Equipes",
      "Notiz (optional)": "Anotação (opcional)",
      "0.25× Zeitlupe": "0.25× Câmera lenta",
      "0.5× Zeitlupe": "0.5× Câmera lenta",
      "1.0× Normal": "1.0× Normal",
      "2.0× Schnell": "2.0× Rápido",
      "↖ Auswahl": "↖ Selecionar",
      "➔ Pfeil": "➔ Seta",
      "⇢ Pass": "⇢ Passe",
      "╱ Linie": "╱ Linha",
      "◯ Kreis": "◯ Círculo",
      "◎ Spotlight": "◎ Destaque",
      "✂ Crop": "✂ Recorte",
      "✎ Stift": "✎ Caneta",
      "T Text": "T Texto",
      "🔍 Zoom→Crop": "🔍 Zoom→Recorte",
      "📐 Spielfeld (4 Pkt.)": "📐 Quadra (4 pts)",
      "➕ Keyframe": "➕ Keyframe",
      "✨ Auto-Spotlight": "✨ Auto-Destaque",
      "↩ Rückgängig": "↩ Desfazer",
      "−5s": "−5s",
      "+5s": "+5s",
      "1:1": "1:1",
      "↓ Herunterladen": "↓ Baixar",
      "Tipp: Klick auf ein Vorschaubild vergrößert die 6-Bilder-Bewegungsschleife.": "Dica: clique em uma pré-visualização para ampliar o loop de movimento de 6 quadros.",
      "Alle gespeicherten Kabinen-Besprechungen. „Live“ funktioniert sofort ohne Export-Wartezeit!": "Todas as reuniões de vestiário salvas. \"Ao vivo\" funciona na hora, sem esperar exportação!",
      "Neue Kabinen-Session": "Nova Sessão de Vestiário",
      "↺ Leeren / Neu": "↺ Limpar / Nova",
      "Standard-PIN übernehmen": "Usar PIN padrão",
      "+ Video-Clips": "+ Clipes de vídeo",
      "Gespeicherte Offline-Pakete (.davidpack), MP4-ZIPs und Gesamt-MP4s.": "Pacotes offline salvos (.davidpack), ZIPs MP4 e MP4s completos.",
      "⚙ Kabine & WLAN-Autostart anpassen": "⚙ Ajustar Vestiário e início automático Wi-Fi",
      "Format: .davidpack · ☁ Auto-Archiv": "Formato: .davidpack · ☁ Arquivo automático",
      "Standard: 720p · Info-Balken · Zeichnungen · Crop": "Padrão: 720p · Barra de info · Desenhos · Recorte",
      "Optionen für diesen Export anpassen": "Ajustar opções para esta exportação",
      "Einzelclips als ZIP-Archiv": "Clipes individuais em ZIP",
      "Ein Gesamt-Video (MP4)": "Um vídeo único (MP4)",
      "✂ Clip-Fokus/Crop anwenden": "✂ Aplicar foco/recorte do clipe",
      "Notiz / Coaching-Hinweis...": "Anotação / dica técnica...",
      "Oder neuen Dateipfad einfügen...": "Ou cole um novo caminho do arquivo...",
      "Suchen...": "Buscar...",
      "Upload...": "Enviando...",
      "Zurücksetzen unter": "Redefinir em",
      "⚙ Einstellungen → System & Wartung": "⚙ Configurações → Sistema e Manutenção",
      "KI-Spielererkennung optional in": "Detecção de jogadores por IA opcional em",
      "⚙ KI & Leistung installieren": "⚙ Instalar em IA e Desempenho",
      "Schiedsrichterpfiffe, Jubel, Pausen & Spielfeldseite.": "Apitos do árbitro, comemorações, pausas e lado da quadra.",
      "Prüfe installierte Pakete...": "Verificando pacotes instalados...",
      "🔄 Archiv-Ordner prüfen": "🔄 Verificar pasta de arquivo",
      "📦 Archiv-Ordner prüfen": "📦 Verificar pasta de arquivo",
      "Hinweis: Vereinslogo, Intro/Outro & Hintergrundmusik sind im Template schon vorbereitet und können später ergänzt werden.": "Nota: logo do clube, intro/outro e música de fundo já estão preparados no modelo para adicionar depois.",
      "Lege für genau dieses Spiel die tatsächlichen Trikotnummern fest (z. B. heute #8 statt Standard #5). Dein Stammkader bleibt unverändert!": "Defina os números reais de camisa apenas para este jogo (ex.: #8 hoje em vez do #5 padrão). Seu elenco principal permanece inalterado!",
      "Ordne denselben Spieler weiteren Mannschaften zu (z. B. Stadt- oder Landesauswahl) mit jeweils eigener Trikotnummer – so muss er niemals doppelt angelegt werden!": "Vincule o mesmo jogador a outras equipes (ex.: seleção municipal ou estadual) com o respectivo número — sem duplicar cadastros!",
      "Team-Starter-Paket (.davidteam) mit Co-Trainer teilen": "Compartilhar pacote inicial da equipe (.davidteam) com o auxiliar técnico",
      "Tasten: 1–3 Vorschlag · G Ignorieren · S/→ Weiter · V Video": "Teclas: 1–3 Sugestão · G Ignorar · S/→ Avançar · V Vídeo",
      "💡 Tipp: Sobald du Clips einem Spielzug zuweist, lernt DAVID automatisch ohne KI das Bewegungs- & Umbau-Muster (inkl. Seitenwechsel 1./2. Halbzeit).": "💡 Dica: assim que você atribui clipes a uma jogada, o DAVID aprende automaticamente sem IA o padrão de movimentação e preparação (incl. troca de lado do 1º/2º tempo).",
      "WLAN-IP:": "IP Wi-Fi:",
      "⏳ Erstelle QR-Code…": "⏳ Gerando QR code…",
      "📂 Datei auswählen (.davidtags / .json)": "📂 Selecionar arquivo (.davidtags / .json)",
      "Link kopiert!": "Link copiado!",
      "Live-Hallen-Tagger": "Marcação ao Vivo",
      "QR-Session konnte nicht gestartet werden.": "Não foi possível iniciar a sessão QR.",
      "Löschen fehlgeschlagen.": "Falha ao excluir.",
      "Bitte zuerst Live-Tags aus dem Posteingang oder einer Datei wählen.": "Escolha primeiro marcações da caixa Wi-Fi ou de um arquivo.",
      "Live-Tag-Import fehlgeschlagen.": "Falha ao importar marcações.",
      "WhatsApp-Feedback (<12 MB)": "Feedback WhatsApp (<12 MB)",
      "Zeichnungen eingebrannt": "Desenhos gravados",
      "Dateiname:": "Nome do arquivo:",
      "🐞 Diagnose- & Fehlerpaket (Support & Debugging)": "🐞 Pacote de Diagnóstico e Erros (Suporte)",
      "Was hast du gerade gemacht? (optional)": "O que você estava fazendo? (opcional)",
      "📦 Diagnose-Paket (.zip) erstellen": "📦 Criar pacote de diagnóstico (.zip)",
      "✉ Per E-Mail melden": "✉ Enviar por e-mail",
      "📜 Live-Log-Ansicht anzeigen": "📜 Mostrar logs ao vivo",
      "🔄 Logs aktualisieren": "🔄 Atualizar logs",
      "Logs werden beim Öffnen geladen…": "Os logs são carregados ao abrir…",
      "Problem melden": "Reportar problema",
      "Video vom Handy empfangen": "Receber vídeo do celular",
      "Live-Tags": "Marcações ao vivo",
    },
  };

  let currentLang = DEFAULT_LANG;
  const bundleCache = new Map();
  let deStringToKey = null;
  let deStringStrippedToKey = null;
  const listeners = new Set();
  let switchSeq = 0;
  let initialized = false;
  let isApplyingDom = false;
  let observer = null;
  let observedPending = new Set();
  let observeRaf = 0;

  function normalizeLang(raw) {
    if (raw === null || raw === undefined) return DEFAULT_LANG;
    const text = String(raw).trim();
    if (!text) return DEFAULT_LANG;

    const candidates = text.split(",").map((part, idx) => {
      const tokenPart = part.trim();
      let q = 1.0;
      let code = tokenPart;
      if (tokenPart.includes(";")) {
        const pieces = tokenPart.split(";");
        code = pieces[0].trim();
        for (let i = 1; i < pieces.length; i++) {
          const p = pieces[i].trim().toLowerCase();
          if (p.startsWith("q=")) {
            const parsed = parseFloat(p.slice(2));
            q = Number.isFinite(parsed) ? parsed : 0;
          }
        }
      }
      return { q, idx, code };
    });
    candidates.sort((a, b) => (b.q - a.q) || (a.idx - b.idx));

    for (const c of candidates) {
      const low = c.code.replace(/_/g, "-").toLowerCase();
      if (low === "pt-br" || low === "pt-bra" || low === "br") return "pt-BR";
      if (low === "pt-pt" || low === "pt-prt") return "pt-PT";
      if (low === "pt" || low.startsWith("pt-")) return "pt-PT";
      if (low === "en" || low.startsWith("en-")) return "en";
      if (low === "de" || low.startsWith("de-")) return "de";
    }
    return DEFAULT_LANG;
  }

  function getLang() {
    return currentLang;
  }

  function readStoredLang() {
    try {
      const val = window.localStorage?.getItem(STORAGE_KEY);
      if (val) return normalizeLang(val);
    } catch (_e) {
      // ignore storage errors
    }
    return null;
  }

  function saveStoredLang(lang) {
    try {
      window.localStorage?.setItem(STORAGE_KEY, lang);
    } catch (_e) {
      // ignore storage errors
    }
  }

  function deepGet(obj, key) {
    if (!obj || !key) return undefined;
    const parts = String(key).split(".");
    let cur = obj;
    for (const p of parts) {
      if (cur && typeof cur === "object" && Object.prototype.hasOwnProperty.call(cur, p)) {
        cur = cur[p];
      } else {
        return undefined;
      }
    }
    return cur;
  }

  function fallbackChain(lang) {
    const norm = normalizeLang(lang);
    const chain = [norm];
    if ((norm === "pt-PT" || norm === "pt-BR") && !chain.includes("en")) chain.push("en");
    if (!chain.includes("de")) chain.push("de");
    return chain;
  }

  function interpolate(str, vars) {
    if (!vars || typeof vars !== "object") return str;
    return String(str).replace(/\{(\w+)\}/g, (_m, k) => (
      Object.prototype.hasOwnProperty.call(vars, k) && vars[k] !== undefined && vars[k] !== null
        ? String(vars[k])
        : `{${k}}`
    ));
  }

  function flattenStrings(obj, prefix, out) {
    if (!obj || typeof obj !== "object") return;
    for (const [k, v] of Object.entries(obj)) {
      if (prefix === "" && (k === "meta" || k === "backend" || k === "errors")) continue;
      const key = prefix ? `${prefix}.${k}` : k;
      if (typeof v === "string") {
        const clean = v.trim().replace(/\s+/g, " ");
        if (clean && !clean.includes("{")) {
          if (!out.has(clean)) out.set(clean, key);
        }
      } else if (v && typeof v === "object" && !Array.isArray(v)) {
        flattenStrings(v, key, out);
      }
    }
  }

  function stripLeadingSymbols(s) {
    return String(s || "")
      .replace(/^[\p{Extended_Pictographic}\uFE0F\u200D\u20E3\s⚡★☆✓✕✗×+−•·←→↑↓▸▾▴▶⏸⏮⏭↺↻⚙🔍📦📥📤📱📋🎞🎯📊📊🧠🩺🔧🛠💾🧹🐞📖ℹ🪄👤👥👕🏃🎨🔁📐🤖🎉⚠🟢🟡🔴☁🔌⏳✨↩🗑]+/gu, "")
      .trim();
  }

  function rebuildReverseDeIndex() {
    const deBundle = bundleCache.get("de");
    if (!deBundle || !deBundle.messages) return;
    const exact = new Map();
    flattenStrings(deBundle.messages, "", exact);
    deStringToKey = exact;

    const stripped = new Map();
    for (const [txt, key] of exact.entries()) {
      const bare = stripLeadingSymbols(txt);
      if (bare && bare.length >= 2 && !stripped.has(bare)) {
        stripped.set(bare, key);
      }
    }
    deStringStrippedToKey = stripped;
  }

  async function fetchJsonSafe(url) {
    try {
      const res = await fetch(url, { cache: "no-cache" });
      if (!res.ok) return null;
      const data = await res.json();
      return data && typeof data === "object" ? data : null;
    } catch (_e) {
      return null;
    }
  }

  async function loadBundle(lang) {
    const norm = normalizeLang(lang);
    if (bundleCache.has(norm)) return bundleCache.get(norm);

    let bundle = await fetchJsonSafe(`/api/i18n/${encodeURIComponent(norm)}`);
    if (!bundle || !bundle.messages) {
      const [glossary, messages] = await Promise.all([
        fetchJsonSafe(`/i18n/glossary/${encodeURIComponent(norm)}.json`),
        fetchJsonSafe(`/i18n/locales/${encodeURIComponent(norm)}.json`),
      ]);
      if (glossary || messages) {
        bundle = {
          lang: norm,
          supported: SUPPORTED.slice(),
          glossary: glossary || OFFLINE_FALLBACK[norm]?.glossary || {},
          messages: messages || OFFLINE_FALLBACK[norm]?.messages || {},
        };
      } else {
        bundle = {
          lang: norm,
          supported: SUPPORTED.slice(),
          glossary: OFFLINE_FALLBACK[norm]?.glossary || OFFLINE_FALLBACK.de.glossary,
          messages: OFFLINE_FALLBACK[norm]?.messages || OFFLINE_FALLBACK.de.messages,
        };
      }
    }

    bundleCache.set(norm, bundle);
    if (norm === "de") {
      rebuildReverseDeIndex();
    }
    return bundle;
  }

  function t(key, vars) {
    if (!key) return "";
    let val;
    for (const cand of fallbackChain(currentLang)) {
      const b = bundleCache.get(cand);
      const hit = deepGet(b?.messages, key);
      if (typeof hit === "string") {
        val = hit;
        break;
      }
    }
    if (val === undefined) return String(key);
    return interpolate(val, vars);
  }

  function term(section, key) {
    if (!section || !key) return String(key || "");
    for (const cand of fallbackChain(currentLang)) {
      const b = bundleCache.get(cand);
      const hit = b?.glossary?.[section]?.[key];
      if (typeof hit === "string") return hit;
    }
    const fb = OFFLINE_FALLBACK[currentLang]?.glossary?.[section]?.[key]
      || OFFLINE_FALLBACK.de?.glossary?.[section]?.[key];
    return typeof fb === "string" ? fb : String(key);
  }

  function posAbbr(code) {
    if (!code) return "";
    const upper = String(code).trim().toUpperCase();
    const gKey = POS_TO_ABBR_KEY[upper];
    if (!gKey) return String(code);
    return term("abbreviations", gKey) || String(code);
  }

  function posName(code) {
    if (!code) return "";
    const upper = String(code).trim().toUpperCase();
    const abbrKey = POS_TO_ABBR_KEY[upper];
    const nameKey = POS_TO_NAME_KEY[abbrKey];
    if (!nameKey) return String(code);
    return term("positions", nameKey) || String(code);
  }

  function tagLabel(tagKey) {
    if (!tagKey) return "";
    const k = `tags.${tagKey}`;
    const res = t(k);
    return res === k ? String(tagKey) : res;
  }

  function ratingLabel(r) {
    if (!r) return t("ratings.all");
    if (r === "good") return t("ratings.good");
    if (r === "neutral") return t("ratings.neutral");
    if (r === "improve") return t("ratings.improve");
    return String(r);
  }

  function translatePhrase(str) {
    if (str === null || str === undefined) return "";
    const raw = String(str);
    if (currentLang === "de") return raw;
    const trimmed = raw.trim().replace(/\s+/g, " ");
    if (!trimmed) return raw;

    // 1. Direct lookup in locale phrases
    const curBundle = bundleCache.get(currentLang);
    const phrases = curBundle?.messages?.phrases;
    if (phrases && Object.prototype.hasOwnProperty.call(phrases, trimmed)) {
      return phrases[trimmed];
    }

    // 2. Extra exact UI strings map
    const extra = EXTRA_PHRASES[currentLang];
    if (extra && Object.prototype.hasOwnProperty.call(extra, trimmed)) {
      return extra[trimmed];
    }

    // 3. Exact reverse lookup from DE locale keys -> active locale
    if (deStringToKey && deStringToKey.has(trimmed)) {
      const k = deStringToKey.get(trimmed);
      const translated = t(k);
      if (translated && translated !== k) return translated;
    }

    // 4. Bare string lookup (preserving leading emoji prefix)
    if (deStringStrippedToKey) {
      const bare = stripLeadingSymbols(trimmed);
      if (bare && bare !== trimmed && bare.length >= 3) {
        const prefix = trimmed.slice(0, trimmed.indexOf(bare));
        if (extra && Object.prototype.hasOwnProperty.call(extra, bare)) {
          return `${prefix}${extra[bare]}`;
        }
        if (phrases && Object.prototype.hasOwnProperty.call(phrases, bare)) {
          return `${prefix}${phrases[bare]}`;
        }
        if (deStringStrippedToKey.has(bare)) {
          const k = deStringStrippedToKey.get(bare);
          const translated = t(k);
          if (translated && translated !== k) {
            const trBare = stripLeadingSymbols(translated);
            return `${prefix}${trBare || translated}`;
          }
        }
      }
    }

    return raw;
  }

  function formatDate(iso, opts) {
    if (!iso) return "";
    const s = String(iso);
    const dateOnly = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
    const d = dateOnly
      ? new Date(Number(dateOnly[1]), Number(dateOnly[2]) - 1, Number(dateOnly[3]))
      : new Date(s);
    if (Number.isNaN(d.getTime())) return s;
    try {
      const defaultOpts = dateOnly
        ? { day: "2-digit", month: "2-digit", year: "numeric" }
        : { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" };
      return new Intl.DateTimeFormat(currentLang, opts || defaultOpts).format(d);
    } catch (_e) {
      return s;
    }
  }

  function formatNumber(val, digits = 0) {
    const n = Number(val);
    if (!Number.isFinite(n)) return String(val ?? "");
    try {
      return new Intl.NumberFormat(currentLang, {
        minimumFractionDigits: digits,
        maximumFractionDigits: digits,
      }).format(n);
    } catch (_e) {
      return digits > 0 ? n.toFixed(digits) : String(Math.round(n));
    }
  }

  function syncImprintTab(lang) {
    const tabKey = LANG_META[lang]?.imprintTab || "de";
    document.querySelectorAll("#imprintModal [data-imprint-lang]").forEach((btn) => {
      const act = btn.dataset.imprintLang === tabKey;
      btn.classList.toggle("active", act);
      btn.setAttribute("aria-selected", String(act));
    });
    const panes = {
      de: document.getElementById("imprintPaneDe"),
      pt: document.getElementById("imprintPanePt"),
      en: document.getElementById("imprintPaneEn"),
    };
    Object.entries(panes).forEach(([k, el]) => {
      if (el) el.classList.toggle("hidden", k !== tabKey);
    });
  }

  function syncLangSwitchers(lang) {
    document.querySelectorAll("[data-lang-switch]").forEach((btn) => {
      const act = normalizeLang(btn.dataset.langSwitch) === lang;
      btn.classList.toggle("active", act);
      btn.setAttribute("aria-pressed", String(act));
    });
    const sel = document.getElementById("topbarLangSelect");
    if (sel && sel.value !== lang) sel.value = lang;
    const setSel = document.getElementById("setDefLanguage");
    if (setSel && setSel.value !== lang) setSel.value = lang;
  }

  const LEAF_SKIP_SELECTOR = "script,style,code,pre,kbd,input,textarea,.mono,[data-no-i18n],[data-i18n],[data-i18n-html],[data-pos-code],#imprintModal";

  function applyPhraseToElement(el) {
    if (!el || el.nodeType !== 1) return;
    if (el.closest(LEAF_SKIP_SELECTOR)) return;
    if (el.children.length > 0) return;
    const raw = el.dataset.i18nPhraseOrig !== undefined ? el.dataset.i18nPhraseOrig : el.textContent;
    if (!raw || !raw.trim()) return;
    // Skip pure numbers, punctuation, jersey tags, or URLs
    if (/^[#\d\s.,:%/×\-–—+•·()[\]!?|]+$/.test(raw.trim())) return;

    if (currentLang === "de") {
      if (el.dataset.i18nPhraseOrig !== undefined) {
        if (el.textContent !== el.dataset.i18nPhraseOrig) {
          el.textContent = el.dataset.i18nPhraseOrig;
        }
      }
      return;
    }

    const translated = translatePhrase(raw);
    if (translated && translated !== raw.trim().replace(/\s+/g, " ") && translated !== raw) {
      if (el.dataset.i18nPhraseOrig === undefined) {
        el.dataset.i18nPhraseOrig = raw;
      }
      if (el.textContent !== translated) {
        el.textContent = translated;
      }
    }
  }

  function applyDom(root = document) {
    if (!root || typeof root.querySelectorAll !== "function") return;
    if (isApplyingDom) return;
    isApplyingDom = true;
    try {
      const scope = root === document ? document.documentElement : root;

      if (root === document) {
        document.documentElement.lang = currentLang;
        const appTitle = t("common.app_title");
        if (appTitle && appTitle !== "common.app_title") {
          document.title = appTitle;
        }
        // Update handbook links
        document.querySelectorAll('a[href^="/handbuch"]').forEach((a) => {
          const href = a.getAttribute("href") || "/handbuch";
          const hashIdx = href.indexOf("#");
          const hash = hashIdx >= 0 ? href.slice(hashIdx) : "";
          const base = "/handbuch";
          a.setAttribute("href", `${base}?lang=${encodeURIComponent(currentLang)}${hash}`);
        });
        syncLangSwitchers(currentLang);
        syncImprintTab(currentLang);
      }

      // Explicit data-pos-code options (preserve canonical DB .value, localize visible label!)
      scope.querySelectorAll("[data-pos-code]").forEach((el) => {
        const code = el.dataset.posCode;
        const localized = posAbbr(code);
        if (localized && el.textContent !== localized) el.textContent = localized;
      });

      // Explicit data-i18n keys
      scope.querySelectorAll("[data-i18n]").forEach((el) => {
        if (el.dataset.i18nOrig === undefined) el.dataset.i18nOrig = el.textContent;
        const key = el.dataset.i18n;
        const val = currentLang === "de" ? el.dataset.i18nOrig : t(key);
        const next = val === key ? el.dataset.i18nOrig : val;
        if (next !== undefined && el.textContent !== next) el.textContent = next;
      });

      scope.querySelectorAll("[data-i18n-html]").forEach((el) => {
        if (el.dataset.i18nOrigHtml === undefined) el.dataset.i18nOrigHtml = el.innerHTML;
        const key = el.dataset.i18nHtml;
        const val = currentLang === "de" ? el.dataset.i18nOrigHtml : t(key);
        const next = val === key ? el.dataset.i18nOrigHtml : val;
        if (next !== undefined && el.innerHTML !== next) el.innerHTML = next;
      });

      scope.querySelectorAll("[data-i18n-placeholder]").forEach((el) => {
        if (el.dataset.i18nOrigPlaceholder === undefined) {
          el.dataset.i18nOrigPlaceholder = el.getAttribute("placeholder") || "";
        }
        const key = el.dataset.i18nPlaceholder;
        const val = currentLang === "de" ? el.dataset.i18nOrigPlaceholder : t(key);
        const next = val === key ? el.dataset.i18nOrigPlaceholder : val;
        if (next !== undefined && el.getAttribute("placeholder") !== next) {
          el.setAttribute("placeholder", next);
        }
      });

      scope.querySelectorAll("[data-i18n-title]").forEach((el) => {
        if (el.dataset.i18nOrigTitle === undefined) {
          el.dataset.i18nOrigTitle = el.getAttribute("title") || "";
        }
        const key = el.dataset.i18nTitle;
        const val = currentLang === "de" ? el.dataset.i18nOrigTitle : t(key);
        const next = val === key ? el.dataset.i18nOrigTitle : val;
        if (next !== undefined && el.getAttribute("title") !== next) {
          el.setAttribute("title", next);
        }
      });

      scope.querySelectorAll("[data-i18n-aria]").forEach((el) => {
        if (el.dataset.i18nOrigAria === undefined) {
          el.dataset.i18nOrigAria = el.getAttribute("aria-label") || "";
        }
        const key = el.dataset.i18nAria;
        const val = currentLang === "de" ? el.dataset.i18nOrigAria : t(key);
        const next = val === key ? el.dataset.i18nOrigAria : val;
        if (next !== undefined && el.getAttribute("aria-label") !== next) {
          el.setAttribute("aria-label", next);
        }
      });

      // Exact phrase translation on leaf UI elements without explicit data-i18n
      const leafSelector = [
        "button", "a", "option", "th", "label", "h1", "h2", "h3", "h4",
        "summary", "span", "div.small.muted", "div.role-card-title",
        "div.role-card-desc", "div.role-card-tags", "div.welcome-step-label",
        "div.topbar-dropdown-section", "div.video-choice-desc", "div.welcome-alt-import",
        "div.unknown-shortcut-hint", "div.compact-details", "div.imprint-sub",
      ].join(",");
      scope.querySelectorAll(leafSelector).forEach(applyPhraseToElement);

      // Also translate title attributes on non-explicit elements in non-DE, restore on DE
      if (currentLang === "de") {
        scope.querySelectorAll("[data-i18n-phrase-title-orig]").forEach((el) => {
          el.setAttribute("title", el.dataset.i18nPhraseTitleOrig);
        });
        scope.querySelectorAll("[data-i18n-phrase-placeholder-orig]").forEach((el) => {
          el.setAttribute("placeholder", el.dataset.i18nPhrasePlaceholderOrig);
        });
      } else {
        scope.querySelectorAll("[title]:not([data-i18n-title])").forEach((el) => {
          if (el.closest("#imprintModal,[data-no-i18n]")) return;
          const orig = el.dataset.i18nPhraseTitleOrig !== undefined
            ? el.dataset.i18nPhraseTitleOrig
            : el.getAttribute("title");
          if (!orig) return;
          const tr = translatePhrase(orig);
          if (tr && tr !== orig) {
            if (el.dataset.i18nPhraseTitleOrig === undefined) {
              el.dataset.i18nPhraseTitleOrig = orig;
            }
            if (el.getAttribute("title") !== tr) el.setAttribute("title", tr);
          }
        });
        scope.querySelectorAll("[placeholder]:not([data-i18n-placeholder])").forEach((el) => {
          if (el.closest("#imprintModal,[data-no-i18n]")) return;
          const orig = el.dataset.i18nPhrasePlaceholderOrig !== undefined
            ? el.dataset.i18nPhrasePlaceholderOrig
            : el.getAttribute("placeholder");
          if (!orig) return;
          const tr = translatePhrase(orig);
          if (tr && tr !== orig) {
            if (el.dataset.i18nPhrasePlaceholderOrig === undefined) {
              el.dataset.i18nPhrasePlaceholderOrig = orig;
            }
            if (el.getAttribute("placeholder") !== tr) el.setAttribute("placeholder", tr);
          }
        });
      }
    } finally {
      isApplyingDom = false;
    }
  }

  function startObserver() {
    if (observer || typeof MutationObserver === "undefined" || !document.body) return;
    observer = new MutationObserver((mutations) => {
      if (isApplyingDom || currentLang === "de") return;
      for (const m of mutations) {
        if (m.type === "childList" && m.addedNodes.length > 0) {
          for (const node of m.addedNodes) {
            if (node.nodeType === 1 && !node.closest?.("#imprintModal,[data-no-i18n]")) {
              observedPending.add(node);
            }
          }
        }
      }
      if (observedPending.size > 0 && !observeRaf) {
        observeRaf = requestAnimationFrame(() => {
          observeRaf = 0;
          const nodes = Array.from(observedPending);
          observedPending.clear();
          for (const el of nodes) {
            if (el.isConnected) {
              applyDom(el);
              applyPhraseToElement(el);
            }
          }
        });
      }
    });
    observer.observe(document.body, { childList: true, subtree: true });
  }

  function onChange(fn) {
    if (typeof fn !== "function") return () => {};
    listeners.add(fn);
    return () => listeners.delete(fn);
  }

  function emitChange(lang) {
    for (const fn of Array.from(listeners)) {
      try {
        fn(lang);
      } catch (err) {
        console.error("[DavidI18n] listener error:", err);
      }
    }
    try {
      window.dispatchEvent(new CustomEvent("david:langchange", { detail: { lang } }));
    } catch (_e) {
      // ignore
    }
  }

  async function setLanguage(lang, opts = { persistServer: true }) {
    const norm = normalizeLang(lang);
    const seq = ++switchSeq;
    const persistServer = opts?.persistServer !== false;

    // Ensure DE baseline is cached so reverse phrase map always exists
    const jobs = [loadBundle(norm)];
    if (!bundleCache.has("de")) jobs.push(loadBundle("de"));
    await Promise.all(jobs);

    // Guard against rapid-click race conditions
    if (seq !== switchSeq) return currentLang;

    currentLang = norm;
    saveStoredLang(norm);
    document.documentElement.lang = norm;
    applyDom(document);
    emitChange(norm);

    if (persistServer && window.DavidAPI?.updateSettings) {
      window.DavidAPI.updateSettings({ defaults: { language: norm } }).catch(() => {
        // Offline / transient save error shouldn't break live language switching
      });
    }
    return norm;
  }

  async function init(preferredLang) {
    const fromUrl = (() => {
      try {
        const sp = new URLSearchParams(window.location.search || "");
        const p = sp.get("lang");
        return p ? normalizeLang(p) : null;
      } catch (_e) {
        return null;
      }
    })();
    const stored = readStoredLang();
    const browser = typeof navigator !== "undefined" ? normalizeLang(navigator.language || "") : DEFAULT_LANG;
    const chosen = normalizeLang(preferredLang || fromUrl || stored || browser || DEFAULT_LANG);

    if (!initialized) {
      initialized = true;
      startObserver();
    }

    const jobs = [loadBundle("de")];
    if (chosen !== "de") jobs.push(loadBundle(chosen));
    await Promise.all(jobs);

    currentLang = chosen;
    saveStoredLang(chosen);
    document.documentElement.lang = chosen;
    applyDom(document);
    emitChange(chosen);

    // Background prefetch remaining bundles so future switches are instant (<10ms)
    setTimeout(() => {
      for (const code of SUPPORTED) {
        if (!bundleCache.has(code)) {
          loadBundle(code).catch(() => {});
        }
      }
    }, 800);

    return chosen;
  }

  return {
    SUPPORTED,
    LANG_META,
    normalizeLang,
    getLang,
    init,
    setLanguage,
    onChange,
    t,
    term,
    posAbbr,
    posName,
    tagLabel,
    ratingLabel,
    translatePhrase,
    applyDom,
    formatDate,
    formatNumber,
  };
})();
