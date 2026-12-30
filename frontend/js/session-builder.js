/* DAVID 1.0 - Kabine / Trainersession Hub & Builder Controller */
window.DavidSessionBuilder = (() => {
  let ctx = {
    getState: () => ({}),
    getFilteredClips: () => [],
    onJobStarted: () => {},
    toast: () => {},
  };

  let sessions = [];
  let videos = [];
  let exportsList = [];
  let networkInfo = null;
  let activeTab = "sessions";
  let editingSessionId = null;
  let editingShareToken = "";
  let builderItems = [];
  let qrSessionId = null;
  let qrMode = "session";
  let exportNameDirty = false;
  let prepPollTimer = null;
  let exportPollTimer = null;
  let bound = false;

  function esc(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function fmtDur(sec) {
    const s = Math.max(0, Math.round(Number(sec || 0)));
    const m = Math.floor(s / 60);
    const r = s % 60;
    return `${String(m).padStart(2, "0")}:${String(r).padStart(2, "0")}`;
  }

  function fmtMB(bytes) {
    const b = Number(bytes || 0);
    if (!Number.isFinite(b) || b <= 0) return "0 MB";
    if (b < 1024 * 1024) return `${Math.max(1, Math.round(b / 1024))} KB`;
    return `${(b / (1024 * 1024)).toFixed(1)} MB`;
  }

  function fmtDateShort(iso) {
    if (!iso) return "";
    if (window.DavidI18n?.formatDate) return window.DavidI18n.formatDate(iso);
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return String(iso).slice(0, 16);
    const dd = String(d.getDate()).padStart(2, "0");
    const mm = String(d.getMonth() + 1).padStart(2, "0");
    const hh = String(d.getHours()).padStart(2, "0");
    const mi = String(d.getMinutes()).padStart(2, "0");
    return `${dd}.${mm}.${d.getFullYear()} ${hh}:${mi}`;
  }

  function todayDE() {
    const d = new Date();
    const dd = String(d.getDate()).padStart(2, "0");
    const mm = String(d.getMonth() + 1).padStart(2, "0");
    return `${dd}.${mm}.`;
  }

  function suggestTitle() {
    const st = ctx.getState?.() || {};
    const v = st.video;
    if (!v) return `Kabinen-Session ${todayDE()}`;
    const base = v.opponent ? `vs. ${v.opponent}` : (v.title || "Besprechung");
    return `${base} (${todayDE()})`;
  }

  function sanitizeExportHint(title) {
    return String(title || "Kabinen_Session")
      .trim()
      .replace(/ä/g, "ae").replace(/ö/g, "oe").replace(/ü/g, "ue")
      .replace(/Ä/g, "Ae").replace(/Ö/g, "Oe").replace(/Ü/g, "Ue")
      .replace(/ß/g, "ss")
      .replace(/[^a-zA-Z0-9._-]+/g, "_")
      .replace(/_+/g, "_")
      .replace(/^_|_$/g, "")
      .slice(0, 80) || "Kabinen_Session";
  }

  function toast(msg, kind = "") {
    if (ctx.toast) ctx.toast(msg, kind);
  }

  function openModal() {
    if (window.DavidModals?.openModal) {
      window.DavidModals.openModal("sessionHubModal");
    } else {
      document.getElementById("sessionHubModal")?.classList.remove("hidden");
    }
  }

  function switchTab(tab) {
    activeTab = ["sessions", "builder", "tablet", "exports"].includes(tab) ? tab : "sessions";
    document.querySelectorAll("#sessionHubModal [data-sess-tab]").forEach((btn) => {
      const active = btn.dataset.sessTab === activeTab;
      btn.classList.toggle("active", active);
      btn.setAttribute("aria-selected", String(active));
    });
    document.getElementById("sessPaneSessions")?.classList.toggle("hidden", activeTab !== "sessions");
    document.getElementById("sessPaneBuilder")?.classList.toggle("hidden", activeTab !== "builder");
    document.getElementById("sessPaneTablet")?.classList.toggle("hidden", activeTab !== "tablet");
    document.getElementById("sessPaneExports")?.classList.toggle("hidden", activeTab !== "exports");

    if (activeTab === "sessions") loadSessions();
    if (activeTab === "builder") loadOtherVideosSelect();
    if (activeTab === "tablet") loadTabletTab();
    if (activeTab === "exports") loadExports();
  }

  function countDrawingsForClip(clipId) {
    const st = ctx.getState?.() || {};
    const list = Array.isArray(st.drawings) ? st.drawings : [];
    return list.filter((d) => Number(d.clip_id) === Number(clipId)).length;
  }

  function clipToBuilderItem(clip, overrides = {}) {
    const start = Number(clip.start_time || 0);
    const end = Number(clip.end_time || start);
    const dur = Math.max(0.5, Number(clip.duration || (end - start)));
    const drawCount = overrides.drawing_count !== undefined
      ? Number(overrides.drawing_count || 0)
      : (Array.isArray(clip.drawings) ? clip.drawings.length : countDrawingsForClip(clip.id));
    return {
      selected: overrides.selected !== undefined ? Boolean(overrides.selected) : true,
      clip_id: Number(clip.id),
      title: clip.title || clip.clip_title || "Szene",
      video_title: clip.video_title || "",
      duration: dur,
      start_time: start,
      end_time: end,
      drawing_count: drawCount,
      coach_note: overrides.coach_note !== undefined ? String(overrides.coach_note) : (clip.coach_note || clip.notes || ""),
      default_speed: Number(overrides.default_speed || clip.default_speed || 1.0) === 0.5 ? 0.5 : 1.0,
      loop_enabled: Boolean(overrides.loop_enabled !== undefined ? overrides.loop_enabled : clip.loop_enabled),
      show_drawings: overrides.show_drawings !== undefined ? Boolean(overrides.show_drawings) : true,
    };
  }

  function getKabineSettings() {
    const s = ctx.getState?.()?.settings || window.DavidSettings?.getCachedSettings?.() || {};
    const k = s?.kabine || {};
    return {
      default_pin: String(k.default_pin || ""),
      default_export_format: k.default_export_format || "davidpack",
      burn_drawings: Boolean(k.burn_drawings),
      auto_copy_to_archive: k.auto_copy_to_archive !== undefined ? Boolean(k.auto_copy_to_archive) : false,
      render_profile: k.render_profile || "720p",
    };
  }

  function syncPinBadgeUI() {
    const pin = (document.getElementById("sessPinInput")?.value || "").replace(/\D+/g, "");
    const btn = document.getElementById("btnSessTogglePin");
    const txt = document.getElementById("sessPinBadgeText");
    if (btn) btn.classList.toggle("has-pin", pin.length >= 4);
    if (txt) txt.textContent = pin.length >= 4 ? "PIN aktiv" : "PIN";
  }

  function updateExportSummaryUI() {
    const fmt = document.getElementById("sessExportFormatSelect")?.value || "davidpack";
    const fmtLabel = fmt === "mp4_zip"
      ? "MP4-ZIP"
      : (fmt === "merged_mp4"
        ? "Gesamt-MP4"
        : (fmt === "whatsapp_feedback" ? "WhatsApp-Feedback (<12 MB)" : ".davidpack"));
    const burn = Boolean(document.getElementById("sessExportBurnDrawings")?.checked);
    const arch = Boolean(document.getElementById("sessExportCopyArchive")?.checked);
    const parts = [`Format: ${fmtLabel}`];
    if (arch) parts.push("☁ Auto-Archiv");
    if (burn || fmt === "whatsapp_feedback") parts.push("Zeichnungen eingebrannt");
    const sumEl = document.getElementById("sessExportSummaryLine");
    if (sumEl) sumEl.textContent = parts.join(" · ");

    const rawName = (document.getElementById("sessExportNameInput")?.value || "").trim();
    const previewEl = document.getElementById("sessExportNamePreview");
    if (previewEl) {
      if (rawName && window.DavidGuard?.sanitizeFilename) {
        const clean = window.DavidGuard.sanitizeFilename(rawName, "Kabinen_Session", 60);
        if (clean !== rawName) {
          previewEl.textContent = `Dateiname: ${clean}`;
          previewEl.classList.remove("hidden");
        } else {
          previewEl.classList.add("hidden");
        }
      } else {
        previewEl.classList.add("hidden");
      }
    }
  }

  function applyKabineDefaultsToExportForm() {
    const k = getKabineSettings();
    const fmtEl = document.getElementById("sessExportFormatSelect");
    const burnEl = document.getElementById("sessExportBurnDrawings");
    const archEl = document.getElementById("sessExportCopyArchive");
    if (fmtEl) fmtEl.value = k.default_export_format;
    if (burnEl) burnEl.checked = k.burn_drawings;
    if (archEl) archEl.checked = k.auto_copy_to_archive;
    document.getElementById("sessExportAdvancedOpts")?.classList.add("hidden");
    updateExportSummaryUI();
  }

  function resetBuilder(initialClips = null, opts = {}) {
    editingSessionId = null;
    editingShareToken = "";
    exportNameDirty = false;
    const k = getKabineSettings();
    const label = document.getElementById("sessBuilderModeLabel");
    if (label) {
      label.textContent = "Neue Kabinen-Session";
      label.className = "badge blue";
    }
    const titleEl = document.getElementById("sessTitleInput");
    const descEl = document.getElementById("sessDescInput");
    const pinEl = document.getElementById("sessPinInput");
    const expNameEl = document.getElementById("sessExportNameInput");
    const title = opts.title || suggestTitle();
    if (titleEl) titleEl.value = title;
    if (descEl) descEl.value = opts.description || "";
    if (pinEl) pinEl.value = opts.pin_code !== undefined ? opts.pin_code : k.default_pin;
    if (expNameEl) expNameEl.value = sanitizeExportHint(title);
    document.getElementById("sessPinWrap")?.classList.add("hidden");
    syncPinBadgeUI();
    applyKabineDefaultsToExportForm();

    document.getElementById("sessPrepProgressWrap")?.classList.add("hidden");
    document.getElementById("sessExportProgressWrap")?.classList.add("hidden");
    const dlWrap = document.getElementById("sessExportDownloadWrap");
    if (dlWrap) {
      dlWrap.innerHTML = "";
      dlWrap.classList.add("hidden");
    }

    if (Array.isArray(initialClips)) {
      const seen = new Set();
      builderItems = [];
      for (const c of initialClips) {
        if (!c || seen.has(Number(c.id))) continue;
        seen.add(Number(c.id));
        builderItems.push(clipToBuilderItem(c));
      }
    } else {
      builderItems = [];
    }
    renderBuilderItems();
  }

  function loadSessionIntoBuilder(sess) {
    editingSessionId = Number(sess.id);
    editingShareToken = sess.share_token || "";
    exportNameDirty = false;
    const label = document.getElementById("sessBuilderModeLabel");
    if (label) {
      label.textContent = `Bearbeiten: ${sess.title || `#${sess.id}`}`;
      label.className = "badge amber";
    }
    const titleEl = document.getElementById("sessTitleInput");
    const descEl = document.getElementById("sessDescInput");
    const pinEl = document.getElementById("sessPinInput");
    const expNameEl = document.getElementById("sessExportNameInput");
    if (titleEl) titleEl.value = sess.title || "";
    if (descEl) descEl.value = sess.description || "";
    if (pinEl) pinEl.value = sess.pin_code || "";
    if (expNameEl) expNameEl.value = sanitizeExportHint(sess.title || "");
    document.getElementById("sessPinWrap")?.classList.add("hidden");
    syncPinBadgeUI();
    applyKabineDefaultsToExportForm();

    const items = Array.isArray(sess.items) ? [...sess.items] : [];
    items.sort((a, b) => Number(a.sort_order || 0) - Number(b.sort_order || 0));
    builderItems = items.map((it) => clipToBuilderItem({
      id: it.clip_id,
      title: it.display_title || it.title || it.clip_title || `Clip #${it.clip_id}`,
      video_title: it.video_title || "",
      start_time: it.clip_start ?? it.start_time ?? 0,
      end_time: it.clip_end ?? it.end_time ?? 0,
      duration: it.duration ?? Math.max(0.5, Number(it.end_time || 0) - Number(it.start_time || 0)),
      drawings: it.drawings,
    }, {
      selected: true,
      drawing_count: it.drawing_count,
      coach_note: it.coach_note || "",
      default_speed: it.default_speed || 1.0,
      loop_enabled: Boolean(it.loop_enabled),
      show_drawings: it.show_drawings !== false,
    }));
    renderBuilderItems();
  }

  function renderBuilderItems() {
    const listEl = document.getElementById("sessItemsList");
    const sumEl = document.getElementById("sessItemsSummary");
    if (!listEl) return;

    const selected = builderItems.filter((x) => x.selected);
    const totalDur = selected.reduce((acc, x) => acc + Number(x.duration || 0), 0);
    if (sumEl) {
      sumEl.textContent = `${selected.length} von ${builderItems.length} Clips ausgewählt · Gesamtdauer ca. ${fmtDur(totalDur)}`;
    }

    if (builderItems.length === 0) {
      listEl.innerHTML = `<div class="small muted" style="padding:14px;text-align:center;border:1px dashed var(--border);border-radius:8px">
        Noch keine Clips in dieser Session. Nutze oben <strong>„Aktuelle Clips übernehmen“</strong>, <strong>„Alle Clips dieses Videos“</strong> oder füge Clips aus einem anderen Video hinzu.
      </div>`;
      return;
    }

    listEl.innerHTML = builderItems.map((it, idx) => `
      <div class="sess-item-row ${it.selected ? "" : "unchecked"}" data-sess-idx="${idx}">
        <input type="checkbox" class="sess-item-chk" ${it.selected ? "checked" : ""} title="In Session aufnehmen">
        <div class="sess-order-btns">
          <button type="button" class="ghost sm sess-move-up" ${idx === 0 ? "disabled" : ""} title="Nach oben">▲</button>
          <button type="button" class="ghost sm sess-move-down" ${idx === builderItems.length - 1 ? "disabled" : ""} title="Nach unten">▼</button>
        </div>
        <div class="sess-item-meta">
          <div class="sess-item-title">${idx + 1}. ${esc(it.title)}</div>
          <div class="row-wrap small muted" style="gap:5px">
            <span class="mono">${fmtDur(it.duration)}</span>
            ${it.drawing_count > 0 ? `<span class="badge amber" style="font-size:10px;padding:1px 6px">🎨 ${it.drawing_count}</span>` : ""}
            ${it.video_title ? `<span style="opacity:.8">${esc(it.video_title)}</span>` : ""}
          </div>
        </div>
        <input type="text" class="sess-item-note" value="${esc(it.coach_note)}" placeholder="Coaching-Stichwort (1 Zeile)..." maxlength="180">
        <select class="sess-item-speed" title="Standard-Geschwindigkeit">
          <option value="0.5" ${Number(it.default_speed) === 0.5 ? "selected" : ""}>0.5×</option>
          <option value="1" ${Number(it.default_speed) !== 0.5 ? "selected" : ""}>1.0×</option>
        </select>
        <label class="row small muted" style="gap:4px;white-space:nowrap;cursor:pointer" title="Clip automatisch in Schleife abspielen">
          <input type="checkbox" class="sess-item-loop" ${it.loop_enabled ? "checked" : ""}> Loop
        </label>
        <button type="button" class="ghost sm sess-item-remove" title="Aus Liste entfernen">✕</button>
      </div>
    `).join("");

    listEl.querySelectorAll(".sess-item-row").forEach((row) => {
      const idx = Number(row.dataset.sessIdx);
      const it = builderItems[idx];
      if (!it) return;
      row.querySelector(".sess-item-chk")?.addEventListener("change", (ev) => {
        it.selected = ev.target.checked;
        row.classList.toggle("unchecked", !it.selected);
        const selCount = builderItems.filter((x) => x.selected).length;
        const dur = builderItems.filter((x) => x.selected).reduce((a, x) => a + Number(x.duration || 0), 0);
        if (sumEl) sumEl.textContent = `${selCount} von ${builderItems.length} Clips ausgewählt · Gesamtdauer ca. ${fmtDur(dur)}`;
      });
      row.querySelector(".sess-move-up")?.addEventListener("click", () => {
        if (idx <= 0) return;
        const tmp = builderItems[idx - 1];
        builderItems[idx - 1] = builderItems[idx];
        builderItems[idx] = tmp;
        renderBuilderItems();
      });
      row.querySelector(".sess-move-down")?.addEventListener("click", () => {
        if (idx >= builderItems.length - 1) return;
        const tmp = builderItems[idx + 1];
        builderItems[idx + 1] = builderItems[idx];
        builderItems[idx] = tmp;
        renderBuilderItems();
      });
      row.querySelector(".sess-item-note")?.addEventListener("input", (ev) => {
        it.coach_note = ev.target.value;
      });
      row.querySelector(".sess-item-speed")?.addEventListener("change", (ev) => {
        it.default_speed = Number(ev.target.value) === 0.5 ? 0.5 : 1.0;
      });
      row.querySelector(".sess-item-loop")?.addEventListener("change", (ev) => {
        it.loop_enabled = ev.target.checked;
      });
      row.querySelector(".sess-item-remove")?.addEventListener("click", () => {
        builderItems.splice(idx, 1);
        renderBuilderItems();
      });
    });
  }

  function addClipsIntoBuilder(newClips, replace = false) {
    if (!Array.isArray(newClips) || newClips.length === 0) {
      toast("Keine Clips zum Übernehmen gefunden.", "error");
      return;
    }
    if (replace) builderItems = [];
    const existing = new Set(builderItems.map((x) => x.clip_id));
    let added = 0;
    for (const c of newClips) {
      if (!c || existing.has(Number(c.id))) continue;
      existing.add(Number(c.id));
      builderItems.push(clipToBuilderItem(c));
      added += 1;
    }
    renderBuilderItems();
    toast(`${added} Clip(s) in die Session übernommen.`, "success");
  }

  async function loadOtherVideosSelect() {
    const sel = document.getElementById("sessAddOtherVideoSelect");
    if (!sel) return;
    try {
      const list = await window.DavidAPI.listVideos();
      videos = Array.isArray(list) ? list : [];
      if (videos.length === 0) {
        sel.innerHTML = `<option value="">Keine weiteren Videos</option>`;
        return;
      }
      sel.innerHTML = `<option value="">Anderes Video wählen…</option>` + videos.map((v) => {
        const opp = v.opponent ? ` (vs. ${v.opponent})` : "";
        return `<option value="${v.id}">${esc(v.title)}${esc(opp)}</option>`;
      }).join("");
    } catch (_e) {
      sel.innerHTML = `<option value="">Videos nicht geladen</option>`;
    }
  }

  async function saveCurrentBuilderSession() {
    const rawTitle = (document.getElementById("sessTitleInput")?.value || "").trim();
    let title = rawTitle;
    if (window.DavidGuard?.validateName) {
      const check = window.DavidGuard.validateName(rawTitle, { label: "Session-Name", minLen: 1, maxLen: 80 });
      if (!check.ok) {
        toast(check.error || "Bitte gib einen gültigen Session-Namen ein.", "error");
        document.getElementById("sessTitleInput")?.focus();
        return null;
      }
      title = check.value;
    } else if (!title) {
      toast("Bitte gib einen Session-Namen ein.", "error");
      document.getElementById("sessTitleInput")?.focus();
      return null;
    }
    const chosen = builderItems.filter((x) => x.selected);
    if (chosen.length === 0) {
      toast("Bitte wähle mindestens einen Clip für die Session aus.", "error");
      return null;
    }
    const pinRaw = (document.getElementById("sessPinInput")?.value || "").replace(/\D+/g, "").slice(0, 8);
    if (pinRaw.length > 0 && pinRaw.length < 4) {
      toast("PIN muss leer oder 4–8 Ziffern lang sein.", "error");
      document.getElementById("sessPinWrap")?.classList.remove("hidden");
      document.getElementById("sessPinInput")?.focus();
      return null;
    }
    const st = ctx.getState?.() || {};
    const payload = {
      title,
      description: (document.getElementById("sessDescInput")?.value || "").trim(),
      pin_code: pinRaw,
      team_id: st.teamId || null,
      primary_video_id: st.video?.id || null,
      items: chosen.map((it, idx) => ({
        clip_id: it.clip_id,
        sort_order: idx,
        coach_note: it.coach_note || "",
        default_speed: Number(it.default_speed) === 0.5 ? 0.5 : 1.0,
        loop_enabled: Boolean(it.loop_enabled),
        show_drawings: it.show_drawings !== false,
      })),
    };

    const saved = editingSessionId
      ? await window.DavidAPI.updateSession(editingSessionId, payload)
      : await window.DavidAPI.createSession(payload);

    editingSessionId = Number(saved.id);
    editingShareToken = saved.share_token || "";
    qrSessionId = editingSessionId;
    const label = document.getElementById("sessBuilderModeLabel");
    if (label) {
      label.textContent = `Bearbeiten: ${saved.title}`;
      label.className = "badge amber";
    }
    const expNameEl = document.getElementById("sessExportNameInput");
    if (expNameEl && !exportNameDirty) {
      expNameEl.value = sanitizeExportHint(saved.title);
    }
    return saved;
  }

  function pollJob(jobId, els, onDone) {
    const wrap = document.getElementById(els.wrap);
    const fill = document.getElementById(els.fill);
    const text = document.getElementById(els.text);
    const pctEl = document.getElementById(els.pct);
    wrap?.classList.remove("hidden");
    const step = async () => {
      try {
        const job = await window.DavidAPI.getJob(jobId);
        const pct = Math.max(0, Math.min(100, Math.round(Number(job.progress || 0))));
        if (fill) fill.style.width = `${pct}%`;
        if (pctEl) pctEl.textContent = `${pct}%`;
        if (text) text.textContent = job.message || job.status || "Läuft...";
        const st = String(job.status || "").toLowerCase();
        if (st === "completed") {
          onDone(null, job);
          return;
        }
        if (st === "failed" || st === "cancelled") {
          onDone(new Error(job.error || job.message || "Auftrag fehlgeschlagen."), job);
          return;
        }
        const timer = setTimeout(step, 900);
        if (els.kind === "prep") prepPollTimer = timer;
        else exportPollTimer = timer;
      } catch (err) {
        onDone(err, null);
      }
    };
    step();
  }

  async function runPrepareSession(sessionId, triggerBtn = null) {
    clearTimeout(prepPollTimer);
    if (triggerBtn) triggerBtn.disabled = true;
    try {
      const res = await window.DavidAPI.prepareSession(sessionId);
      ctx.onJobStarted?.();
      if (!res?.job_id) {
        toast("720p-Clips sind bereits aktuell!", "success");
        await loadSessions();
        if (triggerBtn) triggerBtn.disabled = false;
        return;
      }
      toast("720p-Vorbereitung im Hintergrund gestartet...");
      pollJob(
        res.job_id,
        {
          kind: "prep",
          wrap: "sessPrepProgressWrap",
          fill: "sessPrepProgressFill",
          text: "sessPrepProgressText",
          pct: "sessPrepProgressPct",
        },
        async (err) => {
          if (triggerBtn) triggerBtn.disabled = false;
          if (err) {
            toast(err.message || "720p-Vorbereitung fehlgeschlagen.", "error");
          } else {
            toast("⚡ 720p-Clips für iPad/Android sind fertig vorbereitet!", "success");
            await loadSessions();
          }
        }
      );
    } catch (err) {
      if (triggerBtn) triggerBtn.disabled = false;
      toast(err.message || "Vorbereitung konnte nicht gestartet werden.", "error");
    }
  }

  async function loadSessions() {
    const container = document.getElementById("sessListContainer");
    if (!container) return;
    container.innerHTML = `<div class="small muted" style="padding:10px">Lade Sessions...</div>`;
    try {
      const res = await window.DavidAPI.listSessions();
      sessions = Array.isArray(res) ? res : (Array.isArray(res?.sessions) ? res.sessions : []);
    } catch (err) {
      container.innerHTML = `<div class="small" style="color:#fca5a5;padding:10px">${esc(err.message || "Sessions konnten nicht geladen werden.")}</div>`;
      return;
    }

    if (sessions.length === 0) {
      container.innerHTML = `<div class="small muted" style="padding:20px;text-align:center;border:1px dashed var(--border);border-radius:10px">
        Noch keine Kabinen-Sessions gespeichert.<br>Klicke oben auf <strong>„➕ Neue Session“</strong>, um deine ersten Clips zusammenzustellen.
      </div>`;
      return;
    }

    container.innerHTML = sessions.map((s) => {
      const itemCount = Number(s.item_count ?? (Array.isArray(s.items) ? s.items.length : 0));
      const isReady = s.prepared_status === "ready" || Boolean(s.all_prepared);
      const sizeStr = Number(s.total_size_bytes || 0) > 0 ? ` · ${fmtMB(s.total_size_bytes)}` : "";
      const pill = isReady
        ? `<span class="badge green">⚡ 720p bereit${esc(sizeStr)}</span>`
        : `<span class="badge blue">Live bereit (ohne Export)</span>`;
      const pinBadge = s.pin_code || s.pin_required || s.has_pin ? `<span class="badge amber">🔒 PIN</span>` : "";
      return `
        <div class="sess-card" data-sess-id="${s.id}">
          <div class="sess-card-head">
            <div style="min-width:0;flex:1">
              <div class="sess-card-title">${esc(s.title || "Kabinen-Session")}</div>
              <div class="row-wrap small muted" style="margin-top:3px;gap:6px">
                <span>${itemCount} Clips</span>
                ${s.description ? `<span>· ${esc(s.description)}</span>` : ""}
                ${s.updated_at ? `<span>· ${esc(fmtDateShort(s.updated_at))}</span>` : ""}
              </div>
            </div>
            <div class="row-wrap" style="gap:5px">
              ${pill}
              ${pinBadge}
            </div>
          </div>
          <div class="sess-card-actions">
            <button type="button" class="primary sm" data-sact="live">▶ Öffnen (Live)</button>
            <button type="button" class="sm" data-sact="qr">📱 QR-Code</button>
            <button type="button" class="sm" data-sact="prepare">⚡ 720p vorbereiten</button>
            <button type="button" class="sm" data-sact="export">📦 Exportieren</button>
            <button type="button" class="sm" data-sact="edit">✎ Bearbeiten</button>
            <div class="spacer"></div>
            <button type="button" class="danger sm" data-sact="delete">🗑 Löschen</button>
          </div>
        </div>
      `;
    }).join("");

    container.querySelectorAll(".sess-card").forEach((card) => {
      const sid = Number(card.dataset.sessId);
      const summary = sessions.find((x) => Number(x.id) === sid);
      card.querySelectorAll("[data-sact]").forEach((btn) => {
        btn.addEventListener("click", async () => {
          const act = btn.dataset.sact;
          if (!summary) return;
          if (act === "live") {
            const url = `/session/${encodeURIComponent(summary.share_token || "")}`;
            window.open(url, "_blank", "noopener");
          } else if (act === "qr") {
            qrSessionId = sid;
            switchTab("tablet");
          } else if (act === "prepare") {
            await runPrepareSession(sid, btn);
            switchTab("builder");
            const full = await window.DavidAPI.getSession(sid).catch(() => summary);
            loadSessionIntoBuilder(full);
          } else if (act === "export") {
            try {
              const full = await window.DavidAPI.getSession(sid);
              loadSessionIntoBuilder(full);
              switchTab("builder");
              const det = document.getElementById("sessExportDetails");
              if (det) {
                det.open = true;
                det.scrollIntoView({ behavior: "smooth", block: "nearest" });
              }
            } catch (err) {
              toast(err.message || "Session konnte nicht geladen werden.", "error");
            }
          } else if (act === "edit") {
            try {
              const full = await window.DavidAPI.getSession(sid);
              loadSessionIntoBuilder(full);
              switchTab("builder");
            } catch (err) {
              toast(err.message || "Session konnte nicht geladen werden.", "error");
            }
          } else if (act === "delete") {
            if (!window.confirm(`Session „${summary.title}“ wirklich löschen?`)) return;
            try {
              await window.DavidAPI.deleteSession(sid);
              toast("Session gelöscht.");
              await loadSessions();
            } catch (err) {
              toast(err.message || "Löschen fehlgeschlagen.", "error");
            }
          }
        });
      });
    });
  }

  function renderQrPreview() {
    const sessSel = document.getElementById("sessNetSessionSelect");
    const hostSel = document.getElementById("sessNetHostSelect");
    const img = document.getElementById("sessQrImg");
    const ph = document.getElementById("sessQrPlaceholder");
    const urlInput = document.getElementById("sessQrUrlInput");
    const sid = Number(sessSel?.value || qrSessionId || 0);
    const sess = sessions.find((s) => Number(s.id) === sid);
    const host = hostSel?.value || "";
    const port = networkInfo?.port || window.location.port || "";
    const hostWithPort = host ? `${host}${port ? `:${port}` : ""}` : window.location.host;

    document.getElementById("btnSessQrModeLive")?.classList.toggle("active", qrMode === "session");
    document.getElementById("btnSessQrModePack")?.classList.toggle("active", qrMode === "pack");

    if (!sess) {
      img?.classList.add("hidden");
      ph?.classList.remove("hidden");
      if (urlInput) urlInput.value = "";
      return;
    }

    qrSessionId = sid;
    const qs = new URLSearchParams();
    if (host) qs.set("host", host);
    qs.set("mode", qrMode);
    if (img) {
      img.src = `/api/sessions/${sid}/qr.svg?${qs.toString()}`;
      img.classList.remove("hidden");
    }
    ph?.classList.add("hidden");

    const proto = window.location.protocol || "http:";
    const targetUrl = qrMode === "pack"
      ? `${proto}//${hostWithPort}/api/sessions/by-token/${encodeURIComponent(sess.share_token || "")}/pack`
      : `${proto}//${hostWithPort}/session/${encodeURIComponent(sess.share_token || "")}`;
    if (urlInput) urlInput.value = targetUrl;
  }

  async function loadTabletTab() {
    const netBox = document.getElementById("sessNetStatusBox");
    const hostSel = document.getElementById("sessNetHostSelect");
    const sessSel = document.getElementById("sessNetSessionSelect");

    try {
      const [net, list] = await Promise.all([
        window.DavidAPI.getNetworkInfo().catch(() => null),
        window.DavidAPI.listSessions().catch(() => []),
      ]);
      networkInfo = net;
      sessions = Array.isArray(list) ? list : (Array.isArray(list?.sessions) ? list.sessions : []);
    } catch (_e) {
      // handled below
    }

    if (netBox) {
      const isLan = Boolean(networkInfo?.lan_enabled);
      netBox.className = `sess-net-banner ${isLan ? "is-lan" : "is-local"}`;
      if (isLan) {
        const ips = Array.isArray(networkInfo?.lan_ips) ? networkInfo.lan_ips.join(", ") : "";
        netBox.innerHTML = `<strong>🟢 WLAN-Modus aktiv (${esc(networkInfo.bind_host || "0.0.0.0")}:${esc(networkInfo.port || "")})</strong><span>iPad &amp; Android können den QR-Code direkt scannen${ips ? ` (${esc(ips)})` : ""}.</span>`;
      } else {
        netBox.innerHTML = `<strong>🟡 Nur lokal gestartet (127.0.0.1)</strong><span>Für iPad/Android im WLAN einfach <code>start_lan.bat</code> starten!</span>`;
      }
    }

    if (hostSel) {
      const ips = Array.isArray(networkInfo?.lan_ips) ? networkInfo.lan_ips : [];
      const hostWrap = document.getElementById("sessNetHostWrap");
      if (ips.length > 0) {
        hostSel.innerHTML = ips.map((ip) => `<option value="${esc(ip)}">${esc(ip)}</option>`).join("");
        hostWrap?.classList.toggle("hidden", ips.length <= 1);
      } else {
        hostSel.innerHTML = `<option value="127.0.0.1">127.0.0.1 (nur dieser PC)</option>`;
        hostWrap?.classList.add("hidden");
      }
    }

    if (sessSel) {
      if (sessions.length === 0) {
        sessSel.innerHTML = `<option value="">— Keine Sessions vorhanden —</option>`;
      } else {
        sessSel.innerHTML = sessions.map((s) => `<option value="${s.id}">${esc(s.title)}</option>`).join("");
        if (qrSessionId && sessions.some((s) => Number(s.id) === Number(qrSessionId))) {
          sessSel.value = String(qrSessionId);
        } else {
          qrSessionId = Number(sessions[0].id);
          sessSel.value = String(qrSessionId);
        }
      }
    }

    renderQrPreview();
  }

  async function loadExports() {
    const container = document.getElementById("sessExportsList");
    if (!container) return;
    container.innerHTML = `<div class="small muted" style="padding:10px">Lade Offline-Exporte...</div>`;
    try {
      const res = await window.DavidAPI.listSessionExports();
      exportsList = Array.isArray(res) ? res : (Array.isArray(res?.exports) ? res.exports : []);
    } catch (err) {
      container.innerHTML = `<div class="small" style="color:#fca5a5;padding:10px">${esc(err.message || "Exporte konnten nicht geladen werden.")}</div>`;
      return;
    }

    if (exportsList.length === 0) {
      container.innerHTML = `<div class="small muted" style="padding:20px;text-align:center;border:1px dashed var(--border);border-radius:10px">
        Noch keine benannten Offline-Exporte gespeichert.<br>Erstelle unter <strong>„➕ Neue / Bearbeiten“</strong> im Export-Block ein <code>.davidpack</code>, MP4-ZIP oder Gesamt-MP4.
      </div>`;
      return;
    }

    container.innerHTML = exportsList.map((ex) => {
      const fn = ex.filename || "";
      const fmt = String(ex.format || "").toLowerCase();
      const badgeTxt = fmt.includes("davidpack") || fn.endsWith(".davidpack")
        ? "📦 .davidpack"
        : (fmt.includes("whatsapp") || /whatsapp/i.test(fn)
          ? "💬 WhatsApp-MP4"
          : (fmt.includes("zip") || fn.endsWith(".zip") ? "🗜 MP4-ZIP" : "🎬 Gesamt-MP4"));
      const dlUrl = ex.download_url || `/api/session-exports/${encodeURIComponent(fn)}`;
      return `
        <div class="sess-card" data-exp-file="${esc(fn)}">
          <div class="sess-card-head">
            <div style="min-width:0;flex:1">
              <div class="sess-card-title mono" style="font-size:13px">${esc(fn)}</div>
              <div class="small muted">${fmtMB(ex.size_bytes)}${ex.created_at ? ` · ${esc(fmtDateShort(ex.created_at))}` : ""}</div>
            </div>
            <span class="badge blue">${badgeTxt}</span>
          </div>
          <div class="sess-card-actions">
            <a class="sm" href="${esc(dlUrl)}" download="${esc(fn)}" style="text-decoration:none;padding:4px 9px;border-radius:6px;background:var(--green-soft);border:1px solid rgba(34,197,94,0.5);color:#86efac;font-weight:600">⬇ Herunterladen</a>
            <button type="button" class="sm" data-exact="archive">☁ In Archiv-Ordner</button>
            <div class="spacer"></div>
            <button type="button" class="danger sm" data-exact="delete">🗑 Löschen</button>
          </div>
        </div>
      `;
    }).join("");

    container.querySelectorAll(".sess-card").forEach((card) => {
      const fn = card.dataset.expFile;
      card.querySelector("[data-exact='archive']")?.addEventListener("click", async (ev) => {
        const btn = ev.currentTarget;
        btn.disabled = true;
        try {
          const res = await window.DavidAPI.copySessionExportToArchive(fn);
          toast(res?.archive_path ? `In Archiv kopiert: ${res.archive_path}` : "In Archiv-Ordner kopiert!", "success");
        } catch (err) {
          toast(err.message || "Kopieren in Archiv-Ordner fehlgeschlagen.", "error");
        } finally {
          btn.disabled = false;
        }
      });
      card.querySelector("[data-exact='delete']")?.addEventListener("click", async () => {
        if (!window.confirm(`Export „${fn}“ wirklich löschen?`)) return;
        try {
          await window.DavidAPI.deleteSessionExport(fn);
          toast("Export gelöscht.");
          await loadExports();
        } catch (err) {
          toast(err.message || "Löschen fehlgeschlagen.", "error");
        }
      });
    });
  }

  function bindEvents() {
    if (bound) return;
    bound = true;

    document.querySelectorAll("#sessionHubModal [data-sess-tab]").forEach((btn) => {
      btn.addEventListener("click", () => switchTab(btn.dataset.sessTab));
    });

    document.getElementById("btnSessRefreshList")?.addEventListener("click", loadSessions);
    document.getElementById("btnSessGoNew")?.addEventListener("click", () => openNewFromCurrentClips());
    document.getElementById("btnSessRefreshExports")?.addEventListener("click", loadExports);

    document.getElementById("btnSessResetBuilder")?.addEventListener("click", () => resetBuilder([]));

    document.getElementById("sessTitleInput")?.addEventListener("input", (ev) => {
      if (!exportNameDirty) {
        const expEl = document.getElementById("sessExportNameInput");
        if (expEl) expEl.value = sanitizeExportHint(ev.target.value);
      }
      updateExportSummaryUI();
    });
    document.getElementById("sessExportNameInput")?.addEventListener("input", () => {
      exportNameDirty = true;
      updateExportSummaryUI();
    });
    document.getElementById("btnSessTogglePin")?.addEventListener("click", () => {
      const wrap = document.getElementById("sessPinWrap");
      wrap?.classList.toggle("hidden");
      if (wrap && !wrap.classList.contains("hidden")) {
        document.getElementById("sessPinInput")?.focus();
      }
    });
    document.getElementById("sessPinInput")?.addEventListener("input", syncPinBadgeUI);
    document.getElementById("btnSessPinResetDefault")?.addEventListener("click", () => {
      const pinEl = document.getElementById("sessPinInput");
      if (pinEl) pinEl.value = getKabineSettings().default_pin;
      syncPinBadgeUI();
    });
    document.getElementById("btnSessToggleExportOpts")?.addEventListener("click", () => {
      document.getElementById("sessExportAdvancedOpts")?.classList.toggle("hidden");
    });
    ["sessExportFormatSelect", "sessExportBurnDrawings", "sessExportCopyArchive"].forEach((id) => {
      document.getElementById(id)?.addEventListener("change", updateExportSummaryUI);
    });

    document.getElementById("btnSessTakeFiltered")?.addEventListener("click", () => {
      const clips = ctx.getFilteredClips?.() || [];
      addClipsIntoBuilder(clips, false);
    });
    document.getElementById("btnSessTakeAllVideo")?.addEventListener("click", () => {
      const st = ctx.getState?.() || {};
      addClipsIntoBuilder(st.clips || [], false);
    });
    document.getElementById("btnSessAddOtherClips")?.addEventListener("click", async () => {
      const vid = Number(document.getElementById("sessAddOtherVideoSelect")?.value || 0);
      if (!vid) {
        toast("Bitte zuerst ein Video auswählen.", "error");
        return;
      }
      try {
        const clips = await window.DavidAPI.listClips(vid);
        addClipsIntoBuilder(Array.isArray(clips) ? clips : [], false);
      } catch (err) {
        toast(err.message || "Clips konnten nicht geladen werden.", "error");
      }
    });

    document.getElementById("btnSessSaveOnly")?.addEventListener("click", async (ev) => {
      const btn = ev.currentTarget;
      btn.disabled = true;
      try {
        const saved = await saveCurrentBuilderSession();
        if (saved) {
          toast(`Session „${saved.title}“ gespeichert!`, "success");
          await loadSessions();
        }
      } catch (err) {
        toast(err.message || "Speichern fehlgeschlagen.", "error");
      } finally {
        btn.disabled = false;
      }
    });

    document.getElementById("btnSessSaveAndLive")?.addEventListener("click", async (ev) => {
      const btn = ev.currentTarget;
      btn.disabled = true;
      try {
        const saved = await saveCurrentBuilderSession();
        if (saved) {
          const url = `/session/${encodeURIComponent(saved.share_token || "")}`;
          window.open(url, "_blank", "noopener");
          toast("Kabinen-Ansicht live geöffnet (ohne Export)!", "success");
        }
      } catch (err) {
        toast(err.message || "Live-Start fehlgeschlagen.", "error");
      } finally {
        btn.disabled = false;
      }
    });

    document.getElementById("btnSessSaveAndQr")?.addEventListener("click", async (ev) => {
      const btn = ev.currentTarget;
      btn.disabled = true;
      try {
        const saved = await saveCurrentBuilderSession();
        if (saved) {
          qrSessionId = Number(saved.id);
          switchTab("tablet");
          toast("QR-Code für Tablet bereit!", "success");
        }
      } catch (err) {
        toast(err.message || "Speichern fehlgeschlagen.", "error");
      } finally {
        btn.disabled = false;
      }
    });

    document.getElementById("btnSessPrepare720p")?.addEventListener("click", async (ev) => {
      const btn = ev.currentTarget;
      btn.disabled = true;
      try {
        const saved = await saveCurrentBuilderSession();
        if (saved) {
          await runPrepareSession(saved.id, btn);
        } else {
          btn.disabled = false;
        }
      } catch (err) {
        btn.disabled = false;
        toast(err.message || "720p-Vorbereitung fehlgeschlagen.", "error");
      }
    });

    document.getElementById("btnSessCreateExport")?.addEventListener("click", async (ev) => {
      const btn = ev.currentTarget;
      const dlWrap = document.getElementById("sessExportDownloadWrap");
      if (dlWrap) {
        dlWrap.innerHTML = "";
        dlWrap.classList.add("hidden");
      }
      btn.disabled = true;
      try {
        const saved = await saveCurrentBuilderSession();
        if (!saved) {
          btn.disabled = false;
          return;
        }
        const format = document.getElementById("sessExportFormatSelect")?.value || "davidpack";
        const export_name = (document.getElementById("sessExportNameInput")?.value || "").trim() || sanitizeExportHint(saved.title);
        const burn_drawings = Boolean(document.getElementById("sessExportBurnDrawings")?.checked);
        const copy_to_archive = Boolean(document.getElementById("sessExportCopyArchive")?.checked);

        clearTimeout(exportPollTimer);
        const res = await window.DavidAPI.exportSessionPack(saved.id, {
          format,
          export_name,
          burn_drawings,
          copy_to_archive,
        });
        ctx.onJobStarted?.();
        if (!res?.job_id) {
          toast("Export abgeschlossen!", "success");
          btn.disabled = false;
          return;
        }
        pollJob(
          res.job_id,
          {
            kind: "export",
            wrap: "sessExportProgressWrap",
            fill: "sessExportProgressFill",
            text: "sessExportProgressText",
            pct: "sessExportProgressPct",
          },
          (err, job) => {
            btn.disabled = false;
            if (err) {
              toast(err.message || "Export fehlgeschlagen.", "error");
              return;
            }
            toast("Offline-Export fertig!", "success");
            const dlUrl = job?.result?.download_url || "";
            const fn = job?.result?.filename || export_name;
            if (dlWrap && dlUrl) {
              const archPath = job?.result?.archive?.archive_path || job?.result?.archive_path || "";
              const archErr = job?.result?.archive_error || "";
              let archMsg = "";
              if (archPath) {
                archMsg = `<span class="small muted">☁ Kopiert nach: ${esc(archPath)}</span>`;
              } else if (archErr) {
                archMsg = `<span class="small" style="color:#fca5a5">⚠ Archiv-Kopie: ${esc(archErr)}</span>`;
              }
              dlWrap.innerHTML = `<a href="${esc(dlUrl)}" download="${esc(fn)}" class="sm" style="text-decoration:none;padding:5px 11px;border-radius:6px;background:var(--green);color:#052e16;font-weight:700">⬇ ${esc(fn)} herunterladen</a>${archMsg}`;
              dlWrap.classList.remove("hidden");
            }
            loadExports();
          }
        );
      } catch (err) {
        btn.disabled = false;
        toast(err.message || "Export konnte nicht gestartet werden.", "error");
      }
    });

    document.getElementById("sessNetSessionSelect")?.addEventListener("change", renderQrPreview);
    document.getElementById("sessNetHostSelect")?.addEventListener("change", renderQrPreview);
    document.getElementById("btnSessQrModeLive")?.addEventListener("click", () => {
      qrMode = "session";
      renderQrPreview();
    });
    document.getElementById("btnSessQrModePack")?.addEventListener("click", () => {
      qrMode = "pack";
      renderQrPreview();
    });
    document.getElementById("btnSessCopyUrl")?.addEventListener("click", async () => {
      const val = document.getElementById("sessQrUrlInput")?.value || "";
      if (!val) return;
      try {
        await navigator.clipboard.writeText(val);
        toast("Link in Zwischenablage kopiert!", "success");
      } catch (_e) {
        document.getElementById("sessQrUrlInput")?.select();
        document.execCommand?.("copy");
        toast("Link kopiert!", "success");
      }
    });
    document.getElementById("btnSessOpenUrl")?.addEventListener("click", () => {
      const val = document.getElementById("sessQrUrlInput")?.value || "";
      if (val) window.open(val, "_blank", "noopener");
    });
  }

  function init(nextCtx = {}) {
    ctx = { ...ctx, ...nextCtx };
    bindEvents();
  }

  function openHub(tab = "sessions", opts = {}) {
    bindEvents();
    if (opts.sessionId) qrSessionId = Number(opts.sessionId);
    openModal();
    switchTab(tab);
  }

  function openNewFromCurrentClips() {
    bindEvents();
    const st = ctx.getState?.() || {};
    const filtered = ctx.getFilteredClips?.() || [];
    const initial = filtered.length > 0 ? filtered : (st.clips || []);
    resetBuilder(initial);
    openModal();
    switchTab("builder");
  }

  async function quickOpenLive() {
    bindEvents();
    const st = ctx.getState?.() || {};
    const filtered = ctx.getFilteredClips?.() || [];
    const clips = filtered.length > 0 ? filtered : (st.clips || []);
    if (!clips || clips.length === 0) {
      openHub("sessions");
      toast("Keine aktuellen Clips – wähle eine gespeicherte Session oder erstelle eine neue.");
      return;
    }
    try {
      const title = suggestTitle();
      const saved = await window.DavidAPI.createSession({
        title,
        description: "Sofort-Ansicht (live ohne Export)",
        team_id: st.teamId || null,
        primary_video_id: st.video?.id || null,
        items: clips.map((c, idx) => ({
          clip_id: Number(c.id),
          sort_order: idx,
          coach_note: c.notes || "",
          default_speed: 1.0,
          loop_enabled: false,
          show_drawings: true,
        })),
      });
      const url = `/session/${encodeURIComponent(saved.share_token || "")}`;
      window.open(url, "_blank", "noopener");
      toast(`Kabinen-Modus live geöffnet (${clips.length} Clips, ohne Export)!`, "success");
    } catch (err) {
      toast(err.message || "Sofort-Start fehlgeschlagen.", "error");
      openNewFromCurrentClips();
    }
  }

  function refreshLang() {
    const m = document.getElementById("sessionHubModal");
    if (!m || m.classList.contains("hidden")) return;
    if (activeTab === "sessions") loadSessions();
    if (activeTab === "tablet") loadTabletTab();
    if (activeTab === "exports") loadExports();
    window.DavidI18n?.applyDom?.(m);
  }

  return {
    init,
    openHub,
    quickOpenLive,
    openNewFromCurrentClips,
    refreshLang,
  };
})();
