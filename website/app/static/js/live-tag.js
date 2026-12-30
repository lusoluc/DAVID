/* DAVID 1.0 — 100% Offline Mobile/Tablet Live-Hallen-Tagger
 * Persists full match state, stopwatch, live tags & goalkeeper 3x3 shots in localStorage.
 * Strict glossary compliance across DE / EN / PT-PT (Andebol) / PT-BR (Handebol).
 */
(function () {
  "use strict";

  const STORAGE_KEY = "david_live_tag_state_v1";
  const SUPPORTED_LANGS = ["de", "en", "pt-PT", "pt-BR"];
  const HALF_DEFAULT_SEC = 1800; // 30:00

  const TAG_DEFS = [
    { key: "goal", icon: "⚽" },
    { key: "save", icon: "🧤" },
    { key: "miss", icon: "❌" },
    { key: "fast_break", icon: "⚡" },
    { key: "play", icon: "🎯" },
    { key: "defense", icon: "🛡️" },
    { key: "steal", icon: "🔄" },
    { key: "tech_fault", icon: "⚠" },
    { key: "seven_m", icon: "⏱" },
  ];

  // Canonical DB zone codes OL..UR
  const ZONE_CODES = ["OL", "OM", "OR", "ML", "MM", "MR", "UL", "UM", "UR"];
  const ORIGIN_CODES = ["LW", "LB", "CB", "RB", "RW", "PV", "7m"];

  // Built-in 4-language offline dictionary (zero network required!)
  const I18N = {
    de: {
      page_title: "DAVID Live-Hallen-Tagger",
      back_cabin: "← Kabine",
      match_placeholder: "Spiel / Gegner (z. B. vs. TV Muster)",
      half_1: "1. HZ",
      half_2: "2. HZ",
      start_h1: "▶ Anpfiff 1. HZ",
      start_h2: "▶ Anpfiff 2. HZ",
      start_h2_short: "▶ 2. HZ",
      pause: "⏸ Pause",
      resume: "▶ Weiter",
      confirm_reset: "Spieluhr zurücksetzen? (Tags bleiben erhalten)",
      tab_live: "⚡ Live-Tag",
      tab_gk: "🧤 Torwart Live",
      player_label: "Spieler # (optional)",
      custom_num_title: "Trikotnummer",
      log_heading: "Protokoll ({n})",
      undo: "↩ Undo",
      clear_all: "Alle Live-Tags und Torwart-Würfe löschen?",
      log_empty: "Noch keine Szenen getaggt. Tippe oben auf eine Aktion!",
      shooter_label: "Gegner-Schütze #",
      origin_label: "Wurfposition",
      zone_label: "Zielzone im Tor",
      out_save: "🧤 Parade",
      out_goal: "⚽ Gegentor",
      out_miss: "🧱 Vorbei/Block",
      gk_pick_zone: "Bitte zuerst eine Zielzone (3×3) antippen!",
      heatmap_heading: "Halbzeit-Heatmap ({n} Würfe)",
      kpi_pct: "Quote",
      kpi_saves: "Paraden",
      kpi_goals: "Gegentore",
      kpi_miss: "Vorbei/Block",
      opp_heading: "Pro Schütze",
      gk_empty: "Noch keine Torwart-Würfe erfasst.",
      btn_share: "📤 Teilen / .davidtags speichern",
      btn_send_pc: "📡 Direkt an DAVID-PC senden",
      toast_tagged: "{label} ({time})",
      toast_gk_saved: "{outcome} · {zone} ({origin})",
      toast_undone: "↩ Letzter Eintrag entfernt",
      toast_reset_ok: "↺ Uhr auf 00:00",
      toast_downloaded: "💾 {file} gespeichert",
      toast_shared: "📤 .davidtags geteilt",
      toast_pc_ok: "✅ An DAVID-PC gesendet!",
      toast_pc_err: "⚠ Kein Kontakt zum DAVID-PC — bitte .davidtags teilen!",
      toast_empty_export: "Noch keine Einträge zum Exportieren.",
      toast_wake_on: "☀ Display bleibt wach",
      toast_wake_off: "Display-Sperre normal",
      toast_wake_na: "Wake-Lock nicht verfügbar",
      unknown_shooter: "Ohne #",
      tags: {
        goal: "Tor",
        save: "Parade",
        miss: "Fehlwurf",
        fast_break: "Gegenstoß",
        play: "Spielzug",
        defense: "Abwehr",
        steal: "Ballgewinn",
        tech_fault: "Techn. Fehler",
        seven_m: "7m",
      },
      zones: { OL: "OL", OM: "OM", OR: "OR", ML: "ML", MM: "MM", MR: "MR", UL: "UL", UM: "UM", UR: "UR" },
      origins: { LW: "LA", LB: "RL", CB: "RM", RB: "RR", RW: "RA", PV: "KM", "7m": "7m" },
      outcomes: { save: "Parade", goal_against: "Gegentor", miss_block: "Vorbei/Block" },
    },
    en: {
      page_title: "DAVID Live Hall Tagger",
      back_cabin: "← Locker Room",
      match_placeholder: "Match / Opponent (e.g. vs. City HC)",
      half_1: "1st half",
      half_2: "2nd half",
      start_h1: "▶ Kick-off 1st half",
      start_h2: "▶ Kick-off 2nd half",
      start_h2_short: "▶ 2nd half",
      pause: "⏸ Pause",
      resume: "▶ Resume",
      confirm_reset: "Reset match clock? (Your tags stay saved)",
      tab_live: "⚡ Live Tag",
      tab_gk: "🧤 Goalkeeper Live",
      player_label: "Player # (optional)",
      custom_num_title: "Jersey number",
      log_heading: "Log ({n})",
      undo: "↩ Undo",
      clear_all: "Delete all live tags and goalkeeper shots?",
      log_empty: "No events tagged yet. Tap an action above!",
      shooter_label: "Opponent shooter #",
      origin_label: "Shot position",
      zone_label: "Goal target zone",
      out_save: "🧤 Save",
      out_goal: "⚽ Goal against",
      out_miss: "🧱 Wide/Block",
      gk_pick_zone: "Tap a 3×3 goal zone first!",
      heatmap_heading: "Halftime Heatmap ({n} shots)",
      kpi_pct: "Save %",
      kpi_saves: "Saves",
      kpi_goals: "Goals ag.",
      kpi_miss: "Wide/Block",
      opp_heading: "By shooter",
      gk_empty: "No goalkeeper shots recorded yet.",
      btn_share: "📤 Share / Save .davidtags",
      btn_send_pc: "📡 Send to DAVID PC",
      toast_tagged: "{label} ({time})",
      toast_gk_saved: "{outcome} · {zone} ({origin})",
      toast_undone: "↩ Last entry removed",
      toast_reset_ok: "↺ Clock reset to 00:00",
      toast_downloaded: "💾 Saved {file}",
      toast_shared: "📤 .davidtags shared",
      toast_pc_ok: "✅ Sent to DAVID PC!",
      toast_pc_err: "⚠ DAVID PC unreachable — share .davidtags instead!",
      toast_empty_export: "No entries to export yet.",
      toast_wake_on: "☀ Screen stays awake",
      toast_wake_off: "Screen timeout normal",
      toast_wake_na: "Wake lock unavailable",
      unknown_shooter: "No #",
      tags: {
        goal: "Goal",
        save: "Save",
        miss: "Missed shot",
        fast_break: "Fast break",
        play: "Play",
        defense: "Defense",
        steal: "Steal",
        tech_fault: "Tech. fault",
        seven_m: "7m",
      },
      zones: { OL: "TL", OM: "TM", OR: "TR", ML: "ML", MM: "MM", MR: "MR", UL: "BL", UM: "BM", UR: "BR" },
      origins: { LW: "LW", LB: "LB", CB: "CB", RB: "RB", RW: "RW", PV: "PV", "7m": "7m" },
      outcomes: { save: "Save", goal_against: "Goal ag.", miss_block: "Wide/Block" },
    },
    "pt-PT": {
      page_title: "DAVID Marcador em Direto (Andebol)",
      back_cabin: "← Balneário",
      match_placeholder: "Jogo / Adversário (ex.: vs. Clube FC)",
      half_1: "1.ª parte",
      half_2: "2.ª parte",
      start_h1: "▶ Início 1.ª parte",
      start_h2: "▶ Início 2.ª parte",
      start_h2_short: "▶ 2.ª parte",
      pause: "⏸ Pausa",
      resume: "▶ Retomar",
      confirm_reset: "Repor cronómetro? (Os registos ficam guardados)",
      tab_live: "⚡ Análise em direto",
      tab_gk: "🧤 Guarda-redes",
      player_label: "Jogador # (opcional)",
      custom_num_title: "N.º da camisola",
      log_heading: "Registo ({n})",
      undo: "↩ Desfazer",
      clear_all: "Eliminar todos os registos e remates do guarda-redes?",
      log_empty: "Ainda sem lances registados. Toca numa ação acima!",
      shooter_label: "Rematador adversário #",
      origin_label: "Posição do remate",
      zone_label: "Zona da baliza",
      out_save: "🧤 Defesa",
      out_goal: "⚽ Golo sofrido",
      out_miss: "🧱 Fora/Bloco",
      gk_pick_zone: "Seleciona primeiro uma zona da baliza (3×3)!",
      heatmap_heading: "Mapa de remates ({n})",
      kpi_pct: "Eficácia",
      kpi_saves: "Defesas",
      kpi_goals: "Golos sof.",
      kpi_miss: "Fora/Bloco",
      opp_heading: "Por rematador",
      gk_empty: "Ainda sem remates ao guarda-redes.",
      btn_share: "📤 Partilhar / Guardar .davidtags",
      btn_send_pc: "📡 Enviar para PC DAVID",
      toast_tagged: "{label} ({time})",
      toast_gk_saved: "{outcome} · {zone} ({origin})",
      toast_undone: "↩ Último registo removido",
      toast_reset_ok: "↺ Cronómetro a 00:00",
      toast_downloaded: "💾 {file} guardado",
      toast_shared: "📤 .davidtags partilhado",
      toast_pc_ok: "✅ Enviado para o PC DAVID!",
      toast_pc_err: "⚠ Sem ligação ao PC DAVID — partilha o ficheiro .davidtags!",
      toast_empty_export: "Ainda não há registos para exportar.",
      toast_wake_on: "☀ Ecrã sempre ativo",
      toast_wake_off: "Bloqueio de ecrã normal",
      toast_wake_na: "Wake lock indisponível",
      unknown_shooter: "Sem #",
      tags: {
        goal: "Golo",
        save: "Defesa",
        miss: "Remate falhado",
        fast_break: "Contra-ataque",
        play: "Jogada",
        defense: "Defesa (eq.)",
        steal: "Interceção",
        tech_fault: "Falha técnica",
        seven_m: "7m",
      },
      zones: { OL: "SE", OM: "SC", OR: "SD", ML: "ME", MM: "MC", MR: "MD", UL: "IE", UM: "IC", UR: "ID" },
      origins: { LW: "PE", LB: "LE", CB: "C", RB: "LD", RW: "PD", PV: "PV", "7m": "7m" },
      outcomes: { save: "Defesa", goal_against: "Golo sofrido", miss_block: "Fora/Bloco" },
    },
    "pt-BR": {
      page_title: "DAVID Marcador ao Vivo (Handebol)",
      back_cabin: "← Vestiário",
      match_placeholder: "Jogo / Adversário (ex.: vs. Clube HC)",
      half_1: "1º tempo",
      half_2: "2º tempo",
      start_h1: "▶ Início 1º tempo",
      start_h2: "▶ Início 2º tempo",
      start_h2_short: "▶ 2º tempo",
      pause: "⏸ Pausa",
      resume: "▶ Retomar",
      confirm_reset: "Zerar cronômetro? (Os registros continuam salvos)",
      tab_live: "⚡ Análise ao vivo",
      tab_gk: "🧤 Goleiro ao vivo",
      player_label: "Jogador # (opcional)",
      custom_num_title: "Número da camisa",
      log_heading: "Registro ({n})",
      undo: "↩ Desfazer",
      clear_all: "Excluir todos os registros e arremessos do goleiro?",
      log_empty: "Nenhum lance marcado ainda. Toque em uma ação acima!",
      shooter_label: "Arremessador adversário #",
      origin_label: "Posição do arremesso",
      zone_label: "Zona do gol",
      out_save: "🧤 Defesa",
      out_goal: "⚽ Gol sofrido",
      out_miss: "🧱 Fora/Bloqueio",
      gk_pick_zone: "Selecione primeiro uma zona do gol (3×3)!",
      heatmap_heading: "Mapa de arremessos ({n})",
      kpi_pct: "Aprov.",
      kpi_saves: "Defesas",
      kpi_goals: "Gols sof.",
      kpi_miss: "Fora/Bloq.",
      opp_heading: "Por arremessador",
      gk_empty: "Nenhum arremesso ao goleiro registrado.",
      btn_share: "📤 Compartilhar / Salvar .davidtags",
      btn_send_pc: "📡 Enviar para PC DAVID",
      toast_tagged: "{label} ({time})",
      toast_gk_saved: "{outcome} · {zone} ({origin})",
      toast_undone: "↩ Último registro removido",
      toast_reset_ok: "↺ Cronômetro em 00:00",
      toast_downloaded: "💾 {file} salvo",
      toast_shared: "📤 .davidtags compartilhado",
      toast_pc_ok: "✅ Enviado para o PC DAVID!",
      toast_pc_err: "⚠ Sem conexão com o PC DAVID — compartilhe o arquivo .davidtags!",
      toast_empty_export: "Ainda não há registros para exportar.",
      toast_wake_on: "☀ Tela sempre ligada",
      toast_wake_off: "Bloqueio de tela normal",
      toast_wake_na: "Wake lock indisponível",
      unknown_shooter: "Sem #",
      tags: {
        goal: "Gol",
        save: "Defesa",
        miss: "Arremesso errado",
        fast_break: "Contra-ataque",
        play: "Jogada",
        defense: "Defesa (eq.)",
        steal: "Roubo de bola",
        tech_fault: "Erro técnico",
        seven_m: "7m",
      },
      zones: { OL: "SE", OM: "SC", OR: "SD", ML: "ME", MM: "MC", MR: "MD", UL: "IE", UM: "IC", UR: "ID" },
      origins: { LW: "PE", LB: "AE", CB: "C", RB: "AD", RW: "PD", PV: "PV", "7m": "7m" },
      outcomes: { save: "Defesa", goal_against: "Gol sofrido", miss_block: "Fora/Bloqueio" },
    },
  };

  const $ = (id) => document.getElementById(id);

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
    } catch {}
    return "de";
  }

  function L(key, vars) {
    const dict = I18N[getLang()] || I18N.de;
    let s = dict[key] != null ? dict[key] : (I18N.de[key] != null ? I18N.de[key] : key);
    if (vars && typeof s === "string") {
      s = s.replace(/\{(\w+)\}/g, (_, k) => (vars[k] != null ? String(vars[k]) : ""));
    }
    return s;
  }

  function originLabel(code) {
    const dict = I18N[getLang()] || I18N.de;
    if (window.DavidI18n && typeof window.DavidI18n.posAbbr === "function") {
      const map = { LW: "LA", LB: "RL", CB: "RM", RB: "RR", RW: "RA", PV: "KM", "7m": "7M" };
      const res = window.DavidI18n.posAbbr(map[code] || code);
      if (res && res !== "7M") return res;
    }
    return (dict.origins && dict.origins[code]) || code;
  }

  function zoneLabel(code) {
    const dict = I18N[getLang()] || I18N.de;
    return (dict.zones && dict.zones[code]) || code;
  }

  function tagLabel(key) {
    const dict = I18N[getLang()] || I18N.de;
    return (dict.tags && dict.tags[key]) || key;
  }

  function outcomeLabel(key) {
    const dict = I18N[getLang()] || I18N.de;
    return (dict.outcomes && dict.outcomes[key]) || key;
  }

  function escHtml(str) {
    return String(str == null ? "" : str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function fmtClock(sec) {
    const s = Math.max(0, Math.floor(Number(sec) || 0));
    const m = Math.floor(s / 60);
    const r = s % 60;
    return `${String(m).padStart(2, "0")}:${String(r).padStart(2, "0")}`;
  }

  function slugFile(str) {
    return String(str || "match")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "_")
      .replace(/^_+|_+$/g, "")
      .slice(0, 40) || "match";
  }

  // ---------- Persistent State ----------
  function defaultState() {
    return {
      matchId: `lt_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      matchTitle: "",
      teamId: null,
      teamName: "",
      activeTab: "live",
      // Stopwatch state
      half: 1,
      running: false,
      elapsedBaseSec: 0,
      startedAtMs: null,
      // Selections
      selectedPlayerNum: "",
      selectedPlayerName: "",
      selectedZone: "",
      selectedOrigin: "LB",
      shooterNum: "",
      // Recorded data
      events: [],
      gkShots: [],
    };
  }

  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return defaultState();
      const parsed = JSON.parse(raw);
      return Object.assign(defaultState(), parsed, {
        events: Array.isArray(parsed.events) ? parsed.events : [],
        gkShots: Array.isArray(parsed.gkShots) ? parsed.gkShots : [],
      });
    } catch {
      return defaultState();
    }
  }

  let state = loadState();
  let rosterPlayers = [];
  let teamsList = [];
  let clockTimer = null;
  let toastTimer = null;
  let wakeLock = null;
  let wakeDesired = false;
  let keypadBuffer = "";

  function saveState() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {}
  }

  function getMatchSeconds() {
    if (state.running && state.startedAtMs) {
      const delta = (Date.now() - state.startedAtMs) / 1000;
      return Math.max(0, state.elapsedBaseSec + delta);
    }
    return Math.max(0, Number(state.elapsedBaseSec) || 0);
  }

  function showToast(msg, ms = 1800) {
    const el = $("ltToast");
    if (!el) return;
    el.textContent = msg;
    el.classList.add("show");
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove("show"), ms);
  }

  function vibe(ms = 18) {
    try {
      if (navigator.userActivation && !navigator.userActivation.hasBeenActive) return;
      if (typeof navigator.vibrate === "function") navigator.vibrate(ms);
    } catch {}
  }

  // ---------- Wake Lock ----------
  async function toggleWakeLock() {
    wakeDesired = !wakeDesired;
    if (!wakeDesired) {
      if (wakeLock) {
        wakeLock.release().catch(() => {});
        wakeLock = null;
      }
      $("ltWakeBtn").classList.remove("active");
      $("ltWakeBtn").setAttribute("aria-pressed", "false");
      showToast(L("toast_wake_off"));
      return;
    }
    try {
      if ("wakeLock" in navigator) {
        wakeLock = await navigator.wakeLock.request("screen");
        wakeLock.addEventListener("release", () => {
          wakeLock = null;
          $("ltWakeBtn").classList.remove("active");
          $("ltWakeBtn").setAttribute("aria-pressed", "false");
        });
        $("ltWakeBtn").classList.add("active");
        $("ltWakeBtn").setAttribute("aria-pressed", "true");
        showToast(L("toast_wake_on"));
      } else {
        wakeDesired = false;
        showToast(L("toast_wake_na"));
      }
    } catch {
      wakeDesired = false;
      showToast(L("toast_wake_na"));
    }
  }

  document.addEventListener("visibilitychange", async () => {
    if (document.visibilityState === "visible" && wakeDesired && !wakeLock && "wakeLock" in navigator) {
      try {
        wakeLock = await navigator.wakeLock.request("screen");
        $("ltWakeBtn").classList.add("active");
      } catch {}
    }
  });

  // ---------- Stopwatch ----------
  function renderClock() {
    const sec = getMatchSeconds();
    $("ltClockDisplay").textContent = fmtClock(sec);
    const halfBadge = $("ltHalfBadge");
    halfBadge.textContent = state.half === 2 ? L("half_2") : L("half_1");
    halfBadge.classList.toggle("h2", state.half === 2);

    $("ltRunDot").classList.toggle("running", Boolean(state.running));
    const btnMain = $("ltBtnStartPause");
    btnMain.classList.toggle("is-running", Boolean(state.running));
    if (state.running) {
      btnMain.textContent = L("pause");
    } else if (sec < 1) {
      btnMain.textContent = state.half === 2 ? L("start_h2") : L("start_h1");
    } else {
      btnMain.textContent = L("resume");
    }
    $("ltBtnStartH2").textContent = L("start_h2_short");
  }

  function ensureClockInterval() {
    if (clockTimer) clearInterval(clockTimer);
    if (state.running) {
      clockTimer = setInterval(renderClock, 250);
    }
  }

  function toggleStartPause() {
    vibe(20);
    if (state.running) {
      state.elapsedBaseSec = getMatchSeconds();
      state.running = false;
      state.startedAtMs = null;
    } else {
      state.running = true;
      state.startedAtMs = Date.now();
    }
    saveState();
    ensureClockInterval();
    renderClock();
  }

  function startSecondHalf() {
    vibe(25);
    state.half = 2;
    state.elapsedBaseSec = HALF_DEFAULT_SEC;
    state.running = true;
    state.startedAtMs = Date.now();
    saveState();
    ensureClockInterval();
    renderClock();
  }

  function adjustClock(deltaSec) {
    vibe(12);
    const cur = getMatchSeconds();
    const next = Math.max(0, cur + deltaSec);
    state.elapsedBaseSec = next;
    if (state.running) state.startedAtMs = Date.now();
    saveState();
    renderClock();
  }

  function resetClock() {
    if (!window.confirm(L("confirm_reset"))) return;
    state.half = 1;
    state.running = false;
    state.elapsedBaseSec = 0;
    state.startedAtMs = null;
    saveState();
    ensureClockInterval();
    renderClock();
    showToast(L("toast_reset_ok"));
  }

  // ---------- Online Team/Player Quick Load (optional, silent fallback) ----------
  async function loadOnlineTeams() {
    try {
      const resp = await fetch("/api/teams", { cache: "no-store" });
      if (!resp.ok) return;
      const data = await resp.json();
      if (!Array.isArray(data) || data.length === 0) return;
      teamsList = data;
      const sel = $("ltTeamSelect");
      sel.innerHTML = data
        .map((t) => `<option value="${escHtml(t.id)}">${escHtml(t.name)}</option>`)
        .join("");
      sel.classList.remove("hidden");
      const chosenId = state.teamId && data.some((t) => String(t.id) === String(state.teamId))
        ? state.teamId
        : data[0].id;
      sel.value = String(chosenId);
      state.teamId = chosenId;
      const hit = data.find((t) => String(t.id) === String(chosenId));
      state.teamName = hit ? hit.name : "";
      await loadTeamPlayers(chosenId);
    } catch {
      // Offline mode: fallback quick numbers #1..#18 are already rendered!
    }
  }

  async function loadTeamPlayers(teamId) {
    try {
      const resp = await fetch(`/api/teams/${encodeURIComponent(teamId)}/players`, { cache: "no-store" });
      if (!resp.ok) return;
      const data = await resp.json();
      if (Array.isArray(data) && data.length > 0) {
        rosterPlayers = data.map((p) => ({
          num: String(p.jersey_number != null ? p.jersey_number : ""),
          name: String(p.name || "").split(" ")[0],
        })).filter((p) => p.num);
        renderPlayerStrip();
      }
    } catch {}
  }

  function renderPlayerStrip() {
    const host = $("ltPlayerStrip");
    const list = rosterPlayers.length > 0
      ? rosterPlayers
      : Array.from({ length: 18 }, (_, i) => ({ num: String(i + 1), name: "" }));

    host.innerHTML = list.map((p) => {
      const active = state.selectedPlayerNum === p.num ? " active" : "";
      const nm = p.name ? `<small>${escHtml(p.name)}</small>` : "";
      return `<button class="lt-pchip${active}" data-pnum="${escHtml(p.num)}" data-pname="${escHtml(p.name)}" type="button">#${escHtml(p.num)}${nm}</button>`;
    }).join("");

    // If custom player number not in list, prepend active chip
    if (state.selectedPlayerNum && !list.some((p) => p.num === state.selectedPlayerNum)) {
      const extra = document.createElement("button");
      extra.type = "button";
      extra.className = "lt-pchip active";
      extra.dataset.pnum = state.selectedPlayerNum;
      extra.dataset.pname = state.selectedPlayerName || "";
      extra.textContent = `#${state.selectedPlayerNum}`;
      host.prepend(extra);
    }
    $("ltBtnClearPlayer").classList.toggle("hidden", !state.selectedPlayerNum);
  }

  // ---------- Tab 1: Live-Tag Actions & Log ----------
  function addTagEvent(tagKey, btnEl) {
    vibe(22);
    if (btnEl) {
      btnEl.classList.remove("flash");
      void btnEl.offsetWidth;
      btnEl.classList.add("flash");
    }
    const sec = Math.floor(getMatchSeconds());
    const ev = {
      id: `ev_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      half: state.half,
      match_sec: sec,
      match_time: fmtClock(sec),
      type: tagKey,
      label: tagLabel(tagKey),
      player_number: state.selectedPlayerNum || "",
      player_name: state.selectedPlayerName || "",
      note: "",
      created_at: new Date().toISOString(),
    };
    state.events.unshift(ev);
    saveState();
    renderEventLog();
    const who = ev.player_number ? ` #${ev.player_number}` : "";
    showToast(L("toast_tagged", { label: `${ev.label}${who}`, time: ev.match_time }), 1300);
  }

  function renderEventLog() {
    const list = $("ltEventLog");
    $("ltLogHeading").textContent = L("log_heading", { n: state.events.length });
    $("ltBtnUndoEvent").disabled = state.events.length === 0;
    if (state.events.length === 0) {
      list.innerHTML = `<div class="lt-empty">${escHtml(L("log_empty"))}</div>`;
      return;
    }
    list.innerHTML = state.events.map((ev) => {
      const def = TAG_DEFS.find((d) => d.key === ev.type);
      const ico = def ? def.icon : "•";
      const lbl = tagLabel(ev.type);
      const halfStr = ev.half === 2 ? L("half_2") : L("half_1");
      const pBadge = ev.player_number
        ? `<span class="pbadge">#${escHtml(ev.player_number)}${ev.player_name ? ` ${escHtml(ev.player_name)}` : ""}</span>`
        : "";
      return `
        <div class="lt-log-item">
          <div class="lt-log-time">${escHtml(ev.match_time)}<small>${escHtml(halfStr)}</small></div>
          <div class="lt-log-body">${ico} ${escHtml(lbl)}${pBadge}</div>
          <button class="lt-log-del" data-del-ev="${escHtml(ev.id)}" type="button" aria-label="Delete">✕</button>
        </div>
      `;
    }).join("");
  }

  // ---------- Tab 2: Goalkeeper 3x3 Live Heatmap ----------
  function renderGkControls() {
    // Origin pills
    const originHost = $("ltOriginPills");
    originHost.innerHTML = ORIGIN_CODES.map((code) => {
      const active = state.selectedOrigin === code ? " active" : "";
      return `<button class="lt-origin-pill${active}" data-origin="${code}" type="button">${escHtml(originLabel(code))}</button>`;
    }).join("");

    // 3x3 Zone grid (OL..UR)
    const zoneHost = $("ltZoneGrid");
    zoneHost.innerHTML = ZONE_CODES.map((code) => {
      const active = state.selectedZone === code ? " active" : "";
      return `<button class="lt-zone-btn${active}" data-zone="${code}" type="button"><span>${escHtml(zoneLabel(code))}</span>${code !== zoneLabel(code) ? `<small>${code}</small>` : ""}</button>`;
    }).join("");

    // Recent opponent shooters
    const recentNums = [];
    for (const s of state.gkShots) {
      const n = String(s.shooter_number || "").trim();
      if (n && !recentNums.includes(n)) recentNums.push(n);
      if (recentNums.length >= 6) break;
    }
    $("ltShooterRecent").innerHTML = recentNums.map((n) => {
      const active = state.shooterNum === n ? " active" : "";
      return `<button class="lt-mini-pill${active}" data-shooter="${escHtml(n)}" type="button">#${escHtml(n)}</button>`;
    }).join("");

    $("ltShooterInput").value = state.shooterNum || "";
  }

  function recordGkShot(outcome) {
    if (!state.selectedZone) {
      vibe([30, 30, 30]);
      $("ltGkHint").textContent = L("gk_pick_zone");
      return;
    }
    $("ltGkHint").textContent = "";
    vibe(24);
    const sec = Math.floor(getMatchSeconds());
    const shooterClean = String($("ltShooterInput").value || "").replace(/[^0-9]/g, "").slice(0, 3);
    state.shooterNum = shooterClean;
    const shot = {
      id: `gk_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      half: state.half,
      match_sec: sec,
      match_time: fmtClock(sec),
      shooter_number: shooterClean,
      zone: state.selectedZone,
      origin: state.selectedOrigin || "LB",
      outcome,
      created_at: new Date().toISOString(),
    };
    state.gkShots.unshift(shot);
    const pickedZone = state.selectedZone;
    state.selectedZone = ""; // Reset zone for crisp next-shot tap
    saveState();
    renderGkControls();
    renderGkHeatmap();
    showToast(
      L("toast_gk_saved", {
        outcome: outcomeLabel(outcome),
        zone: zoneLabel(pickedZone),
        origin: originLabel(shot.origin),
      }),
      1500
    );
  }

  function heatmapBg(saves, goals, miss) {
    const onTarget = saves + goals;
    const total = onTarget + miss;
    if (total === 0) return "rgba(30, 41, 59, 0.55)";
    if (onTarget === 0) return "rgba(100, 116, 139, 0.28)";
    const pct = saves / onTarget;
    if (pct >= 0.5) return `rgba(34, 197, 94, ${0.22 + pct * 0.45})`;
    if (pct >= 0.3) return "rgba(245, 158, 11, 0.34)";
    return `rgba(239, 68, 68, ${0.24 + (1 - pct) * 0.45})`;
  }

  function renderGkHeatmap() {
    const shots = state.gkShots;
    const saves = shots.filter((s) => s.outcome === "save").length;
    const goals = shots.filter((s) => s.outcome === "goal_against").length;
    const miss = shots.filter((s) => s.outcome === "miss_block").length;
    const onTarget = saves + goals;
    const savePct = onTarget > 0 ? `${Math.round((saves / onTarget) * 100)}%` : "–";

    $("ltHeatmapHeading").textContent = L("heatmap_heading", { n: shots.length });
    $("ltBtnUndoGk").disabled = shots.length === 0;
    $("ltGkKpiPct").textContent = savePct;
    $("ltGkKpiSaves").textContent = String(saves);
    $("ltGkKpiGoals").textContent = String(goals);
    $("ltGkKpiMiss").textContent = String(miss);

    // 3x3 Heatmap Grid
    const hmHost = $("ltHeatmapGrid");
    hmHost.innerHTML = ZONE_CODES.map((code) => {
      const zShots = shots.filter((s) => s.zone === code);
      const zS = zShots.filter((s) => s.outcome === "save").length;
      const zG = zShots.filter((s) => s.outcome === "goal_against").length;
      const zM = zShots.filter((s) => s.outcome === "miss_block").length;
      const zOn = zS + zG;
      const pctText = zOn > 0 ? `${Math.round((zS / zOn) * 100)}%` : "–";
      const bg = heatmapBg(zS, zG, zM);
      return `
        <div class="lt-hm-cell" style="background:${bg};">
          <span class="z">${escHtml(zoneLabel(code))}</span>
          <span class="pct">${pctText}</span>
          <span class="cnt">${zS}/${zOn}${zM > 0 ? ` (+${zM})` : ""}</span>
        </div>
      `;
    }).join("");

    // Per-Opponent Breakdown (e.g. "#9: 4/5 UL")
    const oppHost = $("ltOppList");
    if (shots.length === 0) {
      oppHost.innerHTML = `<div class="lt-empty">${escHtml(L("gk_empty"))}</div>`;
      return;
    }
    const byShooter = new Map();
    for (const s of shots) {
      const key = s.shooter_number ? `#${s.shooter_number}` : L("unknown_shooter");
      if (!byShooter.has(key)) byShooter.set(key, { goals: 0, saves: 0, miss: 0, zones: {} });
      const rec = byShooter.get(key);
      if (s.outcome === "goal_against") rec.goals += 1;
      else if (s.outcome === "save") rec.saves += 1;
      else rec.miss += 1;
      rec.zones[s.zone] = (rec.zones[s.zone] || 0) + 1;
    }

    const rows = Array.from(byShooter.entries())
      .sort((a, b) => (b[1].goals + b[1].saves + b[1].miss) - (a[1].goals + a[1].saves + a[1].miss));

    oppHost.innerHTML = rows.map(([label, r]) => {
      const onT = r.goals + r.saves;
      const topZone = Object.entries(r.zones).sort((a, b) => b[1] - a[1])[0];
      const zStr = topZone ? `${zoneLabel(topZone[0])} (${topZone[1]})` : "";
      const missStr = r.miss > 0 ? ` · +${r.miss}` : "";
      return `
        <div class="lt-opp-item">
          <strong>${escHtml(label)}: ${r.goals}/${onT}${missStr}</strong>
          <span class="lt-opp-zones">${escHtml(zStr)}</span>
        </div>
      `;
    }).join("");
  }

  // ---------- Export & LAN Sync ----------
  const ZONE_TO_NUM = { OL: 1, OM: 2, OR: 3, ML: 4, MM: 5, MR: 6, UL: 7, UM: 8, UR: 9 };

  function toOptInt(val) {
    const clean = String(val == null ? "" : val).replace(/[^0-9]/g, "");
    if (!clean) return null;
    const n = parseInt(clean, 10);
    return Number.isFinite(n) && n >= 0 && n <= 999 ? n : null;
  }

  function buildPayload() {
    const title = ($("ltMatchTitle").value || "").trim() || "Live Match";
    const today = new Date().toISOString().slice(0, 10);
    const evList = state.events.slice().reverse().map((ev) => ({
      t: Number(ev.match_sec) || 0,
      half: ev.half === 2 ? 2 : 1,
      tag: String(ev.type || "event"),
      player_number: toOptInt(ev.player_number),
      shot_zone: null,
      shot_origin: "",
      shot_outcome: "",
      note: ev.note || (ev.player_name ? `${ev.label} - ${ev.player_name}` : ""),
    }));
    const gkEvents = state.gkShots.slice().reverse().map((s) => ({
      t: Number(s.match_sec) || 0,
      half: s.half === 2 ? 2 : 1,
      tag: s.outcome === "save" ? "save" : (s.outcome === "goal_against" ? "goal_against" : "miss"),
      player_number: toOptInt(s.shooter_number),
      shot_zone: ZONE_TO_NUM[s.zone] || null,
      shot_origin: String(s.origin || ""),
      shot_outcome: String(s.outcome || ""),
      note: `${s.shooter_number ? "#" + s.shooter_number + " " : ""}${s.zone || ""} (${s.origin || ""})`.trim(),
    }));
    const combinedEvents = evList.concat(gkEvents).sort((a, b) => a.t - b.t);

    return {
      schema: "david-live-tags-v1",
      format: "davidtags",
      version: 1,
      id: state.matchId,
      created_at: new Date().toISOString(),
      match_title: title,
      match_date: today,
      team_id: state.teamId || null,
      team_name: state.teamName || "",
      opponent_name: title,
      lang: getLang(),
      kickoff_1_s: 0.0,
      kickoff_2_s: null,
      half_duration_sec: HALF_DEFAULT_SEC,
      event_count: combinedEvents.length,
      events: combinedEvents,
      goalkeeper_shots: state.gkShots.slice().reverse(),
    };
  }

  async function shareOrDownloadExport() {
    if (state.events.length === 0 && state.gkShots.length === 0) {
      showToast(L("toast_empty_export"));
      return;
    }
    const payload = buildPayload();
    const jsonStr = JSON.stringify(payload, null, 2);
    const filename = `${slugFile(payload.match_title)}_live.davidtags`;
    const blob = new Blob([jsonStr], { type: "application/json" });

    // Prefer native share sheet on iPhone/Android (1-tap WhatsApp / AirDrop!)
    try {
      const file = new File([blob], filename, { type: "application/json" });
      if (navigator.canShare && navigator.canShare({ files: [file] }) && navigator.share) {
        await navigator.share({
          title: payload.match_title,
          files: [file],
        });
        showToast(L("toast_shared"));
        return;
      }
    } catch (err) {
      if (err && err.name === "AbortError") return;
    }

    // Fallback direct download
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
    showToast(L("toast_downloaded", { file: filename }));
  }

  async function sendToPcInbox() {
    if (state.events.length === 0 && state.gkShots.length === 0) {
      showToast(L("toast_empty_export"));
      return;
    }
    const btn = $("ltBtnSendPc");
    btn.disabled = true;
    try {
      const payload = buildPayload();
      const resp = await fetch("/api/live-tags/inbox", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Accept-Language": getLang(),
          "X-David-Lang": getLang(),
        },
        body: JSON.stringify(payload),
      });
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      showToast(L("toast_pc_ok"), 2400);
    } catch {
      showToast(L("toast_pc_err"), 2800);
    } finally {
      btn.disabled = false;
    }
  }

  // ---------- Tabs & Translations ----------
  function switchTab(tab) {
    state.activeTab = tab === "gk" ? "gk" : "live";
    saveState();
    const isGk = state.activeTab === "gk";
    $("ltTabLive").classList.toggle("active", !isGk);
    $("ltTabLive").setAttribute("aria-selected", String(!isGk));
    $("ltTabGk").classList.toggle("active", isGk);
    $("ltTabGk").setAttribute("aria-selected", String(isGk));
    $("ltPanelLive").classList.toggle("hidden", isGk);
    $("ltPanelGk").classList.toggle("hidden", !isGk);
  }

  function applyTranslations() {
    const lang = getLang();
    document.documentElement.lang = lang;
    document.title = L("page_title");
    if ($("ltLangSelect").value !== lang) $("ltLangSelect").value = lang;

    $("ltBackLink").textContent = L("back_cabin");
    $("ltMatchTitle").placeholder = L("match_placeholder");
    $("ltTabLive").textContent = L("tab_live");
    $("ltTabGk").textContent = L("tab_gk");
    $("ltPlayerStripLabel").textContent = L("player_label");
    $("ltNumModalTitle").textContent = L("custom_num_title");
    $("ltBtnUndoEvent").textContent = L("undo");
    $("ltBtnUndoGk").textContent = L("undo");
    $("ltShooterLabel").textContent = L("shooter_label");
    $("ltOriginLabel").textContent = L("origin_label");
    $("ltZoneLabel").textContent = L("zone_label");
    $("ltOutcomeSave").textContent = L("out_save");
    $("ltOutcomeGoal").textContent = L("out_goal");
    $("ltOutcomeMiss").textContent = L("out_miss");
    $("ltGkKpiPctLbl").textContent = L("kpi_pct");
    $("ltGkKpiSavesLbl").textContent = L("kpi_saves");
    $("ltGkKpiGoalsLbl").textContent = L("kpi_goals");
    $("ltGkKpiMissLbl").textContent = L("kpi_miss");
    $("ltOppHeading").textContent = L("opp_heading");
    $("ltBtnShareExport").textContent = L("btn_share");
    $("ltBtnSendPc").textContent = L("btn_send_pc");

    document.querySelectorAll("#ltTagGrid .lt-tag-btn").forEach((btn) => {
      const k = btn.dataset.tag;
      const lbl = btn.querySelector(".lbl");
      if (lbl && k) lbl.textContent = tagLabel(k);
    });

    renderClock();
    renderPlayerStrip();
    renderEventLog();
    renderGkControls();
    renderGkHeatmap();
  }

  async function setLang(raw) {
    const lang = normLang(raw);
    try { localStorage.setItem("david_lang", lang); } catch {}
    if (window.DavidI18n && typeof window.DavidI18n.setLanguage === "function") {
      try {
        await window.DavidI18n.setLanguage(lang, { persistServer: false });
      } catch {}
    }
    applyTranslations();
  }

  // ---------- Custom Number Keypad ----------
  function openKeypad() {
    keypadBuffer = state.selectedPlayerNum || "";
    $("ltKeypadDisplay").textContent = keypadBuffer ? `#${keypadBuffer}` : "#";
    $("ltNumModal").classList.remove("hidden");
  }

  function closeKeypad() {
    $("ltNumModal").classList.add("hidden");
  }

  // ---------- Event Bindings ----------
  function bindEvents() {
    $("ltLangSelect").addEventListener("change", (ev) => setLang(ev.target.value));
    $("ltWakeBtn").addEventListener("click", toggleWakeLock);
    $("ltMatchTitle").addEventListener("input", () => {
      state.matchTitle = $("ltMatchTitle").value;
      saveState();
    });

    // Stopwatch
    $("ltBtnStartPause").addEventListener("click", toggleStartPause);
    $("ltBtnStartH2").addEventListener("click", startSecondHalf);
    $("ltBtnMinus5").addEventListener("click", () => adjustClock(-5));
    $("ltBtnPlus5").addEventListener("click", () => adjustClock(5));
    $("ltBtnResetClock").addEventListener("click", resetClock);

    // Tabs
    $("ltTabLive").addEventListener("click", () => switchTab("live"));
    $("ltTabGk").addEventListener("click", () => switchTab("gk"));

    // Team & Player strip
    $("ltTeamSelect").addEventListener("change", (ev) => {
      const id = ev.target.value;
      state.teamId = id;
      const hit = teamsList.find((t) => String(t.id) === String(id));
      state.teamName = hit ? hit.name : "";
      saveState();
      loadTeamPlayers(id);
    });

    $("ltPlayerStrip").addEventListener("click", (ev) => {
      const chip = ev.target.closest("[data-pnum]");
      if (!chip) return;
      const num = chip.dataset.pnum;
      if (state.selectedPlayerNum === num) {
        state.selectedPlayerNum = "";
        state.selectedPlayerName = "";
      } else {
        state.selectedPlayerNum = num;
        state.selectedPlayerName = chip.dataset.pname || "";
      }
      saveState();
      renderPlayerStrip();
    });

    $("ltBtnClearPlayer").addEventListener("click", () => {
      state.selectedPlayerNum = "";
      state.selectedPlayerName = "";
      saveState();
      renderPlayerStrip();
    });

    $("ltBtnCustomNum").addEventListener("click", openKeypad);
    $("ltNumModalClose").addEventListener("click", closeKeypad);
    $("ltNumModal").addEventListener("click", (ev) => {
      if (ev.target === $("ltNumModal")) closeKeypad();
    });
    document.querySelectorAll("#ltNumModal [data-k]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const k = btn.dataset.k;
        if (k === "clr") keypadBuffer = "";
        else if (k === "del") keypadBuffer = keypadBuffer.slice(0, -1);
        else if (keypadBuffer.length < 3) keypadBuffer += k;
        $("ltKeypadDisplay").textContent = keypadBuffer ? `#${keypadBuffer}` : "#";
      });
    });
    $("ltKeypadOk").addEventListener("click", () => {
      state.selectedPlayerNum = keypadBuffer;
      const found = rosterPlayers.find((p) => p.num === keypadBuffer);
      state.selectedPlayerName = found ? found.name : "";
      saveState();
      renderPlayerStrip();
      closeKeypad();
    });

    // 9 Huge Thumb Tag Buttons
    $("ltTagGrid").addEventListener("click", (ev) => {
      const btn = ev.target.closest("[data-tag]");
      if (!btn) return;
      addTagEvent(btn.dataset.tag, btn);
    });

    // Log undo / delete / clear
    $("ltBtnUndoEvent").addEventListener("click", () => {
      if (state.events.length === 0) return;
      state.events.shift();
      saveState();
      renderEventLog();
      showToast(L("toast_undone"));
    });

    $("ltEventLog").addEventListener("click", (ev) => {
      const delBtn = ev.target.closest("[data-del-ev]");
      if (!delBtn) return;
      const id = delBtn.dataset.delEv;
      state.events = state.events.filter((e) => e.id !== id);
      saveState();
      renderEventLog();
    });

    $("ltBtnClearAll").addEventListener("click", () => {
      if (state.events.length === 0 && state.gkShots.length === 0) return;
      if (!window.confirm(L("clear_all"))) return;
      state.events = [];
      state.gkShots = [];
      saveState();
      renderEventLog();
      renderGkHeatmap();
    });

    // Goalkeeper 3x3 Live
    $("ltShooterInput").addEventListener("input", () => {
      state.shooterNum = $("ltShooterInput").value.replace(/[^0-9]/g, "").slice(0, 3);
      saveState();
    });
    $("ltShooterRecent").addEventListener("click", (ev) => {
      const pill = ev.target.closest("[data-shooter]");
      if (!pill) return;
      state.shooterNum = pill.dataset.shooter;
      $("ltShooterInput").value = state.shooterNum;
      saveState();
      renderGkControls();
    });
    $("ltOriginPills").addEventListener("click", (ev) => {
      const pill = ev.target.closest("[data-origin]");
      if (!pill) return;
      state.selectedOrigin = pill.dataset.origin;
      saveState();
      renderGkControls();
    });
    $("ltZoneGrid").addEventListener("click", (ev) => {
      const btn = ev.target.closest("[data-zone]");
      if (!btn) return;
      state.selectedZone = btn.dataset.zone;
      $("ltGkHint").textContent = "";
      vibe(14);
      saveState();
      renderGkControls();
    });
    document.querySelectorAll(".lt-outcome-btn[data-outcome]").forEach((btn) => {
      btn.addEventListener("click", () => recordGkShot(btn.dataset.outcome));
    });
    $("ltBtnUndoGk").addEventListener("click", () => {
      if (state.gkShots.length === 0) return;
      state.gkShots.shift();
      saveState();
      renderGkControls();
      renderGkHeatmap();
      showToast(L("toast_undone"));
    });

    // Export / Sync
    $("ltBtnShareExport").addEventListener("click", shareOrDownloadExport);
    $("ltBtnSendPc").addEventListener("click", sendToPcInbox);
  }

  async function boot() {
    // Load DavidI18n if reachable (100% safe offline fallback!)
    try {
      await window.DavidI18n?.init?.();
    } catch {}
    if (window.DavidI18n && typeof window.DavidI18n.onChange === "function") {
      window.DavidI18n.onChange(() => applyTranslations());
    }

    // Service Worker for offline airplane-mode boot
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register("./sw.js", { scope: "./" }).catch(() => {});
    }

    $("ltMatchTitle").value = state.matchTitle || "";
    switchTab(state.activeTab || "live");
    bindEvents();
    applyTranslations();
    ensureClockInterval();
    loadOnlineTeams();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot);
  } else {
    boot();
  }
})();
