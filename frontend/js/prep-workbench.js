/* Säule 2: Multi-Video Overnight Preparation Workbench */
window.DavidPrepWorkbench = (() => {
  let draftItems = []; // [{ video, scope, targetJerseys, ownHex, oppHex, refHex, club, level, matchDate, preview, previewLoading }]
  let queueStatus = null;
  let pollTimer = null;
  let onQueueUpdated = () => {};
  let toast = () => {};
  let getState = () => ({});

  function _t(key, fallback) {
    const fn = window.DavidI18n?.t;
    if (typeof fn === "function") {
      const val = fn(key);
      if (val && val !== key) return val;
    }
    return fallback;
  }

  function esc(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function fmtClock(sec) {
    const s = Math.max(0, Math.floor(Number(sec || 0)));
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
  }

  function scopeLabel(scope) {
    if (scope === "quick") return _t("prep.scope_quick", "⚡ Blitz (~30 s)");
    if (scope === "own_team") return _t("prep.scope_own", "🏠 Nur eigenes Team");
    if (scope === "target_players") return _t("prep.scope_target", "🎯 Bestimmte Nummern");
    return _t("prep.scope_full", "🧠 Voll-Index (Alle)");
  }

  function isOpen() {
    const m = document.getElementById("prepWorkbenchModal");
    return Boolean(m && !m.classList.contains("hidden"));
  }

  async function refreshStatus() {
    try {
      queueStatus = await window.DavidAPI.getPrepQueue();
      onQueueUpdated(queueStatus);
      if (isOpen()) renderQueueList();
    } catch (_e) {}
    return queueStatus;
  }

  function ensurePolling() {
    if (pollTimer) return;
    pollTimer = setInterval(async () => {
      const st = await refreshStatus();
      const active = Boolean(st?.running) || Number(st?.summary?.running || 0) > 0 || Number(st?.summary?.queued || 0) > 0;
      if (!isOpen() && !active) {
        clearInterval(pollTimer);
        pollTimer = null;
      }
    }, 1800);
  }

  async function loadPreviewForDraft(draft) {
    if (!draft || draft.previewLoading || draft.preview) return;
    draft.previewLoading = true;
    renderDraftList();
    try {
      const res = await window.DavidAPI.getPrepPreview(draft.video.id);
      draft.preview = res;
      if (Array.isArray(res.groups)) {
        res.groups.forEach((g) => {
          if (g.suggested_role === "own" && !draft.ownHex) draft.ownHex = g.hex;
          else if (g.suggested_role === "opponent" && !draft.oppHex) draft.oppHex = g.hex;
          else if (g.suggested_role === "referee" && !draft.refHex) draft.refHex = g.hex;
        });
      }
    } catch (_e) {
      draft.preview = { error: true, groups: [] };
    } finally {
      draft.previewLoading = false;
      renderDraftList();
    }
  }

  function addVideoToDraft(video) {
    if (!video || !video.id) return;
    if (draftItems.some((d) => Number(d.video.id) === Number(video.id))) return;
    const item = {
      video,
      scope: document.getElementById("prepDefaultScope")?.value || "full_index",
      targetJerseys: "",
      ownHex: "",
      oppHex: "",
      refHex: "",
      club: video.opponent_club || video.opponent || "",
      level: video.opponent_team_level || "",
      matchDate: video.match_date || "",
      preview: null,
      previewLoading: false,
    };
    draftItems.push(item);
    renderDraftList();
    loadPreviewForDraft(item);
  }

  function renderDraftList() {
    const box = document.getElementById("prepDraftList");
    const btnStart = document.getElementById("btnPrepStartQueue");
    if (!box) return;
    if (btnStart) btnStart.disabled = draftItems.length === 0;
    if (draftItems.length === 0) {
      box.innerHTML = `<div class="prep-empty small muted">${esc(_t("prep.empty_draft", "Wähle links ein oder mehrere Videos vom PC oder aus dem Archiv – danach kannst du Trikotfarben & Gegner kurz zuordnen."))}</div>`;
      return;
    }

    box.innerHTML = draftItems
      .map((d, idx) => {
        const prev = d.preview;
        let previewHtml = `<div class="prep-preview-placeholder small muted">${d.previewLoading ? "⏳ Analysiere Vorschaubild…" : "🖼 Vorschau wird geladen…"}</div>`;
        if (prev && prev.preview_url) {
          const swatches = (prev.groups || [])
            .map((g) => {
              const roleOwn = d.ownHex === g.hex;
              const roleOpp = d.oppHex === g.hex;
              const roleRef = d.refHex === g.hex;
              return `
                <div class="prep-color-group">
                  <span class="prep-color-dot" style="background:${esc(g.hex)}">${esc(g.id)}</span>
                  <span class="small muted">${g.count}×</span>
                  <button type="button" class="prep-role-btn ${roleOwn ? "is-own" : ""}" data-draft-role="${idx}" data-role="own" data-hex="${esc(g.hex)}" title="Eigenes Team">🏠</button>
                  <button type="button" class="prep-role-btn ${roleOpp ? "is-opp" : ""}" data-draft-role="${idx}" data-role="opp" data-hex="${esc(g.hex)}" title="Gegner">🎯</button>
                  <button type="button" class="prep-role-btn ${roleRef ? "is-ref" : ""}" data-draft-role="${idx}" data-role="ref" data-hex="${esc(g.hex)}" title="Schiri ausblenden">🦓</button>
                </div>
              `;
            })
            .join("");
          previewHtml = `
            <div class="prep-preview-row">
              <img class="prep-preview-img" src="${esc(prev.preview_url)}" alt="${esc(d.video.title)}">
              <div class="prep-swatches col">
                <div class="small muted" style="font-weight:700">${esc(_t("prep.who_is_who", "Wer ist wer?"))}</div>
                ${swatches || `<div class="small muted">${esc(_t("prep.no_groups", "Keine Spieler erkannt – Farben optional manuell wählen."))}</div>`}
              </div>
            </div>
          `;
        } else if (prev && prev.error) {
          previewHtml = `<div class="prep-preview-placeholder small muted">${esc(_t("prep.preview_unavailable", "Vorschaubild nicht verfügbar – Video wird normal vorbereitet."))}</div>`;
        }

        const partialHint =
          d.video.analysis_status === "partial" && Number(d.video.analysis_progress_sec || 0) > 0
            ? `<span class="pillar-status-pill is-gold">▶ Ab ${fmtClock(d.video.analysis_progress_sec)}</span>`
            : "";

        return `
          <div class="prep-draft-card" data-draft-idx="${idx}">
            <div class="row" style="justify-content:space-between;gap:8px;flex-wrap:wrap">
              <div class="row" style="gap:6px;min-width:0;flex:1">
                <strong style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(d.video.title)}</strong>
                ${partialHint}
              </div>
              <select class="prep-item-scope" data-draft-scope="${idx}" style="width:auto">
                <option value="full_index" ${d.scope === "full_index" ? "selected" : ""}>${esc(_t("prep.scope_full", "🧠 Voll-Index (Alle)"))}</option>
                <option value="own_team" ${d.scope === "own_team" ? "selected" : ""}>${esc(_t("prep.scope_own", "🏠 Nur eigenes Team"))}</option>
                <option value="target_players" ${d.scope === "target_players" ? "selected" : ""}>${esc(_t("prep.scope_target", "🎯 Bestimmte Nummern"))}</option>
                <option value="quick" ${d.scope === "quick" ? "selected" : ""}>${esc(_t("prep.scope_quick", "⚡ Blitz (~30 s)"))}</option>
              </select>
              <button type="button" class="ghost sm" data-draft-remove="${idx}" title="Entfernen">✕</button>
            </div>
            ${
              d.scope === "target_players"
                ? `<div class="row" style="gap:6px"><span class="small muted">${esc(_t("prep.target_nums_label", "Trikotnummern:"))}</span><input type="text" class="prep-target-nums" data-draft-nums="${idx}" value="${esc(d.targetJerseys)}" placeholder="z. B. 8, 14" style="width:140px"></div>`
                : ""
            }
            ${previewHtml}
            <div class="prep-meta-grid">
              <input type="text" data-draft-club="${idx}" value="${esc(d.club)}" placeholder="${esc(_t("prep.club_placeholder", "Gegner-Vereinsname"))}" list="npClubDatalist">
              <input type="text" data-draft-level="${idx}" value="${esc(d.level)}" placeholder="${esc(_t("prep.level_placeholder", "Altersklasse / Team (z. B. C-Jugend)"))}" list="prepLevelDatalist">
              <input type="date" data-draft-date="${idx}" value="${esc(d.matchDate)}">
            </div>
          </div>
        `;
      })
      .join("");

    box.querySelectorAll("[data-draft-remove]").forEach((btn) => {
      btn.addEventListener("click", () => {
        draftItems.splice(Number(btn.dataset.draftRemove), 1);
        renderDraftList();
      });
    });
    box.querySelectorAll("[data-draft-scope]").forEach((sel) => {
      sel.addEventListener("change", () => {
        draftItems[Number(sel.dataset.draftScope)].scope = sel.value;
        renderDraftList();
      });
    });
    box.querySelectorAll("[data-draft-nums]").forEach((inp) => {
      inp.addEventListener("input", () => {
        draftItems[Number(inp.dataset.draftNums)].targetJerseys = inp.value;
      });
    });
    box.querySelectorAll("[data-draft-club]").forEach((inp) => {
      inp.addEventListener("input", () => {
        draftItems[Number(inp.dataset.draftClub)].club = inp.value;
      });
    });
    box.querySelectorAll("[data-draft-level]").forEach((inp) => {
      inp.addEventListener("input", () => {
        draftItems[Number(inp.dataset.draftLevel)].level = inp.value;
      });
    });
    box.querySelectorAll("[data-draft-date]").forEach((inp) => {
      inp.addEventListener("change", () => {
        draftItems[Number(inp.dataset.draftDate)].matchDate = inp.value;
      });
    });
    box.querySelectorAll("[data-draft-role]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const d = draftItems[Number(btn.dataset.draftRole)];
        const role = btn.dataset.role;
        const hex = btn.dataset.hex;
        if (!d) return;
        if (role === "own") d.ownHex = d.ownHex === hex ? "" : hex;
        if (role === "opp") d.oppHex = d.oppHex === hex ? "" : hex;
        if (role === "ref") d.refHex = d.refHex === hex ? "" : hex;
        renderDraftList();
      });
    });
  }

  function renderQueueList() {
    const box = document.getElementById("prepQueueList");
    const wlBadge = document.getElementById("prepWakeLockBadge");
    if (wlBadge) {
      wlBadge.classList.toggle("hidden", !queueStatus?.wake_lock_active);
    }
    const throttleBadge = document.getElementById("prepThrottleBadge");
    if (throttleBadge) {
      throttleBadge.classList.toggle("hidden", !queueStatus?.playback_throttled);
    }
    if (!box) return;
    const items = queueStatus?.items || [];
    if (items.length === 0) {
      box.innerHTML = `<div class="small muted">${esc(_t("prep.queue_empty", "Aktuell keine Videos in der Warteschlange."))}</div>`;
      return;
    }

    box.innerHTML = items
      .map((it) => {
        const pct = Math.round(Number(it.progress_pct || 0));
        const st = it.status;
        const statusCls = st === "completed" ? "green" : st === "running" ? "blue" : st === "paused" ? "gold" : st === "failed" ? "red" : "muted";
        const stLabel =
          st === "completed" ? "✅ Fertig" :
          st === "running" ? `⏳ ${pct} %` :
          st === "paused" ? `⏸ ${fmtClock(it.checkpoint_sec)}` :
          st === "queued" ? "🕒 Wartet" :
          st === "failed" ? "⚠ Fehler" : st;

        let actions = "";
        if (st === "running" || st === "queued") {
          actions += `<button type="button" class="sm" data-pq-pause="${it.id}">⏸ Pause</button>`;
        } else if (st === "paused" || st === "failed") {
          actions += `<button type="button" class="primary sm" data-pq-resume="${it.id}">▶ Weiter</button>`;
        }
        actions += `<button type="button" class="ghost sm" data-pq-del="${it.id}" title="Aus Liste entfernen">🗑</button>`;

        const subParts = [scopeLabel(it.scope)];
        if (it.opponent_club) subParts.push(it.opponent_club);
        if (it.opponent_team_level) subParts.push(it.opponent_team_level);
        if (it.error) subParts.push(it.error);
        const npExcl = it.summary?.stage_b?.excluded_non_players || 0;
        if (st === "completed" && npExcl > 0) {
          subParts.push(`${npExcl} Nicht-Spieler ausgeblendet`);
        }

        return `
          <div class="prep-queue-row">
            <div class="row" style="justify-content:space-between;gap:8px">
              <div style="min-width:0;flex:1">
                <div class="small" style="font-weight:700;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(it.video_title)}</div>
                <div class="small muted">${esc(subParts.join(" · "))}</div>
              </div>
              <span class="pillar-status-pill is-${statusCls}">${esc(stLabel)}</span>
              <div class="row" style="gap:4px">${actions}</div>
            </div>
            ${st === "running" || st === "paused" ? `<div class="progress-bar" style="height:5px;margin-top:5px"><div class="progress-fill" style="width:${pct}%"></div></div>` : ""}
          </div>
        `;
      })
      .join("");

    box.querySelectorAll("[data-pq-pause]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        await window.DavidAPI.pausePrepItem(Number(btn.dataset.pqPause));
        await refreshStatus();
      });
    });
    box.querySelectorAll("[data-pq-resume]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const wl = Boolean(document.getElementById("prepWakeLockChk")?.checked);
        await window.DavidAPI.resumePrepItem(Number(btn.dataset.pqResume), wl);
        ensurePolling();
        await refreshStatus();
      });
    });
    box.querySelectorAll("[data-pq-del]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        await window.DavidAPI.deletePrepItem(Number(btn.dataset.pqDel));
        await refreshStatus();
      });
    });
  }

  async function pickMultipleFromPC() {
    const btn = document.getElementById("btnPrepPickFiles");
    if (btn) btn.disabled = true;
    try {
      const res = await window.DavidAPI.pickNativeFiles();
      if (!res?.ok && res?.error) {
        toast(res.error, "error");
        return;
      }
      const paths = res?.paths || [];
      if (paths.length === 0) return;
      const curState = getState?.() || {};
      let linked = 0;
      for (const fp of paths) {
        try {
          const vid = await window.DavidAPI.linkVideo({
            file_path: fp,
            team_id: curState.teamId || null,
          });
          addVideoToDraft(vid);
          linked += 1;
        } catch (err) {
          toast(err.message || `Fehler bei ${fp}`, "error");
        }
      }
      if (linked > 0) {
        toast(`📥 ${linked} Video(s) hinzugefügt – Vorschaubilder werden erstellt.`, "success");
      }
    } finally {
      if (btn) btn.disabled = false;
    }
  }

  async function openArchivePicker() {
    const box = document.getElementById("prepArchivePicker");
    if (!box) return;
    if (!box.classList.contains("hidden")) {
      box.classList.add("hidden");
      return;
    }
    try {
      const vids = await window.DavidAPI.listVideos();
      box.innerHTML = vids.length
        ? vids
            .map((v) => {
              const badge = v.analysis_status === "indexed" ? "Index ✓" : v.analysis_status === "partial" ? "Pausiert" : "";
              return `<button type="button" class="prep-arch-item" data-pick-vid="${v.id}"><span>${esc(v.title)}</span><span class="small muted">${esc(badge)}</span></button>`;
            })
            .join("")
        : `<div class="small muted">${esc(_t("prep.no_archive_videos", "Noch keine Videos im Archiv."))}</div>`;
      box.querySelectorAll("[data-pick-vid]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const v = vids.find((x) => Number(x.id) === Number(btn.dataset.pickVid));
          if (v) addVideoToDraft(v);
        });
      });
      box.classList.remove("hidden");
    } catch (err) {
      toast(err.message || "Archiv konnte nicht geladen werden.", "error");
    }
  }

  async function startQueueFromDrafts() {
    if (draftItems.length === 0) return;
    const skipPauses = Boolean(document.getElementById("prepSkipPausesChk")?.checked);
    const excludeNp = Boolean(document.getElementById("prepExcludeNpChk")?.checked);
    const wakeLock = Boolean(document.getElementById("prepWakeLockChk")?.checked);
    const cpuProfile = document.getElementById("prepCpuProfileSelect")?.value || "balanced";

    const payloadItems = draftItems.map((d) => ({
      video_id: d.video.id,
      scope: d.scope,
      target_jerseys: d.targetJerseys,
      own_color_hex: d.ownHex,
      opponent_color_hex: d.oppHex,
      referee_color_hex: d.refHex,
      opponent_club: d.club,
      opponent_team_level: d.level,
      match_date: d.matchDate,
      skip_pauses: skipPauses,
      exclude_non_players: excludeNp,
      cpu_profile: cpuProfile,
    }));

    try {
      await window.DavidAPI.enqueuePrepVideos({
        items: payloadItems,
        wake_lock: wakeLock,
        auto_start: true,
      });
      draftItems = [];
      renderDraftList();
      ensurePolling();
      await refreshStatus();
      toast(`🌙 ${_t("prep.started_toast", "Vorbereitung läuft im Hintergrund – du kannst jederzeit pausieren oder weiterarbeiten.")}`, "success");
    } catch (err) {
      toast(err.message || "Warteschlange konnte nicht gestartet werden.", "error");
    }
  }

  async function open() {
    const modal = document.getElementById("prepWorkbenchModal");
    if (!modal) return;
    modal.classList.remove("hidden");
    renderDraftList();
    await refreshStatus();
    ensurePolling();
  }

  function init(opts = {}) {
    onQueueUpdated = opts.onQueueUpdated || onQueueUpdated;
    toast = opts.toast || toast;
    getState = opts.getState || getState;

    document.getElementById("btnPrepPickFiles")?.addEventListener("click", pickMultipleFromPC);
    document.getElementById("btnPrepPickArchive")?.addEventListener("click", openArchivePicker);
    document.getElementById("btnPrepStartQueue")?.addEventListener("click", startQueueFromDrafts);
    document.getElementById("btnPrepPauseAll")?.addEventListener("click", async () => {
      await window.DavidAPI.pausePrepQueue();
      await refreshStatus();
      toast(_t("prep.paused_toast", "Warteschlange pausiert – Fortschritt ist sicher gespeichert."));
    });
    document.getElementById("btnPrepResumeAll")?.addEventListener("click", async () => {
      const wl = Boolean(document.getElementById("prepWakeLockChk")?.checked);
      await window.DavidAPI.startPrepQueue(wl);
      ensurePolling();
      await refreshStatus();
    });
  }

  return {
    init,
    open,
    refreshStatus,
    addVideoToDraft,
    getStatus: () => queueStatus,
  };
})();
