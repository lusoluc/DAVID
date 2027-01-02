/* Interactive In-App Manual, Global Search & Guided Step-by-Step Walkthrough for DAVID 1.0
 * Fully localized in DE, EN, PT-PT (Andebol), and PT-BR (Handebol).
 */
window.DavidHelp = (() => {
  let ctx = {
    getState: () => ({}),
    onAction: async () => ({ ok: true }),
    toast: () => {},
  };

  let activeCategory = "all";
  let searchQuery = "";
  let guideState = null; // { source, title, steps, index, statusNote, statusKind, returnCategory, returnSearch }
  let highlightTimer = null;
  let retryTimer = null;
  let guideBusy = false;

  const IMG_BASE = "/docs/images/";

  function esc(str) {
    return String(str ?? "").replace(/[&<>"']/g, (m) => ({
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#39;",
    }[m]));
  }

  function normLang(raw) {
    const s = String(raw || "").trim().toLowerCase();
    if (s === "en" || s.startsWith("en-")) return "en";
    if (s === "pt-br" || s === "pt_br") return "pt-BR";
    if (s === "pt-pt" || s === "pt_pt" || s === "pt") return "pt-PT";
    return "de";
  }

  function getLang() {
    if (window.DavidI18n && typeof window.DavidI18n.getLang === "function") {
      return normLang(window.DavidI18n.getLang());
    }
    try {
      const saved = localStorage.getItem("david_lang");
      if (saved) return normLang(saved);
    } catch (_e) {
      // Ignore storage failures
    }
    return "de";
  }

  function stepObj(s) {
    if (typeof s === "string") return { text: s, action: "", target: "", requiresVideo: false };
    return s;
  }

  // ---------------- Canonical Structure (100% intact actions & target selectors) ----------------
  const BASE_USE_CASES = [
    { id: "t1", cat: "trainer", badgeCls: "blue", image: "03_welcome_screen.png", action: "open_welcome", steps: [
      { action: "open_welcome", target: "#btnWelcomeToggleRoles, #btnOpenWelcome" },
      { action: "open_welcome_add_video", target: "#btnAddVideoMenu" },
      { action: "open_welcome_labels", target: "#welcomeVideoDetailsCard, #welcomeLabelChips" },
      { action: "open_welcome", target: "#btnStartWorkspace" },
    ] },
    { id: "t2", cat: "trainer", badgeCls: "blue", image: "05_auto_analyze.png", action: "open_analyze", steps: [
      { action: "open_welcome_add_video", target: "#btnAddVideoMenu" },
      { action: "start_calibration", target: "#btnCalibrateCourt", requiresVideo: true },
      { action: "open_analyze", target: "#btnStartAnalyze, #analyzeModal .modal-card", requiresVideo: true },
      { action: "open_unknown_players", target: "#unknownPlayersBanner, #btnOpenUnknownPlayers, #btnStartAnalyze", requiresVideo: true },
    ] },
    { id: "t3", cat: "trainer", badgeCls: "blue", image: "06_turbo_gif_modal.png", action: "open_unknown_players", steps: [
      { action: "open_unknown_players", target: "#unknownPlayersBanner, #btnOpenUnknownPlayers", requiresVideo: true },
      { action: "open_unknown_players", target: "#unknownPlayersList, #unknownPlayerModal .modal-card", requiresVideo: true },
      { action: "open_unknown_players", target: "#unknownBulkBar, #unknownPlayersList", requiresVideo: true },
    ] },
    { id: "t4", cat: "trainer", badgeCls: "blue", image: null, action: "open_teams", steps: [
      { action: "open_teams", target: "#teamModal .tabs, #btnAddPlayer" },
      { action: "open_teams", target: "#tabPlayers, #btnAddPlayer" },
      { action: "open_lineup", target: "#lineupModal .modal-card, #btnSaveLineup", requiresVideo: true },
    ] },
    { id: "t5", cat: "trainer", badgeCls: "blue", image: null, action: "open_plays", steps: [
      { action: "open_plays", target: "#tabPlays, #btnAddPlay" },
      { action: "open_opponent_plays", target: "#newPlaySetupCue, #btnAddPlay" },
      { action: "focus_sidebar_clips", target: "#panelClipEditor, #tabBtnClips", requiresVideo: true },
      { action: "focus_sidebar_clips", target: "#btnSaveClip, #panelClipEditor", requiresVideo: true },
    ] },
    { id: "t6", cat: "trainer", badgeCls: "blue", image: "04_main_editor.png", action: "open_draw_tools", steps: [
      { action: "focus_sidebar_clips", target: "#panelClipsList, #tabBtnClips", requiresVideo: true },
      { action: "open_draw_tools", target: "#drawToolbar, #btnDrawerDraw", requiresVideo: true },
      { action: "open_draw_tools", target: "#freezeDurationInput, #drawToolbar .draw-group", requiresVideo: true },
      { action: "open_export", target: "#exportModal .modal-card, #btnStartExport", requiresVideo: true },
    ] },
    { id: "t7", cat: "trainer", badgeCls: "blue", image: "07_kabine_hub.png", action: "open_session_builder", steps: [
      { action: "open_session_builder", target: "#sessTitleInput, #sessPaneBuilder" },
      { action: "open_session_builder", target: "#btnSessPrepare720p, #btnSessSaveAndLive" },
      { action: "open_session_tablet", target: "#sessPaneTablet, #sessQrImg" },
    ] },
    { id: "t8", cat: "trainer", badgeCls: "blue", image: "08_kabine_tablet.png", action: "open_session_exports", steps: [
      { action: "open_session_builder", target: "#sessExportDetails, #sessExportNameInput" },
      { action: "open_session_builder", target: "#btnSessCreateExport, #sessExportNameInput" },
      { action: "open_session_exports", target: "#sessPaneExports, #sessExportsList" },
    ] },
    { id: "t9", cat: "trainer", badgeCls: "blue", image: "02_settings_modal.png", action: "open_settings_profile", steps: [
      { action: "open_settings_profile", target: "#settingsModalBody, [data-settings-tab='profile']" },
      { action: "open_settings_profile", target: "#settingsModalBody" },
      { action: "open_setup_wizard", target: "#setupWizardBody" },
    ] },
    { id: "t10", cat: "trainer", badgeCls: "blue", image: "13_live_tagger.png", action: "open_live_tag_modal", steps: [
      { action: "open_live_tag_modal", target: "#liveTagPaneQr, #liveTagUrlInput" },
      { action: "open_live_tag_modal", target: "#liveTagImportModal .modal-card, #liveTagQrPlaceholder" },
      { action: "open_live_tag_import", target: "#liveTagPaneImport, #btnLiveTagPickFile, #liveTagInboxList" },
      { action: "open_live_tag_import", target: "#liveTagKickoff1Input, #btnLiveTagDoImport" },
    ] },
    { id: "t11", cat: "trainer", badgeCls: "blue", image: "08_kabine_tablet.png", action: "open_session_builder", steps: [
      { action: "open_session_builder", target: "#sessExportDetails, #sessExportFormatSelect" },
      { action: "open_session_builder", target: "#sessExportFormatSelect, #btnSessCreateExport" },
      { action: "open_session_tablet", target: "#sessPaneTablet, #sessQrImg" },
      { action: "open_live_tag_modal", target: "#liveTagPaneQr, #btnLiveTagOpenUrl" },
    ] },
    { id: "gk1", cat: "goalkeeper", badgeCls: "amber", image: "09_goalkeeper_view.png", action: "switch_goalkeeper", steps: [
      { action: "switch_goalkeeper", target: "#rolePillText, #panelShotChart" },
      { action: "focus_sidebar_mark", target: "#goalSvg, #panelShotChart", requiresVideo: true },
      { action: "focus_sidebar_mark", target: "#speedSelect, #btnStepBack", requiresVideo: true },
    ] },
    { id: "gk2", cat: "goalkeeper", badgeCls: "amber", image: null, action: "open_season", steps: [
      { action: "open_season", target: "#seasonModal .modal-card" },
      { action: "open_season", target: "#seasonModalContent" },
      { action: "open_session_builder", target: "#sessTitleInput, #sessPaneBuilder" },
    ] },
    { id: "ig1", cat: "instagram", badgeCls: "pink", image: "10_instagram_studio.png", action: "switch_instagram", steps: [
      { action: "switch_instagram", target: "#panelInstagram, #rolePillText" },
      { action: "switch_instagram", target: "#panelInstagram", requiresVideo: true },
      { action: "switch_instagram", target: "#panelInstagram", requiresVideo: true },
    ] },
    { id: "ig2", cat: "instagram", badgeCls: "pink", image: null, action: "open_export", steps: [
      { action: "focus_sidebar_clips", target: "#filterRatingSelect, #panelClipsList", requiresVideo: true },
      { action: "open_draw_tools", target: "[data-tool='crop'], #drawToolbar", requiresVideo: true },
      { action: "open_export", target: "#exportModal .modal-card, #btnStartExport", requiresVideo: true },
    ] },
    { id: "st1", cat: "stats", badgeCls: "green", image: "11_season_stats.png", action: "open_season", steps: [
      { action: "open_season", target: "#seasonModal .modal-card" },
      { action: "open_season", target: "#seasonModalContent" },
      { action: "open_season", target: "#seasonModalContent" },
    ] },
    { id: "st2", cat: "stats", badgeCls: "green", image: null, action: "open_stints_bar", steps: [
      { action: "open_stints_bar", target: "#onCourtBar, #btnDrawerOnCourt", requiresVideo: true },
      { action: "open_stints_bar", target: "#onCourtPills, #onCourtBar", requiresVideo: true },
      { action: "open_season", target: "#seasonModalContent" },
    ] },
    { id: "p1", cat: "parent", badgeCls: "purple", image: null, action: "switch_player_focus", steps: [
      { action: "switch_player_focus", target: "#focusPlayerBanner, #rolePillText" },
      { action: "focus_sidebar_mark", target: "#btnQuickMarkFocus, #quickTagsGrid", requiresVideo: true },
      { action: "open_draw_tools", target: "[data-tool='spotlight'], #btnDrawerDraw", requiresVideo: true },
    ] },
    { id: "p2", cat: "parent", badgeCls: "purple", image: null, action: "open_season", steps: [
      { action: "open_teams", target: "#tabPlayers" },
      { action: "open_season", target: "#seasonModalContent" },
    ] },
    { id: "p1", cat: "coach", badgeCls: "amber", image: null, action: "open_welcome", steps: [
      { action: "open_welcome", target: "#threePillarsHub, #btnPillarNewProject" },
      { action: "open_welcome", target: "#pillarProjectsList" },
    ] },
    { id: "p2", cat: "coach", badgeCls: "amber", image: null, action: "open_welcome", steps: [
      { action: "open_welcome", target: "#btnPillarOpenPrep" },
      { action: "open_welcome", target: "#btnOpenIndexExtract" },
    ] },
    { id: "p3", cat: "coach", badgeCls: "amber", image: null, action: "open_welcome", steps: [
      { action: "open_welcome", target: "#btnPillarOpenInbox" },
    ] },
    { id: "sc1", cat: "showcase", badgeCls: "amber", image: null, action: "open_showcase", steps: [
      { action: "open_showcase", target: "#scPlayerSelect, .sc-stepper" },
      { action: "open_showcase_scenes", target: "[data-act='auto-pick'], #scSelList" },
      { action: "open_showcase_design", target: ".sc-templates" },
      { action: "open_showcase_export", target: "[data-act='export']" },
    ] },
    { id: "sc2", cat: "showcase", badgeCls: "amber", image: null, action: "open_showcase_scenes", steps: [
      { action: "open_showcase", target: "#scPlayerSelect" },
      { action: "open_showcase_scenes", target: "#scMarkerVideo, [data-act='open-marker']" },
      { action: "open_showcase_scenes", target: "[data-act='auto-search'], #scMarkerVideo" },
      { action: "open_showcase_scenes", target: "#scSelList" },
    ] },
    { id: "sc3", cat: "showcase", badgeCls: "amber", image: null, action: "open_showcase_scenes", steps: [
      { action: "open_showcase_scenes", target: "[data-act='edit-scene'], #scSelList" },
      { action: "open_showcase_scenes", target: "[data-act='edit-scene']" },
      { action: "open_showcase_scenes", target: "#scSelList" },
    ] },
    { id: "sc4", cat: "showcase", badgeCls: "amber", image: null, action: "open_showcase_design", steps: [
      { action: "open_showcase_design", target: ".sc-templates" },
      { action: "open_showcase_design", target: ".sc-colors, [data-act='upload']" },
      { action: "open_showcase_design", target: "#scPreviewScene, .sc-preview-card" },
    ] },
    { id: "sc5", cat: "showcase", badgeCls: "amber", image: null, action: "open_showcase_cards", steps: [
      { action: "open_showcase_cards", target: "#scPreviewIntro, #scPreviewOutro" },
      { action: "open_showcase_cards", target: "#scPreviewOutro" },
      { action: "open_showcase_export", target: "[data-act='toggle-profile'], [data-act='export']" },
    ] },
    { id: "s1", cat: "storage", badgeCls: "slate", image: "01_setup_wizard.png", action: "open_setup_wizard", steps: [
      { action: "open_setup_wizard", target: "#setupWizardBody, #setupWizardStepper" },
      { action: "open_settings_performance", target: "#settingsModalBody, [data-settings-tab='performance']" },
      { action: "open_settings_performance", target: "#settingsModalBody" },
    ] },
    { id: "s2", cat: "storage", badgeCls: "slate", image: null, action: "open_archive", steps: [
      { action: "open_settings_storage", target: "#settingsModalBody, [data-settings-tab='storage']" },
      { action: "open_archive", target: "#archiveVideosList, #archiveModal .modal-card" },
      { action: "open_settings_storage", target: "#settingsModalBody" },
    ] },
    { id: "s3", cat: "storage", badgeCls: "slate", image: "15_bug_report_debug.png", action: "open_settings_system", steps: [
      { action: "open_settings_system", target: "#settingsModalBody, [data-settings-tab='system']" },
      { action: "open_settings_system", target: "#settingsModalBody" },
      { action: "open_settings_system", target: "#settingsModalBody" },
      { action: "open_bug_report", target: "#bugReportModal .modal-card, #btnBugCopyAiPrompt" },
    ] },
    { id: "s4", cat: "storage", badgeCls: "slate", image: "14_mobile_qr_upload.png", action: "open_mobile_upload", steps: [
      { action: "open_mobile_upload", target: "#mobileUploadModal .modal-card, #mobileUploadNetBanner" },
      { action: "open_mobile_upload", target: "#mobileUploadQrImg, #mobileUploadUrlInput" },
      { action: "open_mobile_upload", target: "#mobileUploadStatusBox, #btnMobileUploadNewQr" },
    ] },
  ];

  const BASE_AZ = [
    { id: "az1", action: "start_calibration", target: "#btnCalibrateCourt", requiresVideo: true },
    { id: "az2", action: "open_archive", target: "#btnOpenArchive", requiresVideo: false },
    { id: "az3", action: "open_stints_bar", target: "#btnDrawerOnCourt", requiresVideo: true },
    { id: "az4", action: "open_lineup", target: "#lineupModal .modal-card", requiresVideo: true },
    { id: "az5", action: "open_analyze", target: "#btnStartAnalyze", requiresVideo: true },
    { id: "az6", action: "open_settings_system", target: "#settingsModalBody", requiresVideo: false },
    { id: "az7", action: "open_settings_performance", target: "#settingsModalBody", requiresVideo: false },
    { id: "az8", action: "open_draw_tools", target: "#btnAutoSpotlight, #drawToolbar", requiresVideo: true },
    { id: "az9", action: "open_session_tablet", target: "#sessPaneTablet", requiresVideo: false },
    { id: "az10", action: "open_settings_storage", target: "#settingsModalBody", requiresVideo: false },
    { id: "az11", action: "open_session_exports", target: "#sessPaneExports", requiresVideo: false },
    { id: "az12", action: "open_settings_profile", target: "#settingsModalBody", requiresVideo: false },
    { id: "az13", action: "open_settings_system", target: "#settingsModalBody", requiresVideo: false },
    { id: "az14", action: "open_setup_wizard", target: "#setupWizardBody", requiresVideo: false },
    { id: "az15", action: "focus_timeline", target: "#btnStepBack", requiresVideo: true },
    { id: "az16", action: "switch_player_focus", target: "#rolePillText", requiresVideo: false },
    { id: "az17", action: "open_export", target: "#btnStartExport", requiresVideo: true },
    { id: "az18", action: "open_draw_tools", target: "[data-tool='crop']", requiresVideo: true },
    { id: "az19", action: "open_draw_tools", target: "#freezeDurationInput", requiresVideo: true },
    { id: "az20", action: "open_opponent_plays", target: "#newPlaySetupCue", requiresVideo: false },
    { id: "az21", action: "open_view_menu", target: "#menuView", requiresVideo: false },
    { id: "az22", action: "switch_instagram", target: "#rolePillText, #panelInstagram", requiresVideo: false },
    { id: "az23", action: "open_session_builder", target: "#sessTitleInput", requiresVideo: false },
    { id: "az24", action: "open_settings_performance", target: "#settingsModalBody", requiresVideo: false },
    { id: "az25", action: "open_settings_profile", target: "#settingsModalBody", requiresVideo: false },
    { id: "az26", action: "open_settings_kabine", target: "#settingsModalBody", requiresVideo: false },
    { id: "az27", action: "open_learning", target: "#learningModal .modal-card", requiresVideo: false },
    { id: "az28", action: "focus_timeline", target: "#btnLoop", requiresVideo: true },
    { id: "az29", action: "open_season", target: "#seasonModalContent", requiresVideo: false },
    { id: "az30", action: "open_archive", target: "#archiveVideosList", requiresVideo: false },
    { id: "az31", action: "open_session_tablet", target: "#sessQrImg, #sessPaneTablet", requiresVideo: false },
    { id: "az32", action: "open_season", target: "#seasonModalContent", requiresVideo: false },
    { id: "az33", action: "focus_sidebar_mark", target: "#quickTagsGrid", requiresVideo: true },
    { id: "az34", action: "open_plays", target: "#btnAddPlay", requiresVideo: false },
    { id: "az35", action: "open_settings_system", target: "#settingsModalBody", requiresVideo: false },
    { id: "az36", action: "open_teams", target: "#tabPlayers", requiresVideo: false },
    { id: "az37", action: "switch_goalkeeper", target: "#rolePillText, #goalSvg", requiresVideo: false },
    { id: "az38", action: "open_unknown_players", target: "#unknownPlayersBanner", requiresVideo: true },
    { id: "az39", action: "switch_goalkeeper", target: "#goalSvg", requiresVideo: false },
    { id: "az40", action: "focus_timeline", target: "#speedSelect", requiresVideo: true },
    { id: "az41", action: "open_live_tag_modal", target: "#liveTagImportModal .modal-card, #liveTagPaneQr", requiresVideo: false },
    { id: "az42", action: "open_live_tag_modal", target: "#liveTagImportModal .modal-card, #btnLiveTagOpenUrl", requiresVideo: false },
    { id: "az43", action: "open_mobile_upload", target: "#mobileUploadModal .modal-card, #mobileUploadQrImg", requiresVideo: false },
    { id: "az44", action: "open_session_builder", target: "#sessExportFormatSelect, #sessExportDetails", requiresVideo: false },
    { id: "az45", action: "open_live_tag_modal", target: "#liveTagPaneQr, #liveTagUrlInput", requiresVideo: false },
    { id: "az46", action: "open_bug_report", target: "#bugReportModal .modal-card, #btnBugCopyAiPrompt", requiresVideo: false },
    { id: "az47", action: "open_showcase", target: "#scPlayerSelect, .sc-stepper", requiresVideo: false },
    { id: "az48", action: "open_showcase_scenes", target: "[data-act='edit-scene'], #scSelList", requiresVideo: false },
    { id: "az49", action: "open_showcase_design", target: ".sc-templates", requiresVideo: false },
    { id: "az50", action: "open_showcase_cards", target: "#scPreviewIntro, #scPreviewOutro", requiresVideo: false },
  ];

  const BASE_TROUBLE = [
    { id: "tr1", action: "open_view_menu", target: "#menuView", requiresVideo: false },
    { id: "tr2", action: "open_draw_tools", target: "#btnUndoDrawing", requiresVideo: true },
    { id: "tr3", action: "focus_sidebar_clips", target: "#clipPlayerSelect, #panelClipsList", requiresVideo: true },
    { id: "tr4", action: "open_archive", target: "#archiveModal .modal-card", requiresVideo: false },
    { id: "tr5", action: "open_settings_storage", target: "#settingsModalBody", requiresVideo: false },
    { id: "tr6", action: "open_settings_performance", target: "#settingsModalBody", requiresVideo: false },
    { id: "tr7", action: "open_settings_system", target: "#settingsModalBody", requiresVideo: false },
    { id: "tr8", action: "open_settings_performance", target: "#settingsModalBody", requiresVideo: false },
    { id: "tr9", action: "open_session_tablet", target: "#sessPaneTablet", requiresVideo: false },
    { id: "tr10", action: "open_session_builder", target: "#btnSessPrepare720p, #sessPaneBuilder", requiresVideo: false },
    { id: "tr11", action: "open_unknown_players", target: "#unknownPlayersBanner", requiresVideo: true },
    { id: "tr12", action: "start_calibration", target: "#btnCalibrateCourt", requiresVideo: true },
    { id: "tr13", action: "open_session_exports", target: "#sessPaneExports", requiresVideo: false },
    { id: "tr14", action: "open_settings_system", target: "#settingsModalBody", requiresVideo: false },
    { id: "tr15", action: "open_settings_system", target: "#settingsModalBody", requiresVideo: false },
    { id: "tr16", action: "open_bug_report", target: "#bugReportModal .modal-card, #btnBugCopyAiPrompt", requiresVideo: false },
    { id: "tr17", action: "open_mobile_upload", target: "#mobileUploadNetBanner, #mobileUploadModal .modal-card", requiresVideo: false },
    { id: "tr18", action: "open_live_tag_import", target: "#liveTagKickoff1Input, #liveTagPaneImport", requiresVideo: false },
    { id: "tr19", action: "open_showcase_scenes", target: "#scSelList", requiresVideo: false },
    { id: "tr20", action: "open_showcase_scenes", target: "#scMarkerVideo, [data-act='open-marker']", requiresVideo: false },
    { id: "tr21", action: "open_showcase_scenes", target: "[data-act='edit-scene']", requiresVideo: false },
  ];

  // ---------------- 4-Language Content Dictionaries ----------------
  const HELP_I18N = {
    de: {
      ui: {
        guide_title_fallback: "Anleitung",
        guide_step_badge: "Schritt {current} / {total}",
        guide_prev: "← Zurück",
        guide_show: "🎯 Zeigen",
        guide_next: "Weiter →",
        guide_done: "✓ Fertig",
        guide_help: "❓ Hilfe",
        guide_help_title: "Zurück ins Hilfe-Center",
        guide_close_title: "Wegweiser beenden (Esc)",
        guide_refocus_title: "Stelle erneut markieren und hervorheben",
        guide_region_aria: "Interaktiver Wegweiser",
        guide_finished_toast: "Anleitung abgeschlossen! 🎉",
        guide_needs_video: "Lade bitte zuerst kurz ein Spielvideo – dann kannst du hier direkt auf „🎯 Zeigen“ klicken.",
        guide_open_error: "Dieser Bereich konnte gerade nicht geöffnet werden.",
        first_aid_prefix: "Erste Hilfe:",
        preview_fallback: "Vorschau",
        zoom_label: "🔍 Vergrößern",
        zoom_title: "Screenshot vergrößern",
        step_click_title: "Klicken: Direkt zu diesem Schritt springen & markieren",
        show_me: "🎯 Zeig mir",
        tip_label: "Tipp:",
        start_guided: "▶ Geführt starten",
        start_guided_title: "Schritt-für-Schritt direkt in DAVID begleiten",
        az_col_fn: "Funktion",
        az_col_desc: "Wofür es gut ist",
        az_col_where: "Wo du es findest",
        az_col_go: "Direkt",
        cause_label: "Ursache:",
        solution_label: "Lösung:",
        search_placeholder: "🔍 Suchen nach Thema, Funktion oder Problem (z. B. Spielzug, iPad, verklickt, Wurfbild, Backup)…",
        search_empty: "Keine Anleitung für „{q}“ gefunden. Probiere z. B. <em>Spielzug</em>, <em>iPad</em>, <em>verklickt</em>, <em>Wurfbild</em>, <em>Backup</em> oder <em>Instagram</em>.",
        search_sec_uc: "Anleitungen & Use Cases ({count})",
        search_sec_tr: "Erste Hilfe & Problemlösung ({count})",
        search_sec_az: "Funktionen A–Z ({count})",
        sh_col_key: "Taste",
        sh_col_fn: "Funktion",
        turbo_title: "⚡ Turbo-Zuordnung (unbekannte Trikotnummern)",
        learn_title: "🧠 Wie DAVID 1.0 automatisch besser wird",
      },
      cats: {
        all: "Alle ({count})",
        trainer: "📋 Trainer ({count})",
        goalkeeper: "🧤 Torwart ({count})",
        instagram: "📱 Instagram ({count})",
        stats: "📊 Statistik ({count})",
        parent: "⭐ Eltern ({count})",
        showcase: "⭐ Spieler-Showcase ({count})",
        storage: "⚙️ Setup & Speicher ({count})",
        az: "🔤 A–Z ({count})",
        trouble: "🚑 Erste Hilfe ({count})",
        shortcuts: "⌨ Tasten",
      },
      shortcuts: [
        ["<kbd>Leertaste</kbd>", "Play / Pause"],
        ["<kbd>,</kbd> / <kbd>.</kbd> oder <kbd>←</kbd> / <kbd>→</kbd>", "1 Bild zurück / vor"],
        ["<kbd>Shift</kbd> + <kbd>←</kbd> / <kbd>→</kbd>", "5 Sekunden zurück / vor"],
        ["<kbd>I</kbd> / <kbd>O</kbd>", "Clip In- / Out-Punkt setzen"],
        ["<kbd>C</kbd>", "Clip mit gelernter Vor-/Nachlaufzeit erstellen"],
        ["<kbd>1</kbd> – <kbd>9</kbd>", "Schnell-Tag-Clip für den aktiven Modus anlegen"],
        ["<kbd>L</kbd>", "Loop für den aktuellen Clip ein/aus"],
        ["<kbd>Esc</kbd>", "Auswahl-Werkzeug aktivieren / Modal oder Wegweiser schließen"],
      ],
      turbo: [
        ["<kbd>1</kbd> / <kbd>2</kbd> / <kbd>3</kbd>", "1., 2. oder 3. Kader-Vorschlag übernehmen &amp; lernen"],
        ["<kbd>G</kbd> oder <kbd>Entf</kbd>", "Gegner / Ignorieren"],
        ["<kbd>S</kbd> oder <kbd>→</kbd>", "Kandidaten überspringen"],
        ["<kbd>←</kbd>", "Vorheriger Kandidat"],
        ["<kbd>V</kbd>", "Direkt an diese Spielminute im großen Video springen"],
      ],
      learning: [
        "<strong>Clip-Längen:</strong> Kürzt oder verlängerst du einen Clip auf der Timeline, lernt DAVID deine ideale Vor-/Nachlaufzeit.",
        "<strong>Spielzug-Muster (ohne KI):</strong> Jeder Clip mit Spielzug-Zuordnung trainiert Setup- &amp; Voll-Erkennung (inkl. Seitenwechsel 2. HZ).",
        "<strong>Gegner-Korrekturen:</strong> Ein Klick auf <kbd>✕ Falsch</kbd> merkt sich die Abweichung gezielt für genau diesen Gegner.",
        "<strong>OCR &amp; Trikotfarben (Stufe B):</strong> Bestätigst oder korrigierst du einen KI-Clip, lernt DAVID die Trikotnummer &amp; Farbe für alle künftigen Spiele dieses Teams.",
      ],
      uc: {
        t1: { badge: "📋 Trainer", title: "1. Neues Spielvideo laden & vorbereiten", time: "ca. 1 Min.", imageAlt: "Startbildschirm mit Video-Auswahl & Labels", goal: "Ein Spielvideo ohne doppelten Speicherverbrauch laden, mit Labels (z. B. HTN) & Datum versehen.", steps: [
          "Öffne den Eingangsbildschirm und wähle bei Bedarf deinen Modus (<kbd>Modus wechseln ▾</kbd>).",
          "Klicke auf <kbd>📂 Video hinzufügen</kbd> – dein Standard-Import (meist <strong>Direkt vom PC</strong>, 0 MB Kopie) startet sofort.",
          "Prüfe in den Video-Details deine 1-Klick-Labels (z. B. <strong>HTN</strong>, <strong>WSV</strong>), Gegner-Name und das automatisch erkannte <strong>Spiel-Datum</strong>.",
          "Starte die Analyse per Klick auf <kbd>Analyse starten →</kbd>.",
        ], tip: "Standard-Labels (★) und Import-Art stellst du einmalig unter ⚙ Einstellungen → Profil & Speicher ein.", actionLabel: "Startbildschirm öffnen" },
        t2: { badge: "📋 Trainer", title: "2. Automatische Video-Analyse (2-Phasen & Turbo-GIF)", time: "2–15 Min.", imageAlt: "1-Klick Auto-Analyse Dialog", goal: "Pfiffe, Jubel, Pausen & Spieler-Spuren automatisch finden – schnell startklar ohne GPU.", steps: [
          "Lade zuerst dein Spielvideo über den Startbildschirm.",
          "<em>Optional bei schiefer Hallenkamera:</em> Öffne <kbd>📐 Spielfeld (4 Pkt.)</kbd> und klicke die 4 Spielfeld-Ecken an.",
          "Öffne <kbd>⚡ Auto-Analyse</kbd> und starte die Analyse mit 1 Klick (<kbd>⚡ Analyse starten</kbd>). Schnell-Start liefert sofort erste Marker; Tiefen-Analyse läuft im Hintergrund.",
          "Wenn neue Trikotnummern gefunden wurden, öffne die <strong>Turbo-Zuordnung</strong> (6-Bilder-Bewegungs-GIF mit <strong>rotem Kasten</strong>) und ordne mit Tasten <kbd>1–3</kbd> oder <kbd>G</kbd> zu.",
        ], tip: "Leistung, Abtastrate (FPS) und KI-Stufe-B-Installation liegen zentral unter ⚙ Einstellungen → KI & Leistung.", actionLabel: "Auto-Analyse öffnen" },
        t3: { badge: "📋 Trainer", title: "3. Turbo-Zuordnung mit 6-Bilder-GIF & rotem Kasten", time: "ca. 2 Min.", imageAlt: "Turbo-Zuordnung mit 6-Bilder-GIF und rotem Zielkasten", goal: "Unbekannte Trikotnummern nach der Tiefen-Analyse mit wenigen Klicks sicher zuordnen.", steps: [
          "Öffne das Banner <strong>neue Spieler erkannt</strong> oben über dem Video.",
          "Achte auf den <strong>roten Kasten + Punkt</strong> im bewegten 6-Bilder-GIF – er markiert exakt den gesuchten Spieler.",
          "Nutze die <strong>Top-3-Vorschläge</strong> (Tasten <kbd>1</kbd>, <kbd>2</kbd>, <kbd>3</kbd>) zum schnellen Zuordnen oder <kbd>G</kbd> zum Ignorieren – DAVID lernt OCR-Fehler sofort mit!",
        ], tip: "Mit den Stapel-Buttons räumst du 1×-Treffer und erkannte Gegnerfarben in einem einzigen Klick auf.", actionLabel: "Turbo-Zuordnung öffnen" },
        t4: { badge: "📋 Trainer", title: "4. Team, Kader & Spieltags-Nummern verwalten", time: "ca. 2 Min.", goal: "Dauerhaften Kader pflegen und Trikotwechsel / Gastspieler sauber pro Spiel zuordnen.", steps: [
          "Öffne <kbd>👥 Team ▾</kbd> → <kbd>Team &amp; Kader</kbd> und pflege Teamname, Verein & Trikotfarben.",
          "Lege Spieler einzeln an oder füge per <kbd>📋 Mehrfach anlegen</kbd> eine ganze Liste ein.",
          "Ändere für einzelne Spiele wechselnde Trikotnummern & Gastspieler unter <kbd>👕 Aufstellung &amp; Nummern</kbd>.",
        ], tip: "Die KI-Erkennung nutzt immer vorrangig die Spieltags-Nummern aus der Aufstellung!", actionLabel: "Team & Kader öffnen" },
        t5: { badge: "📋 Trainer", title: "5. Spielzüge & Gegner-Playbook (Erkennung ohne KI)", time: "ca. 3 Min.", goal: "Eigene & gegnerische Spielzüge pflegen und schon die Vorbereitung/den Umbau erkennen.", steps: [
          "Öffne <kbd>👥 Team &amp; Kader</kbd> → Tab <strong>Spielzüge</strong> (<kbd>🏠 Eigene</kbd> oder <kbd>🎯 Gegner-Playbook</kbd>).",
          "Trage Name, Kategorie und <strong>⚡ Vorbereitung / Umbau</strong> ein (z. B. <em>„LA rückt ein, RM winkt ab“</em>). Bestehende änderst du mit <kbd>✎</kbd>.",
          "Wähle im Editor einen Clip im Tab <strong>🎞 Clips</strong> und nutze <kbd>🔍 Vorbereitung erkennen</kbd> oder <kbd>🎯 Spielzug erkennen</kbd>.",
          "Bestätige Treffer mit <kbd>✓ Übernehmen</kbd> oder korrigiere mit <kbd>✕ Falsch</kbd> – Gegner-Korrekturen bleiben getrennt!",
        ], tip: "Schon nach 2–3 Beispielen pro Spielzug lernt DAVID das Bewegungsmuster – auch gespiegelt nach Seitenwechsel!", actionLabel: "Spielzüge öffnen" },
        t6: { badge: "📋 Trainer", title: "6. Taktik-Zeichnungen, Spotlight, Freeze & Fokus-Crop", time: "ca. 2 Min.", imageAlt: "Hauptbildschirm mit Taktik-Zeichnungen und Timeline", goal: "Laufwege, Passwege und Standbild-Pausen für die Mannschaftsbesprechung ins Video zeichnen.", steps: [
          "Wähle rechts im Tab <strong>🎞 Clips</strong> den gewünschten Clip aus (oder springe auf der Timeline dorthin).",
          "Klappe unter dem Video <kbd>🎨 Zeichnen &amp; Fokus</kbd> auf.",
          "Wähle <kbd>➔ Pfeil</kbd>, <kbd>⇢ Pass</kbd>, <kbd>◯ Kreis</kbd>, <kbd>◎ Spotlight</kbd> oder <kbd>✂ Crop</kbd> und stelle optional <strong>Freeze</strong> (z. B. <code>2.5 s</code>) ein.",
          "Exportiere über <kbd>⬇ Export</kbd> als fertige MP4 für die Kabine oder nutze sie direkt live in <kbd>📱 Kabine ▾</kbd>!",
        ], tip: "Mit ✨ Auto-Spotlight wandelst du eine erkannte Bewegungsspur in ein mitlaufendes Spotlight um.", actionLabel: "Zeichenleiste öffnen" },
        t7: { badge: "📋 Trainer", title: "7. Kabinen-Session live per QR-Code auf iPad / Android", time: "ca. 2 Min.", imageAlt: "Kabine Session-Hub mit QR-Code", goal: "Vorbereitete Szenen ganz ohne Export sofort live in der Umkleide auf dem Tablet zeigen.", steps: [
          "Öffne <kbd>📱 Kabine ▾</kbd> → <kbd>➕ Neue Kabinen-Session</kbd>, gib einen Namen ein und wähle die Szenen + kurze 1-Zeilen-Notiz.",
          "Klicke auf <kbd>Speichern &amp; Sofort öffnen</kbd> (läuft direkt ohne Export) oder <kbd>⚡ Für Tablet optimieren</kbd> für schwache iPads.",
          "Wechsle zu <strong>📱 Tablet &amp; WLAN</strong> und scanne den QR-Code mit der iPad-/Android-Kamera.",
        ], tip: "Für WLAN-Zugriff einmalig mit start_lan.bat starten oder in ⚙ Einstellungen → Kabine den LAN-Autostart aktivieren.", actionLabel: "Kabinen-Session öffnen" },
        t8: { badge: "📋 Trainer", title: "8. Offline-Kabinen-Paket (.davidpack) & Beamer-Modus", time: "ca. 2 Min.", imageAlt: "Kabinen-Ansicht auf dem iPad im Querformat", goal: "Sessions für Auswärtsspiele ohne WLAN & ohne Laptop aufs Tablet bringen und mit dem Finger erklären.", steps: [
          "Öffne im Kabinen-Hub deine Session im Tab <strong>➕ Neue / Bearbeiten</strong> und klappe den Export-Bereich auf.",
          "Vergib einen klaren <strong>Export-Namen</strong> (z. B. <em>Halbzeit_TVM</em>) und klicke <kbd>⬇ Export erstellen</kbd> (`.davidpack`).",
          "Alle fertigen Pakete findest du gesammelt unter <strong>📦 Offline-Exporte</strong> (Download oder Kopie in deinen Cloud-Ordner).",
        ], tip: "Auf dem Tablet bleibt der Live-Taktik-Stift rein im RAM – deine PC-Analyse wird niemals überschrieben!", actionLabel: "Offline-Exporte öffnen" },
        t9: { badge: "📋 Trainer", title: "9. Team-Setup per .davidteam an Co-Trainer teilen", time: "ca. 1 Min.", imageAlt: "Zentrale Einstellungen mit .davidteam Team-Paket", goal: "Kader, Spielzüge, Farben, Labels & gelernte Muster in 10 Sekunden per E-Mail weitergeben.", steps: [
          "Öffne <kbd>⚙ Einstellungen</kbd> → Tab <strong>👤 Profil &amp; Start</strong> (oder den Button im Team-Modal).",
          "Wähle unter <strong>Team-Starter-Paket (.davidteam)</strong> die gewünschten Inhalte und klicke <kbd>📤 Team-Paket speichern</kbd> (enthält keine Videos/Pfade/PINs!).",
          "Der Co-Trainer lädt die Datei im 60-Sek.-Assistenten (Schritt 2) oder ebenfalls hier per Smart-Merge ohne Duplikate.",
        ], tip: "Über „✉ E-Mail-Entwurf“ wird direkt ein fertiger Text für deinen Co-Trainer erstellt.", actionLabel: "Profil & Team-Paket öffnen" },
        t10: { badge: "📋 Trainer", title: "10. Live-Hallen-Tagger (/live-tag), 3×3-Halbzeit-Heatmap & .davidtags Import", time: "ca. 2 Min.", imageAlt: "Live-Hallen-Tagger mit Stoppuhr und 3×3 Torwart-Halbzeit-Heatmap", goal: "Während des Spiels 100 % offline am Handy mit-taggen, in der Halbzeit die 3×3-Torwart-Heatmap sehen und später mit 1 Klick ins Video importieren.", steps: [
          "Öffne <kbd>📱 Kabine ▾</kbd> → <kbd>⏱ Live-Hallen-Tagger (Handy)</kbd> und scanne den QR-Code (oder öffne <code>/live-tag</code>).",
          "In der Halle läuft alles <strong>offline</strong>: Stoppuhr (1./2. HZ), 9 Daumen-Buttons und Tab <strong>🧤 Torwart Live</strong> für die sofortige <strong>3×3-Halbzeit-Heatmap</strong>.",
          "Sende die Szenen nach dem Spiel per WLAN direkt an den PC oder teile die <code>.davidtags</code>-Datei per WhatsApp/AirDrop und wähle sie unter <kbd>📥 Live-Tags importieren</kbd>.",
          "Gib einmal den <strong>Anpfiff 1. HZ</strong> ein (oder klicke <kbd>⏱ Aktuelle Videozeit</kbd>) und klicke <kbd>✅ Alle Szenen ins Video importieren</kbd>.",
        ], tip: "Perfekt für die Halbzeitpause: Schon bevor das Video auf dem PC ist, siehst du die Wurfzonen der gegnerischen Schützen!", actionLabel: "Live-Hallen-Tagger öffnen" },
        t11: { badge: "📋 Trainer", title: "11. WhatsApp-Feedback-Clip (< 12 MB), Smartphone-Swipe & Offline-PWA", time: "ca. 2 Min.", imageAlt: "Kabinen-Ansicht für Smartphone-Swipe und WhatsApp-Feedback", goal: "Kompakte Feedback-Clips mit Titelkarten & Zeitlupe direkt per WhatsApp teilen und die Hallen-App auf dem Home-Bildschirm speichern.", steps: [
          "Öffne eine Kabinen-Session in <kbd>📱 Kabine ▾</kbd> und klappe den Export-Bereich auf.",
          "Wähle als Format <strong>💬 WhatsApp-Feedback-Clip (&lt; 12 MB)</strong> – DAVID brennt Zeichnungen, 2-Sek.-Titelkarten &amp; Zeitlupe automatisch ein.",
          "Im Hochformat auf dem Smartphone wechselst du in der Kabinen-Ansicht (<code>/session</code>) bequem per <strong>Wischen (links/rechts)</strong> zur nächsten Szene.",
          "Über den statischen <strong>Offline-PWA</strong>-Export (<code>pwa-static/</code>) lässt sich der Live-Tagger kostenlos auf dem Handy-Home-Bildschirm installieren.",
        ], tip: "Wischen ist automatisch deaktiviert, solange der Taktik-Stift aktiv ist oder du gezoomt hast.", actionLabel: "Kabinen-Builder öffnen" },
        gk1: { badge: "🧤 Torwart", title: "1. Torwart-Szenen mit 3×3-Wurfbild erfassen", time: "ca. 2 Min.", imageAlt: "Torwart-Trainer-Modus mit 3×3-Wurfbild-Matrix", goal: "Paraden & Gegentore mit Wurfecke, Wurfposition & Ergebnis blitzschnell dokumentieren.", steps: [
          "Wechsle in den fokussierten <strong>🧤 Torwart-Trainer-Modus</strong>.",
          "Öffne rechts den Tab <strong>⚡ Markieren</strong> und klicke die <strong>3×3-Wurfecke</strong> (OL–UR), Wurfposition (LA–7m) und Ergebnis an.",
          "Nutze die Zeitlupe (<kbd>0.25×</kbd> / <kbd>0.5×</kbd>) und Einzelbild-Tasten (<kbd>←</kbd>/<kbd>→</kbd>) für saubere Technik-Kontrolle.",
        ], tip: "Im Torwart-Modus werden Spielzüge und Abwehrsysteme automatisch ausgeblendet – maximale Ruhe!", actionLabel: "Torwart-Modus öffnen" },
        gk2: { badge: "🧤 Torwart", title: "2. Fangquoten-Heatmap & Gegnerschützen auswerten", time: "ca. 2 Min.", goal: "Stärken und Lieblings-Wurfecken über ein Spiel oder die ganze Saison erkennen.", steps: [
          "Öffne oben <kbd>📊 Saison-Statistik</kbd>.",
          "Wähle oben die gewünschten Spiele (oder filtere per Label) und öffne den Tab <strong>Wurfbild 3×3</strong>.",
          "Packe markante Gegnerschützen-Clips in <kbd>📱 Kabine ▾</kbd> als kurzes Torwart-Briefing fürs iPad.",
        ], tip: "Kombiniere Wurfposition (z. B. Außen vs. Rückraum) mit den 3×3-Ecken für gezieltes Torwart-Training.", actionLabel: "Wurfbild-Statistik öffnen" },
        ig1: { badge: "📱 Instagram", title: "1. Wiederverwendbares Vereins-Layout anlegen (9:16 / 4:5)", time: "ca. 2 Min.", imageAlt: "Instagram-Reel-Studio mit 9:16-Vorschau", goal: "Einmalig ein einheitliches Social-Media-Design anlegen und für jeden Spieltag wiederverwenden.", steps: [
          "Aktiviere den separaten <strong>📱 Instagram / Promo-Modus</strong>.",
          "Lege im Instagram-Studio Format (<strong>9:16 Reel/Story</strong> oder <strong>4:5 Feed</strong>), Design-Stil, Farben & Titelzeile fest.",
          "Speichere die Vorlage als Standard (★) – sie steht bei jedem nächsten Spieltag sofort bereit.",
        ], tip: "Später kannst du Vereinslogo, Intro und Musik jederzeit ergänzen.", actionLabel: "Instagram-Studio öffnen" },
        ig2: { badge: "📱 Instagram", title: "2. Top-Szenen-Reel mit Fokus-Crop exportieren", time: "ca. 2 Min.", goal: "Aus einem Querformat-Spielvideo ein gestochen scharfes 9:16-Reel für Instagram/TikTok bauen.", steps: [
          "Wechsle in den <strong>📱 Instagram-Modus</strong> und filtere im Tab <strong>🎞 Clips</strong> deine besten Szenen (z. B. <em>Top / Highlight</em>).",
          "Klappe <kbd>🎨 Zeichnen &amp; Fokus</kbd> auf und wähle <kbd>✂ Crop</kbd> (oder <kbd>🔍 Zoom→Crop</kbd>), damit die Aktion immer mittig im Hochformat bleibt.",
          "Exportiere die Auswahl über <kbd>⬇ Export</kbd> als <strong>MP4</strong> oder als <strong>ZIP-Einzelclips</strong>.",
        ], tip: "Im normalen Export bleiben deine Auflösungs- und Overlay-Defaults aus ⚙ Einstellungen → Kabine & Export automatisch aktiv.", actionLabel: "Export öffnen" },
        st1: { badge: "📊 Statistik", title: "1. Saison-Statistik & Spieler-Entwicklung vergleichen", time: "ca. 2 Min.", imageAlt: "Saison-Statistik mit Trends und Spieler-Vergleichen", goal: "Über mehrere Spiele erkennen, wo sich einzelne Spieler oder die Mannschaft verbessern.", steps: [
          "Öffne oben <kbd>📊 Saison-Statistik</kbd>.",
          "Wähle oben die gewünschten Spiele – oder nutze 1-Klick-Labels wie <strong>HTN</strong> für eine ganze Saison.",
          "Nutze die Tabs <strong>Überblick</strong> (Trends), <strong>Einzelspieler</strong>, <strong>Wurfbild 3×3</strong> & <strong>Gegner</strong> sowie den CSV-Export.",
        ], tip: "So lassen sich Fortschritte direkt für Trainingsplanung oder Eltern-/Spielergespräche ausdrucken.", actionLabel: "Saison-Statistik öffnen" },
        st2: { badge: "📊 Statistik", title: "2. On/Off-Analyse: Mit vs. Ohne Spieler X", time: "ca. 2 Min.", goal: "Messen, ob das Team mit einem bestimmten Spieler auf dem Feld fehlerfreier oder erfolgreicher spielt.", steps: [
          "Klappe unter dem Video die Leiste <kbd>🏃 Auf dem Feld</kbd> auf.",
          "Klicke bei Ein- oder Auswechslungen einfach auf den jeweiligen Spieler-Namen (1 Klick setzt den Stint exakt am Abspielpunkt).",
          "Öffne <kbd>📊 Saison-Statistik</kbd> → Tab <strong>Erkenntnisse &amp; Mit/Ohne</strong> für den automatischen Vergleich.",
        ], tip: "Je konsequenter du Ein-/Auswechslungen antippst, desto präziser wird der On/Off-Vergleich.", actionLabel: "Auf dem Feld öffnen" },
        p1: { badge: "⭐ Eltern / Spieler", title: "1. Alle Szenen meines Kindes als Highlight-Video", time: "ca. 3 Min.", goal: "Ohne Trainer-Menüs nur die Szenen eines einzelnen Spielers markieren, hervorheben & speichern.", steps: [
          "Aktiviere den Modus <strong>⭐ Eltern / Einzelspieler</strong> und wähle den Fokus-Spieler aus.",
          "Markiere jede gute Szene mit <kbd>★ Szene markieren</kbd> (oder Taste <kbd>C</kbd>).",
          "Hebe dein Kind optional mit <kbd>◎ Spotlight</kbd> oder <kbd>✂ Crop</kbd> hervor und exportiere über <kbd>⬇ Export</kbd>.",
        ], tip: "Alle Statistik- und Gegner-Panels bleiben im Eltern-Modus automatisch ausgeblendet.", actionLabel: "Eltern-Modus öffnen" },
        p2: { badge: "⭐ Eltern / Spieler", title: "2. Spieler über mehrere Mannschaften auswerten", time: "ca. 2 Min.", goal: "Vereinsspiele + Stadt-/Landesauswahl eines Spielers in einer gemeinsamen Saison-Kurve sehen.", steps: [
          "Öffne <kbd>👥 Team &amp; Kader</kbd> und ordne den Spieler über das Team-Symbol weiteren Mannschaften zu.",
          "Klicke im Eltern-Modus auf <kbd>🌍 Saison über alle Teams</kbd> (oder in der Saison-Statistik auf den Spieler-Namen).",
        ], tip: "Auch wenn der Spieler in der Auswahl eine andere Trikotnummer trägt, bleiben alle Szenen sauber verbunden!", actionLabel: "Cross-Team-Statistik öffnen" },
        p1: { badge: "📂 Säule 1: Projekte", title: "Projekte mit Namen & Auto-Resume nutzen", time: "ca. 1 Min.", goal: "Unterbrochene Gegner- oder Trainingsanalysen jederzeit exakt dort fortsetzen, wo du aufgehört hast.", steps: [
          "Klicke auf dem Startbildschirm in <strong>Säule 1</strong> auf <kbd>+ Projekt</kbd> (z. B. „Gegner: TV Musterstadt“).",
          "Wähle Typ, Vereinsname, Altersklasse (z. B. C-Jugend / B-Jugend) und verknüpfe ein oder mehrere Videos.",
          "DAVID speichert automatisch das letzte Video, die exakte Wiedergabeposition und deine Notiz. Mit <kbd>▶ Weiter</kbd> bist du sofort wieder drin.",
        ], tip: "Alle im Projekt gesetzten oder per Index abgerufenen Clips erscheinen automatisch unter „📂 Projekt-Clips“.", actionLabel: "Zum Startbildschirm" },
        p2: { badge: "📥 Säule 2: Vorbereitung", title: "Mehrere Videos über Nacht indizieren (ohne Clip-Müll)", time: "ca. 2 Min.", goal: "Normale Notebooks nachts arbeiten lassen und später #8, #5 oder Gegner in unter 0,2 Sekunden abrufen.", steps: [
          "Öffne die <strong>Werkbank</strong> (Startbildschirm Säule 2 oder <kbd>⚡ Analyse ▾ → 📥 Video-Vorbereitung</kbd>).",
          "Wähle <kbd>⚡ Mehrere Videos vom PC</kbd>, markiere im Vorschaubild per 1-Klick Eigenes Team, Gegner &amp; optional Schiri und wähle den Umfang (z. B. Voll-Index).",
          "Klicke <kbd>🌙 Über-Nacht starten</kbd>. Später holst du dir im Clip-Bereich über <kbd>⚡ Index</kbd> sofort genau die gewünschten Szenen.",
        ], tip: "Mit „PC wachhalten“ schläft Windows nicht ein; beim Pausieren bleibt der Fortschritt sekundengenau gespeichert.", actionLabel: "Werkbank öffnen" },
        p3: { badge: "👤 Säule 3: Postfach", title: "Unklare Spieler zentral klären (Gegner behalten, Schiris ausblenden)", time: "ca. 2 Min.", goal: "Alle offenen Trikotnummern aus mehreren Videos mit wenigen Tastendrücken sauber zuordnen.", steps: [
          "Öffne das <strong>Spieler-Postfach</strong> auf dem Startbildschirm oder über <kbd>⚡ Analyse ▾ → 👤 Spieler-Postfach</kbd>.",
          "Filtere optional nach Video, Trikotnummer (z. B. 8 inkl. ähnlicher Ziffern) oder bündle ganze Trikotfarben mit einem Klick.",
          "Nutze die Tasten: <kbd>1–3</kbd> eigener Kader · <kbd>N</kbd> neuer Spieler · <kbd>G</kbd> Gegner behalten · <kbd>S</kbd> Schiri/Trainer/Zuschauer ausblenden.",
        ], tip: "Mit G markierte Gegner werden nicht gelöscht, sondern bleiben für künftiges Gegner-Scouting im Index erhalten.", actionLabel: "Postfach öffnen" },
        sc1: { badge: "🎬 Spieler-Showcase", title: "1. Bewerbungsvideo in 10 Minuten (Schnellweg mit Vorlage)", time: "ca. 10 Min.", goal: "Ohne Vorkenntnisse ein fertiges Scouting-Video für einen einzelnen Spieler erstellen.", steps: [
          "Öffne das Studio über den Startbildschirm (<strong>🎬 Spieler-Showcase</strong>) oder <kbd>👥 Team ▾ → ⭐ Spieler-Showcase</kbd>. Alle anderen Menüs werden ausgeblendet.",
          "Wähle den Spieler (oder <kbd>+ Neuer Spieler</kbd>) und fülle kurz den <strong>Steckbrief</strong> aus (Foto optional – sonst nutzt DAVID ein Standbild).",
          "Klicke in Schritt <strong>2. Szenen</strong> auf <kbd>⭐ Beste Szenen automatisch wählen</kbd> (8, 12, 15 oder 20 Szenen).",
          "Wähle in Schritt <strong>3. Design</strong> mit 1 Klick eine der 6 Vorlagen und starte in Schritt <strong>5. Video erstellen</strong> den Export.",
        ], tip: "Das Rendern läuft im Hintergrund – du kannst DAVID normal weiter nutzen oder das Studio schließen.", actionLabel: "Showcase öffnen" },
        sc2: { badge: "🎬 Spieler-Showcase", title: "2. Szenen aus mehreren Spielen & Mannschaften sammeln", time: "ca. 5 Min.", goal: "Aktionen aus Verein und Auswahlteam trotz wechselnder Trikotnummern in einem Video bündeln.", steps: [
          "Wähle im Schritt <strong>1. Spieler &amp; Steckbrief</strong> den gewünschten Spieler (Team-Zuordnungen werden automatisch mitgezählt).",
          "Wähle in Schritt <strong>2. Szenen</strong> unten ein Spielvideo (oder <kbd>📂 Neues Video vom PC</kbd>) und starte <kbd>▶ Markieren starten</kbd>: mit <kbd>T</kbd> Tor, <kbd>A</kbd> Assist, <kbd>1</kbd> 1-gegen-1, <kbd>B</kbd> Ballgewinn, <kbd>P</kbd> Parade, <kbd>S</kbd> Starke Aktion.",
          "Alternativ gib die <strong>Nummer in diesem Spiel</strong> ein und klicke <kbd>🔍 Suche starten</kbd> – DAVID sucht im Hintergrund nur nach diesem Spieler.",
          "Sortiere oben per <strong>Beste zuerst</strong>, <strong>Chronologisch</strong> oder Ziehen (Drag &amp; Drop).",
        ], tip: "Negativ-Tags (z. B. Fehlwurf, Foul) werden bei der automatischen Bestenauswahl automatisch ignoriert.", actionLabel: "Zu den Szenen" },
        sc3: { badge: "🎬 Spieler-Showcase", title: "3. 1-Klick-Spotlight & Effekte (Zoom, Drehen, Auffächern, Zeitlupe)", time: "ca. 3 Min.", goal: "Fremde Trainer erkennen den Spieler sofort und jede Top-Aktion wirkt dynamisch.", steps: [
          "Klicke bei einer Szene auf <kbd>✨ Effekte</kbd>.",
          "Klicke im Vorschaubild einmal direkt auf den Spieler – das <strong>Spotlight</strong> friert das Bild kurz ein (0 / 0,5 / 0,8 / 1,2 s) und setzt einen Kreis.",
          "Wähle nach Wunsch Kamera (<strong>Rein-/Rauszoomen, Auf Spieler zoomen</strong>), Anfang/Ende (<strong>Reindrehen, Zurückdrehen, Auffächern, Ausfächern, Schieben</strong>), <strong>Zeitlupe</strong> (0,75× / 0,5× / 0,25×) und <strong>Wiederholung</strong> (1× / 2× der letzten 3 s).",
        ], tip: "Mit „Diese Effekte für alle Szenen übernehmen“ überträgst du alles in 1 Klick – Spotlight und Text bleiben je Szene erhalten.", actionLabel: "Effekte öffnen" },
        sc4: { badge: "🎬 Spieler-Showcase", title: "4. Eigenes Design: Vereinsfarben, Logo, Rahmen & Hintergrundbild", time: "ca. 2 Min.", goal: "Wiedererkennbarer Vereins-Look mit Live-Vorschau in 16:9 und 9:16.", steps: [
          "Starte in Schritt <strong>3. Design</strong> mit einer der 6 Vorlagen (Broadcast Gold, Vereinsfarben, Scout Weiß, Arena Neon, Magazin-Cover, Minimal Pro).",
          "Passe Farben (<kbd>🎨 Vereinsfarben übernehmen</kbd>), <strong>Rahmen</strong> (ohne, dünn, kräftig, abgerundet, Ecken, Polaroid), <strong>Hintergrund</strong> (eigenes Bild oder unscharfes Video) und <strong>Vereinslogo (PNG)</strong> an.",
          "Prüfe rechts in der <strong>Live-Vorschau</strong> sowohl <strong>16:9</strong> als auch <strong>9:16</strong>.",
        ], tip: "„Scout Weiß“ eignet sich besonders seriös für E-Mails an Trainer und Vereine.", actionLabel: "Design öffnen" },
        sc5: { badge: "🎬 Spieler-Showcase", title: "5. Vorspann, Nachspann, QR-Code & Datenschutz (16:9 vs. 9:16)", time: "ca. 2 Min.", goal: "Steckbrief, echte DAVID-Zahlen und Kontakt sicher für Trainer bzw. Social Media exportieren.", steps: [
          "In Schritt <strong>4. Vorspann &amp; Nachspann</strong> stellst du Aufbau/Dauer (3–6 s bzw. 4–8 s), die anzuzeigenden <strong>echten DAVID-Zahlen</strong> und den <strong>QR-Code</strong> (Link oder E-Mail) ein.",
          "Leere oder nicht erfasste Statistiken werden automatisch deaktiviert – es erscheinen nur echte Daten aus DAVID.",
          "Wähle in Schritt <strong>5. Video erstellen</strong> das Format: <strong>16:9 (Trainer, Vereine &amp; Manager)</strong> enthält Kontaktdaten &amp; QR-Code; <strong>9:16 (Social Media)</strong> blendet Telefon &amp; E-Mail standardmäßig aus.",
        ], tip: "Wichtig bei Jugendspielern: Lass private Telefonnummern im 9:16-Reel für Instagram/TikTok immer ausgeblendet!", actionLabel: "Vorspann & Nachspann öffnen" },
        s1: { badge: "⚙️ Setup & Speicher", title: "1. 60-Sekunden-Assistent & Auto-PC-Check", time: "ca. 1 Min.", imageAlt: "60-Sekunden-Einrichtungsassistent mit Auto-PC-Check", goal: "DAVID automatisch optimal an Prozessor, Arbeitsspeicher und freien Speicher anpassen.", steps: [
          "Starte den Assistenten jederzeit neu (oder öffne <kbd>⚙ Einstellungen → ⚡ KI &amp; Leistung</kbd>).",
          "Prüfe die 4 Ampel-Kacheln (Prozessor, RAM, Freier Speicher, KI-Status) – DAVID wählt automatisch die passende Stufe.",
          "Bei Bedarf installierst du hier mit 1 Klick die optionale <strong>KI-Stufe B</strong> im Hintergrund.",
        ], tip: "Auf Laptops ohne Grafikkarte funktioniert Stufe A immer sofort; Stufe B läuft rein auf der CPU.", actionLabel: "Assistent starten" },
        s2: { badge: "⚙️ Setup & Speicher", title: "2. Video-Archiv, Cloud-Speicher & Platz sparen", time: "ca. 2 Min.", goal: "Große Spielvideos sicher auslagern und mit 1 Klick Speicherplatz auf dem Laptop freigeben.", steps: [
          "Lege deinen Cloud-/Archiv-Ordner (Google Drive, OneDrive, USB-SSD) einmalig unter <kbd>⚙ Einstellungen → 💾 Speicher &amp; Archiv</kbd> fest.",
          "Öffne oben <kbd>📦 Archiv</kbd>, filtere nach Labels (z. B. <strong>HTN</strong>) und komprimiere alte Videos per 1-Klick <kbd>📦 Platz sparen</kbd>.",
          "Leere bei Bedarf temporäre Caches (Tablet-Proxy, Exporte, Thumbnails) unter <kbd>⚙ Speicher &amp; Archiv</kbd>.",
        ], tip: "Ein kleiner oranger Warnpunkt am ⚙-Icon meldet dir frühzeitig, wenn weniger als 25 GB frei sind.", actionLabel: "Archiv öffnen" },
        s3: { badge: "⚙️ Setup & Speicher", title: "3. System-Doktor, Auto-Backups & 1-Klick AI-Debug", time: "ca. 1 Min.", imageAlt: "Problem melden Dialog mit 1-Klick AI-Debug-Paket", goal: "Defekte/übriggebliebene Dateien finden, Datenbank sichern & bei Problemen mit 1 Klick anonymisierte AI-Debug-Infos teilen.", steps: [
          "Öffne <kbd>⚙ Einstellungen → 🛠 System &amp; Wartung</kbd>.",
          "Starte den <strong>🩺 System-Doktor</strong> und klicke bei Warnungen auf <kbd>🔧 Automatisch reparieren</kbd>.",
          "Erstelle oder prüfe deine täglichen <strong>Auto-Backups (7 Tage)</strong>.",
          "Klicke auf <kbd>🐞 Problem melden</kbd> für ein anonymisiertes <strong>AI-Fix-Ready Debug-Paket</strong> (Kopieren, ZIP, E-Mail oder GitHub-Issue).",
        ], tip: "Deine Videos, Spielernamen, PINs und persönlichen PC-Pfade werden im Debug-Paket automatisch geschützt/anonymisiert!", actionLabel: "System & Wartung öffnen" },
        s4: { badge: "⚙️ Setup & Speicher", title: "4. Kabelloser Handy-Video-Upload per QR-Code", time: "ca. 1 Min.", imageAlt: "Kabelloser Handy-Video-Upload per QR-Code", goal: "Spielvideos vom iPhone oder Android-Handy ohne USB-Kabel und ohne iTunes direkt per WLAN in DAVID empfangen.", steps: [
          "Öffne <kbd>📱 Kabine ▾</kbd> → <kbd>📲 Video vom Handy (QR)</kbd> (oder den Button auf dem Startbildschirm).",
          "Prüfe das grüne <strong>WLAN-Modus</strong>-Banner und scanne den <strong>QR-Code</strong> mit der Handy-Kamera.",
          "Wähle auf dem Handy das Video aus – der Fortschrittsbalken läuft live bis zum grünen <strong>✅ Video angekommen</strong>.",
        ], tip: "Falls das Hallen-WLAN blockiert, verbinde PC & Handy einfach kurz mit dem Handy-Hotspot!", actionLabel: "QR-Upload öffnen" },
      },
      az: {
        az1: ["4-Punkte-Spielfeld-Kalibrierung", "Entzerrt schiefe Hallenkameras für präzise Spielzug-Erkennung.", "🎨 Zeichnen & Fokus → 📐 Spielfeld (4 Pkt.)"],
        az2: ["Archiv & Speicher-Manager", "Alle Spiele filtern, komprimieren & in Cloud/USB auslagern.", "Topbar → 📦 Archiv"],
        az3: ["Auf dem Feld (Stints)", "1-Klick Ein-/Auswechslungen für Mit/Ohne-Statistik.", "Unter dem Video → 🏃 Auf dem Feld"],
        az4: ["Aufstellung & Nummern", "Wechselnde Trikotnummern & Gastspieler je Spiel.", "👥 Team ▾ → 👕 Aufstellung & Nummern"],
        az5: ["Auto-Analyse (2-Phasen)", "Schnell-Start ohne KI + optionale Tiefen-Analyse im Hintergrund.", "⚡ Analyse ▾ → ⚡ Auto-Analyse"],
        az6: ["Auto-Backup (7 Tage)", "Tägliche WAL-sichere Sicherung + 1-Klick-Wiederherstellung.", "⚙ Einstellungen → 🛠 System & Wartung"],
        az7: ["Auto-PC-Check", "Prüft CPU, RAM, Festplatte & FFmpeg und optimiert automatisch.", "⚙ Einstellungen → ⚡ KI & Leistung"],
        az8: ["Auto-Spotlight", "Folgt erkannten Spielern automatisch mit gelbem Leuchtkreis.", "🎨 Zeichnen & Fokus → ✨ Auto-Spotlight"],
        az9: ["Beamer- / TV-Modus", "100 % Vollbild-Video ohne Buttons + roter Laserpunkt.", "Tablet Kabinen-Ansicht → 📺 TV"],
        az10: ["Cache leeren", "Gibt temporären Platz (Proxy-Clips, Exporte, Thumbs) frei.", "⚙ Einstellungen → 💾 Speicher & Archiv"],
        az11: [".davidpack (Offline-Kabine)", "Leichtes 720p-Paket für Kabinen ohne WLAN & ohne Laptop.", "📱 Kabine ▾ → Export-Bereich"],
        az12: [".davidteam (Team-Paket)", "Kader, Spielzüge & Labels per E-Mail an Co-Trainer teilen.", "⚙ Einstellungen → 👤 Profil & Start"],
        az13: ["Diagnose-Paket (.zip)", "Anonymisiertes Fehler-/Log-Paket für schnelles Debugging.", "⚙ Einstellungen → 🛠 System & Wartung"],
        az14: ["Einrichtungsassistent (60 Sek.)", "Geführter Erststart: PC-Check, Team, .davidteam & Speicher.", "⚙ Einstellungen → 🛠 System & Wartung"],
        az15: ["Einzelbild-Schritt (← / →)", "Exaktes Bild-für-Bild-Vor/Zurück für Schrittfehler & Abwehr.", "Steuerleiste unter dem Video (⏮ / ⏭)"],
        az16: ["Eltern- / Einzelspieler-Modus", "Blendet alles aus außer deinem Wunsch-Spieler.", "Startbildschirm / Modus-Pill oben links"],
        az17: ["Export (MP4 / ZIP)", "Clips einzeln oder gesamt mit Zeichnungen & Crop speichern.", "Topbar → ⬇ Export"],
        az18: ["Fokus-Crop (✂ Crop)", "Bildausschnitt pro Clip für Detail-Analyse oder 9:16-Reels.", "🎨 Zeichnen & Fokus → ✂ Crop"],
        az19: ["Freeze-Frame (Standbild)", "Lässt das Bild z. B. 2,5 Sek. für Erklärungen stehen.", "🎨 Zeichnen & Fokus → Freeze"],
        az20: ["Gegner-Playbook", "Spielzüge & Vorbereitungs-Merkmale des nächsten Gegners.", "👥 Team ▾ → Spielzüge → 🎯 Gegner"],
        az21: ["Gegner-Scouting-Panel", "Notizen, Stärken & Schlüsselspieler je Spiel festhalten.", "🔧 Ansicht ▾ → Gegner-Scouting"],
        az22: ["Instagram-Reel-Studio", "9:16 / 4:5 Layout-Templates für Vereins-Promo.", "Modus-Pill → Instagram / Promo"],
        az23: ["Kabinen-Session (Live / QR)", "Szenen live ohne Export per QR-Code auf iPad/Android zeigen.", "Topbar → 📱 Kabine ▾"],
        az24: ["KI-Stufe B (YOLO + OCR)", "Automatische Spielerspuren & Trikotnummern auf CPU.", "⚙ Einstellungen → ⚡ KI & Leistung"],
        az25: ["Labels (HTN, WSV, ★)", "1-Klick-Ordner/Tags für Videos, Archiv & Saison-Filter.", "⚙ Einstellungen → 👤 Profil & Start"],
        az26: ["LAN-Autostart (iPad/Android)", "Gibt DAVID automatisch im lokalen WLAN für Tablets frei.", "⚙ Einstellungen → 📱 Kabine & Export"],
        az27: ["Lern-Status", "Zeigt gelernte OCR-Regeln, Timings & Spielzug-Muster.", "⚡ Analyse ▾ → 🧠 Lern-Status"],
        az28: ["Loop (Endlosschleife)", "Wiederholt den aktiven Clip automatisch (Taste L).", "Steuerleiste → 🔁 Loop"],
        az29: ["On/Off-Statistik", "Vergleicht Team-Erfolg mit vs. ohne Spieler X.", "📊 Saison-Statistik → Erkenntnisse"],
        az30: ["Platz sparen (Komprimieren)", "Verkleinert große Spielvideos per 1-Klick auf Standard-Preset.", "📦 Archiv → 📦 Platz sparen"],
        az31: ["QR-Code für Tablet", "Direktlink zur Live-Kabine oder .davidpack-Download.", "📱 Kabine ▾ → 📱 Tablet & WLAN"],
        az32: ["Saison-Statistik & CSV", "Multi-Spiel-Auswertung, Trends & Excel-Export.", "⚡ Analyse ▾ → 📊 Saison-Statistik"],
        az33: ["Schnell-Tagging (1–9)", "Ein Tastendruck erstellt sofort den passenden Clip.", "Rechte Sidebar → ⚡ Markieren"],
        az34: ["Spielzüge (ohne KI)", "Eigene Spielzüge & Vorbereitungs-Mustererkennung.", "👥 Team ▾ → Spielzüge"],
        az35: ["System-Doktor & Reparatur", "Prüft DB, 0-Byte-/Temp-Dateien & räumt automatisch auf.", "⚙ Einstellungen → 🛠 System & Wartung"],
        az36: ["Team & Kader", "Mannschaften, Trikotfarben & Spieler-Mehrfachanlage.", "Topbar → 👥 Team ▾"],
        az37: ["Torwart-Trainer-Modus", "Fokus auf Paraden, 3×3-Wurfbild & Fangquoten.", "Modus-Pill → Torwart-Trainer"],
        az38: ["Turbo-Zuordnung (6-Bilder-GIF)", "Schnell-Zuordnung mit rotem Zielkasten & Top-3-Vorschlägen.", "Banner über Video (nach Tiefen-Analyse)"],
        az39: ["Wurfbild (3×3 Tor)", "Erfasst Wurfecke (OL–UR) & Position (LA–7m) in 2 Klicks.", "Tab ⚡ Markieren / 🔧 Ansicht ▾"],
        az40: ["Zeitlupe (0.25× – 2.0×)", "Abspieltempo stufenweise für Analyse & Technik-Feedback.", "Steuerleiste unter dem Video"],
        az41: ["Live-Hallen-Tagger (/live-tag & .davidtags)", "100 % offline am Handy mit-taggen und mit 1 Klick ins Spielvideo importieren.", "📱 Kabine ▾ → ⏱ Live-Hallen-Tagger"],
        az42: ["Torwart Live-Heatmap (Halbzeit 3×3)", "Sofortige 3×3-Wurfzonen-Heatmap der Gegnerschützen schon vor dem Video-Import.", "⏱ Live-Hallen-Tagger → Tab Torwart Live"],
        az43: ["Handy-Video-Upload (QR-Code)", "iPhone-/Android-Videos kabellos per WLAN ohne USB-Kabel in DAVID laden.", "📱 Kabine ▾ → 📲 Video vom Handy (QR)"],
        az44: ["WhatsApp-Feedback-Clip (< 12 MB)", "Kompakter MP4-Clip mit Titelkarten, Zeichnungen & Zeitlupe zum Teilen.", "📱 Kabine ▾ → Export-Bereich"],
        az45: ["Offline-PWA (pwa-static/ / Home-Bildschirm)", "Installierbare Web-App für Handy & Tablet – läuft auch im Flugmodus.", "📱 Kabine ▾ → ⏱ Live-Hallen-Tagger"],
        az46: ["Problem melden (AI-Fix-Ready Debug-Paket)", "1-Klick anonymisierter Debug-Bericht (Kopieren, ZIP, E-Mail, GitHub-Issue).", "❓ Hilfe / ⚙ System → 🐞 Problem melden"],
        az47: ["Spieler-Showcase (Scouting-Video)", "Eigenes, aufgeräumtes 5-Schritte-Studio für Bewerbungsvideos eines Spielers.", "Startbildschirm / 👥 Team ▾ → ⭐ Spieler-Showcase"],
        az48: ["Spotlight & Szenen-Effekte", "1-Klick-Kreis, Zoom, Drehen, Auffächern, Zeitlupe & Wiederholung je Szene.", "Spieler-Showcase → 2. Szenen → ✨ Effekte"],
        az49: ["Showcase-Designvorlagen (6 Stile)", "Broadcast Gold, Vereinsfarben, Scout Weiß, Arena Neon, Magazin, Minimal Pro.", "Spieler-Showcase → 3. Design"],
        az50: ["Vorspann / Nachspann & QR-Kontakt", "Steckbrief-Karte, echte DAVID-Zahlen, Kontakt & QR-Code (16:9 / 9:16).", "Spieler-Showcase → 4. Vorspann & Nachspann"],
      },
      trouble: {
        tr1: ["Buttons, Wurfbild, Spielzüge oder Instagram sind verschwunden", "Ein Fokussier-Modus (z. B. Eltern oder Torwart) blendet gerade nicht benötigte Bereiche aus.", "Klicke oben auf <strong>🔧 Ansicht ▾</strong> und schalte gewünschte Gruppen zu – oder nutze <strong>👁 Alle Optionen</strong>.", "Ansicht-Menü öffnen"],
        tr2: ["Im Editor verklickt oder falsch gezeichnet", "Versehentlicher Strich oder falscher Clip-Start.", "Nutze in der Zeichenleiste <strong>↩ Rückgängig</strong>. Im Kabinen-Modus auf dem Tablet wird deine PC-Analyse niemals verändert!", "Zeichenleiste zeigen"],
        tr3: ["Bei der Turbo-Zuordnung den falschen Spieler geklickt", "Zu schnell Taste 1–3 gedrückt.", "Öffne den Clip rechts unter <strong>🎞 Clips</strong>, korrigiere den Spieler und speichere – DAVID aktualisiert sofort den Lernstand.", "Clips öffnen"],
        tr4: ["Video startet nicht („Offline oder verschoben“)", "USB-Festplatte nicht angesteckt, Google Drive nicht verbunden oder Datei verschoben.", "Öffne <strong>📦 Archiv</strong> und klicke <strong>🔍 Offline suchen</strong> oder wähle die Datei neu aus. Alle Clips & Notizen bleiben erhalten!", "Archiv öffnen"],
        tr5: ["Festplatte voll / oranger Punkt am ⚙-Icon", "Unter 25 GB freier Speicherplatz durch große Videos oder Export-Caches.", "Leere unter <strong>⚙ Speicher & Archiv</strong> den temporären Cache, nutze <strong>📦 Platz sparen</strong> oder lagere Spiele ins Cloud-Archiv aus.", "Speicher öffnen"],
        tr6: ["Analyse dauert lange oder Laptop wird laut", "Hohe CPU-Last / 1080p-Tiefen-Analyse auf einem schwächeren Notebook.", "Klicke in <strong>⚙ KI & Leistung</strong> auf <strong>🔄 PC neu prüfen & optimieren</strong> oder nutze das Profil <em>Sparsam (eco)</em> + Schnell-Start.", "KI & Leistung öffnen"],
        tr7: ["Port 8765 belegt / DAVID öffnet zweites Fenster", "Ein altes DAVID-Konsolenfenster läuft noch im Hintergrund.", "DAVID weicht automatisch auf Port <strong>8766–8780</strong> aus. Schließe alte schwarze Startfenster, damit wieder 8765 frei ist.", "System prüfen"],
        tr8: ["KI-Stufe B lässt sich nicht installieren", "Keine Internetverbindung oder fehlende Schreibrechte (WinError 5).", "Starte den 1-Klick-Installer in <strong>⚙ KI & Leistung</strong> (nutzt automatisch <code>--user</code>) oder führe <code>install_ai_cpu.bat</code> aus.", "KI-Status öffnen"],
        tr9: ["iPad / Android-Tablet erreicht DAVID im WLAN nicht", "Ohne LAN-Modus gestartet, Windows-Firewall blockiert Port 8765 oder Hallen-WLAN isoliert Geräte.", "Starte mit <code>start_lan.bat</code> (oder aktiviere LAN-Autostart in <strong>⚙ Kabine & Export</strong>). In Hallen mit Client-Isolation nutze kurz einen Handy-Hotspot oder das Offline-<code>.davidpack</code>!", "Tablet & WLAN öffnen"],
        tr10: ["Video ruckelt auf älterem iPad", "4K- oder MKV-Rohvideo überfordert die Tablet-CPU.", "Klicke in der Kabinen-Session auf <strong>⚡ Für Tablet optimieren</strong> (720p/540p H.264) – danach läuft es butterweich.", "Kabinen-Builder öffnen"],
        tr11: ["Zu viele Fehltreffer / Gegner in der Turbo-Zuordnung", "Kurze Verdeckungen oder gegnerische Nummern in ähnlicher Farbe.", "Nutze die Stapel-Buttons für <strong>1×-Treffer</strong> und <strong>Gegnerfarbe</strong> und achte im GIF auf den <strong>roten Kasten</strong>.", "Turbo-Zuordnung öffnen"],
        tr12: ["Spielzug-Erkennung verwechselt zwei Züge", "Stark schräge Kamera oder zu wenige gespeicherte Beispiele.", "Kalibriere einmalig die 4 Spielfeld-Ecken (<strong>📐 Spielfeld</strong>) und korrigiere falsche Vorschläge mit <strong>✕ Falsch</strong>.", "Spielfeld kalibrieren"],
        tr13: ["Dateiname wird automatisch geändert", "Sonderzeichen, Überlänge oder reservierter Windows-Name (z. B. CON, NUL).", "Völlig normaler Selbstschutz – DAVID bereinigt Dateinamen automatisch, damit kein Export fehlschlägt.", "Exporte ansehen"],
        tr14: ["Beim Doppelklick oder gedrückter Taste passiert nichts", "Absichtlicher Schutz gegen versehentliche Klick-Flut oder verklemmte Maustaste.", "Kurz 0,5 Sekunden warten und einmal normal klicken – so entstehen niemals doppelte Clips oder Exporte.", "System-Infos"],
        tr15: ["Rote Fehlermeldung (ERR-XXXXXX) oder kaputte Datei", "Abgebrochener Vorgang, Stromausfall oder beschädigte Cache-Datei.", "Starte unter <strong>⚙ System &amp; Wartung</strong> den <strong>🩺 System-Doktor</strong> → <strong>🔧 Automatisch reparieren</strong>. Notfalls 1-Klick aus den 7-Tage-Auto-Backups wiederherstellen!", "System-Doktor öffnen"],
        tr16: ["Unbekannter Fehler – ich möchte Hilfe anfordern", "Seltener Sonderfall in Video-Format oder Browser.", "Klicke auf <strong>🐞 Problem melden</strong>: DAVID erstellt 100 % anonymisiert ein AI-Fix-Ready Debug-Paket für <strong>Kopieren</strong>, <strong>ZIP</strong>, <strong>E-Mail</strong> oder <strong>GitHub-Issue</strong>.", "Problem melden öffnen"],
        tr17: ["Handy-QR-Upload verbindet nicht oder ist langsam", "Nicht im LAN-Modus gestartet, Firewall blockiert Port 8765, schwaches WLAN oder zu wenig Speicher (507).", "Prüfe das grüne Banner (ggf. <code>start_lan.bat</code> starten), bleibe im selben WLAN (oder Handy-Hotspot) und halte mindestens einige GB freien Speicher bereit.", "QR-Upload öffnen"],
        tr18: ["Live-Tags (.davidtags) sind zeitlich verschoben", "Die Hallen-Stoppuhr wurde früher oder später als das Spielvideo gestartet.", "Öffne den Import, spule im Video exakt zum <strong>Anpfiff 1. HZ</strong> (bzw. 2. HZ), klicke <kbd>⏱ Aktuelle Videozeit</kbd> und importiere neu!", "Live-Tag-Import öffnen"],
        tr19: ["Showcase: Szene wird beim Export übersprungen", "Das zugehörige Spielvideo liegt auf einem nicht verbundenen Laufwerk oder wurde verschoben.", "Prüfe den Hinweis 🔌 in Schritt <strong>2. Szenen</strong>, verbinde die externe Festplatte / Cloud erneut oder entferne die Szene.", "Szenen prüfen"],
        tr20: ["Showcase: Zu wenige Szenen für meinen Spieler", "Für diesen Spieler wurden bisher kaum Clips zugeordnet oder markiert.", "Nutze unten in Schritt <strong>2. Szenen</strong> <strong>⚡ Schnell selbst markieren</strong> (Tasten T/A/1/B/P/S) oder starte <strong>🔍 Suche starten</strong> mit der Spiel-Trikotnummer.", "Mehr Szenen sammeln"],
        tr21: ["Showcase: Spotlight-Kreis sitzt falsch", "Das automatische Tracking hat kurz einen anderen Spieler erfasst.", "Öffne bei der Szene <strong>✨ Effekte</strong> und klicke im Standbild einmal direkt auf den richtigen Spieler – fertig!", "Effekte öffnen"],
      },
    },

    en: {
      ui: {
        guide_title_fallback: "Guide",
        guide_step_badge: "Step {current} / {total}",
        guide_prev: "← Back",
        guide_show: "🎯 Show me",
        guide_next: "Next →",
        guide_done: "✓ Done",
        guide_help: "❓ Help",
        guide_help_title: "Back to Help Center",
        guide_close_title: "Close guide (Esc)",
        guide_refocus_title: "Highlight this spot again",
        guide_region_aria: "Interactive guide",
        guide_finished_toast: "Guide completed! 🎉",
        guide_needs_video: "Please load a match video first — then click “🎯 Show me” to jump right there.",
        guide_open_error: "This section could not be opened right now.",
        first_aid_prefix: "First Aid:",
        preview_fallback: "Preview",
        zoom_label: "🔍 Enlarge",
        zoom_title: "Enlarge screenshot",
        step_click_title: "Click: Jump directly to this step & highlight",
        show_me: "🎯 Show me",
        tip_label: "Tip:",
        start_guided: "▶ Start guided",
        start_guided_title: "Walk through step by step directly inside DAVID",
        az_col_fn: "Feature",
        az_col_desc: "What it does",
        az_col_where: "Where to find it",
        az_col_go: "Go",
        cause_label: "Cause:",
        solution_label: "Solution:",
        search_placeholder: "🔍 Search topics, features or issues (e.g. play, iPad, shot chart, backup)…",
        search_empty: "No guide found for “{q}”. Try e.g. <em>play</em>, <em>iPad</em>, <em>misclick</em>, <em>shot chart</em>, <em>backup</em> or <em>Instagram</em>.",
        search_sec_uc: "Guides & Use Cases ({count})",
        search_sec_tr: "First Aid & Troubleshooting ({count})",
        search_sec_az: "Features A–Z ({count})",
        sh_col_key: "Key",
        sh_col_fn: "Action",
        turbo_title: "⚡ Fast Player Assignment (unknown jersey numbers)",
        learn_title: "🧠 How DAVID 1.0 automatically improves",
      },
      cats: {
        all: "All ({count})",
        trainer: "📋 Coach ({count})",
        goalkeeper: "🧤 Goalkeeper ({count})",
        instagram: "📱 Instagram ({count})",
        stats: "📊 Statistics ({count})",
        parent: "⭐ Parents ({count})",
        showcase: "⭐ Player Showcase ({count})",
        storage: "⚙️ Setup & Storage ({count})",
        az: "🔤 A–Z ({count})",
        trouble: "🚑 First Aid ({count})",
        shortcuts: "⌨ Shortcuts",
      },
      shortcuts: [
        ["<kbd>Space</kbd>", "Play / Pause"],
        ["<kbd>,</kbd> / <kbd>.</kbd> or <kbd>←</kbd> / <kbd>→</kbd>", "Step 1 frame back / forward"],
        ["<kbd>Shift</kbd> + <kbd>←</kbd> / <kbd>→</kbd>", "Jump 5 seconds back / forward"],
        ["<kbd>I</kbd> / <kbd>O</kbd>", "Set clip In / Out point"],
        ["<kbd>C</kbd>", "Create clip with learned pre-/post-roll"],
        ["<kbd>1</kbd> – <kbd>9</kbd>", "Create quick-tag clip for active mode"],
        ["<kbd>L</kbd>", "Toggle loop for current clip"],
        ["<kbd>Esc</kbd>", "Switch to select tool / close modal or guide"],
      ],
      turbo: [
        ["<kbd>1</kbd> / <kbd>2</kbd> / <kbd>3</kbd>", "Apply 1st, 2nd or 3rd roster suggestion &amp; learn"],
        ["<kbd>G</kbd> or <kbd>Del</kbd>", "Opponent / Ignore"],
        ["<kbd>S</kbd> or <kbd>→</kbd>", "Skip candidate"],
        ["<kbd>←</kbd>", "Previous candidate"],
        ["<kbd>V</kbd>", "Jump directly to this moment in the main video"],
      ],
      learning: [
        "<strong>Clip lengths:</strong> Trim or extend a clip on the timeline and DAVID learns your ideal pre-/post-roll timing.",
        "<strong>Play patterns (no AI):</strong> Every clip assigned to a play trains setup &amp; full-play recognition (including 2nd-half side switch).",
        "<strong>Opponent corrections:</strong> Clicking <kbd>✕ Wrong</kbd> remembers the correction specifically for that opponent.",
        "<strong>OCR &amp; jersey colors (Stage B):</strong> Confirming or correcting an AI clip teaches jersey numbers &amp; colors for future matches.",
      ],
      uc: {
        t1: { badge: "📋 Coach", title: "1. Load & prepare a new match video", time: "approx. 1 min", imageAlt: "Start screen with video selector & labels", goal: "Load a match video without wasting disk space and tag it with labels & match date.", steps: [
          "Open the start screen and choose your coaching mode if needed (<kbd>Switch mode ▾</kbd>).",
          "Click <kbd>📂 Add video</kbd> — your default import (usually <strong>Open directly from PC</strong>, 0 MB copy) starts immediately.",
          "Check your 1-click labels, opponent name and automatically detected <strong>match date</strong> in Video Details.",
          "Click <kbd>Start analysis →</kbd> to enter the editor.",
        ], tip: "Configure default labels (★) and import mode once under ⚙ Settings → Profile & Start.", actionLabel: "Open start screen" },
        t2: { badge: "📋 Coach", title: "2. Automatic video analysis (2-phase & Turbo-GIF)", time: "2–15 min", imageAlt: "1-click Auto-Analysis dialog", goal: "Automatically detect whistles, cheers, breaks & player tracks — no GPU required.", steps: [
          "Load your match video from the start screen first.",
          "<em>Optional for angled hall cameras:</em> Open <kbd>📐 Court (4 pts.)</kbd> and click the 4 half-court corners.",
          "Open <kbd>⚡ Auto-Analysis</kbd> and start with 1 click (<kbd>⚡ Start analysis</kbd>). Quick Start gives instant markers; Deep Analysis runs in the background.",
          "When new jersey numbers appear, open <strong>Fast Assignment</strong> (6-frame motion GIF with a <strong>red box</strong>) and assign with keys <kbd>1–3</kbd> or <kbd>G</kbd>.",
        ], tip: "Performance, CPU sample rate (FPS) and optional AI Stage B live under ⚙ Settings → AI & Performance.", actionLabel: "Open Auto-Analysis" },
        t3: { badge: "📋 Coach", title: "3. Fast Player Assignment (6-frame GIF & red box)", time: "approx. 2 min", imageAlt: "Fast assignment with 6-frame GIF and red target box", goal: "Confirm unknown jersey numbers in seconds after deep analysis.", steps: [
          "Click the <strong>new players detected</strong> banner above the video.",
          "Watch the <strong>red box + dot</strong> in the moving 6-frame GIF — it marks the exact player.",
          "Use the <strong>top 3 suggestions</strong> (keys <kbd>1</kbd>, <kbd>2</kbd>, <kbd>3</kbd>) to assign or <kbd>G</kbd> to ignore — DAVID learns OCR errors immediately!",
        ], tip: "Use bulk buttons to clear 1× outliers and opponent jersey colors in a single click.", actionLabel: "Open Fast Assignment" },
        t4: { badge: "📋 Coach", title: "4. Manage team, roster & match-day numbers", time: "approx. 2 min", goal: "Maintain your permanent roster and handle swapped jersey numbers or guest players per match.", steps: [
          "Open <kbd>👥 Team ▾</kbd> → <kbd>Team &amp; Roster</kbd> and maintain team name, club & jersey colors.",
          "Add players individually or paste an entire roster using <kbd>📋 Bulk add</kbd>.",
          "Adjust match-day jersey numbers & guest players under <kbd>👕 Lineup &amp; Numbers</kbd>.",
        ], tip: "AI recognition always prioritizes the match-day numbers from the lineup!", actionLabel: "Open Team & Roster" },
        t5: { badge: "📋 Coach", title: "5. Plays & opponent playbook (no AI required)", time: "approx. 3 min", goal: "Manage own & opponent plays and spot setup cues early.", steps: [
          "Open <kbd>👥 Team &amp; Roster</kbd> → <strong>Plays</strong> tab (<kbd>🏠 Own</kbd> or <kbd>🎯 Opponent playbook</kbd>).",
          "Enter name, category and <strong>⚡ Setup cue</strong> (e.g. <em>“LW cuts in, CB signals”</em>). Edit existing ones via <kbd>✎</kbd>.",
          "Select a clip in the <strong>🎞 Clips</strong> tab and click <kbd>🔍 Detect setup</kbd> or <kbd>🎯 Detect play</kbd>.",
          "Confirm matches with <kbd>✓ Accept</kbd> or correct with <kbd>✕ Wrong</kbd> — opponent corrections stay separate!",
        ], tip: "After just 2–3 examples per play, DAVID learns the movement pattern — including mirrored 2nd-half sides!", actionLabel: "Open Plays" },
        t6: { badge: "📋 Coach", title: "6. Tactical drawings, spotlight, freeze & focus crop", time: "approx. 2 min", imageAlt: "Main editor with tactical drawings and timeline", goal: "Draw running lines, passing lanes and freeze-frame pauses directly onto video clips.", steps: [
          "Select the clip in the right-hand <strong>🎞 Clips</strong> tab (or jump to it on the timeline).",
          "Expand <kbd>🎨 Draw &amp; Focus</kbd> below the video.",
          "Choose <kbd>➔ Arrow</kbd>, <kbd>⇢ Pass</kbd>, <kbd>◯ Circle</kbd>, <kbd>◎ Spotlight</kbd> or <kbd>✂ Crop</kbd> and optionally set <strong>Freeze</strong> (e.g. <code>2.5 s</code>).",
          "Export via <kbd>⬇ Export</kbd> as MP4 or present it live right away in <kbd>📱 Locker Room ▾</kbd>!",
        ], tip: "✨ Auto-Spotlight turns a detected player track into a moving spotlight automatically.", actionLabel: "Open Drawing Tools" },
        t7: { badge: "📋 Coach", title: "7. Live Locker Room session via QR on iPad / Android", time: "approx. 2 min", imageAlt: "Locker Room session hub with QR code", goal: "Show prepared scenes live in the locker room with zero export wait.", steps: [
          "Open <kbd>📱 Locker Room ▾</kbd> → <kbd>➕ New Session</kbd>, add a title, pick scenes and short 1-line coaching notes.",
          "Click <kbd>Save &amp; Open live</kbd> (instant, no export) or <kbd>⚡ Optimize for tablet</kbd> for older iPads.",
          "Switch to <strong>📱 Tablet &amp; Wi-Fi</strong> and scan the QR code with the iPad/Android camera.",
        ], tip: "For Wi-Fi access start with start_lan.bat or enable LAN autostart in ⚙ Settings → Locker & Export.", actionLabel: "Open Locker Room Hub" },
        t8: { badge: "📋 Coach", title: "8. Offline pack (.davidpack) & projector TV mode", time: "approx. 2 min", imageAlt: "Locker Room view on iPad in landscape", goal: "Bring sessions to away games without Wi-Fi or a laptop and draw live with your finger.", steps: [
          "Open your session inside the Locker Room hub under <strong>➕ New / Edit</strong> and expand the export box.",
          "Enter a clear <strong>export name</strong> (e.g. <em>Halftime_Final</em>) and click <kbd>⬇ Create export</kbd> (`.davidpack`).",
          "Find all finished packs under <strong>📦 Offline Exports</strong> (download or copy to your cloud folder).",
        ], tip: "The tablet Live Tactics Pen stays purely in RAM — your PC analysis is never overwritten!", actionLabel: "Open Offline Exports" },
        t9: { badge: "📋 Coach", title: "9. Share team setup (.davidteam) with assistant coach", time: "approx. 1 min", imageAlt: "Central settings with .davidteam pack", goal: "Share roster, plays, colors, labels & learned patterns in 10 seconds via email.", steps: [
          "Open <kbd>⚙ Settings</kbd> → <strong>👤 Profile &amp; Start</strong> tab (or the button in the Team modal).",
          "Under <strong>Team Starter Pack (.davidteam)</strong>, choose items and click <kbd>📤 Save team pack</kbd> (no videos, paths or PINs included!).",
          "Your assistant imports the file during the 60-sec wizard (Step 2) or here with duplicate-free Smart Merge.",
        ], tip: "Click “✉ Email draft” to generate a ready-to-send message for your assistant coach.", actionLabel: "Open Profile & Team Pack" },
        t10: { badge: "📋 Coach", title: "10. Live Arena Tagger (/live-tag), 3×3 Halftime Heatmap & .davidtags Import", time: "approx. 2 min", imageAlt: "Live Arena Tagger with stopwatch and 3×3 goalkeeper halftime heatmap", goal: "Tag matches 100% offline on your phone, see the live 3×3 goalkeeper heatmap at halftime, and import every scene into the video in 1 click.", steps: [
          "Open <kbd>📱 Locker Room ▾</kbd> → <kbd>⏱ Live Arena Tagger (Phone)</kbd> and scan the QR code (or visit <code>/live-tag</code>).",
          "Everything works <strong>offline</strong> in the arena: stopwatch (1st/2nd half), 9 thumb buttons, and the <strong>🧤 Goalkeeper Live</strong> tab for an instant <strong>3×3 halftime heatmap</strong>.",
          "After the match, send events directly over Wi-Fi or share the <code>.davidtags</code> file via WhatsApp/AirDrop and pick it under <kbd>📥 Import Live Tags</kbd>.",
          "Set the <strong>1st half kick-off</strong> timestamp (or click <kbd>⏱ Current video time</kbd>) and press <kbd>✅ Import all scenes into video</kbd>.",
        ], tip: "Ideal for halftime: spot opponent shooter zones on your phone before any video reaches the PC!", actionLabel: "Open Live Arena Tagger" },
        t11: { badge: "📋 Coach", title: "11. WhatsApp Feedback Clip (< 12 MB), Phone Swipe & Offline PWA", time: "approx. 2 min", imageAlt: "Locker Room view for smartphone swipe and WhatsApp feedback", goal: "Share compact feedback clips with title cards & slow-mo directly via WhatsApp and install the arena app on your home screen.", steps: [
          "Open a locker room session under <kbd>📱 Locker Room ▾</kbd> and expand the export section.",
          "Select <strong>💬 WhatsApp Feedback Clip (&lt; 12 MB)</strong> — DAVID automatically burns in drawings, 2s title cards &amp; slow-mo.",
          "In portrait mode on a smartphone, swipe <strong>left/right</strong> inside the locker room view (<code>/session</code>) to step between scenes.",
          "Deploy the static <strong>Offline PWA</strong> bundle (<code>pwa-static/</code>) to install the live tagger on any phone home screen.",
        ], tip: "Swipe gestures automatically pause whenever the Tactics Pen is armed or while zoomed in.", actionLabel: "Open Locker Builder" },
        gk1: { badge: "🧤 Goalkeeper", title: "1. Tag goalkeeper scenes with the 3×3 shot chart", time: "approx. 2 min", imageAlt: "Goalkeeper Coach mode with 3×3 shot chart", goal: "Record saves & goals conceded with target corner, shot origin & outcome in seconds.", steps: [
          "Switch to the focused <strong>🧤 Goalkeeper Coach</strong> mode.",
          "Open the <strong>⚡ Tag</strong> tab on the right and click the <strong>3×3 target zone</strong> (TL–BR), shot origin (LW–7m) and outcome.",
          "Use slow motion (<kbd>0.25×</kbd> / <kbd>0.5×</kbd>) and frame-stepping (<kbd>←</kbd>/<kbd>→</kbd>) for detailed technique review.",
        ], tip: "Goalkeeper mode hides plays and defensive systems automatically for maximum focus!", actionLabel: "Open Goalkeeper Mode" },
        gk2: { badge: "🧤 Goalkeeper", title: "2. Analyze save-% heatmap & opponent shooters", time: "approx. 2 min", goal: "Spot strengths and preferred shooting corners across a match or the full season.", steps: [
          "Open <kbd>📊 Season Statistics</kbd> in the top bar.",
          "Select the matches (or filter by label) and switch to the <strong>Shot Chart 3×3</strong> tab.",
          "Bundle key opponent shooter clips in <kbd>📱 Locker Room ▾</kbd> as a quick goalkeeper briefing for the iPad.",
        ], tip: "Combine shot origin (wings vs. backcourt) with 3×3 corners for targeted goalkeeper training.", actionLabel: "Open Shot Chart Stats" },
        ig1: { badge: "📱 Instagram", title: "1. Build a reusable club layout (9:16 / 4:5)", time: "approx. 2 min", imageAlt: "Instagram Reel Studio with 9:16 preview", goal: "Design a consistent club social template once and reuse it every match day.", steps: [
          "Switch to the dedicated <strong>📱 Instagram / Promo</strong> mode.",
          "Pick aspect ratio (<strong>9:16 Reel/Story</strong> or <strong>4:5 Feed</strong>), layout style, colors & headline.",
          "Save the template as default (★) so it is ready every match day.",
        ], tip: "You can add club logo, intro and music anytime later.", actionLabel: "Open Instagram Studio" },
        ig2: { badge: "📱 Instagram", title: "2. Export a top-moments reel with focus crop", time: "approx. 2 min", goal: "Turn landscape match footage into a crisp 9:16 Reel for Instagram/TikTok.", steps: [
          "In <strong>📱 Instagram</strong> mode, filter your best scenes in the <strong>🎞 Clips</strong> tab (e.g. <em>Highlight</em>).",
          "Expand <kbd>🎨 Draw &amp; Focus</kbd> and pick <kbd>✂ Crop</kbd> (or <kbd>🔍 Zoom→Crop</kbd>) so the action stays centered vertically.",
          "Export via <kbd>⬇ Export</kbd> as a single <strong>MP4</strong> or <strong>ZIP individual clips</strong>.",
        ], tip: "Standard exports automatically inherit your defaults from ⚙ Settings → Locker & Export.", actionLabel: "Open Export" },
        st1: { badge: "📊 Statistics", title: "1. Compare season stats & player development", time: "approx. 2 min", imageAlt: "Season statistics with trends and player comparisons", goal: "Track progress across multiple matches for individual players and the whole team.", steps: [
          "Open <kbd>📊 Season Statistics</kbd> in the top bar.",
          "Select matches — or use 1-click labels to evaluate an entire season.",
          "Use the <strong>Overview</strong> (trends), <strong>Players</strong>, <strong>Shot Chart 3×3</strong> & <strong>Opponents</strong> tabs plus CSV export.",
        ], tip: "Print or share progress charts directly for practice planning and player talks.", actionLabel: "Open Season Statistics" },
        st2: { badge: "📊 Statistics", title: "2. On/Off impact: With vs. Without Player X", time: "approx. 2 min", goal: "Measure whether the team plays cleaner or more efficiently with a given player on court.", steps: [
          "Expand the <kbd>🏃 On court</kbd> bar below the video.",
          "Tap player names on substitutions (1 click logs the stint at the exact video timestamp).",
          "Open <kbd>📊 Season Statistics</kbd> → <strong>Insights &amp; On/Off</strong> tab for the automatic comparison.",
        ], tip: "The more consistently you tap substitutions, the sharper your On/Off comparison gets.", actionLabel: "Open On-Court Bar" },
        p1: { badge: "⭐ Parents / Player", title: "1. All highlights of one player in one video", time: "approx. 3 min", goal: "Tag, highlight & export one player's scenes without coaching menus.", steps: [
          "Activate <strong>⭐ Parents / Single Player</strong> mode and choose the focus player.",
          "Mark each great moment with <kbd>★ Tag scene</kbd> (or key <kbd>C</kbd>).",
          "Optionally highlight the player with <kbd>◎ Spotlight</kbd> or <kbd>✂ Crop</kbd> and export via <kbd>⬇ Export</kbd>.",
        ], tip: "All statistics and opponent panels stay automatically hidden in Parents mode.", actionLabel: "Open Parents Mode" },
        p2: { badge: "⭐ Parents / Player", title: "2. Track a player across multiple teams", time: "approx. 2 min", goal: "Combine club matches + regional selection games in one season chart.", steps: [
          "Open <kbd>👥 Team &amp; Roster</kbd> and link the player to additional teams via the team icon.",
          "Click <kbd>🌍 Season across all teams</kbd> in Parents mode (or click the player name in Season Statistics).",
        ], tip: "Even with a different jersey number in the selection team, all scenes stay linked!", actionLabel: "Open Cross-Team Stats" },
        p1: { badge: "📂 Pillar 1: Projects", title: "Use named projects with auto-resume", time: "approx. 1 min", goal: "Pick up interrupted opponent scouting or training prep right where you left off.", steps: [
          "In <strong>Pillar 1</strong> on the start screen click <kbd>+ Project</kbd> (e.g. 'Opponent: TV Musterstadt').",
          "Choose task type, club name, age group (e.g. U15 / U17) and attach one or more videos.",
          "DAVID automatically saves the last video, exact timestamp and your note. Click <kbd>▶ Resume</kbd> to jump right back in.",
        ], tip: "Clips tagged or recalled from the index inside a project are automatically grouped under 'Project clips'.", actionLabel: "Go to Start Screen" },
        p2: { badge: "📥 Pillar 2: Prep", title: "Batch-index multiple videos overnight (zero clip clutter)", time: "approx. 2 min", goal: "Let an everyday laptop index matches overnight and recall #8, #5 or opponent scenes in under 0.2 s.", steps: [
          "Open the <strong>Workbench</strong> (start screen Pillar 2 or <kbd>⚡ Analysis ▾ → 📥 Video Preparation</kbd>).",
          "Click <kbd>⚡ Select multiple videos</kbd>, mark Own team, Opponent &amp; optional Referee on the preview frame, and choose the scope (e.g. Full index).",
          "Click <kbd>🌙 Start overnight</kbd>. Later use <kbd>⚡ Index</kbd> in the clips panel to recall exactly the scenes you need.",
        ], tip: "Keep PC awake prevents Windows sleep; pausing stores a resumable checkpoint.", actionLabel: "Open Workbench" },
        p3: { badge: "👤 Pillar 3: Inbox", title: "Resolve ambiguous players centrally (keep opponents, hide referees)", time: "approx. 2 min", goal: "Quickly resolve open jersey numbers across all videos with simple hotkeys.", steps: [
          "Open the <strong>Player Inbox</strong> from the start screen or <kbd>⚡ Analysis ▾ → 👤 Player Inbox</kbd>.",
          "Optionally filter by video, focus jersey number (incl. similar reads) or batch-resolve jersey color groups.",
          "Use hotkeys: <kbd>1–3</kbd> own roster · <kbd>N</kbd> new player · <kbd>G</kbd> keep opponent · <kbd>S</kbd> hide referee/coach/spectator.",
        ], tip: "Opponents marked with G stay preserved in the index for future Opponent Scouting.", actionLabel: "Open Inbox" },
        sc1: { badge: "🎬 Player Showcase", title: "1. Application video in 10 minutes (quick start with template)", time: "approx. 10 min", goal: "Create a finished scouting video for a single player with zero prior experience.", steps: [
          "Open the studio from the welcome screen (<strong>🎬 Player Showcase</strong>) or <kbd>👥 Team ▾ → ⭐ Player Showcase</kbd>. All other menus are hidden.",
          "Choose the player (or <kbd>+ New player</kbd>) and fill in the short <strong>player profile</strong> (photo optional – DAVID uses a still frame otherwise).",
          "In step <strong>2. Scenes</strong> click <kbd>⭐ Pick best scenes automatically</kbd> (8, 12, 15 or 20 scenes).",
          "In step <strong>3. Design</strong> pick one of the 6 templates with 1 click, then export in step <strong>5. Create video</strong>.",
        ], tip: "Rendering runs in the background – you can keep using DAVID or close the studio.", actionLabel: "Open Showcase" },
        sc2: { badge: "🎬 Player Showcase", title: "2. Collect scenes across matches & teams (even different shirt numbers)", time: "approx. 5 min", goal: "Combine club and selection team actions into one highlight video.", steps: [
          "Select the player in step <strong>1. Player &amp; profile</strong> (all team memberships are included automatically).",
          "In step <strong>2. Scenes</strong> pick a match video below (or <kbd>📂 New video from PC</kbd>) and click <kbd>▶ Start tagging</kbd>: press <kbd>T</kbd> Goal, <kbd>A</kbd> Assist, <kbd>1</kbd> 1-on-1, <kbd>B</kbd> Steal, <kbd>P</kbd> Save, <kbd>S</kbd> Great action.",
          "Or enter the <strong>number in this match</strong> and click <kbd>🔍 Start search</kbd> – DAVID searches only for this player in the background.",
          "Reorder with <strong>Best first</strong>, <strong>Chronological</strong> or drag &amp; drop.",
        ], tip: "Negative tags (e.g. missed shot, foul) are excluded from the automatic best-scene selection.", actionLabel: "Go to Scenes" },
        sc3: { badge: "🎬 Player Showcase", title: "3. 1-click spotlight & effects (zoom, spin, fan, slow motion, replay)", time: "approx. 3 min", goal: "Coaches immediately spot the right player and every top action stands out.", steps: [
          "Click <kbd>✨ Effects</kbd> on any scene.",
          "Click once directly on the player in the preview frame – the <strong>spotlight</strong> pauses briefly (0 / 0.5 / 0.8 / 1.2 s) and draws a ring.",
          "Choose camera (<strong>zoom in/out, zoom onto player</strong>), start/end (<strong>spin in/out, fan in/out, slide</strong>), <strong>slow motion</strong> (0.75× / 0.5× / 0.25×) and <strong>replay</strong> (1× / 2× last 3 s).",
        ], tip: "Use 'Apply these effects to all scenes' for 1-click consistency – spotlight and caption stay per scene.", actionLabel: "Open Effects" },
        sc4: { badge: "🎬 Player Showcase", title: "4. Custom design: club colors, logo, frames & background image", time: "approx. 2 min", goal: "Create a consistent club look with live 16:9 and 9:16 previews.", steps: [
          "Start in step <strong>3. Design</strong> with one of the 6 templates (Broadcast Gold, Club colors, Scout White, Arena Neon, Magazine cover, Minimal Pro).",
          "Customize colors (<kbd>🎨 Use club colors</kbd>), <strong>frame</strong> (none, thin, thick, rounded, corners, polaroid), <strong>background</strong> (own image or blurred video) and <strong>club logo (PNG)</strong>.",
          "Check both <strong>16:9</strong> and <strong>9:16</strong> in the live preview panel on the right.",
        ], tip: "'Scout White' gives a crisp, professional look for emails to coaches and clubs.", actionLabel: "Open Design" },
        sc5: { badge: "🎬 Player Showcase", title: "5. Intro, outro, QR code & privacy (16:9 vs. 9:16)", time: "approx. 2 min", goal: "Export profile card, real DAVID stats and contact safely for scouts or social media.", steps: [
          "In step <strong>4. Intro &amp; outro</strong> set layout/duration (3–6 s / 4–8 s), select which <strong>real DAVID numbers</strong> to show and enable the <strong>QR code</strong> (link or e-mail).",
          "Missing or unrecorded stats are disabled automatically – only real DAVID data is shown.",
          "In step <strong>5. Create video</strong> choose formats: <strong>16:9 (coaches, clubs &amp; managers)</strong> includes contact &amp; QR code; <strong>9:16 (social media)</strong> hides phone &amp; e-mail by default.",
        ], tip: "For youth players, keep private phone numbers hidden in the 9:16 social reel!", actionLabel: "Open Intro & Outro" },
        s1: { badge: "⚙️ Setup & Storage", title: "1. 60-second wizard & automatic PC check", time: "approx. 1 min", imageAlt: "60-second setup wizard with auto PC check", goal: "Automatically tune DAVID to your CPU, RAM and free disk space.", steps: [
          "Re-run the wizard anytime (or open <kbd>⚙ Settings → ⚡ AI &amp; Performance</kbd>).",
          "Review the 4 health tiles (CPU, RAM, free disk, AI status) — DAVID selects the best tier automatically.",
          "Optionally install <strong>AI Stage B</strong> in the background with 1 click.",
        ], tip: "Without a dedicated GPU, Stage A always runs instantly; Stage B runs purely on CPU.", actionLabel: "Start Setup Wizard" },
        s2: { badge: "⚙️ Setup & Storage", title: "2. Video archive, cloud folder & save disk space", time: "approx. 2 min", goal: "Offload large match files safely and free laptop storage in 1 click.", steps: [
          "Set your cloud/archive folder (Google Drive, OneDrive, USB SSD) once under <kbd>⚙ Settings → 💾 Storage &amp; Archive</kbd>.",
          "Open <kbd>📦 Archive</kbd>, filter by labels and compress old videos with 1-click <kbd>📦 Save space</kbd>.",
          "Clear temporary caches (tablet proxies, exports, thumbnails) under <kbd>⚙ Storage &amp; Archive</kbd>.",
        ], tip: "A small orange dot on the ⚙ icon warns you early whenever less than 25 GB remain free.", actionLabel: "Open Archive" },
        s3: { badge: "⚙️ Setup & Storage", title: "3. System Doctor, auto-backups & 1-click AI debug", time: "approx. 1 min", imageAlt: "Report problem dialog with 1-click AI debug bundle", goal: "Detect leftover files, back up your database & share anonymized AI-fix-ready debug info in 1 click.", steps: [
          "Open <kbd>⚙ Settings → 🛠 System &amp; Repair</kbd>.",
          "Run the <strong>🩺 System Doctor</strong> and click <kbd>🔧 Auto-repair</kbd> on any warning.",
          "Create or verify your daily <strong>auto-backups (7 days)</strong>.",
          "Click <kbd>🐞 Report problem</kbd> to generate an anonymized <strong>AI-Fix-Ready debug bundle</strong> (Copy, ZIP, Email or GitHub Issue).",
        ], tip: "Your videos, player names, PINs and Windows user paths are automatically scrubbed in the debug bundle!", actionLabel: "Open System & Repair" },
        s4: { badge: "⚙️ Setup & Storage", title: "4. Wireless phone video upload via QR code", time: "approx. 1 min", imageAlt: "Wireless phone video upload via QR code", goal: "Receive match videos from iPhone or Android over Wi-Fi straight into DAVID — no USB cable or iTunes.", steps: [
          "Open <kbd>📱 Locker Room ▾</kbd> → <kbd>📲 Video from Phone (QR)</kbd> (or use the start screen button).",
          "Check the green <strong>Wi-Fi mode</strong> banner and scan the <strong>QR code</strong> with your phone camera.",
          "Select the video on your phone — watch live progress until the green <strong>✅ Video received</strong> confirmation.",
        ], tip: "If hall Wi-Fi blocks devices, connect both PC and phone to a quick phone hotspot!", actionLabel: "Open QR Upload" },
      },
      az: {
        az1: ["4-Point Court Calibration", "Straightens angled hall cameras for accurate play recognition.", "🎨 Draw & Focus → 📐 Court (4 pts.)"],
        az2: ["Archive & Storage Manager", "Filter, compress & offload matches to cloud/USB.", "Top bar → 📦 Archive"],
        az3: ["On Court (Stints)", "1-click substitutions for On/Off impact statistics.", "Below video → 🏃 On court"],
        az4: ["Lineup & Numbers", "Match-day jersey numbers & guest players.", "👥 Team ▾ → 👕 Lineup & Numbers"],
        az5: ["Auto-Analysis (2-phase)", "Instant non-AI scan + optional background deep AI analysis.", "⚡ Analysis ▾ → ⚡ Auto-Analysis"],
        az6: ["Auto-Backup (7 days)", "Daily WAL-safe backups + 1-click restore.", "⚙ Settings → 🛠 System & Repair"],
        az7: ["Auto-PC-Check", "Checks CPU, RAM, disk & FFmpeg and tunes automatically.", "⚙ Settings → ⚡ AI & Performance"],
        az8: ["Auto-Spotlight", "Automatically tracks detected players with a glowing circle.", "🎨 Draw & Focus → ✨ Auto-Spotlight"],
        az9: ["Projector / TV Mode", "100% fullscreen video without buttons + red laser dot.", "Tablet Locker view → 📺 TV"],
        az10: ["Clear Cache", "Frees temporary space (proxy clips, exports, thumbnails).", "⚙ Settings → 💾 Storage & Archive"],
        az11: [".davidpack (Offline Locker)", "Lightweight 720p pack for locker rooms without Wi-Fi.", "📱 Locker Room ▾ → Export box"],
        az12: [".davidteam (Team Pack)", "Share roster, plays & labels with assistant coaches via email.", "⚙ Settings → 👤 Profile & Start"],
        az13: ["Diagnostics Pack (.zip)", "Anonymized log/health ZIP for quick troubleshooting.", "⚙ Settings → 🛠 System & Repair"],
        az14: ["Setup Wizard (60 sec)", "Guided first run: PC check, team, .davidteam & storage.", "⚙ Settings → 🛠 System & Repair"],
        az15: ["Frame-by-Frame (← / →)", "Exact single-frame step for steps & defensive positioning.", "Controls bar below video (⏮ / ⏭)"],
        az16: ["Parents / Single Player Mode", "Hides everything except your chosen player.", "Start screen / mode pill top left"],
        az17: ["Export (MP4 / ZIP)", "Save clips merged or individually with drawings & crop.", "Top bar → ⬇ Export"],
        az18: ["Focus Crop (✂ Crop)", "Per-clip crop region for detail review or 9:16 Reels.", "🎨 Draw & Focus → ✂ Crop"],
        az19: ["Freeze-Frame", "Holds the frame (e.g. 2.5s) for coaching explanations.", "🎨 Draw & Focus → Freeze"],
        az20: ["Opponent Playbook", "Opponent plays & early setup cues.", "👥 Team ▾ → Plays → 🎯 Opponent"],
        az21: ["Opponent Scouting Panel", "Notes, strengths & key players per match.", "🔧 View ▾ → Opponent Scouting"],
        az22: ["Instagram Reel Studio", "9:16 / 4:5 reusable templates for club promo.", "Mode pill → Instagram / Promo"],
        az23: ["Locker Room Session (Live / QR)", "Show scenes live without export via QR on iPad/Android.", "Top bar → 📱 Locker Room ▾"],
        az24: ["Stage B AI (YOLO + OCR)", "Automatic player tracking & jersey OCR on CPU.", "⚙ Settings → ⚡ AI & Performance"],
        az25: ["Labels (★)", "1-click tags for videos, archive & season filters.", "⚙ Settings → 👤 Profile & Start"],
        az26: ["LAN Autostart (iPad/Android)", "Automatically exposes DAVID on local Wi-Fi for tablets.", "⚙ Settings → 📱 Locker & Export"],
        az27: ["Learning Status", "Shows learned OCR rules, timings & play patterns.", "⚡ Analysis ▾ → 🧠 Learning Status"],
        az28: ["Loop", "Repeats the active clip continuously (key L).", "Controls bar → 🔁 Loop"],
        az29: ["On/Off Statistics", "Compares team performance with vs. without Player X.", "📊 Season Statistics → Insights"],
        az30: ["Save Space (Compress)", "Shrinks large match videos in 1 click using default preset.", "📦 Archive → 📦 Save space"],
        az31: ["QR Code for Tablet", "Direct link to live locker room or .davidpack download.", "📱 Locker Room ▾ → 📱 Tablet & Wi-Fi"],
        az32: ["Season Statistics & CSV", "Multi-match evaluation, trends & Excel CSV export.", "⚡ Analysis ▾ → 📊 Season Statistics"],
        az33: ["Live Tagging (1–9)", "One keypress creates the matching clip immediately.", "Right sidebar → ⚡ Tag"],
        az34: ["Plays (no AI)", "Own plays & setup pattern recognition.", "👥 Team ▾ → Plays"],
        az35: ["System Doctor & Repair", "Checks DB, 0-byte/temp files & auto-cleans safely.", "⚙ Settings → 🛠 System & Repair"],
        az36: ["Team & Roster", "Teams, jersey colors & bulk player creation.", "Top bar → 👥 Team ▾"],
        az37: ["Goalkeeper Coach Mode", "Focus on saves, 3×3 shot chart & goalkeeper efficiency.", "Mode pill → Goalkeeper Coach"],
        az38: ["Fast Assignment (6-frame GIF)", "Quickly assign jerseys using red target box & top-3 suggestions.", "Banner above video (after Deep Analysis)"],
        az39: ["Shot Chart (3×3 Goal)", "Log target corner (TL–BR) & origin (LW–7m) in 2 clicks.", "⚡ Tag tab / 🔧 View ▾"],
        az40: ["Slow Motion (0.25× – 2.0×)", "Stepped playback speeds for detailed technique feedback.", "Controls bar below video"],
        az41: ["Live Arena Tagger (/live-tag & .davidtags)", "Tag 100% offline on your phone and import all scenes into the video in 1 click.", "📱 Locker Room ▾ → ⏱ Live Arena Tagger"],
        az42: ["Goalkeeper Live Heatmap (Halftime 3×3)", "Instant 3×3 opponent shot zone heatmap before any video reaches the PC.", "⏱ Live Arena Tagger → Goalkeeper Live tab"],
        az43: ["Phone Video Upload (QR Code)", "Send iPhone/Android videos wirelessly into DAVID over Wi-Fi — no cables.", "📱 Locker Room ▾ → 📲 Video from Phone (QR)"],
        az44: ["WhatsApp Feedback Clip (< 12 MB)", "Compact MP4 with title cards, burned drawings & slow-mo ready to share.", "📱 Locker Room ▾ → Export box"],
        az45: ["Offline PWA (pwa-static/ / Home Screen)", "Installable web app for phones & tablets — works in airplane mode.", "📱 Locker Room ▾ → ⏱ Live Arena Tagger"],
        az46: ["Report Problem (AI-Fix-Ready Debug Bundle)", "1-click anonymized debug report (Copy, ZIP, Email, GitHub Issue).", "❓ Help / ⚙ System → 🐞 Report problem"],
        az47: ["Player Showcase (Scouting Video)", "Distraction-free 5-step studio for one player's application video.", "Welcome screen / 👥 Team ▾ → ⭐ Player Showcase"],
        az48: ["Spotlight & Scene Effects", "1-click ring, zoom, spin, fan, slow motion & replay per scene.", "Player Showcase → 2. Scenes → ✨ Effects"],
        az49: ["Showcase Design Templates (6 Styles)", "Broadcast Gold, Club colors, Scout White, Arena Neon, Magazine, Minimal Pro.", "Player Showcase → 3. Design"],
        az50: ["Intro / Outro & QR Contact", "Profile card, real DAVID stats, contact details & QR code (16:9 / 9:16).", "Player Showcase → 4. Intro & Outro"],
      },
      trouble: {
        tr1: ["Buttons, shot chart, plays or Instagram disappeared", "A focus mode (e.g. Parents or Goalkeeper) is hiding unused panels.", "Click <strong>🔧 View ▾</strong> in the top bar and toggle the panels back on — or pick <strong>👁 All Options</strong>.", "Open View Menu"],
        tr2: ["Misclicked or drew in the wrong spot", "Accidental stroke or clip boundary.", "Use <strong>↩ Undo</strong> in the drawing toolbar. On tablets, the Live Tactics Pen never alters your PC analysis!", "Show Drawing Bar"],
        tr3: ["Assigned the wrong player in Fast Assignment", "Pressed key 1–3 too fast.", "Open the clip under <strong>🎞 Clips</strong>, pick the right player and save — DAVID updates its learning right away.", "Open Clips"],
        tr4: ["Video won't start (“Offline or moved”)", "External drive unplugged, cloud folder disconnected or file moved.", "Open <strong>📦 Archive</strong> and click <strong>🔍 Scan offline</strong> or relink the file. All clips & notes stay safe!", "Open Archive"],
        tr5: ["Disk full / orange dot on the ⚙ icon", "Less than 25 GB free due to large videos or export caches.", "Clear temporary cache under <strong>⚙ Storage & Archive</strong>, use <strong>📦 Save space</strong> or archive matches.", "Open Storage"],
        tr6: ["Analysis is slow or laptop fan gets loud", "High CPU load / 1080p deep analysis on an older laptop.", "Open <strong>⚙ AI & Performance</strong> and click <strong>🔄 Re-check & optimize PC</strong> or pick the <em>Eco</em> profile.", "Open AI & Performance"],
        tr7: ["Port 8765 busy / second window opens", "An older DAVID console window is still running.", "DAVID switches automatically to ports <strong>8766–8780</strong>. Close old console windows to free 8765.", "Check System"],
        tr8: ["AI Stage B won't install", "No internet connection or write-permission error (WinError 5).", "Run the 1-click installer under <strong>⚙ AI & Performance</strong> (uses <code>--user</code>) or run <code>install_ai_cpu.bat</code>.", "Open AI Status"],
        tr9: ["iPad / Android tablet can't reach DAVID over Wi-Fi", "Not started in LAN mode, firewall blocks port 8765 or hall Wi-Fi isolates clients.", "Start with <code>start_lan.bat</code> (or enable LAN autostart in <strong>⚙ Locker & Export</strong>). If blocked, use a phone hotspot or offline <code>.davidpack</code>!", "Open Tablet & Wi-Fi"],
        tr10: ["Video stutters on older iPad", "4K or MKV source video overloads the tablet CPU.", "Click <strong>⚡ Optimize for tablet</strong> (720p/540p H.264) in the Locker Room session for smooth playback.", "Open Locker Builder"],
        tr11: ["Too many false hits / opponents in Fast Assignment", "Brief occlusions or similar jersey colors.", "Use bulk buttons for <strong>1× outliers</strong> and <strong>opponent colors</strong>, and check the <strong>red box</strong> in the GIF.", "Open Fast Assignment"],
        tr12: ["Play recognition mixes up two plays", "Steep camera angle or too few labeled examples.", "Calibrate the 4 court corners once (<strong>📐 Court</strong>) and mark wrong suggestions with <strong>✕ Wrong</strong>.", "Calibrate Court"],
        tr13: ["Filename gets changed automatically", "Special characters, excessive length or reserved Windows name (CON, NUL).", "Normal built-in protection — DAVID sanitizes filenames automatically so exports never fail.", "View Exports"],
        tr14: ["Nothing happens on double-click or held key", "Intentional guard against accidental rapid clicks or stuck keys.", "Wait 0.5 seconds and click once — preventing duplicate clips or exports.", "System Info"],
        tr15: ["Red error message (ERR-XXXXXX) or corrupt file", "Interrupted write, power loss or broken cache file.", "Run <strong>🩺 System Doctor</strong> → <strong>🔧 Auto-repair</strong> under <strong>⚙ System &amp; Repair</strong>. Restore from 7-day auto-backups if needed!", "Open System Doctor"],
        tr16: ["Unknown issue — I need support", "Rare video format or browser edge case.", "Click <strong>🐞 Report problem</strong>: DAVID builds a 100% anonymized AI-Fix-Ready debug bundle for <strong>Copy</strong>, <strong>ZIP</strong>, <strong>Email</strong>, or <strong>GitHub Issue</strong>.", "Open Report Problem"],
        tr17: ["Phone QR upload won't connect or is slow", "Not launched in LAN mode, firewall blocks port 8765, weak Wi-Fi, or disk full (507).", "Check the green Wi-Fi banner (start <code>start_lan.bat</code> if needed), stay on the same Wi-Fi (or phone hotspot), and free enough disk space.", "Open QR Upload"],
        tr18: ["Live tags (.davidtags) are out of sync", "The arena stopwatch started earlier or later than the match video.", "Open the import tab, seek to the exact <strong>1st half kick-off</strong> (or 2nd half), click <kbd>⏱ Current video time</kbd>, and re-import!", "Open Live-Tag Import"],
        tr19: ["Showcase: Scene skipped on export", "Its match video is on a disconnected drive or was moved.", "Check the 🔌 notice in step <strong>2. Scenes</strong>, reconnect the external drive / cloud folder, or remove that scene.", "Check scenes"],
        tr20: ["Showcase: Too few scenes for my player", "Few clips have been tagged or assigned to this player yet.", "Use <strong>⚡ Quick manual tagging</strong> below step <strong>2. Scenes</strong> (keys T/A/1/B/P/S) or click <strong>🔍 Start search</strong> with the match shirt number.", "Collect more scenes"],
        tr21: ["Showcase: Spotlight ring is misplaced", "Automatic tracking briefly picked another player.", "Open <strong>✨ Effects</strong> on that scene and click once directly on the right player in the still frame.", "Open Effects"],
      },
    },

    "pt-PT": {
      ui: {
        guide_title_fallback: "Guia",
        guide_step_badge: "Passo {current} / {total}",
        guide_prev: "← Voltar",
        guide_show: "🎯 Mostrar",
        guide_next: "Seguinte →",
        guide_done: "✓ Concluir",
        guide_help: "❓ Ajuda",
        guide_help_title: "Voltar ao Centro de Ajuda",
        guide_close_title: "Terminar guia (Esc)",
        guide_refocus_title: "Destacar novamente esta zona",
        guide_region_aria: "Guia interativo",
        guide_finished_toast: "Guia concluído! 🎉",
        guide_needs_video: "Carrega primeiro um vídeo de jogo — depois clica aqui em “🎯 Mostrar”.",
        guide_open_error: "Não foi possível abrir esta área agora.",
        first_aid_prefix: "Primeiros Socorros:",
        preview_fallback: "Pré-visualização",
        zoom_label: "🔍 Ampliar",
        zoom_title: "Ampliar imagem",
        step_click_title: "Clica: saltar diretamente para este passo e destacar",
        show_me: "🎯 Mostrar-me",
        tip_label: "Dica:",
        start_guided: "▶ Iniciar guiado",
        start_guided_title: "Acompanhamento passo a passo dentro do DAVID",
        az_col_fn: "Função",
        az_col_desc: "Para que serve",
        az_col_where: "Onde encontrar",
        az_col_go: "Ir",
        cause_label: "Causa:",
        solution_label: "Solução:",
        search_placeholder: "🔍 Pesquisar tema, função ou problema (ex.: jogada, iPad, mapa de remates, backup)…",
        search_empty: "Nenhum guia encontrado para “{q}”. Tenta por ex. <em>jogada</em>, <em>iPad</em>, <em>remate</em>, <em>mapa de remates</em>, <em>backup</em> ou <em>Instagram</em>.",
        search_sec_uc: "Guias e Casos de Uso ({count})",
        search_sec_tr: "Primeiros Socorros ({count})",
        search_sec_az: "Funções A–Z ({count})",
        sh_col_key: "Tecla",
        sh_col_fn: "Função",
        turbo_title: "⚡ Associação Rápida (números de camisola desconhecidos)",
        learn_title: "🧠 Como o DAVID 1.0 melhora automaticamente",
      },
      cats: {
        all: "Todos ({count})",
        trainer: "📋 Treinador ({count})",
        goalkeeper: "🧤 Guarda-redes ({count})",
        instagram: "📱 Instagram ({count})",
        stats: "📊 Estatísticas ({count})",
        parent: "⭐ Pais ({count})",
        showcase: "⭐ Showcase do jogador ({count})",
        storage: "⚙️ Config. e Disco ({count})",
        az: "🔤 A–Z ({count})",
        trouble: "🚑 Primeiros Socorros ({count})",
        shortcuts: "⌨ Atalhos",
      },
      shortcuts: [
        ["<kbd>Espaço</kbd>", "Reproduzir / Pausa"],
        ["<kbd>,</kbd> / <kbd>.</kbd> ou <kbd>←</kbd> / <kbd>→</kbd>", "Recuar / avançar 1 fotograma"],
        ["<kbd>Shift</kbd> + <kbd>←</kbd> / <kbd>→</kbd>", "Recuar / avançar 5 segundos"],
        ["<kbd>I</kbd> / <kbd>O</kbd>", "Definir ponto In / Out do clipe"],
        ["<kbd>C</kbd>", "Criar clipe com margem aprendida"],
        ["<kbd>1</kbd> – <kbd>9</kbd>", "Criar clipe de análise em direto no modo ativo"],
        ["<kbd>L</kbd>", "Ativar/desativar repetição do clipe"],
        ["<kbd>Esc</kbd>", "Ativar seleção / fechar janela ou guia"],
      ],
      turbo: [
        ["<kbd>1</kbd> / <kbd>2</kbd> / <kbd>3</kbd>", "Aplicar 1.ª, 2.ª ou 3.ª sugestão do plantel e aprender"],
        ["<kbd>G</kbd> ou <kbd>Del</kbd>", "Adversário / Ignorar"],
        ["<kbd>S</kbd> ou <kbd>→</kbd>", "Ignorar candidato"],
        ["<kbd>←</kbd>", "Candidato anterior"],
        ["<kbd>V</kbd>", "Saltar diretamente para este minuto no vídeo"],
      ],
      learning: [
        "<strong>Duração dos clipes:</strong> Quando ajustas um clipe na linha do tempo, o DAVID aprende a tua margem ideal antes/depois.",
        "<strong>Padrões de jogadas (sem IA):</strong> Cada clipe associado treina a deteção da preparação e da jogada completa (incluindo troca de campo na 2.ª parte).",
        "<strong>Correções de adversário:</strong> Clicar em <kbd>✕ Errado</kbd> memoriza a correção apenas para esse adversário.",
        "<strong>OCR e cores (Fase B):</strong> Confirmar ou corrigir um clipe de IA ensina números de camisola e cores para os próximos jogos.",
      ],
      uc: {
        t1: { badge: "📋 Treinador", title: "1. Carregar e preparar um novo vídeo de jogo", time: "aprox. 1 min", imageAlt: "Ecrã inicial com seleção de vídeo e etiquetas", goal: "Carregar um vídeo de andebol sem duplicar espaço em disco e adicionar etiquetas e data.", steps: [
          "Abre o ecrã inicial e escolhe o teu modo se necessário (<kbd>Mudar modo ▾</kbd>).",
          "Clica em <kbd>📂 Adicionar vídeo</kbd> — a importação predefinida (<strong>Abrir diretamente do PC</strong>, 0 MB) inicia logo.",
          "Verifica as etiquetas de 1 clique, o adversário e a <strong>data do jogo</strong> detetada automaticamente.",
          "Inicia a análise clicando em <kbd>Iniciar análise →</kbd>.",
        ], tip: "Configura as etiquetas padrão (★) e o modo de importação em ⚙ Definições → Perfil e Início.", actionLabel: "Abrir ecrã inicial" },
        t2: { badge: "📋 Treinador", title: "2. Análise automática de vídeo (2 fases e Turbo-GIF)", time: "2–15 min", imageAlt: "Diálogo de Análise Automática de 1 clique", goal: "Detetar apitos, festejos, pausas e trajetórias automaticamente — rápido sem GPU.", steps: [
          "Carrega primeiro o vídeo de jogo no ecrã inicial.",
          "<em>Opcional para câmaras inclinadas:</em> Abre <kbd>📐 Campo (4 pts.)</kbd> e clica nos 4 cantos do meio-campo.",
          "Abre <kbd>⚡ Análise Automática</kbd> e inicia com 1 clique (<kbd>⚡ Iniciar análise</kbd>). O início rápido mostra logo marcadores; a análise profunda corre em segundo plano.",
          "Quando surgirem novos números de camisola, abre a <strong>Associação Rápida</strong> (GIF de 6 imagens com <strong>caixa vermelha</strong>) e associa com <kbd>1–3</kbd> ou <kbd>G</kbd>.",
        ], tip: "Desempenho, FPS em CPU e instalação da Fase B ficam em ⚙ Definições → IA e Desempenho.", actionLabel: "Abrir Análise Automática" },
        t3: { badge: "📋 Treinador", title: "3. Associação Rápida (GIF de 6 imagens e caixa vermelha)", time: "aprox. 2 min", imageAlt: "Associação rápida com GIF de 6 imagens e caixa vermelha", goal: "Confirmar números de camisola desconhecidos em segundos após a análise profunda.", steps: [
          "Abre o aviso <strong>novos jogadores detetados</strong> acima do vídeo.",
          "Observa a <strong>caixa vermelha + ponto</strong> no GIF animado de 6 imagens — marca exatamente o jogador.",
          "Usa as <strong>3 sugestões principais</strong> (teclas <kbd>1</kbd>, <kbd>2</kbd>, <kbd>3</kbd>) ou <kbd>G</kbd> para ignorar — o DAVID aprende logo!",
        ], tip: "Os botões em lote limpam ocorrências 1× e cores adversárias num único clique.", actionLabel: "Abrir Associação Rápida" },
        t4: { badge: "📋 Treinador", title: "4. Gerir equipa, plantel e números do jogo", time: "aprox. 2 min", goal: "Manter o plantel fixo e ajustar trocas de camisola ou convidados no boletim de jogo.", steps: [
          "Abre <kbd>👥 Equipa ▾</kbd> → <kbd>Equipa e Plantel</kbd> e gere nome, clube e cores.",
          "Adiciona jogadores um a um ou cola uma lista inteira em <kbd>📋 Adicionar vários</kbd>.",
          "Altera números e convidados para cada jogo em <kbd>👕 Convocatória e Números</kbd>.",
        ], tip: "A IA dá sempre prioridade aos números definidos na convocatória do jogo!", actionLabel: "Abrir Equipa e Plantel" },
        t5: { badge: "📋 Treinador", title: "5. Jogadas e playbook adversário (sem IA)", time: "aprox. 3 min", goal: "Organizar jogadas próprias e adversárias e detetar sinais de preparação cedo.", steps: [
          "Abre <kbd>👥 Equipa e Plantel</kbd> → separador <strong>Jogadas</strong> (<kbd>🏠 Próprias</kbd> ou <kbd>🎯 Playbook adversário</kbd>).",
          "Insere nome, categoria e <strong>⚡ Sinal de preparação</strong> (ex.: <em>“PE entra, Central dá sinal”</em>). Edita com <kbd>✎</kbd>.",
          "No separador <strong>🎞 Clipes</strong>, seleciona um clipe e usa <kbd>🔍 Detetar preparação</kbd> ou <kbd>🎯 Detetar jogada</kbd>.",
          "Confirma com <kbd>✓ Aceitar</kbd> ou corrige com <kbd>✕ Errado</kbd> — correções adversárias ficam separadas!",
        ], tip: "Com apenas 2–3 exemplos por jogada o DAVID aprende o padrão — mesmo após troca de lado na 2.ª parte!", actionLabel: "Abrir Jogadas" },
        t6: { badge: "📋 Treinador", title: "6. Desenhos táticos, spotlight, pausa de imagem e recorte", time: "aprox. 2 min", imageAlt: "Editor principal com desenhos táticos e linha do tempo", goal: "Desenhar deslocações, linhas de passe e pausas de imagem para a palestra.", steps: [
          "Seleciona o clipe desejado no separador <strong>🎞 Clipes</strong> (ou na linha do tempo).",
          "Expande <kbd>🎨 Desenhar e Foco</kbd> por baixo do vídeo.",
          "Escolhe <kbd>➔ Seta</kbd>, <kbd>⇢ Passe</kbd>, <kbd>◯ Círculo</kbd>, <kbd>◎ Spotlight</kbd> ou <kbd>✂ Recorte</kbd> e define opcionalmente <strong>Pausa</strong> (ex.: <code>2.5 s</code>).",
          "Exporta via <kbd>⬇ Exportar</kbd> como MP4 ou apresenta em direto em <kbd>📱 Balneário ▾</kbd>!",
        ], tip: "Com ✨ Auto-Spotlight convertes uma trajetória detetada num foco em movimento.", actionLabel: "Abrir Desenhos" },
        t7: { badge: "📋 Treinador", title: "7. Sessão de Balneário em direto por QR no iPad / Android", time: "aprox. 2 min", imageAlt: "Balneário com código QR", goal: "Mostrar lances preparados no balneário sem esperar por exportações.", steps: [
          "Abre <kbd>📱 Balneário ▾</kbd> → <kbd>➕ Nova Sessão</kbd>, define nome, lances e notas curtas.",
          "Clica em <kbd>Guardar e Abrir em direto</kbd> ou <kbd>⚡ Otimizar para tablet</kbd> para iPads antigos.",
          "Muda para <strong>📱 Tablet e Wi-Fi</strong> e lê o código QR com a câmara do iPad/Android.",
        ], tip: "Para acesso Wi-Fi inicia com start_lan.bat ou ativa LAN automática em ⚙ Definições → Balneário e Exp.", actionLabel: "Abrir Balneário" },
        t8: { badge: "📋 Treinador", title: "8. Pacote offline (.davidpack) e modo TV / Projetor", time: "aprox. 2 min", imageAlt: "Vista de balneário no iPad em modo horizontal", goal: "Levar sessões para jogos fora sem Wi-Fi nem portátil e desenhar com o dedo.", steps: [
          "No Balneário, abre a sessão em <strong>➕ Nova / Editar</strong> e expande a área de exportação.",
          "Dá um <strong>nome claro ao ficheiro</strong> (ex.: <em>Intervalo_Final</em>) e clica <kbd>⬇ Criar exportação</kbd> (`.davidpack`).",
          "Encontra todos os pacotes em <strong>📦 Exp. Offline</strong> (transferir ou copiar para a cloud).",
        ], tip: "No tablet, a Caneta Tática fica apenas em RAM — a tua análise no PC nunca é alterada!", actionLabel: "Abrir Exp. Offline" },
        t9: { badge: "📋 Treinador", title: "9. Partilhar configuração (.davidteam) com adjuntos", time: "aprox. 1 min", imageAlt: "Definições centrais com pacote .davidteam", goal: "Partilhar plantel, jogadas, cores e etiquetas em 10 segundos por email.", steps: [
          "Abre <kbd>⚙ Definições</kbd> → <strong>👤 Perfil e Início</strong> (ou o botão na janela Equipa).",
          "Em <strong>Pacote de Equipa (.davidteam)</strong> escolhe os itens e clica <kbd>📤 Guardar pacote</kbd> (sem vídeos, caminhos nem PINs!).",
          "O adjunto importa o ficheiro no assistente de 60 seg. (Passo 2) ou aqui sem duplicados.",
        ], tip: "O botão “✉ Rascunho de email” gera logo o texto pronto para enviar ao teu adjunto.", actionLabel: "Abrir Perfil e Pacote" },
        t10: { badge: "📋 Treinador", title: "10. Marcação em Direto (/live-tag), Mapa GR 3×3 ao Intervalo e Import .davidtags", time: "aprox. 2 min", imageAlt: "Marcação em direto no pavilhão com cronómetro e mapa 3×3 do guarda-redes", goal: "Marcar jogos 100% offline no telemóvel no pavilhão, ver o mapa 3×3 do guarda-redes ao intervalo e importar tudo para o vídeo com 1 clique.", steps: [
          "Abre <kbd>📱 Balneário ▾</kbd> → <kbd>⏱ Marcação em Direto (Telemóvel)</kbd> e lê o código QR (ou acede a <code>/live-tag</code>).",
          "No pavilhão tudo funciona <strong>offline</strong>: cronómetro (1.ª/2.ª parte), 9 botões rápidos e o separador <strong>🧤 Guarda-redes em Direto</strong> para o <strong>mapa 3×3 ao intervalo</strong>.",
          "Envia os lances por Wi-Fi diretamente para o PC ou partilha o ficheiro <code>.davidtags</code> por WhatsApp/AirDrop em <kbd>📥 Importar Marcações</kbd>.",
          "Define o <strong>início da 1.ª parte</strong> no vídeo (ou clica <kbd>⏱ Tempo atual do vídeo</kbd>) e prime <kbd>✅ Importar todas as cenas para o vídeo</kbd>.",
        ], tip: "Ideal ao intervalo: identifica as zonas de remate adversárias no telemóvel antes sequer de o vídeo chegar ao PC!", actionLabel: "Abrir Marcação em Direto" },
        t11: { badge: "📋 Treinador", title: "11. Clipe WhatsApp (< 12 MB), Deslize no Telemóvel e PWA Offline", time: "aprox. 2 min", imageAlt: "Vista de balneário para deslize no telemóvel e feedback WhatsApp", goal: "Partilhar vídeos curtos com cartões de título e câmara lenta via WhatsApp e instalar a app no ecrã inicial.", steps: [
          "Abre uma sessão em <kbd>📱 Balneário ▾</kbd> e expande a área de exportação.",
          "Escolhe <strong>💬 Vídeo WhatsApp (&lt; 12 MB)</strong> — o DAVID grava desenhos, cartões de título (2 s) e câmara lenta.",
          "Na vertical no telemóvel, desliza <strong>esquerda/direita</strong> no Balneário (<code>/session</code>) para mudar de lance.",
          "Com o pacote estático <strong>PWA Offline</strong> (<code>pwa-static/</code>), instala a ferramenta de marcação no ecrã inicial.",
        ], tip: "O deslize é desativado automaticamente quando a Caneta Tática está ativa ou há zoom.", actionLabel: "Abrir Balneário" },
        gk1: { badge: "🧤 Guarda-redes", title: "1. Registar lances de guarda-redes no mapa de remates 3×3", time: "aprox. 2 min", imageAlt: "Modo Treinador de Guarda-redes com mapa de remates 3×3", goal: "Registar defesas e golos sofridos com canto, zona de remate e resultado em segundos.", steps: [
          "Muda para o modo focado <strong>🧤 Treinador de Guarda-redes</strong>.",
          "No separador <strong>⚡ Marcar</strong>, clica na <strong>zona 3×3 da baliza</strong> (SE–ID), posição de remate (PE–7m) e resultado.",
          "Usa a câmara lenta (<kbd>0.25×</kbd> / <kbd>0.5×</kbd>) e fotograma a fotograma (<kbd>←</kbd>/<kbd>→</kbd>).",
        ], tip: "Neste modo, jogadas e sistemas defensivos ficam ocultos automaticamente!", actionLabel: "Abrir Modo GR" },
        gk2: { badge: "🧤 Guarda-redes", title: "2. Avaliar eficácia do guarda-redes e adversários", time: "aprox. 2 min", goal: "Identificar zonas fortes e cantos preferidos num jogo ou em toda a época.", steps: [
          "Abre <kbd>📊 Estatísticas da Época</kbd> na barra superior.",
          "Seleciona os jogos (ou filtra por etiqueta) e abre o separador <strong>Mapa de remates 3×3</strong>.",
          "Agrupa os remates mais perigosos no <kbd>📱 Balneário ▾</kbd> como briefing rápido de GR para o iPad.",
        ], tip: "Combina posição de remate (ex.: ponta vs. lateral) com os cantos 3×3 para treino específico de GR.", actionLabel: "Abrir Mapa de Remates" },
        ig1: { badge: "📱 Instagram", title: "1. Criar modelo reutilizável do clube (9:16 / 4:5)", time: "aprox. 2 min", imageAlt: "Estúdio Instagram Reels com pré-visualização 9:16", goal: "Configurar uma vez o visual do clube e reutilizá-lo em cada dia de jogo.", steps: [
          "Ativa o modo dedicado <strong>📱 Instagram / Promo</strong>.",
          "Define formato (<strong>9:16 Reel/Story</strong> ou <strong>4:5 Feed</strong>), estilo, cores e título.",
          "Guarda o modelo como predefinição (★) para ficar pronto no próximo jogo.",
        ], tip: "Mais tarde podes adicionar logótipo, intro e música quando quiseres.", actionLabel: "Abrir Estúdio Instagram" },
        ig2: { badge: "📱 Instagram", title: "2. Exportar reel de destaques com recorte de foco", time: "aprox. 2 min", goal: "Transformar vídeo horizontal num Reel 9:16 nítido para Instagram/TikTok.", steps: [
          "No modo <strong>📱 Instagram</strong>, filtra os melhores lances em <strong>🎞 Clipes</strong> (ex.: <em>Destaque</em>).",
          "Expande <kbd>🎨 Desenhar e Foco</kbd> e escolhe <kbd>✂ Recorte</kbd> (ou <kbd>🔍 Zoom→Crop</kbd>) para manter a ação centrada.",
          "Exporta via <kbd>⬇ Exportar</kbd> como <strong>MP4 único</strong> ou <strong>ZIP de clipes individuais</strong>.",
        ], tip: "As exportações herdam automaticamente as tuas predefinições de ⚙ Definições → Balneário e Exp.", actionLabel: "Abrir Exportação" },
        st1: { badge: "📊 Estatísticas", title: "1. Comparar estatísticas da época e evolução", time: "aprox. 2 min", imageAlt: "Estatísticas da época com tendências", goal: "Ver ao longo de vários jogos onde cada jogador ou a equipa evoluem.", steps: [
          "Abre <kbd>📊 Estatísticas da Época</kbd> na barra superior.",
          "Escolhe os jogos — ou usa etiquetas de 1 clique para analisar toda a época.",
          "Explora <strong>Resumo</strong> (tendências), <strong>Jogadores</strong>, <strong>Mapa de remates 3×3</strong>, <strong>Adversários</strong> e CSV.",
        ], tip: "Ideal para imprimir e usar no planeamento de treino ou reuniões com jogadores e pais.", actionLabel: "Abrir Estatísticas" },
        st2: { badge: "📊 Estatísticas", title: "2. Análise Com/Sem Jogador (On/Off)", time: "aprox. 2 min", goal: "Medir se a equipa joga melhor com determinado jogador em campo.", steps: [
          "Expande a barra <kbd>🏃 Em campo</kbd> por baixo do vídeo.",
          "Clica no nome do jogador nas substituições (1 clique marca o instante exato).",
          "Abre <kbd>📊 Estatísticas da Época</kbd> → <strong>Com/Sem</strong> para ver a comparação automática.",
        ], tip: "Quanto mais consistente fores nas substituições, mais fiável fica a análise On/Off.", actionLabel: "Abrir Em Campo" },
        p1: { badge: "⭐ Pais / Jogador", title: "1. Todos os lances do meu filho num vídeo", time: "aprox. 3 min", goal: "Marcar, destacar e guardar apenas os lances de um jogador sem menus complexos.", steps: [
          "Ativa o modo <strong>⭐ Pais / Jogador Individual</strong> e escolhe o jogador em foco.",
          "Marca cada boa ação com <kbd>★ Marcar lance</kbd> (ou tecla <kbd>C</kbd>).",
          "Opcionalmente destaca com <kbd>◎ Spotlight</kbd> ou <kbd>✂ Recorte</kbd> e exporta via <kbd>⬇ Exportar</kbd>.",
        ], tip: "Todos os painéis de estatísticas e adversário ficam ocultos no modo Pais.", actionLabel: "Abrir Modo Pais" },
        p2: { badge: "⭐ Pais / Jogador", title: "2. Acompanhar jogador em várias equipas", time: "aprox. 2 min", goal: "Reunir jogos do clube e da seleção numa só curva da época.", steps: [
          "Abre <kbd>👥 Equipa e Plantel</kbd> e associa o jogador a outras equipas pelo ícone de equipa.",
          "Clica em <kbd>🌍 Época em todas as equipas</kbd> no modo Pais (ou no nome do jogador nas estatísticas).",
        ], tip: "Mesmo com número de camisola diferente na seleção, todos os lances ficam ligados!", actionLabel: "Abrir Stats Multi-Equipa" },
        p1: { badge: "📂 Pilar 1: Projetos", title: "Usar projetos com nome e retoma automática", time: "aprox. 1 min", goal: "Retomar análises interrompidas exatamente no ponto onde paraste.", steps: [
          "No <strong>Pilar 1</strong> do ecrã inicial clica em <kbd>+ Projeto</kbd> (ex.: 'Adversário: Clube X').",
          "Escolhe tipo, nome do clube, escalão e associa um ou mais vídeos.",
          "O DAVID guarda automaticamente o último vídeo, o minuto exato e a tua nota. Com <kbd>▶ Continuar</kbd> voltas logo ao trabalho.",
        ], tip: "Todos os clips criados ou chamados pelo índice ficam agrupados em 'Clips do projeto'.", actionLabel: "Ir para o ecrã inicial" },
        p2: { badge: "📥 Pilar 2: Preparação", title: "Indexar vários vídeos durante a noite (sem clips a mais)", time: "aprox. 2 min", goal: "Deixar o portátil trabalhar de noite e obter lances da camisola #8, #5 ou adversário em menos de 0,2 s.", steps: [
          "Abre a <strong>Bancada</strong> (Pilar 2 do ecrã inicial ou <kbd>⚡ Análise ▾ → 📥 Preparação de Vídeos</kbd>).",
          "Escolhe <kbd>⚡ Vários vídeos do PC</kbd>, marca Própria equipa, Adversário e árbitro na pré-visualização e seleciona o âmbito (ex.: Índice completo).",
          "Clica em <kbd>🌙 Iniciar pela noite</kbd>. Mais tarde usa <kbd>⚡ Index</kbd> no painel de clips para obter apenas o que precisas.",
        ], tip: "Com 'Manter PC ligado' o Windows não adormece; ao pausar o progresso fica guardado.", actionLabel: "Abrir Bancada" },
        p3: { badge: "👤 Pilar 3: Caixa", title: "Esclarecer jogadores duvidosos (guardar adversários, ocultar árbitros)", time: "aprox. 2 min", goal: "Resolver camisolas em aberto de vários vídeos com atalhos simples.", steps: [
          "Abre a <strong>Caixa de Jogadores</strong> no ecrã inicial ou em <kbd>⚡ Análise ▾ → 👤 Caixa de Jogadores</kbd>.",
          "Filtra por vídeo, número de camisola ou resolve grupos inteiros pela cor.",
          "Usa as teclas: <kbd>1–3</kbd> própria equipa · <kbd>N</kbd> novo jogador · <kbd>G</kbd> guardar adversário · <kbd>S</kbd> ocultar árbitro/treinador/público.",
        ], tip: "Os adversários marcados com G permanecem no índice para scouting futuro.", actionLabel: "Abrir Caixa" },
        sc1: { badge: "🎬 Showcase do jogador", title: "1. Vídeo de candidatura em 10 minutos (atalho com modelo)", time: "aprox. 10 min", goal: "Criar um vídeo de scouting pronto para um só jogador, sem conhecimentos prévios.", steps: [
          "Abre o estúdio no ecrã inicial (<strong>🎬 Showcase do jogador</strong>) ou em <kbd>👥 Equipa ▾ → ⭐ Showcase do jogador</kbd>. Os restantes menus ficam ocultos.",
          "Escolhe o jogador (ou <kbd>+ Novo jogador</kbd>) e preenche brevemente a <strong>ficha do jogador</strong> (fotografia opcional – caso contrário o DAVID usa uma imagem do melhor lance).",
          "No passo <strong>2. Lances</strong> clica em <kbd>⭐ Escolher os melhores lances automaticamente</kbd> (8, 12, 15 ou 20 lances).",
          "No passo <strong>3. Design</strong> escolhe um dos 6 modelos em 1 clique e exporta no passo <strong>5. Criar vídeo</strong>.",
        ], tip: "A renderização corre em segundo plano – podes continuar a usar o DAVID ou fechar o estúdio.", actionLabel: "Abrir Showcase" },
        sc2: { badge: "🎬 Showcase do jogador", title: "2. Reunir lances de vários jogos e equipas (camisola diferente)", time: "aprox. 5 min", goal: "Juntar ações do clube e da seleção regional num único vídeo de destaques.", steps: [
          "No passo <strong>1. Jogador e ficha</strong> escolhe o jogador (as associações a outras equipas entram automaticamente).",
          "No passo <strong>2. Lances</strong> escolhe um vídeo em baixo (ou <kbd>📂 Novo vídeo do computador</kbd>) e clica em <kbd>▶ Começar a marcar</kbd>: teclas <kbd>T</kbd> Golo, <kbd>A</kbd> Assistência, <kbd>1</kbd> 1x1, <kbd>B</kbd> Interceção, <kbd>P</kbd> Defesa, <kbd>S</kbd> Grande ação.",
          "Em alternativa, indica o <strong>número neste jogo</strong> e clica em <kbd>🔍 Iniciar procura</kbd> – o DAVID procura só este jogador em segundo plano.",
          "Ordena por <strong>Melhores primeiro</strong>, <strong>Cronológico</strong> ou arrastando.",
        ], tip: "Etiquetas negativas (ex.: remate falhado, falta) ficam fora da seleção automática.", actionLabel: "Ir para Lances" },
        sc3: { badge: "🎬 Showcase do jogador", title: "3. Destaque em 1 clique e efeitos (zoom, rodar, leque, câmara lenta)", time: "aprox. 3 min", goal: "Os treinadores identificam logo o jogador e cada lance ganha dinamismo.", steps: [
          "Num lance, clica em <kbd>✨ Efeitos</kbd>.",
          "Clica uma vez diretamente no jogador na imagem – o <strong>destaque</strong> congela brevemente o vídeo (0 / 0,5 / 0,8 / 1,2 s) e coloca um círculo.",
          "Escolhe câmara (<strong>aproximar/afastar, aproximar do jogador</strong>), início/fim (<strong>entrar/sair a rodar, abrir/fechar em leque, deslizar</strong>), <strong>câmara lenta</strong> (0,75× / 0,5× / 0,25×) e <strong>repetição</strong> (1× / 2× dos últimos 3 s).",
        ], tip: "Usa «Aplicar estes efeitos a todos os lances» para poupar tempo – destaque e legenda mantêm-se por lance.", actionLabel: "Abrir Efeitos" },
        sc4: { badge: "🎬 Showcase do jogador", title: "4. Design próprio: cores do clube, emblema, moldura e fundo", time: "aprox. 2 min", goal: "Visual consistente do clube com pré-visualização imediata em 16:9 e 9:16.", steps: [
          "Começa no passo <strong>3. Design</strong> com um dos 6 modelos (Broadcast Dourado, Cores do clube, Scout Branco, Arena Neon, Capa de revista, Minimal Pro).",
          "Ajusta cores (<kbd>🎨 Usar cores do clube</kbd>), <strong>moldura</strong> (sem, fina, grossa, arredondada, cantos, polaroid), <strong>fundo</strong> (imagem própria ou vídeo desfocado) e <strong>emblema do clube (PNG)</strong>.",
          "Confirma à direita na <strong>pré-visualização</strong> em <strong>16:9</strong> e <strong>9:16</strong>.",
        ], tip: "O modelo «Scout Branco» é ideal e sóbrio para enviar por e-mail a treinadores e clubes.", actionLabel: "Abrir Design" },
        sc5: { badge: "🎬 Showcase do jogador", title: "5. Abertura, encerramento, código QR e privacidade (16:9 vs. 9:16)", time: "aprox. 2 min", goal: "Exportar ficha, números reais do DAVID e contacto em segurança.", steps: [
          "No passo <strong>4. Abertura e encerramento</strong> define disposição e duração (3–6 s / 4–8 s), os <strong>números reais do DAVID</strong> e o <strong>código QR</strong> (ligação ou e-mail).",
          "Estatísticas vazias ficam desativadas automaticamente – só entram dados reais do DAVID.",
          "No passo <strong>5. Criar vídeo</strong> escolhe o formato: <strong>16:9 (treinadores e clubes)</strong> inclui contacto e código QR; <strong>9:16 (redes sociais)</strong> oculta telefone e e-mail por defeito.",
        ], tip: "Nos jogadores jovens, mantém o telefone privado oculto no reel 9:16 para Instagram/TikTok!", actionLabel: "Abrir Abertura/Encerramento" },
        s1: { badge: "⚙️ Config. e Disco", title: "1. Assistente de 60 seg. e PC-Check automático", time: "aprox. 1 min", imageAlt: "Assistente de configuração de 60 segundos", goal: "Ajustar automaticamente o DAVID ao processador, RAM e espaço livre.", steps: [
          "Reinicia o assistente quando quiseres (ou abre <kbd>⚙ Definições → ⚡ IA e Desempenho</kbd>).",
          "Verifica os 4 cartões (CPU, RAM, disco livre e estado IA) — o DAVID escolhe logo o melhor nível.",
          "Se precisares, instala aqui a <strong>IA Fase B</strong> com 1 clique em segundo plano.",
        ], tip: "Sem placa gráfica, a Fase A funciona sempre de imediato; a Fase B corre apenas em CPU.", actionLabel: "Iniciar Assistente" },
        s2: { badge: "⚙️ Config. e Disco", title: "2. Arquivo de vídeos, cloud e poupar espaço", time: "aprox. 2 min", goal: "Mover vídeos grandes para arquivo e libertar espaço no portátil com 1 clique.", steps: [
          "Define a pasta de cloud/arquivo (Google Drive, OneDrive, SSD USB) em <kbd>⚙ Definições → 💾 Arquivo e Disco</kbd>.",
          "Abre <kbd>📦 Arquivo</kbd>, filtra por etiquetas e comprime vídeos antigos com <kbd>📦 Poupar espaço</kbd>.",
          "Limpa caches temporárias (proxies, exportações, miniaturas) em <kbd>⚙ Arquivo e Disco</kbd>.",
        ], tip: "Um ponto laranja no ícone ⚙ avisa-te assim que restem menos de 25 GB livres.", actionLabel: "Abrir Arquivo" },
        s3: { badge: "⚙️ Config. e Disco", title: "3. Doutor do Sistema, backups e Debug IA 1 Clique", time: "aprox. 1 min", imageAlt: "Janela Reportar Problema com pacote Debug IA 1 Clique", goal: "Detetar ficheiros residuais, proteger a base de dados e enviar diagnóstico IA anonimizado em 1 clique.", steps: [
          "Abre <kbd>⚙ Definições → 🛠 Sistema e Reparo</kbd>.",
          "Executa o <strong>🩺 Doutor do Sistema</strong> e clica em <kbd>🔧 Reparar automaticamente</kbd> se houver avisos.",
          "Verifica os <strong>backups diários (7 dias)</strong>.",
          "Clica em <kbd>🐞 Reportar problema</kbd> para gerar um <strong>pacote Debug IA pronto a corrigir</strong> (Copiar, ZIP, E-mail ou GitHub Issue).",
        ], tip: "Vídeos, nomes de jogadores, PINs e caminhos do PC são anonimizados automaticamente no pacote debug!", actionLabel: "Abrir Sistema e Reparo" },
        s4: { badge: "⚙️ Config. e Disco", title: "4. Envio de vídeo do telemóvel sem cabos por código QR", time: "aprox. 1 min", imageAlt: "Envio de vídeo do telemóvel por código QR sem cabos", goal: "Receber vídeos de jogo de iPhone ou Android via Wi-Fi diretamente no DAVID — sem cabo USB nem iTunes.", steps: [
          "Abre <kbd>📱 Balneário ▾</kbd> → <kbd>📲 Vídeo do Telemóvel (QR)</kbd> (ou o botão no ecrã inicial).",
          "Confirma a faixa verde de <strong>Modo Wi-Fi</strong> e lê o <strong>código QR</strong> com a câmara do telemóvel.",
          "Escolhe o vídeo no telemóvel e acompanha a barra em tempo real até <strong>✅ Vídeo recebido</strong>.",
        ], tip: "Se o Wi-Fi do pavilhão bloquear a rede, liga o PC e o telemóvel ao hotspot do telemóvel!", actionLabel: "Abrir Envio QR" },
      },
      az: {
        az1: ["Calibração do Campo (4 pts.)", "Corrige câmaras inclinadas para reconhecer jogadas com precisão.", "🎨 Desenhar e Foco → 📐 Campo (4 pts.)"],
        az2: ["Arquivo e Armazenamento", "Filtrar, comprimir e mover jogos para cloud/USB.", "Barra superior → 📦 Arquivo"],
        az3: ["Em campo (Stints)", "Substituições em 1 clique para estatística Com/Sem.", "Por baixo do vídeo → 🏃 Em campo"],
        az4: ["Convocatória e Números", "Números de camisola e convidados por jogo.", "👥 Equipa ▾ → 👕 Convocatória e Números"],
        az5: ["Análise Automática (2 fases)", "Início rápido sem IA + análise profunda em segundo plano.", "⚡ Análise ▾ → ⚡ Análise Automática"],
        az6: ["Backup Automático (7 dias)", "Cópias diárias seguras + restauro em 1 clique.", "⚙ Definições → 🛠 Sistema e Reparo"],
        az7: ["PC-Check Automático", "Verifica CPU, RAM, disco e FFmpeg e otimiza.", "⚙ Definições → ⚡ IA e Desempenho"],
        az8: ["Auto-Spotlight", "Segue jogadores detetados com círculo luminoso.", "🎨 Desenhar e Foco → ✨ Auto-Spotlight"],
        az9: ["Modo TV / Projetor", "Vídeo em ecrã inteiro sem botões + ponto laser.", "Balneário no tablet → 📺 TV"],
        az10: ["Limpar cache", "Liberta espaço temporário (proxies, exportações, miniaturas).", "⚙ Definições → 💾 Arquivo e Disco"],
        az11: [".davidpack (Balneário offline)", "Pacote leve 720p para pavilhões sem Wi-Fi.", "📱 Balneário ▾ → Área de exportação"],
        az12: [".davidteam (Pacote Equipa)", "Partilha plantel, jogadas e etiquetas por email.", "⚙ Definições → 👤 Perfil e Início"],
        az13: ["Pacote Diagnóstico (.zip)", "Logs anonimizados para suporte rápido.", "⚙ Definições → 🛠 Sistema e Reparo"],
        az14: ["Assistente (60 seg.)", "Primeira configuração guiada: PC-Check, equipa e disco.", "⚙ Definições → 🛠 Sistema e Reparo"],
        az15: ["Fotograma a fotograma (← / →)", "Avanço/recuo exato para passos e análise defensiva.", "Controlos abaixo do vídeo (⏮ / ⏭)"],
        az16: ["Modo Pais / Jogador", "Oculta tudo exceto o jogador selecionado.", "Ecrã inicial / botão de modo"],
        az17: ["Exportar (MP4 / ZIP)", "Guardar clipes juntos ou separados com desenhos.", "Barra superior → ⬇ Exportar"],
        az18: ["Recorte de foco (✂ Recorte)", "Enquadramento por clipe para detalhe ou Reels 9:16.", "🎨 Desenhar e Foco → ✂ Recorte"],
        az19: ["Pausa de imagem (Freeze)", "Congela o fotograma (ex.: 2,5 s) para explicar.", "🎨 Desenhar e Foco → Pausa"],
        az20: ["Playbook adversário", "Jogadas e sinais de preparação do adversário.", "👥 Equipa ▾ → Jogadas → 🎯 Adversário"],
        az21: ["Painel Scouting Adversário", "Notas, pontos fortes e jogadores-chave por jogo.", "🔧 Vista ▾ → Scouting do Adversário"],
        az22: ["Estúdio Instagram Reels", "Modelos 9:16 / 4:5 reutilizáveis do clube.", "Botão de modo → Instagram / Promo"],
        az23: ["Sessão Balneário (Direto / QR)", "Mostrar lances sem exportar via QR no iPad/Android.", "Barra superior → 📱 Balneário ▾"],
        az24: ["IA Fase B (YOLO + OCR)", "Tracking de jogadores e leitura de camisolas em CPU.", "⚙ Definições → ⚡ IA e Desempenho"],
        az25: ["Etiquetas (★)", "Filtros rápidos para vídeos, arquivo e época.", "⚙ Definições → 👤 Perfil e Início"],
        az26: ["LAN automática (iPad/Android)", "Disponibiliza o DAVID na rede Wi-Fi local.", "⚙ Definições → 📱 Balneário e Exp."],
        az27: ["Estado de Aprendizagem", "Mostra regras OCR, tempos e padrões aprendidos.", "⚡ Análise ▾ → 🧠 Aprendizagem"],
        az28: ["Repetir (Loop)", "Repete o clipe ativo em ciclo (tecla L).", "Controlos → 🔁 Repetir"],
        az29: ["Estatística Com/Sem (On/Off)", "Compara eficácia com e sem determinado jogador.", "📊 Estatísticas da Época → Com/Sem"],
        az30: ["Poupar espaço (Comprimir)", "Reduz vídeos grandes em 1 clique.", "📦 Arquivo → 📦 Poupar espaço"],
        az31: ["Código QR para Tablet", "Ligação direta para balneário ou .davidpack.", "📱 Balneário ▾ → 📱 Tablet e Wi-Fi"],
        az32: ["Estatísticas da Época e CSV", "Tendências multi-jogo e exportação CSV.", "⚡ Análise ▾ → 📊 Estatísticas da Época"],
        az33: ["Análise em direto (1–9)", "Uma tecla cria logo o clipe correspondente.", "Barra lateral → ⚡ Marcar"],
        az34: ["Jogadas (sem IA)", "Jogadas próprias e deteção da preparação.", "👥 Equipa ▾ → Jogadas"],
        az35: ["Doutor do Sistema e Reparo", "Verifica BD, ficheiros de 0 bytes/temp e limpa.", "⚙ Definições → 🛠 Sistema e Reparo"],
        az36: ["Equipa e Plantel", "Equipas, cores de camisola e criação em lote.", "Barra superior → 👥 Equipa ▾"],
        az37: ["Modo Treinador de Guarda-redes", "Foco em defesas, mapa de remates 3×3 e eficácia do GR.", "Botão de modo → Guarda-redes"],
        az38: ["Associação Rápida (GIF 6 img.)", "Associação veloz com caixa vermelha e 3 sugestões.", "Aviso sobre o vídeo (após análise)"],
        az39: ["Mapa de remates (3×3)", "Regista canto (SE–ID) e posição (PE–7m) em 2 cliques.", "Separador ⚡ Marcar / 🔧 Vista ▾"],
        az40: ["Câmara lenta (0.25× – 2.0×)", "Velocidades graduais para análise técnica.", "Controlos abaixo do vídeo"],
        az41: ["Marcação em Direto (/live-tag e .davidtags)", "Marcar 100% offline no pavilhão com o telemóvel e importar com 1 clique.", "📱 Balneário ▾ → ⏱ Marcação em Direto"],
        az42: ["Mapa de Calor GR ao Vivo (Intervalo 3×3)", "Mapa 3×3 instantâneo das zonas de remate adversárias antes do vídeo.", "⏱ Marcação em Direto → Guarda-redes"],
        az43: ["Envio de Vídeo do Telemóvel (QR)", "Receber vídeos de iPhone/Android via Wi-Fi sem cabo USB.", "📱 Balneário ▾ → 📲 Vídeo do Telemóvel (QR)"],
        az44: ["Clipe Feedback WhatsApp (< 12 MB)", "MP4 compacto com cartões de título, desenhos e câmara lenta.", "📱 Balneário ▾ → Área de exportação"],
        az45: ["PWA Offline (pwa-static/ / Ecrã inicial)", "App web instalável para telemóvel e tablet — funciona em modo avião.", "📱 Balneário ▾ → ⏱ Marcação em Direto"],
        az46: ["Reportar Problema (Pacote Debug IA)", "Relatório anonimizado em 1 clique (Copiar, ZIP, E-mail, GitHub Issue).", "❓ Ajuda / ⚙ Sistema → 🐞 Reportar problema"],
        az47: ["Showcase do jogador (Scouting)", "Estúdio em 5 passos, sem distrações, para vídeo de candidatura.", "Ecrã inicial / 👥 Equipa ▾ → ⭐ Showcase do jogador"],
        az48: ["Destaque e efeitos do lance", "Círculo em 1 clique, zoom, rodar, leque, câmara lenta e repetição.", "Showcase → 2. Lances → ✨ Efeitos"],
        az49: ["Modelos de design Showcase (6 estilos)", "Broadcast Dourado, Cores do clube, Scout Branco, Arena Neon, Revista, Minimal Pro.", "Showcase → 3. Design"],
        az50: ["Abertura / encerramento e código QR", "Ficha, números reais do DAVID, contacto e código QR (16:9 / 9:16).", "Showcase → 4. Abertura e encerramento"],
      },
      trouble: {
        tr1: ["Botões, mapa de remates, jogadas ou Instagram desapareceram", "Um modo focado (ex.: Pais ou Guarda-redes) está a ocultar áreas.", "Clica em <strong>🔧 Vista ▾</strong> e volta a ativar os painéis — ou escolhe <strong>👁 Todas as Opções</strong>.", "Abrir menu Vista"],
        tr2: ["Engano ao clicar ou desenhar no editor", "Traço acidental ou início de clipe errado.", "Usa <strong>↩ Desfazer</strong> na barra de desenho. No tablet, a caneta tática nunca altera o PC!", "Mostrar desenhos"],
        tr3: ["Jogador errado na Associação Rápida", "Tecla 1–3 premida depressa demais.", "Abre o clipe em <strong>🎞 Clipes</strong>, corrige o jogador e guarda — a aprendizagem atualiza logo.", "Abrir Clipes"],
        tr4: ["Vídeo não arranca (“Offline ou movido”)", "Disco externo desligado, cloud sem ligação ou ficheiro movido.", "Abre <strong>📦 Arquivo</strong> e clica <strong>🔍 Procurar offline</strong> ou volta a ligar o ficheiro.", "Abrir Arquivo"],
        tr5: ["Disco cheio / ponto laranja no ícone ⚙", "Menos de 25 GB livres devido a vídeos ou caches.", "Limpa a cache em <strong>⚙ Arquivo e Disco</strong>, usa <strong>📦 Poupar espaço</strong> ou arquiva jogos.", "Abrir Disco"],
        tr6: ["Análise lenta ou portátil barulhento", "Carga elevada de CPU em 1080p num portátil modesto.", "Em <strong>⚙ IA e Desempenho</strong> clica em <strong>🔄 Otimizar PC</strong> ou escolhe o perfil <em>Poupança</em>.", "Abrir IA e Desempenho"],
        tr7: ["Porta 8765 ocupada / segunda janela", "Uma consola antiga do DAVID continua aberta.", "O DAVID muda automaticamente para <strong>8766–8780</strong>. Fecha janelas antigas para libertar 8765.", "Verificar Sistema"],
        tr8: ["IA Fase B não instala", "Sem internet ou erro de permissões (WinError 5).", "Usa o instalador de 1 clique em <strong>⚙ IA e Desempenho</strong> (<code>--user</code>) ou corre <code>install_ai_cpu.bat</code>.", "Ver estado IA"],
        tr9: ["iPad / Android não encontra o DAVID no Wi-Fi", "Sem modo LAN, firewall bloqueia 8765 ou Wi-Fi do pavilhão isola clientes.", "Inicia com <code>start_lan.bat</code> (ou ativa LAN automática em <strong>⚙ Balneário e Exp.</strong>). Em bloqueio, usa hotspot do telemóvel ou <code>.davidpack</code>!", "Abrir Tablet e Wi-Fi"],
        tr10: ["Vídeo com soluços em iPad antigo", "Vídeo 4K ou MKV sobrecarrega o tablet.", "Clica em <strong>⚡ Otimizar para tablet</strong> (720p/540p H.264) na sessão de balneário.", "Abrir Balneário"],
        tr11: ["Demasiados falsos positivos na Associação Rápida", "Oclusões curtas ou cores adversárias parecidas.", "Usa os botões em lote para <strong>ocorrências 1×</strong> e <strong>cor adversária</strong> e confirma a <strong>caixa vermelha</strong>.", "Abrir Associação Rápida"],
        tr12: ["Deteção confunde duas jogadas", "Câmara muito inclinada ou poucos exemplos guardados.", "Calibra uma vez os 4 cantos (<strong>📐 Campo</strong>) e marca erros com <strong>✕ Errado</strong>.", "Calibrar Campo"],
        tr13: ["Nome do ficheiro alterado automaticamente", "Caracteres especiais, comprimento ou nome reservado (CON, NUL).", "Proteção normal — o DAVID limpa nomes automaticamente para evitar falhas na exportação.", "Ver Exportações"],
        tr14: ["Nada acontece num duplo clique rápido", "Proteção contra cliques repetidos ou tecla presa.", "Aguarda 0,5 segundos e clica uma vez — evita clipes ou exportações duplicadas.", "Info Sistema"],
        tr15: ["Erro vermelho (ERR-XXXXXX) ou ficheiro corrompido", "Escrita interrompida, falha de energia ou cache corrompida.", "Corre o <strong>🩺 Doutor do Sistema</strong> → <strong>🔧 Reparar automaticamente</strong> em <strong>⚙ Sistema e Reparo</strong>.", "Abrir Doutor"],
        tr16: ["Erro desconhecido — preciso de ajuda", "Caso raro de formato de vídeo ou browser.", "Clica em <strong>🐞 Reportar problema</strong>: o DAVID gera um pacote Debug IA anonimizado para <strong>Copiar</strong>, <strong>ZIP</strong>, <strong>E-mail</strong> ou <strong>GitHub Issue</strong>.", "Reportar problema"],
        tr17: ["Envio QR do telemóvel não liga ou está lento", "Sem modo LAN, firewall bloqueia 8765, Wi-Fi fraco ou disco cheio (507).", "Verifica a faixa verde (inicia <code>start_lan.bat</code>), mantém ambos no mesmo Wi-Fi (ou hotspot do telemóvel) e garante espaço livre em disco.", "Abrir Envio QR"],
        tr18: ["Marcações (.davidtags) desfasadas no tempo", "O cronómetro do pavilhão começou antes ou depois do vídeo.", "Abre a importação, vai ao instante exato do <strong>início da 1.ª parte</strong> (ou 2.ª parte), clica <kbd>⏱ Tempo atual do vídeo</kbd> e importa de novo!", "Abrir Importação"],
        tr19: ["Showcase: lance ignorado na exportação", "O vídeo do jogo está numa unidade desligada ou foi movido.", "Vê o aviso 🔌 no passo <strong>2. Lances</strong>, volta a ligar o disco externo / nuvem ou remove o lance.", "Verificar lances"],
        tr20: ["Showcase: poucos lances para o meu jogador", "Ainda há poucos clipes marcados ou atribuídos a este jogador.", "Usa <strong>⚡ Marcar rapidamente</strong> no passo <strong>2. Lances</strong> (teclas T/A/1/B/P/S) ou clica em <strong>🔍 Iniciar procura</strong> com o número da camisola.", "Reunir mais lances"],
        tr21: ["Showcase: círculo de destaque fora do sítio", "O seguimento automático apontou brevemente para outro jogador.", "Abre <strong>✨ Efeitos</strong> nesse lance e clica uma vez diretamente no jogador correto na imagem parada.", "Abrir Efeitos"],
      },
    },

    "pt-BR": {
      ui: {
        guide_title_fallback: "Guia",
        guide_step_badge: "Passo {current} / {total}",
        guide_prev: "← Voltar",
        guide_show: "🎯 Mostrar",
        guide_next: "Avançar →",
        guide_done: "✓ Concluir",
        guide_help: "❓ Ajuda",
        guide_help_title: "Voltar à Central de Ajuda",
        guide_close_title: "Fechar guia (Esc)",
        guide_refocus_title: "Destacar novamente este local",
        guide_region_aria: "Guia interativo",
        guide_finished_toast: "Guia concluído! 🎉",
        guide_needs_video: "Carregue primeiro um vídeo de jogo — depois clique em “🎯 Mostrar”.",
        guide_open_error: "Não foi possível abrir esta área agora.",
        first_aid_prefix: "Ajuda Rápida:",
        preview_fallback: "Prévia",
        zoom_label: "🔍 Ampliar",
        zoom_title: "Ampliar imagem",
        step_click_title: "Clique: ir direto para este passo e destacar",
        show_me: "🎯 Mostrar",
        tip_label: "Dica:",
        start_guided: "▶ Iniciar guiado",
        start_guided_title: "Acompanhamento passo a passo dentro do DAVID",
        az_col_fn: "Função",
        az_col_desc: "Para que serve",
        az_col_where: "Onde encontrar",
        az_col_go: "Ir",
        cause_label: "Causa:",
        solution_label: "Solução:",
        search_placeholder: "🔍 Buscar tema, recurso ou problema (ex.: jogada, iPad, mapa de arremessos, backup)…",
        search_empty: "Nenhum guia encontrado para “{q}”. Tente ex. <em>jogada</em>, <em>iPad</em>, <em>arremesso</em>, <em>mapa de arremessos</em>, <em>backup</em> ou <em>Instagram</em>.",
        search_sec_uc: "Guias e Casos de Uso ({count})",
        search_sec_tr: "Ajuda Rápida e Soluções ({count})",
        search_sec_az: "Recursos A–Z ({count})",
        sh_col_key: "Tecla",
        sh_col_fn: "Função",
        turbo_title: "⚡ Associação Rápida (números de camisa desconhecidos)",
        learn_title: "🧠 Como o DAVID 1.0 melhora automaticamente",
      },
      cats: {
        all: "Todos ({count})",
        trainer: "📋 Treinador ({count})",
        goalkeeper: "🧤 Goleiro ({count})",
        instagram: "📱 Instagram ({count})",
        stats: "📊 Estatísticas ({count})",
        parent: "⭐ Pais ({count})",
        showcase: "⭐ Showcase do jogador ({count})",
        storage: "⚙️ Config. e Disco ({count})",
        az: "🔤 A–Z ({count})",
        trouble: "🚑 Ajuda Rápida ({count})",
        shortcuts: "⌨ Atalhos",
      },
      shortcuts: [
        ["<kbd>Espaço</kbd>", "Reproduzir / Pausa"],
        ["<kbd>,</kbd> / <kbd>.</kbd> ou <kbd>←</kbd> / <kbd>→</kbd>", "Voltar / avançar 1 quadro"],
        ["<kbd>Shift</kbd> + <kbd>←</kbd> / <kbd>→</kbd>", "Voltar / avançar 5 segundos"],
        ["<kbd>I</kbd> / <kbd>O</kbd>", "Definir ponto In / Out do clipe"],
        ["<kbd>C</kbd>", "Criar clipe com margem aprendida"],
        ["<kbd>1</kbd> – <kbd>9</kbd>", "Criar clipe de análise ao vivo no modo ativo"],
        ["<kbd>L</kbd>", "Ativar/desativar repetição do clipe"],
        ["<kbd>Esc</kbd>", "Ativar seleção / fechar janela ou guia"],
      ],
      turbo: [
        ["<kbd>1</kbd> / <kbd>2</kbd> / <kbd>3</kbd>", "Aplicar 1ª, 2ª ou 3ª sugestão do elenco e aprender"],
        ["<kbd>G</kbd> ou <kbd>Del</kbd>", "Adversário / Ignorar"],
        ["<kbd>S</kbd> ou <kbd>→</kbd>", "Pular candidato"],
        ["<kbd>←</kbd>", "Candidato anterior"],
        ["<kbd>V</kbd>", "Ir direto para este minuto no vídeo"],
      ],
      learning: [
        "<strong>Duração dos clipes:</strong> Ao ajustar um clipe na linha do tempo, o DAVID aprende sua margem ideal antes/depois.",
        "<strong>Padrões de jogadas (sem IA):</strong> Cada clipe vinculado treina a detecção da preparação e da jogada completa (incluindo troca de lado no 2º tempo).",
        "<strong>Correções de adversário:</strong> Clicar em <kbd>✕ Errado</kbd> memoriza a correção apenas para esse adversário.",
        "<strong>OCR e cores (Etapa B):</strong> Confirmar ou corrigir um clipe de IA ensina números de camisa e cores para os próximos jogos.",
      ],
      uc: {
        t1: { badge: "📋 Treinador", title: "1. Carregar e preparar um novo vídeo de jogo", time: "aprox. 1 min", imageAlt: "Tela inicial com seleção de vídeo e etiquetas", goal: "Carregar um vídeo de handebol sem duplicar espaço em disco e adicionar etiquetas e data.", steps: [
          "Abra a tela inicial e escolha seu modo se necessário (<kbd>Trocar modo ▾</kbd>).",
          "Clique em <kbd>📂 Adicionar vídeo</kbd> — a importação padrão (<strong>Abrir direto do PC</strong>, 0 MB) começa na hora.",
          "Confira as etiquetas de 1 clique, o adversário e a <strong>data do jogo</strong> detectada automaticamente.",
          "Inicie a análise clicando em <kbd>Iniciar análise →</kbd>.",
        ], tip: "Configure etiquetas padrão (★) e modo de importação em ⚙ Configurações → Perfil e Início.", actionLabel: "Abrir tela inicial" },
        t2: { badge: "📋 Treinador", title: "2. Análise automática de vídeo (2 etapas e Turbo-GIF)", time: "2–15 min", imageAlt: "Diálogo de Análise Automática em 1 clique", goal: "Detectar apitos, comemorações, pausas e trajetórias automaticamente — rápido sem GPU.", steps: [
          "Carregue primeiro o vídeo de jogo na tela inicial.",
          "<em>Opcional para câmeras inclinadas:</em> Abra <kbd>📐 Quadra (4 pts.)</kbd> e clique nos 4 cantos da meia-quadra.",
          "Abra <kbd>⚡ Análise Automática</kbd> e inicie com 1 clique (<kbd>⚡ Iniciar análise</kbd>). O início rápido traz marcadores logo; a análise profunda roda em segundo plano.",
          "Quando surgirem novos números de camisa, abra a <strong>Associação Rápida</strong> (GIF de 6 quadros com <strong>caixa vermelha</strong>) e vincule com <kbd>1–3</kbd> ou <kbd>G</kbd>.",
        ], tip: "Desempenho, FPS na CPU e instalação da Etapa B ficam em ⚙ Configurações → IA e Desempenho.", actionLabel: "Abrir Análise Automática" },
        t3: { badge: "📋 Treinador", title: "3. Associação Rápida (GIF de 6 quadros e caixa vermelha)", time: "aprox. 2 min", imageAlt: "Associação rápida com GIF de 6 quadros e caixa vermelha", goal: "Confirmar números de camisa desconhecidos em segundos após a análise profunda.", steps: [
          "Abra o aviso <strong>novos jogadores detectados</strong> acima do vídeo.",
          "Observe a <strong>caixa vermelha + ponto</strong> no GIF animado de 6 quadros — marca exatamente o jogador.",
          "Use as <strong>3 sugestões principais</strong> (teclas <kbd>1</kbd>, <kbd>2</kbd>, <kbd>3</kbd>) ou <kbd>G</kbd> para ignorar — o DAVID aprende na hora!",
        ], tip: "Os botões em lote limpam ocorrências 1× e cores adversárias em um único clique.", actionLabel: "Abrir Associação Rápida" },
        t4: { badge: "📋 Treinador", title: "4. Gerenciar equipe, elenco e números do jogo", time: "aprox. 2 min", goal: "Manter o elenco fixo e ajustar trocas de camisa ou convidados na súmula.", steps: [
          "Abra <kbd>👥 Equipe ▾</kbd> → <kbd>Equipe e Elenco</kbd> e configure nome, clube e cores.",
          "Adicione jogadores um a um ou cole uma lista inteira em <kbd>📋 Adicionar vários</kbd>.",
          "Altere números e convidados para cada jogo em <kbd>👕 Escalação e Números</kbd>.",
        ], tip: "A IA sempre prioriza os números definidos na escalação do jogo!", actionLabel: "Abrir Equipe e Elenco" },
        t5: { badge: "📋 Treinador", title: "5. Jogadas e playbook adversário (sem IA)", time: "aprox. 3 min", goal: "Organizar jogadas próprias e adversárias e detectar sinais de preparação cedo.", steps: [
          "Abra <kbd>👥 Equipe e Elenco</kbd> → aba <strong>Jogadas</strong> (<kbd>🏠 Próprias</kbd> ou <kbd>🎯 Playbook adversário</kbd>).",
          "Informe nome, categoria e <strong>⚡ Sinal de preparação</strong> (ex.: <em>“PE entra, Central sinaliza”</em>). Edite com <kbd>✎</kbd>.",
          "Na aba <strong>🎞 Clipes</strong>, selecione um clipe e use <kbd>🔍 Detectar preparação</kbd> ou <kbd>🎯 Detectar jogada</kbd>.",
          "Confirme com <kbd>✓ Aceitar</kbd> ou corrija com <kbd>✕ Errado</kbd> — correções adversárias ficam separadas!",
        ], tip: "Com apenas 2–3 exemplos por jogada o DAVID aprende o padrão — mesmo após troca de lado no 2º tempo!", actionLabel: "Abrir Jogadas" },
        t6: { badge: "📋 Treinador", title: "6. Desenhos táticos, spotlight, pausa e recorte de foco", time: "aprox. 2 min", imageAlt: "Editor principal com desenhos táticos e linha do tempo", goal: "Desenhar deslocamentos, linhas de passe e quadro congelado para a preleção.", steps: [
          "Selecione o clipe desejado na aba <strong>🎞 Clipes</strong> (ou na linha do tempo).",
          "Expanda <kbd>🎨 Desenhar e Foco</kbd> abaixo do vídeo.",
          "Escolha <kbd>➔ Seta</kbd>, <kbd>⇢ Passe</kbd>, <kbd>◯ Círculo</kbd>, <kbd>◎ Spotlight</kbd> ou <kbd>✂ Recorte</kbd> e defina opcionalmente <strong>Pausa</strong> (ex.: <code>2.5 s</code>).",
          "Exporte via <kbd>⬇ Exportar</kbd> como MP4 ou apresente ao vivo em <kbd>📱 Vestiário ▾</kbd>!",
        ], tip: "Com ✨ Auto-Spotlight você transforma uma trajetória detectada em um foco em movimento.", actionLabel: "Abrir Desenhos" },
        t7: { badge: "📋 Treinador", title: "7. Sessão de Vestiário ao vivo por QR no iPad / Android", time: "aprox. 2 min", imageAlt: "Vestiário com código QR", goal: "Mostrar lances preparados no vestiário sem esperar por exportações.", steps: [
          "Abra <kbd>📱 Vestiário ▾</kbd> → <kbd>➕ Nova Sessão</kbd>, defina nome, lances e notas curtas.",
          "Clique em <kbd>Salvar e Abrir ao vivo</kbd> ou <kbd>⚡ Otimizar para tablet</kbd> para iPads antigos.",
          "Vá para <strong>📱 Tablet e Wi-Fi</strong> e escaneie o código QR com a câmera do iPad/Android.",
        ], tip: "Para acesso Wi-Fi inicie com start_lan.bat ou ative LAN automática em ⚙ Configurações → Vestiário e Exp.", actionLabel: "Abrir Vestiário" },
        t8: { badge: "📋 Treinador", title: "8. Pacote offline (.davidpack) e modo TV / Projetor", time: "aprox. 2 min", imageAlt: "Tela de vestiário no iPad em modo paisagem", goal: "Levar sessões para jogos fora sem Wi-Fi nem notebook e desenhar com o dedo.", steps: [
          "No Vestiário, abra a sessão em <strong>➕ Nova / Editar</strong> e expanda a área de exportação.",
          "Dê um <strong>nome claro ao arquivo</strong> (ex.: <em>Intervalo_Final</em>) e clique <kbd>⬇ Criar exportação</kbd> (`.davidpack`).",
          "Encontre todos os pacotes em <strong>📦 Exp. Offline</strong> (baixar ou copiar para a nuvem).",
        ], tip: "No tablet, a Caneta Tática fica apenas na RAM — sua análise no PC nunca é alterada!", actionLabel: "Abrir Exp. Offline" },
        t9: { badge: "📋 Treinador", title: "9. Compartilhar configuração (.davidteam) com assistentes", time: "aprox. 1 min", imageAlt: "Configurações centrais com pacote .davidteam", goal: "Compartilhar elenco, jogadas, cores e etiquetas em 10 segundos por e-mail.", steps: [
          "Abra <kbd>⚙ Configurações</kbd> → <strong>👤 Perfil e Início</strong> (ou o botão na janela Equipe).",
          "Em <strong>Pacote de Equipe (.davidteam)</strong> escolha os itens e clique <kbd>📤 Salvar pacote</kbd> (sem vídeos, caminhos nem PINs!).",
          "O assistente importa o arquivo no assistente de 60 seg. (Passo 2) ou aqui sem duplicados.",
        ], tip: "O botão “✉ Rascunho de e-mail” gera na hora o texto pronto para enviar ao seu assistente.", actionLabel: "Abrir Perfil e Pacote" },
        t10: { badge: "📋 Treinador", title: "10. Marcação ao Vivo (/live-tag), Mapa GOL 3×3 no Intervalo e Import .davidtags", time: "aprox. 2 min", imageAlt: "Marcação ao vivo no ginásio com cronômetro e mapa 3×3 do goleiro", goal: "Marcar partidas 100% offline no celular no ginásio, ver o mapa 3×3 do goleiro no intervalo e importar tudo para o vídeo com 1 clique.", steps: [
          "Abra <kbd>📱 Vestiário ▾</kbd> → <kbd>⏱ Marcação ao Vivo (Celular)</kbd> e escaneie o QR code (ou acesse <code>/live-tag</code>).",
          "No ginásio tudo funciona <strong>offline</strong>: cronômetro (1º/2º tempo), 9 botões rápidos e a aba <strong>🧤 Goleiro ao Vivo</strong> para o <strong>mapa 3×3 no intervalo</strong>.",
          "Envie os lances por Wi-Fi direto para o PC ou compartilhe o arquivo <code>.davidtags</code> por WhatsApp/AirDrop em <kbd>📥 Importar Marcações</kbd>.",
          "Informe o <strong>início do 1º tempo</strong> no vídeo (ou clique <kbd>⏱ Tempo atual do vídeo</kbd>) e pressione <kbd>✅ Importar todas as cenas para o vídeo</kbd>.",
        ], tip: "Perfeito no intervalo: veja as zonas de arremesso adversárias no celular antes mesmo do vídeo chegar ao PC!", actionLabel: "Abrir Marcação ao Vivo" },
        t11: { badge: "📋 Treinador", title: "11. Clipe WhatsApp (< 12 MB), Deslize no Celular e PWA Offline", time: "aprox. 2 min", imageAlt: "Tela de vestiário para deslize no celular e feedback WhatsApp", goal: "Compartilhar vídeos curtos com cartões de título e câmera lenta pelo WhatsApp e instalar o app na tela inicial.", steps: [
          "Abra uma sessão em <kbd>📱 Vestiário ▾</kbd> e expanda a área de exportação.",
          "Escolha <strong>💬 Clipe WhatsApp (&lt; 12 MB)</strong> — o DAVID grava desenhos, cartões de título (2 s) e câmera lenta.",
          "Na vertical no celular, deslize <strong>esquerda/direita</strong> no Vestiário (<code>/session</code>) para trocar de lance.",
          "Com o pacote estático <strong>PWA Offline</strong> (<code>pwa-static/</code>), instale a ferramenta de marcação na tela inicial.",
        ], tip: "O deslize é desativado automaticamente quando a Caneta Tática está ativa ou com zoom.", actionLabel: "Abrir Vestiário" },
        gk1: { badge: "🧤 Goleiro", title: "1. Registrar lances de goleiro no mapa de arremessos 3×3", time: "aprox. 2 min", imageAlt: "Modo Treinador de Goleiros com mapa de arremessos 3×3", goal: "Registrar defesas e gols sofridos com canto, posição do arremesso e resultado em segundos.", steps: [
          "Mude para o modo focado <strong>🧤 Treinador de Goleiros</strong>.",
          "Na aba <strong>⚡ Marcar</strong>, clique na <strong>zona 3×3 do gol</strong> (SE–ID), posição do arremesso (PE–7m) e resultado.",
          "Use câmera lenta (<kbd>0.25×</kbd> / <kbd>0.5×</kbd>) e quadro a quadro (<kbd>←</kbd>/<kbd>→</kbd>).",
        ], tip: "Neste modo, jogadas e sistemas defensivos ficam ocultos automaticamente!", actionLabel: "Abrir Modo Goleiro" },
        gk2: { badge: "🧤 Goleiro", title: "2. Avaliar aproveitamento do goleiro e adversários", time: "aprox. 2 min", goal: "Identificar pontos fortes e cantos preferidos em um jogo ou em toda a temporada.", steps: [
          "Abra <kbd>📊 Estatísticas da Temporada</kbd> na barra superior.",
          "Selecione os jogos (ou filtre por etiqueta) e abra a aba <strong>Mapa de arremessos 3×3</strong>.",
          "Agrupe os arremessos mais perigosos no <kbd>📱 Vestiário ▾</kbd> como briefing rápido do goleiro para o iPad.",
        ], tip: "Combine posição de arremesso (ex.: ponta vs. armador) com os cantos 3×3 para treino específico de goleiro.", actionLabel: "Abrir Mapa de Arremessos" },
        ig1: { badge: "📱 Instagram", title: "1. Criar modelo reutilizável do clube (9:16 / 4:5)", time: "aprox. 2 min", imageAlt: "Estúdio Instagram Reels com prévia 9:16", goal: "Configurar uma vez o visual do clube e reutilizá-lo em cada dia de jogo.", steps: [
          "Ative o modo dedicado <strong>📱 Instagram / Promo</strong>.",
          "Defina formato (<strong>9:16 Reel/Story</strong> ou <strong>4:5 Feed</strong>), estilo, cores e título.",
          "Salve o modelo como padrão (★) para ficar pronto no próximo jogo.",
        ], tip: "Depois você pode adicionar logo, vinheta e música quando quiser.", actionLabel: "Abrir Estúdio Instagram" },
        ig2: { badge: "📱 Instagram", title: "2. Exportar reel de destaques com recorte de foco", time: "aprox. 2 min", goal: "Transformar vídeo horizontal em um Reel 9:16 nítido para Instagram/TikTok.", steps: [
          "No modo <strong>📱 Instagram</strong>, filtre os melhores lances em <strong>🎞 Clipes</strong> (ex.: <em>Destaque</em>).",
          "Expanda <kbd>🎨 Desenhar e Foco</kbd> e escolha <kbd>✂ Recorte</kbd> (ou <kbd>🔍 Zoom→Crop</kbd>) para manter a ação centralizada.",
          "Exporte via <kbd>⬇ Exportar</kbd> como <strong>MP4 único</strong> ou <strong>ZIP de clipes individuais</strong>.",
        ], tip: "As exportações herdam automaticamente seus padrões de ⚙ Configurações → Vestiário e Exp.", actionLabel: "Abrir Exportação" },
        st1: { badge: "📊 Estatísticas", title: "1. Comparar estatísticas da temporada e evolução", time: "aprox. 2 min", imageAlt: "Estatísticas da temporada com tendências", goal: "Acompanhar em vários jogos onde cada jogador ou a equipe evoluem.", steps: [
          "Abra <kbd>📊 Estatísticas da Temporada</kbd> na barra superior.",
          "Escolha os jogos — ou use etiquetas de 1 clique para analisar toda a temporada.",
          "Explore <strong>Resumo</strong> (tendências), <strong>Jogadores</strong>, <strong>Mapa de arremessos 3×3</strong>, <strong>Adversários</strong> e CSV.",
        ], tip: "Ideal para imprimir e usar no planejamento de treino ou reuniões com atletas e pais.", actionLabel: "Abrir Estatísticas" },
        st2: { badge: "📊 Estatísticas", title: "2. Análise Com/Sem Jogador (On/Off)", time: "aprox. 2 min", goal: "Medir se a equipe joga melhor com determinado jogador em quadra.", steps: [
          "Expanda a barra <kbd>🏃 Em quadra</kbd> abaixo do vídeo.",
          "Clique no nome do jogador nas substituições (1 clique marca o instante exato).",
          "Abra <kbd>📊 Estatísticas da Temporada</kbd> → <strong>Com/Sem</strong> para ver a comparação automática.",
        ], tip: "Quanto mais consistente for o registro das substituições, mais precisa fica a análise On/Off.", actionLabel: "Abrir Em Quadra" },
        p1: { badge: "⭐ Pais / Jogador", title: "1. Todos os lances do meu filho em um vídeo", time: "aprox. 3 min", goal: "Marcar, destacar e salvar apenas os lances de um jogador sem menus complexos.", steps: [
          "Ative o modo <strong>⭐ Pais / Jogador Individual</strong> e escolha o jogador em foco.",
          "Marque cada boa ação com <kbd>★ Marcar lance</kbd> (ou tecla <kbd>C</kbd>).",
          "Opcionalmente destaque com <kbd>◎ Spotlight</kbd> ou <kbd>✂ Recorte</kbd> e exporte via <kbd>⬇ Exportar</kbd>.",
        ], tip: "Todos os painéis de estatísticas e adversário ficam ocultos no modo Pais.", actionLabel: "Abrir Modo Pais" },
        p2: { badge: "⭐ Pais / Jogador", title: "2. Acompanhar jogador em várias equipes", time: "aprox. 2 min", goal: "Reunir jogos do clube e da seleção em uma só curva da temporada.", steps: [
          "Abra <kbd>👥 Equipe e Elenco</kbd> e vincule o jogador a outras equipes pelo ícone de equipe.",
          "Clique em <kbd>🌍 Temporada em todas as equipes</kbd> no modo Pais (ou no nome do jogador nas estatísticas).",
        ], tip: "Mesmo com número de camisa diferente na seleção, todos os lances ficam conectados!", actionLabel: "Abrir Stats Multi-Equipe" },
        p1: { badge: "📂 Pilar 1: Projetos", title: "Usar projetos com nome e retomada automática", time: "aprox. 1 min", goal: "Retomar análises interrompidas exatamente onde você parou.", steps: [
          "No <strong>Pilar 1</strong> da tela inicial clique em <kbd>+ Projeto</kbd> (ex.: 'Adversário: Clube X').",
          "Escolha tipo, nome do clube, categoria e associe um ou mais vídeos.",
          "O DAVID salva automaticamente o último vídeo, o minuto exato e sua nota. Com <kbd>▶ Continuar</kbd> você volta direto ao trabalho.",
        ], tip: "Todos os clipes criados ou chamados pelo índice ficam agrupados em 'Clipes do projeto'.", actionLabel: "Ir para a tela inicial" },
        p2: { badge: "📥 Pilar 2: Preparação", title: "Indexar vários vídeos durante a noite (sem excesso de clipes)", time: "aprox. 2 min", goal: "Deixar o notebook trabalhar à noite e puxar lances da camisa #8, #5 ou adversário em menos de 0,2 s.", steps: [
          "Abra a <strong>Bancada</strong> (Pilar 2 da tela inicial ou <kbd>⚡ Análise ▾ → 📥 Preparação de Vídeos</kbd>).",
          "Escolha <kbd>⚡ Vários vídeos do PC</kbd>, marque Própria equipe, Adversário e árbitro na prévia e selecione o escopo (ex.: Índice completo).",
          "Clique em <kbd>🌙 Iniciar pela noite</kbd>. Depois use <kbd>⚡ Index</kbd> no painel de clipes para buscar apenas o que precisa.",
        ], tip: "Com 'Manter PC ligado' o Windows não hiberna; ao pausar o progresso fica salvo.", actionLabel: "Abrir Bancada" },
        p3: { badge: "👤 Pilar 3: Caixa", title: "Esclarecer jogadores duvidosos (manter adversários, ocultar árbitros)", time: "aprox. 2 min", goal: "Resolver camisas em aberto de vários vídeos com atalhos simples.", steps: [
          "Abra a <strong>Caixa de Jogadores</strong> na tela inicial ou em <kbd>⚡ Análise ▾ → 👤 Caixa de Jogadores</kbd>.",
          "Filtre por vídeo, número da camisa ou resolva grupos inteiros pela cor.",
          "Use as teclas: <kbd>1–3</kbd> própria equipe · <kbd>N</kbd> novo jogador · <kbd>G</kbd> manter adversário · <kbd>S</kbd> ocultar árbitro/técnico/torcida.",
        ], tip: "Os adversários marcados com G permanecem no índice para scouting futuro.", actionLabel: "Abrir Caixa" },
        sc1: { badge: "🎬 Showcase do jogador", title: "1. Vídeo de apresentação em 10 minutos (atalho com modelo)", time: "aprox. 10 min", goal: "Criar um vídeo de scouting pronto para um só jogador, sem precisar de experiência.", steps: [
          "Abra o estúdio na tela inicial (<strong>🎬 Showcase do jogador</strong>) ou em <kbd>👥 Time ▾ → ⭐ Showcase do jogador</kbd>. Os demais menus ficam ocultos.",
          "Escolha o jogador (ou <kbd>+ Novo jogador</kbd>) e preencha rapidamente a <strong>ficha do jogador</strong> (foto opcional – senão o DAVID usa uma imagem do melhor lance).",
          "Na etapa <strong>2. Lances</strong> clique em <kbd>⭐ Escolher os melhores lances automaticamente</kbd> (8, 12, 15 ou 20 lances).",
          "Na etapa <strong>3. Design</strong> escolha um dos 6 modelos com 1 clique e exporte na etapa <strong>5. Criar vídeo</strong>.",
        ], tip: "A renderização roda em segundo plano – você pode continuar usando o DAVID ou fechar o estúdio.", actionLabel: "Abrir Showcase" },
        sc2: { badge: "🎬 Showcase do jogador", title: "2. Reunir lances de vários jogos e times (camisa diferente)", time: "aprox. 5 min", goal: "Juntar jogadas do clube e da seleção estadual em um único vídeo de destaques.", steps: [
          "Na etapa <strong>1. Jogador e ficha</strong> escolha o jogador (os vínculos com outros times entram automaticamente).",
          "Na etapa <strong>2. Lances</strong> escolha um vídeo abaixo (ou <kbd>📂 Novo vídeo do computador</kbd>) e clique em <kbd>▶ Começar a marcar</kbd>: teclas <kbd>T</kbd> Gol, <kbd>A</kbd> Assistência, <kbd>1</kbd> 1x1, <kbd>B</kbd> Roubo de bola, <kbd>P</kbd> Defesa, <kbd>S</kbd> Grande jogada.",
          "Ou informe o <strong>número neste jogo</strong> e clique em <kbd>🔍 Iniciar busca</kbd> – o DAVID busca só esse jogador em segundo plano.",
          "Ordene por <strong>Melhores primeiro</strong>, <strong>Cronológico</strong> ou arrastando.",
        ], tip: "Tags negativas (ex.: erro de arremesso, falta) ficam fora da seleção automática.", actionLabel: "Ir para Lances" },
        sc3: { badge: "🎬 Showcase do jogador", title: "3. Destaque em 1 clique e efeitos (zoom, girar, leque, câmera lenta)", time: "aprox. 3 min", goal: "Técnicos identificam o jogador na hora e cada lance fica mais dinâmico.", steps: [
          "Em um lance, clique em <kbd>✨ Efeitos</kbd>.",
          "Clique uma vez diretamente no jogador na imagem – o <strong>destaque</strong> congela rapidamente o vídeo (0 / 0,5 / 0,8 / 1,2 s) e coloca um círculo.",
          "Escolha câmera (<strong>aproximar/afastar, aproximar do jogador</strong>), início/fim (<strong>entrar/sair girando, abrir/fechar em leque, deslizar</strong>), <strong>câmera lenta</strong> (0,75× / 0,5× / 0,25×) e <strong>replay</strong> (1× / 2× dos últimos 3 s).",
        ], tip: "Use «Aplicar estes efeitos a todos os lances» para ganhar tempo – destaque e legenda ficam por lance.", actionLabel: "Abrir Efeitos" },
        sc4: { badge: "🎬 Showcase do jogador", title: "4. Design próprio: cores do clube, escudo, moldura e fundo", time: "aprox. 2 min", goal: "Visual consistente do clube com prévia em tempo real em 16:9 e 9:16.", steps: [
          "Comece na etapa <strong>3. Design</strong> com um dos 6 modelos (Broadcast Dourado, Cores do clube, Scout Branco, Arena Neon, Capa de revista, Minimal Pro).",
          "Ajuste cores (<kbd>🎨 Usar cores do clube</kbd>), <strong>moldura</strong> (sem, fina, grossa, arredondada, cantos, polaroid), <strong>fundo</strong> (imagem própria ou vídeo desfocado) e <strong>escudo do clube (PNG)</strong>.",
          "Confira à direita na <strong>prévia</strong> em <strong>16:9</strong> e <strong>9:16</strong>.",
        ], tip: "O modelo «Scout Branco» é limpo e sério para enviar por e-mail a técnicos e clubes.", actionLabel: "Abrir Design" },
        sc5: { badge: "🎬 Showcase do jogador", title: "5. Abertura, encerramento, QR code e privacidade (16:9 vs. 9:16)", time: "aprox. 2 min", goal: "Exportar ficha, números reais do DAVID e contato com segurança.", steps: [
          "Na etapa <strong>4. Abertura e encerramento</strong> defina layout e duração (3–6 s / 4–8 s), os <strong>números reais do DAVID</strong> e o <strong>QR code</strong> (link ou e-mail).",
          "Estatísticas vazias ficam desativadas automaticamente – só entram dados reais do DAVID.",
          "Na etapa <strong>5. Criar vídeo</strong> escolha o formato: <strong>16:9 (técnicos e clubes)</strong> inclui contato e QR code; <strong>9:16 (redes sociais)</strong> oculta telefone e e-mail por padrão.",
        ], tip: "Para atletas de base, mantenha o telefone particular oculto no reel 9:16 para Instagram/TikTok!", actionLabel: "Abrir Abertura/Encerramento" },
        s1: { badge: "⚙️ Config. e Disco", title: "1. Assistente de 60 seg. e PC-Check automático", time: "aprox. 1 min", imageAlt: "Assistente de configuração de 60 segundos", goal: "Ajustar automaticamente o DAVID ao processador, RAM e espaço livre.", steps: [
          "Reinicie o assistente quando quiser (ou abra <kbd>⚙ Configurações → ⚡ IA e Desempenho</kbd>).",
          "Confira os 4 cartões (CPU, RAM, disco livre e status IA) — o DAVID escolhe logo o melhor nível.",
          "Se precisar, instale aqui a <strong>IA Etapa B</strong> com 1 clique em segundo plano.",
        ], tip: "Sem placa de vídeo, a Etapa A roda sempre na hora; a Etapa B roda apenas na CPU.", actionLabel: "Iniciar Assistente" },
        s2: { badge: "⚙️ Config. e Disco", title: "2. Arquivo de vídeos, nuvem e economizar espaço", time: "aprox. 2 min", goal: "Mover vídeos grandes para arquivo e liberar espaço no notebook com 1 clique.", steps: [
          "Defina a pasta de nuvem/arquivo (Google Drive, OneDrive, SSD USB) em <kbd>⚙ Configurações → 💾 Arquivo e Disco</kbd>.",
          "Abra <kbd>📦 Arquivo</kbd>, filtre por etiquetas e comprima vídeos antigos com <kbd>📦 Economizar espaço</kbd>.",
          "Limpe caches temporários (proxies, exportações, miniaturas) em <kbd>⚙ Arquivo e Disco</kbd>.",
        ], tip: "Um ponto laranja no ícone ⚙ avisa você assim que restarem menos de 25 GB livres.", actionLabel: "Abrir Arquivo" },
        s3: { badge: "⚙️ Config. e Disco", title: "3. Doutor do Sistema, backups e Debug IA 1 Clique", time: "aprox. 1 min", imageAlt: "Janela Reportar Problema com pacote Debug IA 1 Clique", goal: "Detectar arquivos residuais, proteger o banco de dados e enviar diagnóstico IA anonimizado com 1 clique.", steps: [
          "Abra <kbd>⚙ Configurações → 🛠 Sistema e Reparo</kbd>.",
          "Execute o <strong>🩺 Doutor do Sistema</strong> e clique em <kbd>🔧 Reparar automaticamente</kbd> se houver avisos.",
          "Confira os <strong>backups diários (7 dias)</strong>.",
          "Clique em <kbd>🐞 Reportar problema</kbd> para gerar um <strong>pacote Debug IA pronto para correção</strong> (Copiar, ZIP, E-mail ou GitHub Issue).",
        ], tip: "Vídeos, nomes de jogadores, PINs e caminhos do PC são anonimizados automaticamente no pacote debug!", actionLabel: "Abrir Sistema e Reparo" },
        s4: { badge: "⚙️ Config. e Disco", title: "4. Envio de vídeo do celular sem cabos via QR code", time: "aprox. 1 min", imageAlt: "Envio de vídeo do celular por QR code sem cabos", goal: "Receber vídeos de jogo de iPhone ou Android pelo Wi-Fi direto no DAVID — sem cabo USB nem iTunes.", steps: [
          "Abra <kbd>📱 Vestiário ▾</kbd> → <kbd>📲 Vídeo do Celular (QR)</kbd> (ou o botão na tela inicial).",
          "Confira a faixa verde de <strong>Modo Wi-Fi</strong> e escaneie o <strong>QR code</strong> com a câmera do celular.",
          "Selecione o vídeo no celular e acompanhe o progresso ao vivo até <strong>✅ Vídeo recebido</strong>.",
        ], tip: "Se o Wi-Fi do ginásio bloquear dispositivos, conecte PC e celular ao roteador do celular!", actionLabel: "Abrir Envio QR" },
      },
      az: {
        az1: ["Calibração da Quadra (4 pts.)", "Corrige câmeras inclinadas para reconhecer jogadas com precisão.", "🎨 Desenhar e Foco → 📐 Quadra (4 pts.)"],
        az2: ["Arquivo e Armazenamento", "Filtrar, comprimir e mover jogos para nuvem/USB.", "Barra superior → 📦 Arquivo"],
        az3: ["Em quadra (Stints)", "Substituições em 1 clique para estatística Com/Sem.", "Abaixo do vídeo → 🏃 Em quadra"],
        az4: ["Escalação e Números", "Números de camisa e convidados por jogo.", "👥 Equipe ▾ → 👕 Escalação e Números"],
        az5: ["Análise Automática (2 etapas)", "Início rápido sem IA + análise profunda em segundo plano.", "⚡ Análise ▾ → ⚡ Análise Automática"],
        az6: ["Backup Automático (7 dias)", "Cópias diárias seguras + restauração em 1 clique.", "⚙ Configurações → 🛠 Sistema e Reparo"],
        az7: ["PC-Check Automático", "Verifica CPU, RAM, disco e FFmpeg e otimiza.", "⚙ Configurações → ⚡ IA e Desempenho"],
        az8: ["Auto-Spotlight", "Segue jogadores detectados com círculo luminoso.", "🎨 Desenhar e Foco → ✨ Auto-Spotlight"],
        az9: ["Modo TV / Projetor", "Vídeo em tela cheia sem botões + ponto laser.", "Vestiário no tablet → 📺 TV"],
        az10: ["Limpar cache", "Libera espaço temporário (proxies, exportações, miniaturas).", "⚙ Configurações → 💾 Arquivo e Disco"],
        az11: [".davidpack (Vestiário offline)", "Pacote leve 720p para ginásios sem Wi-Fi.", "📱 Vestiário ▾ → Área de exportação"],
        az12: [".davidteam (Pacote Equipe)", "Compartilha elenco, jogadas e etiquetas por e-mail.", "⚙ Configurações → 👤 Perfil e Início"],
        az13: ["Pacote Diagnóstico (.zip)", "Logs anonimizados para suporte rápido.", "⚙ Configurações → 🛠 Sistema e Reparo"],
        az14: ["Assistente (60 seg.)", "Primeira configuração guiada: PC-Check, equipe e disco.", "⚙ Configurações → 🛠 Sistema e Reparo"],
        az15: ["Quadro a quadro (← / →)", "Avanço/recuo exato para andada e análise defensiva.", "Controles abaixo do vídeo (⏮ / ⏭)"],
        az16: ["Modo Pais / Jogador", "Oculta tudo exceto o jogador selecionado.", "Tela inicial / botão de modo"],
        az17: ["Exportar (MP4 / ZIP)", "Salvar clipes juntos ou separados com desenhos.", "Barra superior → ⬇ Exportar"],
        az18: ["Recorte de foco (✂ Recorte)", "Enquadramento por clipe para detalhe ou Reels 9:16.", "🎨 Desenhar e Foco → ✂ Recorte"],
        az19: ["Quadro congelado (Freeze)", "Congela o quadro (ex.: 2,5 s) para explicar.", "🎨 Desenhar e Foco → Pausa"],
        az20: ["Playbook adversário", "Jogadas e sinais de preparação do adversário.", "👥 Equipe ▾ → Jogadas → 🎯 Adversário"],
        az21: ["Painel Scouting Adversário", "Notas, pontos fortes e jogadores-chave por jogo.", "🔧 Visualização ▾ → Scouting Adversário"],
        az22: ["Estúdio Instagram Reels", "Modelos 9:16 / 4:5 reutilizáveis do clube.", "Botão de modo → Instagram / Promo"],
        az23: ["Sessão Vestiário (Ao vivo / QR)", "Mostrar lances sem exportar via QR no iPad/Android.", "Barra superior → 📱 Vestiário ▾"],
        az24: ["IA Etapa B (YOLO + OCR)", "Tracking de jogadores e leitura de camisas na CPU.", "⚙ Configurações → ⚡ IA e Desempenho"],
        az25: ["Etiquetas (★)", "Filtros rápidos para vídeos, arquivo e temporada.", "⚙ Configurações → 👤 Perfil e Início"],
        az26: ["LAN automática (iPad/Android)", "Disponibiliza o DAVID na rede Wi-Fi local.", "⚙ Configurações → 📱 Vestiário e Exp."],
        az27: ["Status de Aprendizado", "Mostra regras OCR, tempos e padrões aprendidos.", "⚡ Análise ▾ → 🧠 Aprendizado"],
        az28: ["Repetir (Loop)", "Repete o clipe ativo em loop (tecla L).", "Controles → 🔁 Repetir"],
        az29: ["Estatística Com/Sem (On/Off)", "Compara aproveitamento com e sem determinado jogador.", "📊 Estatísticas da Temporada → Com/Sem"],
        az30: ["Economizar espaço (Comprimir)", "Reduz vídeos grandes em 1 clique.", "📦 Arquivo → 📦 Economizar espaço"],
        az31: ["Código QR para Tablet", "Link direto para vestiário ou .davidpack.", "📱 Vestiário ▾ → 📱 Tablet e Wi-Fi"],
        az32: ["Estatísticas da Temporada e CSV", "Tendências multi-jogo e exportação CSV.", "⚡ Análise ▾ → 📊 Estatísticas da Temporada"],
        az33: ["Análise ao vivo (1–9)", "Uma tecla cria logo o clipe correspondente.", "Barra lateral → ⚡ Marcar"],
        az34: ["Jogadas (sem IA)", "Jogadas próprias e detecção da preparação.", "👥 Equipe ▾ → Jogadas"],
        az35: ["Doutor do Sistema e Reparo", "Verifica BD, arquivos de 0 bytes/temp e limpa.", "⚙ Configurações → 🛠 Sistema e Reparo"],
        az36: ["Equipe e Elenco", "Equipes, cores de camisa e cadastro em lote.", "Barra superior → 👥 Equipe ▾"],
        az37: ["Modo Treinador de Goleiros", "Foco em defesas, mapa de arremessos 3×3 e aproveitamento do goleiro.", "Botão de modo → Goleiro"],
        az38: ["Associação Rápida (GIF 6 quad.)", "Associação rápida com caixa vermelha e 3 sugestões.", "Aviso sobre o vídeo (após análise)"],
        az39: ["Mapa de arremessos (3×3)", "Registra canto (SE–ID) e posição (PE–7m) em 2 cliques.", "Aba ⚡ Marcar / 🔧 Visualização ▾"],
        az40: ["Câmera lenta (0.25× – 2.0×)", "Velocidades graduais para análise técnica.", "Controles abaixo do vídeo"],
        az41: ["Marcação ao Vivo (/live-tag e .davidtags)", "Marcar 100% offline no ginásio pelo celular e importar com 1 clique.", "📱 Vestiário ▾ → ⏱ Marcação ao Vivo"],
        az42: ["Mapa de Calor GOL ao Vivo (Intervalo 3×3)", "Mapa 3×3 instantâneo das zonas de arremesso adversárias antes do vídeo.", "⏱ Marcação ao Vivo → Goleiro"],
        az43: ["Envio de Vídeo do Celular (QR)", "Receber vídeos de iPhone/Android pelo Wi-Fi sem cabo USB.", "📱 Vestiário ▾ → 📲 Vídeo do Celular (QR)"],
        az44: ["Clipe Feedback WhatsApp (< 12 MB)", "MP4 compacto com cartões de título, desenhos e câmera lenta.", "📱 Vestiário ▾ → Área de exportação"],
        az45: ["PWA Offline (pwa-static/ / Tela inicial)", "App web instalável para celular e tablet — funciona em modo avião.", "📱 Vestiário ▾ → ⏱ Marcação ao Vivo"],
        az46: ["Reportar Problema (Pacote Debug IA)", "Relatório anonimizado em 1 clique (Copiar, ZIP, E-mail, GitHub Issue).", "❓ Ajuda / ⚙ Sistema → 🐞 Reportar problema"],
        az47: ["Showcase do jogador (Scouting)", "Estúdio em 5 etapas, sem distrações, para vídeo de apresentação.", "Tela inicial / 👥 Time ▾ → ⭐ Showcase do jogador"],
        az48: ["Destaque e efeitos do lance", "Círculo em 1 clique, zoom, girar, leque, câmera lenta e replay.", "Showcase → 2. Lances → ✨ Efeitos"],
        az49: ["Modelos de design Showcase (6 estilos)", "Broadcast Dourado, Cores do clube, Scout Branco, Arena Neon, Revista, Minimal Pro.", "Showcase → 3. Design"],
        az50: ["Abertura / encerramento e QR code", "Ficha, números reais do DAVID, contato e QR code (16:9 / 9:16).", "Showcase → 4. Abertura e encerramento"],
      },
      trouble: {
        tr1: ["Botões, mapa de arremessos, jogadas ou Instagram sumiram", "Um modo focado (ex.: Pais ou Goleiro) está ocultando áreas.", "Clique em <strong>🔧 Visualização ▾</strong> e reative os painéis — ou escolha <strong>👁 Todas as Opções</strong>.", "Abrir menu Visualização"],
        tr2: ["Erro ao clicar ou desenhar no editor", "Traço acidental ou início de clipe errado.", "Use <strong>↩ Desfazer</strong> na barra de desenho. No tablet, a caneta tática nunca altera o PC!", "Mostrar desenhos"],
        tr3: ["Jogador errado na Associação Rápida", "Tecla 1–3 pressionada rápido demais.", "Abra o clipe em <strong>🎞 Clipes</strong>, corrija o jogador e salve — o aprendizado atualiza na hora.", "Abrir Clipes"],
        tr4: ["Vídeo não inicia (“Offline ou movido”)", "HD externo desconectado, nuvem sem conexão ou arquivo movido.", "Abra <strong>📦 Arquivo</strong> e clique <strong>🔍 Buscar offline</strong> ou vincule o arquivo novamente.", "Abrir Arquivo"],
        tr5: ["Disco cheio / ponto laranja no ícone ⚙", "Menos de 25 GB livres devido a vídeos ou caches.", "Limpe o cache em <strong>⚙ Arquivo e Disco</strong>, use <strong>📦 Economizar espaço</strong> ou arquive jogos.", "Abrir Disco"],
        tr6: ["Análise lenta ou notebook barulhento", "Alta carga de CPU em 1080p em um notebook modesto.", "Em <strong>⚙ IA e Desempenho</strong> clique em <strong>🔄 Otimizar PC</strong> ou escolha o perfil <em>Econômico</em>.", "Abrir IA e Desempenho"],
        tr7: ["Porta 8765 ocupada / segunda janela", "Uma janela antiga do DAVID continua aberta.", "O DAVID muda automaticamente para <strong>8766–8780</strong>. Feche janelas antigas para liberar 8765.", "Verificar Sistema"],
        tr8: ["IA Etapa B não instala", "Sem internet ou erro de permissão (WinError 5).", "Use o instalador de 1 clique em <strong>⚙ IA e Desempenho</strong> (<code>--user</code>) ou rode <code>install_ai_cpu.bat</code>.", "Ver status IA"],
        tr9: ["iPad / Android não encontra o DAVID no Wi-Fi", "Sem modo LAN, firewall bloqueia 8765 ou Wi-Fi do ginásio isola clientes.", "Inicie com <code>start_lan.bat</code> (ou ative LAN automática em <strong>⚙ Vestiário e Exp.</strong>). Se bloqueado, use roteador do celular ou <code>.davidpack</code>!", "Abrir Tablet e Wi-Fi"],
        tr10: ["Vídeo travando em iPad antigo", "Vídeo 4K ou MKV sobrecarrega o tablet.", "Clique em <strong>⚡ Otimizar para tablet</strong> (720p/540p H.264) na sessão de vestiário.", "Abrir Vestiário"],
        tr11: ["Muitos falsos positivos na Associação Rápida", "Oclusões curtas ou cores adversárias parecidas.", "Use os botões em lote para <strong>ocorrências 1×</strong> e <strong>cor adversária</strong> e confira a <strong>caixa vermelha</strong>.", "Abrir Associação Rápida"],
        tr12: ["Detecção confunde duas jogadas", "Câmera muito inclinada ou poucos exemplos salvos.", "Calibre uma vez os 4 cantos (<strong>📐 Quadra</strong>) e marque erros com <strong>✕ Errado</strong>.", "Calibrar Quadra"],
        tr13: ["Nome do arquivo alterado automaticamente", "Caracteres especiais, comprimento ou nome reservado (CON, NUL).", "Proteção normal — o DAVID limpa nomes automaticamente para evitar falhas na exportação.", "Ver Exportações"],
        tr14: ["Nada acontece em duplo clique rápido", "Proteção contra cliques repetidos ou tecla travada.", "Aguarde 0,5 segundos e clique uma vez — evita clipes ou exportações duplicadas.", "Info Sistema"],
        tr15: ["Erro vermelho (ERR-XXXXXX) ou arquivo corrompido", "Escrita interrompida, queda de energia ou cache corrompido.", "Execute o <strong>🩺 Doutor do Sistema</strong> → <strong>🔧 Reparar automaticamente</strong> em <strong>⚙ Sistema e Reparo</strong>.", "Abrir Doutor"],
        tr16: ["Erro desconhecido — preciso de ajuda", "Caso raro de formato de vídeo ou navegador.", "Clique em <strong>🐞 Reportar problema</strong>: o DAVID gera um pacote Debug IA anonimizado para <strong>Copiar</strong>, <strong>ZIP</strong>, <strong>E-mail</strong> ou <strong>GitHub Issue</strong>.", "Reportar problema"],
        tr17: ["Envio QR do celular não conecta ou está lento", "Sem modo LAN, firewall bloqueia 8765, Wi-Fi fraco ou disco cheio (507).", "Confira a faixa verde (inicie <code>start_lan.bat</code>), mantenha ambos no mesmo Wi-Fi (ou roteador do celular) e garanta espaço livre.", "Abrir Envio QR"],
        tr18: ["Marcações (.davidtags) fora de sincronia", "O cronômetro do ginásio começou antes ou depois do vídeo.", "Abra a importação, vá ao instante exato do <strong>início do 1º tempo</strong> (ou 2º tempo), clique <kbd>⏱ Tempo atual do vídeo</kbd> e importe novamente!", "Abrir Importação"],
        tr19: ["Showcase: lance ignorado na exportação", "O vídeo do jogo está em uma unidade desconectada ou foi movido.", "Veja o aviso 🔌 na etapa <strong>2. Lances</strong>, reconecte o HD externo / nuvem ou remova o lance.", "Verificar lances"],
        tr20: ["Showcase: poucos lances para o meu jogador", "Ainda há poucos clipes marcados ou atribuídos a esse jogador.", "Use <strong>⚡ Marcar rapidamente</strong> na etapa <strong>2. Lances</strong> (teclas T/A/1/B/P/S) ou clique em <strong>🔍 Iniciar busca</strong> com o número da camisa.", "Reunir mais lances"],
        tr21: ["Showcase: círculo de destaque fora do lugar", "O rastreamento automático apontou rapidamente para outro jogador.", "Abra <strong>✨ Efeitos</strong> nesse lance e clique uma vez diretamente no jogador correto na imagem congelada.", "Abrir Efeitos"],
      },
    },
  };

  // ---------------- Localized Data Builders ----------------
  function pack(lang) {
    return HELP_I18N[lang || getLang()] || HELP_I18N.de;
  }

  function ui(key, vars) {
    const p = pack();
    let s = p.ui[key] != null ? p.ui[key] : (HELP_I18N.de.ui[key] || key);
    if (vars) {
      s = String(s).replace(/\{(\w+)\}/g, (_, k) => (vars[k] != null ? String(vars[k]) : ""));
    }
    return s;
  }

  function getUseCases(lang) {
    const p = pack(lang);
    return BASE_USE_CASES.map((base) => {
      const loc = p.uc[base.id] || HELP_I18N.de.uc[base.id];
      return {
        id: base.id,
        cat: base.cat,
        badgeCls: base.badgeCls,
        image: base.image,
        action: base.action,
        badge: loc.badge,
        title: loc.title,
        time: loc.time,
        imageAlt: loc.imageAlt || loc.title,
        goal: loc.goal,
        tip: loc.tip,
        actionLabel: loc.actionLabel,
        steps: base.steps.map((sb, idx) => ({
          text: (loc.steps && loc.steps[idx]) || "",
          action: sb.action,
          target: sb.target,
          requiresVideo: Boolean(sb.requiresVideo),
        })),
      };
    });
  }

  function getAzFunctions(lang) {
    const activeLang = lang || getLang();
    const p = pack(activeLang);
    const list = BASE_AZ.map((base) => {
      const loc = p.az[base.id] || HELP_I18N.de.az[base.id];
      return {
        id: base.id,
        name: loc[0],
        desc: loc[1],
        where: loc[2],
        action: base.action,
        target: base.target,
        requiresVideo: Boolean(base.requiresVideo),
      };
    });
    // Sort alphabetically in the active language!
    list.sort((a, b) => a.name.localeCompare(b.name, activeLang, { sensitivity: "base" }));
    return list;
  }

  function getTroubleshooting(lang) {
    const p = pack(lang);
    return BASE_TROUBLE.map((base) => {
      const loc = p.trouble[base.id] || HELP_I18N.de.trouble[base.id];
      return {
        id: base.id,
        problem: loc[0],
        cause: loc[1],
        solution: loc[2],
        actionLabel: loc[3],
        action: base.action,
        target: base.target,
        requiresVideo: Boolean(base.requiresVideo),
      };
    });
  }

  function getCategories() {
    const ucs = getUseCases();
    const az = getAzFunctions();
    const tr = getTroubleshooting();
    const p = pack();
    const count = (cat) => ucs.filter((u) => u.cat === cat).length;
    const fmt = (tpl, n) => String(tpl || "").replace("{count}", String(n));
    return [
      { id: "all", label: fmt(p.cats.all, ucs.length) },
      { id: "trainer", label: fmt(p.cats.trainer, count("trainer")) },
      { id: "goalkeeper", label: fmt(p.cats.goalkeeper, count("goalkeeper")) },
      { id: "instagram", label: fmt(p.cats.instagram, count("instagram")) },
      { id: "stats", label: fmt(p.cats.stats, count("stats")) },
      { id: "parent", label: fmt(p.cats.parent, count("parent")) },
      { id: "showcase", label: fmt(p.cats.showcase, count("showcase")) },
      { id: "storage", label: fmt(p.cats.storage, count("storage")) },
      { id: "az", label: fmt(p.cats.az, az.length) },
      { id: "trouble", label: fmt(p.cats.trouble, tr.length) },
      { id: "shortcuts", label: p.cats.shortcuts },
    ];
  }

  function applyStaticChrome() {
    const inp = document.getElementById("helpSearchInput");
    if (inp) inp.placeholder = ui("search_placeholder");

    const bar = document.getElementById("guidedTourBar");
    if (bar) bar.setAttribute("aria-label", ui("guide_region_aria"));

    const btnPrev = document.getElementById("btnGuidePrev");
    if (btnPrev) btnPrev.textContent = ui("guide_prev");
    const btnRefocus = document.getElementById("btnGuideRefocus");
    if (btnRefocus) {
      btnRefocus.textContent = ui("guide_show");
      btnRefocus.title = ui("guide_refocus_title");
    }
    const btnBackHelp = document.getElementById("btnGuideBackHelp");
    if (btnBackHelp) {
      btnBackHelp.textContent = ui("guide_help");
      btnBackHelp.title = ui("guide_help_title");
    }
    const btnClose = document.getElementById("btnGuideClose");
    if (btnClose) btnClose.title = ui("guide_close_title");
  }

  // ---------------- Interactive Highlight & Guided Tour Engine ----------------
  function clearHighlight() {
    clearTimeout(highlightTimer);
    clearTimeout(retryTimer);
    highlightTimer = null;
    retryTimer = null;
    document.querySelectorAll(".david-guide-highlight").forEach((el) => {
      el.classList.remove("david-guide-highlight");
    });
  }

  function findFirstVisibleTarget(selectorList) {
    if (!selectorList) return null;
    const parts = String(selectorList).split(",").map((s) => s.trim()).filter(Boolean);
    for (const sel of parts) {
      try {
        const els = document.querySelectorAll(sel);
        for (const el of els) {
          if (el.offsetParent !== null || el.getClientRects().length > 0) {
            return el;
          }
        }
      } catch (_e) {
        // Ignore invalid selector
      }
    }
    return null;
  }

  function applyHighlight(selectorList) {
    clearHighlight();
    if (!selectorList) return false;
    const attempt = () => {
      const target = findFirstVisibleTarget(selectorList);
      if (!target) return false;
      target.classList.add("david-guide-highlight");
      try {
        target.scrollIntoView({ behavior: "smooth", block: "center", inline: "nearest" });
      } catch (_e) {
        // Ignore
      }
      return true;
    };
    if (!attempt()) {
      retryTimer = setTimeout(() => {
        attempt();
      }, 420);
      return false;
    }
    return true;
  }

  function resolveGuideSource(source) {
    if (!source) return null;
    if (source.kind === "uc") {
      const uc = getUseCases().find((u) => u.id === source.id);
      if (uc) return { title: uc.title, steps: uc.steps };
    } else if (source.kind === "az") {
      const item = getAzFunctions().find((a) => a.id === source.id);
      if (item) {
        return {
          title: item.name,
          steps: [{
            text: `<strong>${esc(item.name)}:</strong> ${esc(item.desc)} <span class="muted">(${esc(item.where)})</span>`,
            action: item.action,
            target: item.target,
            requiresVideo: item.requiresVideo,
          }],
        };
      }
    } else if (source.kind === "trouble") {
      const t = getTroubleshooting().find((x) => x.id === source.id);
      if (t) {
        return {
          title: `${ui("first_aid_prefix")} ${t.problem}`,
          steps: [{ text: t.solution, action: t.action, target: t.target, requiresVideo: t.requiresVideo }],
        };
      }
    }
    return null;
  }

  function renderGuideBar(statusNote = "", statusKind = "") {
    const bar = document.getElementById("guidedTourBar");
    if (!bar || !guideState) return;
    applyStaticChrome();

    const step = guideState.steps[guideState.index];
    const total = guideState.steps.length;
    const badge = document.getElementById("guideStepBadge");
    const titleEl = document.getElementById("guideUseCaseTitle");
    const textEl = document.getElementById("guideStepText");
    const noteEl = document.getElementById("guideStatusNote");
    const btnPrev = document.getElementById("btnGuidePrev");
    const btnNext = document.getElementById("btnGuideNext");

    if (statusKind) guideState.statusKind = statusKind;
    else if (statusNote === "") guideState.statusKind = "";

    const effectiveNote = statusKind === "needsVideo"
      ? ui("guide_needs_video")
      : (statusKind === "error" ? ui("guide_open_error") : statusNote);

    if (badge) badge.textContent = ui("guide_step_badge", { current: guideState.index + 1, total });
    if (titleEl) titleEl.textContent = guideState.title || ui("guide_title_fallback");
    if (textEl) textEl.innerHTML = step?.text || "";
    if (noteEl) {
      if (effectiveNote) {
        noteEl.innerHTML = `<span>${esc(effectiveNote)}</span>`;
        noteEl.classList.remove("hidden");
      } else {
        noteEl.classList.add("hidden");
        noteEl.innerHTML = "";
      }
    }
    if (btnPrev) btnPrev.disabled = guideState.index <= 0;
    if (btnNext) {
      btnNext.textContent = guideState.index >= total - 1 ? ui("guide_done") : ui("guide_next");
    }
    bar.classList.remove("hidden");
  }

  async function goToStep(index) {
    if (!guideState || guideBusy) return;
    if (index < 0) index = 0;
    if (index >= guideState.steps.length) {
      stopGuide();
      ctx.toast?.(ui("guide_finished_toast"), "success");
      return;
    }
    guideBusy = true;
    guideState.index = index;
    const step = guideState.steps[index];
    clearHighlight();
    document.getElementById("helpModal")?.classList.add("hidden");
    renderGuideBar("", "");

    try {
      let result = { ok: true };
      if (step.action) {
        result = (await ctx.onAction?.(step.action)) || { ok: true };
      }
      if (result && result.needsVideo) {
        renderGuideBar("", "needsVideo");
        highlightTimer = setTimeout(() => applyHighlight("#btnAddVideoMenu"), 200);
      } else {
        const note = result?.info || "";
        if (note) renderGuideBar(note, "");
        highlightTimer = setTimeout(() => {
          applyHighlight(step.target);
        }, 200);
      }
    } catch (_err) {
      renderGuideBar("", "error");
    } finally {
      guideBusy = false;
    }
  }

  function startGuide(title, steps, startIndex = 0, source = null) {
    const normalized = (steps || []).map(stepObj).filter((s) => s.text);
    if (normalized.length === 0) return;
    guideState = {
      source,
      title: title || ui("guide_title_fallback"),
      steps: normalized,
      index: Math.max(0, Math.min(normalized.length - 1, startIndex)),
      statusKind: "",
      returnCategory: activeCategory,
      returnSearch: searchQuery,
    };
    goToStep(guideState.index);
  }

  function stopGuide() {
    clearHighlight();
    guideState = null;
    document.getElementById("guidedTourBar")?.classList.add("hidden");
  }

  function openImagePreview(src, caption) {
    const modal = document.getElementById("helpImgPreviewModal");
    const img = document.getElementById("helpImgPreviewEl");
    const cap = document.getElementById("helpImgPreviewCaption");
    if (!modal || !img) return;
    img.src = src;
    img.alt = caption || ui("preview_fallback");
    if (cap) cap.textContent = caption || ui("preview_fallback");
    modal.classList.remove("hidden");
  }

  // ---------------- Rendering ----------------
  function renderTabs() {
    const tabsEl = document.getElementById("helpCategoryTabs");
    if (!tabsEl) return;
    tabsEl.innerHTML = getCategories()
      .map(
        (c) => `<button type="button" class="sm ${activeCategory === c.id ? "active" : ""}" data-help-cat="${c.id}">${esc(c.label)}</button>`
      )
      .join("");
    tabsEl.querySelectorAll("[data-help-cat]").forEach((btn) => {
      btn.addEventListener("click", () => {
        activeCategory = btn.dataset.helpCat;
        renderTabs();
        renderContent();
      });
    });
  }

  function renderShortcutsHtml() {
    const p = pack();
    return `
      <div class="col" style="gap:12px">
        <table class="data-table">
          <thead><tr><th>${esc(ui("sh_col_key"))}</th><th>${esc(ui("sh_col_fn"))}</th></tr></thead>
          <tbody>
            ${p.shortcuts.map((row) => `<tr><td>${row[0]}</td><td>${row[1]}</td></tr>`).join("")}
          </tbody>
        </table>
        <div class="setup-box">
          <div style="font-weight:700;margin-bottom:6px">${esc(ui("turbo_title"))}</div>
          <table class="data-table">
            <thead><tr><th>${esc(ui("sh_col_key"))}</th><th>${esc(ui("sh_col_fn"))}</th></tr></thead>
            <tbody>
              ${p.turbo.map((row) => `<tr><td>${row[0]}</td><td>${row[1]}</td></tr>`).join("")}
            </tbody>
          </table>
        </div>
        <div class="setup-box">
          <div style="font-weight:700">${esc(ui("learn_title"))}</div>
          <ul class="help-steps" style="margin:4px 0 0;padding-left:18px">
            ${p.learning.map((line) => `<li>${line}</li>`).join("")}
          </ul>
        </div>
      </div>
    `;
  }

  function renderUseCaseCardsHtml(list) {
    return `
      <div class="help-grid">
        ${list
          .map((u) => {
            const thumb = u.image
              ? `<div class="help-thumb-wrap" data-help-img="${esc(IMG_BASE + u.image)}" data-help-img-cap="${esc(u.imageAlt || u.title)}" title="${esc(ui("zoom_title"))}">
                   <img class="help-thumb" src="${esc(IMG_BASE + u.image)}" alt="${esc(u.imageAlt || u.title)}" loading="lazy">
                   <span class="help-thumb-zoom">${esc(ui("zoom_label"))}</span>
                 </div>`
              : "";
            const stepsHtml = u.steps
              .map((raw, idx) => {
                const s = stepObj(raw);
                const interactive = Boolean(s.action);
                return `
                  <li class="help-step-item ${interactive ? "is-interactive" : ""}" ${interactive ? `data-guide-uc="${esc(u.id)}" data-guide-step="${idx}" title="${esc(ui("step_click_title"))}"` : ""}>
                    <span class="help-step-num">${idx + 1}</span>
                    <span class="help-step-body">${s.text}</span>
                    ${interactive ? `<button type="button" class="sm help-step-go" data-guide-uc="${esc(u.id)}" data-guide-step="${idx}">${esc(ui("show_me"))}</button>` : ""}
                  </li>
                `;
              })
              .join("");
            return `
              <div class="help-card">
                <div class="help-card-head">
                  <div class="row" style="gap:6px;flex-wrap:wrap">
                    <span class="badge ${esc(u.badgeCls)}" style="font-size:10px;padding:1px 7px">${esc(u.badge)}</span>
                    <span class="small muted">⏱ ${esc(u.time)}</span>
                  </div>
                  <div class="help-card-title">${esc(u.title)}</div>
                  <div class="small muted">${esc(u.goal)}</div>
                </div>
                ${thumb}
                <ol class="help-step-list">${stepsHtml}</ol>
                <div class="help-tip">💡 <strong>${esc(ui("tip_label"))}</strong> ${esc(u.tip)}</div>
                <div class="row" style="margin-top:auto;padding-top:4px;gap:6px">
                  <button type="button" class="sm" data-guide-uc="${esc(u.id)}" data-guide-step="0" style="flex:1" title="${esc(ui("start_guided_title"))}">${esc(ui("start_guided"))}</button>
                  <button type="button" class="sm primary" data-help-action="${esc(u.action)}" style="flex:1">${esc(u.actionLabel)} →</button>
                </div>
              </div>
            `;
          })
          .join("")}
      </div>
    `;
  }

  function renderAzTableHtml(list) {
    return `
      <table class="data-table help-az-table">
        <thead><tr><th>${esc(ui("az_col_fn"))}</th><th>${esc(ui("az_col_desc"))}</th><th>${esc(ui("az_col_where"))}</th><th style="width:120px">${esc(ui("az_col_go"))}</th></tr></thead>
        <tbody>
          ${list
            .map(
              (item) => `
            <tr>
              <td><strong>${esc(item.name)}</strong></td>
              <td class="small">${esc(item.desc)}</td>
              <td class="small muted">${esc(item.where)}</td>
              <td><button type="button" class="sm help-step-go" data-az-id="${esc(item.id)}">${esc(ui("show_me"))}</button></td>
            </tr>
          `
            )
            .join("")}
        </tbody>
      </table>
    `;
  }

  function renderTroubleHtml(list) {
    return `
      <div class="help-trouble-grid">
        ${list
          .map(
            (t) => `
          <div class="help-trouble-card">
            <div class="help-trouble-title">❓ ${esc(t.problem)}</div>
            <div class="small muted"><strong>🔎 ${esc(ui("cause_label"))}</strong> ${esc(t.cause)}</div>
            <div class="small"><strong>✅ ${esc(ui("solution_label"))}</strong> ${t.solution}</div>
            <div class="row" style="margin-top:auto;padding-top:4px">
              <button type="button" class="sm primary" data-trouble-id="${esc(t.id)}" style="width:100%">🔧 ${esc(t.actionLabel)} →</button>
            </div>
          </div>
        `
          )
          .join("")}
      </div>
    `;
  }

  function bindContentEvents(area) {
    area.querySelectorAll("[data-help-img]").forEach((el) => {
      el.addEventListener("click", (ev) => {
        ev.stopPropagation();
        openImagePreview(el.dataset.helpImg, el.dataset.helpImgCap || "");
      });
    });

    area.querySelectorAll("[data-guide-uc]").forEach((el) => {
      el.addEventListener("click", (ev) => {
        ev.stopPropagation();
        const ucId = el.dataset.guideUc;
        const stepIdx = parseInt(el.dataset.guideStep || "0", 10);
        const uc = getUseCases().find((u) => u.id === ucId);
        if (uc) {
          startGuide(uc.title, uc.steps, Number.isNaN(stepIdx) ? 0 : stepIdx, { kind: "uc", id: uc.id });
        }
      });
    });

    area.querySelectorAll("[data-help-action]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const action = btn.dataset.helpAction;
        document.getElementById("helpModal")?.classList.add("hidden");
        await ctx.onAction?.(action);
      });
    });

    area.querySelectorAll("[data-az-id]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const item = getAzFunctions().find((a) => a.id === btn.dataset.azId);
        if (!item) return;
        startGuide(
          item.name,
          [{
            text: `<strong>${esc(item.name)}:</strong> ${esc(item.desc)} <span class="muted">(${esc(item.where)})</span>`,
            action: item.action,
            target: item.target,
            requiresVideo: item.requiresVideo,
          }],
          0,
          { kind: "az", id: item.id }
        );
      });
    });

    area.querySelectorAll("[data-trouble-id]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const t = getTroubleshooting().find((x) => x.id === btn.dataset.troubleId);
        if (!t) return;
        startGuide(
          `${ui("first_aid_prefix")} ${t.problem}`,
          [{ text: t.solution, action: t.action, target: t.target, requiresVideo: t.requiresVideo }],
          0,
          { kind: "trouble", id: t.id }
        );
      });
    });
  }

  function renderContent() {
    const area = document.getElementById("helpContentArea");
    if (!area) return;

    const ucs = getUseCases();
    const azList = getAzFunctions();
    const trList = getTroubleshooting();
    const q = searchQuery.trim().toLowerCase();

    // Unified global search across active language Use Cases + A-Z + First Aid
    if (q) {
      const ucHits = ucs.filter((u) => {
        const stepText = u.steps.map((s) => stepObj(s).text).join(" ");
        return `${u.title} ${u.goal} ${stepText} ${u.tip} ${u.badge}`.toLowerCase().includes(q);
      });
      const azHits = azList.filter((a) => `${a.name} ${a.desc} ${a.where}`.toLowerCase().includes(q));
      const trHits = trList.filter((t) => `${t.problem} ${t.cause} ${t.solution}`.toLowerCase().includes(q));

      if (ucHits.length === 0 && azHits.length === 0 && trHits.length === 0) {
        area.innerHTML = `<div class="setup-box small muted">${ui("search_empty", { q: esc(searchQuery) })}</div>`;
        return;
      }

      const parts = [];
      if (ucHits.length > 0) {
        parts.push(`<div class="help-search-section-title">${esc(ui("search_sec_uc", { count: ucHits.length }))}</div>${renderUseCaseCardsHtml(ucHits)}`);
      }
      if (trHits.length > 0) {
        parts.push(`<div class="help-search-section-title">${esc(ui("search_sec_tr", { count: trHits.length }))}</div>${renderTroubleHtml(trHits)}`);
      }
      if (azHits.length > 0) {
        parts.push(`<div class="help-search-section-title">${esc(ui("search_sec_az", { count: azHits.length }))}</div>${renderAzTableHtml(azHits)}`);
      }
      area.innerHTML = `<div class="col" style="gap:6px">${parts.join("")}</div>`;
      bindContentEvents(area);
      return;
    }

    if (activeCategory === "shortcuts") {
      area.innerHTML = renderShortcutsHtml();
      return;
    }
    if (activeCategory === "az") {
      area.innerHTML = renderAzTableHtml(azList);
      bindContentEvents(area);
      return;
    }
    if (activeCategory === "trouble") {
      area.innerHTML = renderTroubleHtml(trList);
      bindContentEvents(area);
      return;
    }

    const list = ucs.filter((u) => activeCategory === "all" || u.cat === activeCategory);
    area.innerHTML = renderUseCaseCardsHtml(list);
    bindContentEvents(area);
  }

  function onLanguageChanged() {
    applyStaticChrome();
    const modal = document.getElementById("helpModal");
    if (modal && !modal.classList.contains("hidden")) {
      renderTabs();
      renderContent();
    }
    const bar = document.getElementById("guidedTourBar");
    if (guideState && bar && !bar.classList.contains("hidden")) {
      const resolved = resolveGuideSource(guideState.source);
      if (resolved) {
        guideState.title = resolved.title;
        guideState.steps = resolved.steps;
        guideState.index = Math.max(0, Math.min(resolved.steps.length - 1, guideState.index));
      }
      renderGuideBar("", guideState.statusKind || "");
    }
  }

  function open(category = "all", keepSearch = false) {
    activeCategory = category || "all";
    applyStaticChrome();
    if (!keepSearch) {
      searchQuery = "";
      const inp = document.getElementById("helpSearchInput");
      if (inp) inp.value = "";
    }
    renderTabs();
    renderContent();
    document.getElementById("helpModal")?.classList.remove("hidden");
  }

  function init(options = {}) {
    ctx = { ...ctx, ...options };
    applyStaticChrome();

    document.getElementById("helpSearchInput")?.addEventListener("input", (ev) => {
      searchQuery = ev.target.value || "";
      renderContent();
    });

    document.getElementById("btnGuidePrev")?.addEventListener("click", () => {
      if (guideState) goToStep(guideState.index - 1);
    });
    document.getElementById("btnGuideNext")?.addEventListener("click", () => {
      if (guideState) goToStep(guideState.index + 1);
    });
    document.getElementById("btnGuideRefocus")?.addEventListener("click", () => {
      if (guideState) goToStep(guideState.index);
    });
    document.getElementById("btnGuideBackHelp")?.addEventListener("click", () => {
      const cat = guideState?.returnCategory || "all";
      const prevSearch = guideState?.returnSearch || "";
      clearHighlight();
      document.getElementById("guidedTourBar")?.classList.add("hidden");
      searchQuery = prevSearch;
      const inp = document.getElementById("helpSearchInput");
      if (inp) inp.value = prevSearch;
      open(cat, true);
    });
    document.getElementById("btnGuideClose")?.addEventListener("click", stopGuide);

    if (window.DavidI18n && typeof window.DavidI18n.onChange === "function") {
      window.DavidI18n.onChange(() => {
        onLanguageChanged();
      });
    } else {
      window.addEventListener("david:langchange", onLanguageChanged);
    }
  }

  return {
    init,
    open,
    startGuide,
    stopGuide,
    goToStep,
    USE_CASE_COUNT: BASE_USE_CASES.length,
  };
})();
