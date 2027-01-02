/* Auto-Events Modal: Stufe 1 (Scoreboard Goals), Stufe 2 (Tactics), Stufe 3 (Similar Plays) */
window.DavidAutoEvents = (() => {
  let ctx = {
    getVideo: () => null,
    getSelectedClip: () => null,
    getPlays: () => [],
    getCurrentTime: () => 0,
    onSeek: () => {},
    onMarkersUpdated: async () => {},
    onClipsUpdated: async () => {},
    onStartCalibration: () => {},
    toast: () => {},
  };

  let activeTab = "goals"; // "goals" | "tactics" | "plays"
  let currentRoi = { x: 0.0, y: 0.0, w: 0.28, h: 0.13 };
  let sampleRead = null;
  let previewB64 = "";
  let teamAIsOwn = true;
  let lastGoalsResult = null;
  let lastTacticsResult = null;
  let lastPlaysResult = null;
  let pollTimer = null;
  let dragState = null;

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
    if (window.DavidPlayer?.formatClock) return window.DavidPlayer.formatClock(sec);
    const s = Math.max(0, Math.floor(Number(sec || 0)));
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
  }

  function stopPolling() {
    if (pollTimer) {
      clearInterval(pollTimer);
      pollTimer = null;
    }
  }

  function setTab(tab) {
    activeTab = tab;
    document.querySelectorAll("#autoEventsModal [data-ae-tab]").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.aeTab === tab);
    });
    document.querySelectorAll("#autoEventsModal [data-ae-pane]").forEach((pane) => {
      pane.classList.toggle("hidden", pane.dataset.aePane !== tab);
    });
    if (tab === "plays") {
      renderPlaysControls();
    }
  }

  function updateRoiBoxStyle() {
    const box = document.getElementById("aeRoiBox");
    if (!box) return;
    box.style.left = `${(currentRoi.x * 100).toFixed(2)}%`;
    box.style.top = `${(currentRoi.y * 100).toFixed(2)}%`;
    box.style.width = `${(currentRoi.w * 100).toFixed(2)}%`;
    box.style.height = `${(currentRoi.h * 100).toFixed(2)}%`;
  }

  function renderSampleReadBadge() {
    const badge = document.getElementById("aeOcrSampleBadge");
    if (!badge) return;
    if (!sampleRead || !sampleRead.ok) {
      badge.className = "pillar-status-pill is-gold";
      badge.textContent = _t("auto_events.no_score_found", "Kein Spielstand automatisch erkannt – Box manuell ziehen");
      return;
    }
    const ta = sampleRead.team_a || "Team A";
    const tb = sampleRead.team_b || "Team B";
    const halfTxt = sampleRead.half ? ` · HZ ${sampleRead.half}` : "";
    badge.className = "pillar-status-pill is-green";
    badge.textContent = `✓ ${ta} ${sampleRead.score_a}:${sampleRead.score_b} ${tb}${halfTxt}`;
  }

  function renderGoalsResults() {
    const listEl = document.getElementById("aeGoalsResults");
    const clipBtn = document.getElementById("btnAeCreateGoalClips");
    if (!listEl) return;
    const goals = lastGoalsResult?.goals || [];
    if (!goals.length) {
      listEl.innerHTML = `<div class="small muted">${esc(_t("auto_events.goals_empty", "Noch keine Tore gescannt. Klicke oben „Spielstand suchen“ und dann „Alle Tore erkennen“."))}</div>`;
      if (clipBtn) clipBtn.classList.add("hidden");
      return;
    }
    const fs = lastGoalsResult.final_score || {};
    const header = `
      <div class="ae-result-summary">
        <strong>${esc(fs.team_a || "Team A")} ${fs.a ?? 0}:${fs.b ?? 0} ${esc(fs.team_b || "Team B")}</strong>
        <span class="small muted">${goals.length} ${_t("auto_events.goals_count", "Tore")} · ${lastGoalsResult.ocr_calls || 0} OCR · ${lastGoalsResult.elapsed_sec || 0}s</span>
      </div>
    `;
    const rows = goals
      .map(
        (g, idx) => `
        <div class="ae-event-row ${g.is_own ? "is-own" : "is-opp"}">
          <span class="mono small ae-time">${fmtClock(g.timestamp)}</span>
          <strong class="small" style="flex:1">${esc(g.label)}</strong>
          ${g.half ? `<span class="pillar-status-pill is-blue" style="font-size:10px">HZ ${g.half}</span>` : ""}
          <button type="button" class="sm" data-ae-seek="${g.timestamp}">▶</button>
          <button type="button" class="ghost sm" data-ae-clip-goal="${idx}" title="Als Clip anlegen">🎞</button>
        </div>
      `
      )
      .join("");
    listEl.innerHTML = header + rows;
    if (clipBtn) clipBtn.classList.remove("hidden");

    listEl.querySelectorAll("[data-ae-seek]").forEach((btn) => {
      btn.addEventListener("click", () => {
        ctx.onSeek(Number(btn.dataset.aeSeek));
        ctx.toast(`▶ ${fmtClock(Number(btn.dataset.aeSeek))}`);
      });
    });
    listEl.querySelectorAll("[data-ae-clip-goal]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const g = goals[Number(btn.dataset.aeClipGoal)];
        if (!g) return;
        const vid = ctx.getVideo();
        if (!vid) return;
        try {
          const res = await window.DavidAPI.createAutoEventClips(vid.id, [
            {
              start_time: Math.max(0, Number(g.tick_sec) - 7.5),
              end_time: Number(g.end_time),
              title: g.label,
              tags: g.is_own ? ["tor"] : ["gegentor"],
              rating: g.is_own ? "good" : "improve",
              source: "auto_scoreboard",
            },
          ]);
          await ctx.onClipsUpdated();
          ctx.toast(
            res.created > 0
              ? `🎞 ${g.label} ${_t("auto_events.clip_created", "als Clip angelegt.")}`
              : _t("auto_events.clip_dup", "Clip für diese Szene existiert bereits."),
            res.created > 0 ? "success" : ""
          );
        } catch (err) {
          ctx.toast(err.message || "Fehler beim Clip-Erstellen.", "error");
        }
      });
    });
  }

  function renderTacticsResults() {
    const el = document.getElementById("aeTacticsResults");
    if (!el) return;
    if (!lastTacticsResult) {
      el.innerHTML = `<div class="small muted">${esc(_t("auto_events.tactics_hint", "Läuft in unter 1 Sekunde direkt auf deinen vorhandenen Spieler-Tracks & Pfiffen – ohne extra Rechenzeit."))}</div>`;
      return;
    }
    const sm = lastTacticsResult.seven_meters || [];
    const fb = lastTacticsResult.fast_breaks || [];
    const pp = lastTacticsResult.powerplays || [];
    const all = [
      ...sm.map((x) => ({ ...x, tag: "7m" })),
      ...fb.map((x) => ({ ...x, tag: "gegenstoss" })),
      ...pp.map((x) => ({ ...x, tag: "ueberzahl" })),
    ].sort((a, b) => a.timestamp - b.timestamp);

    const statusNote = lastTacticsResult.has_tracks
      ? `<span class="pillar-status-pill is-green">✓ ${_t("auto_events.tracks_ready", "Spieler-Tracks aktiv")}</span>`
      : `<span class="pillar-status-pill is-gold">ℹ ${_t("auto_events.tracks_missing", "Keine Tracks – nur Gegenstoß-Schnellerkennung")}</span>`;

    const summaryBar = `
      <div class="ae-result-summary">
        <div class="row" style="gap:6px;flex-wrap:wrap">
          ${statusNote}
          <span class="small muted">🎯 ${sm.length} · ⚡ ${fb.length} · 👥 ${pp.length}</span>
        </div>
      </div>
    `;
    if (!all.length) {
      el.innerHTML = summaryBar + `<div class="small muted" style="padding:6px 0">${esc(_t("auto_events.tactics_empty", "Keine eindeutigen Taktik-Phasen gefunden. Für 7m & 7-gegen-6 bitte zuerst eine KI-Video-Vorbereitung laufen lassen."))}</div>`;
      return;
    }
    const rows = all
      .map(
        (ev, idx) => `
        <div class="ae-event-row is-${ev.kind}">
          <span class="mono small ae-time">${fmtClock(ev.timestamp)}</span>
          <strong class="small" style="flex:1">${esc(ev.label)}</strong>
          <span class="small muted">${fmtClock(ev.end_time)}</span>
          <button type="button" class="sm" data-ae-tact-seek="${ev.timestamp}">▶</button>
          <button type="button" class="ghost sm" data-ae-tact-clip="${idx}">🎞</button>
        </div>
      `
      )
      .join("");
    el.innerHTML = summaryBar + rows;
    el.querySelectorAll("[data-ae-tact-seek]").forEach((btn) => {
      btn.addEventListener("click", () => ctx.onSeek(Number(btn.dataset.aeTactSeek)));
    });
    el.querySelectorAll("[data-ae-tact-clip]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const ev = all[Number(btn.dataset.aeTactClip)];
        const vid = ctx.getVideo();
        if (!ev || !vid) return;
        try {
          const res = await window.DavidAPI.createAutoEventClips(vid.id, [
            { start_time: ev.timestamp, end_time: ev.end_time, title: ev.label, tags: [ev.tag], rating: "neutral", source: "auto_tactics" },
          ]);
          await ctx.onClipsUpdated();
          ctx.toast(res.created > 0 ? `🎞 ${ev.label}` : _t("auto_events.clip_dup", "Clip existiert bereits."), res.created > 0 ? "success" : "");
        } catch (err) {
          ctx.toast(err.message || "Fehler.", "error");
        }
      });
    });
  }

  function renderPlaysControls() {
    const vid = ctx.getVideo();
    const calBadge = document.getElementById("aeCalibStatusBadge");
    if (calBadge) {
      if (vid?.is_calibrated) {
        calBadge.className = "pillar-status-pill is-green";
        calBadge.textContent = `📐 ${_t("auto_events.calib_ok", "4-Punkt-Kalibrierung aktiv (hohe Genauigkeit)")}`;
      } else {
        calBadge.className = "pillar-status-pill is-gold";
        calBadge.textContent = `📐 ${_t("auto_events.calib_missing", "Optional: 4-Punkt-Feldkalibrierung verbessert Trefferquote")}`;
      }
    }
    const sel = document.getElementById("aePlaySourceSelect");
    if (sel) {
      const clip = ctx.getSelectedClip();
      const curT = ctx.getCurrentTime();
      const winLabel = clip
        ? `🎞 Clip: ${clip.title || fmtClock(clip.start_time)} (${fmtClock(clip.start_time)}–${fmtClock(clip.end_time)})`
        : `⏱ ${_t("auto_events.current_window", "Aktuelles Fenster")} (${fmtClock(Math.max(0, curT - 4))}–${fmtClock(curT + 3)})`;
      const plays = ctx.getPlays() || [];
      sel.innerHTML =
        `<option value="window">${esc(winLabel)}</option>` +
        plays.map((p) => `<option value="play:${p.id}">🧠 ${esc(p.name)}</option>`).join("");
    }
  }

  function renderPlaysResults() {
    const el = document.getElementById("aePlaysResults");
    if (!el) return;
    const matches = lastPlaysResult?.matches || [];
    if (!matches.length) {
      el.innerHTML = `<div class="small muted">${esc(_t("auto_events.plays_empty", "Noch keine ähnlichen Spielzüge gesucht. Wähle oben einen Clip oder Playbook-Spielzug und starte die Suche."))}</div>`;
      return;
    }
    const rows = matches
      .map(
        (m, idx) => `
        <div class="ae-event-row is-play_match">
          <span class="mono small ae-time">${fmtClock(m.timestamp)}</span>
          <div style="flex:1;min-width:0">
            <div class="small" style="font-weight:700">${esc(m.label)} ${m.mirrored ? `<span class="pillar-status-pill is-blue" style="font-size:9.5px">↔ 2. HZ</span>` : ""}</div>
            ${m.cue ? `<div class="small muted" style="font-size:10.5px">${esc(m.cue)}</div>` : ""}
          </div>
          <button type="button" class="sm" data-ae-play-seek="${m.timestamp}">▶</button>
          <button type="button" class="ghost sm" data-ae-play-clip="${idx}">🎞</button>
        </div>
      `
      )
      .join("");
    el.innerHTML = `<div class="ae-result-summary"><strong>${matches.length} ${_t("auto_events.plays_found", "ähnliche Spielzüge")}</strong><span class="small muted">${lastPlaysResult.elapsed_sec || 0}s</span></div>` + rows;
    el.querySelectorAll("[data-ae-play-seek]").forEach((btn) => {
      btn.addEventListener("click", () => ctx.onSeek(Number(btn.dataset.aePlaySeek)));
    });
    el.querySelectorAll("[data-ae-play-clip]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const m = matches[Number(btn.dataset.aePlayClip)];
        const vid = ctx.getVideo();
        if (!m || !vid) return;
        try {
          const res = await window.DavidAPI.createAutoEventClips(vid.id, [
            { start_time: m.timestamp, end_time: m.end_time, title: m.label, tags: ["spielzug"], rating: "neutral", play_id: m.play_id, source: "auto_play_match" },
          ]);
          await ctx.onClipsUpdated();
          ctx.toast(res.created > 0 ? `🎞 ${m.label}` : _t("auto_events.clip_dup", "Clip existiert bereits."), res.created > 0 ? "success" : "");
        } catch (err) {
          ctx.toast(err.message || "Fehler.", "error");
        }
      });
    });
  }

  function pollJob(jobId, barIds, onDone) {
    stopPolling();
    const box = document.getElementById(barIds.box);
    const fill = document.getElementById(barIds.fill);
    const msg = document.getElementById(barIds.msg);
    if (box) box.classList.remove("hidden");
    if (fill) fill.style.width = "4%";
    if (msg) msg.textContent = "⏳ Starte…";

    pollTimer = setInterval(async () => {
      try {
        const job = await window.DavidAPI.getJob(jobId);
        if (fill) fill.style.width = `${Math.round(Number(job.progress || 0))}%`;
        if (msg) msg.textContent = job.message || "Läuft…";
        if (job.status === "completed") {
          stopPolling();
          await ctx.onMarkersUpdated();
          onDone(job.result || {});
        } else if (job.status === "failed" || job.status === "cancelled") {
          stopPolling();
          ctx.toast(job.error || job.message || "Vorgang abgebrochen.", job.status === "failed" ? "error" : "");
        }
      } catch (_e) {
        // transient network hiccup
      }
    }, 650);
  }

  async function runAutoDetectScoreboard() {
    const vid = ctx.getVideo();
    if (!vid) return;
    const btn = document.getElementById("btnAeAutoDetectScoreboard");
    if (btn) btn.disabled = true;
    try {
      const res = await window.DavidAPI.autoDetectScoreboard(vid.id);
      if (res.roi) currentRoi = res.roi;
      sampleRead = res.sample_read || null;
      previewB64 = res.preview_b64 || "";
      const img = document.getElementById("aeScorePreviewImg");
      const wrap = document.getElementById("aeScorePreviewWrap");
      if (img && previewB64) {
        img.src = previewB64;
        wrap?.classList.remove("hidden");
      }
      updateRoiBoxStyle();
      renderSampleReadBadge();
      if (res.found) {
        ctx.toast(`✨ ${_t("auto_events.found_toast", "Spielstand gefunden!")} (${sampleRead.team_a || ""} ${sampleRead.score_a}:${sampleRead.score_b} ${sampleRead.team_b || ""})`, "success");
      } else {
        ctx.toast(_t("auto_events.not_found_toast", "Kein Overlay erkannt – ziehe die gelbe Box einfach auf deine Hallen-Anzeigetafel."));
      }
    } catch (err) {
      ctx.toast(err.message || "Spielstand-Suche fehlgeschlagen.", "error");
    } finally {
      if (btn) btn.disabled = false;
    }
  }

  async function runGoalScan() {
    const vid = ctx.getVideo();
    if (!vid) return;
    const btn = document.getElementById("btnAeScanGoals");
    if (btn) btn.disabled = true;
    try {
      await window.DavidAPI.saveScoreboardRoi(vid.id, currentRoi);
      const res = await window.DavidAPI.startAutoGoalsScan(vid.id, {
        roi: currentRoi,
        team_a_is_own: teamAIsOwn,
        step_sec: 2.5,
      });
      pollJob(
        res.job_id,
        { box: "aeGoalsProgress", fill: "aeGoalsFill", msg: "aeGoalsMsg" },
        (result) => {
          lastGoalsResult = result;
          renderGoalsResults();
          if (btn) btn.disabled = false;
          ctx.toast(`⚽ ${result.goals?.length || 0} ${_t("auto_events.goals_done_toast", "Tore in der Timeline markiert!")}`, "success");
        }
      );
    } catch (err) {
      if (btn) btn.disabled = false;
      ctx.toast(err.message || "Tor-Scan fehlgeschlagen.", "error");
    }
  }

  async function runTacticsScan() {
    const vid = ctx.getVideo();
    if (!vid) return;
    const btn = document.getElementById("btnAeScanTactics");
    if (btn) btn.disabled = true;
    try {
      const res = await window.DavidAPI.runAutoTactics(vid.id);
      lastTacticsResult = res;
      renderTacticsResults();
      await ctx.onMarkersUpdated();
      ctx.toast(`🎯 ${res.total || 0} ${_t("auto_events.tactics_done_toast", "Taktik-Marker aktualisiert!")}`, "success");
    } catch (err) {
      ctx.toast(err.message || "Taktik-Erkennung fehlgeschlagen.", "error");
    } finally {
      if (btn) btn.disabled = false;
    }
  }

  async function runSimilarPlaysScan() {
    const vid = ctx.getVideo();
    if (!vid) return;
    const selVal = document.getElementById("aePlaySourceSelect")?.value || "window";
    const payload = { min_similarity: 0.62, top_k: 12 };
    if (selVal.startsWith("play:")) {
      payload.play_id = Number(selVal.slice(5));
    } else {
      const clip = ctx.getSelectedClip();
      if (clip) {
        payload.start_time = clip.start_time;
        payload.end_time = clip.end_time;
      } else {
        const curT = Number(ctx.getCurrentTime() || 0);
        payload.start_time = Math.max(0, curT - 4.0);
        payload.end_time = curT + 3.0;
      }
    }
    const btn = document.getElementById("btnAeScanPlays");
    if (btn) btn.disabled = true;
    try {
      const res = await window.DavidAPI.startSimilarPlaysScan(vid.id, payload);
      pollJob(
        res.job_id,
        { box: "aePlaysProgress", fill: "aePlaysFill", msg: "aePlaysMsg" },
        (result) => {
          lastPlaysResult = result;
          renderPlaysResults();
          if (btn) btn.disabled = false;
          ctx.toast(`🔎 ${result.matches?.length || 0} ${_t("auto_events.plays_done_toast", "ähnliche Spielzüge gefunden!")}`, "success");
        }
      );
    } catch (err) {
      if (btn) btn.disabled = false;
      ctx.toast(err.message || "Ähnlichkeitssuche fehlgeschlagen.", "error");
    }
  }

  function bindRoiDrag() {
    const box = document.getElementById("aeRoiBox");
    const stage = document.getElementById("aeScorePreviewWrap");
    if (!box || !stage) return;

    box.addEventListener("pointerdown", (ev) => {
      ev.preventDefault();
      ev.stopPropagation();
      const rect = stage.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      const isResize = Boolean(ev.target.closest(".ae-roi-resize"));
      dragState = {
        mode: isResize ? "resize" : "move",
        startX: ev.clientX,
        startY: ev.clientY,
        rectW: rect.width,
        rectH: rect.height,
        orig: { ...currentRoi },
      };
      try {
        box.setPointerCapture(ev.pointerId);
      } catch (_e) {}
    });

    box.addEventListener("pointermove", (ev) => {
      if (!dragState) return;
      const dx = (ev.clientX - dragState.startX) / dragState.rectW;
      const dy = (ev.clientY - dragState.startY) / dragState.rectH;
      if (dragState.mode === "move") {
        currentRoi.x = Math.max(0, Math.min(1 - currentRoi.w, dragState.orig.x + dx));
        currentRoi.y = Math.max(0, Math.min(1 - currentRoi.h, dragState.orig.y + dy));
      } else {
        currentRoi.w = Math.max(0.06, Math.min(1 - currentRoi.x, dragState.orig.w + dx));
        currentRoi.h = Math.max(0.05, Math.min(1 - currentRoi.y, dragState.orig.h + dy));
      }
      updateRoiBoxStyle();
    });

    const endDrag = () => { dragState = null; };
    box.addEventListener("pointerup", endDrag);
    box.addEventListener("pointercancel", endDrag);
  }

  function open(tab = "goals") {
    const vid = ctx.getVideo();
    if (!vid) {
      ctx.toast(_t("auto_events.need_video", "Bitte zuerst ein Video öffnen."), "error");
      return;
    }
    if (vid.scoreboard_roi) {
      currentRoi = { ...vid.scoreboard_roi };
    }
    updateRoiBoxStyle();
    renderGoalsResults();
    renderTacticsResults();
    renderPlaysControls();
    renderPlaysResults();
    setTab(tab);
    document.getElementById("autoEventsModal")?.classList.remove("hidden");
  }

  function init(options = {}) {
    ctx = { ...ctx, ...options };
    document.querySelectorAll("#autoEventsModal [data-ae-tab]").forEach((btn) => {
      btn.addEventListener("click", () => setTab(btn.dataset.aeTab));
    });
    document.getElementById("btnAeAutoDetectScoreboard")?.addEventListener("click", runAutoDetectScoreboard);
    document.getElementById("btnAeScanGoals")?.addEventListener("click", runGoalScan);
    document.getElementById("btnAeScanTactics")?.addEventListener("click", runTacticsScan);
    document.getElementById("btnAeScanPlays")?.addEventListener("click", runSimilarPlaysScan);
    document.getElementById("btnAeGoCalibrate")?.addEventListener("click", () => {
      document.getElementById("autoEventsModal")?.classList.add("hidden");
      ctx.onStartCalibration?.();
    });
    document.getElementById("btnAeSideOwnLeft")?.addEventListener("click", () => {
      teamAIsOwn = true;
      document.getElementById("btnAeSideOwnLeft")?.classList.add("active");
      document.getElementById("btnAeSideOppLeft")?.classList.remove("active");
    });
    document.getElementById("btnAeSideOppLeft")?.addEventListener("click", () => {
      teamAIsOwn = false;
      document.getElementById("btnAeSideOppLeft")?.classList.add("active");
      document.getElementById("btnAeSideOwnLeft")?.classList.remove("active");
    });
    document.getElementById("btnAeCreateGoalClips")?.addEventListener("click", async () => {
      const vid = ctx.getVideo();
      const goals = lastGoalsResult?.goals || [];
      if (!vid || !goals.length) return;
      try {
        const res = await window.DavidAPI.createAutoEventClips(
          vid.id,
          goals.map((g) => ({
            start_time: Math.max(0, Number(g.tick_sec) - 7.5),
            end_time: Number(g.end_time),
            title: g.label,
            tags: g.is_own ? ["tor"] : ["gegentor"],
            rating: g.is_own ? "good" : "improve",
            source: "auto_scoreboard",
          }))
        );
        await ctx.onClipsUpdated();
        ctx.toast(`🎞 ${res.created || 0} Clips angelegt (${res.skipped || 0} bereits vorhanden).`, "success");
      } catch (err) {
        ctx.toast(err.message || "Fehler beim Clip-Anlegen.", "error");
      }
    });
    document.querySelectorAll('[data-close="autoEventsModal"]').forEach((btn) => {
      btn.addEventListener("click", () => stopPolling());
    });
    bindRoiDrag();
  }

  return { init, open, setTab };
})();
