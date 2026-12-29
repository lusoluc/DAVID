/* Video player controller: frame stepping, speed, zoom/pan, loop, playlist, live freeze-frame */
window.DavidPlayer = (() => {
  const videoEl = () => document.getElementById("videoEl");
  const stageEl = () => document.getElementById("videoStage");
  const viewportEl = () => document.getElementById("videoViewport");

  let fps = 25;
  let kickoff = 0;
  let zoom = 1.0;
  let panX = 0;
  let panY = 0;
  let loopClip = false;
  let playlistActive = false;
  let playlistClips = [];
  let playlistIdx = 0;
  let freezeTimer = null;
  let firedFreezeIds = new Set();
  let lastTime = 0;
  let lastRenderedTime = -1;
  let lastRenderedDur = -1;
  let lastRenderedPaused = null;
  let lastRenderedKickoff = -1;
  let rafId = null;

  let callbacks = {
    onTimeUpdate: () => {},
    onPlayStateChange: () => {},
    getActiveClip: () => null,
    getFreezeDrawings: () => [],
    onPlaylistSelect: () => {},
    onVideoError: () => {},
  };

  function formatClock(sec) {
    const s = Math.max(0, Math.floor(sec || 0));
    const m = Math.floor(s / 60);
    const r = s % 60;
    return `${String(m).padStart(2, "0")}:${String(r).padStart(2, "0")}`;
  }

  function applyTransform(skipCanvasSync = false) {
    const st = stageEl();
    if (!st) return;
    st.style.transform = `translate(${panX}px, ${panY}px) scale(${zoom})`;
    const badge = document.getElementById("hudZoomBadge");
    if (badge) {
      if (zoom > 1.01) {
        badge.textContent = `Zoom ${zoom.toFixed(1)}×`;
        badge.classList.remove("hidden");
      } else {
        badge.classList.add("hidden");
      }
    }
    if (!skipCanvasSync && window.DavidCanvas) window.DavidCanvas.syncSize();
  }

  function setZoom(next) {
    zoom = Math.max(1.0, Math.min(4.0, next));
    if (zoom <= 1.01) {
      panX = 0;
      panY = 0;
    }
    applyTransform();
  }

  function checkFreezeFrames(prevT, currT) {
    if (freezeTimer || videoEl().paused) return;
    const drawings = callbacks.getFreezeDrawings();
    for (const d of drawings) {
      const fd = Number(d.freeze_duration || 0);
      if (fd < 0.3 || firedFreezeIds.has(d.id)) continue;
      const dt = Number(d.timestamp || 0);
      if (prevT < dt && currT >= dt && currT - dt < 0.45) {
        firedFreezeIds.add(d.id);
        const v = videoEl();
        v.pause();
        const banner = document.getElementById("freezeBanner");
        if (banner) {
          banner.textContent = `⏸ Standbild-Analyse (${fd.toFixed(1)}s)`;
          banner.classList.remove("hidden");
        }
        freezeTimer = setTimeout(() => {
          freezeTimer = null;
          if (banner) banner.classList.add("hidden");
          v.play().catch(() => {});
        }, fd * 1000);
        break;
      }
    }
  }

  function clearFreeze() {
    if (freezeTimer) {
      clearTimeout(freezeTimer);
      freezeTimer = null;
    }
    const banner = document.getElementById("freezeBanner");
    if (banner) banner.classList.add("hidden");
  }

  function renderFrameState(t, dur) {
    const clock = document.getElementById("clockDisplay");
    if (clock) {
      const matchStr = kickoff > 0 ? ` (${formatClock(Math.max(0, t - kickoff))})` : "";
      clock.textContent = `${formatClock(t)} / ${formatClock(dur)}${matchStr}`;
    }
    callbacks.onTimeUpdate(t, dur);
    if (window.DavidCanvas) window.DavidCanvas.render(t);
    lastRenderedTime = t;
    lastRenderedDur = dur;
    lastRenderedKickoff = kickoff;
  }

  function tick() {
    rafId = null;
    const v = videoEl();
    if (!v) return;
    const t = v.currentTime || 0;
    const dur = v.duration || 0;
    const paused = Boolean(v.paused);

    // Avoid redundant 60-120Hz DOM/canvas writes when paused and unchanged
    const changed =
      Math.abs(t - lastRenderedTime) > 0.001 ||
      Math.abs(dur - lastRenderedDur) > 0.01 ||
      paused !== lastRenderedPaused ||
      kickoff !== lastRenderedKickoff;

    if (!paused) {
      // Loop current clip
      const active = callbacks.getActiveClip();
      if (loopClip && active && t >= active.end_time) {
        v.currentTime = active.start_time;
        firedFreezeIds.clear();
      }

      // Playlist playback
      if (playlistActive && playlistClips.length > 0) {
        const curClip = playlistClips[playlistIdx];
        if (curClip && t >= curClip.end_time) {
          playlistIdx += 1;
          if (playlistIdx >= playlistClips.length) {
            stopPlaylist();
            v.pause();
          } else {
            const next = playlistClips[playlistIdx];
            firedFreezeIds.clear();
            v.currentTime = next.start_time;
            callbacks.onPlaylistSelect(next);
          }
        }
      }

      if (Math.abs(t - lastTime) < 0.8) {
        checkFreezeFrames(lastTime, t);
      }
      lastTime = t;
      renderFrameState(t, dur);
      lastRenderedPaused = paused;
      rafId = requestAnimationFrame(tick);
      return;
    }

    if (changed) {
      lastTime = t;
      renderFrameState(t, dur);
      lastRenderedPaused = paused;
    }
  }

  function ensureTick() {
    if (rafId === null) {
      rafId = requestAnimationFrame(tick);
    }
  }

  function init(cbs) {
    callbacks = { ...callbacks, ...cbs };
    const v = videoEl();
    const vp = viewportEl();

    v.addEventListener("loadedmetadata", () => {
      if (window.DavidCanvas) window.DavidCanvas.syncSize();
      renderFrameState(v.currentTime || 0, v.duration || 0);
      lastRenderedPaused = Boolean(v.paused);
    });
    v.addEventListener("play", () => {
      const btn = document.getElementById("btnPlayPause");
      if (btn) btn.textContent = "⏸ Pause";
      lastRenderedPaused = false;
      callbacks.onPlayStateChange(true);
      ensureTick();
    });
    v.addEventListener("pause", () => {
      const btn = document.getElementById("btnPlayPause");
      if (btn) btn.textContent = "▶ Play";
      lastRenderedPaused = true;
      renderFrameState(v.currentTime || 0, v.duration || 0);
      callbacks.onPlayStateChange(false);
    });
    v.addEventListener("timeupdate", () => {
      if (v.paused) {
        renderFrameState(v.currentTime || 0, v.duration || 0);
      }
    });
    v.addEventListener("seeked", () => {
      firedFreezeIds.clear();
      lastTime = v.currentTime || 0;
      renderFrameState(lastTime, v.duration || 0);
    });
    v.addEventListener("error", () => {
      const missingEl = document.getElementById("videoMissingOverlay");
      const emptyEl = document.getElementById("videoEmptyState");
      if (v.getAttribute("src")) {
        emptyEl?.classList.add("hidden");
        missingEl?.classList.remove("hidden");
        callbacks.onVideoError("Videodatei konnte nicht geladen werden (evtl. verschoben oder Codec nicht unterstützt).");
      }
    });

    // Wheel zoom on viewport
    vp.addEventListener("wheel", (ev) => {
      if (!v.src) return;
      ev.preventDefault();
      const delta = ev.deltaY < 0 ? 0.2 : -0.2;
      setZoom(zoom + delta);
    }, { passive: false });

    // Middle-button or Alt+drag panning when zoomed
    let panning = false;
    let startX = 0;
    let startY = 0;
    vp.addEventListener("pointerdown", (ev) => {
      if ((ev.button === 1 || ev.altKey) && zoom > 1.01) {
        panning = true;
        startX = ev.clientX - panX;
        startY = ev.clientY - panY;
        ev.preventDefault();
      }
    });
    window.addEventListener("pointermove", (ev) => {
      if (!panning) return;
      panX = ev.clientX - startX;
      panY = ev.clientY - startY;
      applyTransform(true);
    });
    window.addEventListener("pointerup", () => { panning = false; });
    window.addEventListener("pointercancel", () => { panning = false; });

    window.addEventListener("resize", () => {
      if (window.DavidCanvas) window.DavidCanvas.syncSize();
    });

    ensureTick();
  }

  function loadVideo(video) {
    clearFreeze();
    stopPlaylist();
    loopClip = false;
    lastRenderedTime = -1;
    lastRenderedDur = -1;
    lastRenderedPaused = null;
    document.getElementById("btnLoop")?.classList.remove("active");
    firedFreezeIds.clear();
    const v = videoEl();
    const empty = document.getElementById("videoEmptyState");
    const missing = document.getElementById("videoMissingOverlay");
    if (!video) {
      v.removeAttribute("src");
      v.load();
      empty?.classList.remove("hidden");
      missing?.classList.add("hidden");
      return;
    }
    fps = Number(video.fps || 25);
    kickoff = Number(video.kickoff_h1 || 0);
    empty?.classList.add("hidden");
    if (video.availability_state === "stats_only" || video.file_exists === false) {
      v.removeAttribute("src");
      v.load();
      const isStatsOnly = video.availability_state === "stats_only";
      const titleEl = document.getElementById("videoMissingTitle");
      const descEl = document.getElementById("videoMissingDesc");
      const pathText = document.getElementById("videoMissingPath");
      const iconEl = document.getElementById("videoMissingIcon");
      if (iconEl) iconEl.textContent = isStatsOnly ? "📊" : "🔌";
      if (titleEl) {
        titleEl.textContent = isStatsOnly
          ? "Nur Statistik-Modus (Rohvideo entfernt)"
          : "Video gerade offline oder verschoben";
      }
      if (descEl) {
        descEl.textContent = isStatsOnly
          ? "Die große Rohvideodatei wurde zum Platzsparen freigegeben. Alle Clips, Wurfbilder, Notizen und Saison-Statistiken bleiben 100 % erhalten!"
          : "Falls das Video auf einer externen Festplatte oder in Google Drive liegt: einfach anschließen/verbinden und erneut prüfen. Deine Analysedaten bleiben sicher gespeichert!";
      }
      if (pathText) pathText.textContent = video.file_path || video.archive_path || "(Kein Dateipfad hinterlegt)";
      missing?.classList.remove("hidden");
      setZoom(1.0);
      return;
    }
    missing?.classList.add("hidden");
    v.src = video.stream_url;
    v.load();
    setZoom(1.0);
  }

  function togglePlay() {
    clearFreeze();
    const v = videoEl();
    if (!v.src) return;
    if (v.paused) v.play().catch(() => {});
    else v.pause();
  }

  function stepFrames(deltaFrames) {
    clearFreeze();
    const v = videoEl();
    if (!v.src) return;
    v.pause();
    const dt = (1 / Math.max(1, fps)) * deltaFrames;
    const maxD = Number.isFinite(v.duration) && v.duration > 0 ? v.duration : Math.max(0, (v.currentTime || 0) + 10);
    v.currentTime = Math.max(0, Math.min(maxD, (v.currentTime || 0) + dt));
  }

  function seek(t) {
    clearFreeze();
    const v = videoEl();
    if (!v.src) return;
    const target = Math.max(0, Number(t) || 0);
    const maxD = Number.isFinite(v.duration) && v.duration > 0 ? v.duration : target;
    v.currentTime = Math.min(maxD, target);
  }

  function setSpeed(rate) {
    videoEl().playbackRate = Number(rate) || 1.0;
    const sel = document.getElementById("speedSelect");
    if (sel) sel.value = String(rate);
  }

  function toggleLoop() {
    loopClip = !loopClip;
    document.getElementById("btnLoop")?.classList.toggle("active", loopClip);
    return loopClip;
  }

  function startPlaylist(clips) {
    if (!clips || clips.length === 0) return false;
    playlistClips = [...clips];
    playlistIdx = 0;
    playlistActive = true;
    document.getElementById("btnPlaylist")?.classList.add("active");
    const first = playlistClips[0];
    seek(first.start_time);
    callbacks.onPlaylistSelect(first);
    videoEl().play().catch(() => {});
    return true;
  }

  function stopPlaylist() {
    playlistActive = false;
    document.getElementById("btnPlaylist")?.classList.remove("active");
  }

  function getViewportCropRect() {
    if (zoom <= 1.02) return null;
    const v = videoEl();
    const vp = viewportEl();
    if (!v || !vp || !v.src) return null;
    const vRect = v.getBoundingClientRect();
    const vpRect = vp.getBoundingClientRect();
    if (vRect.width < 10 || vRect.height < 10) return null;
    const left = Math.max(vRect.left, vpRect.left);
    const top = Math.max(vRect.top, vpRect.top);
    const right = Math.min(vRect.right, vpRect.right);
    const bottom = Math.min(vRect.bottom, vpRect.bottom);
    if (right - left < 10 || bottom - top < 10) return null;
    const x = Math.max(0, Math.min(0.92, (left - vRect.left) / vRect.width));
    const y = Math.max(0, Math.min(0.92, (top - vRect.top) / vRect.height));
    const w = Math.max(0.08, Math.min(1 - x, (right - left) / vRect.width));
    const h = Math.max(0.08, Math.min(1 - y, (bottom - top) / vRect.height));
    return {
      x: Number(x.toFixed(4)),
      y: Number(y.toFixed(4)),
      w: Number(w.toFixed(4)),
      h: Number(h.toFixed(4)),
    };
  }

  return {
    init,
    loadVideo,
    togglePlay,
    stepFrames,
    seek,
    setSpeed,
    setZoom,
    getZoom: () => zoom,
    getViewportCropRect,
    setKickoff: (sec) => {
      kickoff = Number(sec || 0);
      const v = videoEl();
      if (v) renderFrameState(v.currentTime || 0, v.duration || 0);
    },
    getCurrentTime: () => videoEl()?.currentTime || 0,
    getDuration: () => videoEl()?.duration || 0,
    toggleLoop,
    resetLoop: () => {
      loopClip = false;
      document.getElementById("btnLoop")?.classList.remove("active");
    },
    startPlaylist,
    stopPlaylist,
    isPlaylistActive: () => playlistActive,
    formatClock,
  };
})();
