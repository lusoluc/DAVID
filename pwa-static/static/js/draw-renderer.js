/**
 * DAVID 1.0 — Shared Vector Drawing Renderer
 * Renders normalized (0..1) tactical drawings identically on PC canvas.js
 * and the lightweight Tablet Kabinen-App (session-canvas.js).
 */
(function () {
  "use strict";

  function interpolateSpotlight(data, tSec) {
    const kfs = data && data.keyframes;
    if (Array.isArray(kfs) && kfs.length > 0) {
      const sorted = [...kfs].sort((a, b) => a.t - b.t);
      if (tSec <= sorted[0].t) {
        return { x: sorted[0].x, y: sorted[0].y, r: sorted[0].r || 0.055 };
      }
      const last = sorted[sorted.length - 1];
      if (tSec >= last.t) {
        return { x: last.x, y: last.y, r: last.r || 0.055 };
      }
      for (let i = 0; i < sorted.length - 1; i++) {
        const a = sorted[i];
        const b = sorted[i + 1];
        if (tSec >= a.t && tSec <= b.t) {
          const u = (tSec - a.t) / Math.max(1e-6, b.t - a.t);
          return {
            x: a.x + u * (b.x - a.x),
            y: a.y + u * (b.y - a.y),
            r: (a.r || 0.055) + u * ((b.r || 0.055) - (a.r || 0.055)),
          };
        }
      }
    }
    if (data && typeof data.cx === "number" && typeof data.cy === "number") {
      return { x: data.cx, y: data.cy, r: data.r || 0.055 };
    }
    return null;
  }

  function drawArrow(ctx, x1, y1, x2, y2, col, lw, dashed = false) {
    ctx.save();
    ctx.strokeStyle = col;
    ctx.fillStyle = col;
    ctx.lineWidth = lw;
    ctx.lineCap = "round";
    if (dashed) ctx.setLineDash([lw * 3, lw * 2]);
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
    ctx.setLineDash([]);

    const ang = Math.atan2(y2 - y1, x2 - x1);
    const hl = Math.max(12, lw * 3.8);
    ctx.beginPath();
    ctx.moveTo(x2, y2);
    ctx.lineTo(x2 - hl * Math.cos(ang - 0.45), y2 - hl * Math.sin(ang - 0.45));
    ctx.lineTo(x2 - hl * Math.cos(ang + 0.45), y2 - hl * Math.sin(ang + 0.45));
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  function drawShape(ctx, d, tSec, w, h, opts = {}) {
    if (!ctx || !d || !w || !h) return;
    const isSelected = Boolean(opts.isSelected);
    const overridePos = opts.overridePos || null;
    const alpha = typeof opts.alpha === "number" ? opts.alpha : 1;

    const col = d.color || "#f59e0b";
    const lw = Math.max(2, (d.stroke_width || 4) * (h / 720));
    const data = d.data || {};

    ctx.save();
    if (alpha < 1) {
      ctx.globalAlpha *= Math.max(0, Math.min(1, alpha));
    }
    if (isSelected) {
      ctx.shadowColor = "#ffffff";
      ctx.shadowBlur = 10;
    }

    if (d.tool === "arrow" || d.tool === "pass") {
      drawArrow(
        ctx,
        data.x1 * w,
        data.y1 * h,
        data.x2 * w,
        data.y2 * h,
        col,
        lw,
        d.tool === "pass"
      );
    } else if (d.tool === "line") {
      ctx.strokeStyle = col;
      ctx.lineWidth = lw;
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(data.x1 * w, data.y1 * h);
      ctx.lineTo(data.x2 * w, data.y2 * h);
      ctx.stroke();
    } else if (d.tool === "circle") {
      const cx = (overridePos ? overridePos.x : data.cx) * w;
      const cy = (overridePos ? overridePos.y : data.cy) * h;
      const rx = (data.r || 0.05) * Math.min(w, h);
      ctx.strokeStyle = col;
      ctx.lineWidth = lw;
      ctx.beginPath();
      ctx.arc(cx, cy, rx, 0, Math.PI * 2);
      ctx.stroke();
    } else if (d.tool === "spotlight") {
      const pos = overridePos
        ? { x: overridePos.x, y: overridePos.y, r: overridePos.r || 0.055 }
        : interpolateSpotlight(data, tSec);
      if (pos) {
        const cx = pos.x * w;
        const cy = pos.y * h;
        const r = Math.max(12, pos.r * Math.min(w, h));
        ctx.fillStyle = col + "33";
        ctx.beginPath();
        ctx.arc(cx, cy, r * 1.18, 0, Math.PI * 2);
        ctx.fill();

        ctx.strokeStyle = col;
        ctx.lineWidth = Math.max(2.5, lw);
        ctx.beginPath();
        ctx.arc(cx, cy, r, 0, Math.PI * 2);
        ctx.stroke();

        // Ground anchor ring
        ctx.beginPath();
        ctx.ellipse(cx, cy + r * 0.9, r * 0.8, r * 0.22, 0, 0, Math.PI * 2);
        ctx.stroke();

        // Selection affordance: dashed handle ring + keyframe count badge
        if (isSelected) {
          ctx.save();
          ctx.shadowBlur = 0;
          ctx.setLineDash([5, 4]);
          ctx.strokeStyle = "#ffffffcc";
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          ctx.arc(cx, cy, r * 1.24, 0, Math.PI * 2);
          ctx.stroke();
          ctx.setLineDash([]);

          const kfCount = Array.isArray(data.keyframes) ? data.keyframes.length : 1;
          const badgeTxt = `◎ ${kfCount} KF · ziehen`;
          const bfs = Math.max(10, Math.round(h * 0.019));
          ctx.font = `600 ${bfs}px "Segoe UI", sans-serif`;
          const bw = ctx.measureText(badgeTxt).width + 12;
          const bx = Math.max(4, Math.min(w - bw - 4, cx - bw / 2));
          const by = Math.max(4, cy - r * 1.32 - bfs - 8);
          ctx.fillStyle = "rgba(11, 17, 32, 0.88)";
          ctx.fillRect(bx, by, bw, bfs + 7);
          ctx.strokeStyle = col;
          ctx.lineWidth = 1;
          ctx.strokeRect(bx, by, bw, bfs + 7);
          ctx.fillStyle = "#f8fafc";
          ctx.fillText(badgeTxt, bx + 6, by + bfs + 1);
          ctx.restore();
        }
      }
    } else if (d.tool === "freehand" && Array.isArray(data.points) && data.points.length >= 2) {
      ctx.strokeStyle = col;
      ctx.lineWidth = lw;
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      ctx.beginPath();
      ctx.moveTo(data.points[0].x * w, data.points[0].y * h);
      for (let i = 1; i < data.points.length; i++) {
        ctx.lineTo(data.points[i].x * w, data.points[i].y * h);
      }
      ctx.stroke();
    } else if (d.tool === "text" && data.text) {
      const fs = Math.max(14, Math.round(h * 0.036));
      ctx.font = `700 ${fs}px "Segoe UI", sans-serif`;
      const m = ctx.measureText(data.text);
      const boxW = m.width + 12;
      const boxH = fs + 10;
      const rawX = (overridePos ? overridePos.x : data.x) * w;
      const rawY = (overridePos ? overridePos.y : data.y) * h;
      const tx = Math.max(8, Math.min(Math.max(8, w - boxW - 2), rawX));
      const ty = Math.max(fs + 4, Math.min(Math.max(fs + 4, h - 10), rawY));
      ctx.fillStyle = "rgba(10, 15, 28, 0.85)";
      ctx.fillRect(tx - 6, ty - fs, boxW, boxH);
      if (isSelected) {
        ctx.strokeStyle = col;
        ctx.lineWidth = 1.5;
        ctx.strokeRect(tx - 6, ty - fs, boxW, boxH);
      }
      ctx.fillStyle = col;
      ctx.fillText(data.text, tx, ty);
    }

    ctx.restore();
  }

  window.DavidDrawRenderer = {
    interpolateSpotlight,
    drawArrow,
    drawShape,
  };
})();
