/* DAVID – Player Showcase / Scouting-Reel Studio
 * Dedicated full-screen, distraction-free studio (hides the whole analysis UI):
 *   1 Player & Sedcard  ->  2 Scenes  ->  3 Design  ->  4 Intro & Outro  ->  5 Export
 * 100 % local (OpenCV + Pillow + FFmpeg), fully localized (DE, EN, PT-PT Andebol, PT-BR Handebol).
 */
window.DavidShowcase = (() => {
  const STEPS = ["player", "scenes", "design", "cards", "export"];
  const MARK_TAGS = [
    { key: "tor", pre: 5.0, post: 2.5, hotkey: "t" },
    { key: "assist", pre: 6.0, post: 2.5, hotkey: "a" },
    { key: "eins_gegen_eins", pre: 5.0, post: 2.5, hotkey: "1" },
    { key: "ballgewinn", pre: 4.0, post: 3.5, hotkey: "b" },
    { key: "parade", pre: 3.5, post: 2.5, hotkey: "p" },
    { key: "gute_aktion", pre: 5.0, post: 3.0, hotkey: "s" },
  ];
  const POS = ["TW", "LA", "RL", "RM", "RR", "RA", "KM"];

  const st = {
    open: false,
    step: "player",
    players: [],
    teams: [],
    playerId: null,
    info: null,
    stats: {},
    clips: [],
    projects: [],
    project: null,
    meta: null,
    templates: [],
    previewProfile: "scout_16x9",
    editClipId: null,
    job: null,
    jobTimer: null,
    searchJob: null,
    searchTimer: null,
    markerVideoId: null,
    markerVideos: [],
    lastMarks: [],
    busy: new Set(),
    saveTimer: null,
    profileTimer: null,
    saveState: "saved",
    previewNonce: 0,
    allVideos: [],
  };
  let ctx = { toast: () => {}, getState: () => ({}) };
  let rootEl = null;

  // ---------------- helpers ----------------
  function _t(key, fallback, vars) {
    const fn = window.DavidI18n?.t;
    let val = fallback;
    if (typeof fn === "function") {
      const v = fn(key, vars);
      if (v && v !== key) return v;
    }
    if (vars && typeof val === "string") {
      val = val.replace(/\{(\w+)\}/g, (m, k) => (vars[k] !== undefined ? String(vars[k]) : m));
    }
    return val;
  }
  function esc(str) {
    return String(str ?? "").replace(/[&<>"']/g, (m) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[m]));
  }
  function toast(msg, kind = "") {
    try { ctx.toast(msg, kind); } catch (_e) { /* ignore */ }
  }
  function tagLabel(key) {
    return _t(`tags.${key}`, key);
  }
  function posLabel(code) {
    const fn = window.DavidI18n?.positionLabel || window.DavidI18n?.translatePosition;
    if (typeof fn === "function") {
      try { const v = fn(code); if (v) return v; } catch (_e) { /* ignore */ }
    }
    return code;
  }
  function fmtDur(sec) {
    const s = Math.max(0, Math.round(Number(sec) || 0));
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
  }
  function fmtDate(iso) {
    if (!iso) return "";
    if (window.DavidI18n?.formatDate) { try { return window.DavidI18n.formatDate(iso); } catch (_e) { /* ignore */ } }
    return String(iso);
  }
  async function guarded(key, fn) {
    if (st.busy.has(key)) return undefined;
    st.busy.add(key);
    document.querySelectorAll(`[data-busy-key="${key}"]`).forEach((b) => { b.disabled = true; b.classList.add("is-busy"); });
    try {
      return await fn();
    } catch (err) {
      toast(err?.message || _t("showcase.err_generic", "Das hat nicht geklappt. Bitte nochmal versuchen."), "error");
      return undefined;
    } finally {
      st.busy.delete(key);
      document.querySelectorAll(`[data-busy-key="${key}"]`).forEach((b) => { b.disabled = false; b.classList.remove("is-busy"); });
    }
  }
  const api = () => window.DavidAPI;
  const clipById = (id) => st.clips.find((c) => Number(c.id) === Number(id));
  const items = () => (st.project?.items || []);
  const enabledItems = () => items().filter((i) => i.enabled);

  // ---------------- lifecycle ----------------
  function ensureRoot() {
    if (rootEl) return rootEl;
    rootEl = document.createElement("div");
    rootEl.id = "showcaseStudio";
    rootEl.className = "sc-studio hidden";
    rootEl.setAttribute("role", "dialog");
    rootEl.setAttribute("aria-modal", "true");
    document.body.appendChild(rootEl);
    rootEl.addEventListener("click", onClick);
    rootEl.addEventListener("change", onChange);
    rootEl.addEventListener("input", onInput);
    document.addEventListener("keydown", onKey);
    window.addEventListener("david:langchange", () => { if (st.open) render(); });
    return rootEl;
  }

  async function open(opts = {}) {
    ensureRoot();
    st.open = true;
    document.body.classList.add("sc-studio-open");
    rootEl.classList.remove("hidden");
    rootEl.innerHTML = `<div class="sc-loading">${esc(_t("showcase.loading", "Studio wird geladen…"))}</div>`;
    try {
      const [players, teams, meta] = await Promise.all([
        api().listAllPlayers(),
        api().listTeams().catch(() => []),
        st.meta ? Promise.resolve({ meta: st.meta, templates: st.templates }) : api().showcaseMeta(),
      ]);
      st.players = Array.isArray(players) ? players : [];
      st.teams = Array.isArray(teams) ? teams : [];
      st.meta = meta.meta;
      st.templates = meta.templates || [];
    } catch (err) {
      toast(err?.message || _t("showcase.err_load", "Studio konnte nicht geladen werden."), "error");
    }
    const wanted = Number(opts.playerId) || st.playerId || null;
    st.step = "player";
    if (wanted && st.players.some((p) => Number(p.id) === wanted)) {
      await selectPlayer(wanted, false);
    } else {
      st.playerId = null;
      st.project = null;
    }
    if (opts.step && STEPS.includes(opts.step) && st.playerId) {
      st.step = opts.step;
      if (opts.step === "scenes" && !st.allVideos.length) loadVideos();
    }
    render();
  }

  function close(force = false) {
    if (!st.open) return;
    if (!force && st.saveState === "saving") {
      setTimeout(() => close(true), 500);
      return;
    }
    flushSaves();
    st.open = false;
    st.editClipId = null;
    stopMarkerVideo();
    rootEl?.classList.add("hidden");
    document.body.classList.remove("sc-studio-open");
  }

  function flushSaves() {
    if (st.profileTimer) { clearTimeout(st.profileTimer); st.profileTimer = null; saveProfileNow(); }
    if (st.saveTimer) { clearTimeout(st.saveTimer); st.saveTimer = null; saveProjectNow(); }
  }

  // ---------------- data ----------------
  async function selectPlayer(pid, rerender = true) {
    st.playerId = Number(pid) || null;
    st.project = null;
    st.info = null;
    st.clips = [];
    st.projects = [];
    if (!st.playerId) { if (rerender) render(); return; }
    try {
      const [info, clipsRes, projects] = await Promise.all([
        api().showcaseGetProfile(st.playerId),
        api().showcasePlayerClips(st.playerId),
        api().showcaseListProjects(st.playerId),
      ]);
      st.info = info;
      st.stats = info.stats || {};
      st.clips = clipsRes.clips || [];
      st.projects = Array.isArray(projects) ? projects : [];
      if (st.projects.length) {
        st.project = await api().showcaseGetProject(st.projects[0].id);
      }
    } catch (err) {
      toast(err?.message || _t("showcase.err_load", "Studio konnte nicht geladen werden."), "error");
    }
    if (rerender) render();
  }

  async function reloadClips() {
    if (!st.playerId) return;
    try {
      const res = await api().showcasePlayerClips(st.playerId);
      st.clips = res.clips || [];
    } catch (_e) { /* keep old */ }
  }

  async function ensureProject() {
    if (st.project) return st.project;
    const name = _t("showcase.default_project_name", "Mein Spieler-Video {year}", { year: new Date().getFullYear() + 1 });
    st.project = await api().showcaseCreateProject({ player_id: st.playerId, name, template_key: "broadcast" });
    st.projects = [st.project, ...st.projects];
    return st.project;
  }

  function markDirty() {
    st.saveState = "dirty";
    updateSaveBadge();
    if (st.saveTimer) clearTimeout(st.saveTimer);
    st.saveTimer = setTimeout(() => { st.saveTimer = null; saveProjectNow(); }, 650);
  }

  async function saveProjectNow() {
    if (!st.project) return;
    st.saveState = "saving";
    updateSaveBadge();
    try {
      const p = st.project;
      const res = await api().showcaseUpdateProject(p.id, {
        name: p.name, template_key: p.template_key, design: p.design, items: p.items, options: p.options,
      });
      if (st.project && st.project.id === res.id) {
        st.project.planned_seconds = res.planned_seconds;
        st.project.name = res.name;
      }
      st.saveState = "saved";
      refreshSummary();
      schedulePreviewRefresh();
    } catch (err) {
      st.saveState = "error";
      toast(err?.message || _t("showcase.err_save", "Speichern fehlgeschlagen – deine Änderungen bleiben hier erhalten."), "error");
    }
    updateSaveBadge();
  }

  function profileDirty() {
    st.saveState = "dirty";
    updateSaveBadge();
    if (st.profileTimer) clearTimeout(st.profileTimer);
    st.profileTimer = setTimeout(() => { st.profileTimer = null; saveProfileNow(); }, 700);
  }

  async function saveProfileNow() {
    if (!st.playerId || !st.info) return;
    st.saveState = "saving";
    updateSaveBadge();
    try {
      const res = await api().showcaseSaveProfile(st.playerId, st.info.profile);
      st.info.has_saved_profile = true;
      st.stats = res.stats || st.stats;
      st.saveState = "saved";
      schedulePreviewRefresh();
    } catch (err) {
      st.saveState = "error";
      toast(err?.message || _t("showcase.err_save", "Speichern fehlgeschlagen – deine Änderungen bleiben hier erhalten."), "error");
    }
    updateSaveBadge();
  }

  function updateSaveBadge() {
    const el = rootEl?.querySelector("#scSaveBadge");
    if (!el) return;
    const map = {
      saved: ["ok", _t("showcase.saved", "✓ Gespeichert")],
      dirty: ["pending", _t("showcase.saving_soon", "• Änderungen…")],
      saving: ["pending", _t("showcase.saving", "Speichert…")],
      error: ["err", _t("showcase.save_error", "! Nicht gespeichert")],
    };
    const [cls, txt] = map[st.saveState] || map.saved;
    el.className = `sc-save-badge ${cls}`;
    el.textContent = txt;
  }

  // ---------------- render shell ----------------
  function render() {
    if (!rootEl || !st.open) return;
    const stepIdx = STEPS.indexOf(st.step);
    const player = st.info?.player;
    const stepTitles = {
      player: _t("showcase.step_player", "Spieler & Steckbrief"),
      scenes: _t("showcase.step_scenes", "Szenen"),
      design: _t("showcase.step_design", "Design"),
      cards: _t("showcase.step_cards", "Vorspann & Nachspann"),
      export: _t("showcase.step_export", "Video erstellen"),
    };
    const canGo = (s) => s === "player" || Boolean(st.playerId);
    rootEl.innerHTML = `
      <header class="sc-header">
        <div class="sc-brand">
          <span class="sc-brand-star" aria-hidden="true">⭐</span>
          <div>
            <div class="sc-title">${esc(_t("showcase.title", "Spieler-Showcase"))}</div>
            <div class="sc-subtitle">${esc(_t("showcase.subtitle", "Bewerbungs- & Scouting-Video für einen Spieler"))}</div>
          </div>
        </div>
        ${player ? `<div class="sc-player-chip">#${esc(player.jersey_number)} · ${esc(player.name)}</div>` : ""}
        <div class="sc-spacer"></div>
        <span id="scSaveBadge" class="sc-save-badge ok"></span>
        <select id="scLang" class="sc-lang" aria-label="Language">
          ${["de", "en", "pt-PT", "pt-BR"].map((l) => `<option value="${l}" ${(window.DavidI18n?.getLang?.() || "de") === l ? "selected" : ""}>${l.toUpperCase()}</option>`).join("")}
        </select>
        <button type="button" class="sm ghost" data-act="help">❓ ${esc(_t("showcase.help", "Hilfe"))}</button>
        <button type="button" class="sm" data-act="close">✕ ${esc(_t("showcase.close", "Zurück zur Übersicht"))}</button>
      </header>
      <nav class="sc-stepper" aria-label="Steps">
        ${STEPS.map((s, i) => `
          <button type="button" class="sc-step ${s === st.step ? "active" : ""} ${i < stepIdx ? "done" : ""}" data-act="goto" data-step="${s}" ${canGo(s) ? "" : "disabled"}>
            <span class="sc-step-num">${i < stepIdx ? "✓" : i + 1}</span><span class="sc-step-label">${esc(stepTitles[s])}</span>
          </button>`).join('<span class="sc-step-line"></span>')}
      </nav>
      <main class="sc-body" id="scBody">${renderStep()}</main>
      <footer class="sc-footer">
        <button type="button" class="lg ghost" data-act="prev" ${stepIdx === 0 ? "disabled" : ""}>← ${esc(_t("showcase.back", "Zurück"))}</button>
        <div class="sc-summary" id="scSummary">${summaryHtml()}</div>
        ${stepIdx < STEPS.length - 1
          ? `<button type="button" class="lg primary" data-act="next" ${st.playerId ? "" : "disabled"}>${esc(_t("showcase.next", "Weiter"))} →</button>`
          : `<span></span>`}
      </footer>
      ${st.editClipId ? renderSceneEditor() : ""}
    `;
    updateSaveBadge();
    afterRender();
  }

  function summaryHtml() {
    if (!st.project) return st.playerId ? esc(_t("showcase.summary_none", "Noch kein Video angelegt")) : "";
    const n = enabledItems().length;
    const games = new Set(enabledItems().map((i) => clipById(i.clip_id)?.video_id).filter(Boolean)).size;
    return esc(_t("showcase.summary", "{n} Szenen aus {games} Spielen · ca. {dur} min", { n, games, dur: fmtDur(st.project.planned_seconds || 0) }));
  }
  function refreshSummary() {
    const el = rootEl?.querySelector("#scSummary");
    if (el) el.innerHTML = summaryHtml();
  }

  function renderStep() {
    switch (st.step) {
      case "player": return renderPlayerStep();
      case "scenes": return renderScenesStep();
      case "design": return renderDesignStep();
      case "cards": return renderCardsStep();
      case "export": return renderExportStep();
      default: return "";
    }
  }

  const PLACEHOLDER_TEAMS = new Set(["meine mannschaft (vorlage)", "einzelspieler", "individual players", "jogadores individuais"]);
  function isPlaceholderTeam(name) {
    return PLACEHOLDER_TEAMS.has(String(name || "").trim().toLowerCase());
  }

  // ---------------- Step 1: Player & Sedcard ----------------
  function renderPlayerStep() {
    const opts = st.players.map((p) => {
      const mems = (p.memberships || []).filter((m) => !isPlaceholderTeam(m.team_name));
      const teamsTxt = mems.map((m) => `${m.team_name} #${m.jersey_number}`).join(", ");
      return `<option value="${p.id}" ${Number(p.id) === st.playerId ? "selected" : ""}>#${esc(p.jersey_number)} · ${esc(p.name)}${teamsTxt ? ` (${esc(teamsTxt)})` : ""}</option>`;
    }).join("");
    const hasPlayer = Boolean(st.playerId && st.info);
    const quickFormHtml = `
        <div id="scNewPlayerForm" class="sc-quick-row ${hasPlayer ? "hidden" : ""}">
          <div class="muted small" style="width:100%">${esc(_t("showcase.p_quick_lead", "Einfach Trikotnummer eingeben und loslegen – keine Mannschaftsvorlage nötig (Name & Steckbrief kannst du jederzeit ergänzen)."))}</div>
          <div class="sc-row">
            <input id="scNewPlayerNum" type="number" min="0" max="99" placeholder="${esc(_t("showcase.p_num_ph", "Nr. (z. B. 8)"))}" style="width:130px">
            <input id="scNewPlayerName" type="text" maxlength="60" placeholder="${esc(_t("showcase.p_name_opt_ph", "Name (optional)"))}" style="flex:1;min-width:160px">
            <button type="button" class="primary sm" data-act="create-player" data-busy-key="create-player">${esc(_t("showcase.p_quick_start", "Mit Nummer starten"))}</button>
          </div>
        </div>`;
    const intro = `
      <section class="sc-card sc-hero-card">
        <h2>${esc(_t("showcase.p_heading", "Für wen erstellen wir das Video?"))}</h2>
        <p class="muted">${esc(_t("showcase.p_lead", "Wähle den Spieler. Alle Szenen aus allen Spielen & Mannschaften werden automatisch gesammelt – auch bei wechselnden Trikotnummern."))}</p>
        ${hasPlayer ? "" : quickFormHtml}
        <div class="sc-row" style="margin-top:${hasPlayer ? "0" : "12px"}">
          <select id="scPlayerSelect" class="sc-big-select">
            <option value="">${esc(_t("showcase.p_choose", "– Spieler wählen –"))}</option>${opts}
          </select>
          ${hasPlayer ? `<button type="button" class="sm" data-act="toggle-new-player">+ ${esc(_t("showcase.p_new", "Neuer Spieler"))}</button>` : ""}
        </div>
        ${hasPlayer ? quickFormHtml : ""}
      </section>`;
    if (!st.playerId || !st.info) return `<div class="sc-narrow">${intro}</div>`;
    const pr = st.info.profile;
    const projects = st.projects.length ? `
      <div class="sc-projects">
        ${st.projects.map((p) => `
          <div class="sc-project ${st.project && st.project.id === p.id ? "active" : ""}">
            <button type="button" class="link-btn" data-act="open-project" data-id="${p.id}">🎬 ${esc(p.name)}</button>
            <span class="muted small">${esc(fmtDate(String(p.updated_at || "").slice(0, 10)))}</span>
            <button type="button" class="ghost sm" data-act="delete-project" data-id="${p.id}" title="${esc(_t("showcase.p_delete", "Löschen"))}">🗑</button>
          </div>`).join("")}
        <button type="button" class="sm" data-act="new-project" data-busy-key="new-project">+ ${esc(_t("showcase.p_new_project", "Weiteres Video anlegen"))}</button>
      </div>` : "";
    const photoUrl = pr.photo_asset ? `/api/showcase/assets/${encodeURIComponent(pr.photo_asset)}` : "";
    const chip = (group, val, label, active) => `<button type="button" class="sc-chip ${active ? "active" : ""}" data-act="pf-chip" data-group="${group}" data-val="${esc(val)}">${esc(label)}</button>`;
    return `
      <div class="sc-grid-2">
        <div class="sc-col">
          ${intro}
          ${projects ? `<section class="sc-card"><h3>${esc(_t("showcase.p_projects", "Gespeicherte Videos dieses Spielers"))}</h3>${projects}</section>` : ""}
          <section class="sc-card">
            <h3>${esc(_t("showcase.p_photo", "Spielerfoto (für den Vorspann)"))}</h3>
            <div class="sc-photo-row">
              <div class="sc-photo" style="${photoUrl ? `background-image:url('${photoUrl}')` : ""}">${photoUrl ? "" : "📷"}</div>
              <div class="sc-col">
                <button type="button" class="sm" data-act="upload" data-kind="photo" data-busy-key="upload-photo">📷 ${esc(_t("showcase.p_photo_btn", "Foto wählen"))}</button>
                ${photoUrl ? `<button type="button" class="ghost sm" data-act="remove-photo">${esc(_t("showcase.remove", "Entfernen"))}</button>` : ""}
                <span class="muted small">${esc(_t("showcase.p_photo_hint", "Ohne Foto nimmt DAVID automatisch ein Standbild aus der besten Szene."))}</span>
              </div>
            </div>
          </section>
        </div>
        <div class="sc-col">
          <section class="sc-card">
            <h3>${esc(_t("showcase.p_sedcard", "Steckbrief"))}</h3>
            <div class="sc-form-grid">
              <label>${esc(_t("showcase.f_display_name", "Name im Video"))}<input data-pf="display_name" maxlength="40" value="${esc(pr.display_name)}" placeholder="${esc(st.info.player.name)}"></label>
              <label>${esc(_t("showcase.f_jersey", "Trikotnummer im Video"))}<input data-pf="jersey_number" type="number" min="0" max="99" value="${pr.jersey_number ?? ""}" placeholder="${esc(st.info.player.jersey_number)}"></label>
              <label>${esc(_t("showcase.f_birth_year", "Jahrgang"))}<input data-pf="birth_year" type="number" min="1940" max="2030" value="${pr.birth_year ?? ""}" placeholder="2008"></label>
              <label>${esc(_t("showcase.f_height", "Größe (cm)"))}<input data-pf="height_cm" type="number" min="100" max="235" value="${pr.height_cm ?? ""}" placeholder="185"></label>
              <label>${esc(_t("showcase.f_club", "Aktueller Verein"))}<input data-pf="club" maxlength="48" value="${esc(pr.club)}"></label>
              <label>${esc(_t("showcase.f_league", "Liga / Spielklasse"))}<input data-pf="league" maxlength="48" value="${esc(pr.league)}"></label>
              <label>${esc(_t("showcase.f_nationality", "Nationalität (optional)"))}<input data-pf="nationality" maxlength="32" value="${esc(pr.nationality)}"></label>
              <label>${esc(_t("showcase.f_availability", "Verfügbar ab (optional)"))}<input data-pf="availability" maxlength="48" value="${esc(pr.availability)}" placeholder="07/2027"></label>
            </div>
            <div class="sc-field-label">${esc(_t("showcase.f_hand", "Wurfhand"))}</div>
            <div class="sc-chips">${["rechts", "links", "beid"].map((h) => chip("hand", h, _t(`showcase.hand_${h}`, h), pr.hand === h)).join("")}</div>
            <div class="sc-field-label">${esc(_t("showcase.f_positions", "Position(en) – bis zu 3"))}</div>
            <div class="sc-chips">${POS.map((p) => chip("positions", p, posLabel(p), (pr.positions || []).includes(p))).join("")}</div>
            <label class="sc-block">${esc(_t("showcase.f_bio", "Kurzer Werdegang (max. 240 Zeichen)"))}
              <textarea data-pf="bio" maxlength="240" rows="3" placeholder="${esc(_t("showcase.f_bio_ph", "z. B. Schneller Linkshänder, stark im 1-gegen-1, seit 2022 Landesauswahl."))}">${esc(pr.bio)}</textarea>
              <span class="muted small" id="scBioCount">${(pr.bio || "").length}/240</span>
            </label>
            <div class="sc-field-label">${esc(_t("showcase.f_stations", "Stationen / Auswahl (bis zu 4)"))}</div>
            <div class="sc-form-grid">${[0, 1, 2, 3].map((i) => `<input data-station="${i}" maxlength="48" value="${esc((pr.stations || [])[i] || "")}" placeholder="${esc(i === 0 ? _t("showcase.f_station_ph", "z. B. Landesauswahl 2025") : "")}">`).join("")}</div>
          </section>
          <section class="sc-card">
            <h3>${esc(_t("showcase.p_contact", "Kontakt für Trainer & Vereine"))}</h3>
            <div class="sc-form-grid">
              <label>${esc(_t("showcase.f_contact_name", "Ansprechpartner"))}<input data-pf="contact_name" maxlength="48" value="${esc(pr.contact_name)}"></label>
              <label>${esc(_t("showcase.f_email", "E-Mail"))}<input data-pf="email" type="email" maxlength="80" value="${esc(pr.email)}"></label>
              <label>${esc(_t("showcase.f_phone", "Telefon"))}<input data-pf="phone" type="tel" maxlength="32" value="${esc(pr.phone)}"></label>
              <label>${esc(_t("showcase.f_url", "Link für QR-Code (optional)"))}<input data-pf="url" maxlength="160" value="${esc(pr.url)}" placeholder="https://"></label>
            </div>
            <div class="sc-field-label">${esc(_t("showcase.f_contact_role", "Wer ist der Kontakt?"))}</div>
            <div class="sc-chips">${["player", "parent", "coach", "agent"].map((r) => chip("contact_role", r, _t(`showcase.role_${r}`, r), pr.contact_role === r)).join("")}</div>
            <div class="sc-privacy">🔒 ${esc(_t("showcase.privacy", "Telefon & E-Mail erscheinen nur im Scouting-Video (16:9). Im Social-Media-Reel (9:16) bleiben sie standardmäßig ausgeblendet – wichtig bei Jugendspielern."))}</div>
          </section>
        </div>
      </div>`;
  }

  // ---------------- Step 2: Scenes ----------------
  function sceneThumb(c) {
    return c.file_exists ? `<img loading="lazy" src="/api/showcase/clips/${c.id}/frame?offset=0.8" alt="">` : `<div class="sc-thumb-off">🔌</div>`;
  }
  function renderScenesStep() {
    if (!st.project) {
      return `<div class="sc-narrow"><section class="sc-card sc-hero-card">
        <h2>${esc(_t("showcase.s_create_heading", "Los geht's: Video anlegen"))}</h2>
        <p class="muted">${esc(_t("showcase.s_create_lead", "DAVID wählt sofort die besten Szenen aus allen Spielen vor. Du kannst alles danach ändern."))}</p>
        <button type="button" class="lg primary" data-act="new-project" data-busy-key="new-project">⭐ ${esc(_t("showcase.s_create_btn", "Video anlegen & beste Szenen wählen"))}</button>
      </section>${renderMoreScenesHelp()}</div>`;
    }
    const sel = items();
    const selectedIds = new Set(sel.map((i) => Number(i.clip_id)));
    const missing = new Set((st.project.missing_clip_ids || []).map(Number));
    const selectedHtml = sel.length ? sel.map((it, idx) => {
      const c = clipById(it.clip_id);
      if (!c) return "";
      const fx = it.fx || {};
      const fxBadges = [
        (fx.spotlight || (st.project.auto_spotlights || {})[String(c.id)]) ? "🎯" : "",
        fx.camera && fx.camera !== "none" ? "🔍" : "",
        Number(fx.speed) < 1 ? "🐢" : "",
        Number(fx.replay) > 0 ? "🔁" : "",
        fx.entry || fx.exit ? "✨" : "",
      ].join("");
      return `
        <li class="sc-sel-item ${it.enabled ? "" : "off"} ${missing.has(Number(c.id)) ? "missing" : ""}" draggable="true" data-drag-id="${c.id}">
          <span class="sc-drag" title="${esc(_t("showcase.s_drag", "Ziehen zum Sortieren"))}">⋮⋮</span>
          <span class="sc-idx">${idx + 1}</span>
          <div class="sc-thumb">${sceneThumb(c)}</div>
          <div class="sc-sel-meta">
            <div class="sc-sel-title">${esc((c.tag_labels || []).join(", ") || _t("showcase.s_scene", "Szene"))} <span class="muted small">${fmtDur(c.duration)}</span></div>
            <div class="muted small">${esc(c.opponent ? `${_t("showcase.vs", "vs.")} ${c.opponent}` : c.video_title || "")} · ${esc(fmtDate(c.match_date))}</div>
            ${missing.has(Number(c.id)) ? `<div class="sc-warn small">🔌 ${esc(_t("showcase.s_offline", "Video offline – wird beim Export übersprungen"))}</div>` : ""}
          </div>
          <span class="sc-fx-badges" title="${esc(_t("showcase.s_fx_title", "Effekte"))}">${fxBadges}</span>
          <div class="sc-sel-actions">
            <button type="button" class="sm primary" data-act="edit-scene" data-id="${c.id}">✨ ${esc(_t("showcase.s_edit", "Effekte"))}</button>
            <button type="button" class="ghost sm" data-act="move" data-id="${c.id}" data-dir="-1" ${idx === 0 ? "disabled" : ""} aria-label="up">▲</button>
            <button type="button" class="ghost sm" data-act="move" data-id="${c.id}" data-dir="1" ${idx === sel.length - 1 ? "disabled" : ""} aria-label="down">▼</button>
            <button type="button" class="ghost sm" data-act="remove-scene" data-id="${c.id}" aria-label="remove">✕</button>
          </div>
        </li>`;
    }).join("") : `<li class="sc-empty">${esc(_t("showcase.s_empty_sel", "Noch keine Szenen ausgewählt – rechts mit ＋ hinzufügen oder „Beste Szenen wählen“ klicken."))}</li>`;

    const byGame = new Map();
    st.clips.forEach((c) => {
      const k = c.video_id;
      if (!byGame.has(k)) byGame.set(k, { title: c.opponent ? `${_t("showcase.vs", "vs.")} ${c.opponent}` : c.video_title, date: c.match_date, team: c.team_name, list: [] });
      byGame.get(k).list.push(c);
    });
    const poolHtml = st.clips.length ? [...byGame.values()].map((g) => `
      <div class="sc-game">
        <div class="sc-game-head"><strong>${esc(g.title || "")}</strong> <span class="muted small">${esc(fmtDate(g.date))}${g.team ? ` · ${esc(g.team)}` : ""}</span></div>
        <div class="sc-pool">
          ${g.list.map((c) => `
            <div class="sc-pool-item ${selectedIds.has(Number(c.id)) ? "in" : ""} ${c.negative ? "neg" : ""}">
              <div class="sc-thumb">${sceneThumb(c)}</div>
              <div class="sc-pool-meta">
                <div class="small"><strong>${esc((c.tag_labels || []).join(", ") || _t("showcase.s_scene", "Szene"))}</strong></div>
                <div class="muted small">${fmtDur(c.duration)} ${c.suggested ? `· ⭐ ${esc(_t("showcase.s_top", "Top"))}` : ""}${c.confirmed ? "" : ` · ${esc(_t("showcase.s_unconfirmed", "unbestätigt"))}`}${c.raw_ocr_text ? ` · <span class="sc-ocr-badge">${esc(_t("showcase.s_ocr_badge", "erkannt: {ocr}", { ocr: c.raw_ocr_text }))}${c.ai_confidence != null ? ` (${Math.round(c.ai_confidence * 100)} %)` : ""}</span>` : ""}</div>
              </div>
              ${selectedIds.has(Number(c.id))
                ? `<button type="button" class="ghost sm" data-act="remove-scene" data-id="${c.id}">✓</button>`
                : `<button type="button" class="sm" data-act="add-scene" data-id="${c.id}" ${c.file_exists ? "" : "disabled"}>＋</button>`}
            </div>`).join("")}
        </div>
      </div>`).join("") : `<div class="sc-empty">${esc(_t("showcase.s_no_clips", "Für diesen Spieler gibt es noch keine Szenen. Unten kannst du sie ganz einfach sammeln."))}</div>`;

    return `
      <div class="sc-toolbar">
        <button type="button" class="primary" data-act="auto-pick" data-busy-key="auto-pick">⭐ ${esc(_t("showcase.s_autopick", "Beste Szenen automatisch wählen"))}</button>
        <select id="scAutoCount">${[8, 12, 15, 20].map((n) => `<option value="${n}" ${n === 12 ? "selected" : ""}>${esc(_t("showcase.s_count", "{n} Szenen", { n }))}</option>`).join("")}</select>
        <div class="sc-seg">
          <button type="button" class="${st.project.options.order !== "chrono" ? "active" : ""}" data-act="order" data-val="best">${esc(_t("showcase.s_order_best", "Beste zuerst"))}</button>
          <button type="button" class="${st.project.options.order === "chrono" ? "active" : ""}" data-act="order" data-val="chrono">${esc(_t("showcase.s_order_chrono", "Chronologisch"))}</button>
        </div>
        <div class="sc-spacer"></div>
        <button type="button" class="sm" data-act="fx-all">✨ ${esc(_t("showcase.s_fx_all", "Ein Effekt für alle Szenen"))}</button>
      </div>
      <div class="sc-grid-2">
        <section class="sc-card">
          <h3>${esc(_t("showcase.s_selected", "Dein Video – Reihenfolge"))}</h3>
          <p class="muted small">${esc(_t("showcase.s_selected_hint", "Tipp: Klicke bei jeder Szene auf „Effekte“ und dann einmal auf den Spieler – so sehen Trainer sofort, um wen es geht."))}</p>
          <ol class="sc-sel-list" id="scSelList">${selectedHtml}</ol>
        </section>
        <section class="sc-card">
          <h3>${esc(_t("showcase.s_pool", "Alle Szenen des Spielers"))} <span class="muted small">(${st.clips.length})</span></h3>
          <div class="sc-pool-wrap">${poolHtml}</div>
        </section>
      </div>
      ${renderMoreScenesHelp()}`;
  }

  function renderMoreScenesHelp() {
    const vids = st.markerVideos.length ? st.markerVideos : st.allVideos;
    const vidOpts = vids.map((v) => `<option value="${v.id}" ${Number(v.id) === Number(st.markerVideoId) ? "selected" : ""}>${esc(v.title)}${v.match_date ? ` · ${esc(fmtDate(v.match_date))}` : ""}</option>`).join("");
    const player = st.info?.player || {};
    return `
      <section class="sc-card sc-more">
        <h3>${esc(_t("showcase.m_heading", "Mehr Szenen sammeln – nur für diesen Spieler"))}</h3>
        <div class="sc-row sc-wrap">
          <select id="scMarkerVideo" class="sc-big-select"><option value="">${esc(_t("showcase.m_choose_video", "– Spielvideo wählen –"))}</option>${vidOpts}</select>
          <button type="button" class="sm primary" data-act="link-video" data-busy-key="link-video">⚡ ${esc(_t("showcase.m_link_video", "Video direkt vom PC"))}</button>
          <button type="button" class="sm" data-act="add-video" data-busy-key="add-video">📂 ${esc(_t("showcase.m_add_video", "Neues Video vom PC"))}</button>
          <input id="scHiddenVideo" type="file" accept="video/*" class="hidden">
        </div>
        <div class="sc-grid-2">
          <div class="sc-option-card">
            <div class="sc-option-title">⚡ ${esc(_t("showcase.m_quick_title", "Schnell selbst markieren (empfohlen)"))}</div>
            <div class="muted small">${esc(_t("showcase.m_quick_desc", "Video läuft – bei jeder guten Aktion einfach die passende Taste drücken. DAVID schneidet die Szene automatisch davor und danach."))}</div>
            <button type="button" class="primary sm" data-act="open-marker" ${st.markerVideoId ? "" : "disabled"}>▶ ${esc(_t("showcase.m_quick_btn", "Markieren starten"))}</button>
          </div>
          <div class="sc-option-card">
            <div class="sc-option-title">🔍 ${esc(_t("showcase.m_auto_title", "Automatisch nur diesen Spieler suchen"))}</div>
            <div class="muted small">${esc(_t("showcase.m_auto_desc", "DAVID sucht im Hintergrund nach der Trikotnummer und ignoriert alle anderen Spieler. Du kannst währenddessen weiterarbeiten."))}</div>
            <div class="sc-row">
              <label class="small">${esc(_t("showcase.m_jersey_today", "Nummer in diesem Spiel"))} <input id="scAutoJersey" type="number" min="0" max="99" value="${esc(st.searchJob?.jersey ?? st.info?.profile?.jersey_number ?? player.jersey_number ?? "")}" style="width:70px"></label>
              <button type="button" class="sm primary" data-act="auto-search" data-busy-key="auto-search" ${st.markerVideoId && !(st.searchJob && ["queued", "running"].includes(st.searchJob.status)) ? "" : "disabled"}>🔍 ${esc(_t("showcase.m_auto_btn", "Suche starten"))}</button>
            </div>
            <div id="scSearchStatus" class="sc-search-status-wrap">${renderSearchStatusHtml()}</div>
          </div>
        </div>
        <div id="scMarker" class="sc-marker hidden"></div>
      </section>`;
  }

  function renderSearchStatusHtml() {
    const sj = st.searchJob;
    if (!sj) return "";
    const status = String(sj.status || "");
    const pct = Math.max(0, Math.min(100, Math.round(Number(sj.progress) || 0)));
    const sb = sj.result?.stage_b || sj.result || null;
    if (status === "queued" || status === "running") {
      return `
        <div class="sc-search-box is-running">
          <div class="sc-row">
            <strong>${esc(_t("showcase.sr_running", "Suche nach #{num} läuft…", { num: sj.jersey ?? "?" }))}</strong>
            <div class="sc-spacer"></div>
            <span class="mono small">${pct} %</span>
          </div>
          <div class="progress-bar"><div class="progress-fill" style="width:${pct}%"></div></div>
          <div class="small muted">${esc(sj.message || _t("showcase.sr_preparing", "Bereite Erkennung vor…"))}</div>
          <div class="sc-row">
            <span class="small muted">${esc(_t("showcase.sr_live_hint", "Läuft im Hintergrund – Fortschritt siehst du live hier."))}</span>
            <div class="sc-spacer"></div>
            <button type="button" class="danger sm" data-act="cancel-search">${esc(_t("showcase.x_cancel", "Abbrechen"))}</button>
          </div>
        </div>`;
    }
    if (status === "cancelled") {
      return `
        <div class="sc-search-box is-warn">
          <strong>${esc(_t("showcase.sr_cancelled", "Suche abgebrochen."))}</strong>
          <div class="small muted">${esc(sj.message || "")}</div>
        </div>`;
    }
    if (status === "failed") {
      return `
        <div class="sc-search-box is-err">
          <strong>${esc(_t("showcase.sr_failed", "Suche fehlgeschlagen."))}</strong>
          <div class="small">${esc(sj.error || sj.message || "")}</div>
        </div>`;
    }
    if (status === "completed") {
      const tracks = Number(sb?.tracks_saved ?? 0);
      const ocrTries = Number(sb?.ocr_attempts ?? 0);
      const clipsFound = Number(sb?.clips_created ?? 0);
      const foundIds = Array.isArray(sb?.created_clip_ids) ? sb.created_clip_ids : [];
      const countsObj = (sb && typeof sb.detected_numbers_counts === "object" && sb.detected_numbers_counts) ? sb.detected_numbers_counts : {};
      const numEntries = Object.entries(countsObj)
        .map(([k, v]) => [Number(k), Number(v)])
        .filter(([k, v]) => Number.isFinite(k) && v > 0)
        .sort((a, b) => b[1] - a[1]);
      const numsHtml = numEntries.length
        ? numEntries.map(([num, cnt]) => `<span class="sc-num-chip ${Number(num) === Number(sj.jersey) ? "is-target" : ""}">#${esc(num)} <span class="muted">(${cnt}×)</span></span>`).join("")
        : `<span class="muted small">${esc(_t("showcase.sr_no_nums", "keine Nummern lesbar"))}</span>`;
      const reasonKey = sb?.reason_hint || "";
      const reasonMap = {
        no_persons_detected: _t("showcase.sr_reason_no_persons", "Im Video wurden keine Personen-Spuren erkannt."),
        players_too_small_or_blurry: _t("showcase.sr_reason_small", "Die Spieler waren im Bildausschnitt zu klein oder zu unscharf für die Nummernerkennung."),
        no_numbers_readable: _t("showcase.sr_reason_unreadable", "Es konnten keine Trikotnummern eindeutig gelesen werden (Kamera-Winkel, Licht oder Bewegung)."),
        target_number_not_seen: _t("showcase.sr_reason_not_seen", "Andere Nummern wurden erkannt, aber #{num} war nicht eindeutig lesbar.", { num: sj.jersey ?? "?" }),
      };
      const reasonTxt = clipsFound === 0 ? (reasonMap[reasonKey] || reasonMap.target_number_not_seen) : "";
      return `
        <div class="sc-search-box ${clipsFound > 0 ? "is-ok" : "is-warn"}">
          <div class="sc-row">
            <strong>${esc(clipsFound > 0
              ? _t("showcase.sr_done_found", "✓ {n} Szene(n) für #{num} gefunden", { n: clipsFound, num: sj.jersey ?? "?" })
              : _t("showcase.sr_done_none", "Keine Szene für #{num} gefunden", { num: sj.jersey ?? "?" }))}</strong>
          </div>
          <div class="small muted">${esc(_t("showcase.sr_diag", "Geprüft: {tracks} Personen-Spuren · {ocr} Trikot-Ausschnitte", { tracks, ocr: ocrTries }))}</div>
          <div class="sc-num-row">
            <span class="small muted">${esc(_t("showcase.sr_nums_label", "Gelesene Nummern:"))}</span>
            ${numsHtml}
          </div>
          ${clipsFound > 0 && foundIds.length > 0 ? `
            <div class="sc-row" style="margin-top:4px">
              <button type="button" class="success sm" data-act="adopt-found" data-busy-key="adopt-found">✓ ${esc(_t("showcase.sr_adopt_btn", "Alle {n} gefundenen Szenen ins Video übernehmen", { n: clipsFound }))}</button>
            </div>` : ""}
          ${clipsFound === 0 ? `
            <div class="small">${esc(reasonTxt)}</div>
            <div class="sc-row" style="margin-top:4px">
              <button type="button" class="primary sm" data-act="open-marker" ${st.markerVideoId ? "" : "disabled"}>▶ ${esc(_t("showcase.sr_fallback_mark", "Stattdessen schnell selbst markieren"))}</button>
            </div>` : ""}
        </div>`;
    }
    return "";
  }

  function updateSearchStatusBox() {
    const wrap = rootEl?.querySelector("#scSearchStatus");
    if (wrap) wrap.innerHTML = renderSearchStatusHtml();
    const btn = rootEl?.querySelector('[data-act="auto-search"]');
    if (btn) {
      const running = Boolean(st.searchJob && ["queued", "running"].includes(st.searchJob.status));
      btn.disabled = !st.markerVideoId || running;
    }
  }

  function renderMarker() {
    const box = rootEl?.querySelector("#scMarker");
    if (!box || !st.markerVideoId) return;
    box.classList.remove("hidden");
    box.innerHTML = `
      <div class="sc-marker-grid">
        <video id="scMarkerVideoEl" src="/api/videos/${st.markerVideoId}/stream" controls preload="metadata" playsinline></video>
        <div class="sc-col">
          <div class="muted small">${esc(_t("showcase.m_keys_hint", "Tasten: T = Tor · A = Assist · 1 = 1-gegen-1 · B = Ballgewinn · P = Parade · S = Starke Aktion · Leertaste = Pause"))}</div>
          <div class="sc-mark-btns">
            ${MARK_TAGS.map((m) => `<button type="button" class="sc-mark-btn" data-act="mark" data-tag="${m.key}" data-busy-key="mark"><kbd>${m.hotkey.toUpperCase()}</kbd> ${esc(tagLabel(m.key))}</button>`).join("")}
          </div>
          <div class="sc-row">
            <button type="button" class="ghost sm" data-act="seek" data-sec="-5">⏪ 5s</button>
            <button type="button" class="ghost sm" data-act="seek" data-sec="5">5s ⏩</button>
            <button type="button" class="ghost sm" data-act="rate">${esc(_t("showcase.m_speed", "Tempo"))} 1× / 2×</button>
            <div class="sc-spacer"></div>
            <button type="button" class="ghost sm" data-act="undo-mark" ${st.lastMarks.length ? "" : "disabled"}>↶ ${esc(_t("showcase.m_undo", "Letzte rückgängig"))}</button>
            <button type="button" class="sm" data-act="close-marker">✓ ${esc(_t("showcase.m_done", "Fertig"))}</button>
          </div>
          <div class="sc-mark-log small" id="scMarkLog">${st.lastMarks.slice(-6).reverse().map((m) => `<div>✓ ${esc(tagLabel(m.tag))} · ${fmtDur(m.t)}</div>`).join("")}</div>
        </div>
      </div>`;
    box.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  function stopMarkerVideo() {
    const v = rootEl?.querySelector("#scMarkerVideoEl");
    if (v) { try { v.pause(); v.removeAttribute("src"); v.load(); } catch (_e) { /* ignore */ } }
  }

  // ---------------- Scene editor (effects + 1-click spotlight) ----------------
  function renderSceneEditor() {
    const it = items().find((i) => Number(i.clip_id) === Number(st.editClipId));
    const c = clipById(st.editClipId);
    if (!it || !c) return "";
    const fx = it.fx || {};
    const auto = (st.project.auto_spotlights || {})[String(c.id)];
    const spot = fx.spotlight || auto;
    const chipRow = (field, values, labelFn) => `<div class="sc-chips">${values.map((v) => `<button type="button" class="sc-chip ${String(fx[field] ?? "") === String(v) ? "active" : ""}" data-act="fx" data-field="${field}" data-val="${esc(v)}">${esc(labelFn(v))}</button>`).join("")}</div>`;
    const entryLabels = { "": _t("showcase.fx_default", "Standard (Design)"), none: _t("showcase.fx_none", "Keiner"), fade: _t("showcase.fx_fade_in", "Einblenden"), zoom_in: _t("showcase.fx_zoom_in", "Reinzoomen"), spin_in: _t("showcase.fx_spin_in", "Reindrehen"), fan_in: _t("showcase.fx_fan_in", "Auffächern"), slide_in: _t("showcase.fx_slide_in", "Reinschieben") };
    const exitLabels = { "": _t("showcase.fx_default", "Standard (Design)"), none: _t("showcase.fx_none", "Keiner"), fade: _t("showcase.fx_fade_out", "Ausblenden"), zoom_out: _t("showcase.fx_zoom_out", "Zurückzoomen"), spin_out: _t("showcase.fx_spin_out", "Zurückdrehen"), fan_out: _t("showcase.fx_fan_out", "Ausfächern"), slide_out: _t("showcase.fx_slide_out", "Rausschieben") };
    const camLabels = { none: _t("showcase.fx_cam_none", "Ruhig"), zoom_in: _t("showcase.fx_cam_zoom_in", "Langsam reinzoomen"), zoom_out: _t("showcase.fx_cam_zoom_out", "Langsam rauszoomen"), zoom_player: _t("showcase.fx_cam_player", "Auf Spieler zoomen") };
    return `
      <div class="sc-editor-backdrop" data-act="close-editor-bg">
        <div class="sc-editor" role="dialog" aria-modal="true">
          <div class="sc-editor-head">
            <strong>✨ ${esc(_t("showcase.e_title", "Szene gestalten"))}: ${esc((c.tag_labels || []).join(", "))}</strong>
            <span class="muted small">${esc(c.opponent ? `${_t("showcase.vs", "vs.")} ${c.opponent}` : "")} · ${fmtDur(c.duration)}</span>
            <div class="sc-spacer"></div>
            <button type="button" class="sm primary" data-act="close-editor">✓ ${esc(_t("showcase.e_done", "Fertig"))}</button>
          </div>
          <div class="sc-editor-body">
            <div class="sc-spot-wrap">
              <div class="sc-field-label">🎯 ${esc(_t("showcase.e_spot_title", "1 Klick auf den Spieler = Spotlight"))}</div>
              <div class="sc-spot-img" id="scSpotImg" data-act="set-spot">
                <img src="/api/showcase/clips/${c.id}/frame?offset=0.3" alt="" draggable="false">
                ${spot ? `<span class="sc-spot-ring" style="left:${spot.x * 100}%;top:${spot.y * 100}%"></span>` : ""}
              </div>
              <div class="muted small">${esc(spot
                ? (fx.spotlight ? _t("showcase.e_spot_set", "Spotlight gesetzt – zum Ändern einfach woanders klicken.") : _t("showcase.e_spot_auto", "Automatisch aus der Spielererkennung gesetzt – passt es nicht, einfach auf den richtigen Spieler klicken."))
                : _t("showcase.e_spot_hint", "Klicke auf den Spieler. Das Video friert am Anfang kurz ein und markiert ihn mit einem Kreis."))}</div>
              <div class="sc-row">
                ${fx.spotlight ? `<button type="button" class="ghost sm" data-act="clear-spot">${esc(_t("showcase.e_spot_clear", "Spotlight entfernen"))}</button>` : ""}
                <span class="small muted">${esc(_t("showcase.e_spot_freeze", "Standbild-Dauer"))}</span>
                ${chipRow("spotlight_seconds", ["0", "0.5", "0.8", "1.2"], (v) => (v === "0" ? _t("showcase.fx_no_freeze", "ohne") : `${String(v).replace(".", ",")} s`))}
              </div>
            </div>
            <div class="sc-col">
              <div class="sc-field-label">🔍 ${esc(_t("showcase.e_camera", "Kamera"))}</div>
              ${chipRow("camera", ["none", "zoom_in", "zoom_out", "zoom_player"], (v) => camLabels[v])}
              <div class="sc-field-label">▶ ${esc(_t("showcase.e_entry", "Szenen-Anfang"))}</div>
              ${chipRow("entry", ["", "none", "fade", "zoom_in", "spin_in", "fan_in", "slide_in"], (v) => entryLabels[v])}
              <div class="sc-field-label">⏹ ${esc(_t("showcase.e_exit", "Szenen-Ende"))}</div>
              ${chipRow("exit", ["", "none", "fade", "zoom_out", "spin_out", "fan_out", "slide_out"], (v) => exitLabels[v])}
              <div class="sc-field-label">🐢 ${esc(_t("showcase.e_speed", "Tempo / Zeitlupe"))}</div>
              ${chipRow("speed", ["1", "0.75", "0.5", "0.25"], (v) => `${String(v).replace(".", ",")}×`)}
              <div class="sc-field-label">🔁 ${esc(_t("showcase.e_replay", "Wiederholung in Zeitlupe (letzte 3 s)"))}</div>
              ${chipRow("replay", ["0", "1", "2"], (v) => (v === "0" ? _t("showcase.fx_no_replay", "keine") : `${v}×`))}
              <div class="sc-field-label">✂ ${esc(_t("showcase.e_trim", "Szene kürzen / verlängern"))}</div>
              <div class="sc-row">
                <span class="small">${esc(_t("showcase.e_trim_start", "Anfang"))}</span>
                <button type="button" class="ghost sm" data-act="trim" data-field="trim_start" data-d="-1">−1 s</button>
                <span class="mono small">${(fx.trim_start || 0) > 0 ? "+" : ""}${Number(fx.trim_start || 0).toFixed(0)} s</span>
                <button type="button" class="ghost sm" data-act="trim" data-field="trim_start" data-d="1">+1 s</button>
                <span class="small">${esc(_t("showcase.e_trim_end", "Ende"))}</span>
                <button type="button" class="ghost sm" data-act="trim" data-field="trim_end" data-d="-1">−1 s</button>
                <span class="mono small">${(fx.trim_end || 0) > 0 ? "+" : ""}${Number(fx.trim_end || 0).toFixed(0)} s</span>
                <button type="button" class="ghost sm" data-act="trim" data-field="trim_end" data-d="1">+1 s</button>
              </div>
              <div class="sc-field-label">💬 ${esc(_t("showcase.e_caption", "Bauchbinde (Text unten)"))}</div>
              <label class="sc-row small"><input type="checkbox" data-fxcheck="lower_third" ${fx.lower_third !== false ? "checked" : ""}> ${esc(_t("showcase.e_caption_show", "Einblenden"))}</label>
              <input data-fxtext="caption" maxlength="70" value="${esc(fx.caption || "")}" placeholder="${esc(_t("showcase.e_caption_ph", "automatisch: Gegner · Datum · Aktion"))}">
              <div class="sc-row"><button type="button" class="ghost sm" data-act="fx-copy-all">⧉ ${esc(_t("showcase.e_copy_all", "Diese Effekte für alle Szenen übernehmen"))}</button></div>
            </div>
          </div>
        </div>
      </div>`;
  }

  // ---------------- Step 3: Design ----------------
  function renderDesignStep() {
    if (!st.project) return renderNeedProject();
    const d = st.project.design;
    const tplName = (k) => _t(`showcase.tpl_${k}`, k);
    const tplDesc = (k) => _t(`showcase.tpl_${k}_desc`, "");
    const chip = (field, values, labelFn) => `<div class="sc-chips">${values.map((v) => `<button type="button" class="sc-chip ${d[field] === v ? "active" : ""}" data-act="design" data-field="${field}" data-val="${v}">${esc(labelFn(v))}</button>`).join("")}</div>`;
    const color = (field, label) => `<label class="sc-color">${esc(label)}<input type="color" data-design-color="${field}" value="${esc(d[field])}"></label>`;
    const m = st.meta || {};
    const logoUrl = d.logo_asset ? `/api/showcase/assets/${encodeURIComponent(d.logo_asset)}` : "";
    const bgUrl = d.bg_image_asset ? `/api/showcase/assets/${encodeURIComponent(d.bg_image_asset)}` : "";
    return `
      <section class="sc-card">
        <h3>${esc(_t("showcase.d_templates", "1 Klick: Designvorlage wählen"))}</h3>
        <div class="sc-templates">
          ${st.templates.map((tpl) => `
            <button type="button" class="sc-tpl ${st.project.template_key === tpl.key ? "active" : ""}" data-act="template" data-key="${tpl.key}">
              <img loading="lazy" src="/api/showcase/templates/${tpl.key}/preview?player_id=${st.playerId}&profile=scout_16x9&n=${st.previewNonce}" alt="">
              <span class="sc-tpl-name">${esc(tplName(tpl.key))}</span>
              <span class="sc-tpl-desc">${esc(tplDesc(tpl.key))}</span>
            </button>`).join("")}
        </div>
      </section>
      <div class="sc-grid-2">
        <section class="sc-card">
          <h3>${esc(_t("showcase.d_customize", "Anpassen"))}</h3>
          <div class="sc-colors">
            ${color("primary", _t("showcase.d_c_primary", "Hintergrund"))}
            ${color("secondary", _t("showcase.d_c_secondary", "Verlauf"))}
            ${color("accent", _t("showcase.d_c_accent", "Akzent"))}
            ${color("highlight", _t("showcase.d_c_highlight", "Spotlight"))}
            ${color("text", _t("showcase.d_c_text", "Schrift"))}
            ${st.info?.player?.team_color ? `<button type="button" class="ghost sm" data-act="club-colors">🎨 ${esc(_t("showcase.d_club_colors", "Vereinsfarben übernehmen"))}</button>` : ""}
          </div>
          <div class="sc-field-label">${esc(_t("showcase.d_frame", "Rahmen"))}</div>
          ${chip("frame", m.frames || [], (v) => _t(`showcase.frame_${v}`, v))}
          <div class="sc-field-label">${esc(_t("showcase.d_background", "Hintergrund"))}</div>
          ${chip("background", m.backgrounds || [], (v) => _t(`showcase.bg_${v}`, v))}
          <div class="sc-row">
            <button type="button" class="sm" data-act="upload" data-kind="background" data-busy-key="upload-background">🖼 ${esc(_t("showcase.d_bg_upload", "Hintergrundbild wählen"))}</button>
            ${bgUrl ? `<span class="sc-mini" style="background-image:url('${bgUrl}')"></span><button type="button" class="ghost sm" data-act="remove-asset" data-field="bg_image_asset">${esc(_t("showcase.remove", "Entfernen"))}</button>` : ""}
          </div>
          <div class="sc-field-label">${esc(_t("showcase.d_logo", "Vereinslogo"))}</div>
          <div class="sc-row">
            <button type="button" class="sm" data-act="upload" data-kind="logo" data-busy-key="upload-logo">🛡 ${esc(_t("showcase.d_logo_upload", "Logo wählen (PNG)"))}</button>
            ${logoUrl ? `<span class="sc-mini contain" style="background-image:url('${logoUrl}')"></span><button type="button" class="ghost sm" data-act="remove-asset" data-field="logo_asset">${esc(_t("showcase.remove", "Entfernen"))}</button>` : ""}
          </div>
          ${logoUrl ? chip("logo_pos", m.logo_pos || [], (v) => _t(`showcase.pos_${v}`, v)) : ""}
          <div class="sc-field-label">${esc(_t("showcase.d_lower_third", "Bauchbinde"))}</div>
          ${chip("lower_third", m.lower_thirds || [], (v) => _t(`showcase.lt_${v}`, v))}
          <div class="sc-field-label">${esc(_t("showcase.d_font", "Schrift"))}</div>
          ${chip("font", m.fonts || [], (v) => _t(`showcase.font_${v}`, v))}
          <div class="sc-field-label">${esc(_t("showcase.d_transition", "Übergang zwischen Szenen"))}</div>
          ${chip("transition", m.transitions || [], (v) => _t(`showcase.tr_${v}`, v))}
          <div class="sc-field-label">${esc(_t("showcase.d_vertical", "Hochformat (9:16)"))}</div>
          ${chip("vertical_framing", ["fit", "follow"], (v) => _t(`showcase.vf_${v}`, v))}
          <label class="sc-row small"><input type="checkbox" data-design-check="show_player_badge" ${d.show_player_badge ? "checked" : ""}> ${esc(_t("showcase.d_badge", "Namens-Badge oben einblenden"))}</label>
        </section>
        <section class="sc-card sc-preview-card">
          ${previewHeader()}
          <img id="scPreviewScene" class="sc-preview ${st.previewProfile === "social_9x16" ? "vertical" : ""}" src="${previewUrl("scene")}" alt="">
          <div class="muted small">${esc(_t("showcase.d_preview_hint", "Vorschau mit der ersten Szene deines Videos."))}</div>
        </section>
      </div>`;
  }

  function previewHeader() {
    return `<div class="sc-row"><h3 style="margin:0">${esc(_t("showcase.preview", "Vorschau"))}</h3><div class="sc-spacer"></div>
      <div class="sc-seg">
        <button type="button" class="${st.previewProfile === "scout_16x9" ? "active" : ""}" data-act="preview-profile" data-val="scout_16x9">16:9</button>
        <button type="button" class="${st.previewProfile === "social_9x16" ? "active" : ""}" data-act="preview-profile" data-val="social_9x16">9:16</button>
      </div></div>`;
  }
  function previewUrl(kind) {
    if (!st.project) return "";
    return `/api/showcase/projects/${st.project.id}/preview/${kind}?profile=${st.previewProfile}&n=${st.previewNonce}&lang=${encodeURIComponent(window.DavidI18n?.getLang?.() || "de")}`;
  }
  let previewTimer = null;
  function schedulePreviewRefresh() {
    if (previewTimer) clearTimeout(previewTimer);
    previewTimer = setTimeout(() => {
      st.previewNonce += 1;
      ["scene", "intro", "outro"].forEach((k) => {
        const el = rootEl?.querySelector(`#scPreview${k[0].toUpperCase()}${k.slice(1)}`);
        if (el) el.src = previewUrl(k);
      });
    }, 350);
  }

  function renderNeedProject() {
    return `<div class="sc-narrow"><section class="sc-card sc-hero-card"><p>${esc(_t("showcase.need_project", "Bitte zuerst im Schritt „Szenen“ ein Video anlegen."))}</p>
      <button type="button" class="primary" data-act="goto" data-step="scenes">${esc(_t("showcase.step_scenes", "Szenen"))} →</button></section></div>`;
  }

  // ---------------- Step 4: Intro & Outro ----------------
  function renderCardsStep() {
    if (!st.project) return renderNeedProject();
    const d = st.project.design;
    const o = st.project.options;
    const stats = st.stats || {};
    const statRow = (key) => {
      const v = stats[key];
      const has = !(v === null || v === undefined || (v === 0 && key !== "games"));
      const shown = key.endsWith("_pct") ? (v != null ? `${v} %` : "–") : (v ?? 0);
      return `<label class="sc-stat ${has ? "" : "disabled"}"><input type="checkbox" data-stat="${key}" ${o.stats.includes(key) && has ? "checked" : ""} ${has ? "" : "disabled"}> <span>${esc(_t(`backend.showcase.stat_${key}`, key))}</span> <strong>${esc(shown)}</strong></label>`;
    };
    const durChips = (field, vals) => `<div class="sc-chips">${vals.map((v) => `<button type="button" class="sc-chip ${Number(d[field]) === v ? "active" : ""}" data-act="design" data-field="${field}" data-val="${v}" data-num="1">${v} s</button>`).join("")}</div>`;
    return `
      <div class="sc-grid-2">
        <section class="sc-card">
          <h3>🎬 ${esc(_t("showcase.c_intro", "Vorspann (Steckbrief)"))}</h3>
          <label class="sc-row"><input type="checkbox" data-opt="show_intro" ${o.show_intro ? "checked" : ""}> ${esc(_t("showcase.c_intro_show", "Vorspann zeigen"))}</label>
          <div class="sc-field-label">${esc(_t("showcase.c_layout", "Aufbau"))}</div>
          <div class="sc-chips">${(st.meta?.intro_layouts || []).map((v) => `<button type="button" class="sc-chip ${d.intro_layout === v ? "active" : ""}" data-act="design" data-field="intro_layout" data-val="${v}">${esc(_t(`showcase.layout_${v}`, v))}</button>`).join("")}</div>
          <div class="sc-field-label">${esc(_t("showcase.c_duration", "Dauer"))}</div>
          ${durChips("intro_seconds", [3, 4, 5, 6])}
          <button type="button" class="link-btn small" data-act="goto" data-step="player">✎ ${esc(_t("showcase.c_edit_sedcard", "Steckbrief bearbeiten"))}</button>
          <h3 style="margin-top:18px">🏁 ${esc(_t("showcase.c_outro", "Nachspann (Zahlen & Kontakt)"))}</h3>
          <label class="sc-row"><input type="checkbox" data-opt="show_outro" ${o.show_outro ? "checked" : ""}> ${esc(_t("showcase.c_outro_show", "Nachspann zeigen"))}</label>
          <div class="sc-field-label">${esc(_t("showcase.c_duration", "Dauer"))}</div>
          ${durChips("outro_seconds", [4, 5, 6, 8])}
          <div class="sc-field-label">${esc(_t("showcase.c_stats", "Echte DAVID-Zahlen (nur erfasste Spiele)"))}</div>
          <div class="sc-stats">${(st.meta?.stat_keys || []).map(statRow).join("")}</div>
          <div class="sc-field-label">${esc(_t("showcase.c_contact", "Kontakt"))}</div>
          <label class="sc-row small"><input type="checkbox" data-opt="show_contact" ${o.show_contact ? "checked" : ""}> ${esc(_t("showcase.c_contact_show", "Kontaktdaten zeigen"))}</label>
          <label class="sc-row small"><input type="checkbox" data-opt="show_qr" ${o.show_qr ? "checked" : ""}> ${esc(_t("showcase.c_qr", "QR-Code zeigen (Link oder E-Mail)"))}</label>
          <label class="sc-row small"><input type="checkbox" data-opt="social_show_contact" ${o.social_show_contact ? "checked" : ""}> ${esc(_t("showcase.c_social_contact", "Telefon & E-Mail auch im 9:16-Reel zeigen (nicht empfohlen)"))}</label>
        </section>
        <section class="sc-card sc-preview-card">
          ${previewHeader()}
          <div class="sc-field-label">${esc(_t("showcase.c_intro", "Vorspann (Steckbrief)"))}</div>
          <img id="scPreviewIntro" class="sc-preview ${st.previewProfile === "social_9x16" ? "vertical" : ""}" src="${previewUrl("intro")}" alt="">
          <div class="sc-field-label">${esc(_t("showcase.c_outro", "Nachspann (Zahlen & Kontakt)"))}</div>
          <img id="scPreviewOutro" class="sc-preview ${st.previewProfile === "social_9x16" ? "vertical" : ""}" src="${previewUrl("outro")}" alt="">
        </section>
      </div>`;
  }

  // ---------------- Step 5: Export ----------------
  function renderExportStep() {
    if (!st.project) return renderNeedProject();
    const o = st.project.options;
    const n = enabledItems().length;
    const prof = (key, icon, title, desc) => `
      <button type="button" class="sc-export-card ${o.profiles.includes(key) ? "active" : ""}" data-act="toggle-profile" data-val="${key}">
        <span class="sc-export-icon">${icon}</span>
        <span class="sc-export-title">${esc(title)}</span>
        <span class="sc-export-desc">${esc(desc)}</span>
        <span class="sc-export-check">${o.profiles.includes(key) ? "✓" : ""}</span>
      </button>`;
    const job = st.job;
    let jobHtml = "";
    if (job) {
      const pct = Math.round(Number(job.progress) || 0);
      if (job.status === "completed") {
        const files = job.result?.files || [];
        jobHtml = `<div class="sc-job done">
          <strong>✅ ${esc(_t("showcase.x_done", "Fertig! Dein Video ist bereit."))}</strong>
          ${files.map((f) => `<a class="sc-download" href="/api/exports/${encodeURIComponent(f)}" download>⬇ ${esc(f)}</a>`).join("")}
          <div class="muted small">${esc(_t("showcase.x_where", "Gespeichert im DAVID-Exportordner:"))} <span class="mono">${esc(job.result?.output_dir || "")}</span></div>
        </div>`;
      } else if (job.status === "failed" || job.status === "cancelled") {
        jobHtml = `<div class="sc-job err"><strong>${esc(job.status === "cancelled" ? _t("showcase.x_cancelled", "Abgebrochen.") : _t("showcase.x_failed", "Das Video konnte nicht erstellt werden."))}</strong><div class="small">${esc(job.message || "")}</div></div>`;
      } else {
        jobHtml = `<div class="sc-job">
          <div class="sc-row"><strong>🎬 ${esc(_t("showcase.x_running", "Video wird erstellt…"))}</strong><div class="sc-spacer"></div><span class="mono">${pct} %</span></div>
          <div class="progress-bar"><div class="progress-fill" style="width:${pct}%"></div></div>
          <div class="muted small">${esc(job.message || "")}</div>
          <div class="muted small">${esc(_t("showcase.x_background", "Läuft im Hintergrund – du kannst DAVID normal weiter benutzen oder dieses Fenster schließen."))}</div>
          <button type="button" class="danger sm" data-act="cancel-job">${esc(_t("showcase.x_cancel", "Abbrechen"))}</button>
        </div>`;
      }
    }
    const running = job && ["queued", "running"].includes(job.status);
    return `
      <div class="sc-narrow wide">
        <section class="sc-card">
          <h3>${esc(_t("showcase.x_formats", "Für wen ist das Video?"))}</h3>
          <div class="sc-export-grid">
            ${prof("scout_16x9", "🖥", _t("showcase.x_scout", "Trainer, Vereine & Manager (16:9)"), _t("showcase.x_scout_desc", "Querformat für E-Mail, WhatsApp, YouTube – mit Kontaktdaten & QR-Code."))}
            ${prof("social_9x16", "📱", _t("showcase.x_social", "Instagram, TikTok & Status (9:16)"), _t("showcase.x_social_desc", "Hochformat – private Telefonnummer & E-Mail bleiben ausgeblendet."))}
          </div>
          <div class="sc-grid-2 sc-tight">
            <div>
              <div class="sc-field-label">${esc(_t("showcase.x_quality", "Qualität"))}</div>
              <div class="sc-chips">
                <button type="button" class="sc-chip ${Number(o.quality) !== 1080 ? "active" : ""}" data-act="opt" data-field="quality" data-val="720">720p · ${esc(_t("showcase.x_recommended", "empfohlen"))}</button>
                <button type="button" class="sc-chip ${Number(o.quality) === 1080 ? "active" : ""}" data-act="opt" data-field="quality" data-val="1080">1080p · ${esc(_t("showcase.x_slower", "langsamer"))}</button>
              </div>
            </div>
            <div>
              <div class="sc-field-label">${esc(_t("showcase.x_audio", "Ton"))}</div>
              <div class="sc-chips">
                <button type="button" class="sc-chip ${o.audio === "original" ? "active" : ""}" data-act="opt" data-field="audio" data-val="original">${esc(_t("showcase.x_audio_original", "Hallen-Originalton"))}</button>
                <button type="button" class="sc-chip ${o.audio === "mute" ? "active" : ""}" data-act="opt" data-field="audio" data-val="mute">${esc(_t("showcase.x_audio_mute", "Ohne Ton"))}</button>
              </div>
            </div>
          </div>
          <div class="sc-export-summary">
            ${esc(_t("showcase.x_summary", "{n} Szenen · ca. {dur} min pro Video", { n, dur: fmtDur(st.project.planned_seconds || 0) }))}
            ${(st.project.missing_clip_ids || []).length ? `<div class="sc-warn small">🔌 ${esc(_t("showcase.x_missing", "{n} Szene(n) liegen auf einem nicht verbundenen Laufwerk und werden übersprungen.", { n: st.project.missing_clip_ids.length }))}</div>` : ""}
          </div>
          <button type="button" class="lg success sc-go" data-act="export" data-busy-key="export" ${n === 0 || running || !o.profiles.length ? "disabled" : ""}>🎬 ${esc(_t("showcase.x_go", "Video jetzt erstellen"))}</button>
          ${n === 0 ? `<div class="sc-warn small">${esc(_t("showcase.x_no_scenes", "Bitte zuerst mindestens eine Szene auswählen."))}</div>` : ""}
          ${jobHtml}
        </section>
      </div>`;
  }

  // ---------------- after render hooks ----------------
  function afterRender() {
    const list = rootEl.querySelector("#scSelList");
    if (list) bindDrag(list);
    if (st.step === "scenes" && st.markerVideoId && rootEl.querySelector("#scMarker") && st.markerOpen) renderMarker();
  }

  function bindDrag(list) {
    let dragId = null;
    list.querySelectorAll("[data-drag-id]").forEach((li) => {
      li.addEventListener("dragstart", (e) => { dragId = Number(li.dataset.dragId); li.classList.add("dragging"); try { e.dataTransfer.effectAllowed = "move"; } catch (_e) { /* ignore */ } });
      li.addEventListener("dragend", () => { li.classList.remove("dragging"); });
      li.addEventListener("dragover", (e) => { e.preventDefault(); li.classList.add("drag-over"); });
      li.addEventListener("dragleave", () => li.classList.remove("drag-over"));
      li.addEventListener("drop", (e) => {
        e.preventDefault();
        li.classList.remove("drag-over");
        const targetId = Number(li.dataset.dragId);
        if (!dragId || dragId === targetId) return;
        const arr = items();
        const from = arr.findIndex((i) => Number(i.clip_id) === dragId);
        const to = arr.findIndex((i) => Number(i.clip_id) === targetId);
        if (from < 0 || to < 0) return;
        const [moved] = arr.splice(from, 1);
        arr.splice(to, 0, moved);
        st.project.options.order = "manual";
        markDirty();
        render();
      });
    });
  }

  // ---------------- events ----------------
  async function onClick(ev) {
    const el = ev.target.closest("[data-act]");
    if (!el || el.disabled) return;
    const act = el.dataset.act;
    if (act === "close-editor-bg" && ev.target !== el) return;
    switch (act) {
      case "close": close(); return;
      case "help":
        window.DavidHelp?.open?.("showcase");
        return;
      case "goto": goto(el.dataset.step); return;
      case "prev": goto(STEPS[Math.max(0, STEPS.indexOf(st.step) - 1)]); return;
      case "next": goto(STEPS[Math.min(STEPS.length - 1, STEPS.indexOf(st.step) + 1)]); return;
      case "toggle-new-player": rootEl.querySelector("#scNewPlayerForm")?.classList.toggle("hidden"); return;
      case "create-player": await guarded("create-player", createPlayer); return;
      case "open-project":
        await guarded("open-project", async () => { flushSaves(); st.project = await api().showcaseGetProject(el.dataset.id); render(); });
        return;
      case "delete-project":
        if (!window.confirm(_t("showcase.confirm_delete", "Dieses Video-Projekt wirklich löschen? (Die Szenen in deinen Spielen bleiben erhalten.)"))) return;
        await guarded("delete-project", async () => {
          await api().showcaseDeleteProject(el.dataset.id);
          st.projects = st.projects.filter((p) => String(p.id) !== String(el.dataset.id));
          if (st.project && String(st.project.id) === String(el.dataset.id)) {
            st.project = st.projects.length ? await api().showcaseGetProject(st.projects[0].id) : null;
          }
          render();
        });
        return;
      case "new-project":
        await guarded("new-project", async () => {
          flushSaves();
          const name = _t("showcase.default_project_name", "Mein Spieler-Video {year}", { year: new Date().getFullYear() + 1 });
          const p = await api().showcaseCreateProject({ player_id: st.playerId, name: st.projects.length ? `${name} (${st.projects.length + 1})` : name, template_key: st.project?.template_key || "broadcast" });
          st.project = await api().showcaseGetProject(p.id);
          st.projects = [p, ...st.projects];
          st.step = "scenes";
          toast(_t("showcase.t_created", "Video angelegt – die besten Szenen sind schon ausgewählt."), "success");
          render();
        });
        return;
      case "pf-chip": onProfileChip(el.dataset.group, el.dataset.val); return;
      case "upload": pickAsset(el.dataset.kind); return;
      case "remove-photo": st.info.profile.photo_asset = ""; profileDirty(); render(); return;
      case "remove-asset": st.project.design[el.dataset.field] = ""; if (el.dataset.field === "bg_image_asset" && st.project.design.background === "image") st.project.design.background = "gradient"; markDirty(); render(); return;
      case "auto-pick":
        await guarded("auto-pick", async () => {
          const count = Number(rootEl.querySelector("#scAutoCount")?.value || 12);
          flushSaves();
          const res = await api().showcaseAutoPick(st.project.id, { count, order: st.project.options.order === "chrono" ? "chrono" : "best" });
          st.project = await api().showcaseGetProject(res.id);
          toast(_t("showcase.t_autopicked", "{n} beste Szenen ausgewählt.", { n: res.items.length }), "success");
          render();
        });
        return;
      case "order":
        st.project.options.order = el.dataset.val;
        sortItems(el.dataset.val);
        markDirty();
        render();
        return;
      case "add-scene": addScene(Number(el.dataset.id)); return;
      case "remove-scene":
        st.project.items = items().filter((i) => Number(i.clip_id) !== Number(el.dataset.id));
        markDirty(); render();
        return;
      case "move": moveScene(Number(el.dataset.id), Number(el.dataset.dir)); return;
      case "edit-scene": st.editClipId = Number(el.dataset.id); render(); return;
      case "close-editor":
      case "close-editor-bg": st.editClipId = null; render(); return;
      case "fx": setFx(el.dataset.field, el.dataset.val); return;
      case "trim": {
        const it = items().find((i) => Number(i.clip_id) === Number(st.editClipId));
        if (!it) return;
        const f = el.dataset.field;
        const lim = f === "trim_start" ? [-5, 10] : [-10, 5];
        it.fx[f] = Math.max(lim[0], Math.min(lim[1], Number(it.fx[f] || 0) + Number(el.dataset.d)));
        markDirty(); render();
        return;
      }
      case "set-spot": setSpot(ev); return;
      case "clear-spot": { const it = items().find((i) => Number(i.clip_id) === Number(st.editClipId)); if (it) { it.fx.spotlight = null; markDirty(); render(); } return; }
      case "fx-copy-all": copyFxToAll(); return;
      case "fx-all": openFxAll(); return;
      case "template": applyTemplate(el.dataset.key); return;
      case "design": {
        const v = el.dataset.num ? Number(el.dataset.val) : el.dataset.val;
        if (el.dataset.field === "background" && v === "image" && !st.project.design.bg_image_asset) { pickAsset("background"); return; }
        st.project.design[el.dataset.field] = v;
        markDirty(); render();
        return;
      }
      case "club-colors": {
        const c = st.info?.player?.team_color;
        if (c) { st.project.design.secondary = c; st.project.design.accent = "#FFFFFF"; markDirty(); render(); }
        return;
      }
      case "preview-profile": st.previewProfile = el.dataset.val; render(); return;
      case "opt": st.project.options[el.dataset.field] = el.dataset.field === "quality" ? Number(el.dataset.val) : el.dataset.val; markDirty(); render(); return;
      case "toggle-profile": {
        const arr = st.project.options.profiles;
        const k = el.dataset.val;
        st.project.options.profiles = arr.includes(k) ? arr.filter((x) => x !== k) : [...arr, k];
        markDirty(); render();
        return;
      }
      case "export": await guarded("export", startExport); return;
      case "cancel-job":
        if (st.job?.id) { try { await api().cancelJob(st.job.id); } catch (_e) { /* ignore */ } }
        return;
      case "link-video": await guarded("link-video", linkLocalVideo); return;
      case "add-video": rootEl.querySelector("#scHiddenVideo")?.click(); return;
      case "open-marker": st.markerOpen = true; renderMarker(); return;
      case "close-marker":
        st.markerOpen = false; stopMarkerVideo();
        rootEl.querySelector("#scMarker")?.classList.add("hidden");
        await reloadClips(); render();
        return;
      case "mark": await guarded("mark", () => doMark(el.dataset.tag)); return;
      case "undo-mark": await guarded("undo-mark", undoMark); return;
      case "seek": { const v = rootEl.querySelector("#scMarkerVideoEl"); if (v) v.currentTime = Math.max(0, v.currentTime + Number(el.dataset.sec)); return; }
      case "rate": { const v = rootEl.querySelector("#scMarkerVideoEl"); if (v) v.playbackRate = v.playbackRate >= 2 ? 1 : 2; return; }
      case "auto-search": await guarded("auto-search", startAutoSearch); return;
      case "cancel-search":
        if (st.searchJob?.id) { try { await api().cancelJob(st.searchJob.id); } catch (_e) { /* ignore */ } }
        return;
      case "adopt-found": await guarded("adopt-found", adoptFoundClips); return;
      default:
    }
  }

  function onChange(ev) {
    const el = ev.target;
    if (el.id === "scPlayerSelect") { guarded("select-player", async () => { flushSaves(); await selectPlayer(el.value); }); return; }
    if (el.id === "scLang") { window.DavidI18n?.setLanguage?.(el.value); return; }
    if (el.id === "scMarkerVideo") { st.markerVideoId = Number(el.value) || null; st.markerOpen = false; render(); return; }
    if (el.id === "scHiddenVideo") { if (el.files && el.files[0]) guarded("add-video", () => uploadVideo(el.files[0])); el.value = ""; return; }
    if (el.dataset.stat) {
      const k = el.dataset.stat;
      const arr = st.project.options.stats;
      st.project.options.stats = el.checked ? [...new Set([...arr, k])] : arr.filter((x) => x !== k);
      markDirty(); return;
    }
    if (el.dataset.opt) { st.project.options[el.dataset.opt] = el.checked; markDirty(); return; }
    if (el.dataset.designCheck) { st.project.design[el.dataset.designCheck] = el.checked; markDirty(); return; }
    if (el.dataset.designColor) { st.project.design[el.dataset.designColor] = String(el.value).toUpperCase(); markDirty(); return; }
    if (el.dataset.fxcheck) { const it = items().find((i) => Number(i.clip_id) === Number(st.editClipId)); if (it) { it.fx[el.dataset.fxcheck] = el.checked; markDirty(); } return; }
  }

  function onInput(ev) {
    const el = ev.target;
    if (el.dataset.pf && st.info) {
      let v = el.value;
      if (["birth_year", "height_cm", "jersey_number"].includes(el.dataset.pf)) v = v === "" ? null : Number(v);
      st.info.profile[el.dataset.pf] = v;
      if (el.dataset.pf === "bio") { const c = rootEl.querySelector("#scBioCount"); if (c) c.textContent = `${String(el.value).length}/240`; }
      profileDirty();
      return;
    }
    if (el.dataset.station !== undefined && st.info) {
      const arr = [...(st.info.profile.stations || [])];
      arr[Number(el.dataset.station)] = el.value;
      st.info.profile.stations = arr.map((s) => (s || "").trim()).filter(Boolean).slice(0, 4);
      profileDirty();
      return;
    }
    if (el.dataset.fxtext) {
      const it = items().find((i) => Number(i.clip_id) === Number(st.editClipId));
      if (it) { it.fx[el.dataset.fxtext] = el.value.slice(0, 70); markDirty(); }
    }
  }

  function onKey(ev) {
    if (!st.open) return;
    const tag = (ev.target?.tagName || "").toLowerCase();
    const typing = ["input", "textarea", "select"].includes(tag);
    if (ev.key === "Escape") {
      if (st.editClipId) { st.editClipId = null; render(); ev.preventDefault(); return; }
      return;
    }
    if (typing || !st.markerOpen || ev.repeat || ev.ctrlKey || ev.metaKey || ev.altKey) return;
    const v = rootEl.querySelector("#scMarkerVideoEl");
    if (!v) return;
    if (ev.key === " ") { ev.preventDefault(); if (v.paused) v.play().catch(() => {}); else v.pause(); return; }
    const m = MARK_TAGS.find((x) => x.hotkey === ev.key.toLowerCase());
    if (m) { ev.preventDefault(); guarded("mark", () => doMark(m.key)); }
  }

  // ---------------- actions ----------------
  async function goto(step) {
    if (!STEPS.includes(step)) return;
    if (step !== "player" && !st.playerId) { toast(_t("showcase.t_choose_player", "Bitte zuerst einen Spieler wählen."), "error"); return; }
    flushSaves();
    st.editClipId = null;
    if (st.step === "scenes") stopMarkerVideo();
    st.markerOpen = false;
    st.step = step;
    if (step === "scenes") {
      if (!st.project) {
        try { await ensureProject(); } catch (_e) { /* show fallback */ }
      }
      if (!st.allVideos.length) loadVideos();
    }
    if (step === "export" && st.project) refreshProjectMeta();
    render();
    rootEl.querySelector("#scBody")?.scrollTo?.({ top: 0 });
  }

  async function refreshProjectMeta() {
    try {
      const p = await api().showcaseGetProject(st.project.id);
      st.project.planned_seconds = p.planned_seconds;
      st.project.missing_clip_ids = p.missing_clip_ids;
      st.project.auto_spotlights = p.auto_spotlights;
      if (st.step === "export") render();
    } catch (_e) { /* ignore */ }
  }

  async function loadVideos() {
    try {
      const [all, mine] = await Promise.all([api().listVideos(), st.playerId ? api().listPlayerVideos(st.playerId).catch(() => []) : []]);
      st.allVideos = Array.isArray(all) ? all : [];
      const mineIds = new Set((mine || []).map((v) => v.id));
      st.markerVideos = [...st.allVideos.filter((v) => mineIds.has(v.id)), ...st.allVideos.filter((v) => !mineIds.has(v.id))];
      if (st.step === "scenes") render();
    } catch (_e) { /* ignore */ }
  }

  async function createPlayer() {
    const rawNum = String(rootEl.querySelector("#scNewPlayerNum")?.value ?? "").trim();
    const name = String(rootEl.querySelector("#scNewPlayerName")?.value || "").trim();
    const num = Number(rawNum);
    if (rawNum === "" || !Number.isInteger(num) || num < 0 || num > 99) {
      toast(_t("showcase.t_num_invalid", "Bitte eine Trikotnummer zwischen 0 und 99 eingeben."), "error");
      return;
    }
    const p = await api().showcaseQuickPlayer({ jersey_number: num, name: name.slice(0, 60) });
    st.players = await api().listAllPlayers();
    await selectPlayer(p.id, false);
    try { await ensureProject(); } catch (_e) { /* ignore */ }
    render();
    toast(_t("showcase.t_quick_created", "#{num} angelegt – klicke „Weiter →“ für deine Videos & Szenen.", { num }), "success");
  }

  function onProfileChip(group, val) {
    const pr = st.info.profile;
    if (group === "positions") {
      const arr = pr.positions || [];
      if (arr.includes(val)) pr.positions = arr.filter((x) => x !== val);
      else if (arr.length >= 3) { toast(_t("showcase.t_max_positions", "Maximal 3 Positionen."), ""); return; }
      else pr.positions = [...arr, val];
    } else {
      pr[group] = pr[group] === val ? "" : val;
    }
    profileDirty();
    render();
  }

  function pickAsset(kind) {
    const inp = document.createElement("input");
    inp.type = "file";
    inp.accept = "image/png,image/jpeg,image/webp";
    inp.addEventListener("change", () => {
      const f = inp.files && inp.files[0];
      if (!f) return;
      if (f.size > 15 * 1024 * 1024) { toast(_t("showcase.t_img_big", "Das Bild ist zu groß (max. 15 MB)."), "error"); return; }
      guarded(`upload-${kind}`, async () => {
        const lang = window.DavidI18n?.getLang?.() || "de";
        const res = await fetch(`/api/showcase/assets?kind=${encodeURIComponent(kind)}`, { method: "POST", body: f, headers: { "Content-Type": "application/octet-stream", "X-David-Lang": lang } });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.detail || _t("showcase.t_img_fail", "Bild konnte nicht hochgeladen werden."));
        if (kind === "photo") { st.info.profile.photo_asset = data.asset; profileDirty(); }
        else if (kind === "logo") { await ensureProject(); st.project.design.logo_asset = data.asset; markDirty(); }
        else { await ensureProject(); st.project.design.bg_image_asset = data.asset; st.project.design.background = "image"; markDirty(); }
        render();
      });
    });
    inp.click();
  }

  function sortItems(order) {
    const arr = items();
    if (order === "chrono") {
      arr.sort((a, b) => {
        const ca = clipById(a.clip_id) || {}; const cb = clipById(b.clip_id) || {};
        return String(ca.match_date || "").localeCompare(String(cb.match_date || "")) || (ca.video_id - cb.video_id) || (ca.start_time - cb.start_time);
      });
    } else if (order === "best") {
      arr.sort((a, b) => (Number(clipById(b.clip_id)?.score) || 0) - (Number(clipById(a.clip_id)?.score) || 0));
    }
  }

  function addScene(id) {
    if (items().length >= (st.meta?.max_items || 30)) { toast(_t("showcase.t_max_items", "Maximal {n} Szenen pro Video – kurz & knackig wirkt bei Trainern am besten.", { n: st.meta?.max_items || 30 }), "error"); return; }
    if (items().some((i) => Number(i.clip_id) === id)) return;
    const c = clipById(id);
    if (c && !c.confirmed) {
      c.confirmed = true;
      api().updateClip(id, { confirmed: true }).catch(() => {});
    }
    st.project.items = [...items(), { clip_id: id, enabled: true, fx: {} }];
    markDirty(); render();
  }

  function moveScene(id, dir) {
    const arr = items();
    const i = arr.findIndex((x) => Number(x.clip_id) === id);
    const j = i + dir;
    if (i < 0 || j < 0 || j >= arr.length) return;
    [arr[i], arr[j]] = [arr[j], arr[i]];
    st.project.options.order = "manual";
    markDirty(); render();
  }

  function setFx(field, raw) {
    const it = items().find((i) => Number(i.clip_id) === Number(st.editClipId));
    if (!it) return;
    let v = raw;
    if (["speed", "spotlight_seconds"].includes(field)) v = Number(raw);
    if (field === "replay") v = Number(raw);
    it.fx = { ...(it.fx || {}), [field]: v };
    markDirty(); render();
  }

  function setSpot(ev) {
    const wrap = rootEl.querySelector("#scSpotImg");
    const img = wrap?.querySelector("img");
    if (!img) return;
    const r = img.getBoundingClientRect();
    if (!r.width || !r.height) return;
    const x = Math.max(0, Math.min(1, (ev.clientX - r.left) / r.width));
    const y = Math.max(0, Math.min(1, (ev.clientY - r.top) / r.height));
    const it = items().find((i) => Number(i.clip_id) === Number(st.editClipId));
    if (!it) return;
    it.fx = { ...(it.fx || {}), spotlight: { x: Math.round(x * 10000) / 10000, y: Math.round(y * 10000) / 10000 } };
    if (!it.fx.spotlight_seconds && it.fx.spotlight_seconds !== 0) it.fx.spotlight_seconds = 0.8;
    markDirty(); render();
  }

  function copyFxToAll() {
    const src = items().find((i) => Number(i.clip_id) === Number(st.editClipId));
    if (!src) return;
    const { spotlight, caption, trim_start, trim_end, ...rest } = src.fx || {};
    items().forEach((i) => { if (i !== src) i.fx = { ...(i.fx || {}), ...rest }; });
    toast(_t("showcase.t_fx_copied", "Effekte auf alle Szenen übertragen (Spotlight & Text bleiben pro Szene)."), "success");
    markDirty(); render();
  }

  function openFxAll() {
    const first = items()[0];
    if (!first) { toast(_t("showcase.x_no_scenes", "Bitte zuerst mindestens eine Szene auswählen."), "error"); return; }
    st.editClipId = Number(first.clip_id);
    render();
    toast(_t("showcase.t_fx_all_hint", "Effekte einstellen und unten „für alle Szenen übernehmen“ klicken."), "");
  }

  async function applyTemplate(key) {
    if (!st.project) await guarded("ensure-project", ensureProject);
    if (!st.project) return;
    const tpl = st.templates.find((t) => t.key === key);
    if (!tpl) return;
    const keep = { logo_asset: st.project.design.logo_asset, bg_image_asset: st.project.design.bg_image_asset, intro_seconds: st.project.design.intro_seconds, outro_seconds: st.project.design.outro_seconds };
    st.project.template_key = key;
    st.project.design = { ...tpl.design, ...keep };
    if (key === "club_classic" && st.info?.player?.team_color) st.project.design.secondary = st.info.player.team_color;
    markDirty(); render();
  }

  async function startExport() {
    flushSaves();
    await saveProjectNow();
    const res = await api().showcaseExport(st.project.id, {});
    st.job = { id: res.job_id, status: "queued", progress: 0, message: "" };
    if (res.already_running) toast(_t("showcase.t_already_running", "Dieses Video wird bereits erstellt."), "");
    render();
    pollJob();
  }

  function pollJob() {
    if (st.jobTimer) clearTimeout(st.jobTimer);
    if (!st.job?.id) return;
    st.jobTimer = setTimeout(async () => {
      try {
        const j = await api().getJob(st.job.id);
        st.job = j;
        if (st.open && st.step === "export") render();
        if (["queued", "running"].includes(j.status)) pollJob();
        else if (j.status === "completed") toast(_t("showcase.x_done", "Fertig! Dein Video ist bereit."), "success");
      } catch (_e) {
        pollJob();
      }
    }, 1200);
  }

  async function linkLocalVideo() {
    const picked = await api().pickNativeFile();
    if (!picked || picked.cancelled || !picked.path) return;
    const v = await api().linkVideo({ file_path: picked.path, team_id: null });
    await loadVideos();
    st.markerVideoId = v.id;
    render();
    toast(_t("showcase.t_uploaded", "Video übernommen – jetzt markieren oder automatisch suchen."), "success");
  }

  async function uploadVideo(file) {
    const pTeamName = st.info?.player?.team_name || "";
    const rawTeamId = st.info?.player ? (st.players.find((p) => Number(p.id) === st.playerId)?.team_id || null) : null;
    const teamId = isPlaceholderTeam(pTeamName) ? null : rawTeamId;
    toast(_t("showcase.t_uploading", "Video wird übernommen… bitte kurz warten."), "");
    const v = await api().uploadVideoRaw(file, { team_id: teamId });
    await loadVideos();
    st.markerVideoId = v.id;
    render();
    toast(_t("showcase.t_uploaded", "Video übernommen – jetzt markieren oder automatisch suchen."), "success");
  }

  async function doMark(tagKey) {
    const v = rootEl.querySelector("#scMarkerVideoEl");
    if (!v || !st.markerVideoId) return;
    const m = MARK_TAGS.find((x) => x.key === tagKey) || MARK_TAGS[0];
    const t = Number(v.currentTime) || 0;
    const dur = Number(v.duration) || t + m.post;
    const clip = await api().createClip(st.markerVideoId, {
      start_time: Math.max(0, t - m.pre),
      end_time: Math.min(dur, t + m.post),
      tags: [m.key],
      player_id: st.playerId,
      mode: "player_focus",
      source: "manual",
      rating: "good",
      title: tagLabel(m.key),
    });
    st.lastMarks.push({ id: clip.id, tag: m.key, t });
    await reloadClips();
    if (st.project && items().length < (st.meta?.max_items || 30)) {
      st.project.items = [...items(), { clip_id: clip.id, enabled: true, fx: {} }];
      markDirty();
    }
    const log = rootEl.querySelector("#scMarkLog");
    if (log) log.innerHTML = st.lastMarks.slice(-6).reverse().map((x) => `<div>✓ ${esc(tagLabel(x.tag))} · ${fmtDur(x.t)}</div>`).join("");
    const undo = rootEl.querySelector('[data-act="undo-mark"]');
    if (undo) undo.disabled = false;
    toast(_t("showcase.t_marked", "✓ {tag} gespeichert", { tag: tagLabel(m.key) }), "success");
  }

  async function undoMark() {
    const last = st.lastMarks.pop();
    if (!last) return;
    await api().deleteClip(last.id);
    if (st.project) { st.project.items = items().filter((i) => Number(i.clip_id) !== Number(last.id)); markDirty(); }
    await reloadClips();
    const log = rootEl.querySelector("#scMarkLog");
    if (log) log.innerHTML = st.lastMarks.slice(-6).reverse().map((x) => `<div>✓ ${esc(tagLabel(x.tag))} · ${fmtDur(x.t)}</div>`).join("");
    toast(_t("showcase.t_undone", "Letzte Markierung entfernt."), "");
  }

  async function startAutoSearch() {
    const vid = st.markerVideoId;
    if (!vid) {
      toast(_t("showcase.m_choose_video", "– Spielvideo wählen –"), "error");
      return;
    }
    const rawVal = String(rootEl.querySelector("#scAutoJersey")?.value ?? "").trim();
    const fallbackNum = st.info?.profile?.jersey_number ?? st.info?.player?.jersey_number;
    const jersey = rawVal === "" ? Number(fallbackNum) : Number(rawVal);
    if (!Number.isInteger(jersey) || jersey < 0 || jersey > 99) {
      toast(_t("showcase.t_num_invalid", "Bitte eine Trikotnummer zwischen 0 und 99 eingeben."), "error");
      return;
    }
    try {
      await api().saveVideoLineup(vid, { entries: [{ player_id: st.playerId, jersey_number: jersey, played: true }] });
    } catch (_e) { /* optional */ }
    // Fast path: if video is already indexed by the Prep Workbench, extract clips in <0.2s!
    try {
      const vMeta = (st.videos || []).find((v) => Number(v.id) === Number(vid));
      if (vMeta && vMeta.analysis_status === "indexed" && typeof api().extractClipsFromIndex === "function") {
        const idxRes = await api().extractClipsFromIndex(vid, { player_id: st.playerId, jersey_number: jersey });
        if (idxRes && Number(idxRes.matching_tracks || 0) > 0) {
          toast(`⚡ #${jersey}: ${idxRes.extracted_count} Szenen sofort aus dem Spiel-Index geladen (${idxRes.duration_ms} ms)!`, "success");
          st.lastSearchResult = {
            jersey,
            clips_created: idxRes.extracted_count,
            tracks_saved: idxRes.total_tracks,
            target_hits: idxRes.matching_tracks,
            ocr_attempts: 0,
            detected_numbers_counts: {},
            reason_hint: "",
          };
          await loadPlayerClips();
          renderStep2();
          return;
        }
      }
    } catch (_e) { /* fallback to full Stage B search below */ }
    const res = await api().startAnalyze(vid, {
      stage_a: false,
      stage_b: true,
      two_phase: false,
      target_player_id: st.playerId,
      target_jersey_number: jersey,
      create_clips: true,
    });
    const jobId = res?.deep_job_id || res?.job_id || res?.id;
    if (!jobId) {
      toast(_t("showcase.sr_failed", "Suche fehlgeschlagen."), "error");
      return;
    }
    st.searchJob = {
      id: jobId,
      status: "queued",
      progress: 0,
      message: _t("showcase.sr_preparing", "Bereite Erkennung vor…"),
      videoId: vid,
      jersey,
      result: null,
      error: null,
    };
    updateSearchStatusBox();
    toast(_t("showcase.t_search_started", "Suche läuft im Hintergrund – Fortschritt siehst du direkt in der Karte."), "success");
    watchSearch(jobId);
  }

  function watchSearch(jobId) {
    if (st.searchTimer) clearTimeout(st.searchTimer);
    st.searchTimer = setTimeout(async () => {
      if (!st.searchJob || st.searchJob.id !== jobId) return;
      try {
        const j = await api().getJob(jobId);
        st.searchJob = {
          ...st.searchJob,
          status: j.status,
          progress: j.progress,
          message: j.message,
          result: j.result || null,
          error: j.error || null,
        };
        if (["queued", "running"].includes(j.status)) {
          if (st.open && st.step === "scenes") updateSearchStatusBox();
          watchSearch(jobId);
          return;
        }
        if (j.status === "completed") {
          await reloadClips();
          if (st.open && st.step === "scenes") render();
          const found = Number(j.result?.stage_b?.clips_created ?? j.result?.clips_created ?? 0);
          toast(
            found > 0
              ? _t("showcase.sr_done_found", "✓ {n} Szene(n) für #{num} gefunden", { n: found, num: st.searchJob.jersey ?? "?" })
              : _t("showcase.sr_done_none", "Keine Szene für #{num} gefunden", { num: st.searchJob.jersey ?? "?" }),
            found > 0 ? "success" : ""
          );
        } else if (st.open && st.step === "scenes") {
          updateSearchStatusBox();
        }
      } catch (_e) {
        watchSearch(jobId);
      }
    }, 1200);
  }

  async function adoptFoundClips() {
    const sb = st.searchJob?.result?.stage_b || st.searchJob?.result || {};
    const ids = Array.isArray(sb.created_clip_ids) ? sb.created_clip_ids.map(Number).filter(Boolean) : [];
    if (!ids.length) return;
    await ensureProject();
    const maxItems = st.meta?.max_items || 30;
    const existing = new Set(items().map((i) => Number(i.clip_id)));
    let added = 0;
    for (const cid of ids) {
      try { await api().updateClip(cid, { confirmed: true }); } catch (_e) { /* ignore */ }
      if (!existing.has(cid) && items().length < maxItems) {
        st.project.items = [...items(), { clip_id: cid, enabled: true, fx: {} }];
        existing.add(cid);
        added += 1;
      }
    }
    await reloadClips();
    markDirty();
    toast(_t("showcase.t_adopted", "✓ {n} gefundene Szene(n) ins Video übernommen.", { n: added || ids.length }), "success");
    render();
  }

  function init(options = {}) {
    ctx = { ...ctx, ...options };
    ensureRoot();
  }

  return { init, open, close, isOpen: () => st.open };
})();
