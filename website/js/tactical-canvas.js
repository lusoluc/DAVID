/* ============================================================================
 * DAVID 1.0 Tactical Motion Canvas & Cinema Hero Helper
 * Broadcast Carbon & Gold · Zero-CDN · Vanilla JS
 *
 * Modules:
 *   1. 60fps 3D-perspective Handball Tactical Court (#handball-court-canvas)
 *   2. Optional ambient background video controller ([data-cinema-bg])
 *   3. Before/After Tactical Vision Canvas (#visionBeforeCanvas / #visionAfterCanvas)
 *
 * Exposes window.DavidTacticalCanvas
 * ============================================================================ */
(function () {
  "use strict";

  var PALETTE = {
    carbon: "#0A0B0E",
    slate: "#14171E",
    slateEdge: "#252A36",
    courtTop: "#0B2950",
    courtBottom: "#133E73",
    creaseTop: "#1A5194",
    creaseBottom: "#0E3464",
    vermilion: "#FF4419",
    vermilionSoft: "rgba(255, 68, 25, 0.24)",
    gold: "#D4A359",
    goldSoft: "rgba(212, 163, 89, 0.22)",
    white: "#F7F7F5",
    lineWhite: "rgba(247, 247, 245, 0.9)",
    lineDashed: "rgba(247, 247, 245, 0.56)",
    defenderFill: "#1C212D",
    defenderStroke: "rgba(247, 247, 245, 0.72)",
    ballCore: "#FFF7E8",
    postRed: "#D93829"
  };

  var I18N_DICT = {
    de: {
      gk: "TW",
      pos: ["LA", "RL", "RM", "RR", "KM", "RA"],
      defPrefix: "D",
      zoneGridLabel: "3×3 TOR",
      visionLine1: "3×3 ZONE: OR",
      visionLine2: "PLAYBOOK · POS. RR",
      playText: "Abspielen",
      pauseText: "Pause",
      simPlayAria: "Taktik-Simulation abspielen",
      simPauseAria: "Taktik-Simulation pausieren",
      calibratedTag: "4-PUNKT KALIBRIERT",
      rawTag: "ROHVIDEO · HALLE",
      zoneTag: "3×3 ZIELZONE",
      plays: [
        {
          name: "PHASE 01 · KREUZUNG RL -> RR · SPRUNGWURF",
          zoneLabel: "OBEN RECHTS · 3×3",
          hudPos: "POS: RR",
          hudZone: "3×3: OR",
          hudMode: "PLAYBOOK",
          boxLine1: "OR · RECHTS",
          boxLine2: "POS. RR"
        },
        {
          name: "PHASE 02 · SPERRE & 6M-KREIS-DURCHBRUCH",
          zoneLabel: "UNTEN LINKS · 3×3",
          hudPos: "POS: KM",
          hudZone: "3×3: UL",
          hudMode: "6M-KREIS",
          boxLine1: "UL · LINKS",
          boxLine2: "POS. KM"
        },
        {
          name: "PHASE 03 · VERLAGERUNG & RA-WINKEL",
          zoneLabel: "OBEN LINKS · 3×3",
          hudPos: "POS: RA",
          hudZone: "3×3: OL",
          hudMode: "AUSSEN",
          boxLine1: "OL · LINKS",
          boxLine2: "POS. RA"
        }
      ]
    },
    en: {
      gk: "GK",
      pos: ["LW", "LB", "CB", "RB", "PV", "RW"],
      defPrefix: "D",
      zoneGridLabel: "3×3 GOAL",
      visionLine1: "3×3 ZONE: TR",
      visionLine2: "PLAYBOOK · POS. RB",
      playText: "Play",
      pauseText: "Pause",
      simPlayAria: "Play tactical simulation",
      simPauseAria: "Pause tactical simulation",
      calibratedTag: "4-POINT CALIBRATED",
      rawTag: "RAW HALL FOOTAGE",
      zoneTag: "3×3 TARGET ZONE",
      plays: [
        {
          name: "PHASE 01 · CROSS LB -> RB · JUMP SHOT",
          zoneLabel: "TOP RIGHT · 3×3",
          hudPos: "POS: RB",
          hudZone: "3×3: TR",
          hudMode: "PLAYBOOK",
          boxLine1: "TR · RIGHT",
          boxLine2: "POS. RB"
        },
        {
          name: "PHASE 02 · SCREEN & 6M PIVOT BREAK",
          zoneLabel: "BOTTOM LEFT · 3×3",
          hudPos: "POS: PV",
          hudZone: "3×3: BL",
          hudMode: "6M PIVOT",
          boxLine1: "BL · LEFT",
          boxLine2: "POS. PV"
        },
        {
          name: "PHASE 03 · SWITCH & RW CORNER ANGLE",
          zoneLabel: "TOP LEFT · 3×3",
          hudPos: "POS: RW",
          hudZone: "3×3: TL",
          hudMode: "WING",
          boxLine1: "TL · LEFT",
          boxLine2: "POS. RW"
        }
      ]
    },
    "pt-PT": {
      gk: "GR",
      pos: ["PE", "LE", "CE", "LD", "PV", "PD"],
      defPrefix: "D",
      zoneGridLabel: "BALIZA 3×3",
      visionLine1: "ZONA 3×3: SD",
      visionLine2: "PLAYBOOK · POS. LD",
      playText: "Reproduzir",
      pauseText: "Pausa",
      simPlayAria: "Reproduzir simulação tática",
      simPauseAria: "Pausar simulação tática",
      calibratedTag: "CALIBRAÇÃO 4 PONTOS",
      rawTag: "VÍDEO BRUTO · PAVILHÃO",
      zoneTag: "ZONA ALVO 3×3",
      plays: [
        {
          name: "FASE 01 · CRUZAMENTO LE -> LD · REMATE",
          zoneLabel: "SUPERIOR DIR. · 3×3",
          hudPos: "POS: LD",
          hudZone: "3×3: SD",
          hudMode: "PLAYBOOK",
          boxLine1: "SD · DIR.",
          boxLine2: "POS. LD"
        },
        {
          name: "FASE 02 · BLOQUEIO & RUPTURA AOS 6M",
          zoneLabel: "INFERIOR ESQ. · 3×3",
          hudPos: "POS: PV",
          hudZone: "3×3: IE",
          hudMode: "6M PIVÔ",
          boxLine1: "IE · ESQ.",
          boxLine2: "POS. PV"
        },
        {
          name: "FASE 03 · VARIAÇÃO & ÂNGULO DO PD",
          zoneLabel: "SUPERIOR ESQ. · 3×3",
          hudPos: "POS: PD",
          hudZone: "3×3: SE",
          hudMode: "PONTA",
          boxLine1: "SE · ESQ.",
          boxLine2: "POS. PD"
        }
      ]
    },
    "pt-BR": {
      gk: "GOL",
      pos: ["PE", "AE", "AC", "AD", "PV", "PD"],
      defPrefix: "D",
      zoneGridLabel: "GOL 3×3",
      visionLine1: "ZONA 3×3: SD",
      visionLine2: "PLAYBOOK · POS. AD",
      playText: "Reproduzir",
      pauseText: "Pausar",
      simPlayAria: "Reproduzir simulação tática",
      simPauseAria: "Pausar simulação tática",
      calibratedTag: "CALIBRAÇÃO 4 PONTOS",
      rawTag: "VÍDEO BRUTO · QUADRA",
      zoneTag: "ZONA ALVO 3×3",
      plays: [
        {
          name: "FASE 01 · CRUZAMENTO AE -> AD · ARREMESSO",
          zoneLabel: "SUPERIOR DIR. · 3×3",
          hudPos: "POS: AD",
          hudZone: "3×3: SD",
          hudMode: "PLAYBOOK",
          boxLine1: "SD · DIR.",
          boxLine2: "POS. AD"
        },
        {
          name: "FASE 02 · BLOQUEIO & INFILTRAÇÃO NOS 6M",
          zoneLabel: "INFERIOR ESQ. · 3×3",
          hudPos: "POS: PV",
          hudZone: "3×3: IE",
          hudMode: "6M PIVÔ",
          boxLine1: "IE · ESQ.",
          boxLine2: "POS. PV"
        },
        {
          name: "FASE 03 · VIRADA & ÂNGULO DO PD",
          zoneLabel: "SUPERIOR ESQ. · 3×3",
          hudPos: "POS: PD",
          hudZone: "3×3: SE",
          hudMode: "PONTA",
          boxLine1: "SE · ESQ.",
          boxLine2: "POS. PD"
        }
      ]
    }
  };

  function getLang() {
    var api = window.DavidSiteI18n;
    if (api && typeof api.getLang === "function") {
      var l = api.getLang();
      if (l && I18N_DICT[l]) return l;
    }
    try {
      var stored = window.localStorage.getItem("david_lang");
      if (stored && I18N_DICT[stored]) return stored;
    } catch (_err) {
      /* ignore storage restrictions */
    }
    var docLang = document.documentElement.lang || "";
    if (I18N_DICT[docLang]) return docLang;
    return "de";
  }

  function getCopy() {
    return I18N_DICT[getLang()] || I18N_DICT.de;
  }

  function clamp01(v) {
    return v < 0 ? 0 : (v > 1 ? 1 : v);
  }

  function easeInOut(t) {
    return t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
  }

  function lerp(a, b, t) {
    return a + (b - a) * t;
  }

  function getReducedMotionQuery() {
    if (typeof window.matchMedia !== "function") return null;
    return window.matchMedia("(prefers-reduced-motion: reduce)");
  }

  function prefersReducedMotion() {
    var mq = getReducedMotionQuery();
    return Boolean(mq && mq.matches);
  }

  function hasSaveData() {
    try {
      var conn = navigator.connection || navigator.mozConnection || navigator.webkitConnection;
      return Boolean(conn && conn.saveData);
    } catch (_err) {
      return false;
    }
  }

  function drawRoundedRectPath(ctx, x, y, w, h, r) {
    var rr = Math.min(r, w * 0.5, h * 0.5);
    ctx.beginPath();
    ctx.moveTo(x + rr, y);
    ctx.lineTo(x + w - rr, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + rr);
    ctx.lineTo(x + w, y + h - rr);
    ctx.quadraticCurveTo(x + w, y + h, x + w - rr, y + h);
    ctx.lineTo(x + rr, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - rr);
    ctx.lineTo(x, y + rr);
    ctx.quadraticCurveTo(x, y, x + rr, y);
    ctx.closePath();
  }

  function drawPoly(ctx, points, fill, stroke, lineWidth) {
    if (!ctx || !points.length) return;
    ctx.beginPath();
    ctx.moveTo(points[0].x, points[0].y);
    for (var i = 1; i < points.length; i += 1) {
      ctx.lineTo(points[i].x, points[i].y);
    }
    ctx.closePath();
    if (fill) {
      ctx.fillStyle = fill;
      ctx.fill();
    }
    if (stroke) {
      ctx.strokeStyle = stroke;
      ctx.lineWidth = lineWidth || 1;
      ctx.stroke();
    }
  }

  /* =========================================================================
   * 1. 60FPS 3D-PERSPECTIVE HANDBALL TACTICAL COURT
   * ========================================================================= */
  var PLAYS = [
    {
      targetZone: { col: 2, row: 0 },
      goalHit: { x: 1.18, y: 0.0, z: 1.72 },
      releaseZ: 2.48,
      apexZ: 2.86,
      duration: 5.4,
      attackers: [
        { p0: [-8.3, 2.2], p1: [-8.6, 1.5], p2: [-8.5, 1.3] },
        { p0: [-4.6, 10.6], p1: [-1.4, 9.6], p2: [0.4, 9.8] },
        { p0: [0.2, 11.4], p1: [-3.0, 10.1], p2: [-3.4, 10.4] },
        { p0: [5.4, 10.5], p1: [2.9, 9.2], p2: [2.1, 7.2] },
        { p0: [-1.2, 6.4], p1: [0.3, 6.2], p2: [0.5, 6.1] },
        { p0: [8.4, 2.4], p1: [8.7, 1.6], p2: [8.6, 1.4] }
      ],
      defenders: [
        { p0: [-5.8, 4.3], p1: [-5.4, 4.6], p2: [-5.0, 4.7] },
        { p0: [-3.1, 6.2], p1: [-2.4, 6.4], p2: [-1.7, 6.5] },
        { p0: [-0.8, 6.5], p1: [0.2, 6.6], p2: [0.6, 6.6] },
        { p0: [1.6, 6.5], p1: [2.3, 6.8], p2: [2.2, 6.5] },
        { p0: [4.2, 5.7], p1: [4.5, 5.8], p2: [4.3, 5.6] },
        { p0: [6.4, 3.8], p1: [6.6, 3.6], p2: [6.5, 3.4] }
      ],
      gk: { p0: [-0.3, 1.1], p1: [0.25, 1.3], p2: [0.55, 1.4] },
      passes: [
        { from: 1, to: 2, t0: 0.08, t1: 0.30 },
        { from: 2, to: 3, t0: 0.34, t1: 0.54 }
      ],
      shooterIdx: 3,
      shotT0: 0.62,
      shotT1: 0.84
    },
    {
      targetZone: { col: 0, row: 2 },
      goalHit: { x: -1.12, y: 0.0, z: 0.42 },
      releaseZ: 1.72,
      apexZ: 1.98,
      duration: 5.2,
      attackers: [
        { p0: [-8.2, 2.3], p1: [-8.5, 1.6], p2: [-8.5, 1.5] },
        { p0: [-4.8, 10.4], p1: [-3.2, 8.9], p2: [-2.8, 8.6] },
        { p0: [0.4, 11.2], p1: [-0.6, 8.8], p2: [-0.9, 8.2] },
        { p0: [5.0, 10.4], p1: [4.6, 9.6], p2: [4.8, 9.4] },
        { p0: [1.5, 6.4], p1: [-0.8, 6.2], p2: [-1.1, 5.1] },
        { p0: [8.3, 2.5], p1: [8.5, 1.8], p2: [8.4, 1.6] }
      ],
      defenders: [
        { p0: [-6.0, 4.1], p1: [-5.8, 4.2], p2: [-5.7, 4.1] },
        { p0: [-3.2, 6.2], p1: [-3.0, 6.8], p2: [-2.7, 6.5] },
        { p0: [-0.9, 6.5], p1: [-1.9, 6.6], p2: [-1.9, 6.2] },
        { p0: [1.5, 6.5], p1: [0.9, 6.7], p2: [0.7, 6.4] },
        { p0: [4.1, 5.8], p1: [3.9, 5.9], p2: [3.8, 5.7] },
        { p0: [6.4, 3.9], p1: [6.3, 3.7], p2: [6.2, 3.6] }
      ],
      gk: { p0: [0.2, 1.1], p1: [-0.3, 1.6], p2: [-0.65, 2.0] },
      passes: [
        { from: 1, to: 2, t0: 0.10, t1: 0.30 },
        { from: 2, to: 4, t0: 0.38, t1: 0.56 }
      ],
      shooterIdx: 4,
      shotT0: 0.63,
      shotT1: 0.83
    },
    {
      targetZone: { col: 0, row: 0 },
      goalHit: { x: -1.16, y: 0.0, z: 1.74 },
      releaseZ: 2.24,
      apexZ: 2.66,
      duration: 5.4,
      attackers: [
        { p0: [-8.4, 2.2], p1: [-8.4, 2.0], p2: [-8.3, 2.0] },
        { p0: [-4.5, 10.6], p1: [-3.4, 10.2], p2: [-3.2, 10.3] },
        { p0: [-0.6, 11.0], p1: [1.4, 9.8], p2: [2.0, 9.6] },
        { p0: [4.2, 10.4], p1: [5.6, 8.2], p2: [5.9, 8.0] },
        { p0: [0.4, 6.4], p1: [2.4, 6.1], p2: [2.8, 6.0] },
        { p0: [8.8, 2.9], p1: [7.6, 2.1], p2: [5.4, 2.7] }
      ],
      defenders: [
        { p0: [-5.6, 4.3], p1: [-4.9, 4.7], p2: [-4.7, 4.8] },
        { p0: [-2.8, 6.3], p1: [-1.8, 6.5], p2: [-1.6, 6.4] },
        { p0: [-0.4, 6.5], p1: [0.7, 6.6], p2: [1.0, 6.5] },
        { p0: [2.0, 6.4], p1: [3.2, 6.5], p2: [3.6, 6.3] },
        { p0: [4.5, 5.5], p1: [5.3, 5.5], p2: [5.5, 5.2] },
        { p0: [6.8, 3.3], p1: [7.1, 3.1], p2: [7.0, 2.9] }
      ],
      gk: { p0: [0.0, 1.0], p1: [0.85, 1.35], p2: [1.05, 1.55] },
      passes: [
        { from: 2, to: 3, t0: 0.10, t1: 0.30 },
        { from: 3, to: 5, t0: 0.35, t1: 0.55 }
      ],
      shooterIdx: 5,
      shotT0: 0.62,
      shotT1: 0.85
    }
  ];

  var courtState = {
    canvas: null,
    ctx: null,
    width: 640,
    height: 400,
    currentPlayIdx: 0,
    playElapsed: 0,
    isPlaying: true,
    isVisible: true,
    isTabActive: true,
    reducedMotion: false,
    rafId: 0,
    lastTimestamp: 0
  };

  var REDUCED_MOTION_PROGRESS = 0.89;

  function samplePath(pt, progress) {
    if (progress <= 0.5) {
      var u0 = easeInOut(progress / 0.5);
      return [lerp(pt.p0[0], pt.p1[0], u0), lerp(pt.p0[1], pt.p1[1], u0)];
    }
    var u1 = easeInOut((progress - 0.5) / 0.5);
    return [lerp(pt.p1[0], pt.p2[0], u1), lerp(pt.p1[1], pt.p2[1], u1)];
  }

  function projectCourt(wx, wy, wz) {
    var z = wz || 0;
    var depth = Math.max(4.5, 23.0 - wy);
    var scale = 16.0 / depth;
    var baseScale = 16.0 / 23.0;
    var sx = courtState.width * 0.5 + wx * scale * (courtState.width * 0.052);
    var sy = courtState.height * (0.215 + (scale - baseScale) * 0.94) - z * scale * (courtState.height * 0.082);
    return { x: sx, y: sy, s: scale };
  }

  function buildCreasePoints(radius, steps) {
    var pts = [];
    var n = steps || 32;
    for (var i = 0; i <= n; i += 1) {
      var aL = Math.PI - (i / n) * (Math.PI / 2);
      var xL = -1.5 + Math.cos(aL) * radius;
      var yL = Math.sin(aL) * radius;
      if (xL >= -10 && xL <= 10) pts.push(projectCourt(xL, yL, 0));
    }
    for (var j = 0; j <= n; j += 1) {
      var aR = (Math.PI / 2) - (j / n) * (Math.PI / 2);
      var xR = 1.5 + Math.cos(aR) * radius;
      var yR = Math.sin(aR) * radius;
      if (xR >= -10 && xR <= 10) pts.push(projectCourt(xR, yR, 0));
    }
    return pts;
  }

  function resizeCourtCanvas() {
    var canvas = courtState.canvas;
    var ctx = courtState.ctx;
    if (!canvas || !ctx) return;
    var rect = canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    var dpr = Math.min(window.devicePixelRatio || 1, 2);
    courtState.width = Math.max(280, Math.round(rect.width));
    courtState.height = Math.max(180, Math.round(rect.height));
    canvas.width = Math.round(courtState.width * dpr);
    canvas.height = Math.round(courtState.height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  function syncCourtHud() {
    var play = PLAYS[courtState.currentPlayIdx];
    var copy = getCopy();
    var localizedPlay = copy.plays[courtState.currentPlayIdx] || copy.plays[0];

    var elPhase = document.getElementById("play-phase-label");
    var elSpeed = document.getElementById("hud-speed");
    var elAngle = document.getElementById("hud-angle");
    var elXg = document.getElementById("hud-xg");

    if (elPhase) elPhase.textContent = localizedPlay.name;
    if (elSpeed) elSpeed.textContent = localizedPlay.hudPos;
    if (elAngle) elAngle.textContent = localizedPlay.hudZone;
    if (elXg) elXg.textContent = localizedPlay.hudMode;

    var playBtns = document.querySelectorAll("[data-play]");
    playBtns.forEach(function (btn) {
      var idx = parseInt(btn.getAttribute("data-play"), 10);
      var isActive = idx === courtState.currentPlayIdx;
      btn.classList.toggle("is-active", isActive);
      btn.classList.toggle("active", isActive);
      btn.setAttribute("aria-pressed", isActive ? "true" : "false");
    });

    var toggleBtn = document.getElementById("toggle-sim-btn");
    if (toggleBtn) {
      var activePlayState = courtState.isPlaying && !courtState.reducedMotion;
      toggleBtn.textContent = activePlayState ? copy.pauseText : copy.playText;
      toggleBtn.setAttribute("aria-pressed", activePlayState ? "false" : "true");
      toggleBtn.setAttribute("aria-label", activePlayState ? copy.simPauseAria : copy.simPlayAria);
    }
  }

  function drawCourtFrame(progress) {
    var ctx = courtState.ctx;
    if (!ctx) return;

    var w = courtState.width;
    var h = courtState.height;
    var play = PLAYS[courtState.currentPlayIdx];
    var copy = getCopy();

    ctx.clearRect(0, 0, w, h);

    // 1. Arena Broadcast Carbon Surround
    var bgGrad = ctx.createLinearGradient(0, 0, 0, h);
    bgGrad.addColorStop(0, PALETTE.carbon);
    bgGrad.addColorStop(0.28, "#0F131B");
    bgGrad.addColorStop(1, PALETTE.slate);
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, w, h);

    // Architectural stadium wall behind goal + subtle gold LED hairline
    var backLeft = projectCourt(-13.5, -2.2, 0);
    var backRight = projectCourt(13.5, -2.2, 0);
    var wallH = Math.max(22, backLeft.y);
    ctx.fillStyle = "rgba(7, 8, 11, 0.92)";
    ctx.fillRect(0, 0, w, wallH);

    ctx.strokeStyle = "rgba(212, 163, 89, 0.28)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, wallH);
    ctx.lineTo(w, backRight.y);
    ctx.stroke();

    // 2. Authentic Gerflor / Taraflex Blue Playing Surface
    var flGrad = ctx.createLinearGradient(0, projectCourt(0, 0, 0).y, 0, projectCourt(0, 13.2, 0).y);
    flGrad.addColorStop(0, PALETTE.courtTop);
    flGrad.addColorStop(1, PALETTE.courtBottom);
    drawPoly(ctx, [
      projectCourt(-10, 0, 0),
      projectCourt(10, 0, 0),
      projectCourt(10, 13.2, 0),
      projectCourt(-10, 13.2, 0)
    ], flGrad, PALETTE.lineWhite, 2);

    // Subtle overhead arena lighting sheen
    var sheen = ctx.createRadialGradient(
      w * 0.5, h * 0.44, 12,
      w * 0.5, h * 0.44, w * 0.48
    );
    sheen.addColorStop(0, "rgba(247, 247, 245, 0.08)");
    sheen.addColorStop(1, "rgba(247, 247, 245, 0)");
    ctx.fillStyle = sheen;
    ctx.fillRect(0, wallH, w, h - wallH);

    // Faint longitudinal floor calibration ticks (broadcast precision)
    ctx.save();
    ctx.strokeStyle = "rgba(247, 247, 245, 0.055)";
    ctx.lineWidth = 1;
    for (var gxTick = -8; gxTick <= 8; gxTick += 2) {
      var gt0 = projectCourt(gxTick, 0, 0);
      var gt1 = projectCourt(gxTick, 13.2, 0);
      ctx.beginPath();
      ctx.moveTo(gt0.x, gt0.y);
      ctx.lineTo(gt1.x, gt1.y);
      ctx.stroke();
    }
    ctx.restore();

    // 3. 6-Meter Goal Area + Signal Vermilion Release Pulse
    var creasePts = buildCreasePoints(6.0, 32);
    var crGrad = ctx.createLinearGradient(0, projectCourt(0, 0, 0).y, 0, projectCourt(0, 6.0, 0).y);
    crGrad.addColorStop(0, PALETTE.creaseTop);
    crGrad.addColorStop(1, PALETTE.creaseBottom);
    drawPoly(ctx, creasePts, crGrad, PALETTE.lineWhite, 2);

    var pulseWindow = progress >= play.shotT0 - 0.04 ? (progress - (play.shotT0 - 0.04)) / 0.36 : -1;
    if (pulseWindow >= 0 && pulseWindow <= 1) {
      var pulseRadius = 6.0 + pulseWindow * 1.25;
      var pulseAlpha = (1 - pulseWindow) * 0.72;
      var pulsePts = buildCreasePoints(pulseRadius, 30);
      ctx.save();
      ctx.beginPath();
      for (var pIdx = 0; pIdx < pulsePts.length; pIdx += 1) {
        if (pIdx === 0) ctx.moveTo(pulsePts[pIdx].x, pulsePts[pIdx].y);
        else ctx.lineTo(pulsePts[pIdx].x, pulsePts[pIdx].y);
      }
      ctx.strokeStyle = PALETTE.vermilion;
      ctx.globalAlpha = pulseAlpha;
      ctx.lineWidth = 2.6;
      ctx.stroke();
      ctx.restore();
    }

    // 4. 9-Meter Dashed Free-Throw Line
    var ninePts = buildCreasePoints(9.0, 42);
    ctx.save();
    ctx.setLineDash([7, 7]);
    ctx.strokeStyle = PALETTE.lineDashed;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    for (var nIdx = 0; nIdx < ninePts.length; nIdx += 1) {
      if (nIdx === 0) ctx.moveTo(ninePts[nIdx].x, ninePts[nIdx].y);
      else ctx.lineTo(ninePts[nIdx].x, ninePts[nIdx].y);
    }
    ctx.stroke();
    ctx.restore();

    // 5. 4m Goalkeeper Line & 7m Penalty Mark
    var gkL = projectCourt(-0.45, 4.0, 0);
    var gkR = projectCourt(0.45, 4.0, 0);
    ctx.strokeStyle = "rgba(212, 163, 89, 0.85)";
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.moveTo(gkL.x, gkL.y);
    ctx.lineTo(gkR.x, gkR.y);
    ctx.stroke();

    var penL = projectCourt(-0.55, 7.0, 0);
    var penR = projectCourt(0.55, 7.0, 0);
    ctx.strokeStyle = PALETTE.lineWhite;
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.moveTo(penL.x, penL.y);
    ctx.lineTo(penR.x, penR.y);
    ctx.stroke();

    // 6. 3D Handball Goal (3m wide x 2m high) + 3x3 Target Matrix
    var gBL = projectCourt(-1.5, 0, 0);
    var gBR = projectCourt(1.5, 0, 0);
    var gTL = projectCourt(-1.5, 0, 2.0);
    var gTR = projectCourt(1.5, 0, 2.0);
    var nBL = projectCourt(-1.5, -1.0, 0);
    var nBR = projectCourt(1.5, -1.0, 0);
    var nTL = projectCourt(-1.5, -0.8, 1.92);
    var nTR = projectCourt(1.5, -0.8, 1.92);

    drawPoly(ctx, [gBL, gTL, nTL, nBL], "rgba(247,247,245,0.06)", "rgba(247,247,245,0.24)", 1);
    drawPoly(ctx, [gBR, gTR, nTR, nBR], "rgba(247,247,245,0.06)", "rgba(247,247,245,0.24)", 1);
    drawPoly(ctx, [nBL, nTL, nTR, nBR], "rgba(247,247,245,0.09)", "rgba(247,247,245,0.28)", 1);
    drawPoly(ctx, [gTL, gTR, nTR, nTL], "rgba(247,247,245,0.05)", "rgba(247,247,245,0.22)", 1);

    // 3x3 Grid inside goal mouth
    ctx.save();
    ctx.strokeStyle = "rgba(247,247,245,0.26)";
    ctx.lineWidth = 1;
    for (var col = 1; col <= 2; col += 1) {
      var gxLine = -1.5 + col * 1.0;
      var cBot = projectCourt(gxLine, 0, 0);
      var cTop = projectCourt(gxLine, 0, 2.0);
      ctx.beginPath();
      ctx.moveTo(cBot.x, cBot.y);
      ctx.lineTo(cTop.x, cTop.y);
      ctx.stroke();
    }
    for (var row = 1; row <= 2; row += 1) {
      var gzLine = row * (2.0 / 3);
      var rL = projectCourt(-1.5, 0, gzLine);
      var rR = projectCourt(1.5, 0, gzLine);
      ctx.beginPath();
      ctx.moveTo(rL.x, rL.y);
      ctx.lineTo(rR.x, rR.y);
      ctx.stroke();
    }

    if (progress >= play.shotT1 - 0.04) {
      var hitAlpha = clamp01((progress - (play.shotT1 - 0.04)) / 0.08);
      var zx0 = -1.5 + play.targetZone.col * 1.0;
      var zx1 = zx0 + 1.0;
      var zz1 = 2.0 - play.targetZone.row * (2.0 / 3);
      var zz0 = zz1 - (2.0 / 3);
      ctx.globalAlpha = 0.50 * hitAlpha;
      drawPoly(ctx, [
        projectCourt(zx0, 0, zz0),
        projectCourt(zx1, 0, zz0),
        projectCourt(zx1, 0, zz1),
        projectCourt(zx0, 0, zz1)
      ], PALETTE.vermilion, PALETTE.vermilion, 1.5);
    }
    ctx.restore();

    // Striped Goal Posts & Crossbar
    ctx.lineWidth = 3.2;
    ctx.strokeStyle = PALETTE.white;
    ctx.beginPath();
    ctx.moveTo(gBL.x, gBL.y);
    ctx.lineTo(gTL.x, gTL.y);
    ctx.lineTo(gTR.x, gTR.y);
    ctx.lineTo(gBR.x, gBR.y);
    ctx.stroke();

    ctx.save();
    ctx.setLineDash([5, 5]);
    ctx.strokeStyle = PALETTE.postRed;
    ctx.lineWidth = 3.2;
    ctx.beginPath();
    ctx.moveTo(gBL.x, gBL.y);
    ctx.lineTo(gTL.x, gTL.y);
    ctx.lineTo(gTR.x, gTR.y);
    ctx.lineTo(gBR.x, gBR.y);
    ctx.stroke();
    ctx.restore();

    // 7. Compute Player Positions
    var atkPos = play.attackers.map(function (a) { return samplePath(a, progress); });
    var defPos = play.defenders.map(function (d) { return samplePath(d, progress); });
    var gkPos = samplePath(play.gk, progress);

    // 8. Pass Vectors (crisp dashed gold/white tactical arrows)
    play.passes.forEach(function (pass) {
      if (progress < pass.t0) return;
      var pFrac = clamp01((progress - pass.t0) / (pass.t1 - pass.t0));
      var pFrom = atkPos[pass.from];
      var pTo = atkPos[pass.to];
      var curX = lerp(pFrom[0], pTo[0], pFrac);
      var curY = lerp(pFrom[1], pTo[1], pFrac);
      var sFrom = projectCourt(pFrom[0], pFrom[1], 0.14);
      var sCur = projectCourt(curX, curY, 0.14);

      ctx.save();
      ctx.setLineDash([5, 4]);
      ctx.strokeStyle = "rgba(212, 163, 89, 0.85)";
      ctx.lineWidth = 1.7;
      ctx.beginPath();
      ctx.moveTo(sFrom.x, sFrom.y);
      ctx.lineTo(sCur.x, sCur.y);
      ctx.stroke();
      ctx.restore();

      // Subtle anchor dot at pass origin
      ctx.fillStyle = PALETTE.gold;
      ctx.beginPath();
      ctx.arc(sFrom.x, sFrom.y, 2.2, 0, Math.PI * 2);
      ctx.fill();
    });

    // 9. Draw Players Back-to-Front
    var entities = [];
    entities.push({ id: copy.gk, x: gkPos[0], y: gkPos[1], z: 0, type: "gk", isShooter: false });

    defPos.forEach(function (p, i) {
      entities.push({ id: copy.defPrefix + (i + 1), x: p[0], y: p[1], z: 0, type: "def", isShooter: false });
    });

    atkPos.forEach(function (p, i) {
      var isShooter = i === play.shooterIdx;
      var jumpZ = 0;
      if (isShooter && progress >= play.shotT0 - 0.08 && progress <= play.shotT0 + 0.16) {
        var jPhase = clamp01((progress - (play.shotT0 - 0.08)) / 0.24);
        jumpZ = Math.sin(jPhase * Math.PI) * 0.85;
      }
      entities.push({ id: copy.pos[i] || ("A" + (i + 1)), x: p[0], y: p[1], z: jumpZ, type: "atk", isShooter: isShooter });
    });

    entities.sort(function (a, b) { return a.y - b.y; });

    entities.forEach(function (ent) {
      var shadow = projectCourt(ent.x, ent.y, 0);
      var pos = projectCourt(ent.x, ent.y, ent.z);
      var radius = Math.max(8, pos.s * 11.4);

      // Floor shadow
      ctx.fillStyle = "rgba(6, 7, 10, 0.48)";
      ctx.beginPath();
      ctx.ellipse(shadow.x, shadow.y + 1.5, radius * 0.96, radius * 0.42, 0, 0, Math.PI * 2);
      ctx.fill();

      // Tracking halo ring on shooter & goalkeeper
      if (ent.isShooter || ent.type === "gk") {
        ctx.save();
        ctx.strokeStyle = ent.isShooter ? "rgba(255, 68, 25, 0.65)" : "rgba(212, 163, 89, 0.62)";
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.ellipse(shadow.x, shadow.y + 1.2, radius * 1.42, radius * 0.62, 0, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }

      // Marker disc
      ctx.beginPath();
      ctx.arc(pos.x, pos.y, radius, 0, Math.PI * 2);
      if (ent.type === "atk") {
        ctx.fillStyle = ent.isShooter ? PALETTE.vermilion : PALETTE.white;
      } else if (ent.type === "gk") {
        ctx.fillStyle = PALETTE.gold;
      } else {
        ctx.fillStyle = PALETTE.defenderFill;
      }
      ctx.fill();

      ctx.lineWidth = ent.isShooter ? 2.2 : 1.5;
      ctx.strokeStyle = ent.type === "atk" && !ent.isShooter
        ? PALETTE.carbon
        : (ent.type === "def" ? PALETTE.defenderStroke : PALETTE.white);
      ctx.stroke();

      // Label
      var useDarkText = (ent.type === "atk" && !ent.isShooter) || ent.type === "gk" || ent.isShooter;
      ctx.fillStyle = useDarkText ? PALETTE.carbon : PALETTE.white;
      var fontSize = Math.max(7.5, Math.round(radius * (ent.id.length > 2 ? 0.64 : 0.78)));
      ctx.font = "800 " + fontSize + "px ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(ent.id, pos.x, pos.y + 0.5);
    });

    // 10. Ball & 3D Parabolic Trajectory Arc
    var ballX = atkPos[play.passes[0].from][0];
    var ballY = atkPos[play.passes[0].from][1];
    var ballZ = 1.1;

    if (progress < play.shotT0) {
      var foundPass = false;
      for (var k = 0; k < play.passes.length; k += 1) {
        var passItem = play.passes[k];
        if (progress >= passItem.t0 && progress <= passItem.t1) {
          var u = (progress - passItem.t0) / (passItem.t1 - passItem.t0);
          ballX = lerp(atkPos[passItem.from][0], atkPos[passItem.to][0], u);
          ballY = lerp(atkPos[passItem.from][1], atkPos[passItem.to][1], u);
          ballZ = 1.15 + Math.sin(u * Math.PI) * 0.45;
          foundPass = true;
          break;
        } else if (progress > passItem.t1) {
          ballX = atkPos[passItem.to][0];
          ballY = atkPos[passItem.to][1];
          ballZ = 1.15;
        }
      }
      if (!foundPass && progress >= play.passes[play.passes.length - 1].t1) {
        var sPos = atkPos[play.shooterIdx];
        ballX = sPos[0];
        ballY = sPos[1];
        ballZ = 1.45;
      }
    } else {
      var shotU = clamp01((progress - play.shotT0) / (play.shotT1 - play.shotT0));
      var origin = play.attackers[play.shooterIdx].p2;
      var target = play.goalHit;

      // Ground projection shadow line
      var sh0 = projectCourt(origin[0], origin[1], 0);
      var sh1 = projectCourt(lerp(origin[0], target.x, shotU), lerp(origin[1], target.y, shotU), 0);
      ctx.save();
      ctx.setLineDash([3, 4]);
      ctx.strokeStyle = "rgba(247, 247, 245, 0.34)";
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(sh0.x, sh0.y);
      ctx.lineTo(sh1.x, sh1.y);
      ctx.stroke();
      ctx.restore();

      // Soft outer glow under trajectory
      var steps = 28;
      var maxStep = Math.max(1, Math.floor(shotU * steps));
      ctx.save();
      ctx.strokeStyle = PALETTE.vermilionSoft;
      ctx.lineWidth = 7.5;
      ctx.lineCap = "round";
      ctx.beginPath();
      for (var sg = 0; sg <= maxStep; sg += 1) {
        var fg = sg / steps;
        var gtx = lerp(origin[0], target.x, fg);
        var gty = lerp(origin[1], target.y, fg);
        var gtz = (1 - fg) * (1 - fg) * play.releaseZ + 2 * (1 - fg) * fg * play.apexZ + fg * fg * target.z;
        var gpt = projectCourt(gtx, gty, gtz);
        if (sg === 0) ctx.moveTo(gpt.x, gpt.y);
        else ctx.lineTo(gpt.x, gpt.y);
      }
      ctx.stroke();

      // Crisp Signal Vermilion parabolic curve
      ctx.strokeStyle = PALETTE.vermilion;
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      for (var sc = 0; sc <= maxStep; sc += 1) {
        var fc = sc / steps;
        var ctxX = lerp(origin[0], target.x, fc);
        var ctxY = lerp(origin[1], target.y, fc);
        var ctxZ = (1 - fc) * (1 - fc) * play.releaseZ + 2 * (1 - fc) * fc * play.apexZ + fc * fc * target.z;
        var cpt = projectCourt(ctxX, ctxY, ctxZ);
        if (sc === 0) ctx.moveTo(cpt.x, cpt.y);
        else ctx.lineTo(cpt.x, cpt.y);
      }
      ctx.stroke();
      ctx.restore();

      ballX = lerp(origin[0], target.x, shotU);
      ballY = lerp(origin[1], target.y, shotU);
      ballZ = (1 - shotU) * (1 - shotU) * play.releaseZ + 2 * (1 - shotU) * shotU * play.apexZ + shotU * shotU * target.z;

      if (shotU >= 0.96) {
        var imp = projectCourt(target.x, target.y, target.z);
        var impFrac = clamp01((progress - play.shotT1) / 0.16);
        var ringR = 5 + impFrac * 15;
        var ringAlpha = clamp01(1 - impFrac * 0.85);
        ctx.save();
        ctx.strokeStyle = PALETTE.white;
        ctx.globalAlpha = ringAlpha;
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        ctx.arc(imp.x, imp.y, Math.max(5, ringR), 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }
    }

    // Draw Handball
    var ballProj = projectCourt(ballX, ballY, ballZ);
    ctx.beginPath();
    ctx.arc(ballProj.x, ballProj.y, Math.max(4, ballProj.s * 6.2), 0, Math.PI * 2);
    ctx.fillStyle = PALETTE.ballCore;
    ctx.fill();
    ctx.lineWidth = 1.7;
    ctx.strokeStyle = PALETTE.vermilion;
    ctx.stroke();

    // 11. Broadcast Carbon & Gold Corner Telemetry Widget (3x3 Goal Matrix)
    var localizedPlay = copy.plays[courtState.currentPlayIdx] || copy.plays[0];
    var boxW = Math.min(156, w - 24);
    var boxH = 62;
    var bx = w - boxW - 12;
    var by = h - boxH - 12;
    if (w >= 320 && h >= 200) {
      ctx.save();
      drawRoundedRectPath(ctx, bx, by, boxW, boxH, 4);
      ctx.fillStyle = "rgba(10, 11, 14, 0.86)";
      ctx.fill();
      ctx.strokeStyle = PALETTE.slateEdge;
      ctx.lineWidth = 1;
      ctx.stroke();

      // Gold top accent rule
      ctx.fillStyle = PALETTE.gold;
      ctx.fillRect(bx + 1, by + 1, 24, 2);

      // Mini 3x3 grid
      var mx = bx + 10;
      var my = by + 13;
      var cell = 11;
      for (var mr = 0; mr < 3; mr += 1) {
        for (var mc = 0; mc < 3; mc += 1) {
          var isHit = mc === play.targetZone.col && mr === play.targetZone.row;
          ctx.fillStyle = isHit ? PALETTE.vermilion : "rgba(247, 247, 245, 0.13)";
          ctx.fillRect(mx + mc * (cell + 2), my + mr * (cell + 2), cell, cell);
        }
      }

      // Real DAVID 3x3 zone & position labels
      ctx.fillStyle = "rgba(180, 186, 198, 0.82)";
      ctx.font = "700 8px ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace";
      ctx.textAlign = "left";
      ctx.textBaseline = "top";
      ctx.fillText(copy.zoneGridLabel, bx + 56, by + 12);

      ctx.fillStyle = PALETTE.white;
      ctx.font = "700 10.5px ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace";
      ctx.fillText(localizedPlay.boxLine1, bx + 56, by + 25);

      ctx.fillStyle = PALETTE.gold;
      ctx.font = "700 9px ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace";
      ctx.fillText(localizedPlay.boxLine2, bx + 56, by + 42);
      ctx.restore();
    }
  }

  function stopCourtLoop() {
    if (courtState.rafId) {
      window.cancelAnimationFrame(courtState.rafId);
      courtState.rafId = 0;
    }
  }

  function shouldRunCourtLoop() {
    return Boolean(
      courtState.canvas &&
      courtState.ctx &&
      courtState.isPlaying &&
      courtState.isVisible &&
      courtState.isTabActive &&
      !courtState.reducedMotion
    );
  }

  function stepCourt(ts) {
    courtState.rafId = 0;
    if (!shouldRunCourtLoop()) return;

    if (!courtState.lastTimestamp) courtState.lastTimestamp = ts;
    var dt = Math.min((ts - courtState.lastTimestamp) / 1000, 0.05);
    courtState.lastTimestamp = ts;

    var play = PLAYS[courtState.currentPlayIdx];
    courtState.playElapsed += dt;
    if (courtState.playElapsed >= play.duration) {
      courtState.playElapsed = 0;
      courtState.currentPlayIdx = (courtState.currentPlayIdx + 1) % PLAYS.length;
      syncCourtHud();
    }

    var progress = clamp01(courtState.playElapsed / PLAYS[courtState.currentPlayIdx].duration);
    drawCourtFrame(progress);
    courtState.rafId = window.requestAnimationFrame(stepCourt);
  }

  function ensureCourtLoop() {
    if (shouldRunCourtLoop()) {
      if (!courtState.rafId) {
        courtState.lastTimestamp = 0;
        courtState.rafId = window.requestAnimationFrame(stepCourt);
      }
    } else {
      stopCourtLoop();
      if (courtState.ctx) {
        var progress = courtState.reducedMotion
          ? REDUCED_MOTION_PROGRESS
          : clamp01(courtState.playElapsed / PLAYS[courtState.currentPlayIdx].duration);
        drawCourtFrame(progress);
      }
    }
  }

  function setPlay(index) {
    var idx = parseInt(index, 10);
    if (isNaN(idx) || idx < 0 || idx >= PLAYS.length) idx = 0;
    courtState.currentPlayIdx = idx;
    courtState.playElapsed = 0;
    syncCourtHud();
    if (courtState.ctx) {
      drawCourtFrame(courtState.reducedMotion ? REDUCED_MOTION_PROGRESS : 0);
    }
    ensureCourtLoop();
  }

  function setPlaying(flag) {
    courtState.isPlaying = Boolean(flag);
    syncCourtHud();
    ensureCourtLoop();
  }

  function initHandballCourt() {
    var canvas = document.getElementById("handball-court-canvas");
    if (!canvas || !canvas.getContext) return;

    courtState.canvas = canvas;
    courtState.ctx = canvas.getContext("2d");
    courtState.reducedMotion = prefersReducedMotion();
    if (courtState.reducedMotion) {
      courtState.isPlaying = false;
    }

    resizeCourtCanvas();
    syncCourtHud();
    drawCourtFrame(courtState.reducedMotion ? REDUCED_MOTION_PROGRESS : 0.72);

    // Event delegation for play buttons & pause/play toggle
    document.addEventListener("click", function (ev) {
      var target = ev.target;
      if (!target || !target.closest) return;

      var playBtn = target.closest("[data-play]");
      if (playBtn) {
        var nextIdx = parseInt(playBtn.getAttribute("data-play"), 10);
        setPlay(isNaN(nextIdx) ? 0 : nextIdx);
        return;
      }

      var toggleBtn = target.closest("#toggle-sim-btn");
      if (toggleBtn) {
        if (courtState.reducedMotion) {
          courtState.reducedMotion = false;
          setPlaying(true);
        } else {
          setPlaying(!courtState.isPlaying);
        }
      }
    });

    // ResizeObserver for crisp Retina DPR resizing
    if (typeof ResizeObserver !== "undefined") {
      var ro = new ResizeObserver(function () {
        resizeCourtCanvas();
        if (courtState.ctx) {
          var progress = courtState.reducedMotion
            ? REDUCED_MOTION_PROGRESS
            : clamp01(courtState.playElapsed / PLAYS[courtState.currentPlayIdx].duration);
          drawCourtFrame(progress);
        }
      });
      ro.observe(canvas);
    } else {
      window.addEventListener("resize", function () {
        resizeCourtCanvas();
        ensureCourtLoop();
      });
    }

    // Pause automatically when offscreen
    if (typeof IntersectionObserver !== "undefined") {
      var io = new IntersectionObserver(function (entries) {
        entries.forEach(function (entry) {
          courtState.isVisible = entry.isIntersecting;
        });
        ensureCourtLoop();
      }, { threshold: 0.05 });
      io.observe(canvas);
    }

    // Pause when tab hidden
    document.addEventListener("visibilitychange", function () {
      courtState.isTabActive = !document.hidden;
      ensureCourtLoop();
    });

    // React to prefers-reduced-motion changes
    var mq = getReducedMotionQuery();
    if (mq) {
      var onMotionChange = function (ev) {
        courtState.reducedMotion = Boolean(ev.matches);
        if (courtState.reducedMotion) courtState.isPlaying = false;
        syncCourtHud();
        ensureCourtLoop();
      };
      if (typeof mq.addEventListener === "function") {
        mq.addEventListener("change", onMotionChange);
      } else if (typeof mq.addListener === "function") {
        mq.addListener(onMotionChange);
      }
    }

    ensureCourtLoop();
  }

  /* =========================================================================
   * 2. OPTIONAL BACKGROUND VIDEO AUTOPLAY HELPER ([data-cinema-bg])
   * ========================================================================= */
  function initCinemaVideos() {
    var videos = document.querySelectorAll("video[data-cinema-bg]");
    if (!videos.length) return;

    var reduce = prefersReducedMotion();
    var saveData = hasSaveData();

    videos.forEach(function (video) {
      var sources = video.querySelectorAll("source[src]");
      var hasSrcAttr = Boolean(video.getAttribute("src")) || sources.length > 0;

      video.muted = true;
      video.playsInline = true;
      video.setAttribute("muted", "");
      video.setAttribute("playsinline", "");

      function markUnavailable() {
        video.classList.remove("is-ready");
        video.classList.add("is-unavailable");
        try {
          video.pause();
        } catch (_err) {
          /* ignore pause edge cases */
        }
      }

      function markReady() {
        if (video.classList.contains("is-unavailable")) return;
        video.classList.add("is-ready");
        if (!reduce && !saveData && !document.hidden) {
          var playPromise = video.play();
          if (playPromise && typeof playPromise.catch === "function") {
            playPromise.catch(function () {
              /* autoplay rejected gracefully */
            });
          }
        }
      }

      if (!hasSrcAttr || reduce || saveData || video.hasAttribute("data-cinema-disabled")) {
        markUnavailable();
        return;
      }

      function checkUnavailableState() {
        if (video.error || video.networkState === 3) {
          markUnavailable();
        }
      }

      // Catch fast 404s that completed before JS listeners attached
      if (video.error || video.networkState === 3) {
        markUnavailable();
        return;
      }

      video.addEventListener("error", markUnavailable, { once: true });
      sources.forEach(function (source) {
        source.addEventListener("error", markUnavailable, { once: true });
      });
      video.addEventListener("stalled", checkUnavailableState);
      video.addEventListener("abort", checkUnavailableState);
      window.addEventListener("load", checkUnavailableState, { once: true });

      video.addEventListener("loadeddata", markReady, { once: true });
      video.addEventListener("canplay", markReady, { once: true });

      if (video.readyState >= 2) {
        markReady();
      } else {
        window.setTimeout(checkUnavailableState, 600);
      }

      if (typeof IntersectionObserver !== "undefined") {
        var vio = new IntersectionObserver(function (entries) {
          entries.forEach(function (entry) {
            if (!video.classList.contains("is-ready")) return;
            if (entry.isIntersecting && !document.hidden && !reduce && !saveData) {
              var p = video.play();
              if (p && typeof p.catch === "function") p.catch(function () { /* ignore */ });
            } else {
              try { video.pause(); } catch (_err) { /* ignore */ }
            }
          });
        }, { threshold: 0.05 });
        vio.observe(video);
      }

      document.addEventListener("visibilitychange", function () {
        if (!video.classList.contains("is-ready")) return;
        if (document.hidden || reduce || saveData) {
          try { video.pause(); } catch (_err) { /* ignore */ }
        } else {
          var p = video.play();
          if (p && typeof p.catch === "function") p.catch(function () { /* ignore */ });
        }
      });
    });
  }

  /* =========================================================================
   * 3. REAL-PHOTO BEFORE / AFTER TACTICAL VISION CANVAS
   *    Uses ./assets/media/tribune-match.{webp,jpg} with live-aligned DAVID
   *    4-point homography grid, tracking ellipses, pass arrow, shot arc & 3x3
   *    goal matrix (gracefully falls back to synthetic court if photo missing).
   * ========================================================================= */
  var visionCanvases = {
    before: null,
    after: null,
    img: null,
    imgReady: false,
    imgFailed: false,
    rafId: null,
    visible: true,
    phase: 0,
    lastTs: 0
  };

  function drawCoverImage(ctx, img, w, h) {
    var iw = img.naturalWidth || img.width;
    var ih = img.naturalHeight || img.height;
    if (!iw || !ih) return { ox: 0, oy: 0, dw: w, dh: h };
    var ir = iw / ih;
    var cr = w / h;
    var dw = w;
    var dh = h;
    var ox = 0;
    var oy = 0;
    if (ir > cr) {
      dh = h;
      dw = h * ir;
      ox = (w - dw) * 0.5;
    } else {
      dw = w;
      dh = w / ir;
      oy = (h - dh) * 0.5;
    }
    ctx.drawImage(img, ox, oy, dw, dh);
    return { ox: ox, oy: oy, dw: dw, dh: dh };
  }

  function mapNorm(fit, nx, ny) {
    return { x: fit.ox + nx * fit.dw, y: fit.oy + ny * fit.dh };
  }

  function drawVisionPhotoScene(canvas, calibrated, animT) {
    if (!canvas || !canvas.getContext) return;
    var rect = canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return;

    var dpr = Math.min(window.devicePixelRatio || 1, 2);
    var w = Math.max(280, Math.round(rect.width));
    var h = Math.max(180, Math.round(rect.height));
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
    }

    var ctx = canvas.getContext("2d");
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    var fit = drawCoverImage(ctx, visionCanvases.img, w, h);
    var copy = getCopy();
    var p = mapNorm;

    if (!calibrated) {
      // Raw uncalibrated tribune footage look (zero tactical UI)
      ctx.fillStyle = "rgba(10, 12, 16, 0.16)";
      ctx.fillRect(0, 0, w, h);
      var rVig = ctx.createRadialGradient(w * 0.5, h * 0.5, w * 0.25, w * 0.5, h * 0.5, w * 0.72);
      rVig.addColorStop(0, "rgba(0,0,0,0)");
      rVig.addColorStop(1, "rgba(0,0,0,0.40)");
      ctx.fillStyle = rVig;
      ctx.fillRect(0, 0, w, h);
      return;
    }

    // Broadcast color grade tint over the calibrated half
    ctx.fillStyle = "rgba(6, 14, 28, 0.24)";
    ctx.fillRect(0, 0, w, h);

    // 4-Point perspective court boundary (aligned to real tribune-match photo)
    var p1 = p(fit, 0.135, 0.398);
    var p2 = p(fit, 0.842, 0.448);
    var p3 = p(fit, 0.865, 0.868);
    var p4 = p(fit, 0.045, 0.728);

    function bilerpQuad(u, v) {
      var topX = lerp(p1.x, p2.x, u);
      var topY = lerp(p1.y, p2.y, u);
      var botX = lerp(p4.x, p3.x, u);
      var botY = lerp(p4.y, p3.y, u);
      return { x: lerp(topX, botX, v), y: lerp(topY, botY, v) };
    }

    // Subtle homography grid inside the real court
    ctx.save();
    ctx.strokeStyle = "rgba(212, 163, 89, 0.34)";
    ctx.lineWidth = 1;
    for (var gi = 1; gi <= 5; gi += 1) {
      var gu = gi / 6;
      var g0 = bilerpQuad(gu, 0);
      var g1 = bilerpQuad(gu, 1);
      ctx.beginPath();
      ctx.moveTo(g0.x, g0.y);
      ctx.lineTo(g1.x, g1.y);
      ctx.stroke();
    }
    for (var gj = 1; gj <= 3; gj += 1) {
      var gv = gj / 4;
      var h0 = bilerpQuad(0, gv);
      var h1 = bilerpQuad(1, gv);
      ctx.beginPath();
      ctx.moveTo(h0.x, h0.y);
      ctx.lineTo(h1.x, h1.y);
      ctx.stroke();
    }
    // Crisp outer boundary
    ctx.strokeStyle = "rgba(212, 163, 89, 0.88)";
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(p1.x, p1.y);
    ctx.lineTo(p2.x, p2.y);
    ctx.lineTo(p3.x, p3.y);
    ctx.lineTo(p4.x, p4.y);
    ctx.closePath();
    ctx.stroke();
    ctx.restore();

    // Real player tracking ellipses (exact foot positions in tribune-match)
    var lang = getLang();
    var lblAtk = lang === "pt-PT"
      ? ["LE", "CE", "LD", "PV"]
      : lang === "pt-BR"
        ? ["AE", "AC", "AD", "PV"]
        : lang === "en"
          ? ["LB", "CB", "RB", "PV"]
          : ["RL", "RM", "RR", "KM"];
    var lblGk = lang === "pt-PT" ? "GR" : lang === "pt-BR" ? "GOL" : lang === "en" ? "GK" : "TW";

    var trackers = [
      { pt: p(fit, 0.246, 0.678), label: lblAtk[0], color: PALETTE.white, rx: 19, ry: 7 },
      { pt: p(fit, 0.308, 0.580), label: lblAtk[1], color: PALETTE.white, rx: 17, ry: 6.5 },
      { pt: p(fit, 0.378, 0.570), label: lblAtk[2], color: PALETTE.vermilion, rx: 19, ry: 7, key: true },
      { pt: p(fit, 0.464, 0.625), label: lblAtk[3], color: PALETTE.white, rx: 17, ry: 6.5 },
      { pt: p(fit, 0.770, 0.635), label: lblGk, color: PALETTE.gold, rx: 22, ry: 8, gk: true }
    ];

    var pulse = 1 + 0.14 * Math.sin(animT * Math.PI * 2);

    trackers.forEach(function (tr) {
      var scaleW = fit.dw / 1200;
      var rx = tr.rx * scaleW * (tr.key ? pulse : 1);
      var ry = tr.ry * scaleW * (tr.key ? pulse : 1);
      ctx.save();
      ctx.strokeStyle = tr.color;
      ctx.lineWidth = tr.key || tr.gk ? 2.4 : 1.7;
      ctx.beginPath();
      ctx.ellipse(tr.pt.x, tr.pt.y, Math.max(8, rx), Math.max(3, ry), 0, 0, Math.PI * 2);
      ctx.stroke();

      // Subtle inner spotlight wash for shooter & GK
      if (tr.key || tr.gk) {
        ctx.fillStyle = tr.gk ? "rgba(212, 163, 89, 0.20)" : "rgba(255, 68, 25, 0.22)";
        ctx.fill();
      }

      // Crisp micro label pill
      var ly = tr.pt.y + Math.max(8, ry) + 9;
      ctx.fillStyle = tr.gk ? PALETTE.gold : tr.key ? PALETTE.vermilion : "rgba(10,11,14,0.88)";
      drawRoundedRectPath(ctx, tr.pt.x - 16, ly - 8, 32, 15, 2);
      ctx.fill();
      ctx.fillStyle = tr.gk || tr.key ? "#0A0B0E" : PALETTE.white;
      ctx.font = "800 8.5px ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(tr.label, tr.pt.x, ly - 0.5);
      ctx.restore();
    });

    // Pass vector RL/RM -> RR (dashed gold)
    var passA = p(fit, 0.308, 0.515);
    var passB = p(fit, 0.376, 0.505);
    ctx.save();
    ctx.setLineDash([5, 4]);
    ctx.strokeStyle = PALETTE.gold;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(passA.x, passA.y);
    ctx.lineTo(passB.x, passB.y);
    ctx.stroke();
    ctx.restore();

    // Animated Vermilion shot trajectory soaring over the real 6:0 wall into upper corner
    var s0 = p(fit, 0.382, 0.495);
    var sCtrl = p(fit, 0.625, 0.355);
    var s1 = p(fit, 0.885, 0.468);
    var arcDrawU = 0.72 + 0.28 * (0.5 + 0.5 * Math.sin(animT * Math.PI * 2));

    ctx.save();
    ctx.strokeStyle = "rgba(255, 68, 25, 0.26)";
    ctx.lineWidth = 6;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(s0.x, s0.y);
    ctx.quadraticCurveTo(sCtrl.x, sCtrl.y, s1.x, s1.y);
    ctx.stroke();

    ctx.strokeStyle = PALETTE.vermilion;
    ctx.lineWidth = 2.8;
    ctx.beginPath();
    var steps = 28;
    var maxI = Math.max(2, Math.round(steps * arcDrawU));
    for (var i = 0; i <= maxI; i += 1) {
      var u = i / steps;
      var qx = (1 - u) * (1 - u) * s0.x + 2 * (1 - u) * u * sCtrl.x + u * u * s1.x;
      var qy = (1 - u) * (1 - u) * s0.y + 2 * (1 - u) * u * sCtrl.y + u * u * s1.y;
      if (i === 0) ctx.moveTo(qx, qy);
      else ctx.lineTo(qx, qy);
    }
    ctx.stroke();

    // Moving glowing ball marker along arc
    var bu = arcDrawU;
    var bxPt = (1 - bu) * (1 - bu) * s0.x + 2 * (1 - bu) * bu * sCtrl.x + bu * bu * s1.x;
    var byPt = (1 - bu) * (1 - bu) * s0.y + 2 * (1 - bu) * bu * sCtrl.y + bu * bu * s1.y;
    ctx.fillStyle = "#FFF5E4";
    ctx.strokeStyle = PALETTE.vermilion;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(bxPt, byPt, 5, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Goal corner impact reticle
    ctx.strokeStyle = PALETTE.vermilion;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(s1.x, s1.y, 7 + 4 * (0.5 + 0.5 * Math.sin(animT * Math.PI * 4)), 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();

    // Real goal mouth 3x3 overlay frame
    var gTL = p(fit, 0.858, 0.422);
    var gTR = p(fit, 0.916, 0.428);
    var gBL = p(fit, 0.860, 0.585);
    var gBR = p(fit, 0.920, 0.600);
    ctx.save();
    ctx.strokeStyle = "rgba(255, 255, 255, 0.60)";
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(gTL.x, gTL.y);
    ctx.lineTo(gTR.x, gTR.y);
    ctx.lineTo(gBR.x, gBR.y);
    ctx.lineTo(gBL.x, gBL.y);
    ctx.closePath();
    ctx.stroke();
    // Highlight struck top-right cell
    ctx.fillStyle = "rgba(255, 68, 25, 0.48)";
    ctx.beginPath();
    ctx.moveTo(lerp(gTL.x, gTR.x, 0.35), lerp(gTL.y, gTR.y, 0.35));
    ctx.lineTo(gTR.x, gTR.y);
    ctx.lineTo(lerp(gTR.x, gBR.x, 0.36), lerp(gTR.y, gBR.y, 0.36));
    ctx.lineTo(lerp(lerp(gTL.x, gTR.x, 0.35), lerp(gBL.x, gBR.x, 0.35), 0.36), lerp(lerp(gTL.y, gTR.y, 0.35), lerp(gBL.y, gBR.y, 0.35), 0.36));
    ctx.closePath();
    ctx.fill();
    ctx.restore();

    // Gold 4-Point Calibration Pins (P1-P4)
    [
      { pt: p1, label: "P1" },
      { pt: p2, label: "P2" },
      { pt: p3, label: "P3" },
      { pt: p4, label: "P4" }
    ].forEach(function (pin) {
      ctx.save();
      ctx.fillStyle = PALETTE.gold;
      ctx.strokeStyle = "#0A0B0E";
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(pin.pt.x, pin.pt.y, 4.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = "rgba(10,11,14,0.90)";
      drawRoundedRectPath(ctx, pin.pt.x + 7, pin.pt.y - 8, 22, 14, 2);
      ctx.fill();
      ctx.fillStyle = PALETTE.gold;
      ctx.font = "800 8px ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(pin.label, pin.pt.x + 18, pin.pt.y - 1);
      ctx.restore();
    });

    // Bottom-right compact Broadcast 3x3 Telemetry HUD
    if (w >= 340) {
      var bw = Math.min(220, w - 24);
      var bh = 62;
      var bx = w - bw - 16;
      var by = h - bh - 16;
      ctx.save();
      drawRoundedRectPath(ctx, bx, by, bw, bh, 4);
      ctx.fillStyle = "rgba(10,11,14,0.88)";
      ctx.fill();
      ctx.strokeStyle = PALETTE.gold;
      ctx.lineWidth = 1;
      ctx.stroke();

      // Mini 3x3 goal grid
      var mgx = bx + 10;
      var mgy = by + 12;
      var cell = 11;
      for (var mr = 0; mr < 3; mr += 1) {
        for (var mc = 0; mc < 3; mc += 1) {
          ctx.fillStyle = (mr === 0 && mc === 2) ? PALETTE.vermilion : "rgba(247,247,245,0.14)";
          ctx.fillRect(mgx + mc * (cell + 2), mgy + mr * (cell + 2), cell, cell);
        }
      }

      ctx.fillStyle = PALETTE.gold;
      ctx.font = "700 8px ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace";
      ctx.textAlign = "left";
      ctx.textBaseline = "top";
      ctx.fillText(copy.calibratedTag, bx + 58, by + 11);

      ctx.fillStyle = PALETTE.white;
      ctx.font = "800 11.5px ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace";
      ctx.fillText(copy.visionLine1, bx + 58, by + 26);

      ctx.fillStyle = "rgba(247,247,245,0.72)";
      ctx.font = "600 8.5px ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace";
      ctx.fillText(copy.visionLine2, bx + 58, by + 44);
      ctx.restore();
    }
  }

  // Fallback synthetic tilted court (used only if tribune-match photo hasn't loaded yet)
  var visionCanvasesLegacyFallback = null;

  // Tilted elevated balcony homography mapping normalized court coords:
  // u: 0 (left sideline) -> 1 (right sideline)
  // v: 0 (far goal line) -> 1 (near midfield side)
  function createVisionProjector(w, h) {
    // 4 perspective corners simulating an angled grandstand tripod camera
    var tl = { x: w * 0.24, y: h * 0.26 };
    var tr = { x: w * 0.88, y: h * 0.22 };
    var bl = { x: w * -0.06, y: h * 0.88 };
    var br = { x: w * 0.96, y: h * 0.95 };

    function bilerp(u, v) {
      // Slight perspective foreshortening along depth axis
      var vp = Math.pow(Math.max(0, Math.min(1.3, v)), 1.24);
      var topX = lerp(tl.x, tr.x, u);
      var topY = lerp(tl.y, tr.y, u);
      var botX = lerp(bl.x, br.x, u);
      var botY = lerp(bl.y, br.y, u);
      return {
        x: lerp(topX, botX, vp),
        y: lerp(topY, botY, vp),
        s: lerp(0.56, 1.18, vp)
      };
    }

    function court(wx, wy, wz) {
      // wx in [-10, 10], wy in [0, 12], wz in [0, 3]
      var u = (wx + 10) / 20;
      var v = wy / 12;
      var p = bilerp(u, v);
      return {
        x: p.x,
        y: p.y - (wz || 0) * h * 0.085 * p.s,
        s: p.s
      };
    }

    return { court: court, tl: tl, tr: tr, bl: bl, br: br };
  }

  function buildVisionArc(proj, radius) {
    var pts = [];
    var n = 24;
    for (var i = 0; i <= n; i += 1) {
      var aL = Math.PI - (i / n) * (Math.PI / 2);
      var xL = -1.5 + Math.cos(aL) * radius;
      var yL = Math.sin(aL) * radius;
      if (xL >= -10 && xL <= 10) pts.push(proj.court(xL, yL, 0));
    }
    for (var j = 0; j <= n; j += 1) {
      var aR = (Math.PI / 2) - (j / n) * (Math.PI / 2);
      var xR = 1.5 + Math.cos(aR) * radius;
      var yR = Math.sin(aR) * radius;
      if (xR >= -10 && xR <= 10) pts.push(proj.court(xR, yR, 0));
    }
    return pts;
  }

  function drawSilhouettePlayer(ctx, pos, color, radius, isAirborne, shadowPos) {
    var sh = shadowPos || pos;
    ctx.fillStyle = "rgba(8, 10, 14, 0.42)";
    ctx.beginPath();
    ctx.ellipse(sh.x, sh.y + 1, radius * 1.1, radius * 0.45, 0, 0, Math.PI * 2);
    ctx.fill();

    // Torso silhouette
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.roundRect
      ? ctx.roundRect(pos.x - radius * 0.48, pos.y - radius * 2.25, radius * 0.96, radius * 1.48, radius * 0.35)
      : ctx.rect(pos.x - radius * 0.48, pos.y - radius * 2.25, radius * 0.96, radius * 1.48);
    ctx.fill();

    // Head
    ctx.beginPath();
    ctx.arc(pos.x, pos.y - radius * 2.75, radius * 0.44, 0, Math.PI * 2);
    ctx.fill();

    // Legs (subtle stride)
    ctx.strokeStyle = color;
    ctx.lineWidth = Math.max(2, radius * 0.34);
    ctx.lineCap = "round";
    ctx.beginPath();
    if (isAirborne) {
      ctx.moveTo(pos.x - radius * 0.2, pos.y - radius * 0.9);
      ctx.lineTo(pos.x - radius * 0.6, pos.y - radius * 0.1);
      ctx.moveTo(pos.x + radius * 0.2, pos.y - radius * 0.9);
      ctx.lineTo(pos.x + radius * 0.72, pos.y - radius * 0.25);
    } else {
      ctx.moveTo(pos.x - radius * 0.22, pos.y - radius * 0.9);
      ctx.lineTo(pos.x - radius * 0.32, pos.y);
      ctx.moveTo(pos.x + radius * 0.22, pos.y - radius * 0.9);
      ctx.lineTo(pos.x + radius * 0.32, pos.y);
    }
    ctx.stroke();
  }

  function renderVisionScene(canvas, calibrated) {
    if (!canvas || !canvas.getContext) return;
    var rect = canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return;

    var dpr = Math.min(window.devicePixelRatio || 1, 2);
    var w = Math.max(280, Math.round(rect.width));
    var h = Math.max(180, Math.round(rect.height));
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
    }

    var ctx = canvas.getContext("2d");
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    var copy = getCopy();
    var proj = createVisionProjector(w, h);

    // 1. Hall Wall & Seating Background
    var bgGrad = ctx.createLinearGradient(0, 0, 0, h);
    if (calibrated) {
      bgGrad.addColorStop(0, "#0A0B0E");
      bgGrad.addColorStop(0.28, "#10141D");
      bgGrad.addColorStop(1, "#0D1118");
    } else {
      bgGrad.addColorStop(0, "#1E1F22");
      bgGrad.addColorStop(0.28, "#2A2B2F");
      bgGrad.addColorStop(1, "#222428");
    }
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, w, h);

    // Subtle grandstand stripes on back wall
    ctx.fillStyle = calibrated ? "rgba(212, 163, 89, 0.05)" : "rgba(255, 255, 255, 0.03)";
    for (var rowB = 0; rowB < 4; rowB += 1) {
      ctx.fillRect(0, h * (0.04 + rowB * 0.045), w, 2);
    }

    // 2. Floor Plane (Tilted Gerflor vs Raw Dull Hall Floor)
    var floorPoly = [
      proj.court(-10, 0, 0),
      proj.court(10, 0, 0),
      proj.court(10, 12, 0),
      proj.court(-10, 12, 0)
    ];
    var fGrad = ctx.createLinearGradient(0, proj.tl.y, 0, h);
    if (calibrated) {
      fGrad.addColorStop(0, PALETTE.courtTop);
      fGrad.addColorStop(1, PALETTE.courtBottom);
    } else {
      fGrad.addColorStop(0, "#3C4652");
      fGrad.addColorStop(1, "#4B545E");
    }
    drawPoly(ctx, floorPoly, fGrad, calibrated ? "rgba(247,247,245,0.88)" : "rgba(220,220,214,0.45)", calibrated ? 2 : 1.5);

    // Uneven gym halogen glare (raw only) vs clean studio light (calibrated)
    if (!calibrated) {
      var glare = ctx.createRadialGradient(w * 0.42, h * 0.48, 8, w * 0.42, h * 0.48, w * 0.36);
      glare.addColorStop(0, "rgba(255, 240, 200, 0.14)");
      glare.addColorStop(1, "rgba(255, 240, 200, 0)");
      ctx.fillStyle = glare;
      ctx.fillRect(0, 0, w, h);
    }

    // 3. 6m Crease & 9m Line
    var crease6 = buildVisionArc(proj, 6.0);
    drawPoly(
      ctx,
      crease6,
      calibrated ? "rgba(26, 81, 148, 0.85)" : "rgba(105, 114, 124, 0.55)",
      calibrated ? "rgba(247,247,245,0.92)" : "rgba(235,235,228,0.48)",
      calibrated ? 2 : 1.4
    );

    var line9 = buildVisionArc(proj, 9.0);
    ctx.save();
    ctx.setLineDash([7, 7]);
    ctx.strokeStyle = calibrated ? "rgba(247,247,245,0.62)" : "rgba(225,225,218,0.34)";
    ctx.lineWidth = calibrated ? 1.5 : 1.1;
    ctx.beginPath();
    line9.forEach(function (pt, idx) {
      if (idx === 0) ctx.moveTo(pt.x, pt.y);
      else ctx.lineTo(pt.x, pt.y);
    });
    ctx.stroke();
    ctx.restore();

    // 4. Calibrated 4-Point Perspective Homography Grid (AFTER only)
    if (calibrated) {
      ctx.save();
      ctx.strokeStyle = "rgba(212, 163, 89, 0.34)";
      ctx.lineWidth = 1;
      for (var ux = -8; ux <= 8; ux += 4) {
        var u0 = proj.court(ux, 0, 0);
        var u1 = proj.court(ux, 12, 0);
        ctx.beginPath();
        ctx.moveTo(u0.x, u0.y);
        ctx.lineTo(u1.x, u1.y);
        ctx.stroke();
      }
      for (var vy = 2; vy <= 10; vy += 2) {
        var v0 = proj.court(-10, vy, 0);
        var v1 = proj.court(10, vy, 0);
        ctx.beginPath();
        ctx.moveTo(v0.x, v0.y);
        ctx.lineTo(v1.x, v1.y);
        ctx.stroke();
      }
      ctx.restore();
    }

    // 5. Tilted 3D Goal + 3x3 Target Zones (AFTER only)
    var gBL = proj.court(-1.5, 0, 0);
    var gBR = proj.court(1.5, 0, 0);
    var gTL = proj.court(-1.5, 0, 2.0);
    var gTR = proj.court(1.5, 0, 2.0);
    var nBL = proj.court(-1.5, -0.9, 0);
    var nBR = proj.court(1.5, -0.9, 0);
    var nTL = proj.court(-1.5, -0.75, 1.9);
    var nTR = proj.court(1.5, -0.75, 1.9);

    drawPoly(ctx, [nBL, nTL, nTR, nBR], "rgba(255,255,255,0.06)", "rgba(255,255,255,0.20)", 1);
    drawPoly(ctx, [gBL, gTL, nTL, nBL], "rgba(255,255,255,0.05)", "rgba(255,255,255,0.18)", 1);
    drawPoly(ctx, [gBR, gTR, nTR, nBR], "rgba(255,255,255,0.05)", "rgba(255,255,255,0.18)", 1);

    if (calibrated) {
      // 3x3 grid + top-right hot zone
      ctx.save();
      ctx.strokeStyle = "rgba(247,247,245,0.34)";
      ctx.lineWidth = 1;
      for (var c = 1; c <= 2; c += 1) {
        var gx = -1.5 + c;
        var gb = proj.court(gx, 0, 0);
        var gt = proj.court(gx, 0, 2.0);
        ctx.beginPath();
        ctx.moveTo(gb.x, gb.y);
        ctx.lineTo(gt.x, gt.y);
        ctx.stroke();
      }
      for (var r = 1; r <= 2; r += 1) {
        var gz = r * (2.0 / 3);
        var gl = proj.court(-1.5, 0, gz);
        var gr = proj.court(1.5, 0, gz);
        ctx.beginPath();
        ctx.moveTo(gl.x, gl.y);
        ctx.lineTo(gr.x, gr.y);
        ctx.stroke();
      }
      drawPoly(ctx, [
        proj.court(0.5, 0, 4.0 / 3),
        proj.court(1.5, 0, 4.0 / 3),
        proj.court(1.5, 0, 2.0),
        proj.court(0.5, 0, 2.0)
      ], "rgba(255, 68, 25, 0.56)", PALETTE.vermilion, 1.5);
      ctx.restore();
    }

    // Goal frame
    ctx.strokeStyle = calibrated ? PALETTE.white : "rgba(235,235,228,0.62)";
    ctx.lineWidth = calibrated ? 2.6 : 2;
    ctx.beginPath();
    ctx.moveTo(gBL.x, gBL.y);
    ctx.lineTo(gTL.x, gTL.y);
    ctx.lineTo(gTR.x, gTR.y);
    ctx.lineTo(gBR.x, gBR.y);
    ctx.stroke();

    // 6. Players (EXACT same world coordinates in Before & After!)
    var actors = [
      { id: copy.gk, wx: 0.35, wy: 1.35, wz: 0, role: "gk", air: false },
      { id: "D2", wx: -2.4, wy: 5.9, wz: 0, role: "def", air: false },
      { id: "D3", wx: 0.2, wy: 6.2, wz: 0, role: "def", air: false },
      { id: "D4", wx: 2.8, wy: 5.8, wz: 0, role: "def", air: false },
      { id: copy.pos[1], wx: -2.8, wy: 9.2, wz: 0, role: "atk", air: false },
      { id: copy.pos[2], wx: -0.2, wy: 9.8, wz: 0, role: "atk", air: false },
      { id: copy.pos[3], wx: 3.1, wy: 7.4, wz: 0.65, role: "shooter", air: true },
      { id: copy.pos[4], wx: 1.3, wy: 6.3, wz: 0, role: "atk", air: false }
    ];

    actors.sort(function (a, b) { return a.wy - b.wy; });

    // Pass Vectors (underneath players, AFTER only)
    if (calibrated) {
      var p1 = proj.court(-2.8, 9.2, 0.08);
      var p2 = proj.court(-0.2, 9.8, 0.08);
      var p3 = proj.court(3.1, 7.4, 0.08);

      ctx.save();
      ctx.setLineDash([5, 4]);
      ctx.strokeStyle = PALETTE.gold;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(p1.x, p1.y);
      ctx.lineTo(p2.x, p2.y);
      ctx.lineTo(p3.x, p3.y);
      ctx.stroke();
      ctx.restore();
    }

    actors.forEach(function (act) {
      var floorPt = proj.court(act.wx, act.wy, 0);
      var bodyPt = proj.court(act.wx, act.wy, act.wz);
      var rad = Math.max(7, floorPt.s * Math.min(w, h) * 0.030);

      // Perspective floor tracking ring (AFTER only)
      if (calibrated) {
        ctx.save();
        var ringColor = act.role === "shooter"
          ? PALETTE.vermilion
          : (act.role === "gk" ? PALETTE.gold : (act.role === "atk" ? "rgba(247,247,245,0.72)" : "rgba(180,186,198,0.45)"));
        ctx.strokeStyle = ringColor;
        ctx.lineWidth = act.role === "shooter" || act.role === "gk" ? 2.1 : 1.3;
        ctx.beginPath();
        ctx.ellipse(floorPt.x, floorPt.y + 1, rad * 1.48, rad * 0.62, 0, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }

      var bodyColor;
      if (calibrated) {
        bodyColor = act.role === "shooter"
          ? PALETTE.vermilion
          : (act.role === "gk" ? PALETTE.gold : (act.role === "atk" ? PALETTE.white : "#242B3A"));
      } else {
        bodyColor = act.role === "gk"
          ? "#8E8466"
          : (act.role === "atk" || act.role === "shooter" ? "#B8B5AC" : "#2D323B");
      }

      drawSilhouettePlayer(ctx, bodyPt, bodyColor, rad, act.air, floorPt);

      // Compact tracking ID pill above key players (AFTER only)
      if (calibrated && (act.role === "shooter" || act.role === "gk" || act.role === "atk")) {
        var tagW = act.id.length > 2 ? 32 : 24;
        var tagH = 15;
        var tx = bodyPt.x - tagW * 0.5;
        var ty = bodyPt.y - rad * 3.25 - tagH - 3;
        drawRoundedRectPath(ctx, tx, ty, tagW, tagH, 3);
        ctx.fillStyle = act.role === "shooter" ? PALETTE.vermilion : (act.role === "gk" ? PALETTE.gold : "rgba(10,11,14,0.88)");
        ctx.fill();
        ctx.fillStyle = PALETTE.carbon;
        ctx.font = "800 8.5px ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(act.id, tx + tagW * 0.5, ty + tagH * 0.5 + 0.5);
      }
    });

    // 7. Shot Trajectory Arc + 4-Point Anchor Pins (AFTER only)
    if (calibrated) {
      var orig = [3.1, 7.4, 2.2];
      var dest = [1.02, 0.0, 1.66];
      var apex = 2.82;
      ctx.save();
      ctx.strokeStyle = PALETTE.vermilionSoft;
      ctx.lineWidth = 7;
      ctx.lineCap = "round";
      ctx.beginPath();
      for (var sg = 0; sg <= 24; sg += 1) {
        var fg = sg / 24;
        var pGlow = proj.court(
          lerp(orig[0], dest[0], fg),
          lerp(orig[1], dest[1], fg),
          (1 - fg) * (1 - fg) * orig[2] + 2 * (1 - fg) * fg * apex + fg * fg * dest[2]
        );
        if (sg === 0) ctx.moveTo(pGlow.x, pGlow.y);
        else ctx.lineTo(pGlow.x, pGlow.y);
      }
      ctx.stroke();

      ctx.strokeStyle = PALETTE.vermilion;
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      for (var sc = 0; sc <= 24; sc += 1) {
        var fc = sc / 24;
        var pArc = proj.court(
          lerp(orig[0], dest[0], fc),
          lerp(orig[1], dest[1], fc),
          (1 - fc) * (1 - fc) * orig[2] + 2 * (1 - fc) * fc * apex + fc * fc * dest[2]
        );
        if (sc === 0) ctx.moveTo(pArc.x, pArc.y);
        else ctx.lineTo(pArc.x, pArc.y);
      }
      ctx.stroke();
      ctx.restore();

      // 4 Calibration Reference Pins (P1-P4)
      var pins = [
        { label: "P1", pt: proj.court(-6.8, 0.0, 0) },
        { label: "P2", pt: proj.court(6.8, 0.0, 0) },
        { label: "P3", pt: proj.court(-8.2, 9.5, 0) },
        { label: "P4", pt: proj.court(8.2, 9.5, 0) }
      ];
      pins.forEach(function (pin) {
        ctx.save();
        ctx.fillStyle = PALETTE.gold;
        ctx.strokeStyle = PALETTE.carbon;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(pin.pt.x, pin.pt.y, 5, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();

        ctx.fillStyle = "rgba(10,11,14,0.88)";
        drawRoundedRectPath(ctx, pin.pt.x + 7, pin.pt.y - 8, 22, 14, 2);
        ctx.fill();
        ctx.fillStyle = PALETTE.gold;
        ctx.font = "800 8px ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(pin.label, pin.pt.x + 18, pin.pt.y - 1);
        ctx.restore();
      });

      // Bottom-right calibration telemetry badge
      if (w >= 340) {
        var bw = 228;
        var bh = 44;
        var bx = w - bw - 14;
        var by = h - bh - 14;
        drawRoundedRectPath(ctx, bx, by, bw, bh, 4);
        ctx.fillStyle = "rgba(10,11,14,0.88)";
        ctx.fill();
        ctx.strokeStyle = PALETTE.gold;
        ctx.lineWidth = 1;
        ctx.stroke();

        ctx.fillStyle = PALETTE.gold;
        ctx.font = "700 8px ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace";
        ctx.textAlign = "left";
        ctx.textBaseline = "top";
        ctx.fillText(copy.calibratedTag, bx + 10, by + 8);

        ctx.fillStyle = PALETTE.white;
        ctx.font = "700 10.5px ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace";
        ctx.fillText(copy.visionLine1 + "  |  " + copy.visionLine2, bx + 10, by + 22);
      }
    } else {
      // Raw subtle vignette & hall timestamp look (NO tactical UI!)
      var vig = ctx.createRadialGradient(w * 0.5, h * 0.5, w * 0.25, w * 0.5, h * 0.5, w * 0.72);
      vig.addColorStop(0, "rgba(0,0,0,0)");
      vig.addColorStop(1, "rgba(0,0,0,0.42)");
      ctx.fillStyle = vig;
      ctx.fillRect(0, 0, w, h);

      // Simple handball in shooter's hand
      var rawBall = proj.court(3.1, 7.4, 2.2);
      ctx.fillStyle = "#D4CEBE";
      ctx.beginPath();
      ctx.arc(rawBall.x, rawBall.y, 4, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  function redrawVisionCanvases() {
    if (visionCanvases.imgReady && visionCanvases.img) {
      if (visionCanvases.before) drawVisionPhotoScene(visionCanvases.before, false, visionCanvases.phase);
      if (visionCanvases.after) drawVisionPhotoScene(visionCanvases.after, true, visionCanvases.phase);
      return;
    }
    if (visionCanvases.before) renderVisionScene(visionCanvases.before, false);
    if (visionCanvases.after) renderVisionScene(visionCanvases.after, true);
  }

  function animateVision(ts) {
    if (!visionCanvases.visible || document.hidden || !visionCanvases.imgReady) {
      visionCanvases.rafId = null;
      return;
    }
    if (!visionCanvases.lastTs) visionCanvases.lastTs = ts;
    var dt = Math.min((ts - visionCanvases.lastTs) / 1000, 0.05);
    visionCanvases.lastTs = ts;
    visionCanvases.phase = (visionCanvases.phase + dt * 0.42) % 1;
    if (visionCanvases.after) {
      drawVisionPhotoScene(visionCanvases.after, true, visionCanvases.phase);
    }
    visionCanvases.rafId = window.requestAnimationFrame(animateVision);
  }

  function ensureVisionLoop() {
    if (prefersReducedMotion() || !visionCanvases.imgReady || !visionCanvases.visible || document.hidden) return;
    if (visionCanvases.rafId !== null) return;
    visionCanvases.lastTs = 0;
    visionCanvases.rafId = window.requestAnimationFrame(animateVision);
  }

  function initVisionCanvases() {
    visionCanvases.before = document.getElementById("visionBeforeCanvas");
    visionCanvases.after = document.getElementById("visionAfterCanvas");
    if (!visionCanvases.before && !visionCanvases.after) return;

    redrawVisionCanvases();

    // Load real photorealistic tribune photograph (WebP first, JPG fallback)
    var img = new Image();
    img.decoding = "async";
    img.onload = function () {
      visionCanvases.img = img;
      visionCanvases.imgReady = true;
      redrawVisionCanvases();
      ensureVisionLoop();
    };
    img.onerror = function () {
      if (!visionCanvases.imgFailed) {
        visionCanvases.imgFailed = true;
        img.src = "./assets/media/tribune-match.jpg";
      }
    };
    img.src = "./assets/media/tribune-match.webp";

    if (typeof IntersectionObserver !== "undefined") {
      var target = visionCanvases.after || visionCanvases.before;
      var vio = new IntersectionObserver(function (entries) {
        entries.forEach(function (entry) {
          visionCanvases.visible = entry.isIntersecting;
          if (entry.isIntersecting) ensureVisionLoop();
        });
      }, { threshold: 0.05 });
      vio.observe(target);
    }

    document.addEventListener("visibilitychange", function () {
      if (!document.hidden) ensureVisionLoop();
    });

    if (typeof ResizeObserver !== "undefined") {
      var vro = new ResizeObserver(function () {
        redrawVisionCanvases();
      });
      if (visionCanvases.before) vro.observe(visionCanvases.before);
      if (visionCanvases.after) vro.observe(visionCanvases.after);
    } else {
      window.addEventListener("resize", redrawVisionCanvases);
    }
  }

  /* =========================================================================
   * BOOT & PUBLIC API
   * ========================================================================= */
  function redrawAll() {
    syncCourtHud();
    if (courtState.ctx) {
      var progress = courtState.reducedMotion
        ? REDUCED_MOTION_PROGRESS
        : clamp01(courtState.playElapsed / PLAYS[courtState.currentPlayIdx].duration);
      drawCourtFrame(progress);
    }
    redrawVisionCanvases();
  }

  function boot() {
    initHandballCourt();
    initCinemaVideos();
    initVisionCanvases();

    var api = window.DavidSiteI18n;
    if (api && typeof api.onChange === "function") {
      api.onChange(function () {
        redrawAll();
      });
    }
  }

  window.DavidTacticalCanvas = {
    setPlay: setPlay,
    setPlaying: setPlaying,
    redrawAll: redrawAll,
    getState: function () {
      return {
        playIndex: courtState.currentPlayIdx,
        isPlaying: courtState.isPlaying,
        reducedMotion: courtState.reducedMotion,
        lang: getLang()
      };
    }
  };

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot);
  } else {
    boot();
  }
})();
