/* DAVID 1.0 - Main Application Controller */
(() => {
  const state = {
    mode: "full",
    topic: "spielzuege",
    showAllOverride: false,
    teamId: null,
    focusPlayerId: null,
    video: null,
    teams: [],
    players: [],
    plays: [],
    clips: [],
    drawings: [],
    markers: [],
    tracks: [],
    unknownPlayers: [],
    unknownBannerDismissedForVideo: null,
    lineupEntries: [],
    stints: [],
    activePlayerIds: [],
    onCourtCollapsed: true,
    activeSidebarTab: "mark",
    viewOverrides: {},
    drawDrawerOpen: false,
    onCourtDrawerOpen: false,
    timelineShowAi: true,
    lastTaggedClipId: null,
    bgJobs: [],
    selectedClipId: null,
    inPoint: null,
    outPoint: null,
    tagSuggestions: [],
    playScopeMode: "auto",
    lastPlaySuggestWindow: null,
    onlyProjectClips: false,
    settings: null,
    settingsMeta: null,
  };

  let bgJobsPollTimer = null;
  let bgJobsKnownActive = new Set();
  let bgJobsInitialized = false;
  let dismissedDeepBannerJobIds = new Set();
  let currentBannerJobId = null;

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

  function esc(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function toast(msg, kind = "", action = null) {
    // Allow callers to pass action === false to explicitly suppress auto bug-report button
    let effectiveAction = action === false ? null : action;
    if (!effectiveAction && action !== false && kind === "error" && window.DavidBugReport && typeof window.DavidBugReport.open === "function") {
      effectiveAction = {
        label: _t("bug_report.report_action", "🐞 Melden"),
        className: "is-bug-report",
        onClick: () => window.DavidBugReport.open({ autoError: String(msg || "") }),
      };
    }
    if (!action && window.DavidGuard?.shouldShowToast && !window.DavidGuard.shouldShowToast(msg)) {
      return;
    }
    const box = document.getElementById("toastContainer");
    if (!box) return;
    const el = document.createElement("div");
    el.className = `toast ${kind}`;
    const span = document.createElement("span");
    span.textContent = msg;
    el.appendChild(span);
    if (effectiveAction && effectiveAction.label && typeof effectiveAction.onClick === "function") {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = `toast-action${effectiveAction.className ? ` ${effectiveAction.className}` : ""}`;
      btn.textContent = effectiveAction.label;
      btn.addEventListener("click", () => {
        effectiveAction.onClick();
        el.remove();
      });
      el.appendChild(btn);
    }
    box.appendChild(el);
    setTimeout(() => el.remove(), effectiveAction ? 7500 : 3600);
  }

  function isJobActive(job) {
    return ["running", "queued", "pending"].includes(String(job?.status || "").toLowerCase());
  }

  function cpuProfileLabel(profile) {
    if (profile === "eco") return "🌿 Schonend";
    if (profile === "fast") return "🚀 Schnell";
    return "⚖ Ausgewogen";
  }

  function formatEtaShort(seconds) {
    if (window.DavidModals?.formatEta) return window.DavidModals.formatEta(seconds);
    const s = Number(seconds);
    if (!Number.isFinite(s) || s <= 0) return "";
    const total = Math.round(s);
    if (total < 60) return `ca. ${total} Sek.`;
    return `ca. ${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")} Min.`;
  }

  function renderBgJobsUI() {
    const pill = document.getElementById("bgJobPill");
    const pillText = document.getElementById("bgJobPillText");
    const listEl = document.getElementById("bgJobsPopoverList");
    if (!pill || !pillText) return;

    const jobs = Array.isArray(state.bgJobs) ? state.bgJobs : [];
    const active = jobs.filter(isJobActive);
    const failed = jobs.filter((j) => j.status === "failed");
    const completed = jobs.filter((j) => j.status === "completed");

    if (jobs.length === 0) {
      pill.classList.add("hidden");
      pill.classList.remove("has-done", "has-error", "idle");
      document.getElementById("bgJobsPopover")?.classList.add("hidden");
      return;
    }

    pill.classList.remove("hidden", "has-done", "has-error", "idle");
    if (active.length > 0) {
      const top = active[0];
      const pct = Math.round(Number(top.progress || 0));
      const eta = formatEtaShort(top.eta_seconds);
      const icon = top.type === "export" ? "⬇ Export läuft" : "⚡ Analyse läuft";
      const extra = active.length > 1 ? ` (+${active.length - 1})` : "";
      pillText.textContent = `${icon}: ${pct} %${eta ? ` • ${eta}` : ""}${extra}`;
    } else if (failed.length > 0 && (jobs[0]?.status === "failed")) {
      pill.classList.add("has-error");
      pillText.textContent = `⚠ Auftrag fehlgeschlagen (${failed.length})`;
    } else if (completed.length > 0) {
      pill.classList.add("has-done");
      pillText.textContent = `✅ ${completed.length} Auftrag/Aufträge fertig`;
    } else {
      pill.classList.add("idle");
      pillText.textContent = `Aufträge (${jobs.length})`;
    }

    if (!listEl) return;
    listEl.innerHTML = jobs.slice(0, 10).map((j) => {
      const pct = Math.round(Number(j.progress || 0));
      const eta = isJobActive(j) ? formatEtaShort(j.eta_seconds) : "";
      const title = j.label || (j.type === "export" ? "Video-Export" : "Auto-Analyse");
      const vTitle = j.video_title ? ` – ${j.video_title}` : "";
      const cpuBadge = j.cpu_profile ? `<span class="chip">${esc(cpuProfileLabel(j.cpu_profile))}</span>` : "";
      const statusBadge =
        j.status === "completed" ? `<span class="badge green" style="font-size:10px;padding:1px 6px">Fertig</span>` :
        j.status === "failed" ? `<span class="badge red" style="font-size:10px;padding:1px 6px">Fehler</span>` :
        j.status === "cancelled" ? `<span class="badge" style="font-size:10px;padding:1px 6px">Abgebrochen</span>` :
        `<span class="badge blue" style="font-size:10px;padding:1px 6px">${pct} %</span>`;

      let actionHtml = "";
      if (isJobActive(j)) {
        actionHtml = `<button type="button" class="danger sm" data-cancel-job="${esc(j.id)}">Abbrechen</button>`;
      } else if (j.status === "completed" && j.type === "export" && j.result?.download_url) {
        actionHtml = `<a href="${esc(j.result.download_url)}" class="sm" style="text-decoration:none;padding:4px 9px;border-radius:6px;background:var(--green);color:#052e16;font-weight:700">⬇ Herunterladen</a>`;
      } else if (j.status === "completed" && j.type !== "export") {
        actionHtml = `<button type="button" class="primary sm" data-reload-job-video="${esc(j.video_id || "")}">Ergebnisse laden</button>`;
      }

      return `
        <div class="bg-job-item ${esc(j.status || "")}">
          <div class="row" style="justify-content:space-between;gap:6px">
            <strong style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(title)}${esc(vTitle)}</strong>
            ${statusBadge}
          </div>
          <div class="small muted">${esc(j.message || j.error || j.status || "")}${eta ? ` • ${esc(eta)}` : ""}</div>
          ${isJobActive(j) ? `<div class="progress-bar" style="height:6px"><div class="progress-fill" style="width:${pct}%"></div></div>` : ""}
          <div class="row" style="justify-content:space-between;flex-wrap:wrap">
            ${cpuBadge}
            <div class="spacer"></div>
            ${actionHtml}
          </div>
        </div>
      `;
    }).join("");

    listEl.querySelectorAll("[data-cancel-job]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        btn.disabled = true;
        try {
          await window.DavidAPI.cancelJob(btn.dataset.cancelJob);
          toast("Auftrag wird abgebrochen...");
          await pollBgJobsOnce();
        } catch (err) {
          toast(err.message || "Abbruch fehlgeschlagen.", "error");
          btn.disabled = false;
        }
      });
    });
    listEl.querySelectorAll("[data-reload-job-video]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const vid = Number(btn.dataset.reloadJobVideo || 0);
        document.getElementById("bgJobsPopover")?.classList.add("hidden");
        if (state.video && (!vid || vid === state.video.id)) {
          await refreshVideoData();
          toast("Analyse-Ergebnisse geladen!", "success");
        } else if (vid) {
          toast("Bitte öffne das entsprechende Video im Eingangsbildschirm.");
        }
      });
    });

    renderDeepAnalysisBanner(jobs);
  }

  function renderDeepAnalysisBanner(jobs) {
    const banner = document.getElementById("deepAnalysisBanner");
    if (!banner) return;
    if (!state.video) {
      banner.classList.add("hidden");
      currentBannerJobId = null;
      return;
    }
    const vid = Number(state.video.id);
    const vidAnalyzeJobs = (jobs || []).filter((j) => j.type === "analyze" && Number(j.video_id) === vid);
    const activeQuick = vidAnalyzeJobs.find((j) => isJobActive(j) && j.phase === "quick");
    const activeDeep = vidAnalyzeJobs.find((j) => isJobActive(j) && (j.phase === "deep" || !j.phase));
    const finishedDeep = vidAnalyzeJobs.find((j) => j.status === "completed" && j.phase === "deep" && !dismissedDeepBannerJobIds.has(j.id));

    const iconEl = document.getElementById("deepBannerIcon");
    const titleEl = document.getElementById("deepBannerTitle");
    const subEl = document.getElementById("deepBannerSub");
    const progWrap = document.getElementById("deepBannerProgressWrap");
    const fillEl = document.getElementById("deepBannerFill");
    const btnReload = document.getElementById("btnDeepBannerReload");
    const btnCancel = document.getElementById("btnDeepBannerCancel");

    banner.classList.remove("is-quick", "is-deep", "is-done");
    if (activeQuick && !dismissedDeepBannerJobIds.has(activeQuick.id)) {
      currentBannerJobId = activeQuick.id;
      const pct = Math.round(Number(activeQuick.progress || 0));
      const eta = formatEtaShort(activeQuick.eta_seconds);
      banner.classList.add("is-quick");
      banner.classList.remove("hidden");
      if (iconEl) iconEl.textContent = "⚡";
      if (titleEl) titleEl.textContent = `Schnell-Analyse läuft (${pct} %) – gleich kannst du schneiden!`;
      if (subEl) subEl.textContent = `${activeQuick.message || "Prüfe Pfiffe, Jubel & Pausen..."}${eta ? ` • ${eta}` : ""}`;
      if (progWrap) progWrap.classList.remove("hidden");
      if (fillEl) fillEl.style.width = `${pct}%`;
      btnReload?.classList.add("hidden");
      btnCancel?.classList.remove("hidden");
    } else if (activeDeep && !dismissedDeepBannerJobIds.has(activeDeep.id)) {
      currentBannerJobId = activeDeep.id;
      const pct = Math.round(Number(activeDeep.progress || 0));
      const eta = formatEtaShort(activeDeep.eta_seconds);
      const hasQuickDone = vidAnalyzeJobs.some((j) => j.phase === "quick" && j.status === "completed");
      banner.classList.add("is-deep");
      banner.classList.remove("hidden");
      if (iconEl) iconEl.textContent = "🔬";
      if (titleEl) {
        titleEl.textContent = hasQuickDone
          ? `✅ Schnell-Analyse fertig – du kannst schon schneiden! • 🔬 Tiefen-Analyse läuft (${pct} %)`
          : `🔬 Tiefen-Analyse (Spieler & Nummern) läuft im Hintergrund (${pct} %)`;
      }
      if (subEl) subEl.textContent = `${activeDeep.message || "Analysiere Spieler-Spuren & Trikotnummern..."}${eta ? ` • ${eta}` : ""}`;
      if (progWrap) progWrap.classList.remove("hidden");
      if (fillEl) fillEl.style.width = `${pct}%`;
      btnReload?.classList.add("hidden");
      btnCancel?.classList.remove("hidden");
    } else if (finishedDeep) {
      currentBannerJobId = finishedDeep.id;
      banner.classList.add("is-done");
      banner.classList.remove("hidden");
      if (iconEl) iconEl.textContent = "🎉";
      if (titleEl) titleEl.textContent = "Tiefen-Analyse abgeschlossen!";
      if (subEl) subEl.textContent = finishedDeep.message || "Spieler-Spuren & Trikotnummern sind bereit.";
      if (progWrap) progWrap.classList.add("hidden");
      btnReload?.classList.remove("hidden");
      btnCancel?.classList.add("hidden");
    } else {
      currentBannerJobId = null;
      banner.classList.add("hidden");
    }
  }

  function scheduleBgJobsPoll() {
    clearTimeout(bgJobsPollTimer);
    bgJobsPollTimer = null;
    const hasActive = (state.bgJobs || []).some(isJobActive);
    if (hasActive) {
      bgJobsPollTimer = setTimeout(pollBgJobsOnce, 2000);
    }
  }

  async function pollBgJobsOnce() {
    try {
      const jobs = await window.DavidAPI.listJobs(20);
      const list = Array.isArray(jobs) ? jobs : [];

      if (bgJobsInitialized) {
        list.forEach((j) => {
          if (bgJobsKnownActive.has(j.id) && !isJobActive(j)) {
            const analyzeOpen = !document.getElementById("analyzeModal")?.classList.contains("hidden");
            const exportOpen = !document.getElementById("exportModal")?.classList.contains("hidden");
            if (j.status === "completed") {
              if (j.type === "export" && j.result?.download_url) {
                if (!exportOpen) {
                  toast(`Export fertig: ${j.result.filename || "Datei"}`, "success", {
                    label: "Herunterladen",
                    onClick: () => {
                      const a = document.createElement("a");
                      a.href = j.result.download_url;
                      a.download = j.result.filename || "";
                      document.body.appendChild(a);
                      a.click();
                      a.remove();
                    },
                  });
                }
              } else if (!analyzeOpen) {
                const sameVid = state.video && Number(j.video_id) === Number(state.video.id);
                if (sameVid && j.phase === "quick") {
                  refreshVideoData().catch(() => {});
                  toast("⚡ Schnell-Analyse fertig – Pfiffe, Jubel & Pausen sind auf der Timeline!", "success");
                } else {
                  toast(
                    `${j.phase === "deep" ? "🎉 Tiefen-Analyse" : "Analyse"} abgeschlossen${j.video_title ? ` (${j.video_title})` : ""}!`,
                    "success",
                    sameVid
                      ? {
                          label: "Ergebnisse laden",
                          onClick: async () => {
                            await refreshVideoData();
                            dismissedDeepBannerJobIds.add(j.id);
                            renderDeepAnalysisBanner(state.bgJobs);
                            toast("Clips & Marker aktualisiert!", "success");
                          },
                        }
                      : null
                  );
                }
              }
            } else if (j.status === "failed") {
              if ((j.type === "export" && !exportOpen) || (j.type !== "export" && !analyzeOpen)) {
                toast(`Auftrag fehlgeschlagen: ${j.error || j.message || "Unbekannter Fehler"}`, "error");
              }
            }
          }
        });
      }

      bgJobsKnownActive = new Set(list.filter(isJobActive).map((j) => j.id));
      bgJobsInitialized = true;
      state.bgJobs = list;
      renderBgJobsUI();
      scheduleBgJobsPoll();
    } catch (_e) {
      // Keep quiet on transient poll failure
    }
  }

  function startBgJobsPolling() {
    clearTimeout(bgJobsPollTimer);
    bgJobsPollTimer = null;
    pollBgJobsOnce();
  }

  window.addEventListener("beforeunload", (ev) => {
    const hasActive = (state.bgJobs || []).some(isJobActive);
    if (hasActive) {
      ev.preventDefault();
      ev.returnValue = "Es läuft noch eine Hintergrund-Analyse oder ein Export.";
      return ev.returnValue;
    }
  });

  function updateSettingsWarnDot(diskFreeGb) {
    const dot = document.getElementById("settingsWarnDot");
    if (!dot) return;
    const val = diskFreeGb !== undefined && diskFreeGb !== null ? Number(diskFreeGb) : NaN;
    const lowDisk = Number.isFinite(val) && val > 0 && val < 25;
    dot.classList.toggle("hidden", !lowDisk);
    if (lowDisk) {
      dot.title = `Wenig freier Speicher (${val.toFixed(1).replace(".", ",")} GB frei)`;
    }
  }

  async function refreshDiskWarnDot() {
    try {
      const sum = await window.DavidAPI.getStorageSummary();
      const freeGb = sum?.disk_free_gb ?? sum?.free_gb ?? sum?.disk?.free_gb;
      if (freeGb !== undefined && freeGb !== null) {
        updateSettingsWarnDot(freeGb);
        return;
      }
    } catch (_e) {
      // fall through
    }
    try {
      const hw = await window.DavidAPI.getHardwareCheck(false);
      const freeGb = hw?.disk_free_gb ?? hw?.disk?.free_gb ?? hw?.storage?.free_gb;
      updateSettingsWarnDot(freeGb);
    } catch (_e) {
      // keep hidden on error
    }
  }

  function openSettings(tab = "profile") {
    closeAllTopbarMenus();
    document.getElementById("bgJobsPopover")?.classList.add("hidden");
    if (window.DavidSettings?.open) {
      window.DavidSettings.open(tab);
    } else {
      window.DavidModals.openModal("settingsModal");
    }
  }

  function openImprint() {
    window.DavidModals.closeModal("helpModal");
    window.DavidModals.openModal("imprintModal");
  }

  // Global error shield is installed in boot() via DavidGuard.installGlobalHandlers({ toast })

  function currentProfile() {
    return window.DavidProfiles.getProfile(state.mode, state.topic, state.showAllOverride, state.viewOverrides);
  }

  const VIEW_GROUP_MAP = {
    shotChart: "showShotChart",
    opponentNotes: "showOpponentNotes",
    instagram: "showInstagramPanel",
    advancedFilters: "showSecondaryFilters",
  };

  function closeAllTopbarMenus(exceptMenu = null) {
    document.querySelectorAll(".topbar-menu-wrap").forEach((wrap) => {
      const name = wrap.dataset.menu || "";
      if (exceptMenu && name === exceptMenu) return;
      wrap.classList.remove("open");
      const dd = wrap.querySelector(".topbar-dropdown");
      if (dd) dd.classList.add("hidden");
      const trigger = wrap.querySelector("[data-menu-trigger]");
      if (trigger) trigger.setAttribute("aria-expanded", "false");
    });
  }

  function toggleTopbarMenu(menuName) {
    const wrap = document.querySelector(`.topbar-menu-wrap[data-menu="${menuName}"]`);
    if (!wrap) return;
    const isOpen = wrap.classList.contains("open");
    closeAllTopbarMenus();
    document.getElementById("bgJobsPopover")?.classList.add("hidden");
    if (!isOpen) {
      wrap.classList.add("open");
      const dd = wrap.querySelector(".topbar-dropdown");
      if (dd) dd.classList.remove("hidden");
      const trigger = wrap.querySelector("[data-menu-trigger]");
      if (trigger) trigger.setAttribute("aria-expanded", "true");
    }
  }

  function isCalibrationActive() {
    const banner = document.getElementById("courtCalibBanner");
    return Boolean(banner && !banner.classList.contains("hidden"));
  }

  function updateDrawerIndicators() {
    const drawBtn = document.getElementById("btnDrawerDraw");
    if (drawBtn) {
      const sel = getSelectedClip();
      const hasCrop = Boolean(sel && sel.crop && Number(sel.crop.w) >= 0.08 && Number(sel.crop.h) >= 0.08);
      const hasDrawings = state.drawings.length > 0;
      drawBtn.classList.toggle("active", Boolean(state.drawDrawerOpen));
      drawBtn.classList.toggle("has-active", hasCrop || hasDrawings || isCalibrationActive());
      drawBtn.setAttribute("aria-expanded", String(Boolean(state.drawDrawerOpen)));
    }
    const ocBtn = document.getElementById("btnDrawerOnCourt");
    const ocCount = document.getElementById("drawerOnCourtCount");
    const activeCount = Array.isArray(state.activePlayerIds) ? state.activePlayerIds.length : 0;
    if (ocCount) ocCount.textContent = String(activeCount);
    if (ocBtn) {
      ocBtn.classList.toggle("active", Boolean(state.onCourtDrawerOpen));
      ocBtn.classList.toggle("has-active", activeCount > 0);
      ocBtn.setAttribute("aria-expanded", String(Boolean(state.onCourtDrawerOpen)));
    }
  }

  function setDrawDrawerOpen(open) {
    const next = Boolean(open);
    state.drawDrawerOpen = next;
    const bar = document.getElementById("drawToolbar");
    if (bar) {
      bar.classList.toggle("hidden", !next);
      bar.classList.toggle("drawer-open", next);
    }
    if (!next && !isCalibrationActive()) {
      window.DavidCanvas?.setTool?.("select");
    }
    updateDrawerIndicators();
  }

  function setOnCourtDrawerOpen(open) {
    const showBar = Boolean(state.video) && (state.mode === "coach_topic" || state.mode === "full" || state.showAllOverride);
    state.onCourtDrawerOpen = Boolean(open) && showBar;
    state.onCourtCollapsed = !state.onCourtDrawerOpen;
    renderOnCourtBar();
  }

  function getPendingAiClips() {
    return state.clips.filter((c) => c.source === "ai_suggestion" && !c.confirmed);
  }

  function renderTimelineAiToggle() {
    const btn = document.getElementById("btnToggleTimelineAi");
    const lbl = document.getElementById("tlAiToggleLabel");
    const cnt = document.getElementById("tlAiCount");
    if (!btn) return;
    const pendingCount = getPendingAiClips().length;
    btn.classList.toggle("hidden", pendingCount === 0);
    if (cnt) cnt.textContent = String(pendingCount);
    if (lbl) lbl.textContent = state.timelineShowAi ? "KI-Clips" : "KI aus";
    btn.classList.toggle("active", Boolean(state.timelineShowAi));
    btn.classList.toggle("ai-muted", !state.timelineShowAi);
    btn.setAttribute("aria-pressed", String(Boolean(state.timelineShowAi)));
    btn.title = state.timelineShowAi
      ? "Unbestätigte KI-Vorschläge auf der Timeline ausblenden"
      : `${pendingCount} ausgeblendete KI-Vorschläge auf der Timeline anzeigen`;
  }

  function getTimelineClips() {
    if (state.timelineShowAi) return state.clips;
    return state.clips.filter(
      (c) => !(c.source === "ai_suggestion" && !c.confirmed) || c.id === state.selectedClipId
    );
  }

  function syncTimelineData(extra = {}) {
    renderTimelineAiToggle();
    window.DavidTimeline.setData({
      ...extra,
      clipList: getTimelineClips(),
      selectedId: extra.selectedId !== undefined ? extra.selectedId : state.selectedClipId,
    });
  }

  function getSidebarLayout(profile) {
    const inline = new Set(Array.isArray(profile.inlineInMarkTab) ? profile.inlineInMarkTab : []);
    const showShot = Boolean(profile.showShotChart);
    const showOpp = Boolean(profile.showOpponentNotes);
    const showIg = Boolean(profile.showInstagramPanel);
    const panelVisibility = {
      shotChartInMark: showShot && inline.has("shotChart"),
      shotChartInExtras: showShot && !inline.has("shotChart"),
      oppInExtras: showOpp,
      igInMark: showIg && inline.has("instagram"),
      igInExtras: showIg && !inline.has("instagram"),
    };
    const hasExtrasTab = panelVisibility.shotChartInExtras || panelVisibility.oppInExtras || panelVisibility.igInExtras;
    return { inline, panelVisibility, hasExtrasTab };
  }

  function renderLastTaggedBar() {
    const bar = document.getElementById("lastTaggedQuickBar");
    const titleEl = document.getElementById("lastTaggedTitle");
    if (!bar) return;
    const clip = state.lastTaggedClipId ? state.clips.find((c) => c.id === state.lastTaggedClipId) : null;
    if (!clip || state.activeSidebarTab !== "mark") {
      bar.classList.add("hidden");
      return;
    }
    if (titleEl) titleEl.textContent = clip.title || "Szene";
    bar.classList.remove("hidden");
  }

  function syncSidebarPanels(profile = currentProfile()) {
    const { panelVisibility, hasExtrasTab } = getSidebarLayout(profile);
    if (state.activeSidebarTab === "extras" && !hasExtrasTab) {
      state.activeSidebarTab = "mark";
    }
    const tab = state.activeSidebarTab || "mark";

    const markLbl = document.getElementById("sidebarTabMarkLabel");
    if (markLbl) markLbl.textContent = profile.markTabLabel || "⚡ Markieren";
    const extrasLbl = document.getElementById("sidebarTabExtrasLabel");
    if (extrasLbl) extrasLbl.textContent = profile.extrasTabLabel || "🎯 Taktik";
    document.getElementById("tabBtnExtras")?.classList.toggle("hidden", !hasExtrasTab);

    document.querySelectorAll("#sidebarTabs [data-tab]").forEach((btn) => {
      const isAct = btn.dataset.tab === tab;
      btn.classList.toggle("active", isAct);
      btn.setAttribute("aria-selected", String(isAct));
    });

    const showFocus = Boolean(profile.showFocusBanner && !state.showAllOverride);
    document.getElementById("focusPlayerBanner")?.classList.toggle("hidden", !(tab === "mark" && showFocus));
    document.getElementById("panelQuickTag")?.classList.toggle("hidden", tab !== "mark");

    const showShotNow = (tab === "mark" && panelVisibility.shotChartInMark) || (tab === "extras" && panelVisibility.shotChartInExtras);
    const showOppNow = tab === "extras" && panelVisibility.oppInExtras;
    const showIgNow = (tab === "mark" && panelVisibility.igInMark) || (tab === "extras" && panelVisibility.igInExtras);

    document.getElementById("panelShotChart")?.classList.toggle("hidden", !showShotNow);
    document.getElementById("panelOpponentNotes")?.classList.toggle("hidden", !showOppNow);
    document.getElementById("panelInstagram")?.classList.toggle("hidden", !showIgNow);
    document.getElementById("panelClipsList")?.classList.toggle("hidden", tab !== "clips");
    document.getElementById("panelClipEditor")?.classList.toggle("hidden", tab !== "clips");
    document.getElementById("panelStats")?.classList.toggle("hidden", tab !== "stats");

    renderLastTaggedBar();

    if (showIgNow && window.DavidInstagram) {
      window.DavidInstagram.refresh();
    }
  }

  function switchSidebarTab(tab, opts = {}) {
    const p = currentProfile();
    const { hasExtrasTab } = getSidebarLayout(p);
    const allowed = new Set(["mark", "clips", "stats"]);
    if (hasExtrasTab) allowed.add("extras");
    const next = allowed.has(tab) ? tab : "mark";
    state.activeSidebarTab = next;
    syncSidebarPanels(p);
    if (opts.scrollTop !== false) {
      const panelsEl = document.getElementById("sidebarPanels");
      if (panelsEl) panelsEl.scrollTop = 0;
    }
  }

  function renderViewMenu(profile) {
    document.querySelectorAll("#menuView [data-view-group]").forEach((btn) => {
      const key = btn.dataset.viewGroup;
      const field = VIEW_GROUP_MAP[key];
      const active = field ? Boolean(profile[field]) : false;
      btn.classList.toggle("active", active);
      btn.setAttribute("aria-checked", String(active));
      const check = btn.querySelector(".toggle-check");
      if (check) check.textContent = active ? "☑" : "☐";
    });
    const hasViewOverride = state.showAllOverride || Object.keys(state.viewOverrides || {}).length > 0;
    document.getElementById("btnMenuView")?.classList.toggle("active", hasViewOverride);
    document.getElementById("btnToggleAllOptions")?.classList.toggle("active", state.showAllOverride);
    const toggleAllLbl = document.getElementById("toggleAllLabel");
    if (toggleAllLbl) toggleAllLbl.textContent = state.showAllOverride ? "Fokus-Ansicht" : "Alle Optionen";
  }

  function getSelectedClip() {
    return state.clips.find((c) => c.id === state.selectedClipId) || null;
  }

  function getFilteredClips() {
    const fp = document.getElementById("filterPlayerSelect")?.value || "";
    const ft = document.getElementById("filterTagSelect")?.value || "";
    const fr = document.getElementById("filterRatingSelect")?.value || "";
    const fs = document.getElementById("filterSourceSelect")?.value || "";
    const activeProj = window.DavidProjects?.getActiveProject?.();
    const projClipIds = activeProj && state.onlyProjectClips && Array.isArray(activeProj.clip_ids)
      ? new Set(activeProj.clip_ids.map(Number))
      : null;

    return state.clips.filter((c) => {
      if (projClipIds && !projClipIds.has(Number(c.id))) return false;
      if (state.mode === "player_focus" && state.focusPlayerId && !state.showAllOverride && !fp) {
        if (c.player_id !== state.focusPlayerId) return false;
      }
      if (fp && String(c.player_id || "") !== fp) return false;
      if (ft && !(c.tags || []).includes(ft)) return false;
      if (fr && c.rating !== fr) return false;
      if (fs === "manual" && c.source !== "manual") return false;
      if (fs === "ai_unconfirmed" && !(c.source === "ai_suggestion" && !c.confirmed)) return false;
      if (fs === "ai_suggestion" && c.source !== "ai_suggestion") return false;
      return true;
    });
  }

  function renderOpponentMetaPanel() {
    const oppEl = document.getElementById("videoOpponentInput");
    const dateEl = document.getElementById("videoMatchDateInput");
    const notesEl = document.getElementById("videoOpponentNotesInput");
    if (oppEl) oppEl.value = state.video?.opponent || "";
    if (dateEl) dateEl.value = state.video?.match_date || "";
    if (notesEl) notesEl.value = state.video?.opponent_notes || "";
  }

  function renderUnknownBanner() {
    const banner = document.getElementById("unknownPlayersBanner");
    const text = document.getElementById("unknownBannerText");
    if (!banner || !text) return;
    const pending = (state.unknownPlayers || []).filter((u) => u.status === "pending");
    const dismissed = state.video && state.unknownBannerDismissedForVideo === state.video.id;
    if (pending.length === 0 || dismissed) {
      banner.classList.add("hidden");
      return;
    }
    if (pending.length === 1) {
      const u = pending[0];
      text.textContent = `Neuer Spieler erkannt: Trikot #${u.detected_number} (${u.occurrences || 1}× gesehen) – Zuordnen?`;
    } else {
      const nums = pending.slice(0, 3).map((u) => `#${u.detected_number}`).join(", ");
      const more = pending.length > 3 ? ` (+${pending.length - 3})` : "";
      text.textContent = `${pending.length} neue Spieler erkannt (${nums}${more}) – Jetzt zum Kader zuordnen?`;
    }
    banner.classList.remove("hidden");
  }

  async function refreshUnknownPlayers() {
    if (!state.video) {
      state.unknownPlayers = [];
      renderUnknownBanner();
      return [];
    }
    try {
      const list = await window.DavidAPI.listUnknownPlayers(state.video.id, "pending");
      state.unknownPlayers = Array.isArray(list) ? list : [];
    } catch (_e) {
      state.unknownPlayers = [];
    }
    renderUnknownBanner();
    return state.unknownPlayers;
  }

  function applyProfileUI() {
    const p = currentProfile();
    document.getElementById("rolePillIcon").textContent = p.icon;
    document.getElementById("rolePillText").textContent = p.label;

    const hudRole = document.getElementById("hudRoleBadge");
    if (hudRole) {
      hudRole.textContent = `${p.icon} ${p.label}`;
      hudRole.classList.add("hidden");
    }

    const focusPlayer = state.players.find((pl) => pl.id === state.focusPlayerId);
    const hudFocus = document.getElementById("hudFocusBadge");
    if (focusPlayer && (state.mode === "player_focus" || state.mode === "goalkeeper")) {
      const txt = `#${focusPlayer.jersey_number} ${focusPlayer.name}`;
      document.getElementById("focusPlayerLabel").textContent = txt;
      if (hudFocus) {
        hudFocus.textContent = `Fokus: ${txt}`;
        hudFocus.classList.remove("hidden");
      }
    } else {
      hudFocus?.classList.add("hidden");
    }

    document.getElementById("shotChartTitle").textContent = p.shotChartTitle || "Wurfbild (3×3 Tor)";
    document.getElementById("editorPlayWrap")?.classList.toggle("hidden", !p.showPlaySelect);
    document.getElementById("playAssistBox")?.classList.toggle("hidden", !p.showPlaySelect);
    document.getElementById("editorDefenseRow")?.classList.toggle("hidden", !p.showDefenseSelect);
    document.getElementById("filterRowSecondary")?.classList.toggle("hidden", !p.showSecondaryFilters);
    document.getElementById("statsPanelTitle").textContent = p.statsTitle || "Kompakt-Auswertung";

    renderViewMenu(p);
    syncSidebarPanels(p);
    renderOpponentMetaPanel();
    renderOnCourtBar();
    updateDrawerIndicators();
    window.DavidCanvas.applyAllowedTools(p.allowedTools);
    renderQuickTags(p);
    renderStats(p);
    renderClipsList();
  }

  function renderOnCourtBar() {
    const bar = document.getElementById("onCourtBar");
    const pillsEl = document.getElementById("onCourtPills");
    const countEl = document.getElementById("onCourtCountBadge");
    const iconEl = document.getElementById("onCourtToggleIcon");
    const drawerBtn = document.getElementById("btnDrawerOnCourt");
    const drawerCountEl = document.getElementById("drawerOnCourtCount");

    const showBar = Boolean(state.video) && (state.mode === "coach_topic" || state.mode === "full" || state.showAllOverride);
    const activeSet = new Set((state.activePlayerIds || []).map((id) => Number(id)));

    if (drawerBtn) drawerBtn.classList.toggle("hidden", !showBar);
    if (drawerCountEl) drawerCountEl.textContent = String(activeSet.size);
    if (!showBar) state.onCourtDrawerOpen = false;

    const isOpen = showBar && Boolean(state.onCourtDrawerOpen);
    if (bar) {
      bar.classList.toggle("hidden", !isOpen);
      bar.classList.toggle("drawer-open", isOpen);
      bar.classList.toggle("collapsed", !isOpen);
    }
    if (iconEl) iconEl.textContent = isOpen ? "▾" : "▸";
    updateDrawerIndicators();
    if (!bar || !pillsEl || !showBar) return;

    if (countEl) {
      countEl.textContent = _tr(
        `${activeSet.size} auf dem Feld`,
        `${activeSet.size} on court`,
        `${activeSet.size} em campo`,
        `${activeSet.size} em quadra`
      );
    }

    const lineup = state.lineupEntries && state.lineupEntries.length > 0
      ? state.lineupEntries.filter((e) => e.played !== false)
      : (state.players || []).map((p) => ({
          player_id: p.id,
          name: p.name,
          position: p.position,
          effective_jersey_number: p.jersey_number,
        }));

    if (lineup.length === 0) {
      pillsEl.innerHTML = `<span class="small muted">Keine Spieler im Kader – lege Spieler über „Team &amp; Kader“ an.</span>`;
      return;
    }

    pillsEl.innerHTML = lineup
      .map((e) => {
        const pid = Number(e.player_id);
        const onCourt = activeSet.has(pid);
        const num = e.effective_jersey_number ?? e.jersey_number ?? "?";
        const shortName = String(e.name || "").split(" ")[0] || e.name;
        return `<button type="button" class="oncourt-pill ${onCourt ? "on-court" : ""}" data-toggle-stint="${pid}" title="${esc(e.name)} (${esc(e.position || "")}) – klicken für ${onCourt ? "Auswechslung" : "Einwechslung"}">
          <span class="oncourt-dot"></span>
          <span class="mono">#${esc(num)}</span>
          <span>${esc(shortName)}</span>
        </button>`;
      })
      .join("");

    pillsEl.querySelectorAll("[data-toggle-stint]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        if (!state.video) return;
        const pid = Number(btn.dataset.toggleStint);
        const ts = Number(window.DavidPlayer.getCurrentTime() || 0);
        btn.disabled = true;
        try {
          const res = await window.DavidAPI.toggleStint(state.video.id, {
            player_id: pid,
            timestamp: ts,
          });
          state.activePlayerIds = Array.isArray(res.active_player_ids) ? res.active_player_ids : [];
          if (res.stint) {
            const idx = state.stints.findIndex((s) => s.id === res.stint.id);
            if (idx >= 0) state.stints[idx] = res.stint;
            else state.stints.push(res.stint);
          }
          renderOnCourtBar();
          const info = lineup.find((x) => Number(x.player_id) === pid);
          const pLabel = info ? `#${info.effective_jersey_number ?? info.jersey_number} ${info.name}` : `Spieler ${pid}`;
          const clock = window.DavidPlayer.formatClock(ts);
          toast(
            res.action === "opened"
              ? `${pLabel} eingewechselt (${clock})`
              : `${pLabel} ausgewechselt (${clock})`,
            res.action === "opened" ? "success" : ""
          );
        } catch (err) {
          toast(err.message || "Wechsel konnte nicht gespeichert werden.", "error");
          btn.disabled = false;
        }
      });
    });
  }

  async function refreshLineupAndStints() {
    if (!state.video) {
      state.lineupEntries = [];
      state.stints = [];
      state.activePlayerIds = [];
      renderOnCourtBar();
      return;
    }
    const [lineupRes, stintsRes] = await Promise.all([
      window.DavidAPI.getVideoLineup(state.video.id).catch(() => ({ entries: [] })),
      window.DavidAPI.listStints(state.video.id).catch(() => ({ stints: [], active_player_ids: [] })),
    ]);
    state.lineupEntries = Array.isArray(lineupRes?.entries) ? lineupRes.entries : [];
    state.stints = Array.isArray(stintsRes?.stints) ? stintsRes.stints : [];
    state.activePlayerIds = Array.isArray(stintsRes?.active_player_ids) ? stintsRes.active_player_ids : [];
    renderOnCourtBar();
  }

  function renderQuickTags(profile) {
    const grid = document.getElementById("quickTagsGrid");
    if (!grid) return;

    const rankMap = new Map();
    (state.tagSuggestions || []).forEach((s, idx) => rankMap.set(s.entity_key, idx));
    const ordered = [...profile.tags].sort((a, b) => {
      const ra = rankMap.has(a) ? rankMap.get(a) : 999;
      const rb = rankMap.has(b) ? rankMap.get(b) : 999;
      return ra - rb;
    });

    grid.innerHTML = ordered.slice(0, 9).map((key, i) => {
      const meta = window.DavidProfiles.getTagMeta(key);
      return `<button class="tag-btn" data-quick-tag="${esc(key)}" title="Taste ${i + 1}: -${meta.pre}s / +${meta.post}s">
        <span>${esc(meta.label)}</span>
        <span class="tag-key">${i + 1}</span>
      </button>`;
    }).join("");

    grid.querySelectorAll("[data-quick-tag]").forEach((btn) => {
      btn.addEventListener("click", () => quickTagClip(btn.dataset.quickTag, btn));
    });
  }

  function renderDropdowns() {
    const prevClipP = document.getElementById("clipPlayerSelect")?.value || "";
    const prevClipPlay = document.getElementById("clipPlaySelect")?.value || "";

    const playerOpts = `<option value="">${esc(_tr("— Kein Spieler —", "— No player —", "— Sem jogador —", "— Sem jogador —"))}</option>` +
      state.players.map((p) => {
        const pos = window.DavidI18n?.posAbbr ? window.DavidI18n.posAbbr(p.position) : p.position;
        return `<option value="${p.id}">#${esc(p.jersey_number)} ${esc(p.name)} (${esc(pos)})</option>`;
      }).join("");

    const curOpp = String(state.video?.opponent || "").trim().toLowerCase();
    const isOppFocus = state.mode === "coach_topic" && state.topic === "gegner";
    const ownPlays = state.plays.filter((pl) => (pl.side || "own") !== "opponent");
    const oppPlays = state.plays.filter((pl) => (pl.side || "own") === "opponent");
    const oppMatched = curOpp
      ? oppPlays.filter((pl) => String(pl.opponent_name || "").trim().toLowerCase() === curOpp)
      : [];
    const oppOther = curOpp
      ? oppPlays.filter((pl) => String(pl.opponent_name || "").trim().toLowerCase() !== curOpp)
      : oppPlays;

    const fmtPlayOpt = (pl) => {
      const m = Number(pl.learned_samples || 0) > 0 ? ` 🧠` : "";
      const oppTag = (pl.side === "opponent" && pl.opponent_name) ? ` (${pl.opponent_name})` : "";
      return `<option value="${pl.id}">${esc(pl.name)}${esc(oppTag)}${m}</option>`;
    };
    let playOpts = `<option value="">${esc(_tr("— Kein Spielzug —", "— No play —", "— Sem jogada —", "— Sem jogada —"))}</option>`;
    const oppGroupLbl = _tr("🎯 Gegner-Playbook", "🎯 Opponent playbook", "🎯 Playbook do adversário", "🎯 Playbook do adversário");
    const ownGroupLbl = _tr("🏠 Eigene Spielzüge", "🏠 Own plays", "🏠 Jogadas próprias", "🏠 Jogadas próprias");
    if (isOppFocus) {
      if (oppMatched.length) {
        playOpts += `<optgroup label="${esc(oppGroupLbl)} (${esc(state.video.opponent)})">${oppMatched.map(fmtPlayOpt).join("")}</optgroup>`;
      }
      if (oppOther.length) {
        playOpts += `<optgroup label="${esc(oppGroupLbl)}">${oppOther.map(fmtPlayOpt).join("")}</optgroup>`;
      }
      if (ownPlays.length) {
        playOpts += `<optgroup label="${esc(ownGroupLbl)}">${ownPlays.map(fmtPlayOpt).join("")}</optgroup>`;
      }
    } else {
      if (ownPlays.length) {
        playOpts += `<optgroup label="${esc(ownGroupLbl)}">${ownPlays.map(fmtPlayOpt).join("")}</optgroup>`;
      }
      if (oppPlays.length) {
        playOpts += `<optgroup label="${esc(oppGroupLbl)}">${oppPlays.map(fmtPlayOpt).join("")}</optgroup>`;
      }
    }

    const clipPlayerSel = document.getElementById("clipPlayerSelect");
    const clipPlaySel = document.getElementById("clipPlaySelect");
    if (clipPlayerSel) {
      clipPlayerSel.innerHTML = playerOpts;
      if (prevClipP && state.players.some((p) => String(p.id) === prevClipP)) clipPlayerSel.value = prevClipP;
    }
    if (clipPlaySel) {
      clipPlaySel.innerHTML = playOpts;
      if (prevClipPlay && state.plays.some((pl) => String(pl.id) === prevClipPlay)) clipPlaySel.value = prevClipPlay;
    }

    const filterPlayer = document.getElementById("filterPlayerSelect");
    const prevFP = filterPlayer.value;
    filterPlayer.innerHTML = `<option value="">${esc(_tr("Alle Spieler", "All players", "Todos os jogadores", "Todos os jogadores"))}</option>` +
      state.players.map((p) => `<option value="${p.id}">#${esc(p.jersey_number)} ${esc(p.name)}</option>`).join("");
    filterPlayer.value = prevFP;

    const tagsSet = new Set();
    state.clips.forEach((c) => (c.tags || []).forEach((t) => tagsSet.add(t)));
    const filterTag = document.getElementById("filterTagSelect");
    const prevFT = filterTag.value;
    filterTag.innerHTML = `<option value="">${esc(_tr("Alle Tags", "All tags", "Todas as etiquetas", "Todas as etiquetas"))}</option>` +
      [...tagsSet].map((t) => `<option value="${esc(t)}">${esc(window.DavidProfiles.getTagMeta(t).label)}</option>`).join("");
    filterTag.value = prevFT;
  }

  function renderClipEditor() {
    const c = getSelectedClip();
    const titleEl = document.getElementById("clipEditorTitle");
    const metaEl = document.getElementById("clipEditorMeta");
    const confirmBtn = document.getElementById("btnConfirmAiClip");

    if (!c) {
      titleEl.textContent = _tr("Kein Clip gewählt", "No clip selected", "Nenhum clipe selecionado", "Nenhum clipe selecionado");
      metaEl.textContent = "";
      document.getElementById("clipTitleInput").value = "";
      document.getElementById("clipNotesInput").value = "";
      document.getElementById("clipPlayerSelect").value = "";
      document.getElementById("clipPlaySelect").value = "";
      document.getElementById("clipDefenseSelect").value = "";
      document.querySelectorAll("#clipRatingGroup button").forEach((b) => { b.className = "sm"; });
      confirmBtn?.classList.add("hidden");
      window.DavidShotChart.setSelection(null, "", "");
      updateCropButtons(null);
      return;
    }

    titleEl.textContent = c.source === "ai_suggestion" && !c.confirmed
      ? _tr("KI-Vorschlag prüfen", "Review AI suggestion", "Rever sugestão de IA", "Revisar sugestão de IA")
      : _t("clips.active_clip", "Aktiver Clip");
    metaEl.textContent = `${window.DavidPlayer.formatClock(c.start_time)}–${window.DavidPlayer.formatClock(c.end_time)}`;
    document.getElementById("clipTitleInput").value = c.title || "";
    document.getElementById("clipPlayerSelect").value = c.player_id ? String(c.player_id) : "";
    document.getElementById("clipPlaySelect").value = c.play_id ? String(c.play_id) : "";
    document.getElementById("clipDefenseSelect").value = c.defense_system || "";
    document.getElementById("clipNotesInput").value = c.notes || "";

    document.querySelectorAll("#clipRatingGroup button").forEach((b) => {
      b.className = "sm";
      if (b.dataset.rating === (c.rating || "neutral")) {
        b.classList.add(`active-${c.rating || "neutral"}`);
      }
    });

    confirmBtn?.classList.toggle("hidden", !(c.source === "ai_suggestion" && !c.confirmed));
    window.DavidShotChart.setSelection(c.shot_zone, c.shot_origin, c.shot_outcome);
    updateCropButtons(c);
    const sugBox = document.getElementById("playSuggestionsBox");
    if (sugBox && (!state.lastPlaySuggestWindow || state.lastPlaySuggestWindow.clip_id !== c.id)) {
      sugBox.classList.add("hidden");
      sugBox.innerHTML = "";
    }
  }

  function resolvePlaySearchSide() {
    if (state.playScopeMode && state.playScopeMode !== "auto") return state.playScopeMode;
    if (state.mode === "coach_topic" && state.topic === "gegner") return "opponent";
    if (state.mode === "full" && state.video?.opponent) return "all";
    return "own";
  }

  async function runPlaySuggestion(mode = "setup") {
    if (!state.video) {
      toast("Bitte zuerst ein Video laden.", "error");
      return;
    }
    const box = document.getElementById("playSuggestionsBox");
    const btn = document.getElementById(mode === "setup" ? "btnDetectPlaySetup" : "btnDetectPlayFull");
    if (!box) return;
    const c = getSelectedClip();
    const curT = Number(window.DavidPlayer.getCurrentTime() || 0);
    const side = resolvePlaySearchSide();
    const defense_system = document.getElementById("clipDefenseSelect")?.value || c?.defense_system || "";

    const payload = {
      mode,
      side,
      opponent_name: state.video.opponent || "",
      defense_system,
      top_k: 3,
    };
    if (c) {
      payload.clip_id = c.id;
      if (mode === "setup") {
        payload.start_time = c.start_time;
        payload.end_time = Math.min(c.end_time, c.start_time + 4.2);
      } else {
        payload.start_time = c.start_time;
        payload.end_time = c.end_time;
      }
    } else {
      payload.current_time = curT;
    }

    if (btn) btn.disabled = true;
    box.classList.remove("hidden");
    box.innerHTML = `<div class="small muted">⏳ Analysiere ${mode === "setup" ? "Vorbereitung / Umbau" : "gesamten Spielzug"} (ohne KI)…</div>`;

    try {
      const res = await window.DavidAPI.suggestPlay(state.video.id, payload);
      state.lastPlaySuggestWindow = {
        mode: res.mode,
        start_time: res.window.start_time,
        end_time: res.window.end_time,
        clip_id: c ? c.id : null,
        defense_system,
        opponent_name: state.video.opponent || "",
      };
      renderPlaySuggestions(res);
    } catch (err) {
      box.innerHTML = `<div class="small" style="color:#fca5a5">${esc(err.message || "Erkennung fehlgeschlagen.")}</div>`;
    } finally {
      if (btn) btn.disabled = false;
    }
  }

  function renderPlaySuggestions(res) {
    const box = document.getElementById("playSuggestionsBox");
    if (!box) return;
    const sugs = res.suggestions || [];
    const headerTxt = res.mode === "setup"
      ? `Vorbereitungs-Check (${window.DavidPlayer.formatClock(res.window.start_time)}–${window.DavidPlayer.formatClock(res.window.end_time)})`
      : `Spielzug-Analyse (${window.DavidPlayer.formatClock(res.window.start_time)}–${window.DavidPlayer.formatClock(res.window.end_time)})`;

    if (sugs.length === 0) {
      box.innerHTML = `
        <div class="small muted">
          <strong>${esc(headerTxt)}</strong><br>
          ${res.learned_play_count === 0
            ? "Noch keine Spielzug-Muster gelernt. Weise zuerst 1–2 Clips einem Spielzug zu (auch im Gegner-Playbook)."
            : "Kein passendes Muster gefunden."}
          ${res.auto_window_cue ? `<div class="play-auto-cue" style="margin-top:4px">Beobachtet: ${esc(res.auto_window_cue)}</div>` : ""}
        </div>
      `;
      return;
    }

    const cards = sugs.map((s) => {
      const high = s.confidence_pct >= 72 ? "high" : "";
      const cueTxt = s.setup_cue || s.auto_cue || "";
      const factorsHtml = (s.matched_factors || []).map((f) => `<span class="play-factor-chip">${esc(f)}</span>`).join("");
      return `
        <div class="play-suggest-card" data-sug-card="${s.play_id}">
          <div class="play-suggest-head">
            <div style="min-width:0">
              <strong>${esc(s.name)}</strong>
              ${s.side === "opponent" ? `<span class="play-opp-chip">Gegner</span>` : ""}
            </div>
            <span class="play-match-pct ${high}">${s.confidence_pct}%</span>
          </div>
          ${cueTxt ? `<div class="play-cue-box">⚡ <strong>Vorbereitung:</strong> ${esc(s.setup_cue || s.auto_cue)}${s.setup_cue && s.auto_cue ? `<div class="small muted" style="color:#bfdbfe;margin-top:2px">Muster: ${esc(s.auto_cue)}</div>` : ""}</div>` : ""}
          <div class="play-factor-row">${factorsHtml}</div>
          <div class="row" style="gap:4px;margin-top:2px">
            <button type="button" class="sm success" style="flex:1" data-accept-play="${s.play_id}">✓ Übernehmen (Lernen)</button>
            <button type="button" class="sm danger" data-reject-play="${s.play_id}" title="Falscher Vorschlag – DAVID merkt sich diese Abwandlung">✕ Falsch</button>
          </div>
        </div>
      `;
    }).join("");

    const comp = res.compensation_info || {};
    const compChips = [];
    if (comp.calibrated) compChips.push(`<span class="play-comp-chip">📐 4-Punkt-Feld</span>`);
    if (comp.has_active_crop) compChips.push(`<span class="play-comp-chip">✂ Ränder weg</span>`);
    if (comp.shake_compensated) {
      compChips.push(`<span class="play-comp-chip">📷 Wackel-Ausgleich${comp.avg_shake > 1.2 ? ` (${comp.avg_shake})` : ""}</span>`);
    }
    if (comp.light_normalized) compChips.push(`<span class="play-comp-chip">💡 Licht-Ausgleich</span>`);
    const compBar = compChips.length ? `<div class="play-comp-bar">${compChips.join("")}</div>` : "";

    box.innerHTML = `<div class="small muted" style="display:flex;justify-content:space-between"><span>${esc(headerTxt)}</span><span>${res.total_signatures || 0} Muster</span></div>${compBar}${cards}`;

    box.querySelectorAll("[data-accept-play]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const pid = Number(btn.dataset.acceptPlay);
        const win = state.lastPlaySuggestWindow;
        if (!win || !state.video) return;
        btn.disabled = true;
        try {
          await window.DavidAPI.playFeedback({
            video_id: state.video.id,
            start_time: win.start_time,
            end_time: win.end_time,
            suggested_play_id: pid,
            accepted: true,
            phase: win.mode,
            defense_system: win.defense_system,
            clip_id: win.clip_id,
            opponent_name: win.opponent_name,
            apply_to_clip: Boolean(win.clip_id),
          });
          const sel = document.getElementById("clipPlaySelect");
          if (sel) sel.value = String(pid);
          const c = getSelectedClip();
          if (c && win.clip_id === c.id) {
            c.play_id = pid;
            const pl = state.plays.find((x) => x.id === pid);
            if (pl) c.play_name = pl.name;
            renderClipsList();
          }
          await loadTeamEntities(state.teamId);
          toast("Spielzug übernommen & Muster dazugelernt! 🧠", "success");
          btn.closest("[data-sug-card]")?.classList.add("accepted");
          box.classList.add("hidden");
        } catch (err) {
          toast(err.message || "Übernahme fehlgeschlagen.", "error");
          btn.disabled = false;
        }
      });
    });

    box.querySelectorAll("[data-reject-play]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const pid = Number(btn.dataset.rejectPlay);
        const win = state.lastPlaySuggestWindow;
        if (!win || !state.video) return;
        btn.disabled = true;
        const selectedOther = Number(document.getElementById("clipPlaySelect")?.value || 0);
        const actualPlayId = selectedOther && selectedOther !== pid ? selectedOther : null;
        try {
          await window.DavidAPI.playFeedback({
            video_id: state.video.id,
            start_time: win.start_time,
            end_time: win.end_time,
            suggested_play_id: pid,
            accepted: false,
            actual_play_id: actualPlayId,
            phase: win.mode,
            defense_system: win.defense_system,
            clip_id: win.clip_id,
            opponent_name: win.opponent_name,
          });
          const card = btn.closest("[data-sug-card]");
          if (card) {
            card.classList.add("rejected");
            card.innerHTML = `<div class="small muted">✓ Vermerkt – DAVID merkt sich diese Abwandlung für künftige Erkennungen.</div>`;
          }
          toast("Feedback gespeichert – DAVID lernt aus der Verwechslung! 🧠", "success");
        } catch (err) {
          toast(err.message || "Feedback konnte nicht gespeichert werden.", "error");
          btn.disabled = false;
        }
      });
    });
  }

  function updateCropButtons(clip) {
    const hasZoom = (window.DavidPlayer?.getZoom?.() || 1.0) > 1.02;
    const hasCrop = Boolean(clip && clip.crop && Number(clip.crop.w) >= 0.08 && Number(clip.crop.h) >= 0.08);
    document.getElementById("btnZoomToCrop")?.classList.toggle("hidden", !hasZoom);
    document.getElementById("btnClearCrop")?.classList.toggle("hidden", !hasCrop);
    window.DavidCanvas?.setActiveCrop?.(hasCrop ? clip.crop : null);
    updateDrawerIndicators();
  }

  async function saveCropToActiveClip(cropObj) {
    const c = getSelectedClip();
    if (!c) {
      if (!cropObj) return;
      if (!state.video) {
        toast("Kein Video geladen.", "error");
        return;
      }
      toast("Bitte zuerst einen Clip auswählen (oder mit C / 1–9 anlegen), um den Fokus-Ausschnitt zu speichern.", "error");
      return;
    }
    const updated = await window.DavidAPI.updateClip(c.id, { crop: cropObj });
    const idx = state.clips.findIndex((x) => x.id === updated.id);
    if (idx >= 0) state.clips[idx] = updated;
    updateCropButtons(updated);
    window.DavidInstagram?.renderPreview?.();
    toast(cropObj ? "✂ Fokus-Ausschnitt am Clip gespeichert!" : "Fokus-Ausschnitt entfernt.", "success");
  }

  function renderClipsList() {
    const listEl = document.getElementById("clipsList");
    const filtered = getFilteredClips();
    document.getElementById("clipsCount").textContent = String(filtered.length);

    const pendingAi = getPendingAiClips().length;
    document.getElementById("aiPendingBadge").textContent = pendingAi > 0 ? `⚡ ${pendingAi} offen` : "";
    const tabBadge = document.getElementById("sidebarClipsTabBadge");
    if (tabBadge) {
      tabBadge.textContent = pendingAi > 0 ? `${state.clips.length} ⚡` : String(state.clips.length);
      tabBadge.title = pendingAi > 0
        ? `${state.clips.length} Clips (${pendingAi} unbestätigte KI-Vorschläge)`
        : `${state.clips.length} Clips`;
      tabBadge.classList.toggle("has-ai", pendingAi > 0);
    }
    renderTimelineAiToggle();

    if (filtered.length === 0) {
      listEl.innerHTML = `<div class="small muted" style="padding:8px">Keine Clips für diesen Filter. Nutze Tasten 1–9 oder „+ Clip“.</div>`;
      return;
    }

    listEl.innerHTML = filtered.map((c) => {
      const cls = ["clip-item"];
      if (c.rating === "good") cls.push("good");
      else if (c.rating === "improve") cls.push("improve");
      if (c.source === "ai_suggestion" && !c.confirmed) cls.push("ai-unconfirmed");
      if (c.id === state.selectedClipId) cls.push("selected");
      const timeStr = `${window.DavidPlayer.formatClock(c.start_time)}–${window.DavidPlayer.formatClock(c.end_time)}`;
      const pText = c.player_name ? `#${c.jersey_number} ${c.player_name}` : "";
      const tagChips = (c.tags || []).map((t) => `<span class="chip">${esc(window.DavidProfiles.getTagMeta(t).label)}</span>`).join("");
      const aiChip = c.source === "ai_suggestion" && !c.confirmed ? `<span class="chip ai">KI prüfen (${Math.round((c.ai_confidence || 0) * 100)}%)</span>` : "";
      return `
        <div class="${cls.join(" ")}" data-clip-id="${c.id}">
          <div class="clip-item-top">
            <strong style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(c.title || "Szene")}</strong>
            <span class="mono small muted">${timeStr}</span>
          </div>
          <div class="clip-tags">${pText ? `<span class="chip">${esc(pText)}</span>` : ""}${tagChips}${aiChip}</div>
        </div>
      `;
    }).join("");

    listEl.querySelectorAll("[data-clip-id]").forEach((el) => {
      el.addEventListener("click", () => {
        const found = state.clips.find((x) => x.id === Number(el.dataset.clipId));
        if (found) selectClip(found, true, { switchToClipsTab: true });
      });
    });
  }

  function renderStats(profile) {
    const box = document.getElementById("statsContent");
    if (!box) return;
    const clips = state.clips;

    if (profile.statsMode === "goalkeeper") {
      const saves = clips.filter((c) => c.shot_outcome === "save" || (c.tags || []).includes("parade")).length;
      const goals = clips.filter((c) => c.shot_outcome === "goal" || (c.tags || []).includes("gegentor")).length;
      const total = saves + goals;
      const pct = total > 0 ? Math.round((saves / total) * 100) : 0;
      const sevenM = clips.filter((c) => (c.tags || []).includes("siebenmeter")).length;
      box.innerHTML = `
        <div class="stat-box"><div class="stat-val" style="color:#4ade80">${pct}%</div><div class="stat-lbl">${esc(_tr("Fangquote", "Save %", "Eficácia GR", "Defesas %"))}</div></div>
        <div class="stat-box"><div class="stat-val">${saves} / ${total}</div><div class="stat-lbl">${esc(_tr("Paraden / Würfe", "Saves / Shots", "Defesas / Remates", "Defesas / Arrem."))}</div></div>
        <div class="stat-box"><div class="stat-val" style="color:#f87171">${goals}</div><div class="stat-lbl">${esc(_tr("Gegentore", "Goals against", "Golos sofridos", "Gols sofridos"))}</div></div>
        <div class="stat-box"><div class="stat-val">${sevenM}</div><div class="stat-lbl">${esc(_tr("7-Meter Szenen", "7m penalties", "Lances de 7m", "Lances de 7m"))}</div></div>
      `;
      return;
    }

    if (profile.statsMode === "opponent") {
      const countTag = (k) => clips.filter((c) => (c.tags || []).includes(k)).length;
      const oppPlays = countTag("gegner_spielzug");
      const keyPlayers = countTag("schluesselspieler");
      const shotTend = countTag("wurftendenz");
      const weaknesses = clips.filter((c) =>
        (c.tags || []).some((t) => ["abwehr_schwaeche", "tw_schwaeche", "rueckzug_schwaeche"].includes(t))
      ).length;
      box.innerHTML = `
        <div class="stat-box"><div class="stat-val" style="color:#60a5fa">${oppPlays}</div><div class="stat-lbl">${esc(_tr("Gegner-Spielzüge", "Opponent plays", "Jogadas adversárias", "Jogadas adversárias"))}</div></div>
        <div class="stat-box"><div class="stat-val" style="color:#fbbf24">${keyPlayers}</div><div class="stat-lbl">${esc(_tr("Schlüsselspieler", "Key players", "Jogadores-chave", "Jogadores-chave"))}</div></div>
        <div class="stat-box"><div class="stat-val">${shotTend}</div><div class="stat-lbl">${esc(_tr("Wurftendenzen", "Shot tendencies", "Tendências de remate", "Tendências de arrem."))}</div></div>
        <div class="stat-box"><div class="stat-val" style="color:#4ade80">${weaknesses}</div><div class="stat-lbl">${esc(_tr("Erkannte Schwächen", "Weaknesses found", "Fraquezas detetadas", "Fraquezas detectadas"))}</div></div>
      `;
      return;
    }

    if (profile.statsMode === "instagram") {
      const fClips = getFilteredClips();
      const totalDur = Math.round(fClips.reduce((acc, c) => acc + Math.max(0.3, c.end_time - c.start_time), 0));
      const cropped = fClips.filter((c) => c.crop && Number(c.crop.w) >= 0.08).length;
      const durColor = totalDur <= 60 ? "#4ade80" : (totalDur <= 90 ? "#fbbf24" : "#f87171");
      box.innerHTML = `
        <div class="stat-box"><div class="stat-val">${fClips.length}</div><div class="stat-lbl">${esc(_tr("Reel-Clips", "Reel clips", "Clipes do Reel", "Clipes do Reel"))}</div></div>
        <div class="stat-box"><div class="stat-val" style="color:${durColor}">${totalDur}s</div><div class="stat-lbl">${esc(_tr("Gesamtdauer", "Total duration", "Duração total", "Duração total"))}</div></div>
        <div class="stat-box"><div class="stat-val" style="color:#67e8f9">${cropped}</div><div class="stat-lbl">${esc(_tr("Mit Fokus-Crop", "With focus crop", "Com recorte foco", "Com recorte foco"))}</div></div>
        <div class="stat-box"><div class="stat-val">${fClips.filter((c) => (c.tags || []).includes("tor") || (c.tags || []).includes("traumtor")).length}</div><div class="stat-lbl">${esc(_tr("Tore / Highlights", "Goals / Highlights", "Golos / Destaques", "Gols / Destaques"))}</div></div>
      `;
      if (window.DavidInstagram) window.DavidInstagram.updateDurationBadge();
      return;
    }

    if (profile.statsMode === "player") {
      const pClips = state.focusPlayerId ? clips.filter((c) => c.player_id === state.focusPlayerId) : clips;
      const good = pClips.filter((c) => c.rating === "good").length;
      const totalDur = pClips.reduce((acc, c) => acc + Math.max(0, c.end_time - c.start_time), 0);
      box.innerHTML = `
        <div class="stat-box"><div class="stat-val">${pClips.length}</div><div class="stat-lbl">${esc(_tr("Szenen gesamt", "Total scenes", "Total de lances", "Total de lances"))}</div></div>
        <div class="stat-box"><div class="stat-val" style="color:#4ade80">${good}</div><div class="stat-lbl">${esc(_tr("Starke Aktionen", "Strong plays", "Boas ações", "Boas ações"))}</div></div>
        <div class="stat-box"><div class="stat-val">${window.DavidPlayer.formatClock(totalDur)}</div><div class="stat-lbl">${esc(_tr("Highlight-Dauer", "Highlight duration", "Duração destaques", "Duração destaques"))}</div></div>
        <div class="stat-box"><div class="stat-val">${pClips.filter((c) => (c.tags || []).includes("tor")).length}</div><div class="stat-lbl">${esc(_tr("Tore", "Goals", "Golos", "Gols"))}</div></div>
      `;
      return;
    }

    const total = clips.length;
    const good = clips.filter((c) => c.rating === "good").length;
    const improve = clips.filter((c) => c.rating === "improve").length;
    const playClips = clips.filter((c) => c.play_id).length;
    box.innerHTML = `
      <div class="stat-box"><div class="stat-val">${total}</div><div class="stat-lbl">${esc(_tr("Clips gesamt", "Total clips", "Total de clipes", "Total de clipes"))}</div></div>
      <div class="stat-box"><div class="stat-val" style="color:#4ade80">${good}</div><div class="stat-lbl">${esc(_tr("Stark", "Strong", "Bom", "Bom"))}</div></div>
      <div class="stat-box"><div class="stat-val" style="color:#f87171">${improve}</div><div class="stat-lbl">${esc(_tr("Verbessern", "Improve", "Melhorar", "Melhorar"))}</div></div>
      <div class="stat-box"><div class="stat-val">${playClips}</div><div class="stat-lbl">${esc(_tr("Mit Spielzug", "With play", "Com jogada", "Com jogada"))}</div></div>
    `;
  }

  function updateAutoSpotlightBtn() {
    const btn = document.getElementById("btnAutoSpotlight");
    if (!btn) return;
    btn.classList.toggle("hidden", state.tracks.length === 0);
  }

  function selectClip(clip, seekToStart = false, options = {}) {
    state.selectedClipId = clip ? clip.id : null;
    window.DavidCanvas.setActiveClipId(state.selectedClipId);
    if (options.switchToClipsTab && clip) {
      switchSidebarTab("clips", { scrollTop: false });
    }
    renderClipEditor();
    renderClipsList();
    syncTimelineData({ selectedId: state.selectedClipId });
    if (state.selectedClipId) {
      const el = document.querySelector(`#clipsList .clip-item[data-clip-id="${state.selectedClipId}"]`);
      el?.scrollIntoView({ block: "nearest" });
    }
    if (seekToStart && clip) {
      window.DavidPlayer.seek(clip.start_time);
    }
  }

  async function refreshVideoData() {
    if (!state.video) return;
    const [clips, drawings, markers, tracks] = await Promise.all([
      window.DavidAPI.listClips(state.video.id),
      window.DavidAPI.listDrawings(state.video.id),
      window.DavidAPI.listMarkers(state.video.id),
      window.DavidAPI.listTracks(state.video.id),
    ]);
    state.clips = clips;
    state.drawings = drawings;
    state.markers = markers;
    state.tracks = tracks;
    if (state.selectedClipId && !clips.some((c) => c.id === state.selectedClipId)) {
      state.selectedClipId = null;
    }
    if (state.lastTaggedClipId && !clips.some((c) => c.id === state.lastTaggedClipId)) {
      state.lastTaggedClipId = null;
    }
    window.DavidCanvas.setDrawings(drawings);
    window.DavidShotChart.setClips(clips);
    syncTimelineData({
      dur: Number(state.video.duration || 0),
      markerList: markers,
      selectedId: state.selectedClipId,
    });
    renderDropdowns();
    renderClipEditor();
    renderClipsList();
    renderLastTaggedBar();
    renderStats(currentProfile());
    updateAutoSpotlightBtn();
    updateDrawerIndicators();
    await Promise.all([
      refreshUnknownPlayers(),
      refreshLineupAndStints(),
    ]);
  }

  async function loadTeamEntities(teamId) {
    state.teamId = teamId;
    state.teams = await window.DavidAPI.listTeams();
    if (teamId) {
      const [players, plays] = await Promise.all([
        window.DavidAPI.listPlayers(teamId),
        window.DavidAPI.listPlays(teamId),
      ]);
      state.players = players;
      state.plays = plays;
    } else {
      state.players = [];
      state.plays = [];
    }
    renderDropdowns();
  }

  async function quickTagClip(tagKey, btn = null) {
    if (!state.video) {
      toast("Kein Video geladen.", "error");
      return;
    }
    if (btn) btn.disabled = true;
    try {
      const meta = window.DavidProfiles.getTagMeta(tagKey);
      const nowT = window.DavidPlayer.getCurrentTime();
      const dur = Number(state.video.duration || 0);
      const startT = Math.max(0, nowT - meta.pre);
      const endT = Math.min(dur > 0 ? dur : nowT + meta.post, nowT + meta.post);

      const playerId = state.mode === "player_focus"
        ? state.focusPlayerId
        : (state.mode === "goalkeeper" && state.focusPlayerId ? state.focusPlayerId : null);

      let outcome = "";
      if (tagKey === "parade") outcome = "save";
      else if (tagKey === "gegentor") outcome = "goal";

      const goodTags = ["tor", "parade", "assist", "gute_aktion", "abwehr_stark", "ballgewinn"];
      const improveTags = ["gegentor", "fehlwurf", "tech_fehler", "lernmoment", "abwehr_schwaeche", "tw_schwaeche", "rueckzug_schwaeche"];
      const rating = goodTags.includes(tagKey) ? "good" : (improveTags.includes(tagKey) ? "improve" : "neutral");

      const created = await window.DavidAPI.createClip(state.video.id, {
        start_time: startT,
        end_time: endT,
        title: meta.label,
        player_id: playerId,
        tags: [tagKey],
        shot_outcome: outcome,
        rating,
        mode: state.mode,
      });
      if (created?.id) await window.DavidProjects?.attachClip?.(created.id);
      state.clips.push(created);
      state.lastTaggedClipId = created.id;
      selectClip(created, false);
      renderLastTaggedBar();
      syncTimelineData({ selectedId: created.id });
      window.DavidShotChart.setClips(state.clips);
      renderStats(currentProfile());
      toast(`Clip erstellt: ${meta.label}`, "success");
    } catch (err) {
      toast(err.message || "Clip konnte nicht erstellt werden.", "error");
    } finally {
      if (btn) btn.disabled = false;
    }
  }

  async function createClipFromRange() {
    if (!state.video) {
      toast("Kein Video geladen.", "error");
      return;
    }
    const btn = document.getElementById("btnCreateClipRange");
    if (btn) btn.disabled = true;
    try {
      const nowT = window.DavidPlayer.getCurrentTime();
      const dur = Number(state.video.duration || 0);
      const startT = state.inPoint !== null ? state.inPoint : Math.max(0, nowT - 5.0);
      const endT = state.outPoint !== null ? state.outPoint : Math.min(dur > 0 ? dur : nowT + 3.0, nowT + 3.0);
      const s = Math.min(startT, endT);
      const e = Math.max(s + 0.5, Math.max(startT, endT));

      const created = await window.DavidAPI.createClip(state.video.id, {
        start_time: s,
        end_time: e,
        title: "Neue Szene",
        player_id: state.focusPlayerId || null,
        tags: ["szene"],
        mode: state.mode,
      });
      if (created?.id) await window.DavidProjects?.attachClip?.(created.id);
      state.inPoint = null;
      state.outPoint = null;
      document.getElementById("inOutStatus").textContent = "In: — | Out: —";
      state.clips.push(created);
      selectClip(created, false);
      syncTimelineData({ selectedId: created.id });
      toast("Clip gespeichert!", "success");
    } catch (err) {
      toast(err.message || "Clip konnte nicht erstellt werden.", "error");
    } finally {
      if (btn) btn.disabled = false;
    }
  }

  async function enterWorkspace(cfg) {
    try {
      state.mode = cfg.mode || "full";
      state.topic = cfg.topic || "spielzuege";
      state.focusPlayerId = cfg.focusPlayerId || null;
      state.showAllOverride = false;
      state.viewOverrides = {};
      state.drawDrawerOpen = false;
      state.onCourtDrawerOpen = false;
      state.onCourtCollapsed = true;
      state.lastTaggedClipId = null;
      state.unknownBannerDismissedForVideo = null;
      state.inPoint = null;
      state.outPoint = null;
      const inOutEl = document.getElementById("inOutStatus");
      if (inOutEl) inOutEl.textContent = "In: — | Out: —";
      ["filterPlayerSelect", "filterTagSelect", "filterRatingSelect", "filterSourceSelect"].forEach((id) => {
        const el = document.getElementById(id);
        if (el) el.value = "";
      });
      window.DavidModals.resetPolls();
      window.DavidPlayer.resetLoop();
      window.DavidCanvas.resetSelection();
      window.DavidCanvas.setActiveClipId(null);

      await window.DavidAPI.savePreferences({
        last_mode: state.mode,
        last_topic: state.topic,
        last_team_id: cfg.teamId,
        last_focus_player_id: state.focusPlayerId,
        last_video_id: cfg.videoId,
      });

      await loadTeamEntities(cfg.teamId);
      state.tagSuggestions = await window.DavidAPI.getSuggestions(state.mode).catch(() => []);
      state.video = await window.DavidAPI.getVideo(cfg.videoId);
      await window.DavidAPI.updateVideo(state.video.id, { last_mode: state.mode });

      const oppSuffix = state.video.opponent ? ` (vs. ${state.video.opponent})` : "";
      document.getElementById("headerVideoTitle").textContent = `${state.video.title}${oppSuffix}`;
      renderVideoQualityAndCalibUI();
      window.DavidPlayer.loadVideo(state.video);
      window.DavidPlayer.setSpeed(currentProfile().defaultSpeed || 1.0);
      state.selectedClipId = null;
      await refreshVideoData();
      const pendingAi = getPendingAiClips().length;
      state.timelineShowAi = pendingAi < 15;
      syncTimelineData();
      state.activeSidebarTab = currentProfile().defaultTab || "mark";
      setDrawDrawerOpen(false);
      setOnCourtDrawerOpen(false);
      applyProfileUI();
      const archBanner = document.getElementById("archiveStreamBanner");
      if (archBanner) {
        archBanner.classList.toggle("hidden", state.video.availability_state !== "archived");
      }
      if (state.video.availability_state === "offline") {
        toast("Video gerade offline – schließe Platte/Cloud an oder nutze 'Nur Statistik'.", "error");
      } else if (state.video.availability_state === "stats_only") {
        toast("Nur Statistik-Modus: Alle Clips & Saison-Trends sind verfügbar!");
      }
      return true;
    } catch (err) {
      toast(err.message || "Workspace konnte nicht geladen werden.", "error");
      return false;
    }
  }

  function renderVideoQualityAndCalibUI() {
    const qBadge = document.getElementById("headerQualityBadge");
    const calBtn = document.getElementById("btnCalibrateCourt");
    if (qBadge) {
      const q = state.video?.quality;
      if (!state.video) {
        qBadge.classList.add("hidden");
      } else if (!q) {
        qBadge.className = "quality-pill";
        qBadge.textContent = "📷 Qualität prüfen";
        qBadge.title = "Klicken, um Helligkeit, Flimmern, Wackler & Ränder zu prüfen";
      } else {
        const lvl = q.level || "medium";
        qBadge.className = `quality-pill ${lvl}`;
        qBadge.textContent = lvl === "good" ? `🟢 ${q.score}%` : (lvl === "poor" ? `🔴 ${q.score}%` : `🟡 ${q.score}%`);
        qBadge.title = `${q.summary_de || ""} (klicken zum Neuprüfen)`;
      }
    }
    if (calBtn) {
      const isCal = Boolean(state.video?.is_calibrated);
      calBtn.classList.toggle("calibrated", isCal);
      calBtn.textContent = isCal ? "📐 Feld ✓" : "📐 Spielfeld (4 Pkt.)";
    }
    window.DavidCanvas?.setSavedCalibration?.(state.video?.court_calibration || null);
  }

  function updateCalibStepText(pts) {
    const el = document.getElementById("calibStepText");
    const saveBtn = document.getElementById("btnCalibSave");
    const steps = [
      "Punkt 1/4: Klicke die obere linke Ecke der Spielfeldhälfte an (z. B. Außenlinie / Torlinie).",
      "Punkt 2/4: Klicke die obere rechte Ecke an.",
      "Punkt 3/4: Klicke die untere rechte Ecke an.",
      "Punkt 4/4: Klicke die untere linke Ecke an.",
    ];
    const n = Array.isArray(pts) ? pts.length : 0;
    if (el) {
      el.textContent = n < 4
        ? steps[n]
        : "✓ Alle 4 Ecken gesetzt! Du kannst Punkte noch verschieben – dann „Speichern“ klicken.";
    }
    if (saveBtn) saveBtn.disabled = n < 4;
  }

  async function relinkVideoPath(newPath) {
    if (!state.video || !newPath || !newPath.trim()) return;
    const btn = document.getElementById("btnRelinkPath");
    if (btn) btn.disabled = true;
    try {
      state.video = await window.DavidAPI.updateVideo(state.video.id, { file_path: newPath.trim() });
      window.DavidPlayer.loadVideo(state.video);
      if (state.video.file_exists !== false) {
        toast("Videodatei erfolgreich neu verknüpft!", "success");
      } else {
        toast("Datei unter diesem Pfad weiterhin nicht gefunden.", "error");
      }
    } catch (err) {
      toast(err.message || "Neuverknüpfung fehlgeschlagen.", "error");
    } finally {
      if (btn) btn.disabled = false;
    }
  }

  function bindControls() {
    document.getElementById("btnOpenWelcome")?.addEventListener("click", () => {
      window.DavidWelcome.show({
        mode: state.mode,
        topic: state.topic,
        teamId: state.teamId,
        focusPlayerId: state.focusPlayerId,
        videoId: state.video?.id || null,
      }, Boolean(state.video));
    });
    document.getElementById("btnEmptyOpenWelcome")?.addEventListener("click", () => {
      window.DavidWelcome.show(null, false);
    });

    // Topbar dropdown menus (Team / Analysis / View)
    document.querySelectorAll("[data-menu-trigger]").forEach((btn) => {
      btn.addEventListener("click", (ev) => {
        ev.stopPropagation();
        toggleTopbarMenu(btn.dataset.menuTrigger);
      });
    });
    document.querySelectorAll(".topbar-dropdown-item").forEach((item) => {
      item.addEventListener("click", () => {
        closeAllTopbarMenus();
      });
    });
    document.querySelectorAll("#menuView [data-view-group]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const group = btn.dataset.viewGroup;
        const field = VIEW_GROUP_MAP[group];
        if (!field) return;
        const baseProfile = window.DavidProfiles.getProfile(state.mode, state.topic, state.showAllOverride, null);
        const curEff = Boolean(currentProfile()[field]);
        const nextEff = !curEff;
        if (nextEff === Boolean(baseProfile[field])) {
          delete state.viewOverrides[group];
        } else {
          state.viewOverrides[group] = nextEff;
        }
        applyProfileUI();
      });
    });

    document.getElementById("btnToggleAllOptions")?.addEventListener("click", () => {
      state.showAllOverride = !state.showAllOverride;
      if (!state.showAllOverride) state.viewOverrides = {};
      closeAllTopbarMenus();
      applyProfileUI();
      toast(state.showAllOverride ? "Alle Optionen eingeblendet" : "Zurück in die Fokus-Ansicht");
    });

    // Context drawers (Draw & On-Court)
    document.getElementById("btnDrawerDraw")?.addEventListener("click", () => {
      setDrawDrawerOpen(!state.drawDrawerOpen);
    });
    document.getElementById("btnCloseDrawDrawer")?.addEventListener("click", () => {
      setDrawDrawerOpen(false);
    });
    document.getElementById("btnDrawerOnCourt")?.addEventListener("click", () => {
      setOnCourtDrawerOpen(!state.onCourtDrawerOpen);
    });

    // Timeline AI filter toggle
    document.getElementById("btnToggleTimelineAi")?.addEventListener("click", () => {
      state.timelineShowAi = !state.timelineShowAi;
      syncTimelineData();
      const pendingCount = getPendingAiClips().length;
      toast(
        state.timelineShowAi
          ? `${pendingCount} KI-Vorschläge auf der Timeline eingeblendet`
          : `${pendingCount} KI-Vorschläge auf der Timeline ausgeblendet`
      );
    });

    // Sidebar intent tabs & quick actions
    document.querySelectorAll("#sidebarTabs [data-tab]").forEach((btn) => {
      btn.addEventListener("click", () => {
        switchSidebarTab(btn.dataset.tab);
      });
    });
    document.getElementById("btnEditLastTagged")?.addEventListener("click", () => {
      const clip = state.lastTaggedClipId ? state.clips.find((c) => c.id === state.lastTaggedClipId) : null;
      if (clip) selectClip(clip, true, { switchToClipsTab: true });
    });
    document.getElementById("btnStatsOpenSeason")?.addEventListener("click", () => {
      if (window.DavidSeason) {
        window.DavidSeason.open({ teamId: state.teamId, focusPlayerId: state.focusPlayerId });
      } else {
        toast("Saison-Modul noch nicht geladen.", "error");
      }
    });

    document.getElementById("btnOpenLineup")?.addEventListener("click", () => window.DavidModals.openLineupModal());
    document.getElementById("btnOpenShowcase")?.addEventListener("click", () => {
      try { closeAllTopbarMenus(); } catch (_e) { /* ignore */ }
      const pid = state.mode === "player_focus" || state.mode === "goalkeeper" ? state.focusPlayerId : null;
      window.DavidShowcase?.open?.({ playerId: pid });
    });
    document.getElementById("btnOnCourtLineup")?.addEventListener("click", () => window.DavidModals.openLineupModal());
    document.getElementById("btnToggleOnCourtBar")?.addEventListener("click", () => {
      setOnCourtDrawerOpen(false);
    });

    // Background jobs popover toggle
    document.getElementById("bgJobPill")?.addEventListener("click", (ev) => {
      ev.stopPropagation();
      closeAllTopbarMenus();
      const pop = document.getElementById("bgJobsPopover");
      if (!pop) return;
      pop.classList.toggle("hidden");
      if (!pop.classList.contains("hidden")) {
        pollBgJobsOnce();
      }
    });
    document.getElementById("btnCloseBgJobsPopover")?.addEventListener("click", () => {
      document.getElementById("bgJobsPopover")?.classList.add("hidden");
    });
    document.getElementById("btnDeepBannerReload")?.addEventListener("click", async () => {
      if (currentBannerJobId) dismissedDeepBannerJobIds.add(currentBannerJobId);
      await refreshVideoData();
      renderDeepAnalysisBanner(state.bgJobs);
      toast("Tiefen-Analyse-Ergebnisse geladen!", "success");
    });
    document.getElementById("btnDeepBannerCancel")?.addEventListener("click", async () => {
      if (!currentBannerJobId) return;
      try {
        await window.DavidAPI.cancelJob(currentBannerJobId);
        toast("Analyse wird abgebrochen...");
        await pollBgJobsOnce();
      } catch (err) {
        toast(err.message || "Abbruch fehlgeschlagen.", "error");
      }
    });
    document.getElementById("btnDeepBannerDismiss")?.addEventListener("click", () => {
      if (currentBannerJobId) dismissedDeepBannerJobIds.add(currentBannerJobId);
      document.getElementById("deepAnalysisBanner")?.classList.add("hidden");
    });
    document.addEventListener("click", (ev) => {
      const pop = document.getElementById("bgJobsPopover");
      const wrap = pop?.closest(".bg-job-wrap");
      if (pop && !pop.classList.contains("hidden") && wrap && !wrap.contains(ev.target)) {
        pop.classList.add("hidden");
      }
      if (!ev.target.closest?.(".topbar-menu-wrap")) {
        closeAllTopbarMenus();
      }
    });

    document.getElementById("btnOpenTeams")?.addEventListener("click", () => window.DavidModals.openTeamManager(state.teamId));
    document.getElementById("btnKabineNew")?.addEventListener("click", () => window.DavidSessionBuilder?.openNewFromCurrentClips?.());
    document.getElementById("btnKabineList")?.addEventListener("click", () => window.DavidSessionBuilder?.openHub?.("sessions"));
    document.getElementById("btnKabineLiveNow")?.addEventListener("click", () => window.DavidSessionBuilder?.quickOpenLive?.());
    document.getElementById("btnKabineTablet")?.addEventListener("click", () => window.DavidSessionBuilder?.openHub?.("tablet"));
    document.getElementById("btnKabineMobileUpload")?.addEventListener("click", () => {
      closeAllTopbarMenus();
      openMobileUploadModal(state.teamId);
    });
    document.getElementById("btnKabineLiveTag")?.addEventListener("click", () => {
      closeAllTopbarMenus();
      openLiveTagModal("qr");
    });
    document.getElementById("btnKabineImportLiveTags")?.addEventListener("click", () => {
      closeAllTopbarMenus();
      openLiveTagModal("import");
    });
    document.getElementById("btnKabineExports")?.addEventListener("click", () => window.DavidSessionBuilder?.openHub?.("exports"));
    document.getElementById("btnQuickKabineFromClips")?.addEventListener("click", () => window.DavidSessionBuilder?.openNewFromCurrentClips?.());
    document.getElementById("btnWelcomeKabine")?.addEventListener("click", () => window.DavidSessionBuilder?.openHub?.("sessions"));
    document.getElementById("btnOpenArchive")?.addEventListener("click", () => window.DavidArchive?.open());
    document.getElementById("btnOpenArchiveFromMissing")?.addEventListener("click", () => window.DavidArchive?.open({ filterStatus: "offline" }));
    document.getElementById("btnMissingOpenSeason")?.addEventListener("click", () => {
      window.DavidSeason?.open({ teamId: state.teamId, focusPlayerId: state.focusPlayerId });
    });
    document.getElementById("btnRecheckVideoFile")?.addEventListener("click", async () => {
      if (!state.video) return;
      try {
        state.video = await window.DavidAPI.getVideo(state.video.id);
        window.DavidPlayer.loadVideo(state.video);
        document.getElementById("archiveStreamBanner")?.classList.toggle("hidden", state.video.availability_state !== "archived");
        if (state.video.file_exists) toast("Video ist wieder erreichbar!", "success");
        else toast("Datei ist noch nicht erreichbar.", "error");
      } catch (err) {
        toast(err.message || "Prüfung fehlgeschlagen.", "error");
      }
    });
    document.getElementById("btnDismissArchiveBanner")?.addEventListener("click", () => {
      document.getElementById("archiveStreamBanner")?.classList.add("hidden");
    });
    document.getElementById("btnBannerFetchLocal")?.addEventListener("click", async () => {
      if (!state.video) return;
      const btn = document.getElementById("btnBannerFetchLocal");
      btn.disabled = true;
      try {
        const res = await window.DavidAPI.fetchVideoLocal(state.video.id);
        state.video = res.video;
        window.DavidPlayer.loadVideo(state.video);
        document.getElementById("archiveStreamBanner")?.classList.add("hidden");
        toast("Video lokal kopiert – jetzt butterweich schneiden!", "success");
      } catch (err) {
        toast(err.message || "Lokales Laden fehlgeschlagen.", "error");
      } finally {
        btn.disabled = false;
      }
    });
    document.getElementById("btnOpenSeason")?.addEventListener("click", () => {
      if (window.DavidSeason) {
        window.DavidSeason.open({ teamId: state.teamId, focusPlayerId: state.focusPlayerId });
      } else {
        toast("Saison-Modul noch nicht geladen.", "error");
      }
    });
    document.getElementById("btnOpenCrossTeamSeason")?.addEventListener("click", () => {
      if (window.DavidSeason) {
        window.DavidSeason.open({
          crossTeamPlayerId: state.focusPlayerId,
          teamId: state.teamId,
        });
      } else {
        toast("Saison-Modul noch nicht geladen.", "error");
      }
    });
    document.getElementById("btnOpenAnalyze")?.addEventListener("click", () => window.DavidModals.openAnalyzeModal());
    document.getElementById("btnOpenLearning")?.addEventListener("click", () => window.DavidModals.openLearningModal());
    document.getElementById("btnOpenExport")?.addEventListener("click", () => window.DavidModals.openExportModal());
    document.getElementById("btnOpenHelp")?.addEventListener("click", () => {
      if (window.DavidHelp) window.DavidHelp.open("all");
      else window.DavidModals.openModal("helpModal");
    });
    document.getElementById("btnWelcomeOpenHelp")?.addEventListener("click", () => {
      if (window.DavidHelp) window.DavidHelp.open("all");
      else window.DavidModals.openModal("helpModal");
    });

    document.getElementById("btnOpenSettings")?.addEventListener("click", () => openSettings("profile"));
    document.getElementById("btnWelcomeOpenSettings")?.addEventListener("click", () => openSettings("profile"));
    document.getElementById("btnHelpOpenDiagnostics")?.addEventListener("click", () => {
      window.DavidModals.closeModal("helpModal");
      if (window.DavidBugReport?.open) window.DavidBugReport.open();
      else openSettings("system");
    });
    document.getElementById("btnLearningOpenSystem")?.addEventListener("click", () => {
      window.DavidModals.closeModal("learningModal");
      openSettings("system");
    });
    document.getElementById("btnTeamShareStarterPack")?.addEventListener("click", () => {
      window.DavidModals.closeModal("teamModal");
      openSettings("profile");
    });
    document.getElementById("btnArchiveOpenSettings")?.addEventListener("click", () => {
      window.DavidModals.closeModal("archiveModal");
      openSettings("storage");
    });
    document.getElementById("btnAnalyzeOpenPerfSettings")?.addEventListener("click", () => {
      window.DavidModals.closeModal("analyzeModal");
      openSettings("performance");
    });
    document.getElementById("btnSessNetOpenSettings")?.addEventListener("click", () => {
      window.DavidModals.closeModal("sessionHubModal");
      openSettings("kabine");
    });

    // Imprint / Legal Notice modal (DE / PT / EN)
    document.getElementById("btnHelpOpenImprint")?.addEventListener("click", openImprint);
    document.querySelectorAll("[data-imprint-lang]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const lang = btn.dataset.imprintLang || "de";
        document.querySelectorAll("[data-imprint-lang]").forEach((b) => {
          b.classList.toggle("active", b.dataset.imprintLang === lang);
        });
        document.getElementById("imprintPaneDe")?.classList.toggle("hidden", lang !== "de");
        document.getElementById("imprintPanePt")?.classList.toggle("hidden", lang !== "pt");
        document.getElementById("imprintPaneEn")?.classList.toggle("hidden", lang !== "en");
      });
    });

    // Unknown players banner buttons
    document.getElementById("btnOpenUnknownPlayers")?.addEventListener("click", async () => {
      const pending = await refreshUnknownPlayers();
      window.DavidModals.openUnknownPlayersModal(pending, state.players);
    });
    document.getElementById("btnDismissUnknownBanner")?.addEventListener("click", () => {
      if (state.video) state.unknownBannerDismissedForVideo = state.video.id;
      renderUnknownBanner();
    });

    // Missing video relink controls
    document.getElementById("btnRelinkNative")?.addEventListener("click", async () => {
      try {
        const res = await window.DavidAPI.pickNativeFile();
        if (res.path) {
          document.getElementById("relinkVideoPathInput").value = res.path;
          await relinkVideoPath(res.path);
        } else if (res.available === false) {
          toast("Dateidialog nicht verfügbar – bitte Dateipfad direkt einfügen.", "error");
        }
      } catch (err) {
        toast(err.message || "Dateidialog fehlgeschlagen.", "error");
      }
    });
    document.getElementById("btnRelinkPath")?.addEventListener("click", () => {
      relinkVideoPath(document.getElementById("relinkVideoPathInput")?.value || "");
    });

    // Inline quick add player button in clip editor
    document.getElementById("btnQuickAddPlayerInline")?.addEventListener("click", () => {
      window.DavidModals.openQuickPlayerModal();
    });

    // Zero-AI Play & Setup Pattern Recognition
    document.getElementById("btnDetectPlaySetup")?.addEventListener("click", () => runPlaySuggestion("setup"));
    document.getElementById("btnDetectPlayFull")?.addEventListener("click", () => runPlaySuggestion("full"));
    document.getElementById("btnScanSimilarPlay")?.addEventListener("click", () => {
      window.DavidAutoEvents?.open?.("plays");
    });
    document.getElementById("btnOpenAutoEvents")?.addEventListener("click", () => {
      window.DavidAutoEvents?.open?.("goals");
    });
    document.querySelectorAll(".play-scope-pill").forEach((pill) => {
      pill.addEventListener("click", () => {
        state.playScopeMode = pill.dataset.playScope || "auto";
        document.querySelectorAll(".play-scope-pill").forEach((b) => {
          b.classList.toggle("active", b === pill);
        });
      });
    });

    // Save opponent / match metadata
    document.getElementById("btnSaveVideoMeta")?.addEventListener("click", async () => {
      if (!state.video) {
        toast("Kein Video geladen.", "error");
        return;
      }
      const btn = document.getElementById("btnSaveVideoMeta");
      btn.disabled = true;
      try {
        const opponent = document.getElementById("videoOpponentInput")?.value.trim() || "";
        const match_date = document.getElementById("videoMatchDateInput")?.value || "";
        const opponent_notes = document.getElementById("videoOpponentNotesInput")?.value || "";
        state.video = await window.DavidAPI.updateVideo(state.video.id, { opponent, match_date, opponent_notes });
        const oppSuffix = state.video.opponent ? ` (vs. ${state.video.opponent})` : "";
        document.getElementById("headerVideoTitle").textContent = `${state.video.title}${oppSuffix}`;
        renderDropdowns();
        toast("Gegner- & Spieldaten gespeichert!", "success");
      } catch (err) {
        toast(err.message || "Spieldaten konnten nicht gespeichert werden.", "error");
      } finally {
        btn.disabled = false;
      }
    });

    // Playback
    document.getElementById("btnPlayPause")?.addEventListener("click", () => window.DavidPlayer.togglePlay());
    document.getElementById("btnStepBack")?.addEventListener("click", () => window.DavidPlayer.stepFrames(-1));
    document.getElementById("btnStepFwd")?.addEventListener("click", () => window.DavidPlayer.stepFrames(1));
    document.getElementById("btnJumpBack")?.addEventListener("click", () => window.DavidPlayer.seek(window.DavidPlayer.getCurrentTime() - 5));
    document.getElementById("btnJumpFwd")?.addEventListener("click", () => window.DavidPlayer.seek(window.DavidPlayer.getCurrentTime() + 5));
    document.getElementById("speedSelect")?.addEventListener("change", (e) => window.DavidPlayer.setSpeed(e.target.value));
    document.getElementById("btnLoop")?.addEventListener("click", () => {
      const on = window.DavidPlayer.toggleLoop();
      toast(on ? "Clip-Loop aktiviert" : "Clip-Loop aus");
    });
    document.getElementById("btnPlaylist")?.addEventListener("click", () => {
      if (window.DavidPlayer.isPlaylistActive()) {
        window.DavidPlayer.stopPlaylist();
        toast("Playlist gestoppt");
      } else {
        const filtered = getFilteredClips();
        if (!window.DavidPlayer.startPlaylist(filtered)) toast("Keine Clips für Playlist.", "error");
        else toast(`Playlist gestartet (${filtered.length} Clips)`);
      }
    });

    document.getElementById("btnZoomIn")?.addEventListener("click", () => {
      window.DavidPlayer.setZoom(window.DavidPlayer.getZoom() + 0.25);
      updateCropButtons(getSelectedClip());
    });
    document.getElementById("btnZoomOut")?.addEventListener("click", () => {
      window.DavidPlayer.setZoom(window.DavidPlayer.getZoom() - 0.25);
      updateCropButtons(getSelectedClip());
    });
    document.getElementById("btnZoomReset")?.addEventListener("click", () => {
      window.DavidPlayer.setZoom(1.0);
      updateCropButtons(getSelectedClip());
    });
    document.getElementById("btnZoomToCrop")?.addEventListener("click", async () => {
      const rect = window.DavidPlayer.getViewportCropRect?.();
      if (!rect) {
        toast("Zoome zuerst ins Video hinein, um den Ausschnitt zu speichern.");
        return;
      }
      await saveCropToActiveClip(rect);
    });
    document.getElementById("btnClearCrop")?.addEventListener("click", async () => {
      await saveCropToActiveClip(null);
    });

    // Video Quality Traffic-Light manual recheck in topbar
    document.getElementById("headerQualityBadge")?.addEventListener("click", async () => {
      if (!state.video) return;
      const btn = document.getElementById("headerQualityBadge");
      btn.disabled = true;
      btn.textContent = "⏳ Prüfe…";
      try {
        const res = await window.DavidAPI.checkVideoQuality(state.video.id);
        if (res?.video) state.video = res.video;
        renderVideoQualityAndCalibUI();
        toast(res?.quality?.summary_de || "Qualität geprüft.", res?.quality?.level === "poor" ? "error" : "success");
      } catch (err) {
        renderVideoQualityAndCalibUI();
        toast(err.message || "Qualitätsprüfung fehlgeschlagen.", "error");
      } finally {
        btn.disabled = false;
      }
    });

    // Interactive 4-point Court Calibration (Homography)
    document.getElementById("btnCalibrateCourt")?.addEventListener("click", () => {
      if (!state.video) {
        toast("Bitte zuerst ein Video laden.", "error");
        return;
      }
      setDrawDrawerOpen(true);
      const banner = document.getElementById("courtCalibBanner");
      const existing = state.video.court_calibration?.points || null;
      banner?.classList.remove("hidden");
      document.getElementById("btnCalibClear")?.classList.toggle("hidden", !state.video.is_calibrated);
      updateDrawerIndicators();
      window.DavidCanvas.startCalibration(existing, (pts) => updateCalibStepText(pts));
    });
    document.getElementById("btnCalibReset")?.addEventListener("click", () => {
      window.DavidCanvas.resetCalibrationPoints();
    });
    document.getElementById("btnCalibCancel")?.addEventListener("click", () => {
      document.getElementById("courtCalibBanner")?.classList.add("hidden");
      window.DavidCanvas.stopCalibration();
      updateDrawerIndicators();
    });
    document.getElementById("btnCalibClear")?.addEventListener("click", async () => {
      if (!state.video) return;
      try {
        state.video = await window.DavidAPI.saveVideoCalibration(state.video.id, { points: null });
        document.getElementById("courtCalibBanner")?.classList.add("hidden");
        window.DavidCanvas.stopCalibration();
        renderVideoQualityAndCalibUI();
        updateDrawerIndicators();
        toast("4-Punkte-Kalibrierung entfernt.");
      } catch (err) {
        toast(err.message || "Entfernen fehlgeschlagen.", "error");
      }
    });
    document.getElementById("btnCalibSave")?.addEventListener("click", async () => {
      if (!state.video) return;
      const pts = window.DavidCanvas.getCalibrationPoints();
      if (!pts || pts.length !== 4) {
        toast("Bitte zuerst alle 4 Spielfeld-Ecken setzen.", "error");
        return;
      }
      const btn = document.getElementById("btnCalibSave");
      btn.disabled = true;
      try {
        state.video = await window.DavidAPI.saveVideoCalibration(state.video.id, {
          points: pts,
          court_scope: "half_court",
        });
        document.getElementById("courtCalibBanner")?.classList.add("hidden");
        window.DavidCanvas.stopCalibration();
        renderVideoQualityAndCalibUI();
        updateDrawerIndicators();
        toast("📐 Spielfeld kalibriert! Spielzüge sind jetzt kamerawinkel-unabhängig vergleichbar.", "success");
      } catch (err) {
        toast(err.message || "Kalibrierung konnte nicht gespeichert werden.", "error");
        btn.disabled = false;
      }
    });
    document.getElementById("btnSetKickoff")?.addEventListener("click", async () => {
      if (!state.video) return;
      try {
        const t = window.DavidPlayer.getCurrentTime();
        state.video = await window.DavidAPI.updateVideo(state.video.id, { kickoff_h1: t });
        window.DavidPlayer.setKickoff(t);
        toast(`Anpfiff gesetzt bei ${window.DavidPlayer.formatClock(t)}`, "success");
      } catch (err) {
        toast(err.message || "Anpfiff konnte nicht gespeichert werden.", "error");
      }
    });

    // In / Out / Create Clip
    document.getElementById("btnSetIn")?.addEventListener("click", () => {
      state.inPoint = window.DavidPlayer.getCurrentTime();
      document.getElementById("inOutStatus").textContent =
        `In: ${window.DavidPlayer.formatClock(state.inPoint)} | Out: ${state.outPoint !== null ? window.DavidPlayer.formatClock(state.outPoint) : "—"}`;
    });
    document.getElementById("btnSetOut")?.addEventListener("click", () => {
      state.outPoint = window.DavidPlayer.getCurrentTime();
      document.getElementById("inOutStatus").textContent =
        `In: ${state.inPoint !== null ? window.DavidPlayer.formatClock(state.inPoint) : "—"} | Out: ${window.DavidPlayer.formatClock(state.outPoint)}`;
    });
    document.getElementById("btnCreateClipRange")?.addEventListener("click", createClipFromRange);
    document.getElementById("btnQuickMarkFocus")?.addEventListener("click", (ev) => quickTagClip("gute_aktion", ev.currentTarget));

    // Auto-Spotlight from YOLO player_tracks
    document.getElementById("btnAutoSpotlight")?.addEventListener("click", async () => {
      if (!state.video || state.tracks.length === 0) return;
      const btn = document.getElementById("btnAutoSpotlight");
      btn.disabled = true;
      try {
        const preferred = state.tracks.find((tr) => state.focusPlayerId && tr.player_id === state.focusPlayerId) || state.tracks[0];
        const pts = (preferred.points || []).slice(0, 60).map((pt) => ({
          t: pt.t,
          x: pt.x + pt.w * 0.5,
          y: pt.y + pt.h * 0.5,
          r: Math.max(0.04, Math.min(0.12, pt.w * 0.85)),
        }));
        if (pts.length === 0) return;
        const created = await window.DavidAPI.createDrawing(state.video.id, {
          clip_id: state.selectedClipId,
          tool: "spotlight",
          color: "#facc15",
          stroke_width: 4,
          timestamp: pts[0].t,
          duration: Math.max(3, pts[pts.length - 1].t - pts[0].t),
          freeze_duration: 0,
          data: { cx: pts[0].x, cy: pts[0].y, r: pts[0].r, keyframes: pts },
        });
        state.drawings.push(created);
        window.DavidCanvas.setDrawings(state.drawings);
        updateDrawerIndicators();
        window.DavidPlayer.seek(pts[0].t);
        toast(`Auto-Spotlight erstellt (${preferred.player_name || `Track ${preferred.track_id}`})!`, "success");
      } catch (err) {
        toast(err.message || "Auto-Spotlight fehlgeschlagen.", "error");
      } finally {
        btn.disabled = false;
      }
    });

    // Clip Editor Save / Confirm / Delete
    document.querySelectorAll("#clipRatingGroup button").forEach((b) => {
      b.addEventListener("click", () => {
        const c = getSelectedClip();
        if (!c) return;
        c.rating = b.dataset.rating;
        // Only update rating button classes so unsaved inputs are preserved
        document.querySelectorAll("#clipRatingGroup button").forEach((btn) => {
          btn.className = "sm";
          if (btn.dataset.rating === c.rating) btn.classList.add(`active-${c.rating}`);
        });
      });
    });

    document.getElementById("btnSaveClip")?.addEventListener("click", async () => {
      const c = getSelectedClip();
      if (!c) return;
      const btn = document.getElementById("btnSaveClip");
      btn.disabled = true;
      try {
        const shot = window.DavidShotChart.getSelection();
        const updated = await window.DavidAPI.updateClip(c.id, {
          title: document.getElementById("clipTitleInput").value.trim(),
          player_id: document.getElementById("clipPlayerSelect").value ? Number(document.getElementById("clipPlayerSelect").value) : null,
          play_id: document.getElementById("clipPlaySelect").value ? Number(document.getElementById("clipPlaySelect").value) : null,
          defense_system: document.getElementById("clipDefenseSelect").value,
          rating: c.rating || "neutral",
          notes: document.getElementById("clipNotesInput").value,
          shot_zone: shot.shot_zone,
          shot_origin: shot.shot_origin,
          shot_outcome: shot.shot_outcome,
        });
        const idx = state.clips.findIndex((x) => x.id === updated.id);
        if (idx >= 0) state.clips[idx] = updated;
        renderClipsList();
        renderStats(currentProfile());
        window.DavidShotChart.setClips(state.clips);
        syncTimelineData({ selectedId: updated.id });
        toast("Clip gespeichert!", "success");
      } catch (err) {
        toast(err.message || "Clip konnte nicht gespeichert werden.", "error");
      } finally {
        btn.disabled = false;
      }
    });

    document.getElementById("btnConfirmAiClip")?.addEventListener("click", async () => {
      const c = getSelectedClip();
      if (!c) return;
      const btn = document.getElementById("btnConfirmAiClip");
      btn.disabled = true;
      try {
        const newPid = document.getElementById("clipPlayerSelect").value
          ? Number(document.getElementById("clipPlayerSelect").value)
          : c.player_id;
        const res = await window.DavidAPI.clipFeedback(c.id, {
          player_id: newPid,
          raw_ocr_text: c.raw_ocr_text || "",
          start_time: c.start_time,
          end_time: c.end_time,
          learn_timing: true,
        });
        const idx = state.clips.findIndex((x) => x.id === res.clip.id);
        if (idx >= 0) state.clips[idx] = res.clip;
        renderClipEditor();
        renderClipsList();
        syncTimelineData({ selectedId: res.clip.id });
        toast("Bestätigt – DAVID 1.0 hat aus deinem Feedback gelernt! 🧠", "success");
      } catch (err) {
        toast(err.message || "Bestätigung fehlgeschlagen.", "error");
      } finally {
        btn.disabled = false;
      }
    });

    document.getElementById("btnDeleteClip")?.addEventListener("click", async () => {
      const c = getSelectedClip();
      if (!c) return;
      const btn = document.getElementById("btnDeleteClip");
      btn.disabled = true;
      try {
        await window.DavidAPI.deleteClip(c.id);
        state.clips = state.clips.filter((x) => x.id !== c.id);
        // Remove drawings cascaded by SQLite ON DELETE CASCADE
        state.drawings = state.drawings.filter((d) => d.clip_id !== c.id);
        state.selectedClipId = null;
        if (state.lastTaggedClipId === c.id) state.lastTaggedClipId = null;
        window.DavidCanvas.setActiveClipId(null);
        window.DavidCanvas.setDrawings(state.drawings);
        renderClipEditor();
        renderClipsList();
        renderLastTaggedBar();
        renderStats(currentProfile());
        updateDrawerIndicators();
        window.DavidShotChart.setClips(state.clips);
        syncTimelineData({ selectedId: null });
        toast("Clip gelöscht");
      } catch (err) {
        toast(err.message || "Löschen fehlgeschlagen.", "error");
      } finally {
        btn.disabled = false;
      }
    });

    ["filterPlayerSelect", "filterTagSelect", "filterRatingSelect", "filterSourceSelect"].forEach((id) => {
      document.getElementById(id)?.addEventListener("change", () => {
        renderClipsList();
        if (currentProfile().statsMode === "instagram") renderStats(currentProfile());
        window.DavidInstagram?.renderPreview?.();
      });
    });

    // Keyboard Shortcuts
    window.addEventListener("keydown", (ev) => {
      if (["INPUT", "TEXTAREA", "SELECT"].includes(ev.target.tagName)) return;
      if (ev.key === "Escape") {
        window.DavidCanvas.setTool("select");
        [
          "teamModal",
          "analyzeModal",
          "learningModal",
          "exportModal",
          "helpModal",
          "helpImgPreviewModal",
          "imprintModal",
          "unknownPlayerModal",
          "quickPlayerModal",
          "seasonModal",
          "archiveModal",
          "lineupModal",
          "membershipsModal",
          "sessionHubModal",
          "settingsModal",
          "bugReportModal",
          "mobileUploadModal",
          "liveTagImportModal",
          "autoEventsModal",
        ].forEach((id) => window.DavidModals.closeModal(id));
        stopMobileUploadPoll();
        if (window.DavidSettings?.close) window.DavidSettings.close();
        if (window.DavidSetupWizard?.close) window.DavidSetupWizard.close();
        if (window.DavidHelp?.stopGuide && !document.querySelector(".overlay-backdrop:not(.hidden)")) {
          window.DavidHelp.stopGuide();
        }
        document.getElementById("bgJobsPopover")?.classList.add("hidden");
        closeAllTopbarMenus();
        return;
      }
      // Block playback/tagging shortcuts whenever ANY modal/overlay is open
      if (document.querySelector(".overlay-backdrop:not(.hidden)")) return;

      if (ev.code === "Space") {
        ev.preventDefault();
        window.DavidPlayer.togglePlay();
      } else if (ev.key === "ArrowLeft" || ev.key === ",") {
        ev.preventDefault();
        if (ev.shiftKey) window.DavidPlayer.seek(window.DavidPlayer.getCurrentTime() - 5);
        else window.DavidPlayer.stepFrames(-1);
      } else if (ev.key === "ArrowRight" || ev.key === ".") {
        ev.preventDefault();
        if (ev.shiftKey) window.DavidPlayer.seek(window.DavidPlayer.getCurrentTime() + 5);
        else window.DavidPlayer.stepFrames(1);
      } else if (ev.key === "i" || ev.key === "I") {
        document.getElementById("btnSetIn")?.click();
      } else if (ev.key === "o" || ev.key === "O") {
        document.getElementById("btnSetOut")?.click();
      } else if (ev.key === "c" || ev.key === "C") {
        createClipFromRange();
      } else if (ev.key === "l" || ev.key === "L") {
        document.getElementById("btnLoop")?.click();
      } else if (/^[1-9]$/.test(ev.key)) {
        const idx = parseInt(ev.key, 10) - 1;
        const buttons = document.querySelectorAll("#quickTagsGrid button[data-quick-tag]");
        if (buttons[idx]) buttons[idx].click();
      }
    });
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

  function applySettingsToWelcomeIfVisible(nextSettings) {
    const welcomeEl = document.getElementById("welcomeOverlay");
    if (!welcomeEl || welcomeEl.classList.contains("hidden")) return;
    if (window.DavidWelcome?.applyDefaultsFromSettings) {
      window.DavidWelcome.applyDefaultsFromSettings(nextSettings);
    } else {
      window.DavidWelcome?.refreshData?.();
    }
  }

  // =========================================================================
  // MOBILE QR VIDEO UPLOAD & LIVE-HALLEN-TAGGER (.davidtags) IMPORT
  // =========================================================================
  let mobileUploadToken = "";
  let mobileUploadServerUrl = "";
  let mobileUploadNet = null;
  let mobileUploadPollTimer = null;
  let mobileUploadCompletedVideoId = null;

  let liveTagNet = null;
  let liveTagActiveTab = "qr";
  let liveTagInboxItems = [];
  let liveTagSelectedPacket = null;
  let liveTagSelectedInboxId = null;
  let liveTagVideosCache = [];
  let mobLiveBound = false;

  function parseClockOrSeconds(raw, fallback = 0) {
    const s = String(raw ?? "").trim().replace(",", ".");
    if (!s) return fallback;
    if (s.includes(":")) {
      const parts = s.split(":").map((x) => Number(x));
      if (parts.some((n) => !Number.isFinite(n) || n < 0)) return fallback;
      if (parts.length === 2) return parts[0] * 60 + parts[1];
      if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
    }
    const n = Number(s);
    return Number.isFinite(n) && n >= 0 ? n : fallback;
  }

  function renderLanBanner(el, net) {
    if (!el) return;
    const isLan = Boolean(net?.lan_enabled);
    el.className = `sess-net-banner ${isLan ? "is-lan" : "is-local"}`;
    if (isLan) {
      const ips = Array.isArray(net?.lan_ips) ? net.lan_ips.join(", ") : "";
      el.innerHTML = `<strong>🟢 ${esc(_tr("WLAN-Modus aktiv", "Wi-Fi mode active", "Modo Wi-Fi ativo", "Modo Wi-Fi ativo"))} (${esc(net.bind_host || "0.0.0.0")}:${esc(net.port || "")})</strong><span>${esc(_tr("Handy & Tablet können den QR-Code direkt scannen", "Phone & tablet can scan the QR code directly", "Telemóvel e tablet podem ler o código QR diretamente", "Celular e tablet podem ler o código QR diretamente"))}${ips ? ` (${esc(ips)})` : ""}.</span>`;
    } else {
      el.innerHTML = `<strong>🟡 ${esc(_tr("Nur lokal gestartet (127.0.0.1)", "Local only (127.0.0.1)", "Apenas local (127.0.0.1)", "Apenas local (127.0.0.1)"))}</strong><span>${esc(_tr("Für Handy/iPad im WLAN einfach start_lan.bat starten!", "Start DAVID with start_lan.bat for Wi-Fi phone/iPad access!", "Inicie o DAVID com start_lan.bat para acesso Wi-Fi no telemóvel/iPad!", "Inicie o DAVID com start_lan.bat para acesso Wi-Fi no celular/iPad!"))}</span>`;
    }
  }

  function populateHostSelect(selId, wrapId, net) {
    const sel = document.getElementById(selId);
    const wrap = document.getElementById(wrapId);
    if (!sel) return;
    const ips = Array.isArray(net?.lan_ips) ? net.lan_ips : [];
    if (ips.length > 0) {
      sel.innerHTML = ips.map((ip) => `<option value="${esc(ip)}">${esc(ip)}</option>`).join("");
      wrap?.classList.toggle("hidden", ips.length <= 1);
    } else {
      sel.innerHTML = `<option value="127.0.0.1">127.0.0.1</option>`;
      wrap?.classList.add("hidden");
    }
  }

  function stopMobileUploadPoll() {
    if (mobileUploadPollTimer) {
      clearInterval(mobileUploadPollTimer);
      mobileUploadPollTimer = null;
    }
  }

  function renderMobileUploadQr() {
    const img = document.getElementById("mobileUploadQrImg");
    const ph = document.getElementById("mobileUploadQrPlaceholder");
    const urlInput = document.getElementById("mobileUploadUrlInput");
    const host = document.getElementById("mobileUploadHostSelect")?.value || "";
    const port = mobileUploadNet?.port || window.location.port || "";
    const hostWithPort = host ? `${host}${port ? `:${port}` : ""}` : window.location.host;
    if (!mobileUploadToken) {
      img?.classList.add("hidden");
      ph?.classList.remove("hidden");
      if (urlInput) urlInput.value = "";
      return;
    }
    const qs = host ? `?host=${encodeURIComponent(host)}` : "";
    if (img) {
      img.src = `/api/mobile-upload/${encodeURIComponent(mobileUploadToken)}/qr.svg${qs}`;
      img.classList.remove("hidden");
    }
    ph?.classList.add("hidden");
    if (urlInput) {
      urlInput.value = mobileUploadServerUrl || `${window.location.protocol || "http:"}//${hostWithPort}/mobile-upload/${encodeURIComponent(mobileUploadToken)}`;
    }
  }

  async function createNewMobileUploadSession(teamId = null) {
    stopMobileUploadPoll();
    mobileUploadCompletedVideoId = null;
    mobileUploadServerUrl = "";
    const statusBox = document.getElementById("mobileUploadStatusBox");
    const statusTxt = document.getElementById("mobileUploadStatusText");
    const fill = document.getElementById("mobileUploadProgressFill");
    const openVidBtn = document.getElementById("btnMobileUploadOpenVideo");
    if (statusBox) statusBox.className = "mobile-upload-status-box";
    if (statusTxt) statusTxt.textContent = _t("mobile_upload.waiting", "⏳ Warte auf Verbindung vom Handy…");
    if (fill) fill.style.width = "0%";
    openVidBtn?.classList.add("hidden");

    try {
      const hostHint = document.getElementById("mobileUploadHostSelect")?.value || "";
      const res = await window.DavidAPI.createMobileUploadSession({
        team_id: teamId || state.teamId || null,
        host_hint: hostHint || null,
      });
      mobileUploadToken = res?.token || "";
      mobileUploadServerUrl = res?.upload_url || "";
      renderMobileUploadQr();
      if (mobileUploadToken) {
        mobileUploadPollTimer = setInterval(pollMobileUploadStatus, 1200);
      }
    } catch (err) {
      if (statusBox) statusBox.className = "mobile-upload-status-box is-error";
      if (statusTxt) statusTxt.textContent = `⚠ ${err.message || _t("mobile_upload.qr_start_failed", "QR-Session konnte nicht gestartet werden.")}`;
    }
  }

  async function pollMobileUploadStatus() {
    const modal = document.getElementById("mobileUploadModal");
    if (!modal || modal.classList.contains("hidden") || !mobileUploadToken) {
      stopMobileUploadPoll();
      return;
    }
    try {
      const st = await window.DavidAPI.getMobileUploadStatus(mobileUploadToken);
      const statusBox = document.getElementById("mobileUploadStatusBox");
      const statusTxt = document.getElementById("mobileUploadStatusText");
      const fill = document.getElementById("mobileUploadProgressFill");
      const openVidBtn = document.getElementById("btnMobileUploadOpenVideo");
      const status = String(st?.status || "waiting").toLowerCase();

      if (status === "uploading") {
        const total = Number(st?.content_length || st?.total_bytes || 0);
        const loaded = Number(st?.progress_bytes || 0);
        const pct = total > 0 ? Math.min(99, Math.round((loaded / total) * 100)) : 50;
        if (fill) fill.style.width = `${pct}%`;
        const mb = (loaded / 1048576).toFixed(1);
        const totalMb = total > 0 ? ` / ${(total / 1048576).toFixed(1)} MB` : " MB";
        if (statusTxt) statusTxt.textContent = `${_t("mobile_upload.uploading", "⬆ Upload läuft…")} ${mb}${totalMb}`;
      } else if (status === "completed" || status === "done") {
        stopMobileUploadPoll();
        mobileUploadCompletedVideoId = Number(st?.video_id || 0) || null;
        if (statusBox) statusBox.className = "mobile-upload-status-box is-done";
        if (fill) fill.style.width = "100%";
        if (statusTxt) statusTxt.textContent = _t("mobile_upload.completed", "✅ Video sicher am PC angekommen!");
        if (mobileUploadCompletedVideoId) openVidBtn?.classList.remove("hidden");
        await window.DavidWelcome?.refreshData?.();
        toast(_t("mobile_upload.completed", "✅ Video sicher am PC angekommen!"), "success");
      } else if (status === "error" || status === "failed" || status === "expired") {
        stopMobileUploadPoll();
        if (statusBox) statusBox.className = "mobile-upload-status-box is-error";
        if (statusTxt) statusTxt.textContent = `⚠ ${st?.error || _t("mobile_upload.failed", "Upload fehlgeschlagen.")}`;
      }
    } catch (_e) {
      // keep polling quietly through transient network hiccups
    }
  }

  async function openMobileUploadModal(teamId = null) {
    bindMobileAndLiveTagEvents();
    window.DavidModals.openModal("mobileUploadModal");
    try {
      mobileUploadNet = await window.DavidAPI.getNetworkInfo().catch(() => null);
    } catch (_e) {
      mobileUploadNet = null;
    }
    renderLanBanner(document.getElementById("mobileUploadNetBanner"), mobileUploadNet);
    populateHostSelect("mobileUploadHostSelect", "mobileUploadHostWrap", mobileUploadNet);
    await createNewMobileUploadSession(teamId || state.teamId);
  }

  function renderLiveTagQr() {
    const img = document.getElementById("liveTagQrImg");
    const ph = document.getElementById("liveTagQrPlaceholder");
    const urlInput = document.getElementById("liveTagUrlInput");
    const host = document.getElementById("liveTagHostSelect")?.value || "";
    const port = liveTagNet?.port || window.location.port || "";
    const hostWithPort = host ? `${host}${port ? `:${port}` : ""}` : window.location.host;
    const targetUrl = `${window.location.protocol || "http:"}//${hostWithPort}/live-tag`;
    if (urlInput) urlInput.value = targetUrl;
    if (img) {
      img.removeAttribute("src");
      img.classList.add("hidden");
    }
    if (ph) {
      ph.innerHTML = `<div style="text-align:center;color:#0f172a;padding:8px;display:flex;flex-direction:column;gap:8px;align-items:center"><div style="font-size:40px;line-height:1">⏱</div><div style="font-weight:800;font-size:13px">${esc(_t("live_tag_import.qr_app_title", "Live-Hallen-Tagger"))}</div><div class="mono" style="font-size:11px;word-break:break-all;color:#1d4ed8">${esc(targetUrl)}</div></div>`;
      ph.classList.remove("hidden");
    }
  }

  function switchLiveTagTab(tab) {
    liveTagActiveTab = tab === "import" ? "import" : "qr";
    document.querySelectorAll("#liveTagImportModal [data-lt-tab]").forEach((btn) => {
      const active = btn.dataset.ltTab === liveTagActiveTab;
      btn.classList.toggle("active", active);
      btn.setAttribute("aria-selected", String(active));
    });
    document.getElementById("liveTagPaneQr")?.classList.toggle("hidden", liveTagActiveTab !== "qr");
    document.getElementById("liveTagPaneImport")?.classList.toggle("hidden", liveTagActiveTab !== "import");
    if (liveTagActiveTab === "import") {
      loadLiveTagImportSources();
    } else {
      renderLiveTagQr();
    }
  }

  function countGkShotsInPacket(pkt) {
    const events = Array.isArray(pkt?.events) ? pkt.events : [];
    return events.filter((e) => e && (e.shot_zone || e.shot_origin || e.shot_outcome)).length;
  }

  function renderLiveTagPreview() {
    const box = document.getElementById("liveTagPreviewBox");
    const content = document.getElementById("liveTagPreviewContent");
    if (!box || !content) return;
    if (!liveTagSelectedPacket) {
      box.classList.add("hidden");
      content.innerHTML = "";
      return;
    }
    const events = Array.isArray(liveTagSelectedPacket.events) ? liveTagSelectedPacket.events : [];
    const gkCount = countGkShotsInPacket(liveTagSelectedPacket);
    const title = liveTagSelectedPacket.opponent_name
      ? `vs. ${liveTagSelectedPacket.opponent_name}`
      : (liveTagSelectedPacket.team_name || "Live-Tags");
    const sample = events.slice(0, 5).map((e) => {
      const sec = Math.max(0, Math.round(Number(e.t || 0)));
      const mm = String(Math.floor(sec / 60)).padStart(2, "0");
      const ss = String(sec % 60).padStart(2, "0");
      const num = e.player_number ? ` #${e.player_number}` : "";
      const zone = e.shot_zone ? ` [${e.shot_zone}]` : "";
      return `<span class="chip">${mm}:${ss} ${esc(e.tag || "tag")}${esc(num)}${esc(zone)}</span>`;
    }).join(" ");

    content.innerHTML = `
      <div class="row-wrap" style="justify-content:space-between;gap:8px">
        <strong>✅ ${esc(title)}${liveTagSelectedPacket.match_date ? ` · ${esc(liveTagSelectedPacket.match_date)}` : ""}</strong>
        <div class="row" style="gap:6px">
          <span class="badge blue">${events.length} ${esc(_t("live_tag_import.events_label", "Ereignisse"))}</span>
          <span class="badge green">${gkCount} ${esc(_t("live_tag_import.gk_shots_label", "TW-Würfe (3×3)"))}</span>
        </div>
      </div>
      ${sample ? `<div class="row-wrap" style="gap:5px;margin-top:6px">${sample}${events.length > 5 ? `<span class="small muted">+${events.length - 5}</span>` : ""}</div>` : ""}
    `;
    box.classList.remove("hidden");
  }

  function renderLiveTagInbox() {
    const listEl = document.getElementById("liveTagInboxList");
    if (!listEl) return;
    if (!Array.isArray(liveTagInboxItems) || liveTagInboxItems.length === 0) {
      listEl.innerHTML = `<div class="small muted">${esc(_t("live_tag_import.inbox_empty", "Noch keine Live-Tags im WLAN-Posteingang."))}</div>`;
      return;
    }
    listEl.innerHTML = liveTagInboxItems.map((it) => {
      const id = String(it.id || it.inbox_id || "");
      const pkt = it.packet || it;
      const evCount = Array.isArray(pkt.events) ? pkt.events.length : Number(it.event_count || 0);
      const gkCount = Array.isArray(pkt.events) ? countGkShotsInPacket(pkt) : Number(it.gk_shot_count || 0);
      const label = it.opponent_name || pkt.opponent_name || it.team_name || pkt.team_name || id;
      const active = liveTagSelectedInboxId && liveTagSelectedInboxId === id;
      return `
        <div class="live-tag-inbox-item ${active ? "active" : ""}" data-lt-inbox-id="${esc(id)}">
          <div style="min-width:0;flex:1">
            <div style="font-weight:700;font-size:12.5px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(label)}</div>
            <div class="small muted">${esc(_t("live_tag_import.inbox_summary", "{events} Tags · {gk} TW-3×3").replace("{events}", String(evCount)).replace("{gk}", String(gkCount)))}${it.match_date ? ` · ${esc(it.match_date)}` : ""}</div>
          </div>
          <button type="button" class="danger sm" data-lt-del-id="${esc(id)}" title="${esc(_t("common.delete", "Löschen"))}">🗑</button>
        </div>
      `;
    }).join("");

    listEl.querySelectorAll("[data-lt-inbox-id]").forEach((row) => {
      row.addEventListener("click", (ev) => {
        if (ev.target.closest("[data-lt-del-id]")) return;
        const id = row.dataset.ltInboxId;
        const found = liveTagInboxItems.find((x) => String(x.id || x.inbox_id || "") === id);
        if (!found) return;
        liveTagSelectedInboxId = id;
        liveTagSelectedPacket = found.packet || found;
        renderLiveTagInbox();
        renderLiveTagPreview();
      });
    });

    listEl.querySelectorAll("[data-lt-del-id]").forEach((btn) => {
      btn.addEventListener("click", async (ev) => {
        ev.stopPropagation();
        const id = btn.dataset.ltDelId;
        if (!id || !window.confirm(_t("live_tag_import.delete_confirm", "Diesen Eintrag aus dem Posteingang löschen?"))) return;
        try {
          await window.DavidAPI.deleteLiveTagInbox(id);
          if (liveTagSelectedInboxId === id) {
            liveTagSelectedInboxId = null;
            liveTagSelectedPacket = null;
            renderLiveTagPreview();
          }
          await loadLiveTagImportSources();
        } catch (err) {
          toast(err.message || _t("live_tag_import.delete_failed", "Löschen fehlgeschlagen."), "error");
        }
      });
    });
  }

  async function loadLiveTagImportSources() {
    const vidSel = document.getElementById("liveTagVideoSelect");
    const [vList, inbox] = await Promise.all([
      window.DavidAPI.listVideos().catch(() => []),
      window.DavidAPI.listLiveTagInbox().catch(() => []),
    ]);
    liveTagVideosCache = Array.isArray(vList) ? vList : [];
    liveTagInboxItems = Array.isArray(inbox) ? inbox : (Array.isArray(inbox?.items) ? inbox.items : []);

    if (vidSel) {
      if (liveTagVideosCache.length === 0) {
        vidSel.innerHTML = `<option value="">${esc(_t("live_tag_import.no_video", "— Kein Video vorhanden —"))}</option>`;
      } else {
        const curId = state.video?.id;
        vidSel.innerHTML = liveTagVideosCache.map((v) => {
          const opp = v.opponent ? ` (vs. ${v.opponent})` : "";
          return `<option value="${v.id}" ${Number(v.id) === Number(curId) ? "selected" : ""}>${esc(v.title)}${esc(opp)}</option>`;
        }).join("");
      }
    }

    const k1El = document.getElementById("liveTagKickoff1Input");
    if (k1El && state.video && Number(state.video.kickoff_h1 || 0) > 0 && k1El.value === "0") {
      k1El.value = String(Math.round(Number(state.video.kickoff_h1)));
    }
    renderLiveTagInbox();
    renderLiveTagPreview();
  }

  async function openLiveTagModal(tab = "qr") {
    bindMobileAndLiveTagEvents();
    window.DavidModals.openModal("liveTagImportModal");
    liveTagNet = await window.DavidAPI.getNetworkInfo().catch(() => null);
    renderLanBanner(document.getElementById("liveTagNetBanner"), liveTagNet);
    populateHostSelect("liveTagHostSelect", "liveTagHostWrap", liveTagNet);
    switchLiveTagTab(tab);
  }

  function bindMobileAndLiveTagEvents() {
    if (mobLiveBound) return;
    mobLiveBound = true;

    // Stop polling when mobileUploadModal closes via close button or backdrop
    document.querySelectorAll("[data-close='mobileUploadModal']").forEach((btn) => {
      btn.addEventListener("click", stopMobileUploadPoll);
    });
    document.getElementById("mobileUploadHostSelect")?.addEventListener("change", () => {
      createNewMobileUploadSession(state.teamId);
    });
    document.getElementById("btnMobileUploadNewQr")?.addEventListener("click", () => {
      createNewMobileUploadSession(state.teamId);
    });
    document.getElementById("btnMobileUploadCopyUrl")?.addEventListener("click", async () => {
      const val = document.getElementById("mobileUploadUrlInput")?.value || "";
      if (!val) return;
      try {
        await navigator.clipboard.writeText(val);
        toast(_t("mobile_upload.link_copied", "Link kopiert!"), "success");
      } catch (_e) {
        document.getElementById("mobileUploadUrlInput")?.select();
        document.execCommand?.("copy");
        toast(_t("mobile_upload.link_copied", "Link kopiert!"), "success");
      }
    });
    document.getElementById("btnMobileUploadOpenUrl")?.addEventListener("click", () => {
      const val = document.getElementById("mobileUploadUrlInput")?.value || "";
      if (val) window.open(val, "_blank", "noopener");
    });
    document.getElementById("btnMobileUploadOpenVideo")?.addEventListener("click", async () => {
      if (!mobileUploadCompletedVideoId) return;
      stopMobileUploadPoll();
      window.DavidModals.closeModal("mobileUploadModal");
      await enterWorkspace({
        mode: state.mode,
        topic: state.topic,
        teamId: state.teamId,
        focusPlayerId: state.focusPlayerId,
        videoId: mobileUploadCompletedVideoId,
      });
      window.DavidWelcome?.hide?.();
    });

    // Live-Tag Modal events
    document.querySelectorAll("#liveTagImportModal [data-lt-tab]").forEach((btn) => {
      btn.addEventListener("click", () => switchLiveTagTab(btn.dataset.ltTab));
    });
    document.getElementById("liveTagHostSelect")?.addEventListener("change", renderLiveTagQr);
    document.getElementById("btnLiveTagCopyUrl")?.addEventListener("click", async () => {
      const val = document.getElementById("liveTagUrlInput")?.value || "";
      if (!val) return;
      try {
        await navigator.clipboard.writeText(val);
        toast(_t("mobile_upload.link_copied", "Link kopiert!"), "success");
      } catch (_e) {
        document.getElementById("liveTagUrlInput")?.select();
        document.execCommand?.("copy");
        toast(_t("mobile_upload.link_copied", "Link kopiert!"), "success");
      }
    });
    document.getElementById("btnLiveTagOpenUrl")?.addEventListener("click", () => {
      const val = document.getElementById("liveTagUrlInput")?.value || "";
      if (val) window.open(val, "_blank", "noopener");
    });
    document.getElementById("btnLiveTagRefreshInbox")?.addEventListener("click", loadLiveTagImportSources);
    const ltFileInput = document.getElementById("liveTagFileInput");
    document.getElementById("btnLiveTagPickFile")?.addEventListener("click", () => ltFileInput?.click());
    ltFileInput?.addEventListener("change", async (ev) => {
      const file = ev.target?.files?.[0];
      ev.target.value = "";
      if (!file) return;
      const sizeCheck = window.DavidGuard?.checkFileSize
        ? window.DavidGuard.checkFileSize(file, 2, ".davidtags")
        : { ok: file.size <= 2 * 1024 * 1024, error: _t("live_tag_import.file_too_large", "Datei ist größer als 2 MB.") };
      if (!sizeCheck.ok) {
        toast(sizeCheck.error, "error");
        return;
      }
      try {
        const parsed = JSON.parse(await file.text());
        if (!parsed || !Array.isArray(parsed.events)) {
          throw new Error(_t("live_tag_import.invalid_file", "Ungültige .davidtags-Datei (keine events-Liste gefunden)."));
        }
        liveTagSelectedInboxId = null;
        liveTagSelectedPacket = parsed;
        renderLiveTagInbox();
        renderLiveTagPreview();
      } catch (err) {
        toast(err.message || _t("live_tag_import.invalid_file", "Datei konnte nicht gelesen werden."), "error");
      }
    });

    document.getElementById("btnLiveTagUseCurrentK1")?.addEventListener("click", () => {
      const t = window.DavidPlayer?.getCurrentTime?.() || 0;
      const el = document.getElementById("liveTagKickoff1Input");
      if (el) el.value = String(Math.round(t));
    });
    document.getElementById("btnLiveTagUseCurrentK2")?.addEventListener("click", () => {
      const t = window.DavidPlayer?.getCurrentTime?.() || 0;
      const el = document.getElementById("liveTagKickoff2Input");
      if (el) el.value = String(Math.round(t));
    });

    document.getElementById("btnLiveTagDoImport")?.addEventListener("click", async (ev) => {
      const btn = ev.currentTarget;
      const targetVideoId = Number(document.getElementById("liveTagVideoSelect")?.value || state.video?.id || 0);
      if (!targetVideoId) {
        toast(_t("live_tag_import.no_video", "Bitte zuerst ein Ziel-Video auswählen."), "error");
        return;
      }
      if (!liveTagSelectedPacket) {
        toast(_t("live_tag_import.select_source_first", "Bitte zuerst Live-Tags aus dem Posteingang oder einer Datei wählen."), "error");
        return;
      }
      const k1 = parseClockOrSeconds(document.getElementById("liveTagKickoff1Input")?.value, 0);
      const k2Raw = String(document.getElementById("liveTagKickoff2Input")?.value || "").trim();
      const k2 = k2Raw ? parseClockOrSeconds(k2Raw, null) : null;
      const preRoll = Number(document.getElementById("liveTagPreRollInput")?.value ?? 5);
      const postRoll = Number(document.getElementById("liveTagPostRollInput")?.value ?? 4);

      btn.disabled = true;
      try {
        const res = await window.DavidAPI.importLiveTagsToVideo(targetVideoId, {
          packet: liveTagSelectedPacket,
          video_kickoff_1: k1,
          video_kickoff_2: k2,
          pre_roll: preRoll,
          post_roll: postRoll,
          inbox_id: liveTagSelectedInboxId || undefined,
        });
        const imported = Number(res?.imported_count ?? res?.clips_created?.length ?? 0);
        toast(_t("live_tag_import.import_success", "✅ {count} Szenen ins Video importiert!").replace("{count}", String(imported)), "success");
        window.DavidModals.closeModal("liveTagImportModal");
        if (state.video && Number(state.video.id) === targetVideoId) {
          await refreshVideoData();
        } else {
          await enterWorkspace({
            mode: state.mode,
            topic: state.topic,
            teamId: state.teamId,
            focusPlayerId: state.focusPlayerId,
            videoId: targetVideoId,
          });
          window.DavidWelcome?.hide?.();
        }
      } catch (err) {
        toast(err.message || _t("live_tag_import.import_failed", "Live-Tag-Import fehlgeschlagen."), "error");
      } finally {
        btn.disabled = false;
      }
    });
  }

  async function boot() {
    window.DavidGuard?.installGlobalHandlers?.(toast, (info) => window.DavidBugReport?.open?.(info));
    window.DavidBugReport?.init?.({ getState: () => state, toast });

    window.DavidPlayer.init({
      onTimeUpdate: (t) => window.DavidTimeline.updatePlayhead(t),
      getActiveClip: () => getSelectedClip(),
      getFreezeDrawings: () => state.drawings.filter((d) => Number(d.freeze_duration || 0) >= 0.3),
      onPlaylistSelect: (c) => selectClip(c, false),
      onVideoError: (msg) => toast(msg, "error"),
    });

    window.DavidCanvas.init({
      toast,
      getCurrentTime: () => window.DavidPlayer.getCurrentTime(),
      onSaveDrawing: async (payload) => {
        if (!state.video) {
          toast("Kein Video geladen.", "error");
          return null;
        }
        const created = await window.DavidAPI.createDrawing(state.video.id, payload);
        state.drawings.push(created);
        window.DavidCanvas.setDrawings(state.drawings);
        updateDrawerIndicators();
        return created;
      },
      onUpdateDrawing: async (id, payload) => {
        const updated = await window.DavidAPI.updateDrawing(id, payload);
        const idx = state.drawings.findIndex((d) => d.id === updated.id);
        if (idx >= 0) state.drawings[idx] = updated;
        window.DavidCanvas.setDrawings(state.drawings);
        updateDrawerIndicators();
        return updated;
      },
      onDeleteDrawing: async (id) => {
        await window.DavidAPI.deleteDrawing(id);
        state.drawings = state.drawings.filter((d) => d.id !== id);
        window.DavidCanvas.setDrawings(state.drawings);
        updateDrawerIndicators();
      },
      onSaveCrop: async (cropObj) => {
        await saveCropToActiveClip(cropObj);
      },
    });

    window.DavidTimeline.init({
      onSeek: (t) => window.DavidPlayer.seek(t),
      onSelectClip: (c) => selectClip(c, true, { switchToClipsTab: true }),
      onTrimClip: async (clip) => {
        try {
          const dur = Math.max(0.5, clip.end_time - clip.start_time);
          const updated = await window.DavidAPI.updateClip(clip.id, {
            start_time: clip.start_time,
            end_time: clip.end_time,
            learn_timing: true,
            pre_roll: dur * 0.65,
            post_roll: dur * 0.35,
          });
          const idx = state.clips.findIndex((x) => x.id === updated.id);
          if (idx >= 0) state.clips[idx] = updated;
          renderClipEditor();
          renderClipsList();
          renderStats(currentProfile());
          toast("Clip-Länge angepasst & gelernt 🧠", "success");
          return true;
        } catch (err) {
          toast(err.message || "Clip-Länge konnte nicht gespeichert werden.", "error");
          return false;
        }
      },
    });

    window.DavidShotChart.init(async (shot) => {
      const c = getSelectedClip();
      if (!c) {
        window.DavidShotChart.setSelection(null, "", "");
        toast("Wähle zuerst einen Clip aus, um das Wurfbild zu speichern.");
        return;
      }
      try {
        c.shot_zone = shot.shot_zone;
        c.shot_origin = shot.shot_origin;
        c.shot_outcome = shot.shot_outcome;
        const updated = await window.DavidAPI.updateClip(c.id, shot);
        const idx = state.clips.findIndex((x) => x.id === updated.id);
        if (idx >= 0) state.clips[idx] = updated;
        window.DavidShotChart.setClips(state.clips);
        renderStats(currentProfile());
      } catch (err) {
        toast(err.message || "Wurfbild konnte nicht gespeichert werden.", "error");
      }
    });

    const openProjectFlow = async (proj) => {
      const full = await window.DavidProjects.setActiveProject(proj.id);
      state.onlyProjectClips = Boolean((full?.clip_ids || []).length > 0);
      syncProjectFilterBar();
      const vidId = full?.last_video_id || (full?.video_ids || [])[0];
      if (!vidId) {
        toast("Dieses Projekt hat noch kein Video – bitte im Schnellstart oder in der Werkbank ein Video hinzufügen.");
        return;
      }
      const ok = await enterWorkspace({
        mode: full.mode || "full",
        topic: full.topic || "spielzuege",
        teamId: full.team_id || state.teamId,
        focusPlayerId: full.focus_player_id || null,
        videoId: vidId,
      });
      if (ok !== false) {
        window.DavidWelcome?.hide?.();
        if (full.last_timestamp > 1) {
          setTimeout(() => window.DavidPlayer?.seek?.(Number(full.last_timestamp)), 350);
        }
        toast(`📂 ${full.name}${full.last_timestamp > 1 ? ` (ab ${window.DavidProjects.formatClock(full.last_timestamp)})` : ""}`, "success");
      }
    };

    window.DavidWelcome.init({
      toast,
      getState: () => state,
      onStart: enterWorkspace,
      onOpenProject: openProjectFlow,
      onOpenTeamManager: (tid) => window.DavidModals.openTeamManager(tid),
      onOpenArchive: () => window.DavidArchive?.open(),
      onOpenSettings: (tab) => openSettings(tab),
      onOpenMobileUpload: (tid) => openMobileUploadModal(tid),
    });
    window.DavidShowcase?.init?.({ toast, getState: () => state });
    window.DavidHelp?.init({
      toast,
      getState: () => state,
      onAction: async (action) => {
        const welcomeOpen = !document.getElementById("welcomeOverlay")?.classList.contains("hidden");
        const closeWelcomeIfVideo = () => {
          if (state.video) window.DavidWelcome.hide();
        };
        const ensureVideo = (msg) => {
          if (!state.video) {
            toast(msg);
            window.DavidWelcome.show(state, false);
            return false;
          }
          closeWelcomeIfVideo();
          return true;
        };
        const openViewMenu = () => {
          closeAllTopbarMenus();
          const menu = document.getElementById("menuView");
          const trigger = document.getElementById("btnMenuView");
          if (menu) menu.classList.remove("hidden");
          if (trigger) trigger.setAttribute("aria-expanded", "true");
        };
        switch (action) {
          case "open_showcase":
          case "open_showcase_scenes":
          case "open_showcase_design":
          case "open_showcase_cards":
          case "open_showcase_export": {
            const stepMap = { open_showcase_scenes: "scenes", open_showcase_design: "design", open_showcase_cards: "cards", open_showcase_export: "export" };
            window.DavidWelcome?.hide?.();
            await window.DavidShowcase?.open?.({ playerId: state.focusPlayerId, step: stepMap[action] || null });
            return { ok: true };
          }
          case "open_welcome":
          case "open_welcome_add_video":
          case "open_welcome_labels":
            window.DavidWelcome.show(state, Boolean(state.video));
            return { ok: true };
          case "open_setup_wizard":
            window.DavidSetupWizard?.open?.(true);
            return { ok: true };
          case "open_settings_profile":
            openSettings("profile");
            return { ok: true };
          case "open_settings_performance":
            openSettings("performance");
            return { ok: true };
          case "open_settings_storage":
            openSettings("storage");
            return { ok: true };
          case "open_settings_kabine":
            openSettings("kabine");
            return { ok: true };
          case "open_settings_system":
            openSettings("system");
            return { ok: true };
          case "open_session_builder":
            window.DavidSessionBuilder?.openHub?.("builder");
            return { ok: true };
          case "open_session_list":
            window.DavidSessionBuilder?.openHub?.("list");
            return { ok: true };
          case "open_session_tablet":
            window.DavidSessionBuilder?.openHub?.("tablet");
            return { ok: true };
          case "open_session_exports":
            window.DavidSessionBuilder?.openHub?.("exports");
            return { ok: true };
          case "open_mobile_upload":
            await openMobileUploadModal(state.teamId);
            return { ok: true };
          case "open_live_tag_modal":
            await openLiveTagModal("qr");
            return { ok: true };
          case "open_live_tag_import":
            await openLiveTagModal("import");
            return { ok: true };
          case "open_bug_report":
            window.DavidBugReport?.open?.();
            return { ok: true };
          case "open_teams":
            window.DavidModals.openTeamManager(state.teamId, "players");
            return { ok: true };
          case "open_plays":
            window.DavidModals.openTeamManager(state.teamId, "plays", "own");
            return { ok: true };
          case "open_opponent_plays":
            window.DavidModals.openTeamManager(state.teamId, "plays", "opponent");
            return { ok: true };
          case "open_analyze":
            if (!ensureVideo("Lade zuerst ein Video, um die Auto-Analyse zu starten.")) {
              return { ok: false, needsVideo: true };
            }
            window.DavidModals.openAnalyzeModal();
            return { ok: true };
          case "open_unknown_players":
            if (!ensureVideo("Lade zuerst ein Video und führe eine Tiefen-Analyse (Stufe B) aus.")) {
              return { ok: false, needsVideo: true };
            }
            if ((state.unknownCandidates || []).length > 0) {
              document.getElementById("btnOpenUnknownPlayers")?.click();
              return { ok: true };
            }
            window.DavidModals.openAnalyzeModal();
            return { ok: true, info: "Aktuell keine offenen Spieler-Kandidaten – starte hier bei Bedarf die Tiefen-Analyse (Stufe B)." };
          case "open_lineup":
            if (!ensureVideo("Lade zuerst ein Video, um die Spieltags-Aufstellung zu öffnen.")) {
              return { ok: false, needsVideo: true };
            }
            window.DavidModals.openLineupModal();
            return { ok: true };
          case "open_season":
            window.DavidSeason?.open({ teamId: state.teamId, focusPlayerId: state.focusPlayerId });
            return { ok: true };
          case "open_archive":
            window.DavidArchive?.open();
            return { ok: true };
          case "open_export":
            if (!ensureVideo("Lade zuerst ein Video, um Clips zu exportieren.")) {
              return { ok: false, needsVideo: true };
            }
            window.DavidModals.openExportModal();
            return { ok: true };
          case "open_learning":
            window.DavidModals.openLearningModal();
            return { ok: true };
          case "open_draw_tools":
            if (!ensureVideo("Lade zuerst ein Video, um Taktik-Zeichnungen zu erstellen.")) {
              return { ok: false, needsVideo: true };
            }
            setDrawDrawerOpen(true);
            return { ok: true };
          case "open_stints_bar":
            if (!ensureVideo("Lade zuerst ein Video, um Ein-/Auswechslungen zu erfassen.")) {
              return { ok: false, needsVideo: true };
            }
            setOnCourtDrawerOpen(true);
            return { ok: true };
          case "focus_sidebar_mark":
            if (!ensureVideo("Lade zuerst ein Video, um Szenen zu markieren.")) {
              return { ok: false, needsVideo: true };
            }
            switchSidebarTab("mark");
            return { ok: true };
          case "focus_sidebar_clips":
            if (!ensureVideo("Lade zuerst ein Video, um Clips zu bearbeiten.")) {
              return { ok: false, needsVideo: true };
            }
            switchSidebarTab("clips");
            return { ok: true };
          case "focus_sidebar_extras":
            if (!ensureVideo("Lade zuerst ein Video, um Zusatz-Werkzeuge zu öffnen.")) {
              return { ok: false, needsVideo: true };
            }
            switchSidebarTab("extras");
            return { ok: true };
          case "focus_sidebar_stats":
            if (!ensureVideo("Lade zuerst ein Video, um Live-Werte zu sehen.")) {
              return { ok: false, needsVideo: true };
            }
            switchSidebarTab("stats");
            return { ok: true };
          case "focus_timeline":
            if (!ensureVideo("Lade zuerst ein Video, um die Timeline zu nutzen.")) {
              return { ok: false, needsVideo: true };
            }
            return { ok: true };
          case "open_view_menu":
            closeWelcomeIfVideo();
            openViewMenu();
            return { ok: true };
          case "start_calibration":
            if (!ensureVideo("Lade zuerst ein Video, um das Spielfeld zu kalibrieren.")) {
              return { ok: false, needsVideo: true };
            }
            setDrawDrawerOpen(true);
            document.getElementById("btnCalibrateCourt")?.click();
            return { ok: true };
          case "switch_instagram":
            if (state.video && !welcomeOpen) {
              state.mode = "instagram";
              state.showAllOverride = false;
              applyProfileUI();
              switchSidebarTab("mark");
              toast("📱 Instagram / Promo-Modus aktiviert!");
            } else {
              window.DavidWelcome.show({ ...state, mode: "instagram" }, Boolean(state.video));
              document.querySelector("#roleCards [data-mode='instagram']")?.click();
            }
            return { ok: true };
          case "switch_goalkeeper":
            if (state.video) {
              closeWelcomeIfVideo();
              state.mode = "goalkeeper";
              state.showAllOverride = false;
              applyProfileUI();
              switchSidebarTab("mark");
              toast("🧤 Torwart-Trainer-Modus aktiviert!");
            } else {
              window.DavidWelcome.show({ ...state, mode: "goalkeeper" }, false);
              document.querySelector("#roleCards [data-mode='goalkeeper']")?.click();
            }
            return { ok: true };
          case "switch_player_focus":
            if (state.video) {
              closeWelcomeIfVideo();
              state.mode = "player_focus";
              state.showAllOverride = false;
              applyProfileUI();
              switchSidebarTab("mark");
              toast("⭐ Eltern / Einzelspieler-Modus aktiviert!");
            } else {
              window.DavidWelcome.show({ ...state, mode: "player_focus" }, false);
              document.querySelector("#roleCards [data-mode='player_focus']")?.click();
            }
            return { ok: true };
          case "switch_coach_scouting":
            if (state.video) {
              closeWelcomeIfVideo();
              state.mode = "coach_topic";
              state.topic = "gegner";
              state.showAllOverride = false;
              applyProfileUI();
              switchSidebarTab("extras");
              toast("🎯 Gegner-Scouting-Ansicht aktiviert!");
            } else {
              window.DavidWelcome.show({ ...state, mode: "coach_topic", topic: "gegner" }, false);
            }
            return { ok: true };
          default:
            return { ok: true };
        }
      },
    });
    window.DavidArchive?.init({
      toast,
      getState: () => state,
      onJobStarted: () => startBgJobsPolling(),
      onDataChanged: async () => {
        await window.DavidWelcome.refreshData();
        if (state.video) {
          state.video = await window.DavidAPI.getVideo(state.video.id).catch(() => state.video);
          document.getElementById("archiveStreamBanner")?.classList.toggle("hidden", state.video.availability_state !== "archived");
        }
      },
      onOpenVideo: async (v) => {
        await enterWorkspace({
          mode: state.mode,
          topic: state.topic,
          teamId: v.team_id || state.teamId,
          focusPlayerId: state.focusPlayerId,
          videoId: v.id,
        });
        window.DavidWelcome.hide();
      },
    });

    window.DavidModals.init({
      toast,
      getState: () => state,
      getFilteredClips,
      onTeamsChanged: async () => {
        await window.DavidWelcome.refreshData();
        if (state.teamId) {
          await loadTeamEntities(state.teamId);
          await refreshLineupAndStints();
          applyProfileUI();
        }
      },
      onLineupChanged: async () => {
        await refreshLineupAndStints();
        if (state.video) {
          const clips = await window.DavidAPI.listClips(state.video.id).catch(() => state.clips);
          state.clips = clips;
          renderClipsList();
        }
      },
      onJobStarted: () => {
        startBgJobsPolling();
      },
      onAnalysisComplete: async () => {
        state.unknownBannerDismissedForVideo = null;
        await refreshVideoData();
        const pending = (state.unknownPlayers || []).filter((u) => u.status === "pending");
        if (pending.length > 0) {
          toast(`${pending.length} unbekannte Trikotnummer(n) erkannt – oben im Banner zuordnen!`);
        }
      },
      onUnknownResolved: async () => {
        if (state.teamId) await loadTeamEntities(state.teamId);
        await refreshVideoData();
        return state.unknownPlayers;
      },
      onQuickPlayerCreated: async (created) => {
        await window.DavidWelcome.refreshData();
        if (state.teamId) await loadTeamEntities(state.teamId);
        const sel = document.getElementById("clipPlayerSelect");
        if (sel) sel.value = String(created.id);
        applyProfileUI();
      },
    });

    if (window.DavidSeason && typeof window.DavidSeason.init === "function") {
      window.DavidSeason.init({ getState: () => state, toast });
    }
    if (window.DavidSessionBuilder && typeof window.DavidSessionBuilder.init === "function") {
      window.DavidSessionBuilder.init({
        getState: () => state,
        getFilteredClips,
        onJobStarted: () => startBgJobsPolling(),
        toast,
      });
    }
    if (window.DavidInstagram && typeof window.DavidInstagram.init === "function") {
      window.DavidInstagram.init({
        getState: () => state,
        getFilteredClips,
        onJobStarted: () => startBgJobsPolling(),
        toast,
      });
    }

    const syncProjectFilterBar = () => {
      const bar = document.getElementById("projectClipFilterBar");
      const activeProj = window.DavidProjects?.getActiveProject?.();
      if (!bar) return;
      bar.classList.toggle("hidden", !activeProj);
      document.getElementById("btnFilterProjectClipsOnly")?.classList.toggle("active", Boolean(state.onlyProjectClips));
      document.getElementById("btnFilterAllVideoClips")?.classList.toggle("active", !state.onlyProjectClips);
    };

    if (window.DavidProjects && typeof window.DavidProjects.init === "function") {
      window.DavidProjects.init({
        getState: () => state,
        toast,
        onOpenProject: openProjectFlow,
        onSwitchProjectVideo: async (proj, videoId) => {
          if (!proj || !videoId) return;
          await window.DavidAPI.updateProject(proj.id, { last_video_id: Number(videoId), last_timestamp: 0 }).catch(() => {});
          await window.DavidProjects.setActiveProject(proj.id);
          const ok = await enterWorkspace({
            mode: proj.mode || state.mode || "full",
            topic: proj.topic || state.topic || "spielzuege",
            teamId: proj.team_id || state.teamId,
            focusPlayerId: proj.focus_player_id || null,
            videoId: Number(videoId),
          });
          if (ok !== false) {
            toast(`🎬 Video im Projekt gewechselt.`, "success");
          }
        },
        onProjectChanged: () => {
          syncProjectFilterBar();
          renderClipsList();
        },
      });
    }
    if (window.DavidAutoEvents && typeof window.DavidAutoEvents.init === "function") {
      window.DavidAutoEvents.init({
        getVideo: () => state.video,
        getSelectedClip: () => getSelectedClip(),
        getPlays: () => state.plays || [],
        getCurrentTime: () => Number(window.DavidPlayer?.getCurrentTime?.() || 0),
        onSeek: (t) => window.DavidPlayer?.seek?.(Number(t || 0)),
        onMarkersUpdated: async () => {
          await refreshVideoData();
        },
        onClipsUpdated: async () => {
          await refreshVideoData();
        },
        onStartCalibration: () => {
          document.getElementById("btnStartCalibration")?.click();
        },
        toast,
      });
    }
    if (window.DavidPrepWorkbench && typeof window.DavidPrepWorkbench.init === "function") {
      window.DavidPrepWorkbench.init({
        getState: () => state,
        toast,
        onQueueUpdated: (st) => {
          window.DavidWelcome?.renderPillarPrep?.(st);
        },
        onTeamsChanged: async () => {
          await window.DavidWelcome?.refreshData?.();
          if (state.teamId) await loadTeamEntities(state.teamId);
        },
      });
    }
    if (window.DavidPlayerInbox && typeof window.DavidPlayerInbox.init === "function") {
      window.DavidPlayerInbox.init({
        toast,
        onChanged: (cnt) => {
          window.DavidWelcome?.renderPillarInbox?.(cnt);
        },
        onJumpToVideo: async (videoId, ts) => {
          const ok = await enterWorkspace({
            mode: state.mode || "full",
            topic: state.topic || "spielzuege",
            teamId: state.teamId,
            videoId,
          });
          if (ok !== false) {
            window.DavidWelcome?.hide?.();
            if (ts > 0) setTimeout(() => window.DavidPlayer?.seek?.(Number(ts)), 350);
          }
        },
      });
    }

    document.getElementById("btnFilterProjectClipsOnly")?.addEventListener("click", () => {
      state.onlyProjectClips = true;
      syncProjectFilterBar();
      renderClipsList();
    });
    document.getElementById("btnFilterAllVideoClips")?.addEventListener("click", () => {
      state.onlyProjectClips = false;
      syncProjectFilterBar();
      renderClipsList();
    });
    document.getElementById("btnOpenPrepWorkbench")?.addEventListener("click", () => {
      closeTopbarMenus();
      window.DavidPrepWorkbench?.open?.();
    });
    document.getElementById("btnOpenPlayerInbox")?.addEventListener("click", () => {
      closeTopbarMenus();
      window.DavidPlayerInbox?.open?.({ videoId: state.video?.id || undefined });
    });

    // Instant (<0.2s) Index Extraction Popover
    document.getElementById("btnOpenIndexExtract")?.addEventListener("click", () => {
      const pop = document.getElementById("indexExtractPopover");
      if (!pop) return;
      pop.classList.toggle("hidden");
      if (!pop.classList.contains("hidden")) {
        document.getElementById("indexExtractJerseyInput")?.focus();
      }
    });
    document.getElementById("btnCloseIndexExtract")?.addEventListener("click", () => {
      document.getElementById("indexExtractPopover")?.classList.add("hidden");
    });
    const runIndexExtract = async (payload) => {
      if (!state.video) {
        toast("Bitte zuerst ein Video öffnen.", "error");
        return;
      }
      const statusEl = document.getElementById("indexExtractStatus");
      const activeProj = window.DavidProjects?.getActiveProject?.();
      try {
        const res = await window.DavidAPI.extractClipsFromIndex(state.video.id, {
          ...payload,
          ...(activeProj ? { project_id: activeProj.id } : {}),
        });
        if (statusEl) {
          statusEl.textContent = `⚡ ${res.extracted_count} neu, ${res.reused_count} vorhanden (${res.duration_ms} ms)`;
        }
        if (activeProj && (res.clip_ids || []).length) {
          await window.DavidProjects.setActiveProject(activeProj.id);
        }
        await refreshVideoData();
        renderClipsList();
        if (res.matching_tracks === 0) {
          toast("Keine passenden Spuren im Index gefunden. Prüfe die Video-Vorbereitung.", "error");
        } else {
          toast(`⚡ ${res.extracted_count} Szenen sofort aus dem Index abgerufen (${res.duration_ms} ms)!`, "success");
        }
      } catch (err) {
        toast(err.message || "Index-Abruf fehlgeschlagen.", "error");
      }
    };
    document.getElementById("btnDoExtractJersey")?.addEventListener("click", () => {
      const raw = document.getElementById("indexExtractJerseyInput")?.value.trim();
      if (!raw) {
        toast("Bitte Trikotnummer eingeben (z. B. 8).", "error");
        return;
      }
      runIndexExtract({ jersey_number: Number(raw) });
    });
    document.getElementById("btnDoExtractOpponent")?.addEventListener("click", () => {
      runIndexExtract({ team_label: "opponent" });
    });

    // Playback throttle heartbeat + active project timestamp auto-resume
    const vEl = document.getElementById("videoEl");
    if (vEl) {
      let lastHb = 0;
      vEl.addEventListener("timeupdate", () => {
        const now = Date.now();
        if (!vEl.paused && now - lastHb > 4000) {
          lastHb = now;
          window.DavidAPI.sendPlaybackHeartbeat().catch(() => {});
          if (state.video && window.DavidProjects?.getActiveProject?.()) {
            window.DavidProjects.scheduleResumeSave(state.video.id, vEl.currentTime || 0);
          }
        }
      });
      vEl.addEventListener("pause", () => {
        if (state.video && window.DavidProjects?.getActiveProject?.()) {
          window.DavidProjects.scheduleResumeSave(state.video.id, vEl.currentTime || 0);
        }
      });
    }

    if (window.DavidSettings && typeof window.DavidSettings.init === "function") {
      window.DavidSettings.init({
        getState: () => state,
        toast,
        onSettingsChanged: (nextSettings) => {
          if (nextSettings) state.settings = nextSettings;
          if (state.settingsMeta && nextSettings?.setup?.setup_completed) {
            state.settingsMeta.needs_wizard = false;
          }
          applySettingsToWelcomeIfVisible(state.settings);
          window.DavidArchive?.refresh?.();
          refreshDiskWarnDot();
        },
        onTeamImported: async () => {
          await window.DavidWelcome?.refreshData?.();
          if (state.teamId) await loadTeamEntities(state.teamId);
        },
        openTeamManager: (tid) => window.DavidModals.openTeamManager(tid || state.teamId),
        openWizard: () => {
          window.DavidSettings?.close?.();
          window.DavidSetupWizard?.open?.(true);
        },
        openImprint,
      });
    }
    if (window.DavidSetupWizard && typeof window.DavidSetupWizard.init === "function") {
      window.DavidSetupWizard.init({
        getState: () => state,
        toast,
        onSettingsChanged: (nextSettings) => {
          if (nextSettings) state.settings = nextSettings;
          if (state.settingsMeta) state.settingsMeta.needs_wizard = false;
          applySettingsToWelcomeIfVisible(state.settings);
          refreshDiskWarnDot();
        },
        onTeamImported: async () => {
          await window.DavidWelcome?.refreshData?.();
        },
        openImprint,
      });
    }

    bindControls();

    // Global instant language switching (Topbar dropdown + any [data-lang-switch] pills)
    document.getElementById("topbarLangSelect")?.addEventListener("change", (ev) => {
      window.DavidI18n?.setLanguage?.(ev.target.value, { persistServer: true });
    });
    document.addEventListener("click", (ev) => {
      const btn = ev.target?.closest?.("[data-lang-switch]");
      if (!btn || btn.closest("#settingsModalBody")) return;
      const nextLang = btn.dataset.langSwitch;
      if (nextLang) {
        window.DavidI18n?.setLanguage?.(nextLang, { persistServer: true });
      }
    });

    // Live re-render everything on language switch (zero reload, zero state loss)
    window.DavidI18n?.onChange?.(() => {
      try { applyProfileUI(); } catch (_e) {}
      try { renderDropdowns(); } catch (_e) {}
      try { renderClipEditor(); } catch (_e) {}
      try { renderBgJobsUI(); } catch (_e) {}
      try { renderDeepAnalysisBanner(state.bgJobs); } catch (_e) {}
      try { window.DavidShotChart?.render?.(); } catch (_e) {}
      try { window.DavidWelcome?.refreshLang?.(); } catch (_e) {}
      try { window.DavidSettings?.refreshLang?.(); } catch (_e) {}
      try { window.DavidSetupWizard?.refreshLang?.(); } catch (_e) {}
      try { window.DavidSessionBuilder?.refreshLang?.(); } catch (_e) {}
      try { window.DavidArchive?.refreshLang?.(); } catch (_e) {}
      try { window.DavidSeason?.refreshLang?.(); } catch (_e) {}
      try { window.DavidInstagram?.renderPreview?.(); } catch (_e) {}
      try { window.DavidHelp?.refreshLang?.(); } catch (_e) {}
      try { window.DavidBugReport?.refreshLang?.(); } catch (_e) {}
      try {
        if (!document.getElementById("mobileUploadModal")?.classList.contains("hidden")) {
          renderLanBanner(document.getElementById("mobileUploadNetBanner"), mobileUploadNet);
        }
        if (!document.getElementById("liveTagImportModal")?.classList.contains("hidden")) {
          renderLanBanner(document.getElementById("liveTagNetBanner"), liveTagNet);
          renderLiveTagPreview();
        }
      } catch (_e) {}
    });

    startBgJobsPolling();

    const [prefs, settingsRes] = await Promise.all([
      window.DavidAPI.getPreferences().catch(() => ({})),
      window.DavidAPI.getSettings().catch(() => null),
    ]);
    state.settings = settingsRes?.settings || null;
    state.settingsMeta = settingsRes?.meta || null;

    // Initialize i18n with saved server language (or localStorage / browser fallback)
    const savedLang = state.settings?.defaults?.language || null;
    if (window.DavidI18n?.init) {
      await window.DavidI18n.init(savedLang);
    }

    if (state.settingsMeta?.disk_free_gb !== undefined) {
      updateSettingsWarnDot(state.settingsMeta.disk_free_gb);
    } else {
      refreshDiskWarnDot();
    }

    const searchParams = new URLSearchParams(window.location.search || "");
    const forceWelcome = searchParams.get("welcome") === "1";
    const autoOpenLast = Boolean(
      state.settings?.defaults?.auto_open_last_video ??
      state.settings?.profile?.auto_open_last_video
    );

    const defSettings = state.settings?.defaults || {};
    const defaultModeFromSettings = mapBackendRoleToUiMode(defSettings.default_role);
    const initialMode = prefs.last_mode || defaultModeFromSettings || "full";
    const initialTopic = prefs.last_topic || defSettings.default_topic || "spielzuege";
    const initialTeamId = prefs.last_team_id || defSettings.default_team_id || null;

    if (!forceWelcome && !state.settingsMeta?.needs_wizard && autoOpenLast && (prefs.last_project_id || prefs.last_video_id)) {
      if (prefs.last_project_id && window.DavidProjects?.setActiveProject) {
        try {
          const fullProj = await window.DavidProjects.setActiveProject(Number(prefs.last_project_id));
          const pVidId = fullProj?.last_video_id || (fullProj?.video_ids || [])[0];
          if (pVidId) {
            state.onlyProjectClips = Boolean((fullProj?.clip_ids || []).length > 0);
            const res = await enterWorkspace({
              mode: fullProj.mode || initialMode,
              topic: fullProj.topic || initialTopic,
              teamId: fullProj.team_id || initialTeamId,
              focusPlayerId: fullProj.focus_player_id || prefs.last_focus_player_id || null,
              videoId: Number(pVidId),
            });
            if (res !== false) {
              window.DavidWelcome.hide();
              if (Number(fullProj.last_timestamp || 0) > 1) {
                setTimeout(() => window.DavidPlayer?.seek?.(Number(fullProj.last_timestamp)), 350);
              }
              return;
            }
          }
        } catch (_e) {
          window.DavidProjects?.clearActiveProject?.();
        }
      }
      if (prefs.last_video_id) {
        try {
          const res = await enterWorkspace({
            mode: initialMode,
            topic: initialTopic,
            teamId: initialTeamId,
            focusPlayerId: prefs.last_focus_player_id || null,
            videoId: prefs.last_video_id,
          });
          if (res !== false) {
            window.DavidWelcome.hide();
            return;
          }
        } catch (_e) {
          // Fallback to Welcome screen below
        }
      }
    }

    await window.DavidWelcome.show(
      {
        mode: initialMode,
        topic: initialTopic,
        teamId: initialTeamId,
        focusPlayerId: prefs.last_focus_player_id || null,
        videoId: prefs.last_video_id || null,
      },
      false
    );

    if (state.settingsMeta?.needs_wizard && window.DavidSetupWizard?.open) {
      window.DavidSetupWizard.open(false);
    }
  }

  document.addEventListener("DOMContentLoaded", boot);
})();
