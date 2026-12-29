/* DAVID 1.0 - Saison-Statistik & Entwicklungs-Ansicht (100% offline, reines HTML/CSS + inline SVG) */
window.DavidSeason = (() => {
  let deps = {
    getState: () => ({}),
    toast: (msg, type = "info") => {
      if (type === "error") console.error("[DavidSeason]", msg);
    },
  };

  let state = {
    isOpen: false,
    loading: false,
    loadingVideos: false,
    exportingCsv: false,
    allVideos: [],
    teams: [],
    videoLabels: [],
    activeLabelFilter: "",
    selectedVideoIds: new Set(),
    activeTeamFilter: null,
    viewMode: "team", // "team" | "cross_team"
    allPlayersGlobal: [],
    loadingAllPlayers: false,
    crossTeamPlayerId: null,
    crossTeamVideos: [],
    loadingCrossTeamVideos: false,
    activeTab: "overview", // "overview" | "insights" | "players" | "zones" | "opponents"
    chartMetric: "shot_pct",
    crossTeamChartMetric: "auto",
    playerChartMetric: "auto",
    shotViewMode: "save", // "save" | "attack"
    playerSearch: "",
    playerFilterMode: "all", // "all" | "gk" | "field"
    sortKey: "clips",
    sortDir: "desc",
    selectedPlayerId: null,
    selectedImpactPlayerId: null,
    data: null,
    error: null,
  };

  let boundEvents = false;

  const METRIC_META = {
    shot_pct: { label: "Wurfquote", unit: "%", higherIsBetter: true, color: "#3b82f6", maxFixed: 100 },
    save_pct: { label: "Fangquote", unit: "%", higherIsBetter: true, color: "#06b6d4", maxFixed: 100 },
    quality_score: { label: "Qualitäts-Score", unit: "", higherIsBetter: true, color: "#22c55e", maxFixed: 100 },
    tech_errors: { label: "Tech. Fehler", unit: "", higherIsBetter: false, color: "#f59e0b", maxFixed: null },
    fouls: { label: "Fouls / Strafen", unit: "", higherIsBetter: false, color: "#ef4444", maxFixed: null },
    goals: { label: "Tore", unit: "", higherIsBetter: true, color: "#a855f7", maxFixed: null },
    saves: { label: "Paraden", unit: "", higherIsBetter: true, color: "#06b6d4", maxFixed: null },
    good_pct: { label: "Stark-Quote", unit: "%", higherIsBetter: true, color: "#22c55e", maxFixed: 100 },
  };

  function injectFallbackStyles() {
    if (document.getElementById("david-season-styles")) return;
    const style = document.createElement("style");
    style.id = "david-season-styles";
    style.textContent = `
      :where(.season-modal-card) {
        width: min(1180px, 96vw);
        max-height: 92vh;
        overflow: hidden;
        display: flex;
        flex-direction: column;
        gap: 0;
        padding: 0;
      }
      :where(#seasonModalContent) {
        overflow-y: auto;
        padding: 16px 20px 22px;
        display: flex;
        flex-direction: column;
        gap: 14px;
        flex: 1;
        min-height: 0;
      }
      :where(.season-header) {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 10px;
        flex-wrap: wrap;
        padding: 14px 20px;
        border-bottom: 1px solid var(--border, #243554);
        background: var(--bg-elev, #111a2e);
      }
      :where(.season-video-picker) {
        background: #0d1526;
        border: 1px solid var(--border, #243554);
        border-radius: 10px;
        padding: 12px;
        display: flex;
        flex-direction: column;
        gap: 10px;
      }
      :where(.season-video-list) {
        display: grid;
        grid-template-columns: repeat(auto-fill, minmax(250px, 1fr));
        gap: 7px;
        max-height: 165px;
        overflow-y: auto;
        padding-right: 4px;
      }
      :where(.season-video-item) {
        display: flex;
        align-items: flex-start;
        gap: 8px;
        padding: 7px 9px;
        border-radius: 8px;
        border: 1px solid var(--border, #243554);
        background: var(--bg-card, #16223b);
        cursor: pointer;
        transition: border-color 0.14s, background 0.14s;
      }
      :where(.season-video-item:hover) {
        border-color: var(--border-light, #31476e);
        background: var(--bg-hover, #1e2e4f);
      }
      :where(.season-video-item.checked) {
        border-color: var(--accent, #3b82f6);
        background: rgba(59, 130, 246, 0.12);
      }
      :where(.season-video-item input[type="checkbox"]) {
        margin-top: 2px;
        accent-color: var(--accent, #3b82f6);
        width: auto;
      }
      :where(.season-tabs) {
        display: flex;
        align-items: center;
        gap: 6px;
        flex-wrap: wrap;
        border-bottom: 1px solid var(--border, #243554);
        padding-bottom: 8px;
      }
      :where(.season-kpi-grid) {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(150px, 1fr));
        gap: 10px;
      }
      :where(.season-kpi-card) {
        background: var(--bg-card, #16223b);
        border: 1px solid var(--border, #243554);
        border-radius: 10px;
        padding: 11px 12px;
        display: flex;
        flex-direction: column;
        gap: 5px;
      }
      :where(.season-kpi-label) {
        font-size: 11.5px;
        color: var(--text-muted, #94a3b8);
        font-weight: 600;
      }
      :where(.season-kpi-value) {
        font-size: 23px;
        font-weight: 800;
        color: #f8fafc;
        line-height: 1.1;
        font-variant-numeric: tabular-nums;
      }
      :where(.season-kpi-sub) {
        font-size: 11px;
        color: var(--text-muted, #94a3b8);
      }
      :where(.trend-badge) {
        display: inline-flex;
        align-items: center;
        gap: 3px;
        width: fit-content;
        padding: 2px 7px;
        border-radius: 999px;
        font-size: 11px;
        font-weight: 700;
        font-variant-numeric: tabular-nums;
        white-space: nowrap;
      }
      :where(.trend-up) {
        background: rgba(34, 197, 94, 0.16);
        border: 1px solid rgba(34, 197, 94, 0.45);
        color: #86efac;
      }
      :where(.trend-down) {
        background: rgba(239, 68, 68, 0.16);
        border: 1px solid rgba(239, 68, 68, 0.45);
        color: #fca5a5;
      }
      :where(.trend-flat) {
        background: rgba(148, 163, 184, 0.12);
        border: 1px solid rgba(148, 163, 184, 0.35);
        color: #cbd5e1;
      }
      :where(.season-chart-wrap) {
        background: #0d1526;
        border: 1px solid var(--border, #243554);
        border-radius: 10px;
        padding: 13px 14px;
        display: flex;
        flex-direction: column;
        gap: 10px;
        position: relative;
      }
      :where(.season-svg-chart) {
        width: 100%;
        height: 235px;
        display: block;
        overflow: visible;
      }
      :where(.season-chart-tooltip) {
        position: absolute;
        pointer-events: none;
        background: rgba(11, 17, 32, 0.96);
        border: 1px solid var(--border-light, #31476e);
        border-radius: 8px;
        padding: 6px 10px;
        font-size: 11.5px;
        color: #f8fafc;
        box-shadow: 0 8px 20px rgba(0, 0, 0, 0.45);
        z-index: 25;
        transform: translate(-50%, -115%);
        white-space: nowrap;
      }
      :where(.season-table-wrap) {
        overflow-x: auto;
        border: 1px solid var(--border, #243554);
        border-radius: 10px;
        background: #0d1526;
      }
      :where(.season-table) {
        width: 100%;
        border-collapse: collapse;
        font-size: 12.2px;
      }
      :where(.season-table th, .season-table td) {
        padding: 8px 10px;
        border-bottom: 1px solid var(--border, #243554);
        text-align: left;
        white-space: nowrap;
      }
      :where(.season-table th) {
        background: var(--bg-card, #16223b);
        color: var(--text-muted, #94a3b8);
        font-weight: 700;
        user-select: none;
      }
      :where(.season-table th.sortable) {
        cursor: pointer;
      }
      :where(.season-table th.sortable:hover) {
        color: #f8fafc;
      }
      :where(.season-table tr.clickable:hover) {
        background: rgba(59, 130, 246, 0.12);
        cursor: pointer;
      }
      :where(.season-player-card) {
        background: linear-gradient(180deg, rgba(22, 34, 59, 0.96), rgba(13, 21, 38, 0.98));
        border: 1px solid var(--border-light, #31476e);
        border-radius: 12px;
        padding: 15px;
        display: flex;
        flex-direction: column;
        gap: 13px;
      }
      :where(.season-insight-list) {
        display: flex;
        flex-wrap: wrap;
        gap: 7px;
      }
      :where(.season-shotgrid) {
        display: grid;
        grid-template-columns: minmax(270px, 360px) 1fr;
        gap: 16px;
        align-items: start;
      }
      :where(.season-opponent-grid) {
        display: grid;
        grid-template-columns: repeat(auto-fill, minmax(290px, 1fr));
        gap: 10px;
      }
      :where(.season-opponent-card) {
        background: var(--bg-card, #16223b);
        border: 1px solid var(--border, #243554);
        border-radius: 10px;
        padding: 12px;
        display: flex;
        flex-direction: column;
        gap: 7px;
      }
      :where(.season-banner-info) {
        background: rgba(59, 130, 246, 0.1);
        border: 1px solid rgba(59, 130, 246, 0.35);
        border-radius: 8px;
        padding: 8px 11px;
        font-size: 12px;
        color: #bfdbfe;
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        flex-wrap: wrap;
      }
      :where(.season-empty) {
        text-align: center;
        padding: 28px 16px;
        color: var(--text-muted, #94a3b8);
        background: #0d1526;
        border: 1px dashed var(--border-light, #31476e);
        border-radius: 10px;
      }
      :where(.season-jersey) {
        display: inline-grid;
        place-items: center;
        min-width: 26px;
        height: 24px;
        padding: 0 5px;
        border-radius: 6px;
        background: rgba(59, 130, 246, 0.22);
        border: 1px solid rgba(59, 130, 246, 0.45);
        color: #bfdbfe;
        font-weight: 800;
        font-size: 11.5px;
        font-variant-numeric: tabular-nums;
      }
      :where(.season-tab-panel) {
        display: flex;
        flex-direction: column;
        gap: 14px;
      }
      :where(.season-tab-panel.hidden) {
        display: none;
      }
      :where(.season-mode-switch) {
        display: flex;
        align-items: center;
        gap: 8px;
        flex-wrap: wrap;
        padding: 9px 12px;
        background: #0d1526;
        border: 1px solid var(--border, #243554);
        border-radius: 10px;
      }
      :where(.season-mode-switch .sm.active) {
        background: rgba(59, 130, 246, 0.22);
        border-color: rgba(59, 130, 246, 0.65);
        color: #eff6ff;
      }
      :where(.cross-team-banner) {
        background: linear-gradient(135deg, rgba(30, 58, 138, 0.35), rgba(15, 23, 42, 0.92));
        border: 1px solid rgba(59, 130, 246, 0.45);
        border-radius: 12px;
        padding: 13px 15px;
        display: flex;
        flex-direction: column;
        gap: 9px;
      }
      :where(.cross-team-badges) {
        display: flex;
        flex-wrap: wrap;
        gap: 7px;
        align-items: center;
      }
      :where(.cross-team-jersey-chip) {
        display: inline-flex;
        align-items: center;
        gap: 5px;
        padding: 3px 9px;
        border-radius: 999px;
        background: rgba(59, 130, 246, 0.16);
        border: 1px solid rgba(59, 130, 246, 0.45);
        color: #dbeafe;
        font-size: 11.5px;
        font-weight: 600;
      }
      :where(.season-insights-grid) {
        display: grid;
        grid-template-columns: repeat(auto-fill, minmax(290px, 1fr));
        gap: 10px;
      }
      :where(.insight-card) {
        border-radius: 10px;
        padding: 12px 13px;
        border: 1px solid var(--border, #243554);
        background: var(--bg-card, #16223b);
        display: flex;
        flex-direction: column;
        gap: 6px;
      }
      :where(.insight-card.clickable) {
        cursor: pointer;
        transition: transform 0.12s, border-color 0.14s;
      }
      :where(.insight-card.clickable:hover) {
        transform: translateY(-1px);
      }
      :where(.insight-positive) {
        background: rgba(34, 197, 94, 0.11);
        border-color: rgba(34, 197, 94, 0.45);
      }
      :where(.insight-warning) {
        background: rgba(245, 158, 11, 0.12);
        border-color: rgba(245, 158, 11, 0.5);
      }
      :where(.insight-info) {
        background: rgba(59, 130, 246, 0.11);
        border-color: rgba(59, 130, 246, 0.45);
      }
      :where(.onoff-basis-banner) {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        flex-wrap: wrap;
        padding: 9px 12px;
        border-radius: 9px;
        font-size: 12px;
        border: 1px solid rgba(59, 130, 246, 0.35);
        background: rgba(59, 130, 246, 0.1);
        color: #bfdbfe;
      }
      :where(.onoff-basis-banner.is-stints) {
        border-color: rgba(34, 197, 94, 0.4);
        background: rgba(34, 197, 94, 0.1);
        color: #bbf7d0;
      }
      :where(.onoff-basis-banner.is-heuristic) {
        border-color: rgba(245, 158, 11, 0.42);
        background: rgba(245, 158, 11, 0.1);
        color: #fde68a;
      }
      :where(.onoff-card) {
        background: linear-gradient(180deg, rgba(22, 34, 59, 0.96), rgba(13, 21, 38, 0.98));
        border: 1px solid var(--border-light, #31476e);
        border-radius: 12px;
        padding: 14px 15px;
        display: flex;
        flex-direction: column;
        gap: 12px;
      }
      :where(.onoff-header) {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 10px;
        flex-wrap: wrap;
      }
      :where(.onoff-grid) {
        display: grid;
        grid-template-columns: minmax(170px, 1.4fr) repeat(2, minmax(115px, 1fr)) minmax(145px, 1.15fr);
        gap: 0;
        border: 1px solid var(--border, #243554);
        border-radius: 10px;
        overflow: hidden;
        background: #0d1526;
      }
      :where(.onoff-row) {
        display: contents;
      }
      :where(.onoff-row > div) {
        padding: 9px 11px;
        border-bottom: 1px solid var(--border, #243554);
        display: flex;
        flex-direction: column;
        justify-content: center;
        gap: 2px;
        font-size: 12.2px;
      }
      :where(.onoff-row.onoff-row-head > div) {
        background: var(--bg-card, #16223b);
        color: var(--text-muted, #94a3b8);
        font-weight: 700;
        font-size: 11.5px;
      }
      :where(.onoff-row:last-child > div) {
        border-bottom: none;
      }
      :where(.onoff-player-pills) {
        display: flex;
        flex-wrap: wrap;
        gap: 6px;
        align-items: center;
      }
      @media (max-width: 860px) {
        :where(.season-shotgrid) { grid-template-columns: 1fr; }
        :where(.onoff-grid) { grid-template-columns: 1.2fr 1fr 1fr 1fr; font-size: 11.2px; }
        :where(.onoff-row > div) { padding: 7px 7px; }
      }
      @media print {
        body > *:not(#seasonModal) { display: none !important; }
        #seasonModal {
          position: static !important;
          display: block !important;
          background: #fff !important;
          padding: 0 !important;
        }
        #seasonModal .season-modal-card {
          max-height: none !important;
          width: 100% !important;
          box-shadow: none !important;
          border: none !important;
          background: #fff !important;
          color: #111827 !important;
        }
        #seasonModal .season-header {
          background: #fff !important;
          color: #111827 !important;
          border-bottom: 2px solid #cbd5e1 !important;
        }
        #seasonModal .season-kpi-card,
        #seasonModal .season-chart-wrap,
        #seasonModal .season-opponent-card,
        #seasonModal .season-player-card,
        #seasonModal .season-table-wrap,
        #seasonModal .season-banner-info,
        #seasonModal .cross-team-banner,
        #seasonModal .insight-card,
        #seasonModal .onoff-card,
        #seasonModal .onoff-grid,
        #seasonModal .onoff-basis-banner {
          background: #f8fafc !important;
          color: #111827 !important;
          border-color: #cbd5e1 !important;
          break-inside: avoid;
        }
        #seasonModal .season-kpi-value,
        #seasonModal .season-table td,
        #seasonModal .season-table th,
        #seasonModal .onoff-row > div,
        #seasonModal .cross-team-jersey-chip {
          color: #111827 !important;
          background: transparent !important;
          border-color: #cbd5e1 !important;
        }
        #seasonModal .muted,
        #seasonModal .season-kpi-label,
        #seasonModal .season-kpi-sub { color: #475569 !important; }
        #seasonModal svg text { fill: #1e293b !important; }
        #seasonModal .no-print { display: none !important; }
        #seasonModalContent { overflow: visible !important; }
        #seasonModal .season-print-section { display: flex !important; flex-direction: column; gap: 12px; page-break-inside: auto; }
      }
    `;
    document.head.appendChild(style);
  }

  function escapeHtml(value) {
    return String(value ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function fmtNum(val, decimals = 0) {
    if (val === null || val === undefined || Number.isNaN(Number(val))) return "–";
    const num = Number(val);
    return num.toLocaleString("de-DE", {
      minimumFractionDigits: decimals,
      maximumFractionDigits: decimals,
    });
  }

  function fmtPct(val) {
    if (val === null || val === undefined || Number.isNaN(Number(val))) return "–";
    return `${fmtNum(val, 1)} %`;
  }

  function fmtDate(val) {
    if (!val) return "Ohne Datum";
    const raw = String(val).slice(0, 10);
    const parts = raw.split("-");
    if (parts.length === 3) return `${parts[2]}.${parts[1]}.${parts[0]}`;
    return raw;
  }

  function fmtDateShort(val) {
    if (!val) return "–";
    const raw = String(val).slice(0, 10);
    const parts = raw.split("-");
    if (parts.length === 3) return `${parts[2]}.${parts[1]}.`;
    return raw.slice(0, 6);
  }

  function getTagLabel(tagKey) {
    if (window.DavidProfiles && typeof window.DavidProfiles.getTagMeta === "function") {
      return window.DavidProfiles.getTagMeta(tagKey).label;
    }
    return tagKey;
  }

  function notify(msg, type = "info") {
    if (deps && typeof deps.toast === "function") deps.toast(msg, type);
  }

  function getCurrentTeamId() {
    const appState = (deps.getState && deps.getState()) || {};
    return (
      appState.teamId ||
      appState.video?.team_id ||
      appState.currentTeam?.id ||
      appState.currentVideo?.team_id ||
      appState.preferences?.last_team_id ||
      state.activeTeamFilter ||
      null
    );
  }

  function getCrossTeamMeta() {
    return (
      (window.DavidProfiles && window.DavidProfiles.CROSS_TEAM_META) || {
        modeLabel: "Spieler über alle Teams (Verein & Auswahl)",
        shortLabel: "Alle Teams",
        description:
          "Zeigt alle Spiele, Trikotnummern und die Entwicklung eines Spielers team-übergreifend — z. B. Verein vs. Kreis- oder Landesauswahl.",
      }
    );
  }

  function renderTrendBadge(trend, compact = false) {
    if (!trend || trend.delta === null || trend.delta === undefined || Number.isNaN(Number(trend.delta))) {
      return `<span class="trend-badge trend-flat" title="Zu wenig Vergleichsdaten">–</span>`;
    }
    const delta = Number(trend.delta);
    const dir = trend.direction || (delta > 0.05 ? "up" : delta < -0.05 ? "down" : "flat");
    const rawUnit = trend.unit === "%" ? " %" : trend.unit ? ` ${trend.unit}` : "";
    const unit = escapeHtml(rawUnit);
    const decimals = rawUnit.includes("%") || Math.abs(delta % 1) > 0.001 ? 1 : 0;

    let cls = "trend-flat";
    if (dir !== "flat" && trend.is_improvement === true) cls = "trend-up";
    else if (dir !== "flat" && trend.is_improvement === false) cls = "trend-down";

    const arrow = dir === "up" ? "↑" : dir === "down" ? "↓" : "→";
    const sign = dir === "flat" || Math.abs(delta) < 0.05 ? "±" : delta > 0 ? "+" : "";
    const displayVal = dir === "flat" || Math.abs(delta) < 0.05 ? fmtNum(0, decimals) : fmtNum(delta, decimals);
    const title =
      trend.early !== undefined && trend.late !== undefined
        ? `${escapeHtml(trend.label || "Trend")}: ${escapeHtml(fmtNum(trend.early, decimals))}${unit} → ${escapeHtml(fmtNum(trend.late, decimals))}${unit}`
        : "";
    const labelSuffix =
      !compact && dir !== "flat"
        ? trend.is_improvement === true
          ? " verbessert"
          : trend.is_improvement === false
            ? " verschlechtert"
            : ""
        : "";

    return `<span class="trend-badge ${cls}" title="${title}">${sign}${escapeHtml(displayVal)}${unit} ${arrow}${labelSuffix}</span>`;
  }

  function getModalElements() {
    let modal = document.getElementById("seasonModal");
    let content = document.getElementById("seasonModalContent");
    if (!modal) {
      modal = document.createElement("div");
      modal.id = "seasonModal";
      modal.className = "overlay-backdrop hidden";
      modal.innerHTML = `
        <div class="modal-card season-modal-card" role="dialog" aria-modal="true" aria-labelledby="seasonModalTitle">
          <div class="season-header">
            <h3 id="seasonModalTitle" style="margin:0;">📊 Saison-Statistik & Entwicklung</h3>
            <button id="btnCloseSeason" class="sm no-print" type="button">✕ Schließen</button>
          </div>
          <div id="seasonModalContent"></div>
        </div>
      `;
      document.body.appendChild(modal);
      content = document.getElementById("seasonModalContent");
    }
    return { modal, content };
  }

  function bindGlobalEvents() {
    if (boundEvents) return;
    boundEvents = true;

    document.addEventListener("keydown", (ev) => {
      if (ev.key === "Escape" && state.isOpen) {
        close();
      }
    });

    const { modal } = getModalElements();
    modal.addEventListener("click", (ev) => {
      if (ev.target === modal) close();
      const closeBtn = ev.target.closest("#btnCloseSeason");
      if (closeBtn) close();
    });
  }

  function init(options = {}) {
    if (options && typeof options === "object") {
      deps = { ...deps, ...options };
    }
    injectFallbackStyles();
    bindGlobalEvents();
  }

  async function loadAllPlayersGlobal() {
    state.loadingAllPlayers = true;
    try {
      if (window.DavidAPI && typeof window.DavidAPI.listAllPlayers === "function") {
        const list = await window.DavidAPI.listAllPlayers();
        state.allPlayersGlobal = Array.isArray(list) ? list : [];
      } else {
        const res = await fetch("/api/players/all");
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const list = await res.json();
        state.allPlayersGlobal = Array.isArray(list) ? list : [];
      }
    } catch (err) {
      state.allPlayersGlobal = [];
      notify(err.message || "Spielerliste konnte nicht geladen werden.", "error");
    } finally {
      state.loadingAllPlayers = false;
    }
  }

  async function loadCrossTeamVideos(playerId, autoSelectAll = true) {
    if (!playerId) {
      state.crossTeamVideos = [];
      return [];
    }
    state.loadingCrossTeamVideos = true;
    try {
      let list = [];
      if (window.DavidAPI && typeof window.DavidAPI.listPlayerVideos === "function") {
        list = await window.DavidAPI.listPlayerVideos(playerId);
      } else {
        const res = await fetch(`/api/players/${encodeURIComponent(playerId)}/videos`);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        list = await res.json();
      }
      state.crossTeamVideos = Array.isArray(list) ? [...list] : [];
      state.crossTeamVideos.sort((a, b) => {
        const da = String(a.match_date || a.created_at || "");
        const db = String(b.match_date || b.created_at || "");
        return db.localeCompare(da) || (b.id || 0) - (a.id || 0);
      });
      if (autoSelectAll) {
        state.selectedVideoIds = new Set(state.crossTeamVideos.map((v) => Number(v.id)));
      }
      return state.crossTeamVideos;
    } catch (err) {
      state.crossTeamVideos = [];
      notify(err.message || "Zugehörige Videos des Spielers konnten nicht geladen werden.", "error");
      return [];
    } finally {
      state.loadingCrossTeamVideos = false;
    }
  }

  async function open(options = {}) {
    injectFallbackStyles();
    bindGlobalEvents();

    const { modal } = getModalElements();
    state.isOpen = true;
    state.error = null;
    const appState = (deps.getState && deps.getState()) || {};

    if (options.crossTeamPlayerId) {
      state.viewMode = "cross_team";
      state.crossTeamPlayerId = Number(options.crossTeamPlayerId);
      state.selectedPlayerId = Number(options.crossTeamPlayerId);
      state.activeTab = options.tab || "overview";
    } else if (options.viewMode === "cross_team") {
      state.viewMode = "cross_team";
      if (options.tab) state.activeTab = options.tab;
    } else {
      state.viewMode = "team";
      const autoFocusPlayer =
        options.focusPlayerId ||
        (appState.mode === "player_focus"
          ? appState.focusPlayerId || appState.preferences?.last_focus_player_id || null
          : null);
      if (options.tab) {
        state.activeTab = options.tab;
        if (autoFocusPlayer) state.selectedPlayerId = Number(autoFocusPlayer);
      } else if (autoFocusPlayer) {
        state.selectedPlayerId = Number(autoFocusPlayer);
        state.activeTab = "players";
      }
    }

    modal.classList.remove("hidden");
    state.loadingVideos = true;
    render();

    try {
      const [videos, teams, vLabels] = await Promise.all([
        window.DavidAPI.listVideos(),
        window.DavidAPI.listTeams().catch(() => []),
        window.DavidAPI.listVideoLabels ? window.DavidAPI.listVideoLabels().catch(() => []) : Promise.resolve([]),
      ]);
      state.allVideos = Array.isArray(videos) ? [...videos] : [];
      state.allVideos.sort((a, b) => {
        const da = String(a.match_date || a.created_at || "");
        const db = String(b.match_date || b.created_at || "");
        return db.localeCompare(da) || (b.id || 0) - (a.id || 0);
      });
      state.teams = Array.isArray(teams) ? teams : [];
      state.videoLabels = Array.isArray(vLabels) ? vLabels : [];
      state.activeTeamFilter = options.teamId || getCurrentTeamId() || null;

      if (state.viewMode === "cross_team") {
        await loadAllPlayersGlobal();
        if (!state.crossTeamPlayerId && state.allPlayersGlobal.length > 0) {
          const fallbackFocus =
            options.focusPlayerId || appState.focusPlayerId || appState.preferences?.last_focus_player_id || null;
          const match = fallbackFocus
            ? state.allPlayersGlobal.find((p) => Number(p.id) === Number(fallbackFocus))
            : null;
          state.crossTeamPlayerId = Number((match || state.allPlayersGlobal[0]).id);
        }
        if (state.crossTeamPlayerId) {
          await loadCrossTeamVideos(state.crossTeamPlayerId, true);
        }
      } else if (Array.isArray(options.videoIds) && options.videoIds.length > 0) {
        state.selectedVideoIds = new Set(options.videoIds.map(Number));
      } else if (state.selectedVideoIds.size === 0) {
        const teamVideos = state.activeTeamFilter
          ? state.allVideos.filter((v) => Number(v.team_id) === Number(state.activeTeamFilter))
          : [];
        const preselect = teamVideos.length > 0 ? teamVideos : state.allVideos;
        state.selectedVideoIds = new Set(preselect.map((v) => Number(v.id)));
      } else {
        const validIds = new Set(state.allVideos.map((v) => Number(v.id)));
        state.selectedVideoIds = new Set([...state.selectedVideoIds].filter((id) => validIds.has(id)));
      }
    } catch (err) {
      state.error = err.message || "Videos konnten nicht geladen werden.";
      notify(state.error, "error");
    } finally {
      state.loadingVideos = false;
    }

    render();
    if (!state.error) {
      if (state.viewMode === "cross_team" && state.crossTeamPlayerId) {
        await fetchSeasonStats();
      } else if (state.viewMode === "team" && state.selectedVideoIds.size > 0) {
        await fetchSeasonStats();
      }
    }
  }

  function close() {
    const modal = document.getElementById("seasonModal");
    if (modal) modal.classList.add("hidden");
    state.isOpen = false;
  }

  function getFilteredTeamName(teamId) {
    const team = state.teams.find((t) => Number(t.id) === Number(teamId));
    return team ? team.name : "";
  }

  function buildStatsPayload() {
    const ids = [...state.selectedVideoIds];
    const payload = { video_ids: ids };
    if (state.viewMode === "cross_team" && state.crossTeamPlayerId) {
      payload.cross_team_player_id = Number(state.crossTeamPlayerId);
    }
    return payload;
  }

  async function fetchSeasonStats() {
    const isCrossTeam = state.viewMode === "cross_team" && Boolean(state.crossTeamPlayerId);
    const ids = [...state.selectedVideoIds];
    if (!isCrossTeam && ids.length === 0) {
      state.data = null;
      state.error = "Bitte mindestens ein Video für die Saison-Auswertung auswählen.";
      render();
      return;
    }
    if (state.loading) return;

    state.loading = true;
    state.error = null;
    render();

    try {
      const payload = buildStatsPayload();
      const data = await window.DavidAPI.seasonStats(payload);
      state.data = data;

      // Reset selected player if no longer present
      if (state.selectedPlayerId !== null) {
        const exists = (data.players || []).some((p) => Number(p.player_id) === Number(state.selectedPlayerId));
        if (!exists) state.selectedPlayerId = null;
      }

      // Maintain/select default On/Off impact player
      const impactList = Array.isArray(data.on_off_impact) ? data.on_off_impact : [];
      if (impactList.length > 0) {
        const stillValid =
          state.selectedImpactPlayerId !== null &&
          impactList.some((item) => Number(item.player_id) === Number(state.selectedImpactPlayerId));
        if (!stillValid) {
          const preferId = isCrossTeam ? Number(state.crossTeamPlayerId) : state.selectedPlayerId;
          const preferred = preferId
            ? impactList.find((item) => Number(item.player_id) === Number(preferId))
            : null;
          state.selectedImpactPlayerId = Number((preferred || impactList[0]).player_id);
        }
      } else {
        state.selectedImpactPlayerId = null;
      }

      // If no shots on goal in save_pct, default overview chart gracefully
      const games = data.games || [];
      if (state.chartMetric === "save_pct" && !games.some((g) => g.save_pct !== null && g.save_pct !== undefined)) {
        if (games.some((g) => g.shot_pct !== null && g.shot_pct !== undefined)) state.chartMetric = "shot_pct";
        else state.chartMetric = "quality_score";
      }
    } catch (err) {
      state.error = err.message || "Saison-Statistik konnte nicht berechnet werden.";
      notify(state.error, "error");
    } finally {
      state.loading = false;
      render();
    }
  }

  async function handleExportCsv() {
    const isCrossTeam = state.viewMode === "cross_team" && Boolean(state.crossTeamPlayerId);
    const ids = [...state.selectedVideoIds];
    if (!isCrossTeam && ids.length === 0) {
      notify("Bitte zuerst mindestens ein Video auswählen.", "error");
      return;
    }
    if (state.exportingCsv) return;
    state.exportingCsv = true;
    render();

    try {
      const payload = buildStatsPayload();
      let csvResult;
      if (window.DavidAPI && typeof window.DavidAPI.exportSeasonCsv === "function") {
        csvResult = await window.DavidAPI.exportSeasonCsv(payload);
      } else {
        const res = await fetch("/api/season/export-csv", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        });
        if (!res.ok) throw new Error(`CSV-Export fehlgeschlagen (HTTP ${res.status})`);
        csvResult = await res.blob();
      }

      if (csvResult && typeof csvResult === "object" && !(csvResult instanceof Blob) && csvResult.filename) {
        notify(`CSV-Export „${csvResult.filename}“ wurde heruntergeladen.`, "success");
      } else {
        const blob =
          csvResult instanceof Blob
            ? csvResult
            : new Blob([String(csvResult || "").startsWith("\ufeff") ? csvResult : `\ufeff${csvResult || ""}`], {
                type: "text/csv;charset=utf-8;",
              });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        const dateStr = new Date().toISOString().slice(0, 10);
        a.download = `david_saison_statistik_${dateStr}.csv`;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1500);
        notify("CSV-Export wurde heruntergeladen.", "success");
      }
    } catch (err) {
      notify(err.message || "CSV-Export fehlgeschlagen.", "error");
    } finally {
      state.exportingCsv = false;
      render();
    }
  }

  function renderModeSwitch() {
    const meta = getCrossTeamMeta();
    return `
      <div class="season-mode-switch no-print">
        <strong style="font-size:12px;color:#cbd5e1;">Auswertungs-Modus:</strong>
        <button type="button" class="sm ${state.viewMode === "team" ? "active" : ""}" data-season-mode="team">
          📊 Team-Saison
        </button>
        <button type="button" class="sm ${state.viewMode === "cross_team" ? "active" : ""}" data-season-mode="cross_team" title="${escapeHtml(meta.description)}">
          🌍 ${escapeHtml(meta.modeLabel)}
        </button>
      </div>
    `;
  }

  function formatPlayerOptionLabel(p) {
    const memberships = Array.isArray(p.memberships) ? p.memberships : [];
    const teamParts =
      memberships.length > 0
        ? memberships.map((m) => `${m.team_name || `Team #${m.team_id}`} (#${m.jersey_number ?? "?"})`)
        : [`${p.primary_team_name || "Team"} (#${p.jersey_number ?? "?"})`];
    return `${p.name || `Spieler #${p.id}`} — ${teamParts.join(" · ")}`;
  }

  function renderVideoPicker() {
    const isCrossTeam = state.viewMode === "cross_team";
    const sourceVideos = isCrossTeam ? state.crossTeamVideos : state.allVideos;
    const countSel = state.selectedVideoIds.size;
    const countAll = sourceVideos.length;
    const currentTeamId = getCurrentTeamId();
    const currentTeamName = currentTeamId ? getFilteredTeamName(currentTeamId) : "";
    const meta = getCrossTeamMeta();

    const playerPickerHtml = isCrossTeam
      ? `
        <div class="row-wrap" style="justify-content:space-between;gap:8px;padding-bottom:6px;border-bottom:1px solid var(--border,#243554);">
          <div class="row-wrap" style="gap:8px;flex:1;min-width:240px;">
            <strong style="font-size:12.5px;">🌍 Spieler wählen:</strong>
            ${
              state.loadingAllPlayers
                ? `<span class="muted small">Lade alle Spieler …</span>`
                : state.allPlayersGlobal.length === 0
                  ? `<span class="muted small">Noch keine Spieler angelegt.</span>`
                  : `
                    <select id="seasonCrossTeamPlayerSelect" style="min-width:280px;max-width:520px;flex:1;">
                      ${state.allPlayersGlobal
                        .map(
                          (p) =>
                            `<option value="${Number(p.id)}" ${Number(p.id) === Number(state.crossTeamPlayerId) ? "selected" : ""}>${escapeHtml(formatPlayerOptionLabel(p))}</option>`,
                        )
                        .join("")}
                    </select>
                  `
            }
          </div>
          <span class="muted small" style="max-width:360px;">${escapeHtml(meta.description)}</span>
        </div>
      `
      : "";

    if (state.loadingVideos || (isCrossTeam && state.loadingCrossTeamVideos)) {
      return `<div class="season-video-picker no-print">${playerPickerHtml}<div class="muted small">Lade Videos …</div></div>`;
    }

    const canEvaluate = isCrossTeam ? Boolean(state.crossTeamPlayerId) && !state.loading : countSel > 0 && !state.loading;
    const canExport = isCrossTeam ? Boolean(state.crossTeamPlayerId) && !state.exportingCsv : countSel > 0 && !state.exportingCsv;

    if (countAll === 0) {
      return `
        <div class="season-video-picker no-print">
          ${playerPickerHtml}
          <div class="season-empty" style="padding:18px;">
            ${
              isCrossTeam
                ? "Für diesen Spieler wurden noch keine Videos über seine Mannschaften/Clips gefunden."
                : "Noch keine Videos vorhanden. Verknüpfe oder lade zuerst Spielvideos hoch, um eine Saison-Statistik zu erstellen."
            }
          </div>
        </div>
      `;
    }

    const itemsHtml = sourceVideos
      .map((v) => {
        const id = Number(v.id);
        const checked = state.selectedVideoIds.has(id);
        const teamName = v.team_name || getFilteredTeamName(v.team_id);
        const opponent = v.opponent ? `vs. ${escapeHtml(v.opponent)}` : escapeHtml(v.title || `Video #${id}`);
        const clipCount = Number(v.clip_count ?? (Array.isArray(v.clips) ? v.clips.length : 0));
        const noDateBadge = !v.match_date
          ? `<span class="badge amber" style="font-size:10px;padding:1px 5px;" title="Kein Spiel-Datum hinterlegt – Upload-Datum wird für Reihenfolge genutzt">⚠ ohne Datum</span>`
          : "";
        const missingBadge = v.availability_state === "stats_only"
          ? `<span class="badge" style="font-size:10px;padding:1px 5px;">📊 Nur Statistik</span>`
          : v.file_exists === false
            ? `<span class="badge amber" style="font-size:10px;padding:1px 5px;">🔌 Offline</span>`
            : "";
        const lblPills = Array.isArray(v.labels)
          ? v.labels
              .map((ln) => {
                const lObj = state.videoLabels.find((x) => x.name.toLowerCase() === String(ln).toLowerCase());
                const col = lObj?.color || "#3b82f6";
                return `<span class="video-lbl-pill" style="--lbl-color:${escapeHtml(col)}">${escapeHtml(ln)}</span>`;
              })
              .join("")
          : "";
        const jerseyInGameBadge =
          isCrossTeam && v.jersey_number_in_game !== null && v.jersey_number_in_game !== undefined
            ? `<span class="badge blue" style="font-size:10px;padding:1px 5px;">#${escapeHtml(v.jersey_number_in_game)}${v.is_lineup_override ? " *" : ""}</span>`
            : "";
        return `
          <label class="season-video-item ${checked ? "checked" : ""}" data-video-id="${id}">
            <input type="checkbox" class="season-video-cb" value="${id}" ${checked ? "checked" : ""} />
            <div style="min-width:0;flex:1;">
              <div style="font-weight:700;font-size:12px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${opponent}</div>
              <div class="muted small" style="display:flex;flex-wrap:wrap;gap:4px;align-items:center;">
                <span>${escapeHtml(fmtDate(v.match_date || v.created_at))}</span>
                <span>•</span>
                <span>${clipCount} Clips</span>
                ${teamName ? `<span>• ${escapeHtml(teamName)}</span>` : ""}
                ${lblPills}
                ${jerseyInGameBadge}
                ${noDateBadge}
                ${missingBadge}
              </div>
            </div>
          </label>
        `;
      })
      .join("");

    return `
      <div class="season-video-picker no-print">
        ${playerPickerHtml}
        <div class="row-wrap" style="justify-content:space-between;gap:8px;">
          <div class="row-wrap" style="gap:6px;">
            <strong style="font-size:12.5px;">${isCrossTeam ? "📅 Zugehörige Spiele (alle Teams)" : "📅 Spiele auswählen"}</strong>
            <span class="badge blue" id="seasonVideoCountBadge">${countSel} von ${countAll}</span>
            <button type="button" class="sm" data-season-action="select-all">Alle auswählen</button>
            <button type="button" class="sm" data-season-action="select-none">Keine</button>
            ${
              !isCrossTeam && currentTeamId
                ? `<button type="button" class="sm" data-season-action="select-team">Nur ${escapeHtml(currentTeamName || "aktuelles Team")}</button>`
                : ""
            }
          </div>
          <div class="row-wrap" style="gap:6px;">
            <button type="button" class="sm" data-season-action="export-csv" ${!canExport ? "disabled" : ""}>
              ${state.exportingCsv ? "⏳ Export …" : "⬇ CSV-Export"}
            </button>
            <button type="button" class="sm" data-season-action="print" ${!state.data ? "disabled" : ""}>
              🖨 Drucken
            </button>
            <button type="button" class="sm primary" data-season-action="evaluate" ${!canEvaluate ? "disabled" : ""}>
              ${state.loading ? "⏳ Auswerten …" : "🔄 Auswerten"}
            </button>
          </div>
        </div>
        <div class="season-video-list">${itemsHtml}</div>
        ${
          !isCrossTeam && state.videoLabels.length > 0
            ? `<div class="row-wrap" style="gap:5px;margin-top:4px;align-items:center">
                <span class="small muted">🏷 Label-Auswahl:</span>
                <button type="button" class="mini-filter-chip ${state.activeLabelFilter === "" ? "active" : ""}" data-season-label="">Alle</button>
                ${state.videoLabels
                  .map((l) => {
                    const cnt = state.allVideos.filter((v) =>
                      Array.isArray(v.labels) && v.labels.some((x) => x.toLowerCase() === l.name.toLowerCase())
                    ).length;
                    if (cnt === 0) return "";
                    const active = state.activeLabelFilter.toLowerCase() === l.name.toLowerCase();
                    return `<button type="button" class="mini-filter-chip ${active ? "active" : ""}" style="--lbl-color:${escapeHtml(l.color)}" data-season-label="${escapeHtml(l.name)}">${escapeHtml(l.name)} (${cnt})</button>`;
                  })
                  .join("")}
              </div>`
            : ""
        }
      </div>
    `;
  }

  function renderComparisonBanner(data) {
    const trends = data?.trends || {};
    const dr = data?.date_range || {};
    const rangeStr =
      dr.from || dr.to
        ? `${escapeHtml(fmtDate(dr.from))}${dr.to && dr.to !== dr.from ? ` bis ${escapeHtml(fmtDate(dr.to))}` : ""}`
        : `${data?.video_count || 0} Spiele`;

    if (!trends.comparison_mode || trends.comparison_mode === "insufficient" || (data?.video_count || 0) < 2) {
      return `
        <div class="season-banner-info">
          <span><strong>Zeitraum:</strong> ${rangeStr}</span>
          <span>ℹ️ Wähle mindestens <strong>2 Spiele</strong>, um Verbesserungen/Verschlechterungen (Trend-Deltas) zu berechnen.</span>
        </div>
      `;
    }

    const earlyText = trends.early_label || `Frühere Spiele (${trends.early_games || 0})`;
    const lateText = trends.late_label || `Neuere Spiele (${trends.late_games || 0})`;
    return `
      <div class="season-banner-info">
        <span><strong>Zeitraum:</strong> ${rangeStr} (${data.video_count} Spiele)</span>
        <span><strong>Trend-Vergleich:</strong> ${escapeHtml(earlyText)} → ${escapeHtml(lateText)}</span>
      </div>
    `;
  }

  function renderKpiCards(data) {
    const s = data.summary || {};
    const tm = data.trends?.metrics || {};
    const cards = [
      {
        label: "Spiele",
        value: fmtNum(s.games ?? data.video_count ?? 0),
        sub: `${fmtNum(s.clips ?? 0)} Clips ausgewertet`,
        trend: null,
      },
      {
        label: "Tore",
        value: fmtNum(s.goals ?? 0),
        sub: `${fmtNum(s.misses ?? 0)} Fehlwürfe • ${fmtNum(s.assists ?? 0)} Assists`,
        trend: tm.goals_per_game,
      },
      {
        label: "Wurfquote",
        value: fmtPct(s.shot_pct),
        sub: `${fmtNum(s.goals ?? 0)} / ${fmtNum(s.shots ?? 0)} Würfe`,
        trend: tm.shot_pct,
      },
      {
        label: "Fangquote (TW)",
        value: fmtPct(s.save_pct),
        sub: `${fmtNum(s.saves ?? 0)} Paraden / ${fmtNum(s.gk_shots ?? 0)} Würfe`,
        trend: tm.save_pct,
      },
      {
        label: "Tech. Fehler",
        value: fmtNum(s.tech_errors ?? 0),
        sub: s.games ? `${fmtNum((s.tech_errors || 0) / s.games, 1)} pro Spiel` : "–",
        trend: tm.tech_errors_per_game,
      },
      {
        label: "Ballgewinne",
        value: fmtNum(s.steals ?? 0),
        sub: `${fmtNum(s.fastbreaks ?? 0)} Gegenstöße`,
        trend: tm.steals_per_game,
      },
      {
        label: "Qualitäts-Score",
        value: s.quality_score !== null && s.quality_score !== undefined ? `${fmtNum(s.quality_score, 0)}` : "–",
        sub: `${fmtPct(s.good_pct)} Stark • ${fmtPct(s.improve_pct)} Verbessern`,
        trend: tm.quality_score,
      },
    ];

    return `
      <div class="season-kpi-grid">
        ${cards
          .map(
            (c) => `
          <div class="season-kpi-card">
            <div class="season-kpi-label">${escapeHtml(c.label)}</div>
            <div class="season-kpi-value">${c.value}</div>
            <div class="season-kpi-sub">${escapeHtml(c.sub)}</div>
            ${c.trend ? renderTrendBadge(c.trend, true) : ""}
          </div>
        `,
          )
          .join("")}
      </div>
    `;
  }

  function buildLineChartSvg(points, metricKey, chartId) {
    const meta = METRIC_META[metricKey] || { label: metricKey, unit: "", higherIsBetter: true, color: "#3b82f6", maxFixed: null };
    const valid = points.filter((p) => p.value !== null && p.value !== undefined && !Number.isNaN(Number(p.value)));

    if (valid.length === 0) {
      return `<div class="season-empty" style="padding:18px;">Für „${escapeHtml(meta.label)}“ liegen in den gewählten Spielen noch keine Werte vor.</div>`;
    }

    const W = 760;
    const H = 225;
    const padL = 46;
    const padR = 24;
    const padT = 18;
    const padB = 44;
    const plotW = W - padL - padR;
    const plotH = H - padT - padB;

    const vals = valid.map((p) => Number(p.value));
    const maxRaw = Math.max(...vals, meta.maxFixed ? 0 : 1);
    const minY = 0;
    const maxY = meta.maxFixed !== null ? meta.maxFixed : Math.max(Math.ceil(maxRaw * 1.18), 4);
    const spanY = Math.max(maxY - minY, 1);

    const xForIndex = (i) => {
      if (points.length <= 1) return padL + plotW / 2;
      return padL + (i / (points.length - 1)) * plotW;
    };
    const yForVal = (v) => padT + plotH - ((Number(v) - minY) / spanY) * plotH;

    // Horizontal grid lines (5 ticks)
    const ticks = 4;
    let gridHtml = "";
    for (let t = 0; t <= ticks; t++) {
      const val = minY + (spanY * t) / ticks;
      const y = yForVal(val);
      const label = meta.unit === "%" ? `${Math.round(val)}%` : fmtNum(val, spanY < 6 ? 1 : 0);
      gridHtml += `
        <line x1="${padL}" y1="${y.toFixed(1)}" x2="${W - padR}" y2="${y.toFixed(1)}" stroke="rgba(148,163,184,0.16)" stroke-dasharray="3,4" />
        <text x="${padL - 8}" y="${(y + 4).toFixed(1)}" text-anchor="end" fill="#94a3b8" font-size="11">${label}</text>
      `;
    }

    // Build path only through valid points (preserving X position by game index)
    const coords = points
      .map((p, idx) => ({ ...p, idx, x: xForIndex(idx) }))
      .filter((p) => p.value !== null && p.value !== undefined && !Number.isNaN(Number(p.value)))
      .map((p) => ({ ...p, y: yForVal(p.value) }));

    const linePath = coords.map((c, i) => `${i === 0 ? "M" : "L"} ${c.x.toFixed(1)} ${c.y.toFixed(1)}`).join(" ");
    const areaPath =
      coords.length > 1
        ? `${linePath} L ${coords[coords.length - 1].x.toFixed(1)} ${(padT + plotH).toFixed(1)} L ${coords[0].x.toFixed(1)} ${(padT + plotH).toFixed(1)} Z`
        : "";

    const gradId = `grad_${chartId}`;
    const maxLabels = 8;
    const labelStep = points.length > maxLabels ? Math.ceil(points.length / maxLabels) : 1;

    const xLabelsHtml = points
      .map((p, idx) => {
        if (idx % labelStep !== 0 && idx !== points.length - 1) return "";
        const x = xForIndex(idx);
        const topLbl = fmtDateShort(p.date);
        const botLbl = String(p.shortLabel || "").slice(0, 12);
        return `
          <text x="${x.toFixed(1)}" y="${H - 22}" text-anchor="middle" fill="#cbd5e1" font-size="10.5">${escapeHtml(topLbl)}</text>
          <text x="${x.toFixed(1)}" y="${H - 8}" text-anchor="middle" fill="#64748b" font-size="9.5">${escapeHtml(botLbl)}</text>
        `;
      })
      .join("");

    const dotsHtml = coords
      .map((c) => {
        const valText = meta.unit === "%" ? fmtPct(c.value) : fmtNum(c.value, c.value % 1 ? 1 : 0);
        const tipTitle = `${c.fullLabel || c.shortLabel || "Spiel"} (${fmtDate(c.date)})`;
        const tipSub = c.detail ? `${valText} • ${c.detail}` : valText;
        return `
          <g class="season-chart-dot" tabindex="0"
             data-tip-x="${((c.x / W) * 100).toFixed(2)}"
             data-tip-y="${((c.y / H) * 100).toFixed(2)}"
             data-tip-title="${escapeHtml(tipTitle)}"
             data-tip-sub="${escapeHtml(tipSub)}">
            <circle cx="${c.x.toFixed(1)}" cy="${c.y.toFixed(1)}" r="12" fill="transparent" />
            <circle cx="${c.x.toFixed(1)}" cy="${c.y.toFixed(1)}" r="4.8" fill="${meta.color}" stroke="#0b1120" stroke-width="2" />
            ${
              coords.length <= 10
                ? `<text x="${c.x.toFixed(1)}" y="${Math.max(c.y - 10, 11).toFixed(1)}" text-anchor="middle" fill="#e2e8f0" font-size="10.5" font-weight="700">${escapeHtml(
                    meta.unit === "%" ? `${fmtNum(c.value, 0)}%` : fmtNum(c.value, c.value % 1 ? 1 : 0),
                  )}</text>`
                : ""
            }
          </g>
        `;
      })
      .join("");

    return `
      <div style="position:relative;" class="season-chart-stage">
        <svg viewBox="0 0 ${W} ${H}" class="season-svg-chart" role="img" aria-label="Saisonverlauf ${escapeHtml(meta.label)}">
          <defs>
            <linearGradient id="${gradId}" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stop-color="${meta.color}" stop-opacity="0.34" />
              <stop offset="100%" stop-color="${meta.color}" stop-opacity="0.02" />
            </linearGradient>
          </defs>
          ${gridHtml}
          <line x1="${padL}" y1="${padT + plotH}" x2="${W - padR}" y2="${padT + plotH}" stroke="rgba(148,163,184,0.35)" />
          ${areaPath ? `<path d="${areaPath}" fill="url(#${gradId})" />` : ""}
          ${coords.length > 1 ? `<path d="${linePath}" fill="none" stroke="${meta.color}" stroke-width="2.6" stroke-linejoin="round" stroke-linecap="round" />` : ""}
          ${xLabelsHtml}
          ${dotsHtml}
        </svg>
        <div class="season-chart-tooltip hidden"></div>
      </div>
    `;
  }

  function renderTeamChart(data) {
    const games = Array.isArray(data.games) ? data.games : [];
    const metrics = ["shot_pct", "save_pct", "quality_score", "tech_errors"];
    const trendLookup = {
      shot_pct: data.trends?.metrics?.shot_pct,
      save_pct: data.trends?.metrics?.save_pct,
      quality_score: data.trends?.metrics?.quality_score,
      tech_errors: data.trends?.metrics?.tech_errors_per_game,
    };

    const points = games.map((g, i) => {
      const opp = g.opponent || g.title || `Spiel ${i + 1}`;
      let detail = "";
      if (state.chartMetric === "shot_pct") detail = `${g.goals ?? 0}/${g.shots ?? 0} Würfe`;
      else if (state.chartMetric === "save_pct") detail = `${g.saves ?? 0}/${g.gk_shots ?? 0} Paraden`;
      else if (state.chartMetric === "tech_errors") detail = `${g.clips ?? 0} Clips`;
      else if (state.chartMetric === "quality_score") detail = `${fmtPct(g.good_pct)} Stark`;

      return {
        date: g.match_date || g.sort_date || g.created_at,
        shortLabel: opp,
        fullLabel: g.opponent ? `vs. ${g.opponent}` : g.title || `Spiel ${i + 1}`,
        value: g[state.chartMetric],
        detail,
      };
    });

    const buttons = metrics
      .map((m) => {
        const meta = METRIC_META[m];
        return `<button type="button" class="sm ${state.chartMetric === m ? "active" : ""}" data-chart-metric="${m}">${escapeHtml(meta.label)}</button>`;
      })
      .join("");

    return `
      <div class="season-chart-wrap">
        <div class="row-wrap" style="justify-content:space-between;gap:8px;">
          <div class="row-wrap" style="gap:8px;">
            <strong style="font-size:13px;">📈 Saison-Verlauf: ${escapeHtml(METRIC_META[state.chartMetric]?.label || "")}</strong>
            ${renderTrendBadge(trendLookup[state.chartMetric], false)}
          </div>
          <div class="row-wrap no-print" style="gap:5px;">${buttons}</div>
        </div>
        ${buildLineChartSvg(points, state.chartMetric, "team_main")}
      </div>
    `;
  }

  function renderGamesTable(data) {
    const games = Array.isArray(data.games) ? data.games : [];
    if (games.length === 0) return "";
    const rows = games
      .map((g) => {
        const opp = g.opponent || g.title || `Video #${g.video_id}`;
        return `
          <tr>
            <td>${escapeHtml(fmtDate(g.match_date || g.sort_date || g.created_at))}</td>
            <td style="font-weight:600;">${escapeHtml(opp)}</td>
            <td class="mono">${fmtNum(g.clips ?? 0)}</td>
            <td class="mono">${fmtNum(g.goals ?? 0)}</td>
            <td class="mono">${fmtPct(g.shot_pct)}</td>
            <td class="mono">${fmtPct(g.save_pct)}</td>
            <td class="mono">${fmtNum(g.tech_errors ?? 0)}</td>
            <td class="mono">${fmtNum(g.steals ?? 0)}</td>
            <td class="mono">${g.quality_score !== null && g.quality_score !== undefined ? fmtNum(g.quality_score, 0) : "–"}</td>
          </tr>
        `;
      })
      .join("");

    return `
      <div class="col" style="gap:6px;">
        <div style="font-weight:700;font-size:13px;">🗂 Spiel-für-Spiel Übersicht</div>
        <div class="season-table-wrap">
          <table class="season-table">
            <thead>
              <tr>
                <th>Datum</th>
                <th>Gegner / Spiel</th>
                <th>Clips</th>
                <th>Tore</th>
                <th>Wurfquote</th>
                <th>Fangquote</th>
                <th>Tech. Fehler</th>
                <th>Ballgew.</th>
                <th>Score</th>
              </tr>
            </thead>
            <tbody>${rows}</tbody>
          </table>
        </div>
      </div>
    `;
  }

  function renderPlaysSummary(data) {
    const plays = Array.isArray(data.plays) ? data.plays : [];
    if (plays.length === 0) return "";
    const rows = plays
      .slice(0, 12)
      .map(
        (p) => `
      <tr>
        <td style="font-weight:600;">${escapeHtml(p.play_name || p.name || "Unbekannt")}</td>
        <td class="mono">${fmtNum(p.attempts ?? p.total ?? p.clips ?? 0)}</td>
        <td class="mono">${fmtNum(p.goals ?? 0)}</td>
        <td class="mono">${fmtNum(p.misses ?? 0)}</td>
        <td class="mono">${fmtNum(p.tech_errors ?? 0)}</td>
        <td class="mono">${fmtPct(p.success_pct ?? p.shot_pct ?? p.good_pct)}</td>
      </tr>
    `,
      )
      .join("");
    return `
      <div class="col" style="gap:6px;">
        <div style="font-weight:700;font-size:13px;">📐 Spielzug-Erfolgsquoten</div>
        <div class="season-table-wrap">
          <table class="season-table">
            <thead>
              <tr><th>Spielzug</th><th>Clips</th><th>Tore</th><th>Fehlwürfe</th><th>Tech. Fehler</th><th>Erfolgsquote</th></tr>
            </thead>
            <tbody>${rows}</tbody>
          </table>
        </div>
      </div>
    `;
  }

  function getPlayerPrimaryTrend(player) {
    const t = player.trends || {};
    if (player.is_goalkeeper && t.save_pct && t.save_pct.delta !== null && t.save_pct.delta !== undefined) {
      return t.save_pct;
    }
    if (t.quality_score && t.quality_score.delta !== null && t.quality_score.delta !== undefined) {
      return t.quality_score;
    }
    if (t.shot_pct && t.shot_pct.delta !== null && t.shot_pct.delta !== undefined) {
      return t.shot_pct;
    }
    if (t.good_pct && t.good_pct.delta !== null && t.good_pct.delta !== undefined) {
      return t.good_pct;
    }
    return null;
  }

  function buildPlayerInsights(player) {
    const insights = [];
    const t = player.trends || {};
    if (player.is_goalkeeper) {
      if (t.save_pct?.is_improvement === true && Math.abs(t.save_pct.delta) >= 2) {
        insights.push({ cls: "trend-up", text: `Fangquote verbessert (+${fmtNum(t.save_pct.delta, 1)} %)` });
      } else if (t.save_pct?.is_improvement === false && Math.abs(t.save_pct.delta) >= 2) {
        insights.push({ cls: "trend-down", text: `Fokus: Fangquote stabilisieren (${fmtNum(t.save_pct.delta, 1)} %)` });
      }
      if ((player.save_pct ?? 0) >= 33 && (player.gk_shots ?? 0) >= 5) {
        insights.push({ cls: "trend-up", text: `Starke Torhüter-Quote (${fmtPct(player.save_pct)})` });
      }
    } else {
      if (t.shot_pct?.is_improvement === true && Math.abs(t.shot_pct.delta) >= 3) {
        insights.push({ cls: "trend-up", text: `Wurfquote gesteigert (+${fmtNum(t.shot_pct.delta, 1)} %)` });
      } else if (t.shot_pct?.is_improvement === false && Math.abs(t.shot_pct.delta) >= 3) {
        insights.push({ cls: "trend-down", text: `Fokus: Abschlussquote (${fmtNum(t.shot_pct.delta, 1)} %)` });
      }
      if ((player.shot_pct ?? 0) >= 65 && (player.shots ?? 0) >= 4) {
        insights.push({ cls: "trend-up", text: `Hohe Effizienz im Abschluss (${fmtPct(player.shot_pct)})` });
      }
    }

    if (t.tech_errors_per_game?.is_improvement === true && Math.abs(t.tech_errors_per_game.delta) >= 0.3) {
      insights.push({ cls: "trend-up", text: `Weniger tech. Fehler (${fmtNum(t.tech_errors_per_game.delta, 1)} / Spiel)` });
    } else if (t.tech_errors_per_game?.is_improvement === false && Math.abs(t.tech_errors_per_game.delta) >= 0.3) {
      insights.push({ cls: "trend-down", text: `Fokus: Ballkontrolle (+${fmtNum(t.tech_errors_per_game.delta, 1)} TF/Spiel)` });
    }

    if (t.quality_score?.is_improvement === true && Math.abs(t.quality_score.delta) >= 3) {
      insights.push({ cls: "trend-up", text: `Gesamtform steigt (+${fmtNum(t.quality_score.delta, 1)} Score)` });
    } else if (t.quality_score?.is_improvement === false && Math.abs(t.quality_score.delta) >= 3) {
      insights.push({ cls: "trend-down", text: `Formkurve beobachten (${fmtNum(t.quality_score.delta, 1)} Score)` });
    }

    if ((player.good_pct ?? 0) >= 60 && (player.clips ?? 0) >= 3) {
      insights.push({ cls: "trend-up", text: `Stark-Quote ${fmtPct(player.good_pct)}` });
    }
    if ((player.steals ?? 0) >= 3) {
      insights.push({ cls: "trend-up", text: `Ballstark in der Abwehr (${player.steals} Ballgewinne)` });
    }

    if (insights.length === 0) {
      insights.push({ cls: "trend-flat", text: "Mehr Spiele/Clips bewerten, um klare Stärken & Fokusfelder zu zeigen." });
    }
    return insights;
  }

  function renderPlayerDetailCard(player) {
    const history = Array.isArray(player.game_history) ? player.game_history : [];
    const defaultMetric = player.is_goalkeeper ? "save_pct" : "shot_pct";
    const allowedMetrics = player.is_goalkeeper
      ? ["save_pct", "quality_score", "saves", "tech_errors"]
      : ["shot_pct", "quality_score", "goals", "tech_errors"];
    const activeMetric = allowedMetrics.includes(state.playerChartMetric) ? state.playerChartMetric : defaultMetric;

    const points = history.map((h, i) => ({
      date: h.match_date || h.sort_date || h.created_at,
      shortLabel: h.opponent || h.title || `Spiel ${i + 1}`,
      fullLabel: h.opponent ? `vs. ${h.opponent}` : h.title || `Spiel ${i + 1}`,
      value: h[activeMetric],
      detail: `${h.clips ?? 0} Clips`,
    }));

    const t = player.trends || {};
    const insights = buildPlayerInsights(player);

    const kpis = [
      { label: "Einsätze", value: fmtNum(player.games_played ?? 0), sub: `${fmtNum(player.clips ?? 0)} Clips`, trend: null },
      player.is_goalkeeper
        ? { label: "Fangquote", value: fmtPct(player.save_pct), sub: `${player.saves ?? 0} Paraden / ${player.gk_shots ?? 0}`, trend: t.save_pct }
        : { label: "Wurfquote", value: fmtPct(player.shot_pct), sub: `${player.goals ?? 0} Tore / ${player.shots ?? 0}`, trend: t.shot_pct },
      { label: "Tore / Spiel", value: fmtNum(player.goals_per_game, 1), sub: `${player.goals ?? 0} Tore • ${player.assists ?? 0} Assists`, trend: t.goals_per_game },
      { label: "Stark-Quote", value: fmtPct(player.good_pct), sub: `Score: ${player.quality_score !== null && player.quality_score !== undefined ? fmtNum(player.quality_score, 0) : "–"}`, trend: t.good_pct },
      { label: "Tech. Fehler", value: fmtNum(player.tech_errors ?? 0), sub: `${fmtNum(player.tech_errors_per_game, 1)} / Spiel`, trend: t.tech_errors_per_game },
    ];

    const historyRows = history
      .map(
        (h) => `
      <tr>
        <td>${escapeHtml(fmtDate(h.match_date || h.sort_date || h.created_at))}</td>
        <td style="font-weight:600;">${escapeHtml(h.opponent || h.title || `Video #${h.video_id}`)}</td>
        <td class="mono">${fmtNum(h.clips ?? 0)}</td>
        <td class="mono">${player.is_goalkeeper ? fmtNum(h.saves ?? 0) : fmtNum(h.goals ?? 0)}</td>
        <td class="mono">${player.is_goalkeeper ? fmtPct(h.save_pct) : fmtPct(h.shot_pct)}</td>
        <td class="mono">${fmtPct(h.good_pct)}</td>
        <td class="mono">${fmtNum(h.tech_errors ?? 0)}</td>
      </tr>
    `,
      )
      .join("");

    return `
      <div class="season-player-card">
        <div class="row-wrap" style="justify-content:space-between;gap:10px;">
          <div class="row" style="gap:10px;">
            <span class="season-jersey" style="min-width:36px;height:32px;font-size:14px;">#${escapeHtml(player.jersey_number ?? "?")}</span>
            <div>
              <div style="font-size:16px;font-weight:800;">${escapeHtml(player.name || "Unbekannter Spieler")} ${player.is_goalkeeper ? `<span class="badge blue" style="font-size:10.5px;">TW</span>` : ""}</div>
              <div class="muted small">${escapeHtml(player.position || "Feldspieler")} • ${fmtNum(player.games_played ?? 0)} Spiele • Qualitäts-Score ${player.quality_score !== null && player.quality_score !== undefined ? fmtNum(player.quality_score, 0) : "–"}</div>
            </div>
          </div>
          <button type="button" class="sm no-print" data-season-action="close-player">← Zurück zur Übersicht</button>
        </div>

        <div class="season-kpi-grid">
          ${kpis
            .map(
              (k) => `
            <div class="season-kpi-card">
              <div class="season-kpi-label">${escapeHtml(k.label)}</div>
              <div class="season-kpi-value" style="font-size:20px;">${k.value}</div>
              <div class="season-kpi-sub">${escapeHtml(k.sub)}</div>
              ${k.trend ? renderTrendBadge(k.trend, true) : ""}
            </div>
          `,
            )
            .join("")}
        </div>

        <div class="col" style="gap:6px;">
          <div style="font-weight:700;font-size:12px;color:#cbd5e1;">💡 Stärken & Fokusfelder</div>
          <div class="season-insight-list">
            ${insights.map((ins) => `<span class="trend-badge ${ins.cls}">${escapeHtml(ins.text)}</span>`).join("")}
          </div>
        </div>

        <div class="season-chart-wrap">
          <div class="row-wrap" style="justify-content:space-between;gap:8px;">
            <strong style="font-size:12.5px;">Persönlicher Verlauf: ${escapeHtml(METRIC_META[activeMetric]?.label || "")}</strong>
            <div class="row-wrap no-print" style="gap:5px;">
              ${allowedMetrics
                .map(
                  (m) =>
                    `<button type="button" class="sm ${activeMetric === m ? "active" : ""}" data-player-metric="${m}">${escapeHtml(METRIC_META[m].label)}</button>`,
                )
                .join("")}
            </div>
          </div>
          ${buildLineChartSvg(points, activeMetric, `player_${player.player_id}`)}
        </div>

        ${
          history.length > 0
            ? `
          <div class="season-table-wrap">
            <table class="season-table">
              <thead>
                <tr>
                  <th>Datum</th>
                  <th>Gegner</th>
                  <th>Clips</th>
                  <th>${player.is_goalkeeper ? "Paraden" : "Tore"}</th>
                  <th>${player.is_goalkeeper ? "Fangquote" : "Wurfquote"}</th>
                  <th>Stark-Quote</th>
                  <th>Tech. Fehler</th>
                </tr>
              </thead>
              <tbody>${historyRows}</tbody>
            </table>
          </div>
        `
            : ""
        }
      </div>
    `;
  }

  function renderPlayersSection(data) {
    const allPlayers = Array.isArray(data.players) ? data.players : [];
    if (allPlayers.length === 0) {
      return `<div class="season-empty">In den ausgewählten Videos wurden noch keine Clips einzelnen Spielern zugeordnet.</div>`;
    }

    if (state.selectedPlayerId !== null) {
      const player = allPlayers.find((p) => Number(p.player_id) === Number(state.selectedPlayerId));
      if (player) return renderPlayerDetailCard(player);
    }

    const q = state.playerSearch.trim().toLowerCase();
    const filtered = allPlayers.filter((p) => {
      if (state.playerFilterMode === "gk" && !p.is_goalkeeper) return false;
      if (state.playerFilterMode === "field" && p.is_goalkeeper) return false;
      if (!q) return true;
      return (
        String(p.name || "").toLowerCase().includes(q) ||
        String(p.jersey_number ?? "").includes(q) ||
        String(p.position || "").toLowerCase().includes(q)
      );
    });

    const getSortVal = (p, key) => {
      switch (key) {
        case "name":
          return String(p.name || "").toLowerCase();
        case "jersey_number":
          return Number(p.jersey_number ?? 999);
        case "games_played":
          return Number(p.games_played ?? 0);
        case "clips":
          return Number(p.clips ?? 0);
        case "goals":
          return Number(p.goals ?? 0);
        case "rate":
          return Number((p.is_goalkeeper ? p.save_pct : p.shot_pct) ?? -1);
        case "good_pct":
          return Number(p.good_pct ?? -1);
        case "tech_errors":
          return Number(p.tech_errors ?? 0);
        case "trend": {
          const tr = getPlayerPrimaryTrend(p);
          return tr && tr.delta !== null && tr.delta !== undefined ? Number(tr.delta) * (tr.is_improvement === false ? -1 : 1) : -9999;
        }
        default:
          return Number(p.clips ?? 0);
      }
    };

    filtered.sort((a, b) => {
      const va = getSortVal(a, state.sortKey);
      const vb = getSortVal(b, state.sortKey);
      if (va < vb) return state.sortDir === "asc" ? -1 : 1;
      if (va > vb) return state.sortDir === "asc" ? 1 : -1;
      return 0;
    });

    const th = (key, label) => {
      const arrow = state.sortKey === key ? (state.sortDir === "asc" ? " ▲" : " ▼") : "";
      return `<th class="sortable" data-sort-key="${key}">${escapeHtml(label)}${arrow}</th>`;
    };

    const rowsHtml = filtered
      .map((p) => {
        const rateLabel = p.is_goalkeeper
          ? `${fmtPct(p.save_pct)} <span class="muted small">FQ</span>`
          : `${fmtPct(p.shot_pct)} <span class="muted small">WQ</span>`;
        const primaryTrend = getPlayerPrimaryTrend(p);
        return `
          <tr class="clickable" data-open-player="${Number(p.player_id)}" title="Klicken für persönliche Entwicklungs-Karte">
            <td>
              <div class="row" style="gap:7px;">
                <span class="season-jersey">#${escapeHtml(p.jersey_number ?? "?")}</span>
                <div>
                  <div style="font-weight:700;">${escapeHtml(p.name || "Unbekannt")} ${p.is_goalkeeper ? `<span class="badge blue" style="font-size:9.5px;padding:0 5px;">TW</span>` : ""}</div>
                  <div class="muted small">${escapeHtml(p.position || "")}</div>
                </div>
              </div>
            </td>
            <td class="mono">${fmtNum(p.games_played ?? 0)}</td>
            <td class="mono">${fmtNum(p.clips ?? 0)}</td>
            <td class="mono">${fmtNum(p.goals ?? 0)} <span class="muted small">(${fmtNum(p.goals_per_game, 1)}/Sp.)</span></td>
            <td class="mono">${rateLabel}</td>
            <td class="mono">${fmtPct(p.good_pct)}</td>
            <td class="mono">${fmtNum(p.tech_errors ?? 0)}</td>
            <td>${renderTrendBadge(primaryTrend, true)}</td>
          </tr>
        `;
      })
      .join("");

    return `
      <div class="col" style="gap:10px;">
        <div class="row-wrap no-print" style="justify-content:space-between;gap:8px;">
          <div class="row-wrap" style="gap:6px;">
            <input type="text" id="seasonPlayerSearch" placeholder="Spieler, # oder Position suchen …" value="${escapeHtml(state.playerSearch)}" style="width:230px;" />
            <button type="button" class="sm ${state.playerFilterMode === "all" ? "active" : ""}" data-player-filter="all">Alle (${allPlayers.length})</button>
            <button type="button" class="sm ${state.playerFilterMode === "field" ? "active" : ""}" data-player-filter="field">Feldspieler</button>
            <button type="button" class="sm ${state.playerFilterMode === "gk" ? "active" : ""}" data-player-filter="gk">Torhüter</button>
          </div>
          <span class="muted small">💡 Klick auf einen Spieler öffnet die persönliche Entwicklungs-Karte</span>
        </div>
        <div class="season-table-wrap">
          <table class="season-table">
            <thead>
              <tr>
                ${th("name", "Spieler")}
                ${th("games_played", "Spiele")}
                ${th("clips", "Clips")}
                ${th("goals", "Tore")}
                ${th("rate", "Wurf- / Fangquote")}
                ${th("good_pct", "Stark-Quote")}
                ${th("tech_errors", "Tech. Fehler")}
                ${th("trend", "Entwicklungs-Trend")}
              </tr>
            </thead>
            <tbody>
              ${rowsHtml || `<tr><td colspan="8" class="muted" style="text-align:center;padding:18px;">Keine Spieler entsprechen dem Filter.</td></tr>`}
            </tbody>
          </table>
        </div>
      </div>
    `;
  }

  function zoneColor(pct, total, mode) {
    if (!total || total <= 0) return "#101a2e";
    if (pct === null || pct === undefined) return "#1f2e4d";
    if (mode === "save") {
      if (pct >= 45) return "rgba(34, 197, 94, 0.55)";
      if (pct >= 28) return "rgba(245, 158, 11, 0.52)";
      return "rgba(239, 68, 68, 0.52)";
    }
    // attack mode: higher goal pct = greener
    if (pct >= 65) return "rgba(34, 197, 94, 0.55)";
    if (pct >= 40) return "rgba(245, 158, 11, 0.52)";
    return "rgba(239, 68, 68, 0.52)";
  }

  function buildShotZonesSection(data) {
    const zones = data.shot_zones || {};
    const zoneLabels = {
      1: "Oben Links",
      2: "Oben Mitte",
      3: "Oben Rechts",
      4: "Mitte Links",
      5: "Mitte",
      6: "Mitte Rechts",
      7: "Unten Links",
      8: "Unten Mitte",
      9: "Unten Rechts",
    };

    const mode = state.shotViewMode;
    let cellsSvg = "";
    const cellW = 104;
    const cellH = 66;
    const startX = 14;
    const startY = 14;

    for (let z = 1; z <= 9; z++) {
      const info = zones[String(z)] || zones[z] || { saves: 0, goals_against: 0, goals: 0, misses: 0, total: 0, save_pct: null };
      const col = (z - 1) % 3;
      const row = Math.floor((z - 1) / 3);
      const x = startX + col * cellW;
      const y = startY + row * cellH;

      const gkTotal = Number((info.saves || 0) + (info.goals_against || 0));
      const atkTotal = Number((info.goals || 0) + (info.misses || 0));
      const total = mode === "save" ? gkTotal : atkTotal;
      const pct =
        mode === "save"
          ? info.save_pct !== undefined && info.save_pct !== null
            ? Number(info.save_pct)
            : gkTotal > 0
              ? (info.saves / gkTotal) * 100
              : null
          : atkTotal > 0
            ? (info.goals / atkTotal) * 100
            : null;
      const fill = zoneColor(pct, total, mode);
      const mainText = total > 0 && pct !== null ? `${Math.round(pct)} %` : "–";
      const subText =
        mode === "save"
          ? `${info.saves || 0} P / ${info.goals_against || 0} GT`
          : `${info.goals || 0} T / ${info.misses || 0} F`;

      cellsSvg += `
        <g>
          <rect x="${x + 2}" y="${y + 2}" width="${cellW - 4}" height="${cellH - 4}" rx="6" fill="${fill}" stroke="#334155" stroke-width="1.5" />
          <text x="${x + cellW / 2}" y="${y + 20}" text-anchor="middle" fill="#cbd5e1" font-size="9.5">${zoneLabels[z]}</text>
          <text x="${x + cellW / 2}" y="${y + 40}" text-anchor="middle" fill="#f8fafc" font-size="16" font-weight="800">${mainText}</text>
          <text x="${x + cellW / 2}" y="${y + 56}" text-anchor="middle" fill="#e2e8f0" font-size="10">${subText}</text>
        </g>
      `;
    }

    const goalSvg = `
      <svg viewBox="0 0 340 226" style="width:100%;max-width:360px;background:#0a1120;border:1px solid var(--border,#243554);border-radius:10px;" role="img" aria-label="Aggregiertes 3x3 Saison-Wurfbild">
        <rect x="10" y="10" width="320" height="206" rx="8" fill="none" stroke="#e2e8f0" stroke-width="5" />
        <rect x="10" y="10" width="320" height="206" rx="8" fill="none" stroke="#ef4444" stroke-width="5" stroke-dasharray="16,16" />
        ${cellsSvg}
      </svg>
    `;

    const zoneRows = [];
    for (let z = 1; z <= 9; z++) {
      const info = zones[String(z)] || zones[z] || {};
      const gkTotal = Number((info.saves || 0) + (info.goals_against || 0));
      const atkTotal = Number((info.goals || 0) + (info.misses || 0));
      if (gkTotal === 0 && atkTotal === 0) continue;
      zoneRows.push(`
        <tr>
          <td style="font-weight:600;">${z}. ${zoneLabels[z]}</td>
          <td class="mono">${fmtNum(info.saves ?? 0)}</td>
          <td class="mono">${fmtNum(info.goals_against ?? 0)}</td>
          <td class="mono">${fmtPct(info.save_pct)}</td>
          <td class="mono">${fmtNum(info.goals ?? 0)} / ${fmtNum(atkTotal)}</td>
        </tr>
      `);
    }

    return `
      <div class="season-shotgrid">
        <div class="col" style="gap:8px;">
          <div class="row-wrap" style="justify-content:space-between;gap:6px;">
            <strong style="font-size:13px;">🥅 Aggregiertes Saison-Wurfbild (3×3)</strong>
            <div class="row no-print" style="gap:4px;">
              <button type="button" class="sm ${mode === "save" ? "active" : ""}" data-shot-mode="save">TW-Fangquote</button>
              <button type="button" class="sm ${mode === "attack" ? "active" : ""}" data-shot-mode="attack">Eigene Würfe</button>
            </div>
          </div>
          ${goalSvg}
          <div class="row-wrap small muted" style="gap:8px;">
            <span><span style="display:inline-block;width:10px;height:10px;border-radius:2px;background:rgba(34,197,94,0.55);margin-right:3px;"></span>Stark</span>
            <span><span style="display:inline-block;width:10px;height:10px;border-radius:2px;background:rgba(245,158,11,0.52);margin-right:3px;"></span>Mittel</span>
            <span><span style="display:inline-block;width:10px;height:10px;border-radius:2px;background:rgba(239,68,68,0.52);margin-right:3px;"></span>Fokus</span>
          </div>
        </div>
        <div class="col" style="gap:8px;">
          <strong style="font-size:13px;">📊 Zonen-Details</strong>
          ${
            zoneRows.length
              ? `
            <div class="season-table-wrap">
              <table class="season-table">
                <thead>
                  <tr><th>Zone</th><th>Paraden</th><th>Gegentore</th><th>Fangquote</th><th>Tore / Würfe</th></tr>
                </thead>
                <tbody>${zoneRows.join("")}</tbody>
              </table>
            </div>
          `
              : `<div class="season-empty" style="padding:18px;">Noch keine Würfe mit Torzone (1–9) in den ausgewählten Videos erfasst.</div>`
          }
        </div>
      </div>
    `;
  }

  function renderOpponentsSection(data) {
    const oppTags = Array.isArray(data.opponent_tags) ? data.opponent_tags : [];
    const oppTagsHtml = oppTags.length
      ? oppTags
          .map(
            (item) =>
              `<span class="badge amber">${escapeHtml(getTagLabel(item.tag))}: <strong>${fmtNum(item.count)}</strong></span>`,
          )
          .join("")
      : `<span class="muted small">Noch keine Gegner-Scouting-Tags in den gewählten Videos.</span>`;

    const opponents = Array.isArray(data.opponents) ? data.opponents : [];
    const opponentsHtml = opponents.length
      ? `
        <div class="season-opponent-grid">
          ${opponents
            .map((o) => {
              const dates = Array.isArray(o.match_dates) ? o.match_dates.map((dt) => escapeHtml(fmtDate(dt))).join(", ") : "";
              const topTags = Array.isArray(o.top_tags) ? o.top_tags : [];
              const tagsBadges = topTags
                .map((tg) => {
                  const tagKey = typeof tg === "string" ? tg : tg.tag;
                  const count = typeof tg === "object" && tg !== null ? tg.count : null;
                  return `<span class="chip">${escapeHtml(getTagLabel(tagKey))}${count !== null ? ` (${count})` : ""}</span>`;
                })
                .join("");
              const notesText = Array.isArray(o.notes)
                ? o.notes.filter(Boolean).join("\n")
                : String(o.notes || "").trim();
              return `
                <div class="season-opponent-card">
                  <div class="row" style="justify-content:space-between;gap:6px;">
                    <strong style="font-size:13.5px;">🎯 ${escapeHtml(o.opponent || "Unbekannter Gegner")}</strong>
                    <span class="badge blue">${fmtNum(o.games ?? 0)} Spiel${(o.games ?? 0) === 1 ? "" : "e"}</span>
                  </div>
                  ${dates ? `<div class="muted small">${dates}</div>` : ""}
                  <div class="row-wrap" style="gap:8px;font-size:11.5px;">
                    <span>Clips: <strong>${fmtNum(o.clips ?? 0)}</strong></span>
                    <span>Tore: <strong>${fmtNum(o.goals ?? 0)}</strong></span>
                    <span>Gegentore: <strong>${fmtNum(o.goals_against ?? 0)}</strong></span>
                  </div>
                  ${tagsBadges ? `<div class="clip-tags">${tagsBadges}</div>` : ""}
                  ${
                    notesText
                      ? `<div style="font-size:11.5px;background:#0d1526;border:1px solid var(--border,#243554);border-radius:6px;padding:6px 8px;white-space:pre-line;color:#cbd5e1;">${escapeHtml(notesText)}</div>`
                      : ""
                  }
                </div>
              `;
            })
            .join("")}
        </div>
      `
      : `<div class="season-empty">Keine Gegner-Einträge gefunden. Trage in den Video-Metadaten den Gegner-Namen und Scouting-Notizen ein.</div>`;

    return `
      <div class="col" style="gap:14px;">
        <div class="col" style="gap:6px;">
          <strong style="font-size:13px;">🎯 Häufigste Gegner-Scouting-Tags</strong>
          <div class="row-wrap" style="gap:6px;">${oppTagsHtml}</div>
          <div class="muted small">
            Tipp: Im Trainer-Modus unter <strong>„Gegner-Analyse / Scouting“</strong> kannst du Spielzüge, Schlüsselspieler, Wurftendenzen sowie Abwehr-, TW- und Rückzug-Schwächen direkt markieren und Notizen pflegen.
          </div>
        </div>
        <div class="col" style="gap:8px;">
          <strong style="font-size:13px;">📋 Gegner-Scouting-Zusammenfassung</strong>
          ${opponentsHtml}
        </div>
      </div>
    `;
  }

  function renderCrossTeamSection(data) {
    const profile = data.cross_team_profile;
    if (!profile) {
      return `
        <div class="season-empty">
          Wähle oben einen Spieler aus und klicke auf <strong>„Auswerten“</strong>, um seine Statistiken über Verein & Auswahl zu vergleichen.
        </div>
      `;
    }

    const player = profile.player || {};
    const memberships = Array.isArray(player.memberships) ? player.memberships : [];
    const byTeam = Array.isArray(profile.by_team) ? profile.by_team : [];
    const history = Array.isArray(profile.game_history) ? profile.game_history : [];
    const posStr = String(player.position || "").toUpperCase();
    const isGk = posStr.includes("TW") || posStr.includes("TOR") || byTeam.some((t) => (t.saves || 0) > 0);

    // Aggregate all unique jersey numbers used across teams/memberships/history
    const jerseyChips = [];
    const seenKeys = new Set();
    byTeam.forEach((t) => {
      const nums = Array.isArray(t.jersey_numbers_used) && t.jersey_numbers_used.length > 0 ? t.jersey_numbers_used : [];
      const key = `${t.team_id}:${nums.join(",")}`;
      if (!seenKeys.has(key)) {
        seenKeys.add(key);
        jerseyChips.push({
          team: t.team_name || `Team #${t.team_id}`,
          nums: nums.length > 0 ? nums.map((n) => `#${n}`).join(" / ") : "–",
          games: t.games ?? 0,
        });
      }
    });
    memberships.forEach((m) => {
      const alreadyInByTeam = byTeam.some((t) => Number(t.team_id) === Number(m.team_id));
      if (!alreadyInByTeam) {
        jerseyChips.push({
          team: m.team_name || `Team #${m.team_id}`,
          nums: m.jersey_number !== null && m.jersey_number !== undefined ? `#${m.jersey_number}` : "–",
          games: 0,
        });
      }
    });

    const teamComparisonRows = byTeam
      .map((t) => {
        const nums =
          Array.isArray(t.jersey_numbers_used) && t.jersey_numbers_used.length > 0
            ? t.jersey_numbers_used.map((n) => `#${escapeHtml(n)}`).join(", ")
            : "–";
        return `
          <tr>
            <td style="font-weight:700;">${escapeHtml(t.team_name || `Team #${t.team_id}`)}</td>
            <td><span class="cross-team-jersey-chip">${nums}</span></td>
            <td class="mono">${fmtNum(t.games ?? 0)}</td>
            <td class="mono">${fmtNum(t.clips ?? 0)}</td>
            <td class="mono">${fmtNum(t.goals ?? 0)}</td>
            <td class="mono">${fmtPct(t.shot_pct)} <span class="muted small">(${fmtNum(t.goals ?? 0)}/${fmtNum(t.shots ?? 0)})</span></td>
            <td class="mono">${fmtPct(t.save_pct)}</td>
            <td class="mono">${fmtNum(t.assists ?? 0)}</td>
            <td class="mono">${fmtNum(t.tech_errors ?? 0)}</td>
            <td class="mono">${fmtNum(t.fouls ?? 0)}</td>
            <td class="mono">${fmtNum(t.steals ?? 0)}</td>
            <td class="mono">${fmtPct(t.good_pct)}</td>
            <td class="mono">${t.quality_score !== null && t.quality_score !== undefined ? fmtNum(t.quality_score, 0) : "–"}</td>
          </tr>
        `;
      })
      .join("");

    const allowedMetrics = isGk
      ? ["save_pct", "quality_score", "saves", "tech_errors", "fouls"]
      : ["shot_pct", "quality_score", "goals", "tech_errors", "fouls"];
    const defaultMetric = isGk ? "save_pct" : "shot_pct";
    let activeMetric = allowedMetrics.includes(state.crossTeamChartMetric) ? state.crossTeamChartMetric : defaultMetric;
    if (
      activeMetric === "save_pct" &&
      !history.some((h) => h.save_pct !== null && h.save_pct !== undefined) &&
      history.some((h) => h.shot_pct !== null && h.shot_pct !== undefined)
    ) {
      activeMetric = "shot_pct";
    }

    const chartPoints = history.map((h, idx) => {
      const jerseyTag = h.jersey_number_in_game !== null && h.jersey_number_in_game !== undefined ? ` #${h.jersey_number_in_game}` : "";
      const teamLabel = `${h.team_name || "Team"}${jerseyTag}`;
      return {
        date: h.match_date || h.sort_date,
        shortLabel: h.opponent || h.title || `Spiel ${idx + 1}`,
        fullLabel: `${h.opponent ? `vs. ${h.opponent}` : h.title || `Spiel ${idx + 1}`} · ${teamLabel}`,
        value: h[activeMetric],
        detail: `${teamLabel} • ${h.clips ?? 0} Clips`,
      };
    });

    const historyRows = history
      .map((h) => {
        const jerseyStr =
          h.jersey_number_in_game !== null && h.jersey_number_in_game !== undefined ? `#${escapeHtml(h.jersey_number_in_game)}` : "–";
        return `
          <tr>
            <td>${escapeHtml(fmtDate(h.match_date || h.sort_date))}</td>
            <td style="font-weight:600;">${escapeHtml(h.team_name || "–")}</td>
            <td><span class="season-jersey">${jerseyStr}</span></td>
            <td>${escapeHtml(h.opponent || h.title || `Video #${h.video_id}`)}</td>
            <td class="mono">${fmtNum(h.clips ?? 0)}</td>
            <td class="mono">${fmtNum(h.goals ?? 0)}</td>
            <td class="mono">${fmtPct(h.shot_pct)}</td>
            <td class="mono">${fmtPct(h.save_pct)}</td>
            <td class="mono">${fmtNum(h.tech_errors ?? 0)}</td>
            <td class="mono">${fmtNum(h.fouls ?? 0)}</td>
            <td class="mono">${h.quality_score !== null && h.quality_score !== undefined ? fmtNum(h.quality_score, 0) : "–"}</td>
          </tr>
        `;
      })
      .join("");

    return `
      <div class="cross-team-banner">
        <div class="row-wrap" style="justify-content:space-between;gap:10px;">
          <div>
            <div style="font-size:17px;font-weight:800;">🌍 ${escapeHtml(player.name || "Spieler")} — Alle Teams im Vergleich</div>
            <div class="muted small">
              ${escapeHtml(player.position || "Feldspieler")}${player.handedness ? ` • Wurfhand: ${escapeHtml(player.handedness)}` : ""}
              • ${fmtNum(profile.teams_count ?? byTeam.length)} Mannschaften • ${fmtNum(profile.total_games ?? history.length)} Spiele
            </div>
          </div>
          <span class="badge blue">Team-übergreifende Analyse</span>
        </div>
        <div class="cross-team-badges">
          <span class="muted small" style="font-weight:600;">Teams & Trikotnummern:</span>
          ${
            jerseyChips.length > 0
              ? jerseyChips
                  .map(
                    (c) =>
                      `<span class="cross-team-jersey-chip">${escapeHtml(c.team)} <strong>${escapeHtml(c.nums)}</strong>${c.games ? ` <span class="muted">(${c.games} Sp.)</span>` : ""}</span>`,
                  )
                  .join("")
              : `<span class="muted small">Noch keine Mannschaftszuordnungen.</span>`
          }
        </div>
      </div>

      <div class="col" style="gap:6px;">
        <strong style="font-size:13px;">⚖️ Direktvergleich je Mannschaft (Verein vs. Auswahl)</strong>
        ${
          byTeam.length > 0
            ? `
          <div class="season-table-wrap">
            <table class="season-table">
              <thead>
                <tr>
                  <th>Mannschaft</th>
                  <th>Trikot-Nr.</th>
                  <th>Spiele</th>
                  <th>Clips</th>
                  <th>Tore</th>
                  <th>Wurfquote</th>
                  <th>Fangquote</th>
                  <th>Assists</th>
                  <th>TF</th>
                  <th>Fouls</th>
                  <th>Ballgew.</th>
                  <th>Stark %</th>
                  <th>Score</th>
                </tr>
              </thead>
              <tbody>${teamComparisonRows}</tbody>
            </table>
          </div>
        `
            : `<div class="season-empty" style="padding:16px;">Noch keine Spiele in den ausgewählten Teams vorhanden.</div>`
        }
      </div>

      <div class="season-chart-wrap">
        <div class="row-wrap" style="justify-content:space-between;gap:8px;">
          <strong style="font-size:13px;">📈 Gemeinsame Entwicklung über alle Spiele: ${escapeHtml(METRIC_META[activeMetric]?.label || "")}</strong>
          <div class="row-wrap no-print" style="gap:5px;">
            ${allowedMetrics
              .map(
                (m) =>
                  `<button type="button" class="sm ${activeMetric === m ? "active" : ""}" data-crossteam-metric="${m}">${escapeHtml(METRIC_META[m].label)}</button>`,
              )
              .join("")}
          </div>
        </div>
        ${buildLineChartSvg(chartPoints, activeMetric, `crossteam_${player.id || "p"}`)}
      </div>

      ${
        history.length > 0
          ? `
        <div class="col" style="gap:6px;">
          <strong style="font-size:13px;">🗂 Alle Spiele chronologisch (inkl. Team & Trikotnummer)</strong>
          <div class="season-table-wrap">
            <table class="season-table">
              <thead>
                <tr>
                  <th>Datum</th>
                  <th>Mannschaft</th>
                  <th>Nr.</th>
                  <th>Gegner / Spiel</th>
                  <th>Clips</th>
                  <th>Tore</th>
                  <th>Wurfquote</th>
                  <th>Fangquote</th>
                  <th>TF</th>
                  <th>Fouls</th>
                  <th>Score</th>
                </tr>
              </thead>
              <tbody>${historyRows}</tbody>
            </table>
          </div>
        </div>
      `
          : ""
      }
    `;
  }

  function renderImpactDeltaBadge(deltaObj, unit = "", higherIsBetter = true) {
    if (!deltaObj || (deltaObj.delta === null && deltaObj.pct_change === null)) {
      return `<span class="trend-badge trend-flat">–</span>`;
    }
    const delta = deltaObj.delta !== null && deltaObj.delta !== undefined ? Number(deltaObj.delta) : null;
    const pctChange = deltaObj.pct_change !== null && deltaObj.pct_change !== undefined ? Number(deltaObj.pct_change) : null;
    let isImprovement = deltaObj.is_improvement;
    if (isImprovement === undefined || isImprovement === null) {
      if (delta !== null && Math.abs(delta) >= 0.05) {
        isImprovement = higherIsBetter ? delta > 0 : delta < 0;
      }
    }

    const isFlat = delta !== null && Math.abs(delta) < 0.05 && (pctChange === null || Math.abs(pctChange) < 0.5);
    const cls = isFlat ? "trend-flat" : isImprovement === true ? "trend-up" : isImprovement === false ? "trend-down" : "trend-flat";
    const arrow = isFlat ? "→" : delta !== null ? (delta > 0 ? "↑" : "↓") : "→";
    const sign = isFlat ? "±" : delta !== null && delta > 0 ? "+" : "";
    const decimals = unit === "%" || (delta !== null && Math.abs(delta % 1) > 0.01) ? 1 : 0;
    const mainStr = delta !== null ? `${sign}${fmtNum(isFlat ? 0 : delta, decimals)}${unit === "%" ? " %" : ""}` : "–";
    const pctStr =
      !isFlat && pctChange !== null && !Number.isNaN(pctChange) && unit !== "%"
        ? ` (${pctChange > 0 ? "+" : ""}${fmtNum(pctChange, 0)} %)`
        : "";
    const statusText = isFlat ? "unverändert" : isImprovement === true ? "besser" : isImprovement === false ? "schlechter" : "";
    return `<span class="trend-badge ${cls}" title="${escapeHtml(statusText)}">${escapeHtml(mainStr + pctStr)} ${arrow}</span>`;
  }

  function renderInsightsAndImpactSection(data) {
    const insights = Array.isArray(data.auto_insights) ? data.auto_insights : [];
    const impactList = Array.isArray(data.on_off_impact) ? data.on_off_impact : [];

    const categoryLabels = {
      on_off: "Mit/Ohne",
      trend: "Trend",
      team: "Team",
    };

    const insightsHtml =
      insights.length > 0
        ? `
          <div class="season-insights-grid">
            ${insights
              .map((ins) => {
                const kind = ins.kind === "positive" || ins.kind === "warning" ? ins.kind : "info";
                const icon = kind === "positive" ? "✅" : kind === "warning" ? "⚠️" : "ℹ️";
                const cat = categoryLabels[ins.category] || "Analyse";
                const hasImpactPlayer =
                  ins.player_id !== null &&
                  ins.player_id !== undefined &&
                  impactList.some((p) => Number(p.player_id) === Number(ins.player_id));
                return `
                  <div class="insight-card insight-${kind} ${hasImpactPlayer ? "clickable" : ""}" ${hasImpactPlayer ? `data-select-impact-player="${Number(ins.player_id)}" title="Klicken für Mit/Ohne-Details"` : ""}>
                    <div class="row" style="justify-content:space-between;gap:6px;align-items:flex-start;">
                      <strong style="font-size:12.8px;line-height:1.25;">${icon} ${escapeHtml(ins.title || "Erkenntnis")}</strong>
                      <span class="badge ${kind === "positive" ? "green" : kind === "warning" ? "amber" : "blue"}" style="font-size:10px;white-space:nowrap;">${escapeHtml(cat)}</span>
                    </div>
                    <div style="font-size:12.2px;line-height:1.4;color:#e2e8f0;">${escapeHtml(ins.text || "")}</div>
                    <div class="muted small" style="display:flex;flex-wrap:wrap;gap:6px;align-items:center;margin-top:2px;">
                      ${ins.confidence_label ? `<span class="chip" style="font-size:10px;padding:1px 6px;">${escapeHtml(ins.confidence_label)}</span>` : ""}
                      ${ins.sample_note ? `<span>${escapeHtml(ins.sample_note)}</span>` : ""}
                    </div>
                  </div>
                `;
              })
              .join("")}
          </div>
        `
        : `<div class="season-empty" style="padding:18px;">Noch zu wenig Daten für automatische Trainer-Erkenntnisse. Wähle mehrere Spiele oder markiere mehr Clips/Einsatzzeiten.</div>`;

    let impactBodyHtml = "";
    if (impactList.length === 0) {
      impactBodyHtml = `
        <div class="season-empty" style="padding:20px;">
          Noch keine Mit/Ohne-Spieler-Daten vorhanden. Ordne Clips einzelnen Spielern zu oder markiere im Editor über <strong>„Auf dem Feld“</strong> die Einsatzzeiten (Stints).
        </div>
      `;
    } else {
      const selected =
        impactList.find((item) => Number(item.player_id) === Number(state.selectedImpactPlayerId)) || impactList[0];
      const isStints = selected.basis === "stints";
      const wm = selected.with_metrics || {};
      const om = selected.without_metrics || {};
      const deltas = selected.deltas || {};
      const pName = selected.name || `Spieler #${selected.player_id}`;
      const pNum = selected.jersey_number !== null && selected.jersey_number !== undefined ? `#${selected.jersey_number} ` : "";

      const pillsHtml = impactList
        .slice(0, 14)
        .map(
          (item) =>
            `<button type="button" class="sm ${Number(item.player_id) === Number(selected.player_id) ? "active" : ""}" data-impact-player="${Number(item.player_id)}">#${escapeHtml(item.jersey_number ?? "?")} ${escapeHtml(item.name || "Spieler")}</button>`,
        )
        .join("");

      const dropdownHtml =
        impactList.length > 6
          ? `
            <select id="seasonImpactPlayerSelect" style="min-width:210px;">
              ${impactList
                .map(
                  (item) =>
                    `<option value="${Number(item.player_id)}" ${Number(item.player_id) === Number(selected.player_id) ? "selected" : ""}>#${escapeHtml(item.jersey_number ?? "?")} ${escapeHtml(item.name || "Spieler")} (${fmtNum(item.with_clips ?? 0)} mit / ${fmtNum(item.without_clips ?? 0)} ohne)</option>`,
                )
                .join("")}
            </select>
          `
          : "";

      const metricRows = [
        {
          label: "Technische Fehler",
          hint: "pro 10 Szenen · weniger = besser",
          withVal: fmtNum(wm.tech_errors_rate, 1),
          withSub: `${fmtNum(wm.tech_errors ?? 0)} gesamt${isStints && wm.tech_errors_per_10min !== null && wm.tech_errors_per_10min !== undefined ? ` • ${fmtNum(wm.tech_errors_per_10min, 1)}/10 Min.` : ""}`,
          withoutVal: fmtNum(om.tech_errors_rate, 1),
          withoutSub: `${fmtNum(om.tech_errors ?? 0)} gesamt${isStints && om.tech_errors_per_10min !== null && om.tech_errors_per_10min !== undefined ? ` • ${fmtNum(om.tech_errors_per_10min, 1)}/10 Min.` : ""}`,
          deltaObj: deltas.tech_errors_rate,
          unit: "",
          higherIsBetter: false,
        },
        {
          label: "Fouls / Strafen",
          hint: "Foul, 2 Min., 7m · pro 10 Szenen · weniger = besser",
          withVal: fmtNum(wm.fouls_rate, 1),
          withSub: `${fmtNum(wm.fouls ?? 0)} gesamt${isStints && wm.fouls_per_10min !== null && wm.fouls_per_10min !== undefined ? ` • ${fmtNum(wm.fouls_per_10min, 1)}/10 Min.` : ""}`,
          withoutVal: fmtNum(om.fouls_rate, 1),
          withoutSub: `${fmtNum(om.fouls ?? 0)} gesamt${isStints && om.fouls_per_10min !== null && om.fouls_per_10min !== undefined ? ` • ${fmtNum(om.fouls_per_10min, 1)}/10 Min.` : ""}`,
          deltaObj: deltas.fouls_rate,
          unit: "",
          higherIsBetter: false,
        },
        {
          label: "Wurfquote %",
          hint: "höher = besser",
          withVal: fmtPct(wm.shot_pct),
          withSub: `${fmtNum(wm.goals ?? 0)} / ${fmtNum(wm.shots ?? 0)} Würfe`,
          withoutVal: fmtPct(om.shot_pct),
          withoutSub: `${fmtNum(om.goals ?? 0)} / ${fmtNum(om.shots ?? 0)} Würfe`,
          deltaObj: deltas.shot_pct,
          unit: "%",
          higherIsBetter: true,
        },
        {
          label: "Tore",
          hint: "pro 10 Szenen · höher = besser",
          withVal: fmtNum(wm.goals_rate, 1),
          withSub: `${fmtNum(wm.goals ?? 0)} Tore${isStints && wm.goals_per_10min !== null && wm.goals_per_10min !== undefined ? ` • ${fmtNum(wm.goals_per_10min, 1)}/10 Min.` : ""}`,
          withoutVal: fmtNum(om.goals_rate, 1),
          withoutSub: `${fmtNum(om.goals ?? 0)} Tore${isStints && om.goals_per_10min !== null && om.goals_per_10min !== undefined ? ` • ${fmtNum(om.goals_per_10min, 1)}/10 Min.` : ""}`,
          deltaObj: deltas.goals_rate,
          unit: "",
          higherIsBetter: true,
        },
        {
          label: "Ballgewinne",
          hint: "pro 10 Szenen · höher = besser",
          withVal: fmtNum(wm.steals_rate, 1),
          withSub: `${fmtNum(wm.steals ?? 0)} gesamt${isStints && wm.steals_per_10min !== null && wm.steals_per_10min !== undefined ? ` • ${fmtNum(wm.steals_per_10min, 1)}/10 Min.` : ""}`,
          withoutVal: fmtNum(om.steals_rate, 1),
          withoutSub: `${fmtNum(om.steals ?? 0)} gesamt${isStints && om.steals_per_10min !== null && om.steals_per_10min !== undefined ? ` • ${fmtNum(om.steals_per_10min, 1)}/10 Min.` : ""}`,
          deltaObj: deltas.steals_rate,
          unit: "",
          higherIsBetter: true,
        },
        {
          label: "Gegentore",
          hint: "pro 10 Szenen · weniger = besser",
          withVal: fmtNum(wm.goals_against_rate, 1),
          withSub: `${fmtNum(wm.goals_against ?? 0)} gesamt${isStints && wm.goals_against_per_10min !== null && wm.goals_against_per_10min !== undefined ? ` • ${fmtNum(wm.goals_against_per_10min, 1)}/10 Min.` : ""}`,
          withoutVal: fmtNum(om.goals_against_rate, 1),
          withoutSub: `${fmtNum(om.goals_against ?? 0)} gesamt${isStints && om.goals_against_per_10min !== null && om.goals_against_per_10min !== undefined ? ` • ${fmtNum(om.goals_against_per_10min, 1)}/10 Min.` : ""}`,
          deltaObj: deltas.goals_against_rate,
          unit: "",
          higherIsBetter: false,
        },
        {
          label: "Qualitäts-Score",
          hint: "0–100 · höher = besser",
          withVal: wm.quality_score !== null && wm.quality_score !== undefined ? fmtNum(wm.quality_score, 0) : "–",
          withSub: `${fmtPct(wm.good_pct)} Stark`,
          withoutVal: om.quality_score !== null && om.quality_score !== undefined ? fmtNum(om.quality_score, 0) : "–",
          withoutSub: `${fmtPct(om.good_pct)} Stark`,
          deltaObj: deltas.quality_score,
          unit: "",
          higherIsBetter: true,
        },
      ];

      const minutesWith =
        isStints && selected.with_minutes !== null && selected.with_minutes !== undefined
          ? ` • ${fmtNum(selected.with_minutes, 1)} Min.`
          : "";
      const minutesWithout =
        isStints && selected.without_minutes !== null && selected.without_minutes !== undefined
          ? ` • ${fmtNum(selected.without_minutes, 1)} Min.`
          : "";

      const basisTitle = isStints
        ? "✅ Exakte Einsatzzeiten (Stints)"
        : "ℹ️ Szenen-Heuristik – Tipp: Im Editor ‚Auf dem Feld‘ markieren";
      const basisNote =
        selected.basis_note ||
        (isStints
          ? "Clips werden exakt über die gespeicherten Einsatz-Intervalle auf dem Feld zugeordnet."
          : "Es liegen noch keine Stints vor – genutzt wird ein Aktivitätsfenster (±90 s) rund um erfasste Szenen dieses Spielers.");

      const highlights = Array.isArray(selected.highlights) ? selected.highlights : [];

      impactBodyHtml = `
        <div class="col" style="gap:10px;">
          <div class="row-wrap no-print" style="justify-content:space-between;gap:8px;">
            <div class="onoff-player-pills">${pillsHtml}</div>
            ${dropdownHtml}
          </div>

          <div class="onoff-basis-banner ${isStints ? "is-stints" : "is-heuristic"}">
            <span><strong>${basisTitle}</strong></span>
            <span>${escapeHtml(basisNote)}</span>
          </div>

          <div class="onoff-card">
            <div class="onoff-header">
              <div class="row" style="gap:10px;">
                <span class="season-jersey" style="min-width:34px;height:30px;font-size:13px;">#${escapeHtml(selected.jersey_number ?? "?")}</span>
                <div>
                  <div style="font-size:15.5px;font-weight:800;">${escapeHtml(pName)}</div>
                  <div class="muted small">
                    ${escapeHtml(selected.position || "Feldspieler")} • Basis: ${fmtNum(selected.with_clips ?? 0)} Szenen mit${escapeHtml(minutesWith)} / ${fmtNum(selected.without_clips ?? 0)} ohne${escapeHtml(minutesWithout)}
                  </div>
                </div>
              </div>
              <span class="badge ${isStints ? "green" : "amber"}">${escapeHtml(selected.basis_label || (isStints ? "Exakte Stints" : "Szenen-Heuristik"))}</span>
            </div>

            ${
              highlights.length > 0
                ? `<div class="season-insight-list">${highlights.map((h) => `<span class="badge blue">${escapeHtml(h)}</span>`).join("")}</div>`
                : ""
            }

            <div class="onoff-grid">
              <div class="onoff-row onoff-row-head">
                <div>Kennzahl</div>
                <div>Mit ${escapeHtml(pNum + pName)}</div>
                <div>Ohne ${escapeHtml(pNum + pName)}</div>
                <div>Delta / Wirkung</div>
              </div>
              ${metricRows
                .map(
                  (r) => `
                <div class="onoff-row">
                  <div>
                    <strong style="color:#f1f5f9;">${escapeHtml(r.label)}</strong>
                    <span class="muted small">${escapeHtml(r.hint)}</span>
                  </div>
                  <div>
                    <strong class="mono" style="font-size:14px;">${escapeHtml(r.withVal)}</strong>
                    <span class="muted small">${escapeHtml(r.withSub)}</span>
                  </div>
                  <div>
                    <strong class="mono" style="font-size:14px;color:#cbd5e1;">${escapeHtml(r.withoutVal)}</strong>
                    <span class="muted small">${escapeHtml(r.withoutSub)}</span>
                  </div>
                  <div>
                    ${renderImpactDeltaBadge(r.deltaObj, r.unit, r.higherIsBetter)}
                  </div>
                </div>
              `,
                )
                .join("")}
            </div>
          </div>
        </div>
      `;
    }

    return `
      <div class="col" style="gap:16px;">
        <div class="col" style="gap:8px;">
          <div class="row-wrap" style="justify-content:space-between;gap:8px;">
            <strong style="font-size:13.5px;">💡 Automatische Trainer-Erkenntnisse</strong>
            <span class="muted small">Sortiert nach Aussagekraft & Stichprobengröße</span>
          </div>
          ${insightsHtml}
        </div>
        <div class="col" style="gap:8px;">
          <strong style="font-size:13.5px;">👥 Mit / Ohne Spieler-Vergleich (On/Off-Impact)</strong>
          ${impactBodyHtml}
        </div>
      </div>
    `;
  }

  function render() {
    const content = document.getElementById("seasonModalContent");
    if (!content) return;

    const modeSwitchHtml = renderModeSwitch();
    const pickerHtml = renderVideoPicker();
    let bodyHtml = "";

    if (state.loading) {
      bodyHtml = `<div class="season-empty">⏳ Berechne Saison-Statistiken, Erkenntnisse, Mit/Ohne-Impact & Trends …</div>`;
    } else if (state.error) {
      bodyHtml = `<div class="season-empty" style="border-color:rgba(239,68,68,0.5);color:#fca5a5;">${escapeHtml(state.error)}</div>`;
    } else if (!state.data) {
      bodyHtml = `<div class="season-empty">Wähle oben ${state.viewMode === "cross_team" ? "einen Spieler" : "die gewünschten Spiele"} aus und klicke auf <strong>„Auswerten“</strong>.</div>`;
    } else {
      const d = state.data;
      const isCrossTeam = state.viewMode === "cross_team" && Boolean(d.cross_team_profile);
      const insightCount = Array.isArray(d.auto_insights) ? d.auto_insights.length : 0;

      const tabBtns = `
        <div class="season-tabs no-print">
          <button type="button" class="sm ${state.activeTab === "overview" ? "active" : ""}" data-season-tab="overview">
            ${isCrossTeam ? "🌍 Team-Vergleich & Entwicklung" : "📈 Mannschaft & Trend"}
          </button>
          <button type="button" class="sm ${state.activeTab === "insights" ? "active" : ""}" data-season-tab="insights">
            💡 Erkenntnisse & Mit/Ohne (${insightCount})
          </button>
          <button type="button" class="sm ${state.activeTab === "players" ? "active" : ""}" data-season-tab="players">
            👥 Einzelspieler (${(d.players || []).length})
          </button>
          <button type="button" class="sm ${state.activeTab === "zones" ? "active" : ""}" data-season-tab="zones">
            🥅 Wurfbild 3×3
          </button>
          <button type="button" class="sm ${state.activeTab === "opponents" ? "active" : ""}" data-season-tab="opponents">
            🎯 Gegner-Scouting (${(d.opponents || []).length})
          </button>
        </div>
      `;

      const overviewHtml = isCrossTeam
        ? `
          <div class="season-print-section season-tab-panel ${state.activeTab === "overview" ? "" : "hidden"}">
            ${renderCrossTeamSection(d)}
          </div>
        `
        : `
          <div class="season-print-section season-tab-panel ${state.activeTab === "overview" ? "" : "hidden"}">
            ${renderComparisonBanner(d)}
            ${renderKpiCards(d)}
            ${renderTeamChart(d)}
            ${renderPlaysSummary(d)}
            ${renderGamesTable(d)}
          </div>
        `;

      const insightsHtml = `
        <div class="season-print-section season-tab-panel ${state.activeTab === "insights" ? "" : "hidden"}">
          ${renderInsightsAndImpactSection(d)}
        </div>
      `;

      const playersHtml = `
        <div class="season-print-section season-tab-panel ${state.activeTab === "players" ? "" : "hidden"}">
          ${renderPlayersSection(d)}
        </div>
      `;

      const zonesHtml = `
        <div class="season-print-section season-tab-panel ${state.activeTab === "zones" ? "" : "hidden"}">
          ${buildShotZonesSection(d)}
        </div>
      `;

      const opponentsHtml = `
        <div class="season-print-section season-tab-panel ${state.activeTab === "opponents" ? "" : "hidden"}">
          ${renderOpponentsSection(d)}
        </div>
      `;

      bodyHtml = `${tabBtns}${overviewHtml}${insightsHtml}${playersHtml}${zonesHtml}${opponentsHtml}`;
    }

    content.innerHTML = `${modeSwitchHtml}${pickerHtml}${bodyHtml}`;
    wireContentHandlers(content);
  }

  function wireContentHandlers(content) {
    // Mode switcher (Team-Saison vs. Cross-Team)
    content.querySelectorAll("[data-season-mode]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const nextMode = btn.getAttribute("data-season-mode");
        if (nextMode === state.viewMode) return;
        state.viewMode = nextMode;
        state.error = null;
        state.data = null;
        if (nextMode === "cross_team") {
          state.activeTab = "overview";
          render();
          if (state.allPlayersGlobal.length === 0) {
            await loadAllPlayersGlobal();
          }
          if (!state.crossTeamPlayerId && state.allPlayersGlobal.length > 0) {
            state.crossTeamPlayerId = Number(state.allPlayersGlobal[0].id);
          }
          if (state.crossTeamPlayerId) {
            await loadCrossTeamVideos(state.crossTeamPlayerId, true);
            render();
            await fetchSeasonStats();
          } else {
            render();
          }
        } else {
          const teamVideos = state.activeTeamFilter
            ? state.allVideos.filter((v) => Number(v.team_id) === Number(state.activeTeamFilter))
            : [];
          const preselect = teamVideos.length > 0 ? teamVideos : state.allVideos;
          state.selectedVideoIds = new Set(preselect.map((v) => Number(v.id)));
          render();
          if (state.selectedVideoIds.size > 0) {
            await fetchSeasonStats();
          }
        }
      });
    });

    // Cross-Team player dropdown
    const crossPlayerSelect = content.querySelector("#seasonCrossTeamPlayerSelect");
    if (crossPlayerSelect) {
      crossPlayerSelect.addEventListener("change", async (ev) => {
        const nextId = Number(ev.target.value);
        if (!nextId) return;
        state.crossTeamPlayerId = nextId;
        state.selectedPlayerId = nextId;
        state.selectedImpactPlayerId = nextId;
        state.error = null;
        render();
        await loadCrossTeamVideos(nextId, true);
        render();
        await fetchSeasonStats();
      });
    }

    // Video checkboxes
    content.querySelectorAll(".season-video-cb").forEach((cb) => {
      cb.addEventListener("change", () => {
        const id = Number(cb.value);
        if (cb.checked) state.selectedVideoIds.add(id);
        else state.selectedVideoIds.delete(id);
        const lbl = cb.closest(".season-video-item");
        if (lbl) lbl.classList.toggle("checked", cb.checked);
        const sourceVideos = state.viewMode === "cross_team" ? state.crossTeamVideos : state.allVideos;
        const badge = content.querySelector("#seasonVideoCountBadge");
        if (badge) badge.textContent = `${state.selectedVideoIds.size} von ${sourceVideos.length}`;
        const isCrossTeam = state.viewMode === "cross_team" && Boolean(state.crossTeamPlayerId);
        const evalBtn = content.querySelector('[data-season-action="evaluate"]');
        if (evalBtn) evalBtn.disabled = (!isCrossTeam && state.selectedVideoIds.size === 0) || state.loading;
        const csvBtn = content.querySelector('[data-season-action="export-csv"]');
        if (csvBtn) csvBtn.disabled = (!isCrossTeam && state.selectedVideoIds.size === 0) || state.exportingCsv;
      });
    });

    // Action buttons
    content.querySelectorAll("[data-season-label]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const lbl = btn.getAttribute("data-season-label") || "";
        state.activeLabelFilter = lbl;
        if (!lbl) {
          state.selectedVideoIds = new Set(state.allVideos.map((v) => Number(v.id)));
        } else {
          state.selectedVideoIds = new Set(
            state.allVideos
              .filter((v) => Array.isArray(v.labels) && v.labels.some((x) => x.toLowerCase() === lbl.toLowerCase()))
              .map((v) => Number(v.id)),
          );
        }
        render();
        if (state.selectedVideoIds.size > 0) fetchSeasonStats();
      });
    });

    content.querySelectorAll("[data-season-action]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const act = btn.getAttribute("data-season-action");
        const sourceVideos = state.viewMode === "cross_team" ? state.crossTeamVideos : state.allVideos;
        if (act === "select-all") {
          state.selectedVideoIds = new Set(sourceVideos.map((v) => Number(v.id)));
          render();
        } else if (act === "select-none") {
          state.selectedVideoIds.clear();
          render();
        } else if (act === "select-team") {
          const teamId = getCurrentTeamId();
          state.selectedVideoIds = new Set(
            state.allVideos.filter((v) => Number(v.team_id) === Number(teamId)).map((v) => Number(v.id)),
          );
          render();
        } else if (act === "evaluate") {
          fetchSeasonStats();
        } else if (act === "export-csv") {
          handleExportCsv();
        } else if (act === "print") {
          window.print();
        } else if (act === "close-player") {
          state.selectedPlayerId = null;
          render();
        }
      });
    });

    // Tabs
    content.querySelectorAll("[data-season-tab]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.activeTab = btn.getAttribute("data-season-tab");
        render();
      });
    });

    // Team chart metric switcher
    content.querySelectorAll("[data-chart-metric]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.chartMetric = btn.getAttribute("data-chart-metric");
        render();
      });
    });

    // Cross-Team chart metric switcher
    content.querySelectorAll("[data-crossteam-metric]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.crossTeamChartMetric = btn.getAttribute("data-crossteam-metric");
        render();
      });
    });

    // Impact player pills / insight cards / dropdown
    content.querySelectorAll("[data-impact-player], [data-select-impact-player]").forEach((el) => {
      el.addEventListener("click", () => {
        const pid = Number(el.getAttribute("data-impact-player") || el.getAttribute("data-select-impact-player"));
        if (!pid) return;
        state.selectedImpactPlayerId = pid;
        render();
      });
    });
    const impactSelect = content.querySelector("#seasonImpactPlayerSelect");
    if (impactSelect) {
      impactSelect.addEventListener("change", (ev) => {
        const pid = Number(ev.target.value);
        if (!pid) return;
        state.selectedImpactPlayerId = pid;
        render();
      });
    }

    // Player chart metric switcher
    content.querySelectorAll("[data-player-metric]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.playerChartMetric = btn.getAttribute("data-player-metric");
        render();
      });
    });

    // Shot view mode switcher
    content.querySelectorAll("[data-shot-mode]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.shotViewMode = btn.getAttribute("data-shot-mode");
        render();
      });
    });

    // Player filter buttons
    content.querySelectorAll("[data-player-filter]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.playerFilterMode = btn.getAttribute("data-player-filter");
        render();
      });
    });

    // Player search input
    const searchInput = content.querySelector("#seasonPlayerSearch");
    if (searchInput) {
      searchInput.addEventListener("input", (ev) => {
        state.playerSearch = ev.target.value;
        const caret = ev.target.selectionStart;
        render();
        const nextInput = document.getElementById("seasonPlayerSearch");
        if (nextInput) {
          nextInput.focus();
          try {
            nextInput.setSelectionRange(caret, caret);
          } catch (_e) {
            // ignore
          }
        }
      });
    }

    // Sortable table headers
    content.querySelectorAll("th.sortable[data-sort-key]").forEach((th) => {
      th.addEventListener("click", () => {
        const key = th.getAttribute("data-sort-key");
        if (state.sortKey === key) state.sortDir = state.sortDir === "asc" ? "desc" : "asc";
        else {
          state.sortKey = key;
          state.sortDir = key === "name" || key === "jersey_number" ? "asc" : "desc";
        }
        render();
      });
    });

    // Click player row to open detail card
    content.querySelectorAll("tr[data-open-player]").forEach((row) => {
      row.addEventListener("click", () => {
        state.selectedPlayerId = Number(row.getAttribute("data-open-player"));
        state.playerChartMetric = "auto";
        render();
      });
    });

    // SVG chart tooltips
    content.querySelectorAll(".season-chart-stage").forEach((stage) => {
      const tip = stage.querySelector(".season-chart-tooltip");
      if (!tip) return;
      stage.querySelectorAll(".season-chart-dot").forEach((dot) => {
        const showTip = () => {
          const x = dot.getAttribute("data-tip-x");
          const y = dot.getAttribute("data-tip-y");
          const title = dot.getAttribute("data-tip-title") || "";
          const sub = dot.getAttribute("data-tip-sub") || "";
          tip.style.left = `${x}%`;
          tip.style.top = `${y}%`;
          tip.innerHTML = `<div style="font-weight:700;">${escapeHtml(title)}</div><div class="muted">${escapeHtml(sub)}</div>`;
          tip.classList.remove("hidden");
        };
        const hideTip = () => tip.classList.add("hidden");
        dot.addEventListener("mouseenter", showTip);
        dot.addEventListener("focus", showTip);
        dot.addEventListener("mouseleave", hideTip);
        dot.addEventListener("blur", hideTip);
      });
    });
  }

  function _tr(deText, enText, ptPtText, ptBrText) {
    const lang = window.DavidI18n?.getLang?.() || "de";
    if (lang === "en") return enText;
    if (lang === "pt-PT") return ptPtText;
    if (lang === "pt-BR") return ptBrText;
    return deText;
  }

  function updateMetricMetaLabels() {
    METRIC_META.shot_pct.label = _tr("Wurfquote", "Shooting %", "Eficácia de remate", "Aproveitamento");
    METRIC_META.save_pct.label = _tr("Fangquote", "Save %", "Eficácia GR", "Defesas %");
    METRIC_META.quality_score.label = _tr("Qualitäts-Score", "Quality Score", "Pontuação Qualidade", "Score de Qualidade");
    METRIC_META.tech_errors.label = _tr("Tech. Fehler", "Tech. errors", "Erros técnicos", "Erros técnicos");
    METRIC_META.fouls.label = _tr("Fouls / Strafen", "Fouls / Penalties", "Faltas / Sanções", "Faltas / Punições");
    METRIC_META.goals.label = _tr("Tore", "Goals", "Golos", "Gols");
    METRIC_META.saves.label = _tr("Paraden", "Saves", "Defesas", "Defesas");
    METRIC_META.good_pct.label = _tr("Stark-Quote", "Strong %", "% Positivos", "% Positivos");
  }

  function refreshLang() {
    updateMetricMetaLabels();
    if (!state.isOpen) return;
    render();
    window.DavidI18n?.applyDom?.(document.getElementById("seasonModal"));
  }

  return { init, open, close, refreshLang };
})();
