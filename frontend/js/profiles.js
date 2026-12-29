/* Role- and topic-based UI profiles for DAVID 1.0 */
window.DavidProfiles = (() => {
  const ALL_TAGS = {
    tor: { label: "Tor", pre: 5.0, post: 2.5 },
    fehlwurf: { label: "Fehlwurf", pre: 4.5, post: 2.0 },
    assist: { label: "Assist", pre: 6.0, post: 2.5 },
    parade: { label: "Parade", pre: 3.5, post: 2.5 },
    gegentor: { label: "Gegentor", pre: 4.5, post: 2.0 },
    abpraller: { label: "Abpraller", pre: 3.0, post: 3.0 },
    stellungsspiel: { label: "Stellungsspiel", pre: 4.0, post: 2.5 },
    siebenmeter: { label: "7-Meter", pre: 3.5, post: 2.5 },
    gegenstoss_einleitung: { label: "TG-Einleitung", pre: 2.5, post: 5.0 },
    block_kooperation: { label: "Block-Koop.", pre: 4.0, post: 2.5 },
    spielzug: { label: "Spielzug", pre: 8.0, post: 3.0 },
    sperre_absetzen: { label: "Sperre/Absetzen", pre: 5.5, post: 2.5 },
    eins_gegen_eins: { label: "1-gegen-1", pre: 5.0, post: 2.5 },
    gegenstoss: { label: "Gegenstoß", pre: 4.0, post: 4.0 },
    abwehr: { label: "Abwehraktion", pre: 6.0, post: 2.5 },
    abwehr_stark: { label: "Abwehr stark", pre: 5.5, post: 2.5 },
    ballgewinn: { label: "Ballgewinn", pre: 4.0, post: 3.5 },
    tech_fehler: { label: "Tech. Fehler", pre: 4.0, post: 2.0 },
    foul: { label: "Foul", pre: 4.5, post: 2.0 },
    zwei_minuten: { label: "2 Minuten", pre: 5.5, post: 2.5 },
    siebenmeter_rausgeholt: { label: "7m rausgeholt", pre: 5.0, post: 2.5 },
    ueberzahl: { label: "Überzahl", pre: 8.0, post: 3.0 },
    unterzahl: { label: "Unterzahl", pre: 7.0, post: 3.0 },
    sieben_gegen_sechs: { label: "7 gegen 6", pre: 9.0, post: 3.0 },
    gute_aktion: { label: "Starke Aktion", pre: 5.0, post: 3.0 },
    lernmoment: { label: "Lernmoment", pre: 5.5, post: 3.0 },
    szene: { label: "Szene", pre: 5.0, post: 3.0 },
    gegner_spielzug: { label: "Gegner-Spielzug", pre: 8.0, post: 3.0 },
    schluesselspieler: { label: "Schlüsselspieler", pre: 5.0, post: 2.5 },
    wurftendenz: { label: "Wurftendenz", pre: 4.0, post: 2.5 },
    abwehr_schwaeche: { label: "Abwehr-Schwäche", pre: 5.5, post: 2.5 },
    tw_schwaeche: { label: "TW-Schwäche", pre: 4.0, post: 2.5 },
    rueckzug_schwaeche: { label: "Rückzug-Schwäche", pre: 4.5, post: 3.5 },
    highlight: { label: "Highlight", pre: 4.0, post: 2.5 },
    traumtor: { label: "Traumtor", pre: 4.5, post: 2.5 },
    jubel: { label: "Jubel", pre: 2.5, post: 3.5 },
    team_moment: { label: "Team-Moment", pre: 4.0, post: 3.0 },
  };

  const PROFILES = {
    goalkeeper: {
      id: "goalkeeper",
      icon: "🧤",
      label: "Torwart-Trainer",
      description: "Paraden, Gegentore, Abpraller, Stellungsspiel & 3×3-Wurfbild mit Fangquote.",
      showShotChart: true,
      showPlaySelect: false,
      showDefenseSelect: false,
      showOpponentNotes: false,
      showInstagramPanel: false,
      showFocusBanner: false,
      showSecondaryFilters: true,
      allowedTools: ["select", "crop", "arrow", "circle", "text"],
      showFreezeControl: true,
      tags: ["parade", "gegentor", "abpraller", "stellungsspiel", "siebenmeter", "gegenstoss_einleitung", "block_kooperation"],
      statsMode: "goalkeeper",
      statsTitle: "Torwart-Auswertung",
      shotChartTitle: "Wurfbild & Fangquote (3×3)",
      defaultSpeed: 0.75,
      defaultTab: "mark",
      markTabLabel: "⚡ Markieren",
      extrasTabLabel: "🎯 Taktik",
      inlineInMarkTab: ["shotChart"],
    },
    player_focus: {
      id: "player_focus",
      icon: "⭐",
      label: "Eltern / Einzelspieler",
      description: "Highlight-Clips, Spotlight & Entwicklung für einen Spieler — auch team-übergreifend über Verein & Auswahl.",
      showShotChart: false,
      showPlaySelect: false,
      showDefenseSelect: false,
      showOpponentNotes: false,
      showInstagramPanel: false,
      showFocusBanner: true,
      showSecondaryFilters: false,
      supportsCrossTeam: true,
      crossTeamLabel: "Spieler über alle Teams (Verein & Auswahl)",
      crossTeamDescription: "Analysiert einen Spieler gemeinsam über alle Mannschaften (z. B. Verein, Kreis- & Landesauswahl) inkl. wechselnder Trikotnummern.",
      allowedTools: ["select", "crop", "spotlight", "circle", "text"],
      showFreezeControl: true,
      tags: ["gute_aktion", "tor", "assist", "siebenmeter_rausgeholt", "abwehr_stark", "lernmoment", "szene"],
      statsMode: "player",
      statsTitle: "Spieler-Highlights",
      shotChartTitle: "Wurfbild",
      defaultSpeed: 1.0,
      defaultTab: "mark",
      markTabLabel: "⚡ Markieren",
      extrasTabLabel: "🎯 Taktik",
      inlineInMarkTab: [],
    },
    coach_topic: {
      id: "coach_topic",
      icon: "📋",
      label: "Trainer – Fokus-Thema",
      description: "Fokussierte Videoanalyse nach Thema inkl. Spielzügen, Abwehr & Gegner-Scouting.",
      showShotChart: false,
      showPlaySelect: true,
      showDefenseSelect: true,
      showOpponentNotes: false,
      showInstagramPanel: false,
      showFocusBanner: false,
      showSecondaryFilters: true,
      allowedTools: ["select", "crop", "arrow", "pass", "line", "circle", "spotlight", "freehand", "text"],
      showFreezeControl: true,
      tags: ["spielzug", "tor", "assist", "fehlwurf", "tech_fehler"],
      statsMode: "coach",
      statsTitle: "Themen-Auswertung",
      shotChartTitle: "Wurfbild (3×3)",
      defaultSpeed: 1.0,
      defaultTab: "mark",
      markTabLabel: "⚡ Markieren",
      extrasTabLabel: "🎯 Taktik",
      inlineInMarkTab: [],
    },
    full: {
      id: "full",
      icon: "🎬",
      label: "Vollmodus",
      description: "Alle Werkzeuge, Tags, Wurfbild, Spielzüge & Gegner-Notizen ohne Einschränkung.",
      showShotChart: true,
      showPlaySelect: true,
      showDefenseSelect: true,
      showOpponentNotes: true,
      showInstagramPanel: false,
      showFocusBanner: false,
      showSecondaryFilters: true,
      allowedTools: ["select", "crop", "arrow", "pass", "line", "circle", "spotlight", "freehand", "text"],
      showFreezeControl: true,
      tags: [
        "tor",
        "fehlwurf",
        "assist",
        "parade",
        "spielzug",
        "eins_gegen_eins",
        "abwehr",
        "ballgewinn",
        "gegenstoss",
        "foul",
        "zwei_minuten",
        "siebenmeter_rausgeholt",
      ],
      statsMode: "full",
      statsTitle: "Kompakt-Auswertung",
      shotChartTitle: "Wurfbild (3×3 Tor)",
      defaultSpeed: 1.0,
      defaultTab: "mark",
      markTabLabel: "⚡ Markieren",
      extrasTabLabel: "🎯 Taktik",
      inlineInMarkTab: [],
    },
    instagram: {
      id: "instagram",
      icon: "📱",
      label: "Instagram / Promo-Reels",
      description: "Hochformat-Highlights (9:16 / 4:5) mit wiederverwendbarem Vereins-Layout für Social Media.",
      showShotChart: false,
      showPlaySelect: false,
      showDefenseSelect: false,
      showOpponentNotes: false,
      showInstagramPanel: true,
      showFocusBanner: false,
      showSecondaryFilters: false,
      allowedTools: ["select", "crop", "spotlight", "circle", "text"],
      showFreezeControl: true,
      tags: ["highlight", "tor", "parade", "traumtor", "gegenstoss", "jubel", "team_moment"],
      statsMode: "instagram",
      statsTitle: "Reel-Überblick",
      shotChartTitle: "Wurfbild",
      defaultSpeed: 1.0,
      defaultTab: "mark",
      markTabLabel: "📱 Reel & Tags",
      extrasTabLabel: "🎯 Taktik",
      inlineInMarkTab: ["instagram"],
    },
  };

  const COACH_TOPICS = {
    spielzuege: {
      label: "Spielzüge & Angriff",
      description: "Angriffskonzepte, Sperre/Absetzen, Abschlüsse und Spielzug-Erfolgsquoten.",
      showShotChart: false,
      showPlaySelect: true,
      showDefenseSelect: true,
      showOpponentNotes: false,
      allowedTools: ["select", "crop", "arrow", "pass", "line", "circle", "spotlight", "text"],
      tags: ["spielzug", "tor", "assist", "sperre_absetzen", "fehlwurf", "tech_fehler"],
    },
    abwehr: {
      label: "Abwehr & Rückzug",
      description: "Abwehrformation, Block-Kooperation, Fouls/Strafen, Ballgewinne und Rückzugverhalten.",
      showShotChart: false,
      showPlaySelect: false,
      showDefenseSelect: true,
      showOpponentNotes: false,
      allowedTools: ["select", "crop", "line", "arrow", "circle", "spotlight", "text"],
      tags: ["abwehr", "abwehr_stark", "ballgewinn", "block_kooperation", "foul", "zwei_minuten", "gegentor", "tech_fehler"],
    },
    gegenstoss: {
      label: "Gegenstoß / Tempospiel",
      description: "Erste/zweite Welle, Torwart-Einleitung und Umschaltmomente nach Ballgewinn.",
      showShotChart: false,
      showPlaySelect: true,
      showDefenseSelect: false,
      showOpponentNotes: false,
      allowedTools: ["select", "crop", "arrow", "pass", "spotlight", "text"],
      tags: ["gegenstoss", "gegenstoss_einleitung", "ballgewinn", "tor", "assist", "tech_fehler"],
    },
    ueberzahl: {
      label: "Überzahl / Unterzahl / 7g6",
      description: "Spezialsituationen in numerischer Über- oder Unterzahl, Zeitstrafen, 7m sowie 7 gegen 6.",
      showShotChart: false,
      showPlaySelect: true,
      showDefenseSelect: true,
      showOpponentNotes: false,
      allowedTools: ["select", "crop", "arrow", "pass", "line", "circle", "text"],
      tags: ["ueberzahl", "unterzahl", "sieben_gegen_sechs", "zwei_minuten", "foul", "siebenmeter_rausgeholt", "tor", "fehlwurf", "tech_fehler"],
    },
    individuell: {
      label: "Individuelle Technik",
      description: "1-gegen-1-Aktionen, Wurftechnik, Täuschungen und persönliche Lernmomente.",
      showShotChart: true,
      showPlaySelect: false,
      showDefenseSelect: false,
      showOpponentNotes: false,
      allowedTools: ["select", "crop", "arrow", "circle", "spotlight", "freehand", "text"],
      tags: ["eins_gegen_eins", "tor", "fehlwurf", "sperre_absetzen", "assist", "lernmoment"],
      extrasTabLabel: "🎯 Wurfbild",
    },
    gegner: {
      label: "Gegner-Analyse / Scouting",
      description: "Gegnerische Spielzüge, Schlüsselspieler, Wurftendenzen sowie Abwehr-, TW- & Rückzug-Schwächen.",
      showShotChart: true,
      showPlaySelect: true,
      showDefenseSelect: true,
      showOpponentNotes: true,
      allowedTools: ["select", "crop", "arrow", "pass", "line", "circle", "spotlight", "text"],
      tags: [
        "gegner_spielzug",
        "schluesselspieler",
        "wurftendenz",
        "abwehr_schwaeche",
        "tw_schwaeche",
        "rueckzug_schwaeche",
        "sieben_gegen_sechs",
        "foul",
        "zwei_minuten",
        "siebenmeter_rausgeholt",
      ],
      statsMode: "opponent",
      statsTitle: "Gegner-Scouting",
      shotChartTitle: "Gegner-Wurfbild & TW-Zonen (3×3)",
      extrasTabLabel: "🎯 Scouting",
    },
  };

  const CROSS_TEAM_META = {
    modeLabel: "Spieler über alle Teams (Verein & Auswahl)",
    shortLabel: "Alle Teams",
    description:
      "Zeigt alle Spiele, Trikotnummern und die Entwicklung eines Spielers team-übergreifend — z. B. im Vergleich Verein vs. Kreis- oder Landesauswahl.",
    jerseyHint: "Verschiedene Trikotnummern pro Team oder Spieltag werden automatisch zusammengeführt.",
    disciplineTags: ["foul", "zwei_minuten", "siebenmeter_rausgeholt"],
  };

  function _t(key, fallback) {
    const fn = window.DavidI18n?.t;
    if (typeof fn === "function") {
      const val = fn(key);
      if (val && val !== key) return val;
    }
    return fallback;
  }

  function _tr(deText, enText, ptPtText, ptBrText) {
    const lang = window.DavidI18n?.getLang?.() || "de";
    if (lang === "en") return enText;
    if (lang === "pt-PT") return ptPtText;
    if (lang === "pt-BR") return ptBrText;
    return deText;
  }

  function getProfile(mode, topic = "spielzuege", showAllOverride = false, viewOverrides = null) {
    const base = PROFILES[mode] || PROFILES.full;
    const roleKey = mode && PROFILES[mode] ? mode : "full";
    const baseLabel = _t(`roles.${roleKey}`, base.label);
    const baseDesc = _t(`roles.${roleKey}_desc`, base.description);
    const markTabLbl = roleKey === "instagram"
      ? _t("sidebar.tab.reel_tags", base.markTabLabel || "📱 Reel & Tags")
      : _t("sidebar.tab.mark", base.markTabLabel || "⚡ Markieren");
    const extrasDefaultLbl = _t("sidebar.tab.extras", base.extrasTabLabel || "🎯 Taktik");
    const statsTitleKeyMap = {
      goalkeeper: "sidebar.stats_gk",
      player: "sidebar.stats_player",
      coach: "sidebar.stats_coach",
      instagram: "sidebar.stats_instagram",
      opponent: "sidebar.stats_opponent",
      full: "sidebar.stats_compact",
    };

    let resolved;
    if (showAllOverride) {
      resolved = {
        ...PROFILES.full,
        showInstagramPanel: true,
        id: mode || "full",
        label: `${baseLabel} (${_t("common.all", "Alle")})`,
        description: _t("roles.full_desc", PROFILES.full.description),
        isOverride: true,
        defaultTab: "mark",
        markTabLabel: markTabLbl,
        extrasTabLabel: extrasDefaultLbl,
        statsTitle: _t("sidebar.stats_compact", PROFILES.full.statsTitle),
        shotChartTitle: _t("shotchart.title", PROFILES.full.shotChartTitle),
        inlineInMarkTab: [...(base.inlineInMarkTab || [])],
      };
    } else if (mode === "coach_topic" && COACH_TOPICS[topic]) {
      const t = COACH_TOPICS[topic];
      const topicLbl = _t(`roles.topics.${topic}`, t.label);
      const topicDesc = _t(`roles.topics.${topic}_desc`, t.description || baseDesc);
      const coachPrefix = _tr("Trainer", "Coach", "Treinador", "Técnico");
      const extrasLbl = topic === "individuell"
        ? _t("sidebar.tab.shotchart", t.extrasTabLabel)
        : (topic === "gegner" ? _t("sidebar.tab.scouting", t.extrasTabLabel) : extrasDefaultLbl);
      const statsMode = t.statsMode || base.statsMode;
      resolved = {
        ...base,
        label: `${coachPrefix}: ${topicLbl}`,
        description: topicDesc,
        topic,
        showShotChart: t.showShotChart,
        showPlaySelect: t.showPlaySelect,
        showDefenseSelect: t.showDefenseSelect,
        showOpponentNotes: Boolean(t.showOpponentNotes),
        allowedTools: t.allowedTools,
        tags: t.tags,
        statsMode,
        statsTitle: _t(statsTitleKeyMap[statsMode] || "sidebar.stats_coach", t.statsTitle || base.statsTitle),
        shotChartTitle: topic === "gegner"
          ? _t("shotchart.title_opponent", t.shotChartTitle || base.shotChartTitle)
          : _t("shotchart.title", t.shotChartTitle || base.shotChartTitle),
        defaultTab: base.defaultTab || "mark",
        markTabLabel: markTabLbl,
        extrasTabLabel: extrasLbl,
        inlineInMarkTab: [...(base.inlineInMarkTab || [])],
      };
    } else {
      const statsMode = base.statsMode;
      resolved = {
        ...base,
        label: baseLabel,
        description: baseDesc,
        statsTitle: _t(statsTitleKeyMap[statsMode] || "sidebar.stats_compact", base.statsTitle),
        shotChartTitle: roleKey === "goalkeeper"
          ? _t("shotchart.title_gk", base.shotChartTitle)
          : _t("shotchart.title", base.shotChartTitle),
        defaultTab: base.defaultTab || "mark",
        markTabLabel: markTabLbl,
        extrasTabLabel: extrasDefaultLbl,
        inlineInMarkTab: [...(base.inlineInMarkTab || [])],
      };
    }

    if (viewOverrides && typeof viewOverrides === "object") {
      if (viewOverrides.shotChart !== undefined) resolved.showShotChart = Boolean(viewOverrides.shotChart);
      if (viewOverrides.opponentNotes !== undefined) resolved.showOpponentNotes = Boolean(viewOverrides.opponentNotes);
      if (viewOverrides.instagram !== undefined) resolved.showInstagramPanel = Boolean(viewOverrides.instagram);
      if (viewOverrides.advancedFilters !== undefined) resolved.showSecondaryFilters = Boolean(viewOverrides.advancedFilters);
    }
    return resolved;
  }

  function getTagMeta(key) {
    const base = ALL_TAGS[key];
    const lbl = window.DavidI18n?.tagLabel ? window.DavidI18n.tagLabel(key) : (base?.label || key);
    if (!base) return { label: lbl, pre: 5.0, post: 3.0 };
    return { ...base, label: lbl };
  }

  return { ALL_TAGS, PROFILES, COACH_TOPICS, CROSS_TEAM_META, getProfile, getTagMeta };
})();
