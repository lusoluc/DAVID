/* DAVID 1.0 - Ultra-Simple 1-Click Bug Report & AI-Debug Bundle Modal (window.DavidBugReport) */
window.DavidBugReport = (() => {
  const CATEGORIES = [
    { id: "button_dead", icon: "🖱", key: "bug_report.cat_button_dead", fallback: "Button reagiert nicht" },
    { id: "video_load", icon: "🎬", key: "bug_report.cat_video_load", fallback: "Video lädt nicht" },
    { id: "analysis_export", icon: "⚡", key: "bug_report.cat_analysis_export", fallback: "Analyse / Export hängt" },
    { id: "ui_glitch", icon: "🎨", key: "bug_report.cat_ui_glitch", fallback: "Darstellungsfehler" },
    { id: "ipad_wifi", icon: "📱", key: "bug_report.cat_ipad_wifi", fallback: "iPad / WLAN" },
    { id: "other", icon: "💬", key: "bug_report.cat_other", fallback: "Sonstiges" },
  ];

  let ctx = {
    getState: () => ({}),
    toast: () => {},
  };

  let initialized = false;
  let selectedCategory = "button_dead";
  let lastAutoError = "";
  let cachedReport = null;
  let cachedPayloadSig = "";
  let busy = false;

  function _t(key, fallback, vars = null) {
    const fn = window.DavidI18n?.t;
    let out = fallback;
    if (typeof fn === "function") {
      const val = fn(key);
      if (val && val !== key) out = val;
    }
    if (vars && typeof vars === "object") {
      for (const [k, v] of Object.entries(vars)) {
        out = out.replaceAll(`{${k}}`, String(v ?? ""));
      }
    }
    return out;
  }

  function esc(str) {
    if (window.DavidGuard?.esc) return window.DavidGuard.esc(str);
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function getModal() {
    return document.getElementById("bugReportModal");
  }

  function isOpen() {
    const m = getModal();
    return Boolean(m && !m.classList.contains("hidden"));
  }

  function toast(msg, kind = "") {
    if (typeof ctx.toast === "function") {
      // Pass false as action so error toasts inside the bug reporter don't recursively show "Melden"
      ctx.toast(msg, kind, false);
    }
  }

  function getUiSnapshot() {
    const st = ctx.getState?.() || {};
    const openModals = Array.from(document.querySelectorAll(".overlay-backdrop:not(.hidden)"))
      .map((el) => el.id)
      .filter(Boolean);
    return {
      lang: window.DavidI18n?.getLang?.() || "de",
      mode: String(st.mode || "full"),
      topic: String(st.topic || ""),
      video_loaded: Boolean(st.video?.id),
      clips_count: Array.isArray(st.clips) ? st.clips.length : 0,
      viewport: `${window.innerWidth || 0}x${window.innerHeight || 0}`,
      open_modals: openModals,
      url_path: String(window.location?.pathname || "/"),
      user_agent: String(navigator.userAgent || "").slice(0, 220),
    };
  }

  function buildPayload() {
    const noteEl = document.getElementById("bugReportNote");
    const rawNote = String(noteEl?.value || "").trim();
    const combinedNote = lastAutoError && !rawNote
      ? `[Auto] ${lastAutoError}`
      : (lastAutoError && rawNote && !rawNote.includes(lastAutoError)
        ? `${rawNote}\n[Auto] ${lastAutoError}`
        : rawNote);

    return {
      category: selectedCategory,
      user_note: combinedNote.slice(0, 1500),
      lang: window.DavidI18n?.getLang?.() || "de",
      breadcrumbs: window.DavidGuard?.getBreadcrumbs?.() || [],
      api_history: window.DavidGuard?.getApiHistory?.() || [],
      client_errors: window.DavidGuard?.getClientErrors?.() || [],
      ui_snapshot: getUiSnapshot(),
    };
  }

  function payloadSig(p) {
    return JSON.stringify({
      c: p.category,
      n: p.user_note,
      l: p.lang,
      b: p.breadcrumbs.length,
      a: p.api_history.length,
      e: p.client_errors.length,
    });
  }

  function setStatus(text, tone = "") {
    const el = document.getElementById("bugReportStatus");
    if (!el) return;
    if (!text) {
      el.classList.add("hidden");
      el.textContent = "";
      el.className = "bug-report-status hidden";
      return;
    }
    el.textContent = text;
    el.className = `bug-report-status ${tone ? `is-${tone}` : ""}`;
  }

  function renderChips() {
    const box = document.getElementById("bugReportChips");
    if (!box) return;
    box.innerHTML = CATEGORIES.map((cat) => {
      const active = cat.id === selectedCategory;
      return `<button type="button" class="bug-cat-chip ${active ? "active" : ""}" data-bug-cat="${esc(cat.id)}" aria-pressed="${active}">
        <span>${cat.icon}</span>
        <span>${esc(_t(cat.key, cat.fallback))}</span>
      </button>`;
    }).join("");

    box.querySelectorAll("[data-bug-cat]").forEach((btn) => {
      btn.addEventListener("click", () => {
        selectedCategory = btn.dataset.bugCat || "other";
        cachedReport = null;
        renderChips();
      });
    });
  }

  function renderPreview() {
    const el = document.getElementById("bugReportPreview");
    if (!el) return;
    const crumbs = window.DavidGuard?.getBreadcrumbs?.() || [];
    const apiEvts = window.DavidGuard?.getApiHistory?.() || [];
    const errs = window.DavidGuard?.getClientErrors?.() || [];
    const snap = getUiSnapshot();

    const apiFailCount = apiEvts.filter((x) => !x.ok).length;
    const summaryText = _t(
      "bug_report.preview_summary",
      "{steps} Klick-Schritte · {errors} UI-Fehler · {api} API-Hinweise · Sprache: {lang} · Modus: {mode} · {viewport}",
      {
        steps: crumbs.length,
        errors: errs.length,
        api: apiFailCount > 0 ? `${apiFailCount}/${apiEvts.length}` : apiEvts.length,
        lang: snap.lang.toUpperCase(),
        mode: snap.mode,
        viewport: snap.viewport,
      }
    );

    el.innerHTML = `
      <div class="bug-preview-head">
        <strong>🔍 ${esc(_t("bug_report.preview_title", "Automatisch erfasste KI-Debug-Daten"))}</strong>
        <span class="badge blue">${esc(snap.lang.toUpperCase())}</span>
      </div>
      <div class="small muted">${esc(summaryText)}</div>
      ${lastAutoError ? `<div class="bug-auto-err-pill small">⚠ ${esc(lastAutoError.slice(0, 180))}</div>` : ""}
    `;
  }

  async function copyTextSafe(text) {
    const str = String(text || "");
    if (!str) return false;
    try {
      if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
        await navigator.clipboard.writeText(str);
        return true;
      }
    } catch (_e) {
      // fallback below
    }
    try {
      const ta = document.createElement("textarea");
      ta.value = str;
      ta.setAttribute("readonly", "readonly");
      ta.style.position = "fixed";
      ta.style.left = "-9999px";
      ta.style.top = "0";
      document.body.appendChild(ta);
      ta.focus();
      ta.select();
      const ok = Boolean(document.execCommand && document.execCommand("copy"));
      ta.remove();
      return ok;
    } catch (_e) {
      return false;
    }
  }

  function buildFallbackMarkdown(payload) {
    const lines = [
      "# DAVID 1.0 AI Debug Report (Client Fallback)",
      "",
      `- **Category:** ${payload.category}`,
      `- **Language:** ${payload.ui_snapshot.lang}`,
      `- **Mode:** ${payload.ui_snapshot.mode}`,
      `- **Viewport:** ${payload.ui_snapshot.viewport}`,
      `- **Video Loaded:** ${payload.ui_snapshot.video_loaded}`,
      "",
      "## User Note",
      payload.user_note || "(none)",
      "",
      "## Recent Breadcrumbs",
      ...(payload.breadcrumbs.length
        ? payload.breadcrumbs.map((b) => `- \`${b.ts || ""}\` **${b.type}** ${JSON.stringify(b.detail || {})}`)
        : ["- (none)"]),
      "",
      "## API History (Slow/Failed)",
      ...(payload.api_history.length
        ? payload.api_history.map((a) => `- \`${a.method} ${a.path}\` status=${a.status} ${a.durationMs}ms ${a.message || ""}`)
        : ["- (none)"]),
      "",
      "## Client Errors",
      ...(payload.client_errors.length
        ? payload.client_errors.map((e) => `- \`${e.type}\` ${e.message} (${e.source}:${e.line})`)
        : ["- (none)"]),
    ];
    const markdown = lines.join("\n");
    const subj = encodeURIComponent(`DAVID 1.0 Bug Report [${payload.category}]`);
    const body = encodeURIComponent(markdown.slice(0, 1200));
    return {
      markdown,
      summary_short: `${payload.category}: ${payload.user_note || "Bug report"}`.slice(0, 140),
      mailto_url: `mailto:scrum@carloslucas.de?subject=${subj}&body=${body}`,
      github_issue_url: `https://github.com/lusoluc/DAVID/issues/new?title=${subj}&body=${encodeURIComponent(markdown.slice(0, 2600))}`,
    };
  }

  async function ensureReport() {
    const payload = buildPayload();
    const sig = payloadSig(payload);
    if (cachedReport && cachedPayloadSig === sig) {
      return cachedReport;
    }
    setStatus(_t("bug_report.generating", "Erstelle anonymisierten Debug-Bericht…"), "info");
    try {
      const res = await window.DavidAPI.generateDebugReport(payload);
      cachedReport = res && res.markdown ? res : buildFallbackMarkdown(payload);
      cachedPayloadSig = sig;
      return cachedReport;
    } catch (_err) {
      // Offline / backend not updated yet: still let coach copy full client diagnostics!
      const fb = buildFallbackMarkdown(payload);
      cachedReport = fb;
      cachedPayloadSig = sig;
      return fb;
    }
  }

  function setButtonsBusy(isBusy) {
    busy = isBusy;
    ["btnBugCopyAiPrompt", "btnBugDownloadZip", "btnBugSendEmail", "btnBugOpenGithub"].forEach((id) => {
      const b = document.getElementById(id);
      if (b) b.disabled = isBusy;
    });
  }

  async function handleCopyAi() {
    if (busy) return;
    setButtonsBusy(true);
    try {
      const rep = await ensureReport();
      const copied = await copyTextSafe(rep.markdown || "");
      if (copied) {
        const msg = _t("bug_report.copied_toast", "✅ Debug-Infos kopiert – einfach einfügen!");
        setStatus(msg, "ok");
        toast(msg, "success");
      } else {
        const msg = _t("bug_report.copy_failed", "Kopieren blockiert – bitte Debug-Paket (.zip) speichern.");
        setStatus(msg, "warn");
        toast(msg, "error");
      }
    } finally {
      setButtonsBusy(false);
    }
  }

  async function handleDownloadZip() {
    if (busy) return;
    setButtonsBusy(true);
    try {
      setStatus(_t("bug_report.generating", "Erstelle anonymisierten Debug-Bericht…"), "info");
      const payload = buildPayload();
      const res = await window.DavidAPI.downloadDebugBundle(payload);
      const msg = _t("bug_report.zip_saved_toast", "✅ Debug-Paket gespeichert: {filename}", {
        filename: res?.filename || "DAVID_AI_Debug.zip",
      });
      setStatus(msg, "ok");
      toast(msg, "success");
    } catch (err) {
      const msg = err?.message || _t("bug_report.error_toast", "Debug-Paket konnte nicht erstellt werden.");
      setStatus(msg, "warn");
      toast(msg, "error");
    } finally {
      setButtonsBusy(false);
    }
  }

  async function handleSendEmail() {
    if (busy) return;
    setButtonsBusy(true);
    try {
      const rep = await ensureReport();
      if (rep.mailto_url) {
        setStatus(_t("bug_report.opening_mail", "E-Mail-Programm wird geöffnet…"), "ok");
        window.location.href = rep.mailto_url;
      }
    } finally {
      setButtonsBusy(false);
    }
  }

  async function handleOpenGithub() {
    if (busy) return;
    setButtonsBusy(true);
    try {
      const rep = await ensureReport();
      if (rep.github_issue_url) {
        setStatus(_t("bug_report.opening_github", "GitHub-Issue-Entwurf geöffnet."), "ok");
        window.open(rep.github_issue_url, "_blank", "noopener");
      }
    } finally {
      setButtonsBusy(false);
    }
  }

  function bindEvents() {
    if (initialized) return;
    initialized = true;
    document.getElementById("btnBugCopyAiPrompt")?.addEventListener("click", handleCopyAi);
    document.getElementById("btnBugDownloadZip")?.addEventListener("click", handleDownloadZip);
    document.getElementById("btnBugSendEmail")?.addEventListener("click", handleSendEmail);
    document.getElementById("btnBugOpenGithub")?.addEventListener("click", handleOpenGithub);
    document.getElementById("bugReportNote")?.addEventListener("input", () => {
      cachedReport = null;
    });
  }

  function open(prefill = {}) {
    bindEvents();
    const modal = getModal();
    if (!modal) return;
    if (prefill && typeof prefill === "object") {
      if (prefill.category && CATEGORIES.some((c) => c.id === prefill.category)) {
        selectedCategory = prefill.category;
      }
      if (prefill.autoError) {
        lastAutoError = typeof prefill.autoError === "string"
          ? prefill.autoError
          : String(prefill.autoError.message || "");
      } else if (prefill.resetError) {
        lastAutoError = "";
      }
      const noteEl = document.getElementById("bugReportNote");
      if (noteEl && typeof prefill.note === "string") {
        noteEl.value = prefill.note;
      }
    }
    cachedReport = null;
    cachedPayloadSig = "";
    setStatus("");
    renderChips();
    renderPreview();
    window.DavidI18n?.applyDom?.(modal);
    if (window.DavidModals?.openModal) window.DavidModals.openModal("bugReportModal");
    else modal.classList.remove("hidden");
  }

  function close() {
    if (window.DavidModals?.closeModal) window.DavidModals.closeModal("bugReportModal");
    else getModal()?.classList.add("hidden");
  }

  function refreshLang() {
    if (!isOpen()) return;
    renderChips();
    renderPreview();
    window.DavidI18n?.applyDom?.(getModal());
  }

  function init(options = {}) {
    ctx = { ...ctx, ...options };
    bindEvents();
  }

  return { init, open, close, refreshLang };
})();
