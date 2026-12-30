/* DAVID 1.0 - Zentrales Einstellungen-Modal (5 Tabs) (window.DavidSettings) */
window.DavidSettings = (() => {
  const TABS = ["profile", "performance", "storage", "kabine", "system"];

  const ROLES = [
    { mode: "full", label: "🎬 Vollmodus" },
    { mode: "coach_topic", label: "📋 Trainer – Fokus-Thema" },
    { mode: "player_focus", label: "⭐ Eltern / Einzelspieler" },
    { mode: "goalkeeper", label: "🧤 Torwart-Trainer" },
    { mode: "instagram", label: "📱 Instagram / Promo" },
  ];

  const SUBTOPICS = [
    { id: "spielzuege", label: "Spielzüge & Angriff" },
    { id: "abwehr", label: "Abwehr & Rückzug" },
    { id: "gegenstoss", label: "Gegenstoß / Tempospiel" },
    { id: "ueberzahl", label: "Überzahl / Unterzahl / 7g6" },
    { id: "individuell", label: "Individuelle Technik" },
    { id: "gegner", label: "Gegner-Analyse / Scouting" },
  ];

  const LABEL_COLORS = ["#3b82f6", "#22c55e", "#f59e0b", "#ef4444", "#a855f7", "#06b6d4"];

  const MODE_TO_ROLE = {
    full: "coach",
    coach_topic: "trainer",
    player_focus: "player",
    goalkeeper: "torwart",
    instagram: "social",
  };
  const ROLE_TO_MODE = {
    coach: "full",
    analyst: "full",
    full: "full",
    trainer: "coach_topic",
    coach_topic: "coach_topic",
    player: "player_focus",
    spieler: "player_focus",
    player_focus: "player_focus",
    torwart: "goalkeeper",
    goalkeeper: "goalkeeper",
    social: "instagram",
    instagram: "instagram",
  };

  const COMPRESS_PRESET_MAP = {
    "1080p_crf24": { height: 1080, crf: 24 },
    "720p_crf26": { height: 720, crf: 26 },
    "720p_crf28": { height: 720, crf: 28 },
  };

  let ctx = {
    getState: () => ({}),
    toast: () => {},
    onSettingsChanged: () => {},
    onTeamImported: async () => {},
    openTeamManager: () => {},
    openWizard: () => {},
    openImprint: () => {},
  };

  let initialized = false;
  let activeTab = "profile";
  let cachedSettings = null;
  let teams = [];
  let labels = [];
  let hwInfo = null;
  let storageInfo = null;
  let doctorInfo = null;
  let backupsList = [];
  let logsText = "";
  let logsOpen = false;
  let diagNote = "";
  let stageBPollTimer = null;

  // Starter pack import preview state inside Tab 1
  let packRawObj = null;
  let packPreview = null;
  let packMergeStrategy = "merge";
  let packError = "";
  let packExportTeamId = null;

  function esc(str) {
    if (window.DavidGuard?.esc) return window.DavidGuard.esc(str);
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function toast(msg, kind = "") {
    if (window.DavidGuard?.shouldShowToast && !window.DavidGuard.shouldShowToast(msg)) return;
    if (typeof ctx.toast === "function") ctx.toast(msg, kind);
  }

  function runLocked(key, fn, opts) {
    if (window.DavidGuard?.runLocked) return window.DavidGuard.runLocked(key, fn, opts);
    return Promise.resolve().then(fn);
  }

  function _t(key, fallback) {
    const fn = window.DavidI18n?.t;
    if (typeof fn === "function") {
      const val = fn(key);
      if (val && val !== key) return val;
    }
    return fallback;
  }

  function fmtMb(bytesOrMb, isAlreadyMb = false) {
    const mb = isAlreadyMb ? Number(bytesOrMb || 0) : Number(bytesOrMb || 0) / (1024 * 1024);
    if (!Number.isFinite(mb) || mb <= 0) return "0 MB";
    const fmt = (v, d) => (window.DavidI18n?.formatNumber ? window.DavidI18n.formatNumber(v, d) : v.toFixed(d).replace(".", ","));
    if (mb >= 1024) return `${fmt(mb / 1024, 2)} GB`;
    return `${mb < 10 ? fmt(mb, 1) : Math.round(mb)} MB`;
  }

  function fmtDate(iso) {
    if (!iso) return "—";
    if (window.DavidI18n?.formatDate) return window.DavidI18n.formatDate(iso);
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return String(iso).slice(0, 16);
    const dd = String(d.getDate()).padStart(2, "0");
    const mm = String(d.getMonth() + 1).padStart(2, "0");
    const hh = String(d.getHours()).padStart(2, "0");
    const mi = String(d.getMinutes()).padStart(2, "0");
    return `${dd}.${mm}.${d.getFullYear()} ${hh}:${mi}`;
  }

  function getModal() {
    return document.getElementById("settingsModal");
  }

  function isOpen() {
    const m = getModal();
    return Boolean(m && !m.classList.contains("hidden"));
  }

  function getSection(name) {
    return (cachedSettings && cachedSettings[name]) || {};
  }

  function stopStageBPoll() {
    if (stageBPollTimer) {
      clearInterval(stageBPollTimer);
      stageBPollTimer = null;
    }
  }

  async function refreshSettings() {
    try {
      const res = await window.DavidAPI.getSettings();
      cachedSettings = res?.settings || res || {};
      return cachedSettings;
    } catch (_e) {
      if (!cachedSettings) cachedSettings = {};
      return cachedSettings;
    }
  }

  async function savePatch(patch, successMsg = "Einstellungen gespeichert.") {
    try {
      const res = await window.DavidAPI.updateSettings(patch);
      cachedSettings = res?.settings || cachedSettings;
      if (successMsg) toast(successMsg, "success");
      if (typeof ctx.onSettingsChanged === "function") ctx.onSettingsChanged(cachedSettings);
      return cachedSettings;
    } catch (err) {
      toast(err.message || "Speichern fehlgeschlagen.", "error");
      throw err;
    }
  }

  function getCachedSettings() {
    return cachedSettings;
  }

  function syncTabBar() {
    document.querySelectorAll("#settingsModal [data-settings-tab]").forEach((btn) => {
      const active = btn.dataset.settingsTab === activeTab;
      btn.classList.toggle("active", active);
      btn.setAttribute("aria-selected", String(active));
    });
  }

  // =========================================================================
  // TAB 1: PROFIL & START
  // =========================================================================
  function renderPackPreview() {
    if (packError) {
      return `<div class="small" style="color:#fca5a5;margin-top:8px">⚠ ${esc(packError)}</div>`;
    }
    if (!packPreview) return "";
    const teamName = packPreview.team_name || packPreview.team?.name || "Team-Paket";
    const playersCount = packPreview.player_count ?? packPreview.summary?.player_count ?? 0;
    const playsCount = packPreview.play_count ?? packPreview.summary?.play_count ?? 0;
    const labelsCount = packPreview.label_count ?? packPreview.summary?.label_count ?? 0;
    const existingName = packPreview.matching_team_name || packPreview.matching_team?.name || "";
    const existingId = packPreview.matching_team_id ?? packPreview.matching_team?.id ?? null;

    return `
      <div class="setup-box" style="margin-top:8px;background:#0d1526;border-color:rgba(34,197,94,0.5)">
        <div style="font-weight:700;color:#86efac">📦 Vorschau: ${esc(teamName)}</div>
        <div class="row-wrap small" style="margin-top:4px;gap:6px">
          <span class="badge blue">${esc(playersCount)} Spieler</span>
          <span class="badge purple">${esc(playsCount)} Spielzüge</span>
          <span class="badge green">${esc(labelsCount)} Labels</span>
        </div>
        ${existingId ? `
          <div class="col" style="margin-top:8px;gap:4px">
            <div class="small muted">Team „${esc(existingName || teamName)}“ existiert bereits:</div>
            <div class="row-wrap" style="gap:12px">
              <label class="row small" style="cursor:pointer">
                <input type="radio" name="setPackStrategy" value="merge" ${packMergeStrategy === "merge" ? "checked" : ""}>
                <span>Smart-Merge (zusammenführen)</span>
              </label>
              <label class="row small" style="cursor:pointer">
                <input type="radio" name="setPackStrategy" value="create_new" ${packMergeStrategy === "create_new" ? "checked" : ""}>
                <span>Als neues Team anlegen</span>
              </label>
            </div>
          </div>
        ` : ""}
        <div class="row" style="margin-top:8px;gap:8px">
          <button type="button" id="btnSetApplyPack" class="success sm">✅ Jetzt importieren</button>
          <button type="button" id="btnSetCancelPack" class="ghost sm">Abbrechen</button>
        </div>
      </div>
    `;
  }

  function renderProfileTab(body) {
    const d = getSection("defaults");
    const rawRole = String(d.default_role || "").toLowerCase();
    const defMode = ROLE_TO_MODE[rawRole] || "full";
    const defTopic = d.default_topic || "spielzuege";
    const defTeamId = d.default_team_id ?? "";
    const autoOpenLast = Boolean(d.auto_open_last_video);

    if (!packExportTeamId || !teams.some((t) => Number(t.id) === Number(packExportTeamId))) {
      packExportTeamId = Number(defTeamId) || teams[0]?.id || null;
    }

    const teamOptions = teams.map((t) =>
      `<option value="${t.id}" ${Number(defTeamId) === Number(t.id) ? "selected" : ""}>${esc(t.name)}</option>`
    ).join("");
    const exportTeamOptions = teams.map((t) =>
      `<option value="${t.id}" ${Number(packExportTeamId) === Number(t.id) ? "selected" : ""}>${esc(t.name)}</option>`
    ).join("");

    const labelsHtml = labels.length === 0
      ? `<div class="small muted">Noch keine Video-Labels vorhanden.</div>`
      : labels.map((l) => `
          <div class="row" style="padding:5px 8px;border:1px solid var(--border);border-radius:var(--radius-sm);background:#0d1526;gap:8px">
            <span style="width:10px;height:10px;border-radius:50%;background:${esc(l.color || "#3b82f6")};flex-shrink:0"></span>
            <span style="flex:1;font-weight:600">${esc(l.name)}</span>
            <button type="button" class="sm ${l.is_default ? "active" : "ghost"}" data-set-lbl-star="${l.id}" title="Als Standard ${l.is_default ? "entfernen" : "festlegen"}">
              ${l.is_default ? "★ Standard" : "☆ Standard"}
            </button>
            <button type="button" class="danger sm" data-set-lbl-del="${l.id}" title="Label löschen">🗑</button>
          </div>
        `).join("");

    const curLang = window.DavidI18n?.getLang?.() || d.language || "de";
    const langChoices = [
      { code: "de", label: "🇩🇪 Deutsch (DE)" },
      { code: "en", label: "🇬🇧 English (EN)" },
      { code: "pt-PT", label: "🇵🇹 Português (PT-PT)" },
      { code: "pt-BR", label: "🇧🇷 Português (PT-BR)" },
    ];

    body.innerHTML = `
      <div class="col" style="gap:10px">
        <!-- Language Selector Card -->
        <div class="setup-box settings-lang-card">
          <div style="font-weight:700;margin-bottom:4px">🌍 ${esc(_t("settings.language_label", "Sprache / Language / Idioma"))}</div>
          <div class="small muted" style="margin-bottom:8px">${esc(_t("settings.language_hint", "Wechselt sofort die Benutzeroberfläche, Handball-Begriffe, Exporte und das Handbuch."))}</div>
          <div class="row-wrap" style="gap:8px;align-items:center">
            <select id="setDefLanguage" style="flex:1;min-width:200px">
              ${langChoices.map((lc) => `<option value="${lc.code}" ${curLang === lc.code ? "selected" : ""}>${esc(lc.label)}</option>`).join("")}
            </select>
            <div class="lang-pills" role="group" aria-label="Language">
              <button type="button" class="lang-pill ${curLang === "de" ? "active" : ""}" data-lang-switch="de" aria-pressed="${curLang === "de"}">🇩🇪 DE</button>
              <button type="button" class="lang-pill ${curLang === "en" ? "active" : ""}" data-lang-switch="en" aria-pressed="${curLang === "en"}">🇬🇧 EN</button>
              <button type="button" class="lang-pill ${curLang === "pt-PT" ? "active" : ""}" data-lang-switch="pt-PT" aria-pressed="${curLang === "pt-PT"}">🇵🇹 PT-PT</button>
              <button type="button" class="lang-pill ${curLang === "pt-BR" ? "active" : ""}" data-lang-switch="pt-BR" aria-pressed="${curLang === "pt-BR"}">🇧🇷 PT-BR</button>
            </div>
          </div>
        </div>

        <!-- Default Profile & Startup -->
        <div class="setup-box">
          <div style="font-weight:700;margin-bottom:6px">👤 Standard-Profil &amp; Startverhalten</div>
          <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(210px,1fr));gap:8px">
            <div>
              <div class="small muted">Standard-Rolle</div>
              <select id="setDefMode">
                ${ROLES.map((r) => `<option value="${r.mode}" ${defMode === r.mode ? "selected" : ""}>${esc(r.label)}</option>`).join("")}
              </select>
            </div>
            <div id="setDefTopicWrap" class="${defMode === "coach_topic" ? "" : "hidden"}">
              <div class="small muted">Standard-Fokusthema</div>
              <select id="setDefTopic">
                ${SUBTOPICS.map((st) => `<option value="${st.id}" ${defTopic === st.id ? "selected" : ""}>${esc(st.label)}</option>`).join("")}
              </select>
            </div>
            <div>
              <div class="small muted">Standard-Team</div>
              <div class="row" style="gap:6px">
                <select id="setDefTeam" style="flex:1">
                  <option value="">— Kein Standard-Team —</option>
                  ${teamOptions}
                </select>
                <button type="button" id="btnSetOpenTeams" class="sm" title="Teams &amp; Kader verwalten">👥</button>
              </div>
            </div>
          </div>
          <label class="row" style="cursor:pointer;margin-top:8px">
            <input id="chkSetAutoOpenLast" type="checkbox" ${autoOpenLast ? "checked" : ""}>
            <span>Beim Start direkt das zuletzt bearbeitete Video öffnen</span>
          </label>
          <div class="row" style="justify-content:flex-end;margin-top:8px">
            <button type="button" id="btnSetSaveProfile" class="primary sm">💾 Profil speichern</button>
          </div>
        </div>

        <!-- Team Starter Pack (.davidteam) -->
        <div class="setup-box" style="border-color:rgba(59,130,246,0.38)">
          <div style="font-weight:700;margin-bottom:4px">📦 Team-Starter-Paket (.davidteam)</div>
          <div class="small muted" style="margin-bottom:8px">Gib Kader, Spielzüge, Labels &amp; Vorlagen als kleine Datei an Co-Trainer oder Eltern weiter – oder importiere ein Paket.</div>
          <div class="row-wrap" style="gap:8px;margin-bottom:8px">
            <div style="min-width:200px;flex:1">
              <div class="small muted">Team für Export</div>
              <select id="setPackTeamSelect">${exportTeamOptions || '<option value="">Kein Team</option>'}</select>
            </div>
          </div>
          <div class="row-wrap" style="gap:10px;margin-bottom:8px">
            <label class="row small" style="cursor:pointer"><input id="chkPackRoster" type="checkbox" checked> Kader</label>
            <label class="row small" style="cursor:pointer"><input id="chkPackPlays" type="checkbox" checked> Spielzüge &amp; Gegner-Playbook</label>
            <label class="row small" style="cursor:pointer"><input id="chkPackLabels" type="checkbox" checked> Video-Labels</label>
            <label class="row small" style="cursor:pointer"><input id="chkPackLearning" type="checkbox" checked> Gelernte OCR-/Spielzug-Muster</label>
            <label class="row small" style="cursor:pointer"><input id="chkPackSocial" type="checkbox" checked> Instagram-Vorlagen</label>
          </div>
          <div class="row-wrap" style="gap:8px">
            <button type="button" id="btnSetExportPack" class="primary sm" ${teams.length === 0 ? "disabled" : ""}>📤 Team-Paket speichern (.davidteam)</button>
            <button type="button" id="btnSetMailPack" class="sm" ${teams.length === 0 ? "disabled" : ""}>✉ E-Mail-Entwurf für Co-Trainer</button>
            <button type="button" id="btnSetImportPack" class="success sm">📥 .davidteam importieren</button>
            <input id="setPackFileInput" type="file" accept=".davidteam,.json" class="hidden">
          </div>
          ${renderPackPreview()}
        </div>

        <!-- Video Labels Manager -->
        <div class="setup-box">
          <div style="font-weight:700;margin-bottom:6px">🏷 Video-Labels verwalten</div>
          <div class="col" style="gap:5px;margin-bottom:8px">${labelsHtml}</div>
          <div class="row" style="gap:6px">
            <input id="setNewLabelName" type="text" placeholder="Neues Label, z. B. HTN, WSV, Turnier" style="flex:1">
            <input id="setNewLabelColor" type="color" value="${esc(LABEL_COLORS[labels.length % LABEL_COLORS.length])}" style="width:36px;height:30px;padding:1px">
            <button type="button" id="btnSetAddLabel" class="sm">+ Neues Label</button>
          </div>
        </div>
      </div>
    `;

    // Language events (instant live switch + server persistence)
    document.getElementById("setDefLanguage")?.addEventListener("change", (ev) => {
      const nextLang = ev.target.value || "de";
      window.DavidI18n?.setLanguage?.(nextLang, { persistServer: true });
    });
    body.querySelectorAll("[data-lang-switch]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const nextLang = btn.dataset.langSwitch || "de";
        window.DavidI18n?.setLanguage?.(nextLang, { persistServer: true });
      });
    });

    // Profile events
    document.getElementById("setDefMode")?.addEventListener("change", (ev) => {
      document.getElementById("setDefTopicWrap")?.classList.toggle("hidden", ev.target.value !== "coach_topic");
    });
    document.getElementById("btnSetOpenTeams")?.addEventListener("click", () => {
      close();
      if (typeof ctx.openTeamManager === "function") ctx.openTeamManager();
    });
    const saveProfileBtn = document.getElementById("btnSetSaveProfile");
    saveProfileBtn?.addEventListener("click", () => {
      runLocked("set-save-profile", async () => {
        const mode = document.getElementById("setDefMode")?.value || "full";
        const topic = document.getElementById("setDefTopic")?.value || "spielzuege";
        const teamVal = document.getElementById("setDefTeam")?.value || "";
        const autoOpen = Boolean(document.getElementById("chkSetAutoOpenLast")?.checked);
        await savePatch({
          defaults: {
            default_role: MODE_TO_ROLE[mode] || "coach",
            default_topic: topic,
            default_team_id: teamVal ? Number(teamVal) : null,
            auto_open_last_video: autoOpen,
          },
        }, "Profil & Startverhalten gespeichert.");
      }, { btn: saveProfileBtn });
    });

    // Starter pack export / mail / import
    document.getElementById("setPackTeamSelect")?.addEventListener("change", (ev) => {
      packExportTeamId = ev.target.value ? Number(ev.target.value) : null;
    });
    const expBtn = document.getElementById("btnSetExportPack");
    expBtn?.addEventListener("click", () => {
      runLocked("set-export-pack", async () => {
        const teamId = Number(document.getElementById("setPackTeamSelect")?.value || packExportTeamId);
        if (!teamId) {
          toast("Bitte zuerst ein Team auswählen.", "error");
          return;
        }
        const options = {
          include_players: Boolean(document.getElementById("chkPackRoster")?.checked),
          include_plays: Boolean(document.getElementById("chkPackPlays")?.checked),
          include_video_labels: Boolean(document.getElementById("chkPackLabels")?.checked),
          include_ocr_rules: Boolean(document.getElementById("chkPackLearning")?.checked),
          include_play_signatures: Boolean(document.getElementById("chkPackLearning")?.checked),
          include_social_templates: Boolean(document.getElementById("chkPackSocial")?.checked),
        };
        try {
          const res = await window.DavidAPI.exportTeamStarterPack(teamId, options);
          toast(`Team-Paket gespeichert: ${res?.filename || "team.davidteam"}`, "success");
        } catch (err) {
          toast(err.message || "Export des Team-Pakets fehlgeschlagen.", "error");
        }
      }, { btn: expBtn });
    });

    document.getElementById("btnSetMailPack")?.addEventListener("click", () => {
      const team = teams.find((t) => Number(t.id) === Number(packExportTeamId));
      const tName = team?.name || "unser Team";
      const subj = encodeURIComponent(`DAVID 1.0 Team-Paket: ${tName}`);
      const bodyTxt = encodeURIComponent(
        `Hallo,\n\nanbei findest du unser DAVID 1.0 Team-Paket (.davidteam) für „${tName}“.\n\n` +
        `So übernimmst du es in 10 Sekunden:\n` +
        `1. DAVID 1.0 öffnen\n` +
        `2. Im Start-Assistenten oder unter ⚙ Einstellungen → Profil & Start auf „.davidteam importieren“ klicken\n` +
        `3. Die angehängte Datei auswählen und bestätigen.\n\n` +
        `Hinweis: Bitte die .davidteam-Datei hier an die E-Mail anhängen.\n\nViele Grüße!`
      );
      window.location.href = `mailto:?subject=${subj}&body=${bodyTxt}`;
    });

    const packFileInput = document.getElementById("setPackFileInput");
    document.getElementById("btnSetImportPack")?.addEventListener("click", () => packFileInput?.click());
    packFileInput?.addEventListener("change", (ev) => {
      const f = ev.target?.files?.[0];
      if (f) handlePackFile(f);
      ev.target.value = "";
    });

    body.querySelectorAll('input[name="setPackStrategy"]').forEach((r) => {
      r.addEventListener("change", () => {
        packMergeStrategy = r.value;
      });
    });
    document.getElementById("btnSetCancelPack")?.addEventListener("click", () => {
      packRawObj = null;
      packPreview = null;
      packError = "";
      render();
    });
    const applyPackBtn = document.getElementById("btnSetApplyPack");
    applyPackBtn?.addEventListener("click", () => {
      runLocked("set-apply-pack", applyStarterPack, { btn: applyPackBtn });
    });

    // Labels CRUD
    body.querySelectorAll("[data-set-lbl-star]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const lid = Number(btn.dataset.setLblStar);
        runLocked(`set-lbl-star-${lid}`, async () => {
          const lbl = labels.find((x) => Number(x.id) === lid);
          if (!lbl) return;
          try {
            const updated = await window.DavidAPI.updateVideoLabel(lid, { is_default: !lbl.is_default });
            const idx = labels.findIndex((x) => Number(x.id) === lid);
            if (idx >= 0) labels[idx] = updated;
            render();
          } catch (err) {
            toast(err.message || "Label konnte nicht geändert werden.", "error");
          }
        }, { btn });
      });
    });

    body.querySelectorAll("[data-set-lbl-del]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const lid = Number(btn.dataset.setLblDel);
        const lbl = labels.find((x) => Number(x.id) === lid);
        if (!lbl) return;
        if (!window.confirm(`Label „${lbl.name}“ wirklich löschen?`)) return;
        runLocked(`set-lbl-del-${lid}`, async () => {
          try {
            await window.DavidAPI.deleteVideoLabel(lid);
            labels = labels.filter((x) => Number(x.id) !== lid);
            toast(`Label „${lbl.name}“ gelöscht.`, "success");
            render();
          } catch (err) {
            toast(err.message || "Label konnte nicht gelöscht werden.", "error");
          }
        }, { btn });
      });
    });

    const addLblBtn = document.getElementById("btnSetAddLabel");
    addLblBtn?.addEventListener("click", () => {
      runLocked("set-add-label", async () => {
        const input = document.getElementById("setNewLabelName");
        const colorEl = document.getElementById("setNewLabelColor");
        const raw = input?.value || "";
        const check = window.DavidGuard
          ? window.DavidGuard.validateName(raw, { label: "Label-Name", minLen: 1, maxLen: 32 })
          : { ok: Boolean(raw.trim()), value: raw.trim(), error: "Label-Name darf nicht leer sein." };
        if (!check.ok) {
          toast(check.error, "error");
          input?.focus();
          return;
        }
        try {
          const created = await window.DavidAPI.createVideoLabel({
            name: check.value,
            color: colorEl?.value || "#3b82f6",
            is_default: false,
          });
          labels.push(created);
          if (input) input.value = "";
          toast(`Label „${created.name}“ hinzugefügt.`, "success");
          render();
        } catch (err) {
          toast(err.message || "Label konnte nicht angelegt werden.", "error");
        }
      }, { btn: addLblBtn });
    });
  }

  async function handlePackFile(file) {
    packError = "";
    packPreview = null;
    packRawObj = null;

    const sizeCheck = window.DavidGuard
      ? window.DavidGuard.checkFileSize(file, 5, "Team-Paket (.davidteam)")
      : { ok: file.size <= 5 * 1024 * 1024, error: "Datei ist größer als 5 MB." };
    if (!sizeCheck.ok) {
      packError = sizeCheck.error;
      toast(packError, "error");
      render();
      return;
    }

    try {
      const parsed = JSON.parse(await file.text());
      packRawObj = parsed;
      packPreview = await window.DavidAPI.previewTeamStarterPack(parsed);
      packMergeStrategy = "merge";
    } catch (err) {
      packError = err.message || "Team-Paket konnte nicht gelesen werden.";
      toast(packError, "error");
    }
    render();
  }

  async function applyStarterPack() {
    if (!packRawObj) return;
    try {
      const targetTeamId = packMergeStrategy === "merge"
        ? (packPreview?.matching_team_id ?? null)
        : null;
      const res = await window.DavidAPI.importTeamStarterPack({
        pack: packRawObj,
        mode: packMergeStrategy,
        target_team_id: targetTeamId,
      });
      packRawObj = null;
      packPreview = null;
      packError = "";
      await loadProfileData();
      toast("Team-Paket erfolgreich importiert!", "success");
      if (typeof ctx.onTeamImported === "function") await ctx.onTeamImported(res);
      render();
    } catch (err) {
      toast(err.message || "Team-Paket-Import fehlgeschlagen.", "error");
    }
  }

  // =========================================================================
  // TAB 2: KI & LEISTUNG
  // =========================================================================
  function renderPerformanceTab(body) {
    const ai = getSection("ai");
    const d = getSection("defaults");
    const rawMode = String(ai.default_analyze_mode || "two_phase").toLowerCase();
    const mode = ["two_phase", "quick", "deep"].includes(rawMode) ? rawMode : "two_phase";
    const cpuProfile = ai.cpu_profile || "balanced";
    const sampleFps = Number(ai.sample_fps ?? 2.0);
    const yoloImgsz = Number(ai.yolo_imgsz ?? 480);
    const cameraAngle = d.default_camera_angle || "auto";

    const hw = hwInfo || {};
    const caps = hw.ai_capabilities || hw.ai || {};
    const stageBReady = Boolean(caps.stage_b_ready ?? hw.stage_b_ready);
    const ocrReady = Boolean(caps.ocr_ready ?? hw.ocr_ready);
    const cpuCores = hw.cpu?.cores ?? hw.cpu_cores ?? "—";
    const ramTotal = hw.ram?.total_gb ?? hw.ram_total_gb;
    const diskFree = hw.disk?.free_gb ?? hw.disk_free_gb;

    body.innerHTML = `
      <div class="col" style="gap:10px">
        <!-- Live PC Check & Auto-Tune -->
        <div class="setup-box" style="background:rgba(59,130,246,0.1);border-color:rgba(59,130,246,0.4)">
          <div class="row-wrap" style="justify-content:space-between;gap:8px">
            <div style="flex:1;min-width:210px">
              <div style="font-weight:700">🖥 Aktueller PC-Status</div>
              <div class="small muted" style="margin-top:2px">
                CPU: <strong>${esc(cpuCores)} Kerne</strong> ·
                RAM: <strong>${ramTotal !== undefined ? `${Number(ramTotal).toFixed(1).replace(".", ",")} GB` : "—"}</strong> ·
                Freier Speicher: <strong>${diskFree !== undefined ? `${Number(diskFree).toFixed(1).replace(".", ",")} GB` : "—"}</strong>
              </div>
            </div>
            <button type="button" id="btnSetAutoTune" class="primary sm">🔄 PC neu prüfen &amp; automatisch optimieren</button>
          </div>
        </div>

        <!-- Performance Settings -->
        <div class="setup-box">
          <div style="font-weight:700;margin-bottom:8px">⚡ Standard-Analyse-Einstellungen</div>
          <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:8px">
            <div>
              <div class="small muted">Standard-Analysemodus</div>
              <select id="setPerfMode">
                <option value="two_phase" ${mode === "two_phase" ? "selected" : ""}>⚡ Schnell-Start + Tiefen-KI (Empfohlen)</option>
                <option value="quick" ${mode === "quick" ? "selected" : ""}>⚡ Nur Schnell-Analyse</option>
                <option value="deep" ${mode === "deep" ? "selected" : ""}>🔬 Nur Tiefen-Analyse (KI)</option>
              </select>
            </div>
            <div>
              <div class="small muted">CPU-Leistungsprofil</div>
              <select id="setPerfCpu">
                <option value="eco" ${cpuProfile === "eco" ? "selected" : ""}>🌿 Schonend (ältere Laptops)</option>
                <option value="balanced" ${cpuProfile === "balanced" ? "selected" : ""}>⚖ Ausgewogen (Standard)</option>
                <option value="fast" ${cpuProfile === "fast" ? "selected" : ""}>🚀 Schnell (mehr Kerne)</option>
              </select>
            </div>
            <div>
              <div class="small muted">KI-Bildauflösung (YOLO)</div>
              <select id="setPerfImgsz">
                <option value="384" ${yoloImgsz === 384 ? "selected" : ""}>384 px (sehr schnell)</option>
                <option value="480" ${yoloImgsz === 480 ? "selected" : ""}>480 px (ausgewogen)</option>
                <option value="640" ${yoloImgsz === 640 ? "selected" : ""}>640 px (höchste Genauigkeit)</option>
              </select>
            </div>
            <div>
              <div class="small muted">Standard-Kameraperspektive</div>
              <select id="setPerfCamAngle">
                <option value="auto" ${cameraAngle === "auto" ? "selected" : ""}>Auto (Standard)</option>
                <option value="mid_tribune" ${cameraAngle === "mid_tribune" ? "selected" : ""}>Tribüne Mitte</option>
                <option value="corner" ${cameraAngle === "corner" ? "selected" : ""}>Schräg / Ecke</option>
                <option value="behind_goal" ${cameraAngle === "behind_goal" ? "selected" : ""}>Hinterm Tor</option>
                <option value="handheld" ${cameraAngle === "handheld" ? "selected" : ""}>Handy / bewegt</option>
              </select>
            </div>
          </div>

          <div style="margin-top:10px">
            <div class="row small muted" style="justify-content:space-between">
              <span>Abtastrate (FPS auf CPU)</span>
              <strong id="setPerfFpsVal" class="mono">${sampleFps.toFixed(1)} FPS</strong>
            </div>
            <input id="setPerfFpsSlider" type="range" min="1" max="8" step="0.5" value="${sampleFps}">
          </div>

          <div class="row" style="justify-content:flex-end;margin-top:8px">
            <button type="button" id="btnSetSavePerf" class="primary sm">💾 Leistungseinstellungen speichern</button>
          </div>
        </div>

        <!-- Stage B AI status -->
        <div class="setup-box">
          <div class="row-wrap" style="justify-content:space-between;gap:8px">
            <div>
              <div style="font-weight:700">🤖 KI-Stufe B (YOLO + ByteTrack + OCR)</div>
              <div class="small muted" id="setStageBStatusText">
                ${stageBReady
                  ? `🟢 Installiert &amp; einsatzbereit (${ocrReady ? "inkl. Trikotnummern-OCR" : "Tracking aktiv"})`
                  : "🟡 Noch nicht installiert – Stufe A funktioniert trotzdem sofort."}
              </div>
            </div>
            <div class="row" style="gap:6px">
              ${!stageBReady ? `<button type="button" id="btnSetInstallStageB" class="primary sm">⬇ Installieren</button>` : ""}
              <button type="button" id="btnSetRecheckStageB" class="sm">🔄 Status prüfen</button>
            </div>
          </div>
        </div>
      </div>
    `;

    const fpsSlider = document.getElementById("setPerfFpsSlider");
    const fpsVal = document.getElementById("setPerfFpsVal");
    fpsSlider?.addEventListener("input", () => {
      if (fpsVal) fpsVal.textContent = `${Number(fpsSlider.value).toFixed(1)} FPS`;
    });

    const autoTuneBtn = document.getElementById("btnSetAutoTune");
    autoTuneBtn?.addEventListener("click", () => {
      runLocked("set-auto-tune", async () => {
        try {
          const res = await window.DavidAPI.runAutoTune({});
          if (res?.hardware) hwInfo = res.hardware;
          if (res?.settings) cachedSettings = res.settings;
          if (typeof ctx.onSettingsChanged === "function" && cachedSettings) ctx.onSettingsChanged(cachedSettings);
          toast("PC geprüft und optimale Einstellungen übernommen!", "success");
          render();
        } catch (err) {
          toast(err.message || "Auto-Optimierung fehlgeschlagen.", "error");
        }
      }, { btn: autoTuneBtn });
    });

    const savePerfBtn = document.getElementById("btnSetSavePerf");
    savePerfBtn?.addEventListener("click", () => {
      runLocked("set-save-perf", async () => {
        await savePatch({
          ai: {
            default_analyze_mode: document.getElementById("setPerfMode")?.value || "two_phase",
            cpu_profile: document.getElementById("setPerfCpu")?.value || "balanced",
            yolo_imgsz: Number(document.getElementById("setPerfImgsz")?.value || 480),
            sample_fps: Number(document.getElementById("setPerfFpsSlider")?.value || 2.0),
          },
          defaults: {
            default_camera_angle: document.getElementById("setPerfCamAngle")?.value || "auto",
          },
        }, "KI- & Leistungseinstellungen gespeichert.");
      }, { btn: savePerfBtn });
    });

    const recheckBtn = document.getElementById("btnSetRecheckStageB");
    recheckBtn?.addEventListener("click", () => {
      runLocked("set-recheck-hw", async () => {
        hwInfo = await window.DavidAPI.getHardwareCheck(false);
        render();
      }, { btn: recheckBtn });
    });

    const installBtn = document.getElementById("btnSetInstallStageB");
    installBtn?.addEventListener("click", () => {
      runLocked("set-install-stage-b", async () => {
        const statusEl = document.getElementById("setStageBStatusText");
        try {
          const res = await window.DavidAPI.installStageB();
          const jobId = res?.job_id || res?.id;
          toast("KI-Stufe B wird im Hintergrund installiert.", "success");
          if (jobId) {
            stopStageBPoll();
            stageBPollTimer = setInterval(async () => {
              try {
                const job = await window.DavidAPI.getJob(jobId);
                if (statusEl) {
                  statusEl.textContent = `⏳ ${job?.message || "Installiert…"}`;
                }
                if (job?.status === "completed" || job?.status === "done") {
                  stopStageBPoll();
                  hwInfo = await window.DavidAPI.getHardwareCheck(false);
                  toast("KI-Stufe B erfolgreich installiert!", "success");
                  if (isOpen() && activeTab === "performance") render();
                } else if (job?.status === "failed" || job?.status === "error" || job?.status === "cancelled") {
                  stopStageBPoll();
                  if (statusEl) statusEl.textContent = `⚠ Fehler: ${job?.message || job?.error || "abgebrochen"}`;
                }
              } catch (_e) {
                // ignore
              }
            }, 2500);
          }
        } catch (err) {
          toast(err.message || "Installation konnte nicht gestartet werden.", "error");
        }
      }, { btn: installBtn });
    });
  }

  // =========================================================================
  // TAB 3: SPEICHER & ARCHIV
  // =========================================================================
  function renderStorageTab(body) {
    const st = getSection("storage");
    const archiveDir = st.archive_dir ?? "";
    const importMode = st.import_mode === "link" || st.import_mode === "reference" ? "link" : "copy";
    const preset = st.compress_preset || "720p_crf26";
    const replaceOrig = Boolean(st.compress_replace_original);

    const sum = storageInfo || {};
    const cats = Array.isArray(sum.categories) ? sum.categories : null;
    const totalMb = Number(sum.total_mb ?? sum.used_mb ?? 0);
    const diskTotalGb = Number(sum.disk?.total_gb ?? sum.disk_total_gb ?? 0);
    const diskTotalMb = diskTotalGb > 0 ? diskTotalGb * 1024 : Number(sum.disk_total_mb || 0);
    const diskFreeGb = sum.disk?.free_gb ?? sum.disk_free_gb ?? sum.free_gb;
    const pctUsed = diskTotalMb > 0 ? Math.min(100, Math.round(((diskTotalMb - Number(diskFreeGb || 0) * 1024) / diskTotalMb) * 100)) : null;

    // Fallback category list if backend sends flat object map
    const categoryRows = cats || [
      { id: "session_clips", label: "720p Tablet-Clips (Cache)", mb: sum.proxies_mb ?? sum.proxy_mb ?? 0, purgeable: true },
      { id: "thumbnails", label: "Bewegungs-GIFs & Thumbnails", mb: sum.gifs_mb ?? sum.thumbnails_mb ?? 0, purgeable: true },
      { id: "exports", label: "Exportierte Videos", mb: sum.exports_mb ?? 0, purgeable: true },
      { id: "session_exports", label: "Kabinen-Exporte", mb: sum.session_exports_mb ?? 0, purgeable: true },
    ];

    body.innerHTML = `
      <div class="col" style="gap:10px">
        <!-- Archive Folder -->
        <div class="setup-box">
          <div style="font-weight:700;margin-bottom:4px">☁ Cloud- / Festplatten-Archivordner</div>
          <div class="row-wrap" style="gap:6px">
            <input id="setArchiveDirInput" type="text" value="${esc(archiveDir)}" placeholder="z. B. G:\\Meine Ablage\\Handball" style="flex:1;min-width:220px">
            <button type="button" id="btnSetPickArchive" class="sm">📂 Wählen</button>
            <button type="button" id="btnSetSaveArchive" class="primary sm">💾 Speichern</button>
            <button type="button" id="btnSetReconnectArchive" class="sm">🔍 Offline-Videos wiederfinden</button>
          </div>
        </div>

        <!-- Import & Compression Defaults -->
        <div class="setup-box">
          <div style="font-weight:700;margin-bottom:8px">📥 Video-Import &amp; Komprimierung</div>
          <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(210px,1fr));gap:8px">
            <div>
              <div class="small muted">Standard beim Hinzufügen</div>
              <select id="setImportMode">
                <option value="link" ${importMode === "link" ? "selected" : ""}>⚡ Direkt vom PC öffnen (spart Platz)</option>
                <option value="copy" ${importMode === "copy" ? "selected" : ""}>📥 Immer Kopie in DAVID speichern</option>
              </select>
            </div>
            <div>
              <div class="small muted">Komprimierungs-Preset („Platz sparen“)</div>
              <select id="setCompPreset">
                <option value="1080p_crf24" ${preset === "1080p_crf24" ? "selected" : ""}>1080p (hohe Schärfe · CRF 24)</option>
                <option value="720p_crf26" ${preset === "720p_crf26" ? "selected" : ""}>720p (Empfohlen · CRF 26)</option>
                <option value="720p_crf28" ${preset === "720p_crf28" ? "selected" : ""}>720p kompakt (kleinste Datei · CRF 28)</option>
              </select>
            </div>
          </div>
          <label class="row" style="cursor:pointer;margin-top:8px">
            <input id="chkSetCompReplace" type="checkbox" ${replaceOrig ? "checked" : ""}>
            <span>Originaldatei nach erfolgreicher Komprimierung automatisch ersetzen</span>
          </label>
          <div class="row" style="justify-content:flex-end;margin-top:8px">
            <button type="button" id="btnSetSaveStoragePrefs" class="primary sm">💾 Speichern</button>
          </div>
        </div>

        <!-- Storage Summary & Cache Purge -->
        <div class="setup-box">
          <div class="row" style="justify-content:space-between;margin-bottom:6px">
            <span style="font-weight:700">🧹 Speicher-Übersicht &amp; Cache leeren</span>
            <span class="small muted mono">${fmtMb(totalMb, true)} belegt${diskFreeGb !== undefined ? ` · ${Number(diskFreeGb).toFixed(1).replace(".", ",")} GB frei` : ""}</span>
          </div>
          ${pctUsed !== null ? `
            <div class="progress-bar" style="margin-bottom:8px">
              <div class="progress-fill" style="width:${pctUsed}%;background:${pctUsed > 85 ? "var(--red)" : (pctUsed > 70 ? "var(--amber)" : "var(--green)")}"></div>
            </div>
          ` : ""}
          <div class="col" style="gap:5px;margin-bottom:8px">
            ${categoryRows.map((c) => {
              const key = c.id || c.key;
              const mb = c.mb !== undefined ? c.mb : (Number(c.bytes || 0) / (1024 * 1024));
              const canClear = Boolean(c.purgeable !== undefined ? c.purgeable : (c.clearable !== false));
              return `
                <label class="row" style="padding:5px 8px;border-radius:var(--radius-sm);background:#0d1526;border:1px solid var(--border);cursor:${canClear ? "pointer" : "default"};opacity:${canClear ? "1" : "0.75"}">
                  <input type="checkbox" data-purge-target="${esc(key)}" ${canClear ? "" : "disabled"}>
                  <span style="flex:1">${esc(c.label || key)}${canClear ? "" : ' <span class="small muted">(geschützt)</span>'}</span>
                  <span class="mono small muted">${esc(fmtMb(mb, true))}</span>
                </label>
              `;
            }).join("")}
          </div>
          <div class="row-wrap" style="justify-content:space-between;gap:8px">
            <button type="button" id="btnSetRefreshStorage" class="ghost sm">🔄 Neu berechnen</button>
            <button type="button" id="btnSetPurgeCache" class="danger sm">🧹 Ausgewählten Cache leeren</button>
          </div>
        </div>
      </div>
    `;

    const pickBtn = document.getElementById("btnSetPickArchive");
    pickBtn?.addEventListener("click", () => {
      runLocked("set-pick-archive", async () => {
        try {
          const res = await window.DavidAPI.pickNativeFolder();
          if (res?.cancelled || !res?.path) return;
          const inp = document.getElementById("setArchiveDirInput");
          if (inp) inp.value = res.path;
        } catch (err) {
          toast(err.message || "Ordnerauswahl fehlgeschlagen.", "error");
        }
      }, { btn: pickBtn });
    });

    const saveArchBtn = document.getElementById("btnSetSaveArchive");
    saveArchBtn?.addEventListener("click", () => {
      runLocked("set-save-archive", async () => {
        const dir = String(document.getElementById("setArchiveDirInput")?.value || "").trim();
        await savePatch({ storage: { archive_dir: dir } }, "Archivordner gespeichert.");
      }, { btn: saveArchBtn });
    });

    const reconnBtn = document.getElementById("btnSetReconnectArchive");
    reconnBtn?.addEventListener("click", () => {
      runLocked("set-reconnect-archive", async () => {
        try {
          const dir = String(document.getElementById("setArchiveDirInput")?.value || "").trim();
          const res = await window.DavidAPI.reconnectArchiveFolder(dir ? { archive_dir: dir } : {});
          const cnt = res?.reconnected_count ?? res?.reconnected ?? res?.found ?? 0;
          toast(cnt > 0 ? `${cnt} Offline-Video(s) wiedergefunden!` : "Keine neuen Offline-Videos gefunden.", cnt > 0 ? "success" : "");
        } catch (err) {
          toast(err.message || "Suche nach Offline-Videos fehlgeschlagen.", "error");
        }
      }, { btn: reconnBtn });
    });

    const savePrefsBtn = document.getElementById("btnSetSaveStoragePrefs");
    savePrefsBtn?.addEventListener("click", () => {
      runLocked("set-save-storage-prefs", async () => {
        const presetVal = document.getElementById("setCompPreset")?.value || "720p_crf26";
        const pMeta = COMPRESS_PRESET_MAP[presetVal] || { height: 720, crf: 26 };
        await savePatch({
          storage: {
            import_mode: document.getElementById("setImportMode")?.value || "link",
            compress_preset: presetVal,
            compress_target_height: pMeta.height,
            compress_crf: pMeta.crf,
            compress_replace_original: Boolean(document.getElementById("chkSetCompReplace")?.checked),
          },
        }, "Import- & Komprimierungs-Einstellungen gespeichert.");
      }, { btn: savePrefsBtn });
    });

    const refBtn = document.getElementById("btnSetRefreshStorage");
    refBtn?.addEventListener("click", () => {
      runLocked("set-refresh-storage", async () => {
        storageInfo = await window.DavidAPI.getStorageSummary();
        render();
      }, { btn: refBtn });
    });

    const purgeBtn = document.getElementById("btnSetPurgeCache");
    purgeBtn?.addEventListener("click", () => {
      const checked = Array.from(body.querySelectorAll("[data-purge-target]:checked")).map((el) => el.dataset.purgeTarget);
      if (checked.length === 0) {
        toast("Bitte zuerst mindestens eine Cache-Kategorie auswählen.", "error");
        return;
      }
      if (!window.confirm("Ausgewählte Cache-Dateien wirklich löschen? Deine Originalvideos und Clips bleiben unberührt.")) return;
      runLocked("set-purge-cache", async () => {
        try {
          const res = await window.DavidAPI.purgeCache(checked);
          const freed = res?.freed_mb ?? (Number(res?.freed_bytes || 0) / (1024 * 1024));
          storageInfo = await window.DavidAPI.getStorageSummary();
          toast(`Cache geleert (${fmtMb(freed, true)} freigegeben).`, "success");
          render();
        } catch (err) {
          toast(err.message || "Cache konnte nicht geleert werden.", "error");
        }
      }, { btn: purgeBtn });
    });
  }

  // =========================================================================
  // TAB 4: KABINE & EXPORT
  // =========================================================================
  function renderKabineTab(body) {
    const k = getSection("kabine");
    const e = getSection("export");
    const net = getSection("network");

    const expFmt = k.default_export_format || "davidpack";
    const autoCopy = k.auto_copy_to_archive !== undefined ? Boolean(k.auto_copy_to_archive) : false;
    const burnDrawings = k.burn_drawings !== undefined ? Boolean(k.burn_drawings) : false;
    const renderProf = k.render_profile || "720p";
    const pin = String(k.default_pin || "");
    const lanAuto = Boolean(net.lan_mode_default);

    const maxHeight = String(e.max_height || 720);
    const incHud = e.include_hud !== undefined ? Boolean(e.include_hud) : true;
    const incDraw = e.include_drawings !== undefined ? Boolean(e.include_drawings) : true;
    const incFreeze = e.include_freeze !== undefined ? Boolean(e.include_freeze) : true;
    const applyCrop = e.apply_clip_crop !== undefined ? Boolean(e.apply_clip_crop) : true;

    body.innerHTML = `
      <div class="col" style="gap:10px">
        <!-- Kabine Defaults -->
        <div class="setup-box">
          <div style="font-weight:700;margin-bottom:8px">📱 Kabine &amp; Tablet-Standardwerte</div>
          <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(195px,1fr));gap:8px;margin-bottom:8px">
            <div>
              <div class="small muted">Standard-Exportformat</div>
              <select id="setKabineFormat">
                <option value="davidpack" ${expFmt === "davidpack" ? "selected" : ""}>.davidpack (iPad/Tablet-App)</option>
                <option value="mp4_zip" ${expFmt === "mp4_zip" ? "selected" : ""}>Einzel-MP4s (ZIP)</option>
                <option value="merged_mp4" ${expFmt === "merged_mp4" ? "selected" : ""}>Zusammengefügtes MP4</option>
              </select>
            </div>
            <div>
              <div class="small muted">Render-Profil für Tablets</div>
              <select id="setKabineProfile">
                <option value="720p" ${renderProf === "720p" ? "selected" : ""}>720p (scharf, Standard)</option>
                <option value="540p" ${renderProf === "540p" ? "selected" : ""}>540p (extra klein &amp; schnell)</option>
              </select>
            </div>
            <div>
              <div class="small muted">Standard-PIN (optional, 4–8 Ziffern)</div>
              <input id="setKabinePin" type="text" inputmode="numeric" maxlength="8" placeholder="leer = ohne PIN" value="${esc(pin)}">
            </div>
          </div>

          <div class="col" style="gap:6px">
            <label class="row" style="cursor:pointer">
              <input id="chkSetKabineAutoCopy" type="checkbox" ${autoCopy ? "checked" : ""}>
              <span>Exporte automatisch ins Cloud-/Archiv-Verzeichnis kopieren</span>
            </label>
            <label class="row" style="cursor:pointer">
              <input id="chkSetKabineBurn" type="checkbox" ${burnDrawings ? "checked" : ""}>
              <span>Zeichnungen &amp; Spotlights fest ins Kabinen-Video einbrennen</span>
            </label>
            <label class="row" style="cursor:pointer;padding:6px 8px;border-radius:var(--radius-sm);background:rgba(59,130,246,0.1);border:1px solid rgba(59,130,246,0.35)">
              <input id="chkSetLanDefault" type="checkbox" ${lanAuto ? "checked" : ""}>
              <span><strong>DAVID beim Start automatisch für iPad/Android im WLAN freigeben</strong></span>
            </label>
          </div>

          <details style="margin-top:8px">
            <summary class="small muted" style="cursor:pointer">💡 Kurztipp: WLAN, Firewall &amp; Handy-Hotspot</summary>
            <div class="small muted" style="margin-top:6px;line-height:1.5">
              • Stelle sicher, dass PC und Tablet im selben WLAN (oder Handy-Hotspot) sind.<br>
              • Bei Windows-Firewall-Rückfrage bitte <strong>„Privates Netzwerk“</strong> erlauben (TCP-Port 8765).<br>
              • Nach dem Umschalten des WLAN-Autostarts einfach DAVID neu starten.
            </div>
          </details>
        </div>

        <!-- Video Export Defaults -->
        <div class="setup-box">
          <div style="font-weight:700;margin-bottom:8px">⬇ Video-Export Standardwerte (MP4 / ZIP)</div>
          <div style="max-width:260px;margin-bottom:8px">
            <div class="small muted">Standard-Auflösung</div>
            <select id="setExportHeight">
              <option value="720" ${maxHeight === "720" ? "selected" : ""}>720p (schnell auf CPU)</option>
              <option value="1080" ${maxHeight === "1080" ? "selected" : ""}>1080p Full-HD</option>
            </select>
          </div>
          <div class="row-wrap" style="gap:12px">
            <label class="row" style="cursor:pointer"><input id="chkSetExpHud" type="checkbox" ${incHud ? "checked" : ""}> Info-Balken</label>
            <label class="row" style="cursor:pointer"><input id="chkSetExpDraw" type="checkbox" ${incDraw ? "checked" : ""}> Zeichnungen</label>
            <label class="row" style="cursor:pointer"><input id="chkSetExpFreeze" type="checkbox" ${incFreeze ? "checked" : ""}> Freeze-Frames</label>
            <label class="row" style="cursor:pointer"><input id="chkSetExpCrop" type="checkbox" ${applyCrop ? "checked" : ""}> Fokus-Crop</label>
          </div>
        </div>

        <div class="row" style="justify-content:flex-end">
          <button type="button" id="btnSetSaveKabine" class="primary sm">💾 Kabine &amp; Export speichern</button>
        </div>
      </div>
    `;

    document.getElementById("setKabinePin")?.addEventListener("input", (ev) => {
      ev.target.value = String(ev.target.value || "").replace(/\D+/g, "").slice(0, 8);
    });

    const saveBtn = document.getElementById("btnSetSaveKabine");
    saveBtn?.addEventListener("click", () => {
      runLocked("set-save-kabine", async () => {
        const pinVal = String(document.getElementById("setKabinePin")?.value || "").replace(/\D+/g, "");
        if (pinVal && (pinVal.length < 4 || pinVal.length > 8)) {
          toast("Standard-PIN muss leer oder 4–8 Ziffern lang sein.", "error");
          document.getElementById("setKabinePin")?.focus();
          return;
        }
        await savePatch({
          kabine: {
            default_export_format: document.getElementById("setKabineFormat")?.value || "davidpack",
            render_profile: document.getElementById("setKabineProfile")?.value || "720p",
            default_pin: pinVal,
            auto_copy_to_archive: Boolean(document.getElementById("chkSetKabineAutoCopy")?.checked),
            burn_drawings: Boolean(document.getElementById("chkSetKabineBurn")?.checked),
          },
          network: {
            lan_mode_default: Boolean(document.getElementById("chkSetLanDefault")?.checked),
          },
          export: {
            max_height: Number(document.getElementById("setExportHeight")?.value || 720),
            include_hud: Boolean(document.getElementById("chkSetExpHud")?.checked),
            include_drawings: Boolean(document.getElementById("chkSetExpDraw")?.checked),
            include_freeze: Boolean(document.getElementById("chkSetExpFreeze")?.checked),
            apply_clip_crop: Boolean(document.getElementById("chkSetExpCrop")?.checked),
          },
        }, "Kabine- & Export-Einstellungen gespeichert.");
      }, { btn: saveBtn });
    });
  }

  // =========================================================================
  // TAB 5: SYSTEM & WARTUNG
  // =========================================================================
  function renderSystemTab(body) {
    const checks = Array.isArray(doctorInfo?.checks) ? doctorInfo.checks : [];
    const hasIssues = checks.some((c) => c.status && c.status !== "ok" && c.status !== "green");

    const doctorHtml = checks.length === 0
      ? `<div class="small muted">Noch kein System-Check geladen.</div>`
      : checks.map((c) => {
          const st = String(c.status || "ok").toLowerCase();
          const icon = st === "error" || st === "red" || st === "fail"
            ? "🔴"
            : (st === "warn" || st === "warning" || st === "yellow" || st === "amber" ? "🟡" : "🟢");
          return `
            <div class="row" style="padding:5px 8px;border-radius:var(--radius-sm);background:#0d1526;border:1px solid var(--border);gap:8px;align-items:flex-start">
              <span>${icon}</span>
              <div style="flex:1">
                <div style="font-weight:600;font-size:12.5px">${esc(c.title || c.name || c.id)}</div>
                ${c.message || c.detail ? `<div class="small muted">${esc(c.message || c.detail)}</div>` : ""}
              </div>
            </div>
          `;
        }).join("");

    const backupsHtml = backupsList.length === 0
      ? `<div class="small muted">Noch keine Sicherungen vorhanden.</div>`
      : backupsList.map((b) => {
          const fname = b.filename || b.name || "";
          const sizeTxt = b.size_mb !== undefined ? fmtMb(b.size_mb, true) : fmtMb(b.size_bytes || b.size || 0);
          const dlUrl = b.download_url || `/api/system/backups/${encodeURIComponent(fname)}`;
          return `
            <div class="row-wrap" style="padding:6px 8px;border-radius:var(--radius-sm);background:#0d1526;border:1px solid var(--border);gap:8px">
              <div style="flex:1;min-width:180px">
                <div class="mono" style="font-size:12px">${esc(fname)}</div>
                <div class="small muted">${esc(fmtDate(b.created_at || b.mtime))} · ${esc(sizeTxt)}</div>
              </div>
              <a href="${esc(dlUrl)}" download="${esc(fname)}" class="small" style="padding:4px 8px;border:1px solid var(--border);border-radius:var(--radius-sm);color:var(--text);text-decoration:none">⬇ Herunterladen</a>
              <button type="button" class="sm" data-set-restore-bkp="${esc(fname)}">♻ Wiederherstellen</button>
            </div>
          `;
        }).join("");

    body.innerHTML = `
      <div class="col" style="gap:10px">
        <!-- System Doctor -->
        <div class="setup-box">
          <div class="row-wrap" style="justify-content:space-between;gap:8px;margin-bottom:6px">
            <span style="font-weight:700">🩺 System-Doktor</span>
            <div class="row" style="gap:6px">
              <button type="button" id="btnSetRunDoctor" class="sm">🔄 Prüfen</button>
              <button type="button" id="btnSetAutoRepair" class="${hasIssues ? "primary" : ""} sm">🔧 Automatisch reparieren</button>
            </div>
          </div>
          <div class="col" style="gap:5px">${doctorHtml}</div>
        </div>

        <!-- Auto Backups -->
        <div class="setup-box">
          <div class="row-wrap" style="justify-content:space-between;gap:8px;margin-bottom:6px">
            <span style="font-weight:700">💾 Auto-Backups (letzte 7 Tage)</span>
            <button type="button" id="btnSetCreateBackup" class="primary sm">➕ Jetzt sichern</button>
          </div>
          <div class="col" style="gap:5px">${backupsHtml}</div>
        </div>

        <!-- Diagnostics & Logs -->
        <div class="setup-box">
          <div style="font-weight:700;margin-bottom:4px">🐞 Diagnose- &amp; Fehlerpaket (Support &amp; Debugging)</div>
          <div class="small muted" style="margin-bottom:6px">Erstellt eine kompakte ZIP-Datei mit Systeminfos, Logs und den letzten UI-Fehlern (${window.DavidGuard?.getClientErrors?.().length || 0} gespeichert) – ohne deine Videos.</div>
          <input id="setDiagNote" type="text" placeholder="Was hast du gerade gemacht? (optional)" value="${esc(diagNote)}" style="margin-bottom:8px">
          <div class="row-wrap" style="gap:8px">
            <button type="button" id="btnSetOpenBugReport" class="primary sm">🐞 ${esc(_t("bug_report.btn_open_from_settings", "Problem melden (KI-Debug)"))}</button>
            <button type="button" id="btnSetDiagPack" class="sm">📦 Diagnose-Paket (.zip) erstellen</button>
            <button type="button" id="btnSetMailSupport" class="sm">✉ Per E-Mail melden</button>
          </div>

          <details id="setLogsDetails" style="margin-top:8px" ${logsOpen ? "open" : ""}>
            <summary class="small muted" style="cursor:pointer">📜 Live-Log-Ansicht anzeigen</summary>
            <div class="row" style="justify-content:flex-end;margin:6px 0">
              <button type="button" id="btnSetRefreshLogs" class="sm">🔄 Logs aktualisieren</button>
            </div>
            <pre id="setLogsPre" class="mono small" style="max-height:200px;overflow:auto;background:#070c17;border:1px solid var(--border);border-radius:var(--radius-sm);padding:8px;margin:0;white-space:pre-wrap;word-break:break-word">${esc(logsText || "Logs werden beim Öffnen geladen…")}</pre>
          </details>
        </div>

        <!-- Maintenance & Legal -->
        <div class="setup-box">
          <div style="font-weight:700;margin-bottom:6px">🛠 Wartung &amp; Rechtliches</div>
          <div class="row-wrap" style="gap:8px">
            <button type="button" id="btnSetRestartWizard" class="sm">🪄 60-Sek.-Einrichtungs-Assistent neu starten</button>
            <button type="button" id="btnSetResetLearning" class="danger sm">🗑 Lerndaten zurücksetzen</button>
            <button type="button" id="btnSetOpenImprint" class="ghost sm">ℹ Impressum &amp; Lizenz</button>
          </div>
        </div>
      </div>
    `;

    // Doctor events
    const docBtn = document.getElementById("btnSetRunDoctor");
    docBtn?.addEventListener("click", () => {
      runLocked("set-run-doctor", async () => {
        doctorInfo = await window.DavidAPI.getSystemDoctor();
        toast("System-Doktor aktualisiert.", "success");
        render();
      }, { btn: docBtn });
    });

    const repairBtn = document.getElementById("btnSetAutoRepair");
    repairBtn?.addEventListener("click", () => {
      runLocked("set-auto-repair", async () => {
        try {
          const res = await window.DavidAPI.runAutoRepair();
          doctorInfo = res?.doctor || await window.DavidAPI.getSystemDoctor();
          const fixed = res?.fixed_count ?? res?.repaired?.length ?? 0;
          toast(fixed > 0 ? `${fixed} Problem(e) automatisch behoben!` : "System geprüft – alles in Ordnung.", "success");
          render();
        } catch (err) {
          toast(err.message || "Reparatur fehlgeschlagen.", "error");
        }
      }, { btn: repairBtn });
    });

    // Backup events
    const bkpBtn = document.getElementById("btnSetCreateBackup");
    bkpBtn?.addEventListener("click", () => {
      runLocked("set-create-backup", async () => {
        try {
          await window.DavidAPI.createBackup();
          const res = await window.DavidAPI.listBackups();
          backupsList = Array.isArray(res) ? res : (res?.backups || []);
          toast("Backup erfolgreich erstellt!", "success");
          render();
        } catch (err) {
          toast(err.message || "Backup konnte nicht erstellt werden.", "error");
        }
      }, { btn: bkpBtn });
    });

    body.querySelectorAll("[data-set-restore-bkp]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const fname = btn.dataset.setRestoreBkp;
        if (!window.confirm(`Backup „${fname}“ wirklich wiederherstellen?\n\nAktuelle Datenbank wird dabei durch den Stand dieser Sicherung ersetzt (zuvor wird automatisch eine Sicherheitssicherung erstellt).`)) return;
        runLocked(`set-restore-${fname}`, async () => {
          try {
            await window.DavidAPI.restoreBackup(fname);
            toast("Backup wiederhergestellt! Bitte Seite ggf. neu laden.", "success");
            await loadSystemData();
            render();
          } catch (err) {
            toast(err.message || "Wiederherstellung fehlgeschlagen.", "error");
          }
        }, { btn });
      });
    });

    // Diagnostics events
    document.getElementById("btnSetOpenBugReport")?.addEventListener("click", () => {
      close();
      window.DavidBugReport?.open?.({ note: diagNote || "" });
    });
    document.getElementById("setDiagNote")?.addEventListener("input", (ev) => {
      diagNote = ev.target.value;
    });

    const diagBtn = document.getElementById("btnSetDiagPack");
    diagBtn?.addEventListener("click", () => {
      runLocked("set-diag-pack", async () => {
        try {
          const payload = {
            note: String(diagNote || "").trim(),
            client_errors: window.DavidGuard?.getClientErrors?.() || [],
            user_agent: navigator.userAgent || "",
            url: window.location.href || "",
          };
          const res = await window.DavidAPI.downloadDiagnosticsPack(payload);
          toast(`Diagnose-Paket erstellt: ${res?.filename || "david_diagnose.zip"}`, "success");
        } catch (err) {
          toast(err.message || "Diagnose-Paket konnte nicht erstellt werden.", "error");
        }
      }, { btn: diagBtn });
    });

    document.getElementById("btnSetMailSupport")?.addEventListener("click", () => {
      const errCount = window.DavidGuard?.getClientErrors?.().length || 0;
      const subj = encodeURIComponent("DAVID 1.0 Support- / Fehler-Meldung");
      const bodyTxt = encodeURIComponent(
        `Hallo DAVID-Support,\n\n` +
        `Was ich gerade gemacht habe:\n${diagNote || "(bitte kurz beschreiben)"}\n\n` +
        `Gespeicherte UI-Fehler: ${errCount}\n\n` +
        `Hinweis: Bitte die erzeugte Diagnose-ZIP-Datei an diese E-Mail anhängen.\n`
      );
      window.location.href = `mailto:scrum@carloslucas.de?subject=${subj}&body=${bodyTxt}`;
    });

    const detailsEl = document.getElementById("setLogsDetails");
    detailsEl?.addEventListener("toggle", () => {
      logsOpen = detailsEl.open;
      if (logsOpen && !logsText) {
        loadLogs();
      }
    });
    const refLogsBtn = document.getElementById("btnSetRefreshLogs");
    refLogsBtn?.addEventListener("click", () => {
      runLocked("set-refresh-logs", loadLogs, { btn: refLogsBtn });
    });

    // Maintenance & Legal
    document.getElementById("btnSetRestartWizard")?.addEventListener("click", () => {
      close();
      if (typeof ctx.openWizard === "function") ctx.openWizard(true);
      else window.DavidSetupWizard?.open(true);
    });

    const resetLearnBtn = document.getElementById("btnSetResetLearning");
    resetLearnBtn?.addEventListener("click", () => {
      if (!window.confirm("Alle gelernten OCR-/Spielzug-Muster wirklich zurücksetzen?\n\nDeine Teams, Kader, Videos und Clips bleiben vollständig erhalten.")) return;
      runLocked("set-reset-learning", async () => {
        try {
          await window.DavidAPI.resetLearning({});
          toast("Lerndaten wurden zurückgesetzt.", "success");
        } catch (err) {
          toast(err.message || "Zurücksetzen fehlgeschlagen.", "error");
        }
      }, { btn: resetLearnBtn });
    });

    document.getElementById("btnSetOpenImprint")?.addEventListener("click", () => {
      close();
      if (typeof ctx.openImprint === "function") ctx.openImprint();
    });
  }

  async function loadLogs() {
    try {
      const res = await window.DavidAPI.getSystemLogs(150);
      if (typeof res === "string") {
        logsText = res;
      } else if (Array.isArray(res?.lines)) {
        logsText = res.lines.join("\n");
      } else {
        logsText = res?.text || res?.logs || JSON.stringify(res, null, 2);
      }
    } catch (err) {
      logsText = `Logs konnten nicht geladen werden: ${err.message || err}`;
    }
    const pre = document.getElementById("setLogsPre");
    if (pre) pre.textContent = logsText || "(keine Log-Einträge)";
  }

  async function loadProfileData() {
    const [tList, lList] = await Promise.all([
      window.DavidAPI.listTeams().catch(() => []),
      window.DavidAPI.listVideoLabels().catch(() => []),
    ]);
    teams = Array.isArray(tList) ? tList : [];
    labels = Array.isArray(lList) ? lList : [];
  }

  async function loadTabData(tab) {
    if (tab === "profile") {
      await loadProfileData();
    } else if (tab === "performance") {
      hwInfo = await window.DavidAPI.getHardwareCheck(false).catch(() => hwInfo);
    } else if (tab === "storage") {
      storageInfo = await window.DavidAPI.getStorageSummary().catch(() => storageInfo);
    } else if (tab === "system") {
      await loadSystemData();
    }
  }

  async function loadSystemData() {
    const [doc, bkp] = await Promise.all([
      window.DavidAPI.getSystemDoctor().catch(() => null),
      window.DavidAPI.listBackups().catch(() => []),
    ]);
    doctorInfo = doc;
    backupsList = Array.isArray(bkp) ? bkp : (bkp?.backups || []);
  }

  function render() {
    syncTabBar();
    const body = document.getElementById("settingsModalBody");
    if (!body) return;
    if (activeTab === "profile") renderProfileTab(body);
    else if (activeTab === "performance") renderPerformanceTab(body);
    else if (activeTab === "storage") renderStorageTab(body);
    else if (activeTab === "kabine") renderKabineTab(body);
    else if (activeTab === "system") renderSystemTab(body);
  }

  function bindTabs() {
    document.querySelectorAll("#settingsModal [data-settings-tab]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const next = btn.dataset.settingsTab;
        if (!TABS.includes(next)) return;
        activeTab = next;
        render();
        await loadTabData(activeTab);
        if (isOpen() && activeTab === next) render();
      });
    });
  }

  function init(options = {}) {
    ctx = { ...ctx, ...options };
    if (initialized) return;
    initialized = true;
    bindTabs();
  }

  async function open(tab = "profile") {
    const modal = getModal();
    if (!modal) return;
    activeTab = TABS.includes(tab) ? tab : "profile";
    packRawObj = null;
    packPreview = null;
    packError = "";
    modal.classList.remove("hidden");
    render();
    await refreshSettings();
    await loadTabData(activeTab);
    if (isOpen()) render();
  }

  function close() {
    stopStageBPoll();
    getModal()?.classList.add("hidden");
  }

  function refreshLang() {
    if (!isOpen()) return;
    render();
    window.DavidI18n?.applyDom?.(getModal());
  }

  return {
    init,
    open,
    close,
    getCachedSettings,
    refreshSettings,
    refreshLang,
  };
})();
