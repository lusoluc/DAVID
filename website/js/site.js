/* ============================================================================
 * DAVID 1.0 Website Interactive Controller — david.carloslucas.de
 * Zero-CDN · Vanilla JS · Expects window.DavidSiteI18n loaded beforehand
 * ============================================================================ */
(function () {
  "use strict";

  var HANDBOOK_MAP = {
    de: "./docs/HANDBUCH.html",
    en: "./docs/HANDBUCH_en.html",
    "pt-PT": "./docs/HANDBUCH_pt-PT.html",
    "pt-BR": "./docs/HANDBUCH_pt-BR.html"
  };

  var COUNT_LABELS = {
    de: function (n, total) { return n + " / " + total + " Treffer"; },
    en: function (n, total) { return n + " / " + total + " results"; },
    "pt-PT": function (n, total) { return n + " / " + total + " resultados"; },
    "pt-BR": function (n, total) { return n + " / " + total + " resultados"; }
  };

  function getI18n() {
    return window.DavidSiteI18n || null;
  }

  function getCurrentLang() {
    var i18n = getI18n();
    if (i18n && typeof i18n.getLang === "function") {
      return i18n.getLang() || "de";
    }
    try {
      return window.localStorage.getItem("david_lang") || "de";
    } catch (_err) {
      return "de";
    }
  }

  function getHandbookUrl(lang) {
    var i18n = getI18n();
    if (i18n && typeof i18n.getHandbookUrl === "function") {
      return i18n.getHandbookUrl(lang);
    }
    return HANDBOOK_MAP[lang] || HANDBOOK_MAP.de;
  }

  function syncLangUI(lang) {
    var activeLang = lang || getCurrentLang();
    var buttons = document.querySelectorAll("[data-site-lang]");
    buttons.forEach(function (btn) {
      var isMatch = btn.getAttribute("data-site-lang") === activeLang;
      btn.classList.toggle("active", isMatch);
      btn.classList.toggle("is-active", isMatch);
      btn.setAttribute("aria-pressed", isMatch ? "true" : "false");
    });

    var handbookUrl = getHandbookUrl(activeLang);
    var handbookLinks = document.querySelectorAll("a[data-handbook-link]");
    handbookLinks.forEach(function (link) {
      var fixedLang = link.getAttribute("data-handbook-link");
      if (fixedLang && HANDBOOK_MAP[fixedLang]) {
        link.setAttribute("href", HANDBOOK_MAP[fixedLang]);
      } else {
        link.setAttribute("href", handbookUrl);
      }
    });
  }

  function initLanguageSwitcher() {
    var i18n = getI18n();
    if (i18n && typeof i18n.init === "function") {
      i18n.init();
    }

    syncLangUI(getCurrentLang());

    document.addEventListener("click", function (ev) {
      var btn = ev.target.closest("[data-site-lang]");
      if (!btn) return;
      var lang = btn.getAttribute("data-site-lang");
      if (!lang) return;
      ev.preventDefault();

      var api = getI18n();
      if (api && typeof api.setLang === "function") {
        api.setLang(lang);
      } else {
        try {
          window.localStorage.setItem("david_lang", lang);
        } catch (_err) {
          /* ignore storage restrictions */
        }
        document.documentElement.lang = lang;
      }
      syncLangUI(lang);
    });

    if (i18n && typeof i18n.onChange === "function") {
      i18n.onChange(function (newLang) {
        syncLangUI(newLang);
      });
    }
  }

  /* ---------------- Active Navigation Highlighting ---------------- */
  function initActiveNav() {
    var path = window.location.pathname || "/";
    var file = path.split("/").pop();
    if (!file || file === "/") {
      file = "index.html";
    }

    var navLinks = document.querySelectorAll(".nav-links a[href], .mobile-drawer a[href]");
    navLinks.forEach(function (link) {
      var rawHref = link.getAttribute("href") || "";
      if (rawHref.indexOf("http") === 0 || rawHref.indexOf("mailto:") === 0) return;
      var clean = rawHref.split("#")[0].split("?")[0].replace(/^\.\//, "");
      if (!clean) clean = "index.html";
      var isCurrent = clean === file;
      link.classList.toggle("active", isCurrent);
      link.classList.toggle("is-active", isCurrent);
      if (isCurrent) {
        link.setAttribute("aria-current", "page");
      } else {
        link.removeAttribute("aria-current");
      }
    });
  }

  /* ---------------- Mobile Navigation Drawer ---------------- */
  function initMobileDrawer() {
    var btn = document.getElementById("btnMobileNav");
    var drawer = document.getElementById("mobileNavDrawer");
    if (!btn || !drawer) return;

    var backdrop = document.getElementById("mobileNavBackdrop");

    function setOpen(open) {
      btn.classList.toggle("is-open", open);
      btn.setAttribute("aria-expanded", open ? "true" : "false");
      drawer.classList.toggle("is-open", open);
      drawer.classList.toggle("open", open);
      drawer.setAttribute("aria-hidden", open ? "false" : "true");
      if (backdrop) {
        backdrop.classList.toggle("is-open", open);
      }
      document.body.classList.toggle("nav-open", open);
    }

    setOpen(false);

    btn.addEventListener("click", function () {
      var nextOpen = !drawer.classList.contains("is-open");
      setOpen(nextOpen);
    });

    if (backdrop) {
      backdrop.addEventListener("click", function () {
        setOpen(false);
      });
    }

    drawer.addEventListener("click", function (ev) {
      if (ev.target.closest("a")) {
        setOpen(false);
      }
    });

    document.addEventListener("keydown", function (ev) {
      if (ev.key === "Escape" && drawer.classList.contains("is-open")) {
        setOpen(false);
        btn.focus();
      }
    });

    window.addEventListener("resize", function () {
      if (window.innerWidth > 920 && drawer.classList.contains("is-open")) {
        setOpen(false);
      }
    });
  }

  /* ---------------- Role Showcase Tabs (index.html) ---------------- */
  function initRoleTabs() {
    var tabs = Array.prototype.slice.call(document.querySelectorAll("[data-role-tab]"));
    var panes = Array.prototype.slice.call(document.querySelectorAll("[data-role-pane]"));
    if (!tabs.length || !panes.length) return;

    function activate(roleKey, focusTab) {
      tabs.forEach(function (tab) {
        var active = tab.getAttribute("data-role-tab") === roleKey;
        tab.classList.toggle("active", active);
        tab.classList.toggle("is-active", active);
        tab.setAttribute("aria-selected", active ? "true" : "false");
        tab.setAttribute("tabindex", active ? "0" : "-1");
        if (active && focusTab) {
          tab.focus();
        }
      });

      panes.forEach(function (pane) {
        var active = pane.getAttribute("data-role-pane") === roleKey;
        pane.classList.toggle("active", active);
        pane.classList.toggle("is-active", active);
        if (active) {
          pane.removeAttribute("hidden");
        } else {
          pane.setAttribute("hidden", "");
        }
      });
    }

    tabs.forEach(function (tab, idx) {
      tab.addEventListener("click", function () {
        activate(tab.getAttribute("data-role-tab"), false);
      });

      tab.addEventListener("keydown", function (ev) {
        var targetIdx = -1;
        if (ev.key === "ArrowRight") targetIdx = (idx + 1) % tabs.length;
        else if (ev.key === "ArrowLeft") targetIdx = (idx - 1 + tabs.length) % tabs.length;
        else if (ev.key === "Home") targetIdx = 0;
        else if (ev.key === "End") targetIdx = tabs.length - 1;
        if (targetIdx >= 0) {
          ev.preventDefault();
          activate(tabs[targetIdx].getAttribute("data-role-tab"), true);
        }
      });
    });

    var initial = tabs.find(function (t) {
      return t.classList.contains("active") ||
        t.classList.contains("is-active") ||
        t.getAttribute("aria-selected") === "true";
    }) || tabs[0];

    activate(initial.getAttribute("data-role-tab"), false);
  }

  /* ---------------- Interactive FAQ Accordion, Search & Filter ---------------- */
  function initFaq() {
    var items = Array.prototype.slice.call(document.querySelectorAll(".faq-item"));
    var searchInput = document.getElementById("faqSearchInput");
    var clearBtn = document.getElementById("faqSearchClear");
    var countEl = document.getElementById("faqMatchCount");
    var emptyEl = document.getElementById("faqEmptyState") || document.querySelector(".faq-empty");
    var catBtns = Array.prototype.slice.call(document.querySelectorAll("[data-faq-cat]"));

    if (!items.length && !searchInput && !catBtns.length) return;

    var activeCat = "all";

    function setItemOpen(item, open) {
      item.classList.toggle("is-open", open);
      item.classList.toggle("open", open);
      var toggle = item.querySelector("[data-faq-toggle]") || item.querySelector(".faq-question");
      var answer = item.querySelector(".faq-answer");
      if (toggle) toggle.setAttribute("aria-expanded", open ? "true" : "false");
      if (answer) answer.setAttribute("aria-hidden", open ? "false" : "true");
    }

    // Wire accordion toggles
    document.addEventListener("click", function (ev) {
      var toggle = ev.target.closest("[data-faq-toggle]");
      if (!toggle) return;
      var item = toggle.closest(".faq-item");
      if (!item) return;
      var nextOpen = !item.classList.contains("is-open");
      setItemOpen(item, nextOpen);
    });

    // Normalize initial aria state
    items.forEach(function (item) {
      setItemOpen(item, item.classList.contains("is-open") || item.classList.contains("open"));
    });

    function getItemCategory(item) {
      return (
        item.getAttribute("data-faq-category") ||
        item.getAttribute("data-category") ||
        item.getAttribute("data-cat") ||
        "all"
      ).toLowerCase();
    }

    function applyFilter() {
      var query = searchInput ? (searchInput.value || "").trim().toLowerCase() : "";
      var visible = 0;

      if (clearBtn) {
        clearBtn.classList.toggle("is-visible", query.length > 0);
      }

      items.forEach(function (item) {
        var cat = getItemCategory(item);
        var catOk = activeCat === "all" || cat === activeCat;
        var text = (item.textContent || "").toLowerCase();
        var queryOk = !query || text.indexOf(query) !== -1;
        var show = catOk && queryOk;

        if (show) {
          item.removeAttribute("hidden");
          visible += 1;
        } else {
          item.setAttribute("hidden", "");
          setItemOpen(item, false);
        }
      });

      if (countEl) {
        var lang = getCurrentLang();
        var formatter = COUNT_LABELS[lang] || COUNT_LABELS.de;
        countEl.textContent = formatter(visible, items.length);
      }

      if (emptyEl) {
        emptyEl.classList.toggle("is-visible", visible === 0);
        if (visible === 0) {
          emptyEl.removeAttribute("hidden");
        } else {
          emptyEl.setAttribute("hidden", "");
        }
      }
    }

    if (searchInput) {
      searchInput.addEventListener("input", applyFilter);
      searchInput.addEventListener("keydown", function (ev) {
        if (ev.key === "Escape" && searchInput.value) {
          searchInput.value = "";
          applyFilter();
        }
      });
    }

    if (clearBtn && searchInput) {
      clearBtn.addEventListener("click", function () {
        searchInput.value = "";
        applyFilter();
        searchInput.focus();
      });
    }

    catBtns.forEach(function (btn) {
      btn.addEventListener("click", function () {
        activeCat = (btn.getAttribute("data-faq-cat") || "all").toLowerCase();
        catBtns.forEach(function (b) {
          var isMatch = b === btn;
          b.classList.toggle("active", isMatch);
          b.classList.toggle("is-active", isMatch);
          b.setAttribute("aria-pressed", isMatch ? "true" : "false");
        });
        applyFilter();
      });
    });

    // Re-run filter & localized count when language changes
    var i18n = getI18n();
    if (i18n && typeof i18n.onChange === "function") {
      i18n.onChange(function () {
        applyFilter();
      });
    }

    applyFilter();
  }

  /* ---------------- Screenshot Lightbox ---------------- */
  function ensureLightbox() {
    var lb = document.getElementById("siteLightbox");
    if (lb) return lb;

    lb = document.createElement("div");
    lb.id = "siteLightbox";
    lb.className = "site-lightbox";
    lb.setAttribute("role", "dialog");
    lb.setAttribute("aria-modal", "true");
    lb.setAttribute("aria-hidden", "true");
    lb.innerHTML =
      '<button type="button" class="lightbox-close" data-lightbox-close aria-label="Close">×</button>' +
      '<div class="lightbox-dialog">' +
      '  <img class="lightbox-img" id="siteLightboxImg" src="" alt="">' +
      '  <div class="lightbox-caption" id="siteLightboxCaption"></div>' +
      '</div>';
    document.body.appendChild(lb);
    return lb;
  }

  function initLightbox() {
    var lb = document.getElementById("siteLightbox");
    var lastTrigger = null;

    function getCaption(trigger) {
      var direct = trigger.getAttribute("data-lightbox-caption");
      if (direct) return direct;
      var key = trigger.getAttribute("data-lightbox-caption-key");
      var i18n = getI18n();
      if (key && i18n && typeof i18n.t === "function") {
        var translated = i18n.t(key);
        if (translated && translated !== key) return translated;
      }
      var figcap = trigger.querySelector("figcaption, .screenshot-caption");
      if (figcap) return (figcap.textContent || "").trim();
      var img = trigger.tagName === "IMG" ? trigger : trigger.querySelector("img");
      return img ? (img.getAttribute("alt") || "") : "";
    }

    function openLightbox(trigger) {
      var src = trigger.getAttribute("data-lightbox-src");
      if (!src) return;
      lb = lb || ensureLightbox();
      var imgEl = lb.querySelector(".lightbox-img") || document.getElementById("siteLightboxImg");
      var capEl = lb.querySelector(".lightbox-caption") || document.getElementById("siteLightboxCaption");
      var caption = getCaption(trigger);
      var alt = trigger.getAttribute("data-lightbox-alt") || caption || "Screenshot";

      if (imgEl) {
        imgEl.setAttribute("src", src);
        imgEl.setAttribute("alt", alt);
      }
      if (capEl) {
        capEl.textContent = caption;
      }

      lastTrigger = trigger;
      lb.classList.add("is-open", "open");
      lb.setAttribute("aria-hidden", "false");
      document.body.classList.add("lightbox-open");

      var closeBtn = lb.querySelector("[data-lightbox-close], .lightbox-close");
      if (closeBtn) closeBtn.focus();
    }

    function closeLightbox() {
      if (!lb || !lb.classList.contains("is-open")) return;
      lb.classList.remove("is-open", "open");
      lb.setAttribute("aria-hidden", "true");
      document.body.classList.remove("lightbox-open");
      var imgEl = lb.querySelector(".lightbox-img") || document.getElementById("siteLightboxImg");
      if (imgEl) imgEl.setAttribute("src", "");
      if (lastTrigger && typeof lastTrigger.focus === "function") {
        lastTrigger.focus();
      }
      lastTrigger = null;
    }

    document.addEventListener("click", function (ev) {
      var closeTrigger = ev.target.closest("[data-lightbox-close], .lightbox-close");
      if (closeTrigger && lb && lb.contains(closeTrigger)) {
        ev.preventDefault();
        closeLightbox();
        return;
      }

      if (lb && ev.target === lb) {
        closeLightbox();
        return;
      }

      var trigger = ev.target.closest("[data-lightbox-src]");
      if (trigger) {
        ev.preventDefault();
        openLightbox(trigger);
      }
    });

    document.addEventListener("keydown", function (ev) {
      if (ev.key === "Escape") {
        closeLightbox();
      } else if ((ev.key === "Enter" || ev.key === " ") && document.activeElement) {
        var el = document.activeElement;
        if (el.hasAttribute("data-lightbox-src") && el.tagName !== "BUTTON" && el.tagName !== "A") {
          ev.preventDefault();
          openLightbox(el);
        }
      }
    });
  }

  /* ---------------- Smart Device Detection & PWA Install Prompt ---------------- */
  var deferredInstallPrompt = null;

  function detectDeviceProfile() {
    var allowed = {
      windows: true,
      mac: true,
      ipad: true,
      iphone: true,
      "android-tablet": true,
      "android-phone": true
    };
    try {
      var params = new URLSearchParams(window.location.search || "");
      var override = (params.get("device") || "").toLowerCase().trim();
      if (allowed[override]) return override;
      if (override === "tablet") return "ipad";
      if (override === "phone" || override === "mobile") return "iphone";
    } catch (_err) {
      /* ignore URL parsing edge cases */
    }

    var ua = (navigator.userAgent || "").toLowerCase();
    var platform = (navigator.platform || "").toLowerCase();
    var maxTouch = navigator.maxTouchPoints || 0;

    if (/ipad/.test(ua) || (platform === "macintel" && maxTouch > 1)) {
      return "ipad";
    }
    if (/iphone|ipod/.test(ua)) {
      return "iphone";
    }
    if (/android/.test(ua)) {
      var minDim = Math.min(window.screen ? window.screen.width : window.innerWidth, window.screen ? window.screen.height : window.innerHeight);
      if (/tablet/.test(ua) || (!/mobile/.test(ua)) || minDim >= 600) {
        return "android-tablet";
      }
      return "android-phone";
    }
    if (/mac/.test(ua) || /mac/.test(platform)) {
      return "mac";
    }
    return "windows";
  }

  function pillGroupForProfile(profile) {
    if (profile === "ipad" || profile === "android-tablet") return "tablet";
    if (profile === "iphone" || profile === "android-phone") return "phone";
    if (profile === "mac") return "mac";
    return "windows";
  }

  function initSmartDownload() {
    var box = document.getElementById("smartDeviceBox");
    if (!box) return;

    var panes = box.querySelectorAll("[data-smart-pane]");
    var pills = box.querySelectorAll("[data-device-select]");
    var pkgCards = document.querySelectorAll("[data-pkg-select]");

    function activateProfile(profile) {
      var pillGroup = pillGroupForProfile(profile);
      panes.forEach(function (pane) {
        var match = pane.getAttribute("data-smart-pane") === profile;
        pane.classList.toggle("is-active", match);
        pane.hidden = !match;
      });
      pills.forEach(function (pill) {
        var active = pill.getAttribute("data-device-select") === pillGroup;
        pill.classList.toggle("is-active", active);
        pill.setAttribute("aria-pressed", active ? "true" : "false");
      });
      pkgCards.forEach(function (card) {
        var cardGroup = card.getAttribute("data-pkg-select");
        card.classList.toggle("is-selected", cardGroup === pillGroup);
      });
    }

    var currentProfile = detectDeviceProfile();
    activateProfile(currentProfile);

    pills.forEach(function (pill) {
      pill.addEventListener("click", function () {
        var target = pill.getAttribute("data-device-select");
        if (target === "tablet") activateProfile("ipad");
        else if (target === "phone") activateProfile("iphone");
        else activateProfile(target || "windows");
      });
    });

    pkgCards.forEach(function (card) {
      card.addEventListener("click", function (ev) {
        if (ev.target.closest("a")) return;
        var target = card.getAttribute("data-pkg-select");
        if (target === "tablet") activateProfile(currentProfile === "android-tablet" ? "android-tablet" : "ipad");
        else if (target === "phone") activateProfile(currentProfile === "android-phone" ? "android-phone" : "iphone");
        else activateProfile(target || "windows");
        box.scrollIntoView({ behavior: "smooth", block: "start" });
      });
    });

    // Capture Android Chrome/Edge native 1-click PWA install prompt
    window.addEventListener("beforeinstallprompt", function (ev) {
      ev.preventDefault();
      deferredInstallPrompt = ev;
      document.querySelectorAll("[data-pwa-install-btn]").forEach(function (btn) {
        btn.hidden = false;
      });
    });

    document.querySelectorAll("[data-pwa-install-btn]").forEach(function (btn) {
      btn.addEventListener("click", function (ev) {
        if (!deferredInstallPrompt) return;
        ev.preventDefault();
        deferredInstallPrompt.prompt();
        deferredInstallPrompt.userChoice.then(function () {
          deferredInstallPrompt = null;
        }).catch(function () {
          deferredInstallPrompt = null;
        });
      });
    });
  }

  /* ---------------- Before/After Tactical Vision Slider ---------------- */
  function initVisionSlider() {
    var sliders = document.querySelectorAll("[data-vision-slider]");
    if (!sliders.length) return;

    sliders.forEach(function (root) {
      var compare = root.querySelector(".vision-compare") || root;
      var range = root.querySelector(".vision-range-input");
      var handle = root.querySelector(".vision-handle");
      var defaultPos = parseFloat(root.getAttribute("data-vision-default") || (range ? range.value : "52"));
      if (isNaN(defaultPos)) defaultPos = 52;

      function clampPct(val) {
        return Math.max(0, Math.min(100, val));
      }

      function setPosition(pct) {
        var clamped = Math.round(clampPct(pct) * 10) / 10;
        var posStr = clamped + "%";
        root.style.setProperty("--vision-pos", posStr);
        if (compare !== root) {
          compare.style.setProperty("--vision-pos", posStr);
        }
        if (range && String(range.value) !== String(Math.round(clamped))) {
          range.value = String(Math.round(clamped));
        }
        if (handle) {
          handle.setAttribute("aria-valuenow", String(Math.round(clamped)));
        }
      }

      function updateFromClientX(clientX) {
        var rect = compare.getBoundingClientRect();
        if (!rect.width) return;
        setPosition(((clientX - rect.left) / rect.width) * 100);
      }

      setPosition(defaultPos);

      if (range) {
        range.addEventListener("input", function () {
          setPosition(parseFloat(range.value));
        });
        range.addEventListener("change", function () {
          setPosition(parseFloat(range.value));
        });
      }

      var isDragging = false;
      function onPointerDown(ev) {
        if (ev.target === range) return;
        isDragging = true;
        compare.classList.add("is-dragging");
        updateFromClientX(ev.clientX);
        if (typeof compare.setPointerCapture === "function" && ev.pointerId !== undefined) {
          try { compare.setPointerCapture(ev.pointerId); } catch (_err) { /* ignore */ }
        }
      }

      function onPointerMove(ev) {
        if (!isDragging) return;
        updateFromClientX(ev.clientX);
      }

      function onPointerUp(ev) {
        if (!isDragging) return;
        isDragging = false;
        compare.classList.remove("is-dragging");
        if (typeof compare.releasePointerCapture === "function" && ev.pointerId !== undefined) {
          try { compare.releasePointerCapture(ev.pointerId); } catch (_err) { /* ignore */ }
        }
      }

      if (window.PointerEvent) {
        compare.addEventListener("pointerdown", onPointerDown);
        compare.addEventListener("pointermove", onPointerMove);
        compare.addEventListener("pointerup", onPointerUp);
        compare.addEventListener("pointercancel", onPointerUp);
      } else {
        compare.addEventListener("touchstart", function (ev) {
          if (ev.touches && ev.touches[0]) updateFromClientX(ev.touches[0].clientX);
        }, { passive: true });
        compare.addEventListener("touchmove", function (ev) {
          if (ev.touches && ev.touches[0]) updateFromClientX(ev.touches[0].clientX);
        }, { passive: true });
      }

      var keyTarget = handle || compare;
      keyTarget.addEventListener("keydown", function (ev) {
        if (ev.target === range) return;
        var current = parseFloat(root.style.getPropertyValue("--vision-pos")) || defaultPos;
        var step = ev.shiftKey ? 10 : 4;
        if (ev.key === "ArrowLeft") {
          ev.preventDefault();
          setPosition(current - step);
        } else if (ev.key === "ArrowRight") {
          ev.preventDefault();
          setPosition(current + step);
        } else if (ev.key === "Home") {
          ev.preventDefault();
          setPosition(0);
        } else if (ev.key === "End") {
          ev.preventDefault();
          setPosition(100);
        }
      });
    });
  }

  /* ---------------- Telemetry Counters ([data-count-to]) ---------------- */
  function initTelemetryCounters() {
    var nodes = Array.prototype.slice.call(document.querySelectorAll("[data-count-to]"));
    if (!nodes.length) return;

    var reduceMotion = typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    function formatValue(val, decimals, prefix, suffix) {
      return prefix + val.toFixed(decimals) + suffix;
    }

    function detectDecimals(raw) {
      var dot = String(raw || "").indexOf(".");
      if (dot === -1) return 0;
      return String(raw).length - dot - 1;
    }

    function applyFinal(el) {
      var target = parseFloat(el.getAttribute("data-count-to"));
      if (isNaN(target)) return;
      var decAttr = el.getAttribute("data-count-decimals");
      var decimals = decAttr !== null ? Math.max(0, parseInt(decAttr, 10) || 0) : detectDecimals(el.getAttribute("data-count-to"));
      var prefix = el.getAttribute("data-count-prefix") || "";
      var suffix = el.getAttribute("data-count-suffix") || "";
      el.textContent = formatValue(target, decimals, prefix, suffix);
      el.setAttribute("data-counted", "1");
    }

    function animateNode(el) {
      if (el.getAttribute("data-counted") === "1") return;
      var target = parseFloat(el.getAttribute("data-count-to"));
      if (isNaN(target)) return;
      if (reduceMotion) {
        applyFinal(el);
        return;
      }

      el.setAttribute("data-counted", "1");
      var from = parseFloat(el.getAttribute("data-count-from") || "0");
      if (isNaN(from)) from = 0;
      var duration = parseInt(el.getAttribute("data-count-duration") || "1050", 10);
      if (isNaN(duration)) duration = 1050;
      duration = Math.max(200, Math.min(3000, duration));

      var decAttr = el.getAttribute("data-count-decimals");
      var decimals = decAttr !== null ? Math.max(0, parseInt(decAttr, 10) || 0) : detectDecimals(el.getAttribute("data-count-to"));
      var prefix = el.getAttribute("data-count-prefix") || "";
      var suffix = el.getAttribute("data-count-suffix") || "";

      var start = 0;
      function frame(ts) {
        if (!start) start = ts;
        var t = Math.min(1, (ts - start) / duration);
        var eased = 1 - Math.pow(1 - t, 3);
        var current = from + (target - from) * eased;
        el.textContent = formatValue(current, decimals, prefix, suffix);
        if (t < 1) {
          window.requestAnimationFrame(frame);
        } else {
          el.textContent = formatValue(target, decimals, prefix, suffix);
        }
      }
      window.requestAnimationFrame(frame);
    }

    if (reduceMotion || typeof IntersectionObserver === "undefined") {
      nodes.forEach(applyFinal);
      return;
    }

    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (entry.isIntersecting) {
          animateNode(entry.target);
          io.unobserve(entry.target);
        }
      });
    }, { threshold: 0.2 });

    nodes.forEach(function (el) {
      io.observe(el);
    });
  }

  /* ---------------- Hero Smart Device CTA ([data-hero-smart-cta]) ---------------- */
  var HERO_CTA_COPY = {
    de: {
      windows: "Für Windows herunterladen",
      mac: "Für Mac herunterladen",
      tablet: "Kabinen-App fürs Tablet",
      phone: "Live-Hallen-App öffnen"
    },
    en: {
      windows: "Download for Windows",
      mac: "Download for Mac",
      tablet: "Open Tablet Locker App",
      phone: "Open Live Hall App"
    },
    "pt-PT": {
      windows: "Transferir para Windows",
      mac: "Transferir para Mac",
      tablet: "Abrir App de Balneário",
      phone: "Abrir App de Pavilhão"
    },
    "pt-BR": {
      windows: "Baixar para Windows",
      mac: "Baixar para Mac",
      tablet: "Abrir App de Vestiário",
      phone: "Abrir App de Quadra"
    }
  };

  function setCtaTextPreservingIcons(el, text) {
    var labelTarget = el.querySelector("[data-hero-cta-label]");
    if (labelTarget) {
      labelTarget.textContent = text;
      return;
    }
    var updated = false;
    for (var i = 0; i < el.childNodes.length; i += 1) {
      var node = el.childNodes[i];
      if (node.nodeType === 3 && (node.nodeValue || "").trim().length > 0) {
        node.nodeValue = text;
        updated = true;
        break;
      }
    }
    if (!updated) {
      el.appendChild(document.createTextNode(text));
    }
  }

  function initHeroSmartCta() {
    var ctas = document.querySelectorAll("[data-hero-smart-cta]");
    if (!ctas.length) return;

    function updateCtas() {
      var profile = detectDeviceProfile();
      var group = pillGroupForProfile(profile);
      var lang = getCurrentLang();
      var dict = HERO_CTA_COPY[lang] || HERO_CTA_COPY.de;
      var label = dict[group] || dict.windows;
      var targetHref = "./download.html?device=" + encodeURIComponent(profile);

      ctas.forEach(function (cta) {
        var keepHref = cta.getAttribute("data-hero-keep-href") === "true";
        if (!keepHref && cta.tagName === "A") {
          cta.setAttribute("href", targetHref);
        }
        cta.setAttribute("data-detected-device", group);
        setCtaTextPreservingIcons(cta, label);
      });
    }

    updateCtas();

    var api = getI18n();
    if (api && typeof api.onChange === "function") {
      api.onChange(function () {
        updateCtas();
      });
    }
  }

  /* ---------------- Scroll Reveal ([data-reveal]) ---------------- */
  function initScrollReveal() {
    var nodes = Array.prototype.slice.call(document.querySelectorAll("[data-reveal]"));
    if (!nodes.length) return;

    var reduceMotion = typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduceMotion || typeof IntersectionObserver === "undefined") {
      nodes.forEach(function (el) { el.classList.add("is-visible"); });
      return;
    }

    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (entry.isIntersecting) {
          entry.target.classList.add("is-visible");
          io.unobserve(entry.target);
        }
      });
    }, { threshold: 0.08, rootMargin: "0px 0px -30px 0px" });

    nodes.forEach(function (el) {
      el.classList.add("reveal-item");
      io.observe(el);
    });
  }

  /* ---------------- Boot ---------------- */
  function boot() {
    initLanguageSwitcher();
    initActiveNav();
    initMobileDrawer();
    initRoleTabs();
    initFaq();
    initLightbox();
    initSmartDownload();
    initVisionSlider();
    initTelemetryCounters();
    initHeroSmartCta();
    initScrollReveal();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot);
  } else {
    boot();
  }
})();
