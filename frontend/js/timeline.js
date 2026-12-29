/* Interactive timeline with playhead drag-scrub, draggable clip trim handles, and analysis markers */
window.DavidTimeline = (() => {
  let duration = 0;
  let clips = [];
  let markers = [];
  let selectedClipId = null;
  let suppressClipClick = false;
  let callbacks = {
    onSeek: () => {},
    onSelectClip: () => {},
    onTrimClip: async () => {},
  };

  function pct(t) {
    if (duration <= 0) return 0;
    return Math.max(0, Math.min(100, (t / duration) * 100));
  }

  function renderRuler() {
    const ruler = document.getElementById("tlRuler");
    if (!ruler) return;
    ruler.innerHTML = "";
    if (duration <= 0) return;
    const step = duration > 1800 ? 300 : duration > 600 ? 60 : duration > 120 ? 30 : 10;
    for (let t = 0; t <= duration; t += step) {
      const tick = document.createElement("div");
      tick.className = "tl-tick mono";
      tick.style.left = `${pct(t)}%`;
      tick.textContent = window.DavidPlayer.formatClock(t);
      ruler.appendChild(tick);
    }
  }

  function renderMarkers() {
    const layer = document.getElementById("tlMarkersLayer");
    if (!layer) return;
    layer.innerHTML = "";
    if (duration <= 0) return;
    for (const m of markers) {
      const el = document.createElement("div");
      el.className = `tl-marker ${m.kind}`;
      el.style.left = `${pct(m.timestamp)}%`;
      const endT = m.end_time || m.timestamp + Math.max(1.0, duration * 0.005);
      el.style.width = `${Math.max(0.45, pct(endT) - pct(m.timestamp))}%`;
      el.title = `${window.DavidPlayer.formatClock(m.timestamp)} – ${m.label || m.kind}`;
      el.addEventListener("click", (ev) => {
        ev.stopPropagation();
        callbacks.onSeek(m.timestamp);
      });
      layer.appendChild(el);
    }
  }

  function renderClips() {
    const layer = document.getElementById("tlClipsLayer");
    if (!layer) return;
    layer.innerHTML = "";
    if (duration <= 0) return;

    for (const c of clips) {
      const el = document.createElement("div");
      const cls = ["tl-clip"];
      if (c.rating === "good") cls.push("good");
      else if (c.rating === "improve") cls.push("improve");
      if (c.source === "ai_suggestion" && !c.confirmed) cls.push("ai-unconfirmed");
      if (c.id === selectedClipId) cls.push("selected");
      el.className = cls.join(" ");
      el.style.left = `${pct(c.start_time)}%`;
      el.style.width = `${Math.max(0.8, pct(c.end_time) - pct(c.start_time))}%`;
      el.title = `${c.title || "Clip"} (${window.DavidPlayer.formatClock(c.start_time)}–${window.DavidPlayer.formatClock(c.end_time)})`;

      const lbl = document.createElement("span");
      lbl.textContent = c.title || (c.tags || [])[0] || "Clip";
      lbl.style.pointerEvents = "none";
      el.appendChild(lbl);

      const leftH = document.createElement("div");
      leftH.className = "tl-handle left";
      const rightH = document.createElement("div");
      rightH.className = "tl-handle right";
      el.appendChild(leftH);
      el.appendChild(rightH);

      el.addEventListener("click", (ev) => {
        ev.stopPropagation();
        if (suppressClipClick) {
          suppressClipClick = false;
          return;
        }
        callbacks.onSelectClip(c);
      });

      const bindHandle = (handleEl, side) => {
        handleEl.addEventListener("pointerdown", (ev) => {
          if (ev.isPrimary === false) return;
          ev.stopPropagation();
          ev.preventDefault();
          const trackRect = document.getElementById("timelineTrack").getBoundingClientRect();
          const origStart = c.start_time;
          const origEnd = c.end_time;
          let moved = false;
          try {
            handleEl.setPointerCapture(ev.pointerId);
          } catch (_e) {
            // ignore capture errors
          }

          const move = (mev) => {
            moved = true;
            const frac = Math.max(0, Math.min(1, (mev.clientX - trackRect.left) / Math.max(1, trackRect.width)));
            const nt = frac * duration;
            if (side === "left") {
              c.start_time = Math.max(0, Math.min(origEnd - 0.5, nt));
            } else {
              c.end_time = Math.min(duration, Math.max(origStart + 0.5, nt));
            }
            el.style.left = `${pct(c.start_time)}%`;
            el.style.width = `${Math.max(0.8, pct(c.end_time) - pct(c.start_time))}%`;
          };

          const cleanup = () => {
            window.removeEventListener("pointermove", move);
            window.removeEventListener("pointerup", up);
            window.removeEventListener("pointercancel", cancel);
          };

          const cancel = () => {
            cleanup();
            c.start_time = origStart;
            c.end_time = origEnd;
            el.style.left = `${pct(c.start_time)}%`;
            el.style.width = `${Math.max(0.8, pct(c.end_time) - pct(c.start_time))}%`;
          };

          const up = async () => {
            cleanup();
            if (moved) {
              suppressClipClick = true;
              setTimeout(() => { suppressClipClick = false; }, 120);
            }
            // Only persist & learn timing if the handle actually moved
            if (Math.abs(origStart - c.start_time) < 0.05 && Math.abs(origEnd - c.end_time) < 0.05) {
              return;
            }
            try {
              const ok = await callbacks.onTrimClip(c, origStart, origEnd);
              if (ok === false) cancel();
            } catch (_e) {
              cancel();
            }
          };

          window.addEventListener("pointermove", move);
          window.addEventListener("pointerup", up);
          window.addEventListener("pointercancel", cancel);
        });
      };
      bindHandle(leftH, "left");
      bindHandle(rightH, "right");

      layer.appendChild(el);
    }
  }

  function init(cbs) {
    callbacks = { ...callbacks, ...cbs };
    const track = document.getElementById("timelineTrack");
    if (!track) return;

    const seekAt = (clientX) => {
      if (duration <= 0) return;
      const rect = track.getBoundingClientRect();
      const frac = Math.max(0, Math.min(1, (clientX - rect.left) / Math.max(1, rect.width)));
      callbacks.onSeek(frac * duration);
    };

    track.addEventListener("pointerdown", (ev) => {
      if (ev.isPrimary === false) return;
      if (ev.target.closest(".tl-handle") || ev.target.closest(".tl-marker") || ev.target.closest(".tl-clip")) return;
      if (duration <= 0) return;
      ev.preventDefault();
      try {
        track.setPointerCapture?.(ev.pointerId);
      } catch (_e) {
        // ignore capture errors
      }
      seekAt(ev.clientX);
      const move = (mev) => {
        if (mev.isPrimary === false) return;
        seekAt(mev.clientX);
      };
      const stop = () => {
        window.removeEventListener("pointermove", move);
        window.removeEventListener("pointerup", stop);
        window.removeEventListener("pointercancel", stop);
      };
      window.addEventListener("pointermove", move);
      window.addEventListener("pointerup", stop);
      window.addEventListener("pointercancel", stop);
    });
  }

  function setData({ dur, clipList, markerList, selectedId }) {
    if (typeof dur === "number") duration = dur;
    if (Array.isArray(clipList)) clips = clipList;
    if (Array.isArray(markerList)) markers = markerList;
    if (selectedId !== undefined) selectedClipId = selectedId;
    renderRuler();
    renderMarkers();
    renderClips();
  }

  function updatePlayhead(t) {
    const ph = document.getElementById("tlPlayhead");
    if (ph) ph.style.left = `${pct(t)}%`;
  }

  return { init, setData, updatePlayhead };
})();
