/* Säule 3: Global Cross-Video Player Recognition & Assignment Inbox */
window.DavidPlayerInbox = (() => {
  let inboxData = { total_pending: 0, video_counts: [], color_clusters: [], items: [] };
  let currentIdx = 0;
  let initialTotal = 0;
  let filterVideoId = "";
  let filterTargetNumber = "";
  let busy = false;
  let onChanged = () => {};
  let onJumpToVideo = async () => {};
  let toast = () => {};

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

  function isOpen() {
    const m = document.getElementById("playerInboxModal");
    return Boolean(m && !m.classList.contains("hidden"));
  }

  async function refreshBadge() {
    try {
      const res = await window.DavidAPI.listInboxUnknownPlayers({ status: "pending" });
      onChanged(res.total_pending || 0);
      return res;
    } catch (_e) {
      return { total_pending: 0, video_counts: [], color_clusters: [], items: [] };
    }
  }

  async function loadItems(resetProgress = false) {
    try {
      inboxData = await window.DavidAPI.listInboxUnknownPlayers({
        status: "pending",
        video_id: filterVideoId || undefined,
        target_number: filterTargetNumber || undefined,
        include_fuzzy: true,
      });
      if (resetProgress || initialTotal < inboxData.items.length) {
        initialTotal = inboxData.items.length;
      }
      if (currentIdx >= inboxData.items.length) {
        currentIdx = Math.max(0, inboxData.items.length - 1);
      }
      onChanged(inboxData.total_pending || 0);
      render();
      const cur = inboxData.items[currentIdx];
      if (cur && !cur.preview_gif_url) {
        window.DavidAPI.generateUnknownPlayerGif(cur.id)
          .then((updated) => {
            if (updated?.preview_gif_url) {
              cur.preview_gif_url = updated.preview_gif_url;
              renderCard();
            }
          })
          .catch(() => {});
      }
    } catch (err) {
      toast(err.message || "Spieler-Postfach konnte nicht geladen werden.", "error");
    }
  }

  function render() {
    // Video filter dropdown
    const vidSel = document.getElementById("inboxVideoFilter");
    if (vidSel) {
      const opts = [`<option value="">${esc(_t("inbox.all_videos", "Alle Videos"))} (${inboxData.total_pending})</option>`];
      (inboxData.video_counts || []).forEach((vc) => {
        const sub = vc.opponent_club ? ` · ${vc.opponent_club}` : "";
        opts.push(`<option value="${vc.video_id}" ${String(filterVideoId) === String(vc.video_id) ? "selected" : ""}>${esc(vc.video_title + sub)} (${vc.cnt})</option>`);
      });
      vidSel.innerHTML = opts.join("");
    }

    // Color clusters bulk bar
    const clusterBar = document.getElementById("inboxColorClusters");
    if (clusterBar) {
      const cls = inboxData.color_clusters || [];
      if (cls.length === 0) {
        clusterBar.classList.add("hidden");
      } else {
        clusterBar.classList.remove("hidden");
        clusterBar.innerHTML = cls
          .map(
            (cl) => `
              <div class="inbox-cluster-pill">
                <span class="prep-color-dot" style="background:${esc(cl.hex)}"></span>
                <span class="small">${cl.count}×</span>
                <button type="button" class="link-btn small" data-bulk-opp="${esc(cl.hex)}" title="Alle als Gegner behalten">🎯 Gegner</button>
                <button type="button" class="link-btn small" data-bulk-np="${esc(cl.hex)}" title="Alle als Nicht-Spieler ausblenden">🦓</button>
              </div>
            `
          )
          .join("");
        clusterBar.querySelectorAll("[data-bulk-opp]").forEach((btn) => {
          btn.addEventListener("click", () => bulkResolveByHex(btn.dataset.bulkOpp, "mark_opponent"));
        });
        clusterBar.querySelectorAll("[data-bulk-np]").forEach((btn) => {
          btn.addEventListener("click", () => bulkResolveByHex(btn.dataset.bulkNp, "mark_non_player"));
        });
      }
    }

    // Progress bar
    const progTxt = document.getElementById("inboxProgressText");
    const progFill = document.getElementById("inboxProgressFill");
    const done = Math.max(0, initialTotal - inboxData.items.length);
    const pct = initialTotal > 0 ? Math.min(100, Math.round((done / initialTotal) * 100)) : 100;
    if (progTxt) {
      progTxt.textContent =
        inboxData.items.length > 0
          ? `${done} / ${initialTotal} ${_t("inbox.resolved_label", "geklärt")} • ${inboxData.items.length} ${_t("inbox.open_label", "offen")}`
          : _t("inbox.all_done", "Alle Spieler geklärt!");
    }
    if (progFill) progFill.style.width = `${pct}%`;

    renderCard();
  }

  function renderCard() {
    const body = document.getElementById("inboxCardBody");
    if (!body) return;
    if (!inboxData.items.length) {
      body.innerHTML = `
        <div class="inbox-empty">
          <div style="font-size:40px">✅</div>
          <div style="font-weight:700;font-size:17px">${esc(_t("inbox.empty_title", "Alles sauber geklärt!"))}</div>
          <div class="small muted">${esc(_t("inbox.empty_desc", "Keine offenen Spieler-Zuordnungen vorhanden. Du kannst direkt in deinen Projekten weiterarbeiten."))}</div>
        </div>
      `;
      return;
    }

    const c = inboxData.items[currentIdx];
    const mediaSrc = c.preview_gif_url || c.sample_image_url || "";
    const mediaHtml = mediaSrc
      ? `<img class="inbox-gif-img" src="${esc(mediaSrc)}" alt="#${esc(c.detected_number)}">`
      : `<div class="inbox-gif-placeholder">#${esc(c.detected_number ?? "?")}</div>`;

    const suggestions = Array.isArray(c.suggestions) ? c.suggestions.slice(0, 3) : [];
    const sugBtns = suggestions
      .map(
        (s, i) => `
          <button type="button" class="inbox-action-btn is-assign" data-inbox-assign="${s.id}">
            <span class="hotkey-kbd">${i + 1}</span>
            <span>#${esc(s.jersey_number)} ${esc(s.name)}</span>
          </button>
        `
      )
      .join("");

    const oppInfo = [c.opponent_club, c.opponent_team_level].filter(Boolean).join(" · ");
    body.innerHTML = `
      <div class="inbox-card-grid">
        <div class="inbox-media-col">
          ${mediaHtml}
          <div class="row" style="justify-content:center;gap:6px;margin-top:8px">
            ${c.jersey_color_hex ? `<span class="prep-color-dot" style="background:${esc(c.jersey_color_hex)}"></span>` : ""}
            <span class="small muted">${esc(c.video_title)} · ${fmtClock(c.first_seen)}</span>
          </div>
          ${oppInfo ? `<div class="small muted" style="text-align:center">${esc(oppInfo)}</div>` : ""}
          <button type="button" class="ghost sm" id="btnInboxJumpVideo" style="margin-top:6px">▶ ${_t("inbox.jump_video", "Im Video prüfen")}</button>
        </div>
        <div class="inbox-actions-col">
          <div class="row" style="justify-content:space-between;align-items:baseline">
            <div style="font-size:24px;font-weight:800">#${esc(c.detected_number ?? "?")}</div>
            <span class="small muted">${c.occurrences}× • ${Math.round(Number(c.confidence || 0) * 100)} %</span>
          </div>
          ${sugBtns ? `<div class="col" style="gap:6px"><div class="small muted">${esc(_t("inbox.suggest_label", "Eigener Kader (1–3):"))}</div>${sugBtns}</div>` : ""}
          <div class="inbox-special-row">
            <button type="button" class="inbox-action-btn is-opponent" id="btnInboxMarkOpp">
              <span class="hotkey-kbd">G</span>
              <span>🎯 ${_t("inbox.btn_opponent", "Gegner-Spieler behalten")}</span>
            </button>
            <button type="button" class="inbox-action-btn is-nonplayer" id="btnInboxMarkNp">
              <span class="hotkey-kbd">S</span>
              <span>🦓 ${_t("inbox.btn_non_player", "Schiri / Trainer / Zuschauer")}</span>
            </button>
            <button type="button" class="inbox-action-btn" id="btnInboxToggleNew">
              <span class="hotkey-kbd">N</span>
              <span>➕ ${_t("inbox.btn_new_player", "Neu im eigenen Kader")}</span>
            </button>
          </div>
          <div id="inboxNewPlayerForm" class="hidden col" style="gap:6px;padding-top:6px">
            <div class="row" style="gap:6px">
              <input id="inboxNewNum" type="number" min="0" max="99" value="${esc(c.detected_number ?? "")}" placeholder="Nr." style="width:68px">
              <input id="inboxNewName" type="text" placeholder="Vor- und Nachname" style="flex:1">
              <button id="btnInboxSaveNew" type="button" class="primary sm">OK</button>
            </div>
          </div>
          <div class="row" style="justify-content:space-between;margin-top:auto;padding-top:8px">
            <button type="button" class="ghost sm" id="btnInboxPrev" ${currentIdx <= 0 ? "disabled" : ""}>← Zurück</button>
            <button type="button" class="ghost sm" id="btnInboxNext" ${currentIdx >= inboxData.items.length - 1 ? "disabled" : ""}>Überspringen →</button>
          </div>
        </div>
      </div>
    `;

    body.querySelectorAll("[data-inbox-assign]").forEach((btn) => {
      btn.addEventListener("click", () => resolveCurrent({ action: "assign_existing", player_id: Number(btn.dataset.inboxAssign) }));
    });
    document.getElementById("btnInboxMarkOpp")?.addEventListener("click", () =>
      resolveCurrent({
        action: "mark_opponent",
        opponent_club: c.opponent_club || "",
        opponent_team_level: c.opponent_team_level || "",
      })
    );
    document.getElementById("btnInboxMarkNp")?.addEventListener("click", () =>
      resolveCurrent({ action: "mark_non_player" })
    );
    document.getElementById("btnInboxToggleNew")?.addEventListener("click", () => {
      document.getElementById("inboxNewPlayerForm")?.classList.toggle("hidden");
      document.getElementById("inboxNewName")?.focus();
    });
    document.getElementById("btnInboxSaveNew")?.addEventListener("click", () => {
      const name = document.getElementById("inboxNewName")?.value.trim();
      const num = Number(document.getElementById("inboxNewNum")?.value || c.detected_number || 0);
      if (!name) {
        toast("Bitte Spielernamen eingeben.", "error");
        return;
      }
      resolveCurrent({ action: "add_to_roster", name, jersey_number: num });
    });
    document.getElementById("btnInboxPrev")?.addEventListener("click", () => {
      if (currentIdx > 0) {
        currentIdx -= 1;
        renderCard();
      }
    });
    document.getElementById("btnInboxNext")?.addEventListener("click", () => {
      if (currentIdx < inboxData.items.length - 1) {
        currentIdx += 1;
        renderCard();
      }
    });
    document.getElementById("btnInboxJumpVideo")?.addEventListener("click", async () => {
      document.getElementById("playerInboxModal")?.classList.add("hidden");
      await onJumpToVideo(c.video_id, c.first_seen || 0);
    });
  }

  async function resolveCurrent(payload) {
    if (busy || !inboxData.items.length) return;
    const c = inboxData.items[currentIdx];
    busy = true;
    try {
      await window.DavidAPI.resolveUnknownPlayer(c.id, payload);
      if (payload.action === "mark_opponent") {
        toast(`🎯 #${c.detected_number} als Gegner im Index gespeichert.`, "success");
      } else if (payload.action === "mark_non_player") {
        toast(`🦓 Ausgeblendet (kein Spieler).`);
      } else {
        toast(`✅ #${c.detected_number} zugeordnet.`, "success");
      }
      await loadItems(false);
    } catch (err) {
      toast(err.message || "Zuordnung fehlgeschlagen.", "error");
    } finally {
      busy = false;
    }
  }

  async function bulkResolveByHex(hex, action) {
    const cluster = (inboxData.color_clusters || []).find((x) => x.hex === hex);
    if (!cluster || !cluster.candidate_ids.length) return;
    try {
      const res = await window.DavidAPI.bulkResolveInboxUnknownPlayers({
        candidate_ids: cluster.candidate_ids,
        action,
      });
      toast(
        action === "mark_opponent"
          ? `🎯 ${res.resolved_count} Spieler als Gegner im Index gespeichert.`
          : `🦓 ${res.resolved_count} Nicht-Spieler ausgeblendet.`,
        "success"
      );
      await loadItems(false);
    } catch (err) {
      toast(err.message || "Bulk-Aktion fehlgeschlagen.", "error");
    }
  }

  async function open(opts = {}) {
    const modal = document.getElementById("playerInboxModal");
    if (!modal) return;
    filterVideoId = opts.videoId ? String(opts.videoId) : "";
    filterTargetNumber = opts.targetNumber ? String(opts.targetNumber) : "";
    const numInp = document.getElementById("inboxFocusNumberInput");
    if (numInp) numInp.value = filterTargetNumber;
    currentIdx = 0;
    modal.classList.remove("hidden");
    await loadItems(true);
  }

  function handleKeydown(ev) {
    if (!isOpen() || busy) return;
    const tag = String(ev.target?.tagName || "").toLowerCase();
    if (tag === "input" || tag === "textarea" || tag === "select") return;
    const c = inboxData.items[currentIdx];
    if (!c) return;
    const k = ev.key.toLowerCase();
    if (k === "g") {
      ev.preventDefault();
      resolveCurrent({ action: "mark_opponent", opponent_club: c.opponent_club || "", opponent_team_level: c.opponent_team_level || "" });
    } else if (k === "s") {
      ev.preventDefault();
      resolveCurrent({ action: "mark_non_player" });
    } else if (k === "n") {
      ev.preventDefault();
      document.getElementById("inboxNewPlayerForm")?.classList.remove("hidden");
      document.getElementById("inboxNewName")?.focus();
    } else if (["1", "2", "3"].includes(k)) {
      const idx = Number(k) - 1;
      const sug = (c.suggestions || [])[idx];
      if (sug) {
        ev.preventDefault();
        resolveCurrent({ action: "assign_existing", player_id: sug.id });
      }
    }
  }

  function init(opts = {}) {
    onChanged = opts.onChanged || onChanged;
    onJumpToVideo = opts.onJumpToVideo || onJumpToVideo;
    toast = opts.toast || toast;

    document.getElementById("inboxVideoFilter")?.addEventListener("change", (ev) => {
      filterVideoId = ev.target.value || "";
      currentIdx = 0;
      loadItems(true);
    });
    document.getElementById("inboxFocusNumberInput")?.addEventListener("input", (ev) => {
      filterTargetNumber = ev.target.value.replace(/\D/g, "").slice(0, 2);
      currentIdx = 0;
      loadItems(true);
    });
    document.addEventListener("keydown", handleKeydown);
  }

  return { init, open, refreshBadge, loadItems };
})();
