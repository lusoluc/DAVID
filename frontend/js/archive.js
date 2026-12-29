/* Foolproof Video Archive & Storage Manager (window.DavidArchive) */
window.DavidArchive = (() => {
  let ctx = {
    getState: () => ({}),
    onOpenVideo: async () => {},
    onDataChanged: async () => {},
    onJobStarted: () => {},
    toast: () => {},
  };

  let videos = [];
  let labels = [];
  let archiveDir = "";
  let filterLabel = "";
  let filterStatus = "";
  let searchQuery = "";
  let activeCompressVideoId = null;
  let initialized = false;

  function esc(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function _t(key, fallback) {
    const fn = window.DavidI18n?.t;
    if (typeof fn === "function") {
      const val = fn(key);
      if (val && val !== key) return val;
    }
    return fallback;
  }

  function _tr(deText, enText, ptPtText, ptBrText) {
    const lang = window.DavidI18n?.getLang?.() || "de";
    if (lang === "en") return enText;
    if (lang === "pt-PT") return ptPtText;
    if (lang === "pt-BR") return ptBrText;
    return deText;
  }

  function formatSize(bytes) {
    const b = Number(bytes || 0);
    if (b <= 0) return "—";
    if (b >= 1024 * 1024 * 1024) {
      const gb = b / (1024 * 1024 * 1024);
      const s = window.DavidI18n?.formatNumber ? window.DavidI18n.formatNumber(gb, 2) : gb.toFixed(2).replace(".", ",");
      return `${s} GB`;
    }
    return `${(b / (1024 * 1024)).toFixed(0)} MB`;
  }

  function statusInfo(v) {
    const st = v.availability_state || (v.file_exists === false ? "offline" : "local");
    if (st === "stats_only") {
      return {
        cls: "stats", icon: "📊",
        label: _tr("Nur Statistik", "Stats only", "Só estatísticas", "Só estatísticas"),
        hint: _tr("Rohvideo freigegeben – alle Zahlen & Trends bleiben erhalten.", "Raw video released — all stats & trends remain saved.", "Vídeo original libertado — todos os números e tendências ficam guardados.", "Vídeo bruto liberado — todos os números e tendências continuam salvos."),
      };
    }
    if (st === "offline") {
      return {
        cls: "offline", icon: "🔌",
        label: "Offline",
        hint: _tr("Platte/Cloud nicht verbunden oder Datei verschoben.", "Drive/cloud not connected or file moved.", "Disco/cloud desligado ou ficheiro movido.", "HD/nuvem desconectada ou arquivo movido."),
      };
    }
    if (st === "archived") {
      return {
        cls: "archived", icon: "☁️",
        label: _tr("Im Archiv", "Archived", "No arquivo", "No arquivo"),
        hint: _tr("Spulen kann langsamer sein – bei Bedarf lokal laden.", "Scrubbing may be slower — load locally if needed.", "Avançar pode ser mais lento — carregue localmente se necessário.", "Avançar pode ser mais lento — carregue localmente se necessário."),
      };
    }
    return {
      cls: "local", icon: "🟢",
      label: _tr("Lokal bereit", "Ready locally", "Pronto localmente", "Pronto localmente"),
      hint: _tr("Schnell & flüssig für Schnitt, Zeitlupe und Analyse.", "Fast & smooth for clipping, slow-mo and analysis.", "Rápido e fluido para corte, câmara lenta e análise.", "Rápido e fluido para cortes, câmera lenta e análise."),
    };
  }

  function labelColor(name) {
    const found = labels.find((l) => l.name.toLowerCase() === String(name || "").toLowerCase());
    return found ? found.color : "#3b82f6";
  }

  function renderStorageSummary() {
    const el = document.getElementById("archiveStorageSummary");
    if (!el) return;
    let localBytes = 0;
    let localCnt = 0;
    let archCnt = 0;
    let offCnt = 0;
    let statsCnt = 0;
    for (const v of videos) {
      const st = v.availability_state || "local";
      if (st === "local") {
        localCnt += 1;
        localBytes += Number(v.file_size_bytes || 0);
      } else if (st === "archived") archCnt += 1;
      else if (st === "offline") offCnt += 1;
      else if (st === "stats_only") statsCnt += 1;
    }
    el.innerHTML = `
      <span class="badge green">🟢 ${localCnt} ${_tr("lokal", "local", "local", "local")} (${esc(formatSize(localBytes))})</span>
      <span class="badge blue">☁️ ${archCnt} ${_t("topbar.archive", "Archiv")}</span>
      ${offCnt > 0 ? `<span class="badge amber">🔌 ${offCnt} offline</span>` : ""}
      ${statsCnt > 0 ? `<span class="badge">📊 ${statsCnt} ${_tr("nur Statistik", "stats only", "só estatísticas", "só estatísticas")}</span>` : ""}
    `;
    const reconnectBtn = document.getElementById("btnReconnectArchive");
    if (reconnectBtn) reconnectBtn.classList.toggle("hidden", offCnt === 0);
  }

  function getStorageSettings() {
    const s = ctx.getState?.()?.settings || window.DavidSettings?.getCachedSettings?.() || {};
    const st = s?.storage || {};
    const preset = String(st.compress_preset || st.compression_preset || "720p_crf26");
    let targetHeight = Number(st.compress_target_height || 0);
    let crf = Number(st.compress_crf || 0);
    if (!targetHeight || !crf) {
      if (preset === "1080p_crf24") { targetHeight = 1080; crf = 24; }
      else if (preset === "720p_crf28") { targetHeight = 720; crf = 28; }
      else { targetHeight = 720; crf = 26; }
    }
    return {
      archive_dir: st.archive_dir || archiveDir || "",
      target_height: targetHeight,
      crf,
      replace_original: Boolean(st.compress_replace_original),
      preset_label: targetHeight === 1080 ? "1080p" : (crf >= 28 ? "720p Extra-Klein" : "720p Standard"),
    };
  }

  function renderLabelFilter() {
    const box = document.getElementById("archiveLabelFilter");
    if (!box) return;
    const allChip = `<button type="button" class="label-chip ${filterLabel === "" ? "active" : ""}" data-arch-lbl="">${esc(_t("common.all", "Alle"))} (${videos.length})</button>`;
    const chips = labels
      .map((l) => {
        const cnt = videos.filter((v) => (v.labels || []).some((x) => x.toLowerCase() === l.name.toLowerCase())).length;
        const active = filterLabel.toLowerCase() === l.name.toLowerCase();
        return `<button type="button" class="label-chip ${active ? "active" : ""}" style="--lbl-color:${esc(l.color)}" data-arch-lbl="${esc(l.name)}">
          <span class="label-dot"></span>${esc(l.name)} <span class="muted">(${cnt})</span>
        </button>`;
      })
      .join("");
    box.innerHTML = allChip + chips;
    box.querySelectorAll("[data-arch-lbl]").forEach((btn) => {
      btn.addEventListener("click", () => {
        filterLabel = btn.dataset.archLbl;
        renderLabelFilter();
        renderVideosList();
      });
    });
  }

  function getFilteredVideos() {
    const q = searchQuery.trim().toLowerCase();
    return videos.filter((v) => {
      if (filterLabel && !(v.labels || []).some((x) => x.toLowerCase() === filterLabel.toLowerCase())) {
        return false;
      }
      if (filterStatus && (v.availability_state || "local") !== filterStatus) {
        return false;
      }
      if (q) {
        const hay = `${v.title || ""} ${v.opponent || ""} ${v.team_name || ""} ${(v.labels || []).join(" ")}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }

  function renderVideosList() {
    const listEl = document.getElementById("archiveVideosList");
    if (!listEl) return;
    const filtered = getFilteredVideos();
    if (filtered.length === 0) {
      listEl.innerHTML = `<div class="season-empty" style="padding:20px">Keine Videos für diesen Filter gefunden.</div>`;
      return;
    }

    listEl.innerHTML = filtered
      .map((v) => {
        const si = statusInfo(v);
        const dur = window.DavidPlayer ? window.DavidPlayer.formatClock(v.duration || 0) : "";
        const meta = [
          dur,
          `${v.width || 0}×${v.height || 0}`,
          formatSize(v.file_size_bytes),
          `${v.clip_count || 0} Clips`,
        ];
        if (v.match_date) meta.push(v.match_date);
        if (v.opponent) meta.push(`vs. ${v.opponent}`);

        const lblChips = labels
          .map((l) => {
            const has = (v.labels || []).some((x) => x.toLowerCase() === l.name.toLowerCase());
            return `<button type="button" class="arch-lbl-toggle ${has ? "active" : ""}" style="--lbl-color:${esc(l.color)}" data-toggle-vid="${v.id}" data-toggle-lbl="${esc(l.name)}" title="Label ${esc(l.name)} ${has ? "entfernen" : "setzen"}">
              ${has ? "✓ " : "+ "}${esc(l.name)}
            </button>`;
          })
          .join("");

        const cfg = getStorageSettings();
        const canCompress = v.file_exists && si.cls !== "stats";
        const canArchive = v.file_exists && si.cls === "local";
        const canFetchLocal = v.file_exists && si.cls === "archived";
        const canRelease = si.cls !== "stats";

        return `
          <div class="archive-video-card status-${si.cls}">
            <img class="archive-thumb" src="${esc(v.thumbnail_url)}" onerror="this.style.visibility='hidden'" alt="">
            <div class="archive-video-body">
              <div class="row" style="gap:8px;flex-wrap:wrap;justify-content:space-between">
                <div class="row" style="gap:6px;flex-wrap:wrap;min-width:0">
                  <strong style="font-size:13.5px">${esc(v.title)}</strong>
                  <span class="archive-status-pill ${si.cls}" title="${esc(si.hint)}">${si.icon} ${si.label}</span>
                  ${v.team_name ? `<span class="chip">${esc(v.team_name)}</span>` : ""}
                </div>
                <div class="small muted mono">${esc(meta.join(" • "))}</div>
              </div>
              <div class="small muted" style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap" title="${esc(v.file_path || "")}">
                ${esc(si.hint)}
              </div>
              <div class="row-wrap" style="gap:4px;margin-top:2px">${lblChips}</div>
              <div class="row-wrap" style="gap:6px;margin-top:6px">
                <button type="button" class="primary sm" data-arch-open="${v.id}">▶ Öffnen</button>
                ${canCompress ? `<button type="button" class="sm" data-arch-compress-oneclick="${v.id}" title="1-Klick Komprimierung (${esc(cfg.preset_label)}, CRF ${cfg.crf})">📦 Platz sparen <span class="muted small">(${esc(cfg.preset_label)})</span></button>` : ""}
                ${canArchive ? `<button type="button" class="sm" data-arch-move="${v.id}" title="In deinen Archiv-/Cloud-Ordner verschieben">☁️ Ins Archiv</button>` : ""}
                ${canFetchLocal ? `<button type="button" class="sm" data-arch-fetch="${v.id}" title="Für flüssiges Schneiden lokal kopieren">📥 Lokal laden</button>` : ""}
                ${canRelease ? `<button type="button" class="ghost sm" data-arch-release="${v.id}" title="Speicher freigeben, Saison-Statistik bleibt 100 % erhalten">📊 Nur Statistik</button>` : ""}
              </div>
            </div>
          </div>
        `;
      })
      .join("");

    // Bind card actions
    listEl.querySelectorAll("[data-arch-open]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const v = videos.find((x) => x.id === Number(btn.dataset.archOpen));
        if (!v) return;
        close();
        await ctx.onOpenVideo(v);
      });
    });

    listEl.querySelectorAll("[data-toggle-vid]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const vid = Number(btn.dataset.toggleVid);
        const lblName = btn.dataset.toggleLbl;
        const v = videos.find((x) => x.id === vid);
        if (!v) return;
        const cur = Array.isArray(v.labels) ? [...v.labels] : [];
        const idx = cur.findIndex((x) => x.toLowerCase() === lblName.toLowerCase());
        if (idx >= 0) cur.splice(idx, 1);
        else cur.push(lblName);
        try {
          const updated = await window.DavidAPI.updateVideo(vid, { labels: cur });
          const vi = videos.findIndex((x) => x.id === vid);
          if (vi >= 0) videos[vi] = updated;
          renderLabelFilter();
          renderVideosList();
          await ctx.onDataChanged();
        } catch (err) {
          ctx.toast(err.message || "Label konnte nicht gespeichert werden.", "error");
        }
      });
    });

    listEl.querySelectorAll("[data-arch-compress-oneclick]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const vid = Number(btn.dataset.archCompressOneclick);
        const cfg = getStorageSettings();
        const run = async () => {
          const cpuProf = ctx.getState?.()?.settings?.ai?.cpu_profile || "balanced";
          await window.DavidAPI.compressVideo(vid, {
            target_height: cfg.target_height,
            crf: cfg.crf,
            replace_original: cfg.replace_original,
            cpu_profile: cpuProf,
          });
          ctx.onJobStarted?.();
          ctx.toast(`Komprimierung (${cfg.preset_label}) gestartet! Fortschritt oben rechts.`, "success");
        };
        try {
          if (window.DavidGuard?.runLocked) {
            await window.DavidGuard.runLocked(`compress_${vid}`, run, { btn });
          } else {
            btn.disabled = true;
            await run();
            btn.disabled = false;
          }
        } catch (err) {
          ctx.toast(err.message || "Komprimierung fehlgeschlagen.", "error");
        }
      });
    });

    listEl.querySelectorAll("[data-arch-move]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const vid = Number(btn.dataset.archMove);
        const dirVal = getStorageSettings().archive_dir;
        if (!dirVal) {
          ctx.toast("Bitte lege zuerst unter „⚙ Ordner & Qualität“ deinen Archiv-Ordner fest.", "error");
          document.getElementById("btnArchiveOpenSettings")?.click();
          return;
        }
        if (!window.confirm(`Dieses Video wirklich in folgenden Archiv-Ordner verschieben?\n\n${dirVal}\n\n(Wird erst nach Größenprüfung vom PC entfernt.)`)) return;
        btn.disabled = true;
        try {
          await window.DavidAPI.archiveVideo(vid, { archive_dir: dirVal });
          ctx.toast("Video sicher ins Archiv verschoben!", "success");
          await refresh();
          await ctx.onDataChanged();
        } catch (err) {
          ctx.toast(err.message || "Archivieren fehlgeschlagen.", "error");
          btn.disabled = false;
        }
      });
    });

    listEl.querySelectorAll("[data-arch-fetch]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const vid = Number(btn.dataset.archFetch);
        btn.disabled = true;
        try {
          await window.DavidAPI.fetchVideoLocal(vid);
          ctx.toast("Video lokal geladen – jetzt butterweich schneiden!", "success");
          await refresh();
          await ctx.onDataChanged();
        } catch (err) {
          ctx.toast(err.message || "Lokales Laden fehlgeschlagen.", "error");
          btn.disabled = false;
        }
      });
    });

    listEl.querySelectorAll("[data-arch-release]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const vid = Number(btn.dataset.archRelease);
        const v = videos.find((x) => x.id === vid);
        if (!v) return;
        const hasArchiveCopy = v.archive_path && v.archive_path !== v.file_path;
        const msg = hasArchiveCopy
          ? "Lokale Kopie entfernen und wieder auf die Archiv-Datei zurückschalten?\n\nDeine Clips, Notizen & Statistiken bleiben 100 % erhalten."
          : "Möchtest du die lokale Videodatei löschen, um Speicherplatz zu sparen?\n\nWICHTIG: Danach ist das Video nicht mehr abspielbar, aber ALLE Clips-Daten, Wurfbilder, Trends & Saison-Statistiken bleiben dauerhaft erhalten!\n\n(Abbrechen = nur als 'Nur Statistik' markieren, Datei nicht löschen)";
        const confirmedDelete = window.confirm(msg);
        btn.disabled = true;
        try {
          await window.DavidAPI.releaseVideoLocal(vid, { delete_file: confirmedDelete });
          ctx.toast(
            confirmedDelete
              ? "Speicher freigegeben – alle Statistiken bleiben erhalten!"
              : "Als 'Nur Statistik' markiert (Datei unverändert).",
            "success"
          );
          await refresh();
          await ctx.onDataChanged();
        } catch (err) {
          ctx.toast(err.message || "Aktion fehlgeschlagen.", "error");
          btn.disabled = false;
        }
      });
    });
  }

  async function refresh() {
    try {
      const [vList, lList, prefs] = await Promise.all([
        window.DavidAPI.listVideos(),
        window.DavidAPI.listVideoLabels(),
        window.DavidAPI.getPreferences().catch(() => ({})),
      ]);
      videos = Array.isArray(vList) ? vList : [];
      labels = Array.isArray(lList) ? lList : [];
      archiveDir = prefs?.archive_dir || archiveDir || "";
      renderStorageSummary();
      renderLabelFilter();
      renderVideosList();
    } catch (err) {
      ctx.toast(err.message || "Archiv konnte nicht geladen werden.", "error");
    }
  }

  function bindOnce() {
    if (initialized) return;
    initialized = true;

    document.getElementById("btnReconnectArchive")?.addEventListener("click", async () => {
      const val = getStorageSettings().archive_dir;
      if (!val) {
        ctx.toast("Bitte lege zuerst unter „⚙ Ordner & Qualität“ deinen Archiv-Ordner fest.", "error");
        document.getElementById("btnArchiveOpenSettings")?.click();
        return;
      }
      const btn = document.getElementById("btnReconnectArchive");
      if (btn) btn.disabled = true;
      try {
        const res = await window.DavidAPI.reconnectArchiveFolder({ archive_dir: val });
        ctx.toast(
          res.reconnected_count > 0
            ? `${res.reconnected_count} Offline-Video(s) automatisch wiederverknüpft!`
            : "Keine passenden Offline-Videos im Ordner gefunden.",
          res.reconnected_count > 0 ? "success" : ""
        );
        await refresh();
        await ctx.onDataChanged();
      } catch (err) {
        ctx.toast(err.message || "Wiederverbinden fehlgeschlagen.", "error");
      } finally {
        if (btn) btn.disabled = false;
      }
    });

    document.getElementById("archiveStatusFilter")?.addEventListener("change", (ev) => {
      filterStatus = ev.target.value || "";
      renderVideosList();
    });
    document.getElementById("archiveSearchInput")?.addEventListener("input", (ev) => {
      searchQuery = ev.target.value || "";
      renderVideosList();
    });
  }

  function init(opts) {
    ctx = { ...ctx, ...opts };
    bindOnce();
  }

  async function open(opts = {}) {
    if (opts.filterStatus !== undefined) {
      filterStatus = opts.filterStatus;
      const sel = document.getElementById("archiveStatusFilter");
      if (sel) sel.value = filterStatus;
    }
    document.getElementById("archiveModal")?.classList.remove("hidden");
    await refresh();
  }

  function close() {
    document.getElementById("archiveModal")?.classList.add("hidden");
  }

  function refreshLang() {
    const m = document.getElementById("archiveModal");
    if (!m || m.classList.contains("hidden")) return;
    renderStorageSummary();
    renderLabelFilter();
    renderVideosList();
  }

  return { init, open, close, refresh, refreshLang };
})();
