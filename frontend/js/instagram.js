/* Instagram / Promo-Reel Layout Templates & 1-Click Export (window.DavidInstagram) */
window.DavidInstagram = (() => {
  let ctx = {
    getState: () => ({}),
    getFilteredClips: () => [],
    onJobStarted: () => {},
    toast: () => {},
  };

  let templates = [];
  let selectedTemplateId = null;
  let initialized = false;

  function esc(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function readFormTemplate() {
    return {
      name: document.getElementById("igTemplateName")?.value.trim() || "Mein Vereins-Template",
      aspect: document.getElementById("igAspectSelect")?.value || "9:16",
      framing: document.getElementById("igFramingSelect")?.value || "blur_fit",
      style: document.getElementById("igStyleSelect")?.value || "matchday_clean",
      primary_color: document.getElementById("igPrimaryColor")?.value || "#1d4ed8",
      accent_color: document.getElementById("igAccentColor")?.value || "#f59e0b",
      header_text: document.getElementById("igHeaderText")?.value.trim() || "",
      instagram_handle: document.getElementById("igHandleInput")?.value.trim() || "",
      cta_text: document.getElementById("igCtaInput")?.value.trim() || "",
      show_player_badge: Boolean(document.getElementById("igShowPlayer")?.checked),
      show_score_banner: Boolean(document.getElementById("igShowScore")?.checked),
    };
  }

  function writeFormTemplate(tpl) {
    if (!tpl) return;
    const set = (id, val) => {
      const el = document.getElementById(id);
      if (el) el.value = val ?? "";
    };
    const setChk = (id, val) => {
      const el = document.getElementById(id);
      if (el) el.checked = Boolean(val);
    };
    set("igTemplateName", tpl.name || "");
    set("igAspectSelect", tpl.aspect || "9:16");
    set("igFramingSelect", tpl.framing || "blur_fit");
    set("igStyleSelect", tpl.style || "matchday_clean");
    set("igPrimaryColor", tpl.primary_color || "#1d4ed8");
    set("igAccentColor", tpl.accent_color || "#f59e0b");
    set("igHeaderText", tpl.header_text || "");
    set("igHandleInput", tpl.instagram_handle || "");
    set("igCtaInput", tpl.cta_text || "");
    setChk("igShowPlayer", tpl.show_player_badge !== false);
    setChk("igShowScore", tpl.show_score_banner !== false);
    renderPreview();
  }

  function renderTemplateSelect() {
    const sel = document.getElementById("igTemplateSelect");
    if (!sel) return;
    if (templates.length === 0) {
      sel.innerHTML = `<option value="">— Noch kein Template —</option>`;
      return;
    }
    sel.innerHTML = templates
      .map(
        (t) =>
          `<option value="${t.id}" ${Number(t.id) === Number(selectedTemplateId) ? "selected" : ""}>${esc(t.name)}${t.is_default ? " ★" : ""}</option>`
      )
      .join("");
  }

  function _tr(deText, enText, ptPtText, ptBrText) {
    const lang = window.DavidI18n?.getLang?.() || "de";
    if (lang === "en") return enText;
    if (lang === "pt-PT") return ptPtText;
    if (lang === "pt-BR") return ptBrText;
    return deText;
  }

  function updateDurationBadge() {
    const badge = document.getElementById("igDurationBadge");
    if (!badge) return;
    const clips = ctx.getFilteredClips() || [];
    const totalSec = clips.reduce((acc, c) => acc + Math.max(0.3, Number(c.end_time || 0) - Number(c.start_time || 0)), 0);
    const rounded = Math.round(totalSec);
    badge.className = "badge";
    if (clips.length === 0) {
      badge.textContent = _tr("0 Clips (0s)", "0 clips (0s)", "0 clipes (0s)", "0 clipes (0s)");
    } else if (rounded <= 60) {
      badge.classList.add("green");
      badge.textContent = _tr(
        `${clips.length} Clips • ${rounded}s (ideal für Reels)`,
        `${clips.length} clips • ${rounded}s (ideal for Reels)`,
        `${clips.length} clipes • ${rounded}s (ideal para Reels)`,
        `${clips.length} clipes • ${rounded}s (ideal para Reels)`
      );
    } else if (rounded <= 90) {
      badge.classList.add("amber");
      badge.textContent = _tr(
        `${clips.length} Clips • ${rounded}s (noch OK)`,
        `${clips.length} clips • ${rounded}s (still OK)`,
        `${clips.length} clipes • ${rounded}s (ainda OK)`,
        `${clips.length} clipes • ${rounded}s (ainda OK)`
      );
    } else {
      badge.classList.add("red");
      badge.textContent = _tr(
        `${clips.length} Clips • ${rounded}s (> 90s für Reels!)`,
        `${clips.length} clips • ${rounded}s (> 90s for Reels!)`,
        `${clips.length} clipes • ${rounded}s (> 90s para Reels!)`,
        `${clips.length} clipes • ${rounded}s (> 90s para Reels!)`
      );
    }
  }

  function renderPreview() {
    const box = document.getElementById("igPreviewBox");
    if (!box) return;
    const tpl = readFormTemplate();
    const st = ctx.getState();
    const video = st.video || {};
    const clips = ctx.getFilteredClips() || [];
    const sampleClip = clips.find((c) => c.id === st.selectedClipId) || clips[0] || null;

    box.className = `ig-preview-box style-${tpl.style} aspect-${tpl.aspect === "4:5" ? "45" : "916"} framing-${tpl.framing}`;
    box.style.setProperty("--ig-primary", tpl.primary_color);
    box.style.setProperty("--ig-accent", tpl.accent_color);

    const scoreParts = [];
    if (video.team_name && video.opponent) scoreParts.push(`${video.team_name} vs. ${video.opponent}`);
    else if (video.opponent) scoreParts.push(`vs. ${video.opponent}`);
    else if (video.team_name) scoreParts.push(video.team_name);
    if (video.match_date) scoreParts.push(video.match_date);

    const playerText = sampleClip
      ? [
          sampleClip.player_name
            ? `${sampleClip.jersey_number != null ? `#${sampleClip.jersey_number} ` : ""}${sampleClip.player_name}`
            : "",
          sampleClip.title || (sampleClip.tags || [])[0] || "HIGHLIGHT",
        ]
          .filter(Boolean)
          .join(" • ")
      : "#7 MAX MUSTER • TOR";

    const handleStr = tpl.instagram_handle
      ? (tpl.instagram_handle.startsWith("@") ? tpl.instagram_handle : `@${tpl.instagram_handle}`)
      : "";

    box.innerHTML = `
      <div class="ig-prev-top">
        ${tpl.header_text ? `<div class="ig-prev-header">${esc(tpl.header_text.toUpperCase())}</div>` : ""}
        ${tpl.show_score_banner && scoreParts.length ? `<div class="ig-prev-score">${esc(scoreParts.join(" • "))}</div>` : ""}
      </div>
      <div class="ig-prev-stage">
        <div class="ig-prev-court">${tpl.framing === "focus_crop"
          ? _tr("✂ Vollbild-Fokus", "✂ Full-screen focus", "✂ Foco ecrã inteiro", "✂ Foco tela cheia")
          : _tr("🤾 Ganzes Spielfeld", "🤾 Full court", "🤾 Campo inteiro", "🤾 Quadra inteira")}</div>
      </div>
      <div class="ig-prev-bottom">
        ${tpl.show_player_badge ? `<div class="ig-prev-player">${esc(playerText.toUpperCase())}</div>` : ""}
        ${tpl.cta_text ? `<div class="ig-prev-cta">${esc(tpl.cta_text)}</div>` : ""}
        ${handleStr ? `<div class="ig-prev-handle">${esc(handleStr)}</div>` : ""}
      </div>
    `;
    updateDurationBadge();
  }

  async function loadTemplates() {
    const st = ctx.getState();
    try {
      const list = await window.DavidAPI.listSocialTemplates(st.teamId || null);
      templates = Array.isArray(list) ? list : [];
      if (!selectedTemplateId || !templates.some((t) => Number(t.id) === Number(selectedTemplateId))) {
        selectedTemplateId = templates[0]?.id || null;
      }
      renderTemplateSelect();
      const active = templates.find((t) => Number(t.id) === Number(selectedTemplateId));
      if (active) writeFormTemplate(active);
      else renderPreview();
    } catch (err) {
      ctx.toast(err.message || "Templates konnten nicht geladen werden.", "error");
    }
  }

  async function saveTemplate(asNew = false) {
    const st = ctx.getState();
    const data = readFormTemplate();
    if (!data.name) {
      ctx.toast("Bitte gib einen Template-Namen ein.", "error");
      return;
    }
    try {
      let saved;
      if (asNew || !selectedTemplateId) {
        saved = await window.DavidAPI.createSocialTemplate({
          ...data,
          team_id: st.teamId || null,
          is_default: templates.length === 0,
        });
        ctx.toast(`Neues Template gespeichert: ${saved.name}`, "success");
      } else {
        saved = await window.DavidAPI.updateSocialTemplate(selectedTemplateId, data);
        ctx.toast(`Template aktualisiert: ${saved.name}`, "success");
      }
      selectedTemplateId = saved.id;
      await loadTemplates();
    } catch (err) {
      ctx.toast(err.message || "Template konnte nicht gespeichert werden.", "error");
    }
  }

  async function deleteCurrentTemplate() {
    if (!selectedTemplateId) return;
    const active = templates.find((t) => Number(t.id) === Number(selectedTemplateId));
    if (!window.confirm(`Template "${active?.name || ""}" wirklich löschen?`)) return;
    try {
      await window.DavidAPI.deleteSocialTemplate(selectedTemplateId);
      selectedTemplateId = null;
      await loadTemplates();
      ctx.toast("Template gelöscht.");
    } catch (err) {
      ctx.toast(err.message || "Löschen fehlgeschlagen.", "error");
    }
  }

  async function exportReel() {
    const st = ctx.getState();
    if (!st.video) {
      ctx.toast("Bitte lade zuerst ein Video.", "error");
      return;
    }
    const clips = ctx.getFilteredClips() || [];
    if (clips.length === 0) {
      ctx.toast("Erstelle zuerst mindestens einen Clip für dein Instagram-Reel.", "error");
      return;
    }
    const btn = document.getElementById("btnIgExportReel");
    if (btn) btn.disabled = true;
    try {
      const tpl = readFormTemplate();
      const maxH = Number(document.getElementById("igResolutionSelect")?.value || 720);
      await window.DavidAPI.startExport(st.video.id, {
        clip_ids: clips.map((c) => c.id),
        mode: "instagram_reel",
        template_id: selectedTemplateId || null,
        template: tpl,
        apply_clip_crop: true,
        include_hud: false,
        include_drawings: false,
        include_freeze: false,
        max_height: maxH,
      });
      ctx.onJobStarted?.();
      ctx.toast(`Instagram-Reel (${tpl.aspect}) wird im Hintergrund erstellt! Siehe Status oben.`, "success");
    } catch (err) {
      ctx.toast(err.message || "Instagram-Export fehlgeschlagen.", "error");
    } finally {
      if (btn) btn.disabled = false;
    }
  }

  function applyTeamColors() {
    const st = ctx.getState();
    const team = (st.teams || []).find((t) => Number(t.id) === Number(st.teamId));
    if (!team) {
      ctx.toast("Kein Team ausgewählt.");
      return;
    }
    if (team.primary_color) document.getElementById("igPrimaryColor").value = team.primary_color;
    if (team.gk_color) document.getElementById("igAccentColor").value = team.gk_color;
    renderPreview();
    ctx.toast("Teamfarben übernommen!", "success");
  }

  function bindOnce() {
    if (initialized) return;
    initialized = true;

    document.getElementById("igTemplateSelect")?.addEventListener("change", (ev) => {
      selectedTemplateId = Number(ev.target.value) || null;
      const found = templates.find((t) => Number(t.id) === Number(selectedTemplateId));
      if (found) writeFormTemplate(found);
    });

    [
      "igTemplateName",
      "igAspectSelect",
      "igFramingSelect",
      "igStyleSelect",
      "igPrimaryColor",
      "igAccentColor",
      "igHeaderText",
      "igHandleInput",
      "igCtaInput",
      "igShowPlayer",
      "igShowScore",
    ].forEach((id) => {
      const el = document.getElementById(id);
      if (!el) return;
      el.addEventListener("input", renderPreview);
      el.addEventListener("change", renderPreview);
    });

    document.getElementById("btnIgSaveTemplate")?.addEventListener("click", () => saveTemplate(false));
    document.getElementById("btnIgSaveNewTemplate")?.addEventListener("click", () => saveTemplate(true));
    document.getElementById("btnIgDeleteTemplate")?.addEventListener("click", deleteCurrentTemplate);
    document.getElementById("btnIgUseTeamColors")?.addEventListener("click", applyTeamColors);
    document.getElementById("btnIgExportReel")?.addEventListener("click", exportReel);
  }

  function init(opts) {
    ctx = { ...ctx, ...opts };
    bindOnce();
  }

  function refresh() {
    loadTemplates();
  }

  return { init, refresh, renderPreview, updateDurationBadge };
})();
