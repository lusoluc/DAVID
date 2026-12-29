/* DAVID 1.0 - Client Resilience, Input Guards & Error Shield (window.DavidGuard) */
window.DavidGuard = (() => {
  const MAX_CLIENT_ERRORS = 50;
  const MAX_LOG_SENDS_PER_MIN = 8;
  const WINDOWS_RESERVED_NAMES = new Set([
    "CON", "PRN", "AUX", "NUL",
    "COM1", "COM2", "COM3", "COM4", "COM5", "COM6", "COM7", "COM8", "COM9",
    "LPT1", "LPT2", "LPT3", "LPT4", "LPT5", "LPT6", "LPT7", "LPT8", "LPT9",
  ]);
  const FORBIDDEN_FILENAME_RE = /[<>:"/\\|?*]/g;
  const CONTROL_CHARS_RE = /[\u0000-\u001F\u007F]/g;

  const inFlight = new Set();
  const cooldowns = new Map();
  const toastTimes = new Map();
  const clientErrors = [];
  const logSendTimestamps = [];

  let handlersInstalled = false;
  let isSendingLog = false;
  let toastHandler = null;

  function esc(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function resolveElement(el) {
    if (!el) return null;
    if (typeof el === "string") return document.getElementById(el);
    return el;
  }

  function isLocked(key) {
    const k = String(key || "default");
    if (inFlight.has(k)) return true;
    const until = cooldowns.get(k) || 0;
    return Date.now() < until;
  }

  async function runLocked(key, asyncFn, opts = {}) {
    const k = String(key || "default");
    const cooldownMs = Math.max(0, Number(opts.cooldownMs ?? 450));
    const btn = resolveElement(opts.btn);
    const silentBusy = Boolean(opts.silentBusy);

    if (typeof asyncFn !== "function") return null;

    if (inFlight.has(k) || Date.now() < (cooldowns.get(k) || 0)) {
      if (!silentBusy && btn && typeof btn.animate === "function") {
        // Subtle no-op visual nudge instead of duplicate execution
        try {
          btn.classList.add("is-busy");
          setTimeout(() => {
            if (!inFlight.has(k)) btn.classList.remove("is-busy");
          }, 180);
        } catch (_e) {
          // ignore
        }
      }
      return null;
    }

    inFlight.add(k);
    const wasDisabled = btn ? Boolean(btn.disabled) : false;
    if (btn) {
      btn.disabled = true;
      btn.classList.add("is-busy");
      btn.setAttribute("aria-busy", "true");
    }

    try {
      return await asyncFn();
    } finally {
      inFlight.delete(k);
      if (cooldownMs > 0) {
        cooldowns.set(k, Date.now() + cooldownMs);
      } else {
        cooldowns.delete(k);
      }
      if (btn) {
        btn.classList.remove("is-busy");
        btn.removeAttribute("aria-busy");
        if (btn.dataset.guardKeepDisabled !== "1") {
          btn.disabled = wasDisabled;
        }
      }
    }
  }

  function shouldShowToast(msg, windowMs = 2800) {
    const key = String(msg ?? "").trim();
    if (!key) return false;
    const now = Date.now();
    const last = toastTimes.get(key) || 0;
    if (now - last < windowMs) return false;
    toastTimes.set(key, now);
    if (toastTimes.size > 120) {
      for (const [k, ts] of toastTimes.entries()) {
        if (now - ts > Math.max(windowMs, 15000)) toastTimes.delete(k);
      }
    }
    return true;
  }

  function sanitizeFilename(raw, fallback = "Export", maxLen = 60) {
    const safeFallback = String(fallback || "Export").trim() || "Export";
    const limit = Math.max(4, Number(maxLen || 60));

    let s = String(raw ?? "")
      .replace(CONTROL_CHARS_RE, "")
      .replace(FORBIDDEN_FILENAME_RE, "_")
      .replace(/\s+/g, " ")
      .replace(/_+/g, "_")
      .trim();

    // Remove leading/trailing dots and spaces (invalid on Windows)
    s = s.replace(/^[.\s]+|[.\s]+$/g, "");

    if (!s) s = safeFallback;

    // Guard Windows reserved device names (with or without extension)
    const dotIdx = s.indexOf(".");
    const base = (dotIdx >= 0 ? s.slice(0, dotIdx) : s).toUpperCase().trim();
    if (WINDOWS_RESERVED_NAMES.has(base)) {
      s = `_${s}`;
    }

    if (s.length > limit) {
      s = s.slice(0, limit).replace(/[.\s_-]+$/g, "");
    }
    if (!s) s = safeFallback.slice(0, limit);
    return s;
  }

  function _tr(deText, enText, ptPtText, ptBrText) {
    const lang = window.DavidI18n?.getLang?.() || "de";
    if (lang === "en") return enText;
    if (lang === "pt-PT") return ptPtText;
    if (lang === "pt-BR") return ptBrText;
    return deText;
  }

  function validateName(raw, opts = {}) {
    const label = opts.label || "Name";
    const minLen = opts.minLen !== undefined ? Math.max(0, Number(opts.minLen)) : 1;
    const maxLen = opts.maxLen !== undefined ? Math.max(1, Number(opts.maxLen)) : 80;
    const isFilename = Boolean(opts.isFilename);

    const original = String(raw ?? "");
    const withoutCtrl = original.replace(CONTROL_CHARS_RE, "");
    let cleaned = withoutCtrl.replace(/\s+/g, " ").trim();
    const warnings = [];

    if (withoutCtrl !== original) {
      warnings.push("Unsichtbare Steuerzeichen wurden entfernt.");
    }

    if (isFilename) {
      if (FORBIDDEN_FILENAME_RE.test(cleaned)) {
        warnings.push('Unzulässige Dateizeichen (< > : " / \\ | ? *) wurden durch „_“ ersetzt.');
      }
      FORBIDDEN_FILENAME_RE.lastIndex = 0;

      const beforeTrimDots = cleaned;
      const sanitized = sanitizeFilename(cleaned, "", maxLen);
      if (cleaned && beforeTrimDots.replace(FORBIDDEN_FILENAME_RE, "_") !== sanitized) {
        if (WINDOWS_RESERVED_NAMES.has(cleaned.split(".")[0].toUpperCase().trim())) {
          warnings.push("Reservierter Windows-Name wurde automatisch mit „_“ geschützt.");
        } else if (/[.\s]$/.test(beforeTrimDots)) {
          warnings.push("Punkte oder Leerzeichen am Ende wurden entfernt.");
        }
      }
      FORBIDDEN_FILENAME_RE.lastIndex = 0;
      cleaned = sanitized;
    }

    if (cleaned.length < minLen) {
      return {
        ok: false,
        value: cleaned,
        warning: warnings.join(" "),
        error: minLen <= 1
          ? _tr(
              `${label} darf nicht leer sein.`,
              `${label} must not be empty.`,
              `${label} não pode estar vazio.`,
              `${label} não pode ficar vazio.`
            )
          : _tr(
              `${label} muss mindestens ${minLen} Zeichen lang sein.`,
              `${label} must be at least ${minLen} characters long.`,
              `${label} deve ter pelo menos ${minLen} caracteres.`,
              `${label} deve ter pelo menos ${minLen} caracteres.`
            ),
      };
    }

    if (cleaned.length > maxLen) {
      return {
        ok: false,
        value: cleaned.slice(0, maxLen),
        warning: warnings.join(" "),
        error: _tr(
          `${label} ist zu lang (max. ${maxLen} Zeichen).`,
          `${label} is too long (max. ${maxLen} characters).`,
          `${label} é demasiado longo (máx. ${maxLen} caracteres).`,
          `${label} é muito longo (máx. ${maxLen} caracteres).`
        ),
      };
    }

    return {
      ok: true,
      value: cleaned,
      warning: warnings.join(" "),
      error: "",
    };
  }

  function checkFileSize(file, maxMb = 5, label = "Datei") {
    if (!file) {
      return {
        ok: false,
        sizeMb: 0,
        error: _tr(
          `Keine ${label} ausgewählt.`,
          `No ${label} selected.`,
          `Nenhum ficheiro (${label}) selecionado.`,
          `Nenhum arquivo (${label}) selecionado.`
        ),
      };
    }
    const bytes = Number(file.size || 0);
    const sizeMb = bytes / (1024 * 1024);
    const limit = Math.max(0.1, Number(maxMb || 5));
    if (bytes > limit * 1024 * 1024) {
      const fmt = (v, d) => window.DavidI18n?.formatNumber ? window.DavidI18n.formatNumber(v, d) : String(v).replace(".", ",");
      return {
        ok: false,
        sizeMb,
        error: _tr(
          `${label} ist zu groß (${fmt(sizeMb, 1)} MB). Maximal erlaubt: ${fmt(limit, 0)} MB.`,
          `${label} is too large (${fmt(sizeMb, 1)} MB). Maximum allowed: ${fmt(limit, 0)} MB.`,
          `${label} é demasiado grande (${fmt(sizeMb, 1)} MB). Máximo permitido: ${fmt(limit, 0)} MB.`,
          `${label} é muito grande (${fmt(sizeMb, 1)} MB). Máximo permitido: ${fmt(limit, 0)} MB.`
        ),
      };
    }
    return { ok: true, sizeMb, error: "" };
  }

  function bindSafeClick(el, key, asyncFn, opts = {}) {
    const target = resolveElement(el);
    if (!target || typeof asyncFn !== "function") return () => {};
    const handler = (ev) => {
      // Guard against rapid double-click / stuck mouse button repeats
      if (ev && typeof ev.detail === "number" && ev.detail > 1) {
        ev.preventDefault();
        return;
      }
      if (opts.preventDefault && ev) ev.preventDefault();
      if (opts.stopPropagation && ev) ev.stopPropagation();
      void runLocked(key, () => asyncFn(ev), { ...opts, btn: opts.btn !== undefined ? opts.btn : target });
    };
    target.addEventListener("click", handler);
    return () => target.removeEventListener("click", handler);
  }

  function pushClientError(entry) {
    clientErrors.push(entry);
    while (clientErrors.length > MAX_CLIENT_ERRORS) {
      clientErrors.shift();
    }
  }

  function sendClientLogThrottled(entry) {
    if (isSendingLog) return;
    const now = Date.now();
    while (logSendTimestamps.length > 0 && now - logSendTimestamps[0] > 60000) {
      logSendTimestamps.shift();
    }
    if (logSendTimestamps.length >= MAX_LOG_SENDS_PER_MIN) return;
    logSendTimestamps.push(now);
    isSendingLog = true;

    const payload = {
      level: "error",
      type: entry.type,
      message: entry.message,
      source: entry.source || "",
      line: entry.line || 0,
      col: entry.col || 0,
      stack: String(entry.stack || "").slice(0, 1800),
      url: entry.url || window.location.href,
      timestamp: entry.ts,
    };

    let p;
    try {
      if (window.DavidAPI && typeof window.DavidAPI.sendClientLog === "function") {
        p = Promise.resolve(window.DavidAPI.sendClientLog(payload));
      } else {
        p = fetch("/api/system/client-log", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        });
      }
    } catch (_e) {
      isSendingLog = false;
      return;
    }

    p.catch(() => {
      // Never recurse or show toast for background logging failures
    }).finally(() => {
      isSendingLog = false;
    });
  }

  function notifyGlobalError() {
    const msg = _tr(
      "Unerwarteter Anzeigefehler – DAVID läuft weiter. Details findest du unter ⚙ Einstellungen → System → Diagnose-Paket.",
      "Unexpected display error – DAVID keeps running. Find details under ⚙ Settings → System → Diagnostics Pack.",
      "Erro de apresentação inesperado – o DAVID continua a funcionar. Encontre detalhes em ⚙ Definições → Sistema → Pacote de Diagnóstico.",
      "Erro de exibição inesperado – o DAVID continua funcionando. Veja detalhes em ⚙ Configurações → Sistema → Pacote de Diagnóstico."
    );
    if (!shouldShowToast(msg, 8000)) return;
    if (typeof toastHandler === "function") {
      try {
        toastHandler(msg, "error");
      } catch (_e) {
        // ignore toast error
      }
    }
  }

  function handleCapturedError(type, message, meta = {}) {
    const msgStr = String(message || "Unbekannter Fehler").slice(0, 500);
    // Ignore benign browser layout notifications
    if (/ResizeObserver loop/i.test(msgStr)) return;

    const entry = {
      ts: new Date().toISOString(),
      type,
      message: msgStr,
      source: String(meta.source || "").slice(0, 300),
      line: Number(meta.line || 0),
      col: Number(meta.col || 0),
      stack: String(meta.stack || "").slice(0, 1800),
      url: String(window.location?.href || ""),
    };
    pushClientError(entry);
    sendClientLogThrottled(entry);
    notifyGlobalError();
  }

  function installGlobalHandlers(toastFn = null) {
    const fn = typeof toastFn === "function" ? toastFn : toastFn?.toast;
    if (typeof fn === "function") toastHandler = fn;
    if (handlersInstalled) return;
    handlersInstalled = true;

    window.addEventListener("error", (ev) => {
      const errObj = ev?.error;
      const message = errObj?.message || ev?.message || "Laufzeitfehler";
      handleCapturedError("error", message, {
        source: ev?.filename || "",
        line: ev?.lineno || 0,
        col: ev?.colno || 0,
        stack: errObj?.stack || "",
      });
    });

    window.addEventListener("unhandledrejection", (ev) => {
      const reason = ev?.reason;
      let message = "Unbehandelte asynchrone Aktion";
      let stack = "";
      if (reason instanceof Error) {
        message = reason.message || reason.name || message;
        stack = reason.stack || "";
      } else if (typeof reason === "string") {
        message = reason;
      } else if (reason && typeof reason === "object") {
        message = reason.message || reason.detail || JSON.stringify(reason).slice(0, 300);
      }
      handleCapturedError("unhandledrejection", message, { stack });
    });
  }

  function getClientErrors() {
    return clientErrors.slice();
  }

  function clearClientErrors() {
    clientErrors.length = 0;
  }

  // Install listeners immediately so early startup errors are captured cleanly
  installGlobalHandlers();

  return {
    esc,
    isLocked,
    runLocked,
    shouldShowToast,
    sanitizeFilename,
    validateName,
    checkFileSize,
    bindSafeClick,
    installGlobalHandlers,
    getClientErrors,
    clearClientErrors,
  };
})();
