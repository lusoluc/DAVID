/* Säule 1: Named Projects, Auto-Resume & Longitudinal Club/Age-Group History */
window.DavidProjects = (() => {
  let projects = [];
  let activeProject = null;
  let allVideosCache = [];
  let onOpenProject = async () => {};
  let onSwitchProjectVideo = async () => {};
  let onProjectChanged = () => {};
  let toast = () => {};
  let getState = () => ({});
  let saveTimer = null;
  let npSelectedIds = new Set();

  const KIND_META = {
    opponent: { icon: "🎯", key: "projects.kind_opponent", fallback: "Gegner-Analyse" },
    training: { icon: "🏋️", key: "projects.kind_training", fallback: "Training" },
    team_weakness: { icon: "🔍", key: "projects.kind_weakness", fallback: "Schwächen" },
    goalkeeper: { icon: "🧤", key: "projects.kind_goalkeeper", fallback: "Torwart" },
    showcase: { icon: "⭐", key: "projects.kind_showcase", fallback: "Showcase" },
    instagram: { icon: "📱", key: "projects.kind_instagram", fallback: "Instagram" },
    custom: { icon: "📂", key: "projects.kind_custom", fallback: "Aufgabe" },
  };

  const STATUS_META = {
    open: { cls: "blue", key: "projects.status_open", fallback: "Offen" },
    in_progress: { cls: "gold", key: "projects.status_in_progress", fallback: "In Arbeit" },
    ready: { cls: "green", key: "projects.status_ready", fallback: "Fertig" },
    done: { cls: "muted", key: "projects.status_done", fallback: "Erledigt" },
  };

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

  function formatClock(sec) {
    const s = Math.max(0, Math.floor(Number(sec || 0)));
    const m = Math.floor(s / 60);
    const r = s % 60;
    return `${m}:${String(r).padStart(2, "0")}`;
  }

  function kindLabel(kind) {
    const m = KIND_META[kind] || KIND_META.custom;
    return `${m.icon} ${_t(m.key, m.fallback)}`;
  }

  function statusBadge(status) {
    const m = STATUS_META[status] || STATUS_META.open;
    return `<span class="pillar-status-pill is-${esc(m.cls)}">${esc(_t(m.key, m.fallback))}</span>`;
  }

  async function refresh() {
    try {
      projects = await window.DavidAPI.listProjects(true);
      if (activeProject) {
        const fresh = projects.find((p) => Number(p.id) === Number(activeProject.id));
        if (fresh) {
          activeProject = { ...fresh, clip_ids: activeProject.clip_ids || [] };
        }
      }
      renderTopbarPill();
    } catch (_e) {
      projects = [];
    }
    return projects;
  }

  function getActiveProject() {
    return activeProject;
  }

  function getProjects() {
    return projects;
  }

  async function setActiveProject(projectId) {
    if (!projectId) {
      activeProject = null;
      renderTopbarPill();
      window.DavidAPI.savePreferences?.({ last_project_id: null }).catch?.(() => {});
      onProjectChanged(null);
      return null;
    }
    const full = await window.DavidAPI.getProject(projectId);
    activeProject = full;
    renderTopbarPill();
    window.DavidAPI.savePreferences?.({ last_project_id: Number(full.id) }).catch?.(() => {});
    onProjectChanged(activeProject);
    return activeProject;
  }

  function clearActiveProject() {
    activeProject = null;
    renderTopbarPill();
    window.DavidAPI.savePreferences?.({ last_project_id: null }).catch?.(() => {});
    onProjectChanged(null);
  }

  function renderTopbarPill() {
    const pill = document.getElementById("activeProjectPill");
    const txt = document.getElementById("activeProjectPillText");
    if (!pill || !txt) return;
    if (!activeProject) {
      pill.classList.add("hidden");
      return;
    }
    const m = KIND_META[activeProject.kind] || KIND_META.custom;
    const vc = Number(activeProject.video_count || (activeProject.video_ids || []).length || 0);
    const suffix = vc > 1 ? ` (${vc})` : "";
    txt.textContent = `${m.icon} ${activeProject.name}${suffix}`;
    pill.title = activeProject.next_step_note
      ? `${activeProject.name} — ${activeProject.next_step_note}`
      : activeProject.name;
    pill.classList.remove("hidden");
  }

  function scheduleResumeSave(videoId, timestampSec) {
    if (!activeProject || !videoId) return;
    clearTimeout(saveTimer);
    saveTimer = setTimeout(async () => {
      try {
        const updated = await window.DavidAPI.updateProject(activeProject.id, {
          last_video_id: Number(videoId),
          last_timestamp: Math.max(0, Number(timestampSec || 0)),
          status: activeProject.status === "open" ? "in_progress" : activeProject.status,
        });
        activeProject = updated;
        renderTopbarPill();
      } catch (_e) {
        // non-blocking auto-resume save
      }
    }, 1500);
  }

  function renderNewProjectVideos() {
    const listEl = document.getElementById("npVideoChecklist");
    if (!listEl) return;
    if (allVideosCache.length === 0) {
      listEl.innerHTML = `<div class="small muted">${esc(_t("projects.no_videos_yet", "Noch keine Videos vorhanden – klicke oben auf „⚡ Videos vom PC wählen“ oder starte erst ohne Video."))}</div>`;
      return;
    }
    listEl.innerHTML = allVideosCache
      .map((v) => {
        const checked = npSelectedIds.has(Number(v.id)) ? "checked" : "";
        const idxBadge =
          v.analysis_status === "indexed"
            ? `<span class="pillar-status-pill is-green">Index ✓</span>`
            : v.analysis_status === "partial"
            ? `<span class="pillar-status-pill is-gold">Pausiert</span>`
            : "";
        const sub = [v.opponent_club || v.opponent, v.opponent_team_level, v.match_date].filter(Boolean).join(" · ");
        return `
          <label class="np-video-row">
            <input type="checkbox" value="${v.id}" class="np-video-chk" ${checked}>
            <div style="flex:1;min-width:0">
              <div class="small" style="font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(v.title)}</div>
              ${sub ? `<div class="small muted">${esc(sub)}</div>` : ""}
            </div>
            ${idxBadge}
          </label>
        `;
      })
      .join("");
    listEl.querySelectorAll(".np-video-chk").forEach((chk) => {
      chk.addEventListener("change", () => {
        const vid = Number(chk.value);
        if (chk.checked) npSelectedIds.add(vid);
        else npSelectedIds.delete(vid);
      });
    });
  }

  async function pickFilesForNewProject() {
    const btn = document.getElementById("btnNpPickFiles");
    if (btn) btn.disabled = true;
    try {
      const res = await window.DavidAPI.pickNativeFiles();
      const paths = res?.paths || [];
      if (!paths.length) return;
      const curState = getState?.() || {};
      let added = 0;
      let reused = 0;
      for (const fp of paths) {
        try {
          const vid = await window.DavidAPI.linkVideo({ file_path: fp, team_id: curState.teamId || null });
          if (vid.already_exists) reused += 1;
          if (!allVideosCache.some((x) => Number(x.id) === Number(vid.id))) {
            allVideosCache.unshift(vid);
          }
          npSelectedIds.add(Number(vid.id));
          added += 1;
          const nameEl = document.getElementById("npNameInput");
          if (nameEl && !nameEl.value.trim()) nameEl.value = vid.title || "";
        } catch (err) {
          toast(err.message || `Fehler bei ${fp}`, "error");
        }
      }
      if (added > 0) {
        renderNewProjectVideos();
        toast(
          reused > 0
            ? `⚡ ${added} Video(s) ausgewählt (${reused} bereits im Archiv – kein Duplikat).`
            : `⚡ ${added} Video(s) hinzugefügt & ausgewählt.`,
          "success"
        );
      }
    } finally {
      if (btn) btn.disabled = false;
    }
  }

  async function openNewProjectModal(presetKind = "opponent") {
    const modal = document.getElementById("newProjectModal");
    if (!modal) return;
    npSelectedIds = new Set();
    try {
      allVideosCache = await window.DavidAPI.listVideos();
    } catch (_e) {
      allVideosCache = [];
    }

    const nameEl = document.getElementById("npNameInput");
    const clubEl = document.getElementById("npClubInput");
    const levelEl = document.getElementById("npLevelInput");
    const noteEl = document.getElementById("npNoteInput");
    const clubListEl = document.getElementById("npClubDatalist");
    const teamSel = document.getElementById("npTeamSelect");
    const homeRow = document.getElementById("npHomeRow");
    const homeClubEl = document.getElementById("npHomeClubInput");
    const homeLevelEl = document.getElementById("npHomeLevelInput");

    if (nameEl) nameEl.value = "";
    if (clubEl) clubEl.value = "";
    if (levelEl) levelEl.value = "";
    if (noteEl) noteEl.value = "";
    if (homeClubEl) homeClubEl.value = "";
    if (homeLevelEl) homeLevelEl.value = "";

    const curState = getState?.() || {};
    if (teamSel) {
      try {
        const teams = await window.DavidAPI.listTeams();
        const opts = (teams || [])
          .map((t) => {
            const lbl = t.club && t.name && t.club.toLowerCase() !== t.name.toLowerCase() ? `${t.club} – ${t.name}` : (t.name || t.club);
            return `<option value="${t.id}" ${Number(t.id) === Number(curState.teamId) ? "selected" : ""}>🏠 ${esc(lbl)}</option>`;
          })
          .join("");
        teamSel.innerHTML = `${opts}<option value="neutral">${esc(_t("projects.opt_neutral", "🔍 Fremdspiel (2 fremde Teams)"))}</option>`;
      } catch (_e) {
        teamSel.innerHTML = `<option value="neutral">${esc(_t("projects.opt_neutral", "🔍 Fremdspiel (2 fremde Teams)"))}</option>`;
      }
      homeRow?.classList.toggle("hidden", teamSel.value !== "neutral");
    }

    document.querySelectorAll("#npKindChips .np-kind-chip").forEach((btn) => {
      btn.classList.toggle("selected", btn.dataset.kind === presetKind);
    });
    const oppRow = document.getElementById("npOpponentRow");
    oppRow?.classList.toggle("hidden", presetKind !== "opponent" && presetKind !== "custom");

    if (clubListEl) {
      try {
        const [hist, dir] = await Promise.all([
          window.DavidAPI.getClubHistory("").catch(() => []),
          window.DavidAPI.listClubDirectory().catch(() => ({ unique_clubs: [] })),
        ]);
        const uniq = Array.from(new Set([
          ...(dir?.unique_clubs || []),
          ...(hist || []).map((c) => c.club),
        ].filter(Boolean))).sort((a, b) => a.localeCompare(b, "de"));
        clubListEl.innerHTML = uniq.map((c) => `<option value="${esc(c)}"></option>`).join("");
      } catch (_e) {}
    }

    renderNewProjectVideos();
    modal.classList.remove("hidden");
    setTimeout(() => nameEl?.focus(), 60);
  }

  function renderEditProjectVideos() {
    const listEl = document.getElementById("peVideosList");
    if (!listEl || !activeProject) return;
    const vids = activeProject.videos || [];
    const curVidId = Number(getState?.()?.video?.id || activeProject.last_video_id || 0);
    if (!vids.length) {
      listEl.innerHTML = `<div class="small muted">${esc(_t("projects.pe_no_videos", "Noch keine Videos zugeordnet – nutze oben „⚡ Vom PC“ oder „📦 Aus Archiv“."))}</div>`;
      return;
    }
    listEl.innerHTML = vids
      .map((v) => {
        const isCurrent = Number(v.id) === curVidId;
        const sub = [v.opponent_club || v.opponent, v.opponent_team_level, v.match_date].filter(Boolean).join(" · ");
        return `
          <div class="pe-video-row ${isCurrent ? "is-current" : ""}">
            <div style="flex:1;min-width:0">
              <div class="small" style="font-weight:700;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(v.title)}</div>
              ${sub ? `<div class="small muted">${esc(sub)}</div>` : ""}
            </div>
            ${
              isCurrent
                ? `<span class="pillar-status-pill is-gold">${esc(_t("projects.current_video", "Aktiv"))}</span>`
                : `<button type="button" class="primary sm" data-pe-open-vid="${v.id}">▶ ${esc(_t("projects.open_video", "Öffnen"))}</button>`
            }
            <button type="button" class="ghost sm" data-pe-detach-vid="${v.id}" title="Aus Projekt entfernen">✕</button>
          </div>
        `;
      })
      .join("");

    listEl.querySelectorAll("[data-pe-open-vid]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const vidId = Number(btn.dataset.peOpenVid);
        document.getElementById("projectEditModal")?.classList.add("hidden");
        await onSwitchProjectVideo(activeProject, vidId);
      });
    });
    listEl.querySelectorAll("[data-pe-detach-vid]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const rmId = Number(btn.dataset.peDetachVid);
        const nextIds = (activeProject.video_ids || []).filter((id) => Number(id) !== rmId);
        activeProject = await window.DavidAPI.updateProject(activeProject.id, { video_ids: nextIds });
        renderTopbarPill();
        renderEditProjectVideos();
      });
    });
  }

  async function addVideoIdsToActiveProject(idsToAdd) {
    if (!activeProject || !idsToAdd.length) return;
    const merged = Array.from(new Set([...(activeProject.video_ids || []).map(Number), ...idsToAdd.map(Number)]));
    activeProject = await window.DavidAPI.updateProject(activeProject.id, { video_ids: merged });
    renderTopbarPill();
    renderEditProjectVideos();
  }

  async function openEditProjectModal() {
    if (!activeProject) return;
    const modal = document.getElementById("projectEditModal");
    if (!modal) return;
    try {
      activeProject = await window.DavidAPI.getProject(activeProject.id);
    } catch (_e) {}
    document.getElementById("peNameInput").value = activeProject.name || "";
    document.getElementById("peStatusSelect").value = activeProject.status || "in_progress";
    document.getElementById("peClubInput").value = activeProject.opponent_club || "";
    document.getElementById("peLevelInput").value = activeProject.opponent_team_level || "";
    document.getElementById("peNoteInput").value = activeProject.next_step_note || "";
    const peHomeClubEl = document.getElementById("peHomeClubInput");
    const peHomeLevelEl = document.getElementById("peHomeLevelInput");
    if (peHomeClubEl) peHomeClubEl.value = activeProject.home_club || "";
    if (peHomeLevelEl) peHomeLevelEl.value = activeProject.home_team_level || "";
    const peTeamSel = document.getElementById("peTeamSelect");
    const peHomeRow = document.getElementById("peHomeRow");
    if (peTeamSel) {
      try {
        const teams = await window.DavidAPI.listTeams();
        const opts = (teams || [])
          .map((t) => {
            const lbl = t.club && t.name && t.club.toLowerCase() !== t.name.toLowerCase() ? `${t.club} – ${t.name}` : (t.name || t.club);
            const sel = !activeProject.is_neutral_scouting && Number(t.id) === Number(activeProject.team_id) ? "selected" : "";
            return `<option value="${t.id}" ${sel}>🏠 ${esc(lbl)}</option>`;
          })
          .join("");
        const neutSel = activeProject.is_neutral_scouting ? "selected" : "";
        peTeamSel.innerHTML = `${opts}<option value="neutral" ${neutSel}>${esc(_t("projects.opt_neutral", "🔍 Fremdspiel (2 fremde Teams)"))}</option>`;
      } catch (_e) {}
      peHomeRow?.classList.toggle("hidden", peTeamSel.value !== "neutral");
    }
    document.getElementById("peArchivePicker")?.classList.add("hidden");
    renderEditProjectVideos();
    modal.classList.remove("hidden");
  }

  async function submitNewProject() {
    const name = document.getElementById("npNameInput")?.value.trim() || "";
    if (!name) {
      toast(_t("projects.err_name_required", "Bitte gib einen Projektnamen ein."), "error");
      return;
    }
    const selKindBtn = document.querySelector("#npKindChips .np-kind-chip.selected");
    const kind = selKindBtn?.dataset.kind || "custom";
    const club = document.getElementById("npClubInput")?.value.trim() || "";
    const level = document.getElementById("npLevelInput")?.value.trim() || "";
    const note = document.getElementById("npNoteInput")?.value.trim() || "";
    const videoIds = Array.from(document.querySelectorAll("#npVideoChecklist .np-video-chk:checked")).map((el) =>
      Number(el.value)
    );
    const curState = getState?.() || {};
    const teamSelVal = document.getElementById("npTeamSelect")?.value || "";
    const isNeutral = teamSelVal === "neutral";
    const chosenTeamId = isNeutral ? null : (teamSelVal ? Number(teamSelVal) : (curState.teamId || null));
    const homeClub = isNeutral ? (document.getElementById("npHomeClubInput")?.value.trim() || "") : "";
    const homeLevel = isNeutral ? (document.getElementById("npHomeLevelInput")?.value.trim() || "") : "";

    try {
      const created = await window.DavidAPI.createProject({
        name,
        kind,
        status: "in_progress",
        team_id: chosenTeamId,
        is_neutral_scouting: isNeutral,
        home_club: homeClub,
        home_team_level: homeLevel,
        opponent_club: club,
        opponent_team_level: level,
        next_step_note: note,
        video_ids: videoIds,
      });
      document.getElementById("newProjectModal")?.classList.add("hidden");
      await refresh();
      toast(`✅ ${_t("projects.created_toast", "Projekt angelegt")}: ${created.name}`, "success");
      if (videoIds.length > 0) {
        await onOpenProject(created);
      } else {
        activeProject = created;
        renderTopbarPill();
        window.DavidWelcome?.refreshData?.();
      }
    } catch (err) {
      toast(err.message || "Projekt konnte nicht angelegt werden.", "error");
    }
  }

  async function submitEditProject() {
    if (!activeProject) return;
    const name = document.getElementById("peNameInput")?.value.trim() || activeProject.name;
    const status = document.getElementById("peStatusSelect")?.value || activeProject.status;
    const opp_club = document.getElementById("peClubInput")?.value.trim() || "";
    const opp_level = document.getElementById("peLevelInput")?.value.trim() || "";
    const next_step_note = document.getElementById("peNoteInput")?.value.trim() || "";
    const peTeamVal = document.getElementById("peTeamSelect")?.value || "";
    const is_neutral_scouting = peTeamVal === "neutral";
    const team_id = is_neutral_scouting ? null : (peTeamVal ? Number(peTeamVal) : activeProject.team_id);
    const home_club = is_neutral_scouting ? (document.getElementById("peHomeClubInput")?.value.trim() || "") : "";
    const home_team_level = is_neutral_scouting ? (document.getElementById("peHomeLevelInput")?.value.trim() || "") : "";

    try {
      activeProject = await window.DavidAPI.updateProject(activeProject.id, {
        name,
        status,
        team_id,
        is_neutral_scouting,
        home_club,
        home_team_level,
        opponent_club: opp_club,
        opponent_team_level: opp_level,
        next_step_note,
      });
      document.getElementById("projectEditModal")?.classList.add("hidden");
      await refresh();
      onProjectChanged(activeProject);
      toast(`💾 ${_t("projects.saved_toast", "Projekt gespeichert.")}`, "success");
    } catch (err) {
      toast(err.message || "Speichern fehlgeschlagen.", "error");
    }
  }

  async function attachClip(clipId) {
    if (!activeProject || !clipId) return;
    try {
      await window.DavidAPI.attachProjectClip(activeProject.id, clipId);
      if (!Array.isArray(activeProject.clip_ids)) activeProject.clip_ids = [];
      if (!activeProject.clip_ids.includes(Number(clipId))) {
        activeProject.clip_ids.push(Number(clipId));
      }
      onProjectChanged(activeProject);
    } catch (_e) {}
  }

  function init(opts = {}) {
    onOpenProject = opts.onOpenProject || onOpenProject;
    onSwitchProjectVideo = opts.onSwitchProjectVideo || onSwitchProjectVideo;
    onProjectChanged = opts.onProjectChanged || onProjectChanged;
    toast = opts.toast || toast;
    getState = opts.getState || getState;

    document.getElementById("btnNpPickFiles")?.addEventListener("click", pickFilesForNewProject);
    document.getElementById("btnPePickFiles")?.addEventListener("click", async () => {
      if (!activeProject) return;
      const btn = document.getElementById("btnPePickFiles");
      if (btn) btn.disabled = true;
      try {
        const res = await window.DavidAPI.pickNativeFiles();
        const paths = res?.paths || [];
        if (!paths.length) return;
        const curState = getState?.() || {};
        const newIds = [];
        let reused = 0;
        for (const fp of paths) {
          try {
            const vid = await window.DavidAPI.linkVideo({ file_path: fp, team_id: curState.teamId || null });
            if (vid.already_exists) reused += 1;
            newIds.push(vid.id);
          } catch (err) {
            toast(err.message || `Fehler bei ${fp}`, "error");
          }
        }
        if (newIds.length) {
          await addVideoIdsToActiveProject(newIds);
          toast(
            reused > 0
              ? `⚡ ${newIds.length} Video(s) zugeordnet (${reused} bereits im Archiv – kein Duplikat).`
              : `⚡ ${newIds.length} Video(s) zum Projekt hinzugefügt.`,
            "success"
          );
        }
      } finally {
        if (btn) btn.disabled = false;
      }
    });
    document.getElementById("btnPeToggleArchive")?.addEventListener("click", async () => {
      const box = document.getElementById("peArchivePicker");
      if (!box || !activeProject) return;
      if (!box.classList.contains("hidden")) {
        box.classList.add("hidden");
        return;
      }
      try {
        const vids = await window.DavidAPI.listVideos();
        const existing = new Set((activeProject.video_ids || []).map(Number));
        const avail = vids.filter((v) => !existing.has(Number(v.id)));
        box.innerHTML = avail.length
          ? avail.map((v) => `<button type="button" class="prep-arch-item" data-pe-add-vid="${v.id}"><span>${esc(v.title)}</span><span class="small muted">+</span></button>`).join("")
          : `<div class="small muted">${esc(_t("projects.all_videos_attached", "Alle Archiv-Videos sind bereits zugeordnet."))}</div>`;
        box.querySelectorAll("[data-pe-add-vid]").forEach((btn) => {
          btn.addEventListener("click", async () => {
            await addVideoIdsToActiveProject([Number(btn.dataset.peAddVid)]);
            box.classList.add("hidden");
          });
        });
        box.classList.remove("hidden");
      } catch (err) {
        toast(err.message || "Archiv konnte nicht geladen werden.", "error");
      }
    });

    document.querySelectorAll("#npKindChips .np-kind-chip").forEach((btn) => {
      btn.addEventListener("click", () => {
        document.querySelectorAll("#npKindChips .np-kind-chip").forEach((b) => b.classList.remove("selected"));
        btn.classList.add("selected");
        const k = btn.dataset.kind || "custom";
        document.getElementById("npOpponentRow")?.classList.toggle("hidden", k !== "opponent" && k !== "custom");
      });
    });

    document.getElementById("npTeamSelect")?.addEventListener("change", (ev) => {
      document.getElementById("npHomeRow")?.classList.toggle("hidden", ev.target.value !== "neutral");
    });
    document.getElementById("peTeamSelect")?.addEventListener("change", (ev) => {
      document.getElementById("peHomeRow")?.classList.toggle("hidden", ev.target.value !== "neutral");
    });

    document.getElementById("btnSaveNewProject")?.addEventListener("click", submitNewProject);
    document.getElementById("btnSaveEditProject")?.addEventListener("click", submitEditProject);
    document.getElementById("btnLeaveProject")?.addEventListener("click", () => {
      clearActiveProject();
      document.getElementById("projectEditModal")?.classList.add("hidden");
      toast(_t("projects.left_toast", "Projektansicht verlassen."));
    });
    document.getElementById("btnDeleteProject")?.addEventListener("click", async () => {
      if (!activeProject) return;
      if (!confirm(_t("projects.confirm_delete", "Projekt wirklich löschen? (Videos & Clips bleiben erhalten!)"))) return;
      try {
        await window.DavidAPI.deleteProject(activeProject.id);
        clearActiveProject();
        document.getElementById("projectEditModal")?.classList.add("hidden");
        await refresh();
        window.DavidWelcome?.refreshData?.();
        toast(_t("projects.deleted_toast", "Projekt gelöscht."), "success");
      } catch (err) {
        toast(err.message || "Löschen fehlgeschlagen.", "error");
      }
    });
    document.getElementById("activeProjectPill")?.addEventListener("click", openEditProjectModal);
  }

  return {
    init,
    refresh,
    getProjects,
    getActiveProject,
    setActiveProject,
    clearActiveProject,
    openNewProjectModal,
    openEditProjectModal,
    scheduleResumeSave,
    attachClip,
    kindLabel,
    statusBadge,
    formatClock,
  };
})();
