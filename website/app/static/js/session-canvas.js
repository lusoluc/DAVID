/**
 * DAVID 1.0 — Tablet 2-Layer Tactical Canvas
 * Layer 1: Read-only PC prepared drawings (clip-relative time, via DavidDrawRenderer)
 * Layer 2: Ephemeral live Taktik-Stift in RAM only (NEVER persisted to server)
 * Layer 3: Optional TV-Mode glowing red laser pointer
 */
(function () {
  "use strict";

  const PALETTE_COLORS = ["#f59e0b", "#22c55e", "#ef4444", "#22d3ee"];
  const VALID_TOOLS = new Set(["freehand", "arrow", "circle"]);

  class DavidSessionCanvas {
    constructor(canvasEl, videoEl, opts = {}) {
      this.canvas = canvasEl;
      this.video = videoEl;
      this.stage = opts.stageEl || canvasEl.parentElement;
      this.ctx = canvasEl.getContext("2d");

      this.onPenAutoArm = typeof opts.onPenAutoArm === "function" ? opts.onPenAutoArm : null;
      this.onLiveChange = typeof opts.onLiveChange === "function" ? opts.onLiveChange : null;

      this.preparedDrawings = [];
      this.showPrepared = true;
      this.liveStrokes = [];
      this.activeStroke = null;

      this.drawEnabled = false;
      this.tool = "freehand";
      this.color = PALETTE_COLORS[0];

      this.laserPoint = null;
      this.lastRelT = 0;

      this.cssW = 0;
      this.cssH = 0;
      this.dpr = 1;

      this.liveAlpha = 1;
      this._fadeRafId = null;

      this._activePointerId = null;
      this._penActive = false;
      this._lastPenTs = 0;
      this._activeStrokeIsPen = false;

      this._boundPointerDown = this._handlePointerDown.bind(this);
      this._boundPointerMove = this._handlePointerMove.bind(this);
      this._boundPointerUp = this._handlePointerUp.bind(this);
      this._boundStagePenDown = this._handleStagePenDown.bind(this);
      this._boundResize = () => this.syncLayout();

      this._attachEvents();
      this._updatePointerEvents();
      this.syncLayout();
    }

    _attachEvents() {
      this.canvas.addEventListener("pointerdown", this._boundPointerDown, { passive: false });
      this.canvas.addEventListener("pointermove", this._boundPointerMove, { passive: false });
      this.canvas.addEventListener("pointerup", this._boundPointerUp, { passive: false });
      this.canvas.addEventListener("pointercancel", this._boundPointerUp, { passive: false });

      if (this.stage) {
        // Capture Apple Pencil / stylus even when drawing mode is currently off
        this.stage.addEventListener("pointerdown", this._boundStagePenDown, { passive: false });
      }

      if (this.video) {
        this.video.addEventListener("loadedmetadata", this._boundResize);
      }

      window.addEventListener("resize", this._boundResize);
      window.addEventListener("orientationchange", this._boundResize);

      if (typeof ResizeObserver !== "undefined" && this.stage) {
        this._ro = new ResizeObserver(() => this.syncLayout());
        this._ro.observe(this.stage);
      }
    }

    destroy() {
      if (this._fadeRafId !== null) {
        cancelAnimationFrame(this._fadeRafId);
        this._fadeRafId = null;
      }
      this.canvas.removeEventListener("pointerdown", this._boundPointerDown);
      this.canvas.removeEventListener("pointermove", this._boundPointerMove);
      this.canvas.removeEventListener("pointerup", this._boundPointerUp);
      this.canvas.removeEventListener("pointercancel", this._boundPointerUp);
      if (this.stage) {
        this.stage.removeEventListener("pointerdown", this._boundStagePenDown);
      }
      if (this.video) {
        this.video.removeEventListener("loadedmetadata", this._boundResize);
      }
      window.removeEventListener("resize", this._boundResize);
      window.removeEventListener("orientationchange", this._boundResize);
      if (this._ro) {
        this._ro.disconnect();
        this._ro = null;
      }
    }

    syncLayout() {
      if (!this.stage || !this.canvas) return;
      const stageRect = this.stage.getBoundingClientRect();
      const sw = Math.max(1, stageRect.width);
      const sh = Math.max(1, stageRect.height);

      const vw = (this.video && this.video.videoWidth) || 16;
      const vh = (this.video && this.video.videoHeight) || 9;
      const videoRatio = vw / vh;
      const stageRatio = sw / sh;

      let rw = sw;
      let rh = sh;
      let left = 0;
      let top = 0;

      if (stageRatio > videoRatio) {
        rh = sh;
        rw = rh * videoRatio;
        left = (sw - rw) / 2;
      } else {
        rw = sw;
        rh = rw / videoRatio;
        top = (sh - rh) / 2;
      }

      rw = Math.max(1, Math.round(rw));
      rh = Math.max(1, Math.round(rh));
      left = Math.round(left);
      top = Math.round(top);

      this.cssW = rw;
      this.cssH = rh;
      this.dpr = Math.min(window.devicePixelRatio || 1, 2);

      this.canvas.style.left = `${left}px`;
      this.canvas.style.top = `${top}px`;
      this.canvas.style.width = `${rw}px`;
      this.canvas.style.height = `${rh}px`;

      const targetW = Math.max(1, Math.round(rw * this.dpr));
      const targetH = Math.max(1, Math.round(rh * this.dpr));
      if (this.canvas.width !== targetW || this.canvas.height !== targetH) {
        this.canvas.width = targetW;
        this.canvas.height = targetH;
      }

      this.render(this.lastRelT);
    }

    getVideoRectNormalized(clientX, clientY) {
      const rect = this.canvas.getBoundingClientRect();
      if (!rect.width || !rect.height) return null;
      return {
        x: Math.max(0, Math.min(1, (clientX - rect.left) / rect.width)),
        y: Math.max(0, Math.min(1, (clientY - rect.top) / rect.height)),
      };
    }

    _updatePointerEvents() {
      this.canvas.style.pointerEvents = this.drawEnabled ? "auto" : "none";
      this.canvas.style.touchAction = this.drawEnabled ? "none" : "auto";
    }

    setDrawEnabled(enabled) {
      this.drawEnabled = Boolean(enabled);
      if (!this.drawEnabled) {
        this.activeStroke = null;
        this._activePointerId = null;
      }
      this._updatePointerEvents();
      this.render(this.lastRelT);
    }

    isDrawEnabled() {
      return this.drawEnabled;
    }

    setTool(tool) {
      if (VALID_TOOLS.has(tool)) {
        this.tool = tool;
      }
    }

    setColor(color) {
      if (typeof color === "string" && color.startsWith("#")) {
        this.color = color;
      }
    }

    setShowPrepared(show) {
      this.showPrepared = Boolean(show);
      this.render(this.lastRelT);
    }

    setPreparedDrawings(drawings, opts = {}) {
      this.preparedDrawings = Array.isArray(drawings) ? drawings : [];
      if (typeof opts.showPrepared === "boolean") {
        this.showPrepared = opts.showPrepared;
      }
      this.render(this.lastRelT);
    }

    getMarkerTimes() {
      const markers = [];
      for (const d of this.preparedDrawings) {
        const t = Number(d.timestamp_rel != null ? d.timestamp_rel : d.timestamp || 0);
        const freeze = Number(d.freeze_seconds != null ? d.freeze_seconds : d.freeze_duration || 0);
        markers.push({
          t: Math.max(0, t),
          freeze: Math.max(0, freeze),
          color: d.color || "#f59e0b",
          tool: d.tool || "freehand",
        });
      }
      markers.sort((a, b) => a.t - b.t);
      return markers;
    }

    getFreezeCues() {
      const cues = [];
      for (const d of this.preparedDrawings) {
        const freeze = Number(d.freeze_seconds != null ? d.freeze_seconds : d.freeze_duration || 0);
        if (freeze > 0.05) {
          const t = Number(d.timestamp_rel != null ? d.timestamp_rel : d.timestamp || 0);
          cues.push({
            id: d.id || `${t.toFixed(2)}_${d.tool}`,
            t: Math.max(0, t),
            duration: freeze,
          });
        }
      }
      cues.sort((a, b) => a.t - b.t);
      return cues;
    }

    hasLiveStrokes() {
      return this.liveStrokes.length > 0 || Boolean(this.activeStroke);
    }

    _notifyLiveChange() {
      if (this.onLiveChange) {
        this.onLiveChange(this.liveStrokes.length);
      }
    }

    _cancelFade() {
      if (this._fadeRafId !== null) {
        cancelAnimationFrame(this._fadeRafId);
        this._fadeRafId = null;
      }
      this.liveAlpha = 1;
    }

    undo() {
      this._cancelFade();
      if (this.liveStrokes.length > 0) {
        this.liveStrokes.pop();
        this._notifyLiveChange();
        this.render(this.lastRelT);
      }
    }

    clearLive() {
      this._cancelFade();
      if (this.liveStrokes.length > 0 || this.activeStroke) {
        this.liveStrokes = [];
        this.activeStroke = null;
        this._notifyLiveChange();
      }
      this.render(this.lastRelT);
    }

    fadeOutLive(ms = 500) {
      if (this.liveStrokes.length === 0) return;
      this._cancelFade();
      const duration = Math.max(120, Number(ms) || 500);
      const startTime = performance.now();

      const step = (now) => {
        const elapsed = now - startTime;
        const p = Math.min(1, elapsed / duration);
        this.liveAlpha = 1 - p;
        this.render(this.lastRelT);
        if (p < 1) {
          this._fadeRafId = requestAnimationFrame(step);
        } else {
          this._fadeRafId = null;
          this.liveStrokes = [];
          this.activeStroke = null;
          this.liveAlpha = 1;
          this._notifyLiveChange();
          this.render(this.lastRelT);
        }
      };

      this._fadeRafId = requestAnimationFrame(step);
    }

    setLaserPoint(nx, ny) {
      if (typeof nx === "number" && typeof ny === "number") {
        this.laserPoint = {
          x: Math.max(0, Math.min(1, nx)),
          y: Math.max(0, Math.min(1, ny)),
        };
      } else {
        this.laserPoint = null;
      }
      this.render(this.lastRelT);
    }

    clearLaserPoint() {
      if (this.laserPoint) {
        this.laserPoint = null;
        this.render(this.lastRelT);
      }
    }

    _handleStagePenDown(ev) {
      // Only handle Apple Pencil / stylus when draw mode was off
      if (this.drawEnabled) return;
      if (ev.pointerType !== "pen" || ev.isPrimary === false) return;
      if (ev.target && ev.target.closest && ev.target.closest("button, a, input, select, .clip-drawer, .draw-palette, .note-pill")) {
        return;
      }
      this.setDrawEnabled(true);
      if (this.onPenAutoArm) this.onPenAutoArm();
      this._handlePointerDown(ev);
    }

    _handlePointerDown(ev) {
      if (!this.drawEnabled) return;
      if (ev.isPrimary === false) return;

      const isPen = ev.pointerType === "pen";
      const now = performance.now();

      // Apple Pencil palm-rejection: ignore touch while pen is active or right after pen lift
      if (isPen) {
        this._penActive = true;
        this._lastPenTs = now;
      } else if (ev.pointerType === "touch") {
        if (this._penActive || now - this._lastPenTs < 650) {
          return;
        }
      }

      if (ev.pointerType === "mouse" && ev.button !== 0) return;

      const pt = this.getVideoRectNormalized(ev.clientX, ev.clientY);
      if (!pt) return;

      ev.preventDefault();
      ev.stopPropagation();

      this._cancelFade();
      this._activePointerId = ev.pointerId;
      this._activeStrokeIsPen = isPen;

      try {
        this.canvas.setPointerCapture(ev.pointerId);
      } catch {
        // Ignore if capture is unsupported
      }

      if (this.tool === "freehand") {
        this.activeStroke = {
          tool: "freehand",
          color: this.color,
          stroke_width: isPen ? 4.5 : 5,
          data: { points: [pt] },
        };
      } else if (this.tool === "arrow") {
        this.activeStroke = {
          tool: "arrow",
          color: this.color,
          stroke_width: isPen ? 4.5 : 5,
          data: { x1: pt.x, y1: pt.y, x2: pt.x, y2: pt.y },
        };
      } else if (this.tool === "circle") {
        this.activeStroke = {
          tool: "circle",
          color: this.color,
          stroke_width: isPen ? 4.5 : 5,
          data: { cx: pt.x, cy: pt.y, r: 0.015 },
        };
      }

      this.render(this.lastRelT);
    }

    _handlePointerMove(ev) {
      if (!this.activeStroke || ev.pointerId !== this._activePointerId) return;
      if (ev.isPrimary === false) return;

      const pt = this.getVideoRectNormalized(ev.clientX, ev.clientY);
      if (!pt) return;

      ev.preventDefault();
      ev.stopPropagation();

      if (this._activeStrokeIsPen) {
        this._lastPenTs = performance.now();
      }

      const d = this.activeStroke.data;
      if (this.activeStroke.tool === "freehand") {
        const last = d.points[d.points.length - 1];
        const dx = pt.x - last.x;
        const dy = pt.y - last.y;
        if (dx * dx + dy * dy > 0.000016) {
          d.points.push(pt);
        }
      } else if (this.activeStroke.tool === "arrow") {
        d.x2 = pt.x;
        d.y2 = pt.y;
      } else if (this.activeStroke.tool === "circle") {
        const dx = (pt.x - d.cx) * this.cssW;
        const dy = (pt.y - d.cy) * this.cssH;
        const minDim = Math.max(1, Math.min(this.cssW, this.cssH));
        d.r = Math.max(0.02, Math.hypot(dx, dy) / minDim);
      }

      this.render(this.lastRelT);
    }

    _handlePointerUp(ev) {
      if (ev.pointerType === "pen") {
        this._penActive = false;
        this._lastPenTs = performance.now();
      }

      if (!this.activeStroke || ev.pointerId !== this._activePointerId) return;

      ev.preventDefault();
      try {
        if (this.canvas.hasPointerCapture && this.canvas.hasPointerCapture(ev.pointerId)) {
          this.canvas.releasePointerCapture(ev.pointerId);
        }
      } catch {
        // Ignore
      }

      const s = this.activeStroke;
      this.activeStroke = null;
      this._activePointerId = null;
      this._activeStrokeIsPen = false;

      let valid = false;
      if (s.tool === "freehand") {
        valid = s.data.points && s.data.points.length >= 2;
      } else if (s.tool === "arrow") {
        const dx = (s.data.x2 - s.data.x1) * this.cssW;
        const dy = (s.data.y2 - s.data.y1) * this.cssH;
        valid = Math.hypot(dx, dy) >= 8;
      } else if (s.tool === "circle") {
        valid = s.data.r >= 0.02;
      }

      if (valid) {
        this.liveStrokes.push(s);
        this._notifyLiveChange();
      }

      this.render(this.lastRelT);
    }

    _isPreparedVisible(d, relT) {
      const start = Number(d.timestamp_rel != null ? d.timestamp_rel : d.timestamp || 0);
      const dur = Math.max(1.5, Number(d.duration || 3.0));
      const fd = Number(d.freeze_seconds != null ? d.freeze_seconds : d.freeze_duration || 0);

      if (d.tool === "spotlight" && Array.isArray(d.data && d.data.keyframes) && d.data.keyframes.length >= 2) {
        const sorted = [...d.data.keyframes].sort((a, b) => a.t - b.t);
        const minT = Math.min(start, sorted[0].t) - 0.5;
        const maxT = Math.max(start + dur + fd, sorted[sorted.length - 1].t + 1.5);
        return relT >= minT && relT <= maxT;
      }
      return relT >= start - 0.35 && relT <= start + dur + fd + 0.35;
    }

    render(relT) {
      if (!this.ctx || !this.cssW || !this.cssH) return;
      if (typeof relT === "number" && Number.isFinite(relT)) {
        this.lastRelT = relT;
      }
      const t = this.lastRelT;
      const ctx = this.ctx;
      const w = this.cssW;
      const h = this.cssH;

      ctx.save();
      ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);

      const renderer = window.DavidDrawRenderer;

      // Layer 1: Read-only PC drawings
      if (this.showPrepared && renderer && this.preparedDrawings.length > 0) {
        for (const d of this.preparedDrawings) {
          if (this._isPreparedVisible(d, t)) {
            renderer.drawShape(ctx, d, t, w, h);
          }
        }
      }

      // Layer 2: Ephemeral live Taktik-Stift (RAM only)
      if (renderer && (this.liveStrokes.length > 0 || this.activeStroke)) {
        const alphaOpts = this.liveAlpha < 1 ? { alpha: this.liveAlpha } : undefined;
        for (const s of this.liveStrokes) {
          renderer.drawShape(ctx, s, t, w, h, alphaOpts);
        }
        if (this.activeStroke) {
          renderer.drawShape(ctx, this.activeStroke, t, w, h);
        }
      }

      // Layer 3: TV / Beamer glowing red laser pointer
      if (this.laserPoint) {
        const lx = this.laserPoint.x * w;
        const ly = this.laserPoint.y * h;
        const outerR = Math.max(22, Math.min(w, h) * 0.036);
        const grad = ctx.createRadialGradient(lx, ly, 2, lx, ly, outerR);
        grad.addColorStop(0, "rgba(255, 255, 255, 0.98)");
        grad.addColorStop(0.22, "rgba(239, 68, 68, 0.96)");
        grad.addColorStop(0.55, "rgba(239, 68, 68, 0.42)");
        grad.addColorStop(1, "rgba(239, 68, 68, 0)");
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(lx, ly, outerR, 0, Math.PI * 2);
        ctx.fill();
      }

      ctx.restore();
    }
  }

  DavidSessionCanvas.PALETTE_COLORS = PALETTE_COLORS;
  window.DavidSessionCanvas = DavidSessionCanvas;
})();
