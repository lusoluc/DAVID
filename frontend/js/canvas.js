/* Synchronized HTML5 Telestration & Keyframe-Spotlight Canvas (normalized 0..1 coordinates) */
window.DavidCanvas = (() => {
  let canvas = null;
  let ctx = null;
  let tool = "select";
  let color = "#f59e0b";
  let drawings = [];
  let selectedDrawingId = null;
  let activeClipId = null;
  let activeCrop = null;
  let calibActive = false;
  let calibPoints = [];
  let calibDragIdx = -1;
  let calibOnChange = null;
  let savedCalib = null;
  let isDrawing = false;
  let isDraggingShape = false;
  let dragShapeId = null;
  let dragOffset = { x: 0, y: 0 };
  let dragPos = null;
  let dragMoved = false;
  let awaitingKeyframeClick = false;
  let startPt = null;
  let curPt = null;
  let freePts = [];
  let textPopoverEl = null;
  let resizeObserver = null;
  let onSaveDrawing = async () => {};
  let onUpdateDrawing = async () => {};
  let onDeleteDrawing = async () => {};
  let onSaveCrop = async () => {};
  let getCurrentTime = () => 0;
  let notify = () => {};

  function syncSize() {
    const v = document.getElementById("videoEl");
    if (!canvas || !v) return;
    const rect = v.getBoundingClientRect();
    const st = document.getElementById("videoStage");
    if (!st || rect.width < 2 || rect.height < 2) return;
    const zoom = window.DavidPlayer ? window.DavidPlayer.getZoom() : 1.0;
    const w = Math.max(1, Math.round(rect.width / zoom));
    const h = Math.max(1, Math.round(rect.height / zoom));
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
      canvas.style.width = `${w}px`;
      canvas.style.height = `${h}px`;
    }
    render(getCurrentTime());
  }

  function normPos(ev) {
    const rect = canvas.getBoundingClientRect();
    return {
      x: Math.max(0, Math.min(1, (ev.clientX - rect.left) / Math.max(1, rect.width))),
      y: Math.max(0, Math.min(1, (ev.clientY - rect.top) / Math.max(1, rect.height))),
    };
  }

  function interpolateSpotlight(data, absT) {
    if (window.DavidDrawRenderer?.interpolateSpotlight) {
      return window.DavidDrawRenderer.interpolateSpotlight(data, absT);
    }
    const kfs = data?.keyframes;
    if (Array.isArray(kfs) && kfs.length > 0) {
      const sorted = [...kfs].sort((a, b) => a.t - b.t);
      if (absT <= sorted[0].t) return { x: sorted[0].x, y: sorted[0].y, r: sorted[0].r || 0.055 };
      const last = sorted[sorted.length - 1];
      if (absT >= last.t) return { x: last.x, y: last.y, r: last.r || 0.055 };
      for (let i = 0; i < sorted.length - 1; i++) {
        const a = sorted[i];
        const b = sorted[i + 1];
        if (absT >= a.t && absT <= b.t) {
          const u = (absT - a.t) / Math.max(1e-6, b.t - a.t);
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

  function drawArrow(x1, y1, x2, y2, col, lw, dashed = false) {
    if (window.DavidDrawRenderer?.drawArrow) {
      window.DavidDrawRenderer.drawArrow(ctx, x1, y1, x2, y2, col, lw, dashed);
      return;
    }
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

  function drawShape(d, absT, isSelected = false) {
    const w = canvas.width;
    const h = canvas.height;
    const useDragPos = isDraggingShape && dragShapeId === d.id && dragPos;
    if (window.DavidDrawRenderer?.drawShape) {
      window.DavidDrawRenderer.drawShape(ctx, d, absT, w, h, {
        isSelected,
        overridePos: useDragPos ? dragPos : null,
      });
      return;
    }
    const col = d.color || "#f59e0b";
    const lw = Math.max(2, (d.stroke_width || 4) * (h / 720));
    const data = d.data || {};

    ctx.save();
    if (isSelected) {
      ctx.shadowColor = "#ffffff";
      ctx.shadowBlur = 10;
    }

    if (d.tool === "arrow" || d.tool === "pass") {
      drawArrow(data.x1 * w, data.y1 * h, data.x2 * w, data.y2 * h, col, lw, d.tool === "pass");
    } else if (d.tool === "line") {
      ctx.strokeStyle = col;
      ctx.lineWidth = lw;
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(data.x1 * w, data.y1 * h);
      ctx.lineTo(data.x2 * w, data.y2 * h);
      ctx.stroke();
    } else if (d.tool === "circle") {
      const cx = (useDragPos ? dragPos.x : data.cx) * w;
      const cy = (useDragPos ? dragPos.y : data.cy) * h;
      const rx = (data.r || 0.05) * Math.min(w, h);
      ctx.strokeStyle = col;
      ctx.lineWidth = lw;
      ctx.beginPath();
      ctx.arc(cx, cy, rx, 0, Math.PI * 2);
      ctx.stroke();
    } else if (d.tool === "spotlight") {
      const pos = useDragPos
        ? { x: dragPos.x, y: dragPos.y, r: dragPos.r || 0.055 }
        : interpolateSpotlight(data, absT);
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
      const rawX = (useDragPos ? dragPos.x : data.x) * w;
      const rawY = (useDragPos ? dragPos.y : data.y) * h;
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

  function isVisibleAt(d, t) {
    const start = Number(d.timestamp || 0);
    const dur = Math.max(1.5, Number(d.duration || 3.0));
    const fd = Number(d.freeze_duration || 0);
    if (d.tool === "spotlight" && Array.isArray(d.data?.keyframes) && d.data.keyframes.length >= 2) {
      const sorted = [...d.data.keyframes].sort((a, b) => a.t - b.t);
      const minT = Math.min(start, sorted[0].t) - 0.5;
      const maxT = Math.max(start + dur + fd, sorted[sorted.length - 1].t + 1.5);
      return t >= minT && t <= maxT;
    }
    return t >= start - 0.35 && t <= start + dur + fd + 0.35;
  }

  function drawCropOverlay(crop, isPreview = false) {
    if (!crop || !ctx || !canvas) return;
    const w = canvas.width;
    const h = canvas.height;
    const x = Math.max(0, Math.min(1, crop.x)) * w;
    const y = Math.max(0, Math.min(1, crop.y)) * h;
    const cw = Math.max(8, Math.min(w - x, crop.w * w));
    const ch = Math.max(8, Math.min(h - y, crop.h * h));

    ctx.save();
    // Darken outer region around the focused crop frame
    ctx.fillStyle = "rgba(5, 9, 18, 0.42)";
    ctx.beginPath();
    ctx.rect(0, 0, w, h);
    ctx.rect(x, y, cw, ch);
    ctx.fill("evenodd");

    ctx.strokeStyle = isPreview ? "#22d3ee" : "#06b6d4";
    ctx.lineWidth = isPreview ? 2.5 : 2;
    ctx.setLineDash([7, 5]);
    ctx.strokeRect(x, y, cw, ch);
    ctx.setLineDash([]);

    // Corner brackets
    const bl = Math.min(18, cw * 0.2, ch * 0.2);
    ctx.strokeStyle = "#67e8f9";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(x, y + bl); ctx.lineTo(x, y); ctx.lineTo(x + bl, y);
    ctx.moveTo(x + cw - bl, y); ctx.lineTo(x + cw, y); ctx.lineTo(x + cw, y + bl);
    ctx.moveTo(x, y + ch - bl); ctx.lineTo(x, y + ch); ctx.lineTo(x + bl, y + ch);
    ctx.moveTo(x + cw - bl, y + ch); ctx.lineTo(x + cw, y + ch); ctx.lineTo(x + cw, y + ch - bl);
    ctx.stroke();

    const lbl = isPreview ? "✂ Fokus-Ausschnitt (loslassen)" : "✂ Fokus-Ausschnitt";
    ctx.font = '700 11px "Segoe UI", sans-serif';
    const tw = ctx.measureText(lbl).width + 12;
    const ly = y > 24 ? y - 20 : y + 6;
    const lx = Math.max(4, Math.min(w - tw - 4, x));
    ctx.fillStyle = "rgba(6, 78, 99, 0.9)";
    ctx.fillRect(lx, ly, tw, 18);
    ctx.fillStyle = "#ecfeff";
    ctx.fillText(lbl, lx + 6, ly + 13);
    ctx.restore();
  }

  function orderQuadPts(pts) {
    if (!Array.isArray(pts) || pts.length !== 4) return pts;
    const cx = pts.reduce((a, p) => a + p.x, 0) / 4;
    const cy = pts.reduce((a, p) => a + p.y, 0) / 4;
    const sorted = [...pts].sort((a, b) => Math.atan2(a.y - cy, a.x - cx) - Math.atan2(b.y - cy, b.x - cx));
    let sIdx = 0;
    for (let i = 1; i < 4; i++) {
      if (sorted[i].x + sorted[i].y < sorted[sIdx].x + sorted[sIdx].y) sIdx = i;
    }
    return [...sorted.slice(sIdx), ...sorted.slice(0, sIdx)];
  }

  function bilerpQuad(q, u, v) {
    const topX = q[0].x + (q[1].x - q[0].x) * u;
    const topY = q[0].y + (q[1].y - q[0].y) * u;
    const botX = q[3].x + (q[2].x - q[3].x) * u;
    const botY = q[3].y + (q[2].y - q[3].y) * u;
    return { x: topX + (botX - topX) * v, y: topY + (botY - topY) * v };
  }

  function drawCalibrationOverlay(pts, interactive = true) {
    if (!ctx || !canvas || !Array.isArray(pts) || pts.length === 0) return;
    const w = canvas.width;
    const h = canvas.height;
    ctx.save();

    if (pts.length === 4) {
      const q = orderQuadPts(pts);
      // Translucent court fill
      ctx.fillStyle = interactive ? "rgba(6, 182, 212, 0.14)" : "rgba(34, 197, 94, 0.08)";
      ctx.beginPath();
      ctx.moveTo(q[0].x * w, q[0].y * h);
      for (let i = 1; i < 4; i++) ctx.lineTo(q[i].x * w, q[i].y * h);
      ctx.closePath();
      ctx.fill();

      // Perspective 6x4 zone grid matching play_patterns.py
      ctx.strokeStyle = interactive ? "rgba(103, 232, 249, 0.55)" : "rgba(74, 222, 128, 0.32)";
      ctx.lineWidth = 1;
      for (let c = 1; c < 6; c++) {
        const u = c / 6;
        const a = bilerpQuad(q, u, 0);
        const b = bilerpQuad(q, u, 1);
        ctx.beginPath(); ctx.moveTo(a.x * w, a.y * h); ctx.lineTo(b.x * w, b.y * h); ctx.stroke();
      }
      for (let r = 1; r < 4; r++) {
        const v = r / 4;
        const a = bilerpQuad(q, 0, v);
        const b = bilerpQuad(q, 1, v);
        ctx.beginPath(); ctx.moveTo(a.x * w, a.y * h); ctx.lineTo(b.x * w, b.y * h); ctx.stroke();
      }

      // Outer border
      ctx.strokeStyle = interactive ? "#22d3ee" : "#22c55e";
      ctx.lineWidth = interactive ? 2.5 : 1.5;
      ctx.beginPath();
      ctx.moveTo(q[0].x * w, q[0].y * h);
      for (let i = 1; i < 4; i++) ctx.lineTo(q[i].x * w, q[i].y * h);
      ctx.closePath();
      ctx.stroke();
    } else if (pts.length >= 2) {
      ctx.strokeStyle = "#22d3ee";
      ctx.lineWidth = 2;
      ctx.setLineDash([6, 4]);
      ctx.beginPath();
      ctx.moveTo(pts[0].x * w, pts[0].y * h);
      for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x * w, pts[i].y * h);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    if (interactive) {
      pts.forEach((p, idx) => {
        const px = p.x * w;
        const py = p.y * h;
        ctx.fillStyle = "#083344";
        ctx.strokeStyle = "#22d3ee";
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.arc(px, py, 11, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = "#ecfeff";
        ctx.font = '800 11px "Segoe UI", sans-serif';
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(String(idx + 1), px, py + 0.5);
      });
    }
    ctx.restore();
  }

  function render(absT) {
    if (!ctx || !canvas) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    if (calibActive) {
      drawCalibrationOverlay(calibPoints, true);
      return;
    }

    if (activeCrop && !(isDrawing && tool === "crop")) {
      drawCropOverlay(activeCrop, false);
    }

    for (const d of drawings) {
      if (isVisibleAt(d, absT)) {
        drawShape(d, absT, d.id === selectedDrawingId);
      }
    }

    if (isDrawing && startPt && curPt) {
      if (tool === "crop") {
        const cx = Math.min(startPt.x, curPt.x);
        const cy = Math.min(startPt.y, curPt.y);
        const cw = Math.abs(curPt.x - startPt.x);
        const ch = Math.abs(curPt.y - startPt.y);
        drawCropOverlay({ x: cx, y: cy, w: cw, h: ch }, true);
      } else if (tool === "freehand") {
        drawShape({ tool: "freehand", color, stroke_width: 4, data: { points: freePts } }, absT);
      } else if (tool === "circle" || tool === "spotlight") {
        const r = Math.max(0.035, aspectDistNorm(curPt, startPt));
        drawShape({ tool, color, stroke_width: 4, data: { cx: startPt.x, cy: startPt.y, r } }, absT);
      } else if (["arrow", "pass", "line"].includes(tool)) {
        drawShape({ tool, color, stroke_width: 4, data: { x1: startPt.x, y1: startPt.y, x2: curPt.x, y2: curPt.y } }, absT);
      }
    }
  }

  function aspectDistNorm(p1, p2) {
    const w = Math.max(1, canvas?.width || 1);
    const h = Math.max(1, canvas?.height || 1);
    return Math.hypot((p1.x - p2.x) * w, (p1.y - p2.y) * h) / Math.min(w, h);
  }

  function findHitDrawing(pt, absT) {
    for (let i = drawings.length - 1; i >= 0; i--) {
      const d = drawings[i];
      if (!isVisibleAt(d, absT)) continue;
      if (d.tool === "spotlight") {
        const pos = interpolateSpotlight(d.data, absT);
        if (pos && aspectDistNorm(pt, pos) <= (pos.r || 0.06) + 0.04) return d;
      } else if (d.tool === "circle") {
        const data = d.data || {};
        if (aspectDistNorm(pt, { x: data.cx, y: data.cy }) <= (data.r || 0.05) + 0.04) return d;
      } else if (d.tool === "text") {
        const data = d.data || {};
        if (aspectDistNorm(pt, { x: data.x, y: data.y }) <= 0.11) return d;
      }
    }
    return null;
  }

  function updateKeyframeButton() {
    const btn = document.getElementById("btnAddKeyframe");
    if (!btn) return;
    const sel = drawings.find((d) => d.id === selectedDrawingId);
    const show = Boolean(sel && sel.tool === "spotlight");
    btn.classList.toggle("hidden", !show);
    if (show) {
      btn.classList.toggle("active", awaitingKeyframeClick);
      btn.textContent = awaitingKeyframeClick ? "◎ Klicke Position…" : "➕ Keyframe setzen";
    } else {
      awaitingKeyframeClick = false;
    }
  }

  function closeTextPopover() {
    if (textPopoverEl) {
      textPopoverEl.remove();
      textPopoverEl = null;
    }
  }

  function openTextPopover(ev, pt, absT) {
    closeTextPopover();
    const vp = document.getElementById("videoViewport") || canvas.parentElement;
    if (!vp) return;
    const vpRect = vp.getBoundingClientRect();
    const left = Math.max(8, Math.min(vpRect.width - 260, ev.clientX - vpRect.left));
    const top = Math.max(8, Math.min(vpRect.height - 88, ev.clientY - vpRect.top));

    const pop = document.createElement("div");
    pop.className = "canvas-text-popover";
    pop.style.left = `${left}px`;
    pop.style.top = `${top}px`;
    pop.innerHTML = `
      <input type="text" class="canvas-text-input" placeholder="Textnotiz eingeben…" maxlength="120" />
      <div class="row" style="gap:4px">
        <button type="button" class="primary sm" data-action="ok">OK</button>
        <button type="button" class="ghost sm" data-action="cancel">Abbrechen</button>
      </div>
    `;
    vp.appendChild(pop);
    textPopoverEl = pop;

    const input = pop.querySelector(".canvas-text-input");
    const submit = async () => {
      const txt = input.value.trim();
      closeTextPopover();
      if (!txt) return;
      const freezeDur = Number(document.getElementById("freezeDurationInput")?.value || 0);
      try {
        await onSaveDrawing({
          clip_id: activeClipId,
          tool: "text",
          color,
          stroke_width: 4,
          timestamp: absT,
          duration: 3.5,
          freeze_duration: freezeDur,
          data: { x: pt.x, y: pt.y, text: txt },
        });
      } catch (err) {
        notify(err.message || "Text konnte nicht gespeichert werden.", "error");
      }
    };

    pop.querySelector("[data-action='ok']").addEventListener("click", submit);
    pop.querySelector("[data-action='cancel']").addEventListener("click", closeTextPopover);
    input.addEventListener("keydown", (kev) => {
      kev.stopPropagation();
      if (kev.key === "Enter") {
        kev.preventDefault();
        submit();
      } else if (kev.key === "Escape") {
        kev.preventDefault();
        closeTextPopover();
      }
    });
    pop.addEventListener("pointerdown", (pev) => pev.stopPropagation());
    setTimeout(() => input.focus(), 0);
  }

  async function saveSpotlightKeyframe(drawing, absT, x, y, rOverride = null) {
    const kfs = Array.isArray(drawing.data?.keyframes) ? [...drawing.data.keyframes] : [];
    const curPos = interpolateSpotlight(drawing.data, absT) || { x, y, r: 0.055 };
    const r = rOverride || curPos.r || 0.055;
    const clampedX = Math.max(0, Math.min(1, x));
    const clampedY = Math.max(0, Math.min(1, y));
    const existingIdx = kfs.findIndex((k) => Math.abs(k.t - absT) < 0.25);
    if (existingIdx >= 0) {
      kfs[existingIdx] = { t: absT, x: clampedX, y: clampedY, r };
    } else {
      kfs.push({ t: absT, x: clampedX, y: clampedY, r });
    }
    kfs.sort((a, b) => a.t - b.t);
    const minT = kfs[0].t;
    const maxT = kfs[kfs.length - 1].t;
    const duration = Math.max(Number(drawing.duration || 6.0), maxT - minT + 1.0);
    const newData = {
      ...drawing.data,
      cx: clampedX,
      cy: clampedY,
      r,
      keyframes: kfs,
    };
    const updated = await onUpdateDrawing(drawing.id, {
      data: newData,
      timestamp: Math.min(Number(drawing.timestamp || absT), minT),
      duration,
    });
    if (updated) {
      drawing.data = updated.data;
      drawing.timestamp = updated.timestamp;
      drawing.duration = updated.duration;
    }
    notify(`Spotlight-Keyframe gespeichert (${kfs.length} Punkte).`, "success");
    render(absT);
  }

  function init(opts) {
    canvas = document.getElementById("drawCanvas");
    if (!canvas) return;
    ctx = canvas.getContext("2d");
    onSaveDrawing = opts.onSaveDrawing || onSaveDrawing;
    onUpdateDrawing = opts.onUpdateDrawing || onUpdateDrawing;
    onDeleteDrawing = opts.onDeleteDrawing || onDeleteDrawing;
    onSaveCrop = opts.onSaveCrop || onSaveCrop;
    getCurrentTime = opts.getCurrentTime || getCurrentTime;
    notify = opts.toast || notify;

    const v = document.getElementById("videoEl");
    if (v && typeof ResizeObserver !== "undefined") {
      resizeObserver?.disconnect();
      resizeObserver = new ResizeObserver(() => syncSize());
      resizeObserver.observe(v);
    }

    canvas.addEventListener("pointerdown", async (ev) => {
      if (ev.isPrimary === false) return;
      if (ev.altKey || ev.button !== 0) return;
      closeTextPopover();
      const pt = normPos(ev);
      const t = getCurrentTime();

      // Interactive 4-point court calibration mode
      if (calibActive) {
        const hitIdx = calibPoints.findIndex((p) => aspectDistNorm(pt, p) <= 0.04);
        if (hitIdx >= 0) {
          calibDragIdx = hitIdx;
          canvas.setPointerCapture(ev.pointerId);
          canvas.style.cursor = "grabbing";
          return;
        }
        if (calibPoints.length < 4) {
          calibPoints.push({ x: pt.x, y: pt.y });
          calibDragIdx = calibPoints.length - 1;
          canvas.setPointerCapture(ev.pointerId);
          if (calibPoints.length === 4) calibPoints = orderQuadPts(calibPoints);
          if (typeof calibOnChange === "function") calibOnChange(calibPoints);
          render(t);
        }
        return;
      }

      // Interactive keyframe placement mode: next click on canvas places the keyframe
      if (awaitingKeyframeClick) {
        const sel = drawings.find((d) => d.id === selectedDrawingId && d.tool === "spotlight");
        awaitingKeyframeClick = false;
        updateKeyframeButton();
        canvas.style.cursor = tool === "select" ? "default" : "crosshair";
        if (sel) {
          try {
            await saveSpotlightKeyframe(sel, t, pt.x, pt.y);
          } catch (err) {
            notify(err.message || "Keyframe konnte nicht gespeichert werden.", "error");
          }
        }
        return;
      }

      if (tool === "select") {
        const hit = findHitDrawing(pt, t);
        selectedDrawingId = hit ? hit.id : null;
        updateKeyframeButton();
        if (hit && ["spotlight", "circle", "text"].includes(hit.tool)) {
          let basePos = null;
          if (hit.tool === "spotlight") basePos = interpolateSpotlight(hit.data, t);
          else if (hit.tool === "circle") basePos = { x: hit.data.cx, y: hit.data.cy, r: hit.data.r };
          else if (hit.tool === "text") basePos = { x: hit.data.x, y: hit.data.y };
          if (basePos) {
            isDraggingShape = true;
            dragShapeId = hit.id;
            dragOffset = { x: pt.x - basePos.x, y: pt.y - basePos.y };
            dragPos = { ...basePos };
            dragMoved = false;
            canvas.setPointerCapture(ev.pointerId);
            canvas.style.cursor = "grabbing";
          }
        }
        render(t);
        return;
      }

      // If spotlight tool is active and user clicks directly on an already selected spotlight, drag it to add a keyframe
      if (tool === "spotlight" && selectedDrawingId) {
        const sel = drawings.find((d) => d.id === selectedDrawingId && d.tool === "spotlight");
        if (sel && isVisibleAt(sel, t)) {
          const pos = interpolateSpotlight(sel.data, t);
          if (pos && Math.hypot(pt.x - pos.x, pt.y - pos.y) <= (pos.r || 0.06) + 0.035) {
            isDraggingShape = true;
            dragShapeId = sel.id;
            dragOffset = { x: pt.x - pos.x, y: pt.y - pos.y };
            dragPos = { ...pos };
            dragMoved = false;
            canvas.setPointerCapture(ev.pointerId);
            canvas.style.cursor = "grabbing";
            return;
          }
        }
      }

      if (tool === "text") {
        openTextPopover(ev, pt, t);
        return;
      }

      isDrawing = true;
      startPt = pt;
      curPt = pt;
      freePts = [pt];
      canvas.setPointerCapture(ev.pointerId);
    });

    canvas.addEventListener("pointermove", (ev) => {
      const pt = normPos(ev);
      if (calibActive) {
        if (calibDragIdx >= 0 && calibDragIdx < calibPoints.length) {
          calibPoints[calibDragIdx] = { x: pt.x, y: pt.y };
          if (typeof calibOnChange === "function") calibOnChange(calibPoints);
          render(getCurrentTime());
        } else {
          const hitIdx = calibPoints.findIndex((p) => aspectDistNorm(pt, p) <= 0.04);
          canvas.style.cursor = hitIdx >= 0 ? "grab" : (calibPoints.length < 4 ? "crosshair" : "default");
        }
        return;
      }
      if (isDraggingShape && dragShapeId) {
        dragMoved = true;
        dragPos = {
          ...dragPos,
          x: Math.max(0, Math.min(1, pt.x - dragOffset.x)),
          y: Math.max(0, Math.min(1, pt.y - dragOffset.y)),
        };
        render(getCurrentTime());
        return;
      }
      if (!isDrawing) {
        if (tool === "select" && !awaitingKeyframeClick) {
          const hit = findHitDrawing(pt, getCurrentTime());
          canvas.style.cursor = hit && ["spotlight", "circle", "text"].includes(hit.tool) ? "grab" : "default";
        }
        return;
      }
      curPt = pt;
      if (tool === "freehand") freePts.push(curPt);
      render(getCurrentTime());
    });

    canvas.addEventListener("pointerup", async () => {
      if (calibActive) {
        if (calibDragIdx >= 0) {
          calibDragIdx = -1;
          if (calibPoints.length === 4) {
            calibPoints = orderQuadPts(calibPoints);
            if (typeof calibOnChange === "function") calibOnChange(calibPoints);
          }
          canvas.style.cursor = calibPoints.length < 4 ? "crosshair" : "default";
          render(getCurrentTime());
        }
        return;
      }
      if (isDraggingShape && dragShapeId) {
        const d = drawings.find((x) => x.id === dragShapeId);
        const finalPos = dragPos ? { ...dragPos } : null;
        const didMove = dragMoved;
        isDraggingShape = false;
        dragShapeId = null;
        dragPos = null;
        dragMoved = false;
        canvas.style.cursor = tool === "select" ? "default" : "crosshair";

        if (d && didMove && finalPos) {
          const t = getCurrentTime();
          try {
            if (d.tool === "spotlight") {
              await saveSpotlightKeyframe(d, t, finalPos.x, finalPos.y, finalPos.r);
            } else if (d.tool === "circle") {
              const updated = await onUpdateDrawing(d.id, {
                data: { ...d.data, cx: finalPos.x, cy: finalPos.y },
              });
              if (updated) d.data = updated.data;
            } else if (d.tool === "text") {
              const updated = await onUpdateDrawing(d.id, {
                data: { ...d.data, x: finalPos.x, y: finalPos.y },
              });
              if (updated) d.data = updated.data;
            }
          } catch (err) {
            notify(err.message || "Position konnte nicht gespeichert werden.", "error");
          }
        }
        render(getCurrentTime());
        return;
      }

      if (!isDrawing) return;
      isDrawing = false;
      const t = getCurrentTime();
      const freezeDur = Number(document.getElementById("freezeDurationInput")?.value || 0);
      if (tool === "crop") {
        const cx = Math.max(0, Math.min(startPt.x, curPt.x));
        const cy = Math.max(0, Math.min(startPt.y, curPt.y));
        const cw = Math.min(1 - cx, Math.abs(curPt.x - startPt.x));
        const ch = Math.min(1 - cy, Math.abs(curPt.y - startPt.y));
        startPt = null;
        curPt = null;
        freePts = [];
        if (cw >= 0.08 && ch >= 0.08) {
          const cropObj = {
            x: Number(cx.toFixed(4)),
            y: Number(cy.toFixed(4)),
            w: Number(cw.toFixed(4)),
            h: Number(ch.toFixed(4)),
          };
          setTool("select");
          try {
            await onSaveCrop(cropObj);
          } catch (err) {
            notify(err.message || "Fokus-Ausschnitt konnte nicht gespeichert werden.", "error");
          }
        } else {
          notify("Ausschnitt zu klein – bitte etwas größer ziehen.", "error");
        }
        render(t);
        return;
      }
      let payload = null;

      if (tool === "freehand" && freePts.length >= 2) {
        payload = { tool: "freehand", data: { points: freePts } };
      } else if (tool === "circle" || tool === "spotlight") {
        const r = Math.max(0.035, Math.min(0.28, aspectDistNorm(curPt, startPt)));
        if (tool === "spotlight") {
          payload = {
            tool: "spotlight",
            duration: 6.0,
            data: { cx: startPt.x, cy: startPt.y, r, keyframes: [{ t, x: startPt.x, y: startPt.y, r }] },
          };
        } else {
          payload = { tool: "circle", data: { cx: startPt.x, cy: startPt.y, r } };
        }
      } else if (["arrow", "pass", "line"].includes(tool)) {
        if (Math.hypot(curPt.x - startPt.x, curPt.y - startPt.y) > 0.015) {
          payload = { tool, data: { x1: startPt.x, y1: startPt.y, x2: curPt.x, y2: curPt.y } };
        }
      }

      startPt = null;
      curPt = null;
      freePts = [];

      if (payload) {
        try {
          const saved = await onSaveDrawing({
            clip_id: activeClipId,
            color,
            stroke_width: 4,
            timestamp: t,
            duration: payload.duration || 3.5,
            freeze_duration: freezeDur,
            ...payload,
          });
          if (saved && saved.tool === "spotlight") {
            selectedDrawingId = saved.id;
            updateKeyframeButton();
            notify("Spotlight erstellt – zum Verfolgen ziehen oder „Keyframe setzen“ klicken.", "success");
          }
        } catch (err) {
          notify(err.message || "Zeichnung konnte nicht gespeichert werden.", "error");
        }
      }
      render(t);
    });

    canvas.addEventListener("pointercancel", () => {
      isDrawing = false;
      isDraggingShape = false;
      dragShapeId = null;
      dragPos = null;
      dragMoved = false;
      startPt = null;
      curPt = null;
      freePts = [];
    });

    // Toolbar clicks
    document.querySelectorAll("#drawToolbar button[data-tool]").forEach((btn) => {
      btn.addEventListener("click", () => setTool(btn.dataset.tool));
    });
    document.querySelectorAll("#drawToolbar .draw-color").forEach((btn) => {
      btn.addEventListener("click", () => {
        color = btn.dataset.color;
        document.querySelectorAll("#drawToolbar .draw-color").forEach((b) => b.classList.remove("active"));
        btn.classList.add("active");
      });
    });

    document.getElementById("btnAddKeyframe")?.addEventListener("click", () => {
      const sel = drawings.find((d) => d.id === selectedDrawingId && d.tool === "spotlight");
      if (!sel) return;
      awaitingKeyframeClick = !awaitingKeyframeClick;
      updateKeyframeButton();
      if (awaitingKeyframeClick) {
        canvas.style.cursor = "crosshair";
        notify("Klicke jetzt auf die neue Spielerposition im Video (oder ziehe den Kreis direkt).");
      } else {
        canvas.style.cursor = tool === "select" ? "default" : "crosshair";
      }
    });

    document.getElementById("btnUndoDrawing")?.addEventListener("click", async () => {
      if (drawings.length === 0) return;
      const last = drawings[drawings.length - 1];
      try {
        await onDeleteDrawing(last.id);
      } catch (err) {
        notify(err.message || "Löschen fehlgeschlagen.", "error");
      }
    });
    document.getElementById("btnClearDrawings")?.addEventListener("click", async () => {
      const target = activeClipId
        ? drawings.filter((d) => d.clip_id === activeClipId)
        : [...drawings];
      if (target.length === 0) return;
      if (!window.confirm(`${target.length} Zeichnung(en) wirklich löschen?`)) return;
      try {
        for (const d of target) await onDeleteDrawing(d.id);
        notify("Zeichnungen gelöscht.");
      } catch (err) {
        notify(err.message || "Löschen fehlgeschlagen.", "error");
      }
    });
  }

  function setTool(next) {
    tool = next || "select";
    awaitingKeyframeClick = false;
    closeTextPopover();
    updateKeyframeButton();
    document.querySelectorAll("#drawToolbar button[data-tool]").forEach((b) => {
      b.classList.toggle("active", b.dataset.tool === tool);
    });
    if (canvas) canvas.style.cursor = tool === "select" ? "default" : "crosshair";
  }

  function setDrawings(list) {
    drawings = Array.isArray(list) ? list : [];
    if (selectedDrawingId && !drawings.some((d) => d.id === selectedDrawingId)) {
      selectedDrawingId = null;
    }
    updateKeyframeButton();
    render(getCurrentTime());
  }

  function setActiveClipId(id) {
    activeClipId = id || null;
  }

  function setActiveCrop(crop) {
    activeCrop = crop && typeof crop === "object" && Number(crop.w) >= 0.08 && Number(crop.h) >= 0.08
      ? { x: Number(crop.x), y: Number(crop.y), w: Number(crop.w), h: Number(crop.h) }
      : null;
    render(getCurrentTime());
  }

  function resetSelection() {
    selectedDrawingId = null;
    awaitingKeyframeClick = false;
    closeTextPopover();
    updateKeyframeButton();
    render(getCurrentTime());
  }

  function applyAllowedTools(allowedTools) {
    document.querySelectorAll("#drawToolbar button[data-tool]").forEach((b) => {
      b.classList.toggle("hidden", !allowedTools.includes(b.dataset.tool));
    });
    if (!allowedTools.includes(tool)) setTool("select");
  }

  function startCalibration(existingPoints = null, onChange = null) {
    calibActive = true;
    calibDragIdx = -1;
    calibOnChange = onChange;
    calibPoints = Array.isArray(existingPoints) && existingPoints.length === 4
      ? existingPoints.map((p) => ({ x: Number(p.x), y: Number(p.y) }))
      : [];
    closeTextPopover();
    if (canvas) canvas.style.cursor = calibPoints.length < 4 ? "crosshair" : "grab";
    if (typeof calibOnChange === "function") calibOnChange(calibPoints);
    render(getCurrentTime());
  }

  function stopCalibration() {
    calibActive = false;
    calibDragIdx = -1;
    calibOnChange = null;
    if (canvas) canvas.style.cursor = tool === "select" ? "default" : "crosshair";
    render(getCurrentTime());
  }

  function resetCalibrationPoints() {
    calibPoints = [];
    calibDragIdx = -1;
    if (canvas) canvas.style.cursor = "crosshair";
    if (typeof calibOnChange === "function") calibOnChange(calibPoints);
    render(getCurrentTime());
  }

  function getCalibrationPoints() {
    return calibPoints.length === 4 ? orderQuadPts(calibPoints) : [...calibPoints];
  }

  function setSavedCalibration(calib) {
    savedCalib = calib && Array.isArray(calib.points) && calib.points.length === 4 ? calib : null;
  }

  return {
    init,
    syncSize,
    render,
    setTool,
    setDrawings,
    setActiveClipId,
    setActiveCrop,
    resetSelection,
    applyAllowedTools,
    startCalibration,
    stopCalibration,
    resetCalibrationPoints,
    getCalibrationPoints,
    setSavedCalibration,
  };
})();
