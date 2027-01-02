/* Welcome Wizard (Eingangsbildschirm) with 1-Click Video Labels, Default Stars & Clean Archive Picker */
window.DavidWelcome = (() => {
  let state = {
    mode: "full",
    topic: "spielzuege",
    teamId: null,
    focusPlayerId: null,
    crossTeamMode: false,
    videoId: null,
    selectedLabels: [],
    filterLabel: "",
  };
  let teams = [];
  let players = [];
  let labels = [];
  let videos = [];
  let allVideos = [];
  let labelsInitialized = false;
  let onStart = async () => {};
  let onOpenTeamManager = () => {};
  let onOpenArchive = () => {};
  let onOpenSettings = () => {};
  let onOpenMobileUpload = () => {};
  let getState = () => ({});
  let toast = () => {};
  let isBusy = false;
  let rolesCollapsed = false;
  let directStartExpanded = false;
  let pillarFilter = "active"; // "active" | "all"
  let pillarProjectsCache = [];
  let onOpenProject = async () => {};
  let playersReqId = 0;
  let videosReqId = 0;
  let lastAutoDateInfo = null; // { videoId, source }

  const ROLE_ICONS = {
    goalkeeper: "🧤",
    player_focus: "⭐",
    coach_topic: "📋",
    full: "🎬",
    instagram: "📱",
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

  function roleLabel(mode) {
    const m = ROLE_ICONS[mode] ? mode : "full";
    return `${ROLE_ICONS[m]} ${_t(`roles.${m}`, m)}`;
  }

  function getSettingsObj() {
    return getState?.()?.settings || window.DavidSettings?.getCachedSettings?.() || {};
  }

  function syncRolesCollapsedUI() {
    const sec = document.getElementById("welcomeRolesSection");
    const roleLbl = document.getElementById("welcomeActiveRoleLabel");
    const caret = document.getElementById("welcomeRoleCaret");
    const toggleBtn = document.getElementById("btnWelcomeToggleRoles");
    const hintBtn = document.getElementById("btnWelcomeToggleRolesHint");
    const teamBadge = document.getElementById("welcomeActiveTeamBadge");
    if (roleLbl) roleLbl.textContent = roleLabel(state.mode);
    if (teamBadge) {
      const activeTeam = teams.find((t) => t.id === state.teamId);
      teamBadge.textContent = activeTeam
        ? `👥 ${activeTeam.name}`
        : `👥 ${_tr("Kein Team", "No team", "Sem equipa", "Sem equipe")}`;
    }
    if (sec) sec.classList.toggle("hidden", rolesCollapsed);
    if (caret) caret.textContent = rolesCollapsed ? "▸" : "▾";
    if (toggleBtn) toggleBtn.setAttribute("aria-expanded", String(!rolesCollapsed));
    if (hintBtn) {
      hintBtn.textContent = rolesCollapsed
        ? `${_t("welcome.switch_mode", "Modus wechseln")} ▾`
        : `${_tr("Ausblenden", "Hide", "Ocultar", "Ocultar")} ▴`;
    }
  }

  function formatDateDe(isoDate) {
    if (window.DavidI18n?.formatDate && isoDate) return window.DavidI18n.formatDate(isoDate);
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(isoDate || ""));
    return m ? `${m[3]}.${m[2]}.${m[1]}` : String(isoDate || "");
  }

  function dateSourceLabel(src) {
    if (src === "metadata") return "aus Video-Metadaten";
    if (src === "filename") return "aus Dateiname";
    if (src === "file_mtime") return "aus Dateidatum";
    return "";
  }

  function updateDateLabelHint() {
    const lbl = document.getElementById("welcomeMatchDateLabel");
    if (!lbl) return;
    if (lastAutoDateInfo && lastAutoDateInfo.videoId === state.videoId && lastAutoDateInfo.source) {
      lbl.textContent = `Spiel-Datum (auto: ${dateSourceLabel(lastAutoDateInfo.source)})`;
    } else {
      lbl.textContent = "Spiel-Datum";
    }
  }

  function esc(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function labelColor(name) {
    const found = labels.find((l) => l.name.toLowerCase() === String(name || "").toLowerCase());
    return found ? found.color : "#3b82f6";
  }

  function renderModeCards() {
    document.querySelectorAll("#roleCards .role-card").forEach((c) => {
      c.classList.toggle("selected", c.dataset.mode === state.mode);
    });
    syncRolesCollapsedUI();
    const subBox = document.getElementById("welcomeSubtopicBox");
    subBox?.classList.toggle("hidden", state.mode !== "coach_topic");
    document.querySelectorAll("#subtopicChips .topic-chip").forEach((ch) => {
      ch.classList.toggle("selected", ch.dataset.topic === state.topic);
    });

    const pWrap = document.getElementById("welcomePlayerFocusWrap");
    const pLabel = document.getElementById("welcomePlayerLabel");
    const ctWrap = document.getElementById("welcomeCrossTeamWrap");
    const ctChk = document.getElementById("chkWelcomeCrossTeam");
    const ctHint = document.getElementById("welcomeCrossTeamHint");
    const teamSel = document.getElementById("welcomeTeamSelect");
    if (state.mode === "player_focus") {
      pWrap?.classList.remove("hidden");
      ctWrap?.classList.remove("hidden");
      if (ctChk) ctChk.checked = Boolean(state.crossTeamMode);
      ctHint?.classList.toggle("hidden", !state.crossTeamMode);
      if (teamSel) teamSel.disabled = Boolean(state.crossTeamMode);
      if (pLabel) pLabel.textContent = "Welchen Spieler möchtest du verfolgen?";
    } else if (state.mode === "goalkeeper") {
      pWrap?.classList.remove("hidden");
      ctWrap?.classList.add("hidden");
      ctHint?.classList.add("hidden");
      if (teamSel) teamSel.disabled = false;
      if (pLabel) pLabel.textContent = "Welcher Torwart (optional)?";
    } else {
      pWrap?.classList.add("hidden");
      ctWrap?.classList.add("hidden");
      ctHint?.classList.add("hidden");
      if (teamSel) teamSel.disabled = false;
    }
  }

  function renderTeams() {
    const sel = document.getElementById("welcomeTeamSelect");
    const info = document.getElementById("welcomeTeamInfo");
    if (!sel) return;
    sel.innerHTML = teams
      .map((t) => `<option value="${t.id}" ${t.id === state.teamId ? "selected" : ""}>${esc(t.name)}</option>`)
      .join("");
    const active = teams.find((t) => t.id === state.teamId);
    if (info && active) {
      info.textContent = _tr(
        `${active.player_count || 0} Spieler • ${active.play_count || 0} Spielzüge gespeichert`,
        `${active.player_count || 0} players • ${active.play_count || 0} plays saved`,
        `${active.player_count || 0} jogadores • ${active.play_count || 0} jogadas guardadas`,
        `${active.player_count || 0} jogadores • ${active.play_count || 0} jogadas salvas`
      );
    } else if (info) {
      info.textContent = _tr(
        "Noch kein Team angelegt – klicke „Bearbeiten“.",
        "No team created yet — click 'Edit'.",
        "Ainda sem equipa criada — clique em 'Editar'.",
        "Nenhuma equipe criada ainda — clique em 'Editar'."
      );
    }
    syncRolesCollapsedUI();
  }

  function syncOpponentHint() {
    const wrap = document.getElementById("welcomeOpponentWrap");
    const lbl = document.getElementById("welcomeOpponentLabel");
    const isTraining = state.selectedLabels.some((x) => x.toLowerCase() === "training");
    if (wrap) wrap.classList.toggle("is-dimmed", isTraining);
    if (lbl) lbl.textContent = isTraining ? "Gegner (bei Training optional)" : "Gegner-Name (optional)";
  }

  function renderLabels() {
    const box = document.getElementById("welcomeLabelChips");
    const filterBox = document.getElementById("welcomeVideoLabelFilter");
    if (box) {
      if (labels.length === 0) {
        box.innerHTML = `<span class="small muted">Noch keine Labels – klicke „+ Label“.</span>`;
      } else {
        box.innerHTML = labels
          .map((l) => {
            const active = state.selectedLabels.some((x) => x.toLowerCase() === l.name.toLowerCase());
            return `
              <div class="label-chip-wrap ${active ? "active" : ""}" style="--lbl-color:${esc(l.color)}">
                <button type="button" class="label-chip-main" data-lbl-toggle="${esc(l.name)}" title="Für neues/gewähltes Video ${active ? "abwählen" : "aktivieren"}">
                  <span class="label-dot"></span>${esc(l.name)}
                </button>
                <button type="button" class="label-star-btn ${l.is_default ? "is-default" : ""}" data-lbl-star="${l.id}" title="Als Standard für neue Videos ${l.is_default ? "entfernen" : "festlegen"}">
                  ${l.is_default ? "★" : "☆"}
                </button>
              </div>
            `;
          })
          .join("");

        box.querySelectorAll("[data-lbl-toggle]").forEach((btn) => {
          btn.addEventListener("click", async () => {
            const name = btn.dataset.lblToggle;
            const idx = state.selectedLabels.findIndex((x) => x.toLowerCase() === name.toLowerCase());
            const added = idx < 0;
            if (added) state.selectedLabels.push(name);
            else state.selectedLabels.splice(idx, 1);

            // Instant toggle on currently selected existing video too
            const activeVid = videos.find((v) => v.id === state.videoId);
            if (activeVid) {
              try {
                const updated = await window.DavidAPI.updateVideo(activeVid.id, { labels: [...state.selectedLabels] });
                const vi = allVideos.findIndex((v) => v.id === updated.id);
                if (vi >= 0) allVideos[vi] = updated;
                const wi = videos.findIndex((v) => v.id === updated.id);
                if (wi >= 0) videos[wi] = updated;
                renderVideos();
              } catch (_e) {
                // Keep UI selection even if update fails
              }
            }
            renderLabels();
            syncOpponentHint();
          });
        });

        box.querySelectorAll("[data-lbl-star]").forEach((btn) => {
          btn.addEventListener("click", async (ev) => {
            ev.stopPropagation();
            const lid = Number(btn.dataset.lblStar);
            const lbl = labels.find((x) => x.id === lid);
            if (!lbl) return;
            try {
              const updated = await window.DavidAPI.updateVideoLabel(lid, { is_default: !lbl.is_default });
              const idx = labels.findIndex((x) => x.id === lid);
              if (idx >= 0) labels[idx] = updated;
              if (updated.is_default && !state.selectedLabels.some((x) => x.toLowerCase() === updated.name.toLowerCase())) {
                state.selectedLabels.push(updated.name);
              }
              renderLabels();
              syncOpponentHint();
              toast(
                updated.is_default
                  ? `„${updated.name}“ ist jetzt Standard (★) für neue Videos.`
                  : `Standard für „${updated.name}“ entfernt.`,
                "success"
              );
            } catch (err) {
              toast(err.message || "Standard-Label konnte nicht geändert werden.", "error");
            }
          });
        });
      }
    }

    if (filterBox) {
      const allBtn = `<button type="button" class="mini-filter-chip ${state.filterLabel === "" ? "active" : ""}" data-wf-lbl="">Alle</button>`;
      const chips = labels
        .map((l) => {
          const active = state.filterLabel.toLowerCase() === l.name.toLowerCase();
          return `<button type="button" class="mini-filter-chip ${active ? "active" : ""}" style="--lbl-color:${esc(l.color)}" data-wf-lbl="${esc(l.name)}">${esc(l.name)}</button>`;
        })
        .join("");
      filterBox.innerHTML = allBtn + chips;
      filterBox.querySelectorAll("[data-wf-lbl]").forEach((btn) => {
        btn.addEventListener("click", () => {
          state.filterLabel = btn.dataset.wfLbl;
          renderLabels();
          renderVideos();
        });
      });
    }
  }

  function formatGlobalPlayerOption(p) {
    const pos = window.DavidI18n?.posAbbr ? window.DavidI18n.posAbbr(p.position) : p.position;
    const mems = Array.isArray(p.memberships) ? p.memberships : [];
    if (mems.length > 0) {
      const labelsTxt = mems.map((m) => `#${m.jersey_number} ${m.team_name || ""}`.trim()).join(", ");
      return `${p.name} (${pos}) — ${labelsTxt}`;
    }
    const teamTag = p.primary_team_name ? ` — ${p.primary_team_name}` : "";
    return `#${p.jersey_number} ${p.name} (${pos})${teamTag}`;
  }

  function renderPlayers() {
    const sel = document.getElementById("welcomePlayerSelect");
    const ctHint = document.getElementById("welcomeCrossTeamHint");
    if (!sel) return;
    let list = players;
    if (state.mode === "goalkeeper") {
      const gks = players.filter((p) => String(p.position).toUpperCase() === "TW");
      if (gks.length > 0) list = gks;
    }
    const emptyOpt = state.mode === "goalkeeper"
      ? `<option value="">${_tr("— Alle Torhüter —", "— All goalkeepers —", "— Todos os guarda-redes —", "— Todos os goleiros —")}</option>`
      : "";
    const isGlobal = state.mode === "player_focus" && state.crossTeamMode;
    sel.innerHTML = emptyOpt + list
      .map((p) => {
        const pos = window.DavidI18n?.posAbbr ? window.DavidI18n.posAbbr(p.position) : p.position;
        const label = isGlobal
          ? formatGlobalPlayerOption(p)
          : `#${p.jersey_number} ${p.name} (${pos})`;
        return `<option value="${p.id}" ${p.id === state.focusPlayerId ? "selected" : ""}>${esc(label)}</option>`;
      })
      .join("");
    if (state.mode === "player_focus" && !state.focusPlayerId && list.length > 0) {
      state.focusPlayerId = list[0].id;
      sel.value = String(state.focusPlayerId);
    }
    if (ctHint && isGlobal) {
      const cur = list.find((p) => p.id === state.focusPlayerId);
      const memCount = Array.isArray(cur?.memberships) ? cur.memberships.length : 0;
      ctHint.textContent = cur
        ? `Zeigt alle Videos von ${cur.name} über ${Math.max(1, memCount)} Mannschaft(en).`
        : "Kein Spieler gefunden.";
    }
  }

  function syncVideoDetailsVisibility() {
    const detailsCard = document.getElementById("welcomeVideoDetailsCard");
    const nameBadge = document.getElementById("welcomeSelectedVideoName");
    const recentSec = document.getElementById("welcomeRecentSection");
    const active = videos.find((v) => v.id === state.videoId);
    if (detailsCard) {
      detailsCard.classList.toggle("hidden", !active);
    }
    if (nameBadge && active) {
      nameBadge.textContent = active.title || `Video #${active.id}`;
    }
    if (recentSec) {
      const hasAny = state.mode === "player_focus" && state.crossTeamMode
        ? videos.length > 0
        : allVideos.length > 0;
      recentSec.classList.toggle("hidden", !hasAny);
    }
  }

  function renderQualityUI(active) {
    const badge = document.getElementById("welcomeQualityBadge");
    const txt = document.getElementById("welcomeQualityText");
    if (!badge || !txt) return;
    if (!active) {
      badge.className = "quality-pill";
      badge.textContent = "—";
      txt.textContent = "";
      return;
    }
    if (active.file_exists === false) {
      badge.className = "quality-pill medium";
      badge.textContent = "🔌 Offline";
      txt.textContent = "Qualitätsprüfung verfügbar, sobald die Videodatei erreichbar ist.";
      return;
    }
    const q = active.quality;
    if (!q) {
      badge.className = "quality-pill";
      badge.textContent = "⏳ Qualität wird geprüft…";
      txt.textContent = "Wackler, Lichtflimmern & schwarze Ränder werden analysiert.";
      return;
    }
    const lvl = q.level || "medium";
    badge.className = `quality-pill ${lvl}`;
    if (lvl === "good") badge.textContent = `🟢 Sehr gut (${q.score}%)`;
    else if (lvl === "poor") badge.textContent = `🔴 Eingeschränkt (${q.score}%)`;
    else badge.textContent = `🟡 Ausgleich aktiv (${q.score}%)`;
    txt.textContent = q.summary_de || "";
  }

  let qualityCheckInFlightId = null;
  async function runQualityCheck(videoId, force = false) {
    const active = allVideos.find((v) => v.id === videoId);
    if (!active || active.file_exists === false) return;
    if (!force && active.quality) return;
    if (qualityCheckInFlightId === videoId) return;
    qualityCheckInFlightId = videoId;
    const badge = document.getElementById("welcomeQualityBadge");
    if (badge) {
      badge.className = "quality-pill";
      badge.textContent = "⏳ Qualität wird geprüft…";
    }
    try {
      const res = await window.DavidAPI.checkVideoQuality(videoId);
      if (res?.video) {
        const vi = allVideos.findIndex((v) => v.id === res.video.id);
        if (vi >= 0) allVideos[vi] = res.video;
        const wi = videos.findIndex((v) => v.id === res.video.id);
        if (wi >= 0) videos[wi] = res.video;
        if (state.videoId === res.video.id) {
          renderQualityUI(res.video);
          const camSel = document.getElementById("welcomeCameraAngleSelect");
          if (camSel && (res.video.camera_angle || "auto") === "auto" && res.quality?.suggested_camera_angle === "handheld") {
            camSel.title = "Tipp: Wackler erkannt – „Handy / bewegt“ ist sinnvoll.";
          }
        }
      }
    } catch (_e) {
      if (state.videoId === videoId) {
        const txt = document.getElementById("welcomeQualityText");
        if (txt) txt.textContent = "Qualitätsprüfung konnte gerade nicht abgeschlossen werden.";
      }
    } finally {
      if (qualityCheckInFlightId === videoId) qualityCheckInFlightId = null;
    }
  }

  function syncVideoMetaInputs() {
    const oppEl = document.getElementById("welcomeOpponentInput");
    const dateEl = document.getElementById("welcomeMatchDateInput");
    const camEl = document.getElementById("welcomeCameraAngleSelect");
    const active = videos.find((v) => v.id === state.videoId);
    if (oppEl) oppEl.value = active?.opponent || "";
    if (dateEl) dateEl.value = active?.match_date || "";
    if (camEl) camEl.value = active?.camera_angle || "auto";
    if (active && Array.isArray(active.labels)) {
      state.selectedLabels = [...active.labels];
    }
    renderLabels();
    renderQualityUI(active);
    if (active && active.file_exists !== false && !active.quality) {
      runQualityCheck(active.id, false);
    }
    syncOpponentHint();
    updateDateLabelHint();
    syncVideoDetailsVisibility();
  }

  function statusBadgeHtml(v) {
    const st = v.availability_state || (v.file_exists === false ? "offline" : "local");
    if (st === "stats_only") return `<span class="badge" style="font-size:10px;padding:1px 6px">${esc(_t("archive.status_stats_only", "📊 Nur Statistik"))}</span>`;
    if (st === "offline") return `<span class="badge amber" style="font-size:10px;padding:1px 6px">${esc(_t("archive.status_offline", "🔌 Offline"))}</span>`;
    if (st === "archived") return `<span class="badge blue" style="font-size:10px;padding:1px 6px">${esc(_t("archive.status_archived", "☁️ Archiv"))}</span>`;
    return `<span class="badge green" style="font-size:10px;padding:1px 6px">${esc(_t("archive.status_local", "🟢 Lokal"))}</span>`;
  }

  function renderVideos() {
    const box = document.getElementById("welcomeRecentVideos");
    if (!box) return;
    const filtered = state.filterLabel
      ? videos.filter((v) => (v.labels || []).some((x) => x.toLowerCase() === state.filterLabel.toLowerCase()))
      : videos;

    if (filtered.length === 0) {
      box.innerHTML = state.filterLabel
        ? `<div class="small muted">Kein Video mit Label „${esc(state.filterLabel)}“.</div>`
        : state.mode === "player_focus" && state.crossTeamMode
          ? `<div class="small muted">Keine Videos für diesen Spieler über alle Teams gefunden.</div>`
          : `<div class="small muted">Noch kein Video geladen. Klicke oben auf „Video hinzufügen“.</div>`;
      return;
    }

    box.innerHTML = filtered
      .map((v) => {
        const dur = window.DavidPlayer ? window.DavidPlayer.formatClock(v.duration || 0) : "";
        const sizeTxt = v.file_size_mb > 0 ? `${v.file_size_mb >= 1024 ? `${(v.file_size_mb / 1024).toFixed(1)} GB` : `${Math.round(v.file_size_mb)} MB`}` : "";
        const metaParts = [dur, sizeTxt, `${v.clip_count || 0} Clips`].filter(Boolean);
        if (v.match_date) metaParts.push(esc(v.match_date));
        if (v.opponent) metaParts.push(`vs. ${esc(v.opponent)}`);

        const teamName = v.team_name || teams.find((t) => t.id === v.team_id)?.name || "";
        const teamBadge = state.mode === "player_focus" && state.crossTeamMode && teamName
          ? `<span class="badge blue" style="font-size:10px;padding:1px 6px">${esc(teamName)}${v.jersey_number_in_game != null ? ` #${esc(v.jersey_number_in_game)}` : ""}</span>`
          : "";
        const lblBadges = (v.labels || [])
          .map((name) => `<span class="video-lbl-pill" style="--lbl-color:${esc(labelColor(name))}">${esc(name)}</span>`)
          .join("");

        return `
          <div class="video-choice ${v.id === state.videoId ? "selected" : ""}" data-vid="${v.id}">
            <img src="${esc(v.thumbnail_url)}" onerror="this.style.visibility='hidden'" alt="">
            <div style="flex:1;min-width:0">
              <div class="row" style="gap:5px;flex-wrap:wrap">
                <span style="font-weight:700;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(v.title)}</span>
                ${statusBadgeHtml(v)}
                ${teamBadge}
              </div>
              <div class="row-wrap" style="gap:4px;margin-top:2px">
                ${lblBadges}
                <span class="small muted">${metaParts.join(" • ")}</span>
              </div>
            </div>
          </div>
        `;
      })
      .join("");

    box.querySelectorAll(".video-choice").forEach((el) => {
      el.addEventListener("click", async () => {
        state.videoId = Number(el.dataset.vid);
        const found = videos.find((x) => x.id === state.videoId);
        if (found && found.team_id && found.team_id !== state.teamId) {
          state.teamId = found.team_id;
          renderTeams();
          if (!(state.mode === "player_focus" && state.crossTeamMode)) {
            await loadPlayersForTeam(state.teamId).catch(() => {});
          }
        }
        syncVideoMetaInputs();
        renderVideos();
      });
    });
  }

  async function loadCrossTeamVideos(playerId) {
    const reqId = ++videosReqId;
    if (!playerId) {
      videos = [];
      state.videoId = null;
      renderVideos();
      syncVideoMetaInputs();
      return;
    }
    const list = await window.DavidAPI.listPlayerVideos(playerId);
    if (reqId !== videosReqId) return;
    videos = Array.isArray(list) ? list : [];
    if (!state.videoId || !videos.some((v) => v.id === state.videoId)) {
      state.videoId = videos[0]?.id || null;
    }
    renderVideos();
    syncVideoMetaInputs();
  }

  async function loadPlayersForTeam(teamId) {
    const reqId = ++playersReqId;
    if (state.mode === "player_focus" && state.crossTeamMode) {
      const list = await window.DavidAPI.listAllPlayers();
      if (reqId !== playersReqId) return;
      players = Array.isArray(list) ? list : [];
      if (state.focusPlayerId && !players.some((p) => p.id === state.focusPlayerId)) {
        state.focusPlayerId = players[0]?.id || null;
      } else if (!state.focusPlayerId && players.length > 0) {
        state.focusPlayerId = players[0].id;
      }
      renderPlayers();
      await loadCrossTeamVideos(state.focusPlayerId);
      return;
    }
    if (!teamId) {
      players = [];
      renderPlayers();
      return;
    }
    const list = await window.DavidAPI.listPlayers(teamId);
    if (reqId !== playersReqId) return;
    players = list;
    if (state.focusPlayerId && !players.some((p) => p.id === state.focusPlayerId)) {
      state.focusPlayerId = players[0]?.id || null;
    }
    renderPlayers();
  }

  async function refreshData() {
    try {
      const [tList, vList, lList] = await Promise.all([
        window.DavidAPI.listTeams(),
        window.DavidAPI.listVideos(),
        window.DavidAPI.listVideoLabels().catch(() => []),
      ]);
      teams = tList;
      allVideos = vList;
      videos = vList;
      labels = Array.isArray(lList) ? lList : [];

      if (!labelsInitialized) {
        state.selectedLabels = labels.filter((l) => l.is_default).map((l) => l.name);
        labelsInitialized = true;
      }

      if (!state.teamId || !teams.some((t) => t.id === state.teamId)) {
        state.teamId = teams[0]?.id || null;
      }
      if (!(state.mode === "player_focus" && state.crossTeamMode)) {
        if (!state.videoId || !videos.some((v) => v.id === state.videoId)) {
          state.videoId = videos[0]?.id || null;
        }
      }
      renderTeams();
      renderModeCards();
      await loadPlayersForTeam(state.teamId);
      if (!(state.mode === "player_focus" && state.crossTeamMode)) {
        renderVideos();
        if (state.videoId) syncVideoMetaInputs();
        else {
          renderLabels();
          syncOpponentHint();
          syncVideoDetailsVisibility();
        }
      }
    } catch (err) {
      toast(err.message || "Daten konnten nicht geladen werden.", "error");
    }
  }

  async function linkPathAndSelect(filePath) {
    if (!filePath || !filePath.trim() || isBusy) return;
    isBusy = true;
    const btn = document.getElementById("btnLinkVideoPath");
    if (btn) btn.disabled = true;
    try {
      // For a new video, always start with ★ default labels & auto-detected metadata date
      const useLabels = labels.filter((l) => l.is_default).map((l) => l.name);
      const created = await window.DavidAPI.linkVideo({
        file_path: filePath.trim(),
        team_id: state.teamId,
        opponent: "",
        match_date: "",
        labels: useLabels,
      });
      state.videoId = created.id;
      lastAutoDateInfo = created.date_auto_detected
        ? { videoId: created.id, source: created.date_source }
        : null;
      if (created.already_exists) {
        toast(_t("video.duplicate_reused", "♻ Dieses Video ist bereits im Archiv – direkt ausgewählt (kein Duplikat)."), "success");
      } else if (created.date_auto_detected && created.match_date) {
        toast(
          `Video geladen – Spiel-Datum ${formatDateDe(created.match_date)} automatisch ${dateSourceLabel(created.date_source)} übernommen (änderbar).`,
          "success"
        );
      } else {
        toast(`Video geladen: ${created.title}${useLabels.length ? ` (${useLabels.join(", ")})` : ""}`, "success");
      }
      await refreshData();
    } catch (err) {
      toast(err.message || "Video konnte nicht verknüpft werden.", "error");
    } finally {
      isBusy = false;
      if (btn) btn.disabled = false;
    }
  }

  function init(opts) {
    onStart = opts.onStart || onStart;
    onOpenTeamManager = opts.onOpenTeamManager || onOpenTeamManager;
    onOpenArchive = opts.onOpenArchive || onOpenArchive;
    onOpenSettings = opts.onOpenSettings || onOpenSettings;
    onOpenMobileUpload = opts.onOpenMobileUpload || onOpenMobileUpload;
    onOpenProject = opts.onOpenProject || onOpenProject;
    getState = opts.getState || getState;
    toast = opts.toast || toast;

    document.getElementById("btnPillarNewProject")?.addEventListener("click", () => {
      window.DavidProjects?.openNewProjectModal?.("opponent");
    });
    document.getElementById("btnPillarOpenPrep")?.addEventListener("click", () => {
      window.DavidPrepWorkbench?.open?.();
    });
    document.getElementById("btnPillarResumePrep")?.addEventListener("click", async () => {
      await window.DavidAPI.startPrepQueue(true);
      await refreshPillars();
      window.DavidPrepWorkbench?.open?.();
    });
    document.getElementById("btnPillarOpenInbox")?.addEventListener("click", () => {
      window.DavidPlayerInbox?.open?.();
    });
    document.getElementById("btnToggleDirectStart")?.addEventListener("click", () => {
      directStartExpanded = !directStartExpanded;
      syncDirectStartUI();
    });
    document.getElementById("btnPillarFilterActive")?.addEventListener("click", () => {
      pillarFilter = "active";
      renderPillarProjects(pillarProjectsCache);
    });
    document.getElementById("btnPillarFilterAll")?.addEventListener("click", () => {
      pillarFilter = "all";
      renderPillarProjects(pillarProjectsCache);
    });
    document.getElementById("btnWelcomeShowcaseDirect")?.addEventListener("click", () => {
      const pid = state.focusPlayerId || undefined;
      hide();
      window.DavidShowcase?.open?.({ playerId: pid });
    });

    const toggleRoles = () => {
      rolesCollapsed = !rolesCollapsed;
      syncRolesCollapsedUI();
    };
    document.getElementById("btnWelcomeToggleRoles")?.addEventListener("click", toggleRoles);
    document.getElementById("btnWelcomeToggleRolesHint")?.addEventListener("click", toggleRoles);
    document.getElementById("btnWelcomeManageLabels")?.addEventListener("click", () => onOpenSettings("profile"));
    document.getElementById("btnWelcomeCamSettingsLink")?.addEventListener("click", () => onOpenSettings("performance"));

    document.querySelectorAll("#roleCards .role-card").forEach((card) => {
      card.addEventListener("click", async () => {
        if (card.dataset.mode === "showcase") {
          // Dedicated, distraction-free studio – does not change the analysis role
          const pid = state.focusPlayerId || null;
          hide();
          window.DavidShowcase?.open?.({ playerId: pid });
          return;
        }
        state.mode = card.dataset.mode;
        renderModeCards();
        if (state.mode === "player_focus" && state.crossTeamMode) {
          await loadPlayersForTeam(state.teamId).catch(() => {});
        } else {
          videos = allVideos;
          if (state.teamId) {
            await loadPlayersForTeam(state.teamId).catch(() => {});
          }
          renderVideos();
          syncVideoMetaInputs();
        }
      });
    });

    document.getElementById("chkWelcomeCrossTeam")?.addEventListener("change", async (ev) => {
      state.crossTeamMode = Boolean(ev.target.checked);
      renderModeCards();
      try {
        if (state.crossTeamMode) {
          await loadPlayersForTeam(state.teamId);
        } else {
          videos = allVideos;
          await loadPlayersForTeam(state.teamId);
          if (!state.videoId || !videos.some((v) => v.id === state.videoId)) {
            state.videoId = videos[0]?.id || null;
          }
          renderVideos();
          syncVideoMetaInputs();
        }
      } catch (err) {
        toast(err.message || "Spieler-Videos konnten nicht geladen werden.", "error");
      }
    });

    document.querySelectorAll("#subtopicChips .topic-chip").forEach((chip) => {
      chip.addEventListener("click", () => {
        state.topic = chip.dataset.topic;
        renderModeCards();
      });
    });

    document.getElementById("welcomeTeamSelect")?.addEventListener("change", async (ev) => {
      state.teamId = Number(ev.target.value) || null;
      state.focusPlayerId = null;
      renderTeams();
      try {
        await loadPlayersForTeam(state.teamId);
      } catch (err) {
        toast(err.message || "Spieler konnten nicht geladen werden.", "error");
      }
    });

    document.getElementById("welcomePlayerSelect")?.addEventListener("change", async (ev) => {
      state.focusPlayerId = ev.target.value ? Number(ev.target.value) : null;
      if (state.mode === "player_focus" && state.crossTeamMode) {
        renderPlayers();
        try {
          await loadCrossTeamVideos(state.focusPlayerId);
        } catch (err) {
          toast(err.message || "Videos des Spielers konnten nicht geladen werden.", "error");
        }
      }
    });

    document.getElementById("btnWelcomeManageTeam")?.addEventListener("click", () => {
      onOpenTeamManager(state.teamId);
    });

    document.getElementById("btnWelcomeOpenArchive")?.addEventListener("click", () => {
      onOpenArchive();
    });

    document.getElementById("btnAddVideoMenu")?.addEventListener("click", () => {
      const s = getSettingsObj();
      const importMode = s?.storage?.import_mode || s?.storage?.default_video_import_mode || "link";
      if (importMode === "copy") {
        document.getElementById("hiddenFileUpload")?.click();
      } else {
        document.getElementById("btnPickNativeVideo")?.click();
      }
    });
    document.getElementById("btnWelcomeAltUpload")?.addEventListener("click", () => {
      document.getElementById("hiddenFileUpload")?.click();
    });
    document.getElementById("btnWelcomeAltPath")?.addEventListener("click", () => {
      document.getElementById("welcomeAddVideoChooser")?.classList.remove("hidden");
      document.getElementById("welcomePathFallback")?.classList.remove("hidden");
      document.getElementById("welcomeVideoPathInput")?.focus();
    });
    document.getElementById("btnWelcomeAltQr")?.addEventListener("click", () => {
      onOpenMobileUpload(state.teamId);
    });
    document.getElementById("btnWelcomeQrUpload")?.addEventListener("click", () => {
      onOpenMobileUpload(state.teamId);
    });

    document.getElementById("btnToggleNewLabelForm")?.addEventListener("click", () => {
      const form = document.getElementById("welcomeNewLabelForm");
      form?.classList.toggle("hidden");
      if (form && !form.classList.contains("hidden")) {
        document.getElementById("newVideoLabelName")?.focus();
      }
    });

    document.getElementById("btnSaveNewVideoLabel")?.addEventListener("click", async () => {
      const nameEl = document.getElementById("newVideoLabelName");
      const name = nameEl?.value.trim() || "";
      const color = document.getElementById("newVideoLabelColor")?.value || "#3b82f6";
      const is_default = Boolean(document.getElementById("newVideoLabelDefault")?.checked);
      if (!name) {
        toast("Bitte gib einen Label-Namen ein (z. B. HTN oder Training).", "error");
        return;
      }
      try {
        const created = await window.DavidAPI.createVideoLabel({ name, color, is_default });
        labels.push(created);
        state.selectedLabels.push(created.name);
        if (nameEl) nameEl.value = "";
        document.getElementById("newVideoLabelDefault").checked = false;
        document.getElementById("welcomeNewLabelForm").classList.add("hidden");
        renderLabels();
        syncOpponentHint();
        toast(`Label „${created.name}“ gespeichert!`, "success");
      } catch (err) {
        toast(err.message || "Label konnte nicht angelegt werden.", "error");
      }
    });

    document.getElementById("btnWelcomeQuickAddPlayer")?.addEventListener("click", () => {
      document.getElementById("welcomeQuickPlayerForm")?.classList.toggle("hidden");
    });

    document.getElementById("btnSaveWqp")?.addEventListener("click", async () => {
      const btn = document.getElementById("btnSaveWqp");
      const num = parseInt(document.getElementById("wqpNum").value, 10);
      const name = document.getElementById("wqpName").value.trim();
      const pos = document.getElementById("wqpPos").value;
      if (!name || Number.isNaN(num) || !state.teamId) {
        toast("Bitte Trikotnummer und Namen eingeben.", "error");
        return;
      }
      if (btn) btn.disabled = true;
      try {
        const created = await window.DavidAPI.createPlayer(state.teamId, {
          name,
          jersey_number: num,
          position: pos,
          handedness: "rechts",
        });
        state.focusPlayerId = created.id;
        document.getElementById("wqpNum").value = "";
        document.getElementById("wqpName").value = "";
        document.getElementById("welcomeQuickPlayerForm").classList.add("hidden");
        await refreshData();
        toast(`Spieler #${created.jersey_number} ${created.name} gespeichert!`, "success");
      } catch (err) {
        toast(err.message || "Spieler konnte nicht gespeichert werden.", "error");
      } finally {
        if (btn) btn.disabled = false;
      }
    });

    document.getElementById("btnPickNativeVideo")?.addEventListener("click", async () => {
      try {
        const res = await window.DavidAPI.pickNativeFile();
        if (res.path) {
          const pathInput = document.getElementById("welcomeVideoPathInput");
          if (pathInput) pathInput.value = res.path;
          document.getElementById("welcomeAddVideoChooser")?.classList.add("hidden");
          document.getElementById("welcomePathFallback")?.classList.add("hidden");
          await linkPathAndSelect(res.path);
        } else if (res.available === false) {
          document.getElementById("welcomeAddVideoChooser")?.classList.remove("hidden");
          document.getElementById("welcomePathFallback")?.classList.remove("hidden");
          toast("Dateidialog nicht verfügbar – nutze „Kopie in DAVID hochladen“ oder füge den Pfad ein.", "error");
        }
      } catch (err) {
        toast(err.message || "Dateidialog fehlgeschlagen.", "error");
      }
    });

    document.getElementById("btnLinkVideoPath")?.addEventListener("click", () => {
      const val = document.getElementById("welcomeVideoPathInput").value;
      linkPathAndSelect(val);
    });

    document.getElementById("btnTriggerFileUpload")?.addEventListener("click", () => {
      document.getElementById("hiddenFileUpload").click();
    });

    document.getElementById("hiddenFileUpload")?.addEventListener("change", async (ev) => {
      const file = ev.target.files?.[0];
      if (!file || isBusy) return;
      isBusy = true;
      const wrap = document.getElementById("uploadProgressWrap");
      const fill = document.getElementById("uploadProgressFill");
      const text = document.getElementById("uploadProgressText");
      const uploadBtn = document.getElementById("btnTriggerFileUpload");
      if (uploadBtn) uploadBtn.disabled = true;
      wrap.classList.remove("hidden");
      fill.style.width = "0%";
      text.textContent = `Lade ${file.name} hoch...`;
      try {
        const useLabels = labels.filter((l) => l.is_default).map((l) => l.name);
        const created = await window.DavidAPI.uploadVideoRaw(
          file,
          { team_id: state.teamId, opponent: "", match_date: "", labels: useLabels },
          (pct) => {
            fill.style.width = `${pct}%`;
            text.textContent = `Upload: ${pct}%`;
          }
        );
        state.videoId = created.id;
        lastAutoDateInfo = created.date_auto_detected
          ? { videoId: created.id, source: created.date_source }
          : null;
        if (created.already_exists) {
          toast(_t("video.duplicate_upload_reused", "♻ Identisches Video bereits im Archiv – Upload verworfen & bestehendes Video geöffnet."), "success");
        } else if (created.date_auto_detected && created.match_date) {
          toast(
            `Video hochgeladen – Spiel-Datum ${formatDateDe(created.match_date)} automatisch ${dateSourceLabel(created.date_source)} übernommen (änderbar).`,
            "success"
          );
        } else {
          toast(`Video hochgeladen: ${created.title}`, "success");
        }
        document.getElementById("welcomeAddVideoChooser")?.classList.add("hidden");
        document.getElementById("welcomePathFallback")?.classList.add("hidden");
        await refreshData();
      } catch (err) {
        toast(err.message || "Upload fehlgeschlagen.", "error");
      } finally {
        isBusy = false;
        if (uploadBtn) uploadBtn.disabled = false;
        wrap.classList.add("hidden");
        ev.target.value = "";
      }
    });

    document.getElementById("welcomeMatchDateInput")?.addEventListener("change", async (ev) => {
      const newDate = ev.target.value || "";
      lastAutoDateInfo = null;
      updateDateLabelHint();
      const activeVid = videos.find((v) => v.id === state.videoId);
      if (!activeVid) return;
      try {
        const updated = await window.DavidAPI.updateVideo(activeVid.id, { match_date: newDate });
        const vi = allVideos.findIndex((v) => v.id === updated.id);
        if (vi >= 0) allVideos[vi] = updated;
        const wi = videos.findIndex((v) => v.id === updated.id);
        if (wi >= 0) videos[wi] = updated;
        renderVideos();
        if (newDate) toast(`Spiel-Datum auf ${formatDateDe(newDate)} gespeichert.`, "success");
      } catch (err) {
        toast(err.message || "Spiel-Datum konnte nicht gespeichert werden.", "error");
      }
    });

    document.getElementById("welcomeOpponentInput")?.addEventListener("change", async (ev) => {
      const newOpp = ev.target.value.trim();
      const activeVid = videos.find((v) => v.id === state.videoId);
      if (!activeVid || newOpp === (activeVid.opponent || "")) return;
      try {
        const updated = await window.DavidAPI.updateVideo(activeVid.id, { opponent: newOpp });
        const vi = allVideos.findIndex((v) => v.id === updated.id);
        if (vi >= 0) allVideos[vi] = updated;
        const wi = videos.findIndex((v) => v.id === updated.id);
        if (wi >= 0) videos[wi] = updated;
        renderVideos();
      } catch (_e) {
        // ignore transient error; also saved on Start
      }
    });

    document.getElementById("welcomeCameraAngleSelect")?.addEventListener("change", async (ev) => {
      const angle = ev.target.value || "auto";
      const activeVid = videos.find((v) => v.id === state.videoId);
      if (!activeVid) return;
      try {
        const updated = await window.DavidAPI.updateVideo(activeVid.id, { camera_angle: angle });
        const vi = allVideos.findIndex((v) => v.id === updated.id);
        if (vi >= 0) allVideos[vi] = updated;
        const wi = videos.findIndex((v) => v.id === updated.id);
        if (wi >= 0) videos[wi] = updated;
        toast("Kamera-Perspektive gespeichert.", "success");
      } catch (err) {
        toast(err.message || "Perspektive konnte nicht gespeichert werden.", "error");
      }
    });

    document.getElementById("btnWelcomeCheckQuality")?.addEventListener("click", () => {
      if (state.videoId) runQualityCheck(state.videoId, true);
    });

    document.getElementById("btnCloseWelcome")?.addEventListener("click", hide);

    document.getElementById("btnStartWorkspace")?.addEventListener("click", async () => {
      if (isBusy) return;
      if (!state.videoId) {
        toast("Bitte wähle zuerst ein Spielvideo aus (oder lade eins vom PC).", "error");
        return;
      }
      const btn = document.getElementById("btnStartWorkspace");
      isBusy = true;
      if (btn) btn.disabled = true;
      try {
        if (state.mode === "player_focus" && !state.focusPlayerId && players.length > 0) {
          state.focusPlayerId = players[0].id;
        }
        const activeVid = videos.find((v) => v.id === state.videoId);
        const startTeamId = activeVid?.team_id && state.mode === "player_focus" && state.crossTeamMode
          ? activeVid.team_id
          : state.teamId;
        const opp = document.getElementById("welcomeOpponentInput")?.value.trim() || "";
        const mDate = document.getElementById("welcomeMatchDateInput")?.value || "";
        if (activeVid && (opp !== (activeVid.opponent || "") || mDate !== (activeVid.match_date || "") || (startTeamId && startTeamId !== activeVid.team_id))) {
          await window.DavidAPI.updateVideo(state.videoId, {
            opponent: opp,
            match_date: mDate,
            labels: [...state.selectedLabels],
            ...(startTeamId ? { team_id: startTeamId } : {}),
          }).catch(() => {});
        }
        const res = await onStart({ ...state, teamId: startTeamId });
        if (res !== false) hide();
      } catch (err) {
        toast(err.message || "Analyse konnte nicht gestartet werden.", "error");
      } finally {
        isBusy = false;
        if (btn) btn.disabled = false;
      }
    });
  }

  function syncDirectStartUI() {
    const sec = document.getElementById("welcomeDirectStartSection");
    const btn = document.getElementById("btnToggleDirectStart");
    const caret = document.getElementById("directStartCaret");
    const startBtn = document.getElementById("btnStartWorkspace");
    if (sec) sec.classList.toggle("hidden", !directStartExpanded);
    if (startBtn) startBtn.classList.toggle("hidden", !directStartExpanded);
    if (btn) btn.setAttribute("aria-expanded", String(directStartExpanded));
    if (caret) caret.textContent = directStartExpanded ? "▴" : "▾";
  }

  function renderPillarProjects(projList = []) {
    pillarProjectsCache = Array.isArray(projList) ? projList : [];
    const btnAct = document.getElementById("btnPillarFilterActive");
    const btnAll = document.getElementById("btnPillarFilterAll");
    if (btnAct) btnAct.classList.toggle("active", pillarFilter === "active");
    if (btnAll) btnAll.classList.toggle("active", pillarFilter === "all");

    const box = document.getElementById("pillarProjectsList");
    if (!box) return;
    if (!pillarProjectsCache.length) {
      box.innerHTML = `
        <div class="pillar-empty">
          <div class="small muted">${esc(_t("pillars.p1_empty", "Noch keine Projekte angelegt. Starte eine Aufgabe mit Namen – so findest du später jederzeit sofort zurück:"))}</div>
          <div class="row-wrap" style="gap:6px;margin-top:8px">
            <button type="button" class="sm" data-quick-proj="opponent">🎯 Gegner analysieren</button>
            <button type="button" class="sm" data-quick-proj="training">🏋️ Training vorbereiten</button>
            <button type="button" class="sm" data-quick-proj="team_weakness">🔍 Eigene Schwächen</button>
            <button type="button" class="sm showcase-welcome-btn" data-quick-showcase="1">⭐ Spieler-Showcase</button>
          </div>
        </div>
      `;
      box.querySelectorAll("[data-quick-proj]").forEach((btn) => {
        btn.addEventListener("click", () => window.DavidProjects?.openNewProjectModal?.(btn.dataset.quickProj));
      });
      box.querySelectorAll("[data-quick-showcase]").forEach((btn) => {
        btn.addEventListener("click", () => {
          hide();
          window.DavidShowcase?.open?.({ playerId: state.focusPlayerId || undefined });
        });
      });
      return;
    }

    const activeOnly = pillarProjectsCache.filter((p) => p.status !== "done");
    const shown = pillarFilter === "active" && activeOnly.length > 0 ? activeOnly : pillarProjectsCache;

    box.innerHTML = shown
      .map((p) => {
        const subMeta = [p.opponent_club, p.opponent_team_level].filter(Boolean).join(" · ");
        const tsTxt = p.last_timestamp > 0 ? ` · ab ${window.DavidProjects.formatClock(p.last_timestamp)}` : "";
        const countsTxt = `${p.video_count || 0} Vid · ${p.clip_count || 0} Clips${tsTxt}`;
        const noteHtml = p.next_step_note ? `<div class="pillar-proj-note">${esc(p.next_step_note)}</div>` : "";
        const unkHtml = p.open_unknowns > 0 ? `<span class="pillar-status-pill is-gold">👤 ${p.open_unknowns}</span>` : "";
        return `
          <div class="pillar-proj-row" data-open-proj="${p.id}">
            <div class="col" style="min-width:0;flex:1;gap:2px">
              <div class="row" style="gap:6px;flex-wrap:wrap">
                <strong class="pillar-proj-name">${esc(p.name)}</strong>
                ${window.DavidProjects.statusBadge(p.status)}
                ${unkHtml}
              </div>
              <div class="small muted">${esc(window.DavidProjects.kindLabel(p.kind))}${subMeta ? ` · ${esc(subMeta)}` : ""} · ${esc(countsTxt)}</div>
              ${noteHtml}
            </div>
            <button type="button" class="primary sm" data-resume-proj="${p.id}">▶ ${_t("pillars.resume_btn", "Weiter")}</button>
          </div>
        `;
      })
      .join("");

    box.querySelectorAll("[data-resume-proj]").forEach((btn) => {
      btn.addEventListener("click", async (ev) => {
        ev.stopPropagation();
        const pid = Number(btn.dataset.resumeProj);
        const found = projList.find((x) => Number(x.id) === pid);
        if (found) await onOpenProject(found);
      });
    });
    box.querySelectorAll("[data-open-proj]").forEach((row) => {
      row.addEventListener("click", async () => {
        const pid = Number(row.dataset.openProj);
        const found = projList.find((x) => Number(x.id) === pid);
        if (found) await onOpenProject(found);
      });
    });
  }

  function renderPillarPrep(qStatus, totalVideos = null) {
    const sumEl = document.getElementById("pillarPrepSummary");
    const countsEl = document.getElementById("pillarPrepCounts");
    const resumeBtn = document.getElementById("btnPillarResumePrep");
    const startHereEl = document.getElementById("pillarPrepStartHere");
    const openPrepBtn = document.getElementById("btnPillarOpenPrep");
    if (!sumEl) return;
    const s = qStatus?.summary || {};
    const running = Number(s.running || 0) + Number(s.queued || 0);
    const paused = Number(s.paused || 0);
    const indexed = Number(s.indexed_videos || 0);
    const vidTotal = totalVideos !== null ? Number(totalVideos) : allVideos.length;
    const isFreshFirstStart = vidTotal === 0 && running === 0 && paused === 0 && indexed === 0;
    if (startHereEl) startHereEl.classList.toggle("hidden", !isFreshFirstStart);
    if (openPrepBtn) openPrepBtn.classList.toggle("primary", isFreshFirstStart);
    if (running > 0) {
      sumEl.textContent = `⏳ ${_t("prep.running_short", "Vorbereitung läuft im Hintergrund")} (${running})`;
    } else if (paused > 0) {
      const pItem = (qStatus?.items || []).find((x) => x.status === "paused");
      const atTxt = pItem ? ` (${window.DavidProjects?.formatClock?.(pItem.checkpoint_sec) || ""})` : "";
      sumEl.textContent = `🟡 ${paused} Video(s) pausiert${atTxt} – jederzeit fortsetzbar.`;
    } else if (indexed > 0) {
      sumEl.textContent = `🟢 ${indexed} Video(s) vorbereitet & sofort abrufbar.`;
    } else {
      sumEl.textContent = _t("pillars.p2_desc", "Mehrere Videos nachts in Ruhe vorbereiten – kein Clip-Müll, später sofort abrufbar.");
    }
    if (countsEl) {
      countsEl.textContent = indexed > 0 ? `${indexed} Index ✓` : "";
    }
    if (resumeBtn) {
      resumeBtn.classList.toggle("hidden", paused === 0 || running > 0);
    }
  }

  function renderPillarInbox(totalPending) {
    const badgeRow = document.getElementById("pillarInboxBadgeRow");
    const menuBadge = document.getElementById("menuInboxBadge");
    const n = Number(totalPending || 0);
    if (menuBadge) menuBadge.textContent = n > 0 ? `${n} offen` : "0 offen";
    if (!badgeRow) return;
    if (n > 0) {
      badgeRow.innerHTML = `<span class="pillar-status-pill is-gold">🟠 ${n} ${_t("inbox.open_label", "offen")}</span>`;
    } else {
      badgeRow.innerHTML = `<span class="pillar-status-pill is-green">✅ ${_t("inbox.all_done", "Alle Spieler geklärt!")}</span>`;
    }
  }

  async function refreshPillars() {
    try {
      const [projs, qSt, inb, vids] = await Promise.all([
        window.DavidProjects?.refresh ? window.DavidProjects.refresh() : Promise.resolve([]),
        window.DavidPrepWorkbench?.refreshStatus ? window.DavidPrepWorkbench.refreshStatus() : Promise.resolve(null),
        window.DavidPlayerInbox?.refreshBadge ? window.DavidPlayerInbox.refreshBadge() : Promise.resolve({ total_pending: 0 }),
        window.DavidAPI.listVideos().catch(() => allVideos),
      ]);
      if (Array.isArray(vids)) allVideos = vids;
      renderPillarProjects(projs || []);
      renderPillarPrep(qSt, Array.isArray(vids) ? vids.length : allVideos.length);
      renderPillarInbox(inb?.total_pending || 0);
    } catch (_e) {}
  }

  async function show(initialPrefs = null, canClose = false) {
    if (initialPrefs) {
      if (initialPrefs.mode) state.mode = initialPrefs.mode;
      if (initialPrefs.topic) state.topic = initialPrefs.topic;
      if (initialPrefs.teamId) state.teamId = initialPrefs.teamId;
      if (initialPrefs.focusPlayerId) state.focusPlayerId = initialPrefs.focusPlayerId;
      if (initialPrefs.videoId) state.videoId = initialPrefs.videoId;
    }
    const s = getSettingsObj();
    rolesCollapsed = Boolean(s?.setup?.setup_completed);
    syncRolesCollapsedUI();
    syncDirectStartUI();
    document.getElementById("btnCloseWelcome")?.classList.toggle("hidden", !canClose);
    document.getElementById("welcomeOverlay")?.classList.remove("hidden");
    await Promise.all([refreshData(), refreshPillars()]);
  }

  function mapBackendRoleToUiMode(role) {
    const r = String(role || "").trim().toLowerCase();
    if (["full", "coach_topic", "player_focus", "goalkeeper", "instagram"].includes(r)) return r;
    if (r === "trainer") return "coach_topic";
    if (r === "player" || r === "spieler") return "player_focus";
    if (r === "torwart") return "goalkeeper";
    if (r === "social") return "instagram";
    if (r === "coach" || r === "analyst") return "full";
    return "";
  }

  async function applyDefaultsFromSettings(settingsObj) {
    const s = settingsObj || getSettingsObj();
    const def = s?.defaults || {};
    const mappedMode = mapBackendRoleToUiMode(def.default_role);
    if (mappedMode) state.mode = mappedMode;
    if (def.default_topic) state.topic = def.default_topic;
    if (def.default_team_id) state.teamId = Number(def.default_team_id) || state.teamId;
    if (s?.setup?.setup_completed !== undefined) {
      rolesCollapsed = Boolean(s.setup.setup_completed);
    }
    renderModeCards();
    renderTeams();
    syncRolesCollapsedUI();
    await refreshData();
  }

  function hide() {
    document.getElementById("welcomeOverlay")?.classList.add("hidden");
  }

  function refreshLang() {
    const ov = document.getElementById("welcomeOverlay");
    if (!ov || ov.classList.contains("hidden")) return;
    renderModeCards();
    renderTeams();
    renderPlayers();
    renderLabels();
    renderVideos();
    syncOpponentHint();
    updateDateLabelHint();
    refreshPillars();
    const active = videos.find((v) => v.id === state.videoId);
    renderQualityUI(active);
  }

  return { init, show, hide, refreshData, refreshPillars, renderPillarPrep, renderPillarInbox, applyDefaultsFromSettings, refreshLang };
})();
