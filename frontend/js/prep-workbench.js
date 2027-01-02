/* Säule 2: Multi-Video Overnight Preparation Workbench + Interactive „Wer-ist-wer?“ Kit-Picker Studio */
window.DavidPrepWorkbench = (() => {
  // draft: { video, scope, targetJerseys, teamId, isNeutralScouting, homeClub, homeLevel, club, level, matchDate, inlineNewTeamOpen, preview, previewLoading, kitProfiles }
  // kitProfiles: { own: [...], opponent: [...], gk: [...], referee: [...], bottom_cut_y: 1.0 }
  let draftItems = [];
  let queueStatus = null;
  let pollTimer = null;
  let onQueueUpdated = () => {};
  let onTeamsChanged = async () => {};
  let toast = () => {};
  let getState = () => ({});

  // Multi-club & international league archive state (DE RL Nord + PT FAP Youth)
  let teamsCache = [];
  let clubDirectory = { countries: [], leagues: [], items: [], unique_clubs: [] };
  let activeCountryFilter = null; // null -> auto from UI lang ("DE" | "PT" | "all")
  let activeLeagueFilter = "all";
  let leagueSearchQuery = "";
  let leagueAssignTarget = "opponent"; // "opponent" | "home" | "new_team"
  let activeDraftForArchive = 0;

  // Active Kit-Picker Studio state
  let kpDraftIdx = -1;
  let kpActiveRole = "own"; // "own" | "gk" | "opponent" | "opp_gk" | "referee"
  let kpPendingMisclick = null; // { player, role, sceneIdx, sampleKey?, source? }
  let kpLoading = false;
  let kpPopoverPlayerId = null;
  let kpPipetteMode = false;
  let kpPipetteCanvas = null;
  let kpPipetteCanvasUrl = "";

  const PIPETTE_PRIORITY = ["own", "opponent", "gk", "opp_gk", "referee"];
  const ROLE_KEYS = ["own", "gk", "opponent", "opp_gk", "referee"];
  const ROLE_DEFS = [
    { key: "own", icon: "🏠", labelKey: "kit_picker.role_own", fallback: "Eigenes Team", required: true, color: "#22c55e" },
    { key: "gk", icon: "🧤", labelKey: "kit_picker.role_gk_own", fallback: "TW (Mein Team)", required: false, color: "#3b82f6" },
    { key: "opponent", icon: "🎯", labelKey: "kit_picker.role_opp", fallback: "Gegner", required: true, color: "#ef4444" },
    { key: "opp_gk", icon: "🧤", labelKey: "kit_picker.role_gk_opp", fallback: "TW (Gegner)", required: false, color: "#a855f7" },
    { key: "referee", icon: "🦓", labelKey: "kit_picker.role_ref", fallback: "Schiedsrichter", required: false, color: "#eab308" },
  ];

  function _t(key, fallback) {
    const fn = window.DavidI18n?.t;
    if (typeof fn === "function") {
      const val = fn(key);
      if (val && val !== key) return val;
    }
    return fallback;
  }

  function esc(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function fmtClock(sec) {
    const s = Math.max(0, Math.floor(Number(sec || 0)));
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
  }

  function emptyKitProfiles() {
    return {
      own: [],
      gk: [],
      opponent: [],
      opp_gk: [],
      referee: [],
      non_player: [],
      ignored_zones: [],
      excluded_keys: [],
      bottom_cut_y: 1.0,
    };
  }

  function ensureKitProfiles(d) {
    if (!d.kitProfiles || typeof d.kitProfiles !== "object") {
      d.kitProfiles = emptyKitProfiles();
    }
    [...ROLE_KEYS, "non_player", "ignored_zones", "excluded_keys"].forEach((k) => {
      if (!Array.isArray(d.kitProfiles[k])) d.kitProfiles[k] = [];
    });
    if (typeof d.kitProfiles.bottom_cut_y !== "number") d.kitProfiles.bottom_cut_y = 1.0;
    return d.kitProfiles;
  }

  function makeSampleKey(sceneIdx, playerId) {
    return `${Number(sceneIdx || 0)}:${Number(playerId || 0)}`;
  }

  function findSampleRoleByKey(kp, sampleKey) {
    if (!kp || !sampleKey) return "";
    for (const r of ROLE_KEYS) {
      if ((kp[r] || []).some((s) => s && s.sample_key === sampleKey)) return r;
    }
    return "";
  }

  function closeBoxPopover() {
    kpPopoverPlayerId = null;
    document.getElementById("kitBoxPopover")?.classList.add("hidden");
    document.querySelectorAll(".kit-player-box.is-popover-open").forEach((el) => el.classList.remove("is-popover-open"));
  }

  function rgbToHex(r, g, b) {
    const clamp = (v) => Math.max(0, Math.min(255, Math.round(Number(v) || 0)));
    return (
      "#" +
      [clamp(r), clamp(g), clamp(b)]
        .map((c) => c.toString(16).padStart(2, "0"))
        .join("")
    );
  }

  // Standard D65 sRGB -> XYZ -> CIE L*a*b* matching backend/analyzer.py _bgr_to_lab_vec (L*:0..100, a*/b*:-128..127)
  function rgbToLab(r, g, b) {
    const toLin = (c) => {
      const s = Math.max(0, Math.min(255, Number(c) || 0)) / 255.0;
      return s <= 0.04045 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
    };
    const rl = toLin(r);
    const gl = toLin(g);
    const bl = toLin(b);
    const x = (rl * 0.4124564 + gl * 0.3575761 + bl * 0.1804375) / 0.95047;
    const y = (rl * 0.2126729 + gl * 0.7151522 + bl * 0.0721750) / 1.0;
    const z = (rl * 0.0193339 + gl * 0.1191920 + bl * 0.9503041) / 1.08883;
    const f = (t) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16.0 / 116.0);
    const fx = f(x);
    const fy = f(y);
    const fz = f(z);
    return [
      Math.round((116.0 * fy - 16.0) * 100) / 100,
      Math.round((500.0 * (fx - fy)) * 100) / 100,
      Math.round((200.0 * (fy - fz)) * 100) / 100,
    ];
  }

  function getMissingRoles(kp) {
    return PIPETTE_PRIORITY.filter((r) => !(kp?.[r]?.length > 0));
  }

  function areAllRolesFilled(kp) {
    return getMissingRoles(kp).length === 0;
  }

  function setPipetteMode(enabled) {
    const d = draftItems[kpDraftIdx];
    if (enabled && d) {
      const kp = ensureKitProfiles(d);
      if (areAllRolesFilled(kp)) {
        kpPipetteMode = false;
        renderKitPicker();
        return;
      }
      if ((kp[kpActiveRole] || []).length > 0) {
        kpActiveRole = getMissingRoles(kp)[0];
      }
      closeBoxPopover();
      kpPendingMisclick = null;
      document.getElementById("kitMisclickBanner")?.classList.add("hidden");
      kpPipetteMode = true;
    } else {
      kpPipetteMode = false;
    }
    renderKitPicker();
  }

  function medianNum(arr) {
    if (!arr.length) return 128;
    const sorted = arr.slice().sort((a, b) => a - b);
    const mid = sorted.length >> 1;
    return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
  }

  function spawnPipettePing(nx, ny, roleColor) {
    const stage = document.getElementById("kitStageWrap");
    if (!stage) return;
    const dot = document.createElement("div");
    dot.className = "kit-pipette-ping";
    dot.style.left = `${(nx * 100).toFixed(2)}%`;
    dot.style.top = `${(ny * 100).toFixed(2)}%`;
    if (roleColor) dot.style.setProperty("--role-col", roleColor);
    stage.appendChild(dot);
    setTimeout(() => dot.remove(), 900);
  }

  function samplePipetteAtEvent(ev) {
    const d = draftItems[kpDraftIdx];
    const imgEl = document.getElementById("kitStageImg");
    if (!d || !imgEl || !kpPipetteMode) return;
    if (!imgEl.complete || !imgEl.naturalWidth || !imgEl.naturalHeight) return;

    const kp = ensureKitProfiles(d);
    const rect = imgEl.getBoundingClientRect();
    if (!rect.width || !rect.height) return;

    const nx = (ev.clientX - rect.left) / rect.width;
    const ny = (ev.clientY - rect.top) / rect.height;
    const cutY = Number(kp.bottom_cut_y ?? 1.0);

    // Guardrail: reject ceiling lights, extreme edges, or spectator cut zone
    if (ny < 0.08 || ny > cutY || nx < 0.01 || nx > 0.99) {
      toast(
        _t(
          "kit_picker.pipette_edge_warn",
          "⚠ Zu nah am Bildrand oder Zuschauerbereich – bitte direkt auf die Trikot-Mitte eines Spielers auf dem Feld tippen."
        ),
        "error"
      );
      return;
    }

    const srcUrl = imgEl.currentSrc || imgEl.src || "";
    if (!kpPipetteCanvas || kpPipetteCanvasUrl !== srcUrl || kpPipetteCanvas.width !== imgEl.naturalWidth || kpPipetteCanvas.height !== imgEl.naturalHeight) {
      kpPipetteCanvas = document.createElement("canvas");
      kpPipetteCanvas.width = imgEl.naturalWidth;
      kpPipetteCanvas.height = imgEl.naturalHeight;
      const ctx = kpPipetteCanvas.getContext("2d", { willReadFrequently: true });
      if (!ctx) return;
      ctx.drawImage(imgEl, 0, 0);
      kpPipetteCanvasUrl = srcUrl;
    }

    const ctx = kpPipetteCanvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) return;

    const px = Math.max(0, Math.min(imgEl.naturalWidth - 1, Math.round(nx * imgEl.naturalWidth)));
    const py = Math.max(0, Math.min(imgEl.naturalHeight - 1, Math.round(ny * imgEl.naturalHeight)));
    const radius = 5;
    const sx = Math.max(0, px - radius);
    const sy = Math.max(0, py - radius);
    const sw = Math.min(imgEl.naturalWidth - sx, radius * 2 + 1);
    const sh = Math.min(imgEl.naturalHeight - sy, radius * 2 + 1);

    let data;
    try {
      data = ctx.getImageData(sx, sy, sw, sh).data;
    } catch (_err) {
      toast(_t("kit_picker.pipette_edge_warn", "⚠ Pixel konnten nicht gelesen werden – bitte ein anderes Bild wählen."), "error");
      return;
    }

    const rs = [];
    const gs = [];
    const bs = [];
    for (let i = 0; i < data.length; i += 4) {
      if (data[i + 3] < 128) continue;
      rs.push(data[i]);
      gs.push(data[i + 1]);
      bs.push(data[i + 2]);
    }
    const mr = Math.round(medianNum(rs));
    const mg = Math.round(medianNum(gs));
    const mb = Math.round(medianNum(bs));
    const jHex = rgbToHex(mr, mg, mb);
    const jLab = rgbToLab(mr, mg, mb);

    // Build 72x72 zoomed jersey patch thumbnail with subtle crosshair ring
    let cropB64 = "";
    try {
      const cropCanvas = document.createElement("canvas");
      cropCanvas.width = 72;
      cropCanvas.height = 72;
      const cctx = cropCanvas.getContext("2d");
      if (cctx) {
        const halfCrop = 26;
        const cx = Math.max(0, Math.min(imgEl.naturalWidth - halfCrop * 2, px - halfCrop));
        const cy = Math.max(0, Math.min(imgEl.naturalHeight - halfCrop * 2, py - halfCrop));
        const cw = Math.min(halfCrop * 2, imgEl.naturalWidth);
        const ch = Math.min(halfCrop * 2, imgEl.naturalHeight);
        cctx.drawImage(kpPipetteCanvas, cx, cy, cw, ch, 0, 0, 72, 72);
        cctx.strokeStyle = "rgba(0,0,0,0.7)";
        cctx.lineWidth = 3;
        cctx.beginPath();
        cctx.arc(36, 36, 9, 0, Math.PI * 2);
        cctx.stroke();
        cctx.strokeStyle = "#ffffff";
        cctx.lineWidth = 1.5;
        cctx.beginPath();
        cctx.arc(36, 36, 9, 0, Math.PI * 2);
        cctx.stroke();
        cropB64 = cropCanvas.toDataURL("image/jpeg", 0.85);
      }
    } catch (_e) {}

    const activeDef = ROLE_DEFS.find((r) => r.key === kpActiveRole);
    spawnPipettePing(nx, ny, activeDef?.color || "#38bdf8");

    const curScene = Number(d.preview?.scene_index ?? 0);
    const sampleKey = `pipette:${curScene}:${Math.round(nx * 100)}:${Math.round(ny * 100)}`;
    const synthPlayer = {
      id: -1,
      jersey_hex: jHex,
      shorts_hex: jHex,
      jersey_lab: jLab,
      shorts_lab: jLab,
      shorts_valid: false,
      crop_b64: cropB64,
    };
    addSampleToRole(synthPlayer, kpActiveRole, {
      sceneIdx: curScene,
      sampleKey,
      source: "pipette",
    });
  }

  // Exact same perceptual CIELAB delta-E formula as backend/analyzer.py for live preview!
  function labDist(l1, l2) {
    if (!Array.isArray(l1) || !Array.isArray(l2) || l1.length < 3 || l2.length < 3) return 999;
    const dl = Number(l1[0]) - Number(l2[0]);
    const da = Number(l1[1]) - Number(l2[1]);
    const db = Number(l1[2]) - Number(l2[2]);
    return Math.sqrt(dl * dl + da * da + db * db);
  }

  function kitDist(sample, proto) {
    const dj = labDist(sample?.jersey_lab, proto?.jersey_lab);
    if (sample?.shorts_valid !== false && proto?.shorts_valid !== false && proto?.shorts_lab && sample?.shorts_lab) {
      return 0.70 * dj + 0.30 * labDist(sample.shorts_lab, proto.shorts_lab);
    }
    return dj;
  }

  function minRoleDist(sample, list) {
    if (!Array.isArray(list) || !list.length) return 999;
    return Math.min(...list.map((p) => kitDist(sample, p)));
  }

  function classifyLivePlayer(player, kp, sceneIdx = 0) {
    if (!kp || !player) return "";
    const sk = player.id !== undefined ? makeSampleKey(sceneIdx, player.id) : "";
    if (sk && Array.isArray(kp.excluded_keys) && kp.excluded_keys.includes(sk)) {
      return "deleted";
    }
    const cutY = Number(kp.bottom_cut_y ?? 1.0);
    if (cutY < 0.99 && (Number(player.y) + Number(player.h)) > cutY) {
      return "cut";
    }
    // Exact manual pin always wins for this player box!
    if (sk) {
      const pinned = findSampleRoleByKey(kp, sk);
      if (pinned) return pinned;
    }
    const dOwn = minRoleDist(player, kp.own);
    const dOpp = minRoleDist(player, kp.opponent);
    const dGk = minRoleDist(player, kp.gk);
    const dOppGk = minRoleDist(player, kp.opp_gk);
    const dRef = minRoleDist(player, kp.referee);
    const dNp = minRoleDist(player, kp.non_player);
    if (Math.min(dOwn, dOpp, dGk, dOppGk, dRef, dNp) >= 900) return "";
    // Handball Goalkeeper Rule: check own GK and opponent GK BEFORE referee!
    if (dGk < 26 && dGk <= Math.min(dOwn, dOpp, dOppGk, dRef) + 2) return "gk";
    if (dOppGk < 26 && dOppGk <= Math.min(dOwn, dOpp, dGk, dRef) + 2) return "opp_gk";
    if (dRef < 24 && dRef < Math.min(dOwn, dOpp, dGk, dOppGk)) return "referee";
    if (dNp < 20 && (dNp + 6) < Math.min(dOwn, dOpp, dGk, dOppGk, dRef)) return "non_player";
    if (dOwn < 900 || dOpp < 900) {
      if (dOwn <= dOpp && dOwn < 36) return "own";
      if (dOpp < dOwn && dOpp < 36) return "opponent";
    }
    return "";
  }

  function computeReadiness(kp) {
    const hasOwn = (kp?.own?.length || 0) > 0;
    const hasOpp = (kp?.opponent?.length || 0) > 0;
    const hasGk = (kp?.gk?.length || 0) > 0;
    const hasOppGk = (kp?.opp_gk?.length || 0) > 0;
    const hasRef = (kp?.referee?.length || 0) > 0;
    if (!hasOwn && !hasOpp) {
      return {
        pct: 0,
        cls: "is-red",
        shortLabel: _t("kit_picker.badge_open", "🔴 Noch kurz zuordnen"),
        text: _t("kit_picker.ready_0", "Bitte tippe zuerst 1 Spieler deines Teams im Bild an."),
      };
    }
    if (hasOwn && !hasOpp) {
      return {
        pct: 50,
        cls: "is-gold",
        shortLabel: _t("kit_picker.badge_half", "🟡 Noch Gegner antippen"),
        text: _t("kit_picker.ready_50", "Gut! Noch 1 Gegner antippen, damit beide Teams sauber getrennt werden."),
      };
    }
    if (!hasOwn && hasOpp) {
      return {
        pct: 50,
        cls: "is-gold",
        shortLabel: _t("kit_picker.badge_need_own", "🟡 Eigenes Team fehlt"),
        text: _t("kit_picker.ready_50_own", "Gut! Jetzt noch 1 Spieler deines eigenen Teams antippen."),
      };
    }
    const optCount = (hasGk ? 1 : 0) + (hasOppGk ? 1 : 0) + (hasRef ? 1 : 0);
    if (optCount >= 1) {
      const pct = optCount >= 3 ? 100 : optCount === 2 ? 95 : 90;
      return {
        pct,
        cls: "is-green",
        shortLabel: `🟢 ${pct} % ${_t("kit_picker.badge_ready_opt", "Optimal")}`,
        text: optCount >= 3
          ? _t("kit_picker.ready_100", "Optimal vorbereitet – alle Rollen sitzen!")
          : _t("kit_picker.ready_92", "Fast perfekt – du kannst optional noch weitere Rollen ergänzen oder übernehmen."),
      };
    }
    return {
      pct: 85,
      cls: "is-green",
      shortLabel: `🟢 85 % ${_t("kit_picker.badge_ready", "Bereit")}`,
      text: _t("kit_picker.ready_85", "Super vorbereitet – optional noch Torhüter/Schiri antippen oder direkt übernehmen!"),
    };
  }

  function scopeLabel(scope) {
    if (scope === "quick") return _t("prep.scope_quick", "⚡ Blitz (~30 s)");
    if (scope === "own_team") return _t("prep.scope_own", "🏠 Nur eigenes Team");
    if (scope === "target_players") return _t("prep.scope_target", "🎯 Bestimmte Nummern");
    return _t("prep.scope_full", "🧠 Voll-Index (Alle)");
  }

  function isOpen() {
    const m = document.getElementById("prepWorkbenchModal");
    return Boolean(m && !m.classList.contains("hidden"));
  }

  function isKitPickerOpen() {
    const m = document.getElementById("kitPickerModal");
    return Boolean(m && !m.classList.contains("hidden"));
  }

  async function refreshStatus() {
    try {
      queueStatus = await window.DavidAPI.getPrepQueue();
      onQueueUpdated(queueStatus);
      if (isOpen()) renderQueueList();
    } catch (_e) {}
    return queueStatus;
  }

  function ensurePolling() {
    if (pollTimer) return;
    pollTimer = setInterval(async () => {
      const st = await refreshStatus();
      const active = Boolean(st?.running) || Number(st?.summary?.running || 0) > 0 || Number(st?.summary?.queued || 0) > 0;
      if (!isOpen() && !active) {
        clearInterval(pollTimer);
        pollTimer = null;
      }
    }, 1800);
  }

  async function loadPreviewForDraft(draft, sceneIndex = 0) {
    if (!draft) return;
    draft.previewLoading = true;
    renderDraftList();
    if (isKitPickerOpen() && draftItems[kpDraftIdx] === draft) {
      kpLoading = true;
      document.getElementById("kitStageLoading")?.classList.remove("hidden");
    }
    try {
      const res = await window.DavidAPI.getPrepPreview(draft.video.id, { scene: sceneIndex });
      draft.preview = res;
    } catch (_e) {
      if (!draft.preview) draft.preview = { error: true, players: [], clusters: [], scene_times: [] };
    } finally {
      draft.previewLoading = false;
      kpLoading = false;
      document.getElementById("kitStageLoading")?.classList.add("hidden");
      renderDraftList();
      if (isKitPickerOpen() && draftItems[kpDraftIdx] === draft) {
        renderKitPicker();
      }
    }
  }

  function formatTeamOptionLabel(t) {
    if (!t) return "";
    const club = String(t.club || "").trim();
    const name = String(t.name || "").trim();
    if (club && name && club.toLowerCase() !== name.toLowerCase()) {
      return `${club} – ${name}`;
    }
    return name || club;
  }

  function getDraftTeamLabels(d) {
    if (!d) {
      return {
        ownName: _t("kit_picker.role_own", "Eigenes Team"),
        oppName: _t("kit_picker.role_opp", "Gegner"),
        ownIcon: "🏠",
      };
    }
    if (d.isNeutralScouting) {
      const h = String(d.homeClub || "").trim();
      const hl = String(d.homeLevel || "").trim();
      const o = String(d.club || "").trim();
      const ol = String(d.level || "").trim();
      return {
        ownName: h ? (hl ? `${h} (${hl})` : h) : _t("kit_picker.team_a", "Team A"),
        oppName: o ? (ol ? `${o} (${ol})` : o) : _t("kit_picker.team_b", "Team B"),
        ownIcon: "🔵",
      };
    }
    const tObj = teamsCache.find((x) => Number(x.id) === Number(d.teamId));
    const ownLabel = tObj
      ? (tObj.club && tObj.name && tObj.club.toLowerCase() !== tObj.name.toLowerCase()
          ? `${tObj.club} (${tObj.name})`
          : tObj.name || tObj.club)
      : _t("kit_picker.role_own", "Eigenes Team");
    const o = String(d.club || "").trim();
    const ol = String(d.level || "").trim();
    return {
      ownName: ownLabel,
      oppName: o ? (ol ? `${o} (${ol})` : o) : _t("kit_picker.role_opp", "Gegner"),
      ownIcon: "🏠",
    };
  }

  function syncClubDatalist() {
    const dl = document.getElementById("npClubDatalist");
    if (!dl) return;
    const names = Array.isArray(clubDirectory?.unique_clubs) ? clubDirectory.unique_clubs : [];
    dl.innerHTML = names.map((c) => `<option value="${esc(c)}"></option>`).join("");
  }

  async function refreshTeamsAndDirectory() {
    const [teamsRes, dirRes] = await Promise.all([
      window.DavidAPI.listTeams().catch(() => teamsCache),
      window.DavidAPI.listClubDirectory().catch(() => clubDirectory),
    ]);
    if (Array.isArray(teamsRes)) teamsCache = teamsRes;
    if (dirRes && Array.isArray(dirRes.items)) clubDirectory = dirRes;
    syncClubDatalist();
  }

  function defaultCountryFromLang() {
    const lang = String(window.DavidI18n?.getLang?.() || "de").toLowerCase();
    if (lang === "pt-pt") return "PT";
    if (lang === "pt-br") return "BR";
    if (lang === "de") return "DE";
    return "all";
  }

  function shortLeagueLabel(lg) {
    const s = String(lg || "");
    if (s.includes("Regionalliga Nord mA")) return "RL Nord mA";
    if (s.includes("Regionalliga Nord mB")) return "RL Nord mB";
    if (s.includes("Regionalliga Nord wA")) return "RL Nord wA";
    if (s.includes("Regionalliga Nord wB")) return "RL Nord wB";
    if (s.includes("JBLH")) return "JBLH / Nord";
    if (s.includes("Sub-20 Masc")) return "FAP Sub-20 M";
    if (s.includes("Sub-18 Masc")) return "FAP Sub-18 M (PO.06)";
    if (s.includes("Sub-18 Fem")) return "FAP Sub-18 F";
    if (s.includes("Sub-16 Masc")) return "FAP Sub-16 M";
    if (s.includes("Sub-16 Fem")) return "FAP Sub-16 F";
    if (s.includes("Sub-20 Fem")) return "FAP Sub-20 F / Sub-14";
    if (s === "Eigene Einträge") return _t("prep.league_custom", "Eigene");
    return s;
  }

  function renderLeagueArchiveDrawer() {
    const drawer = document.getElementById("prepLeagueArchiveDrawer");
    if (!drawer) return;
    if (activeCountryFilter === null) activeCountryFilter = defaultCountryFromLang();

    const allItems = Array.isArray(clubDirectory?.items) ? clubDirectory.items : [];
    const countryMeta = Array.isArray(clubDirectory?.country_meta) && clubDirectory.country_meta.length
      ? clubDirectory.country_meta
      : [
          { code: "DE", flag: "🇩🇪", name: "Deutschland", count: allItems.filter((x) => (x.country || "DE") === "DE").length },
          { code: "PT", flag: "🇵🇹", name: "Portugal", count: allItems.filter((x) => x.country === "PT").length },
        ];
    const flagMap = Object.fromEntries(countryMeta.map((c) => [c.code, c.flag]));

    const countryItems = allItems.filter((it) => {
      if (activeCountryFilter === "all") return true;
      return String(it.country || "DE").toUpperCase() === activeCountryFilter;
    });

    const allLeagues = Array.isArray(clubDirectory?.leagues) ? clubDirectory.leagues : [];
    const leagues = allLeagues.filter((lg) => countryItems.some((x) => x.league === lg));
    if (activeLeagueFilter !== "all" && !leagues.includes(activeLeagueFilter)) {
      activeLeagueFilter = "all";
    }

    const q = leagueSearchQuery.trim().toLowerCase();
    const filtered = countryItems.filter((it) => {
      if (activeLeagueFilter !== "all" && it.league !== activeLeagueFilter) return false;
      if (q) {
        const hay = `${it.club_name} ${it.team_label || ""} ${it.league || ""} ${it.age_group || ""} ${it.region || ""} ${it.country || ""}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    const targetIdx = Math.max(0, Math.min(draftItems.length - 1, activeDraftForArchive));
    const hasDraft = draftItems.length > 0;
    const targetLabel = hasDraft ? draftItems[targetIdx]?.video?.title || `Video ${targetIdx + 1}` : "";

    const countryPills = `
      <div class="country-pills-strip">
        <button type="button" class="sm ${activeCountryFilter === "all" ? "active" : ""}" data-la-country="all">${esc(_t("prep.country_all", "🌍 Alle"))} (${allItems.length})</button>
        ${countryMeta
          .map(
            (c) => `<button type="button" class="sm ${activeCountryFilter === c.code ? "active" : ""}" data-la-country="${esc(c.code)}" title="${esc(c.name)}">${esc(c.code)} (${c.count})</button>`
          )
          .join("")}
      </div>
    `;

    const leagueChips = [
      `<button type="button" class="sm league-filter-chip ${activeLeagueFilter === "all" ? "primary" : ""}" data-la-league="all">${esc(_t("prep.league_all", "Alle"))} (${countryItems.length})</button>`,
      ...leagues.map((lg) => {
        const cnt = countryItems.filter((x) => x.league === lg).length;
        return `<button type="button" class="sm league-filter-chip ${activeLeagueFilter === lg ? "primary" : ""}" data-la-league="${esc(lg)}">${esc(shortLeagueLabel(lg))} (${cnt})</button>`;
      }),
    ].join("");

    const shownChips = filtered.slice(0, 90);
    const clubChips = shownChips.length
      ? shownChips
          .map(
            (it) => {
              const logoUrl = it.logo_url || `/api/clubs/directory/${it.id}/logo`;
              const subMeta = `${it.country || ""} · ${it.age_group || shortLeagueLabel(it.league)}`;
              return `
                <button type="button" class="prep-league-chip" data-la-club="${esc(it.club_name)}" data-la-age="${esc(it.age_group || "")}" data-la-label="${esc(it.team_label || "")}">
                  <img class="club-crest-xs" src="${esc(logoUrl)}" loading="lazy" alt="">
                  <div class="prep-league-chip-text">
                    <strong>${esc(it.club_name)}</strong>
                    <span class="small muted">${esc(subMeta)}</span>
                  </div>
                </button>
              `;
            }
          )
          .join("")
      : `<div class="small muted">${esc(_t("prep.league_no_match", "Kein passender Verein gefunden."))}</div>`;

    const draftOpts = draftItems
      .map((d, i) => `<option value="${i}" ${i === targetIdx ? "selected" : ""}>#${i + 1} ${esc(d.video.title)}</option>`)
      .join("");

    drawer.innerHTML = `
      <div class="row" style="justify-content:space-between;gap:8px;flex-wrap:wrap">
        <div class="row" style="gap:6px;flex-wrap:wrap;align-items:center">
          <strong class="small">${esc(_t("prep.league_drawer_title", "🏆 Internationales Liga-Archiv (15 Länder, 2026/2027)"))}</strong>
          <select id="laAssignTargetSel" style="width:auto">
            <option value="opponent" ${leagueAssignTarget === "opponent" ? "selected" : ""}>${esc(_t("prep.assign_to_opp", "→ Gegner / Team B"))}</option>
            <option value="home" ${leagueAssignTarget === "home" ? "selected" : ""}>${esc(_t("prep.assign_to_home", "→ Team A (Fremdspiel)"))}</option>
            <option value="new_team" ${leagueAssignTarget === "new_team" ? "selected" : ""}>${esc(_t("prep.assign_to_new_team", "→ Neues eigenes Team"))}</option>
          </select>
          ${hasDraft && draftItems.length > 1 ? `<select id="laDraftTargetSel" style="width:auto;max-width:220px" title="${esc(targetLabel)}">${draftOpts}</select>` : ""}
        </div>
        <button type="button" class="ghost sm" id="btnCloseLeagueDrawer">✕</button>
      </div>
      ${countryPills}
      <div class="row" style="gap:6px;flex-wrap:wrap">
        ${leagueChips}
        <input id="laSearchInput" type="text" value="${esc(leagueSearchQuery)}" placeholder="${esc(_t("prep.league_search_ph", "Verein suchen…"))}" style="width:170px;margin-left:auto">
      </div>
      <div class="prep-league-grid">${clubChips}</div>
    `;

    drawer.querySelector("#btnCloseLeagueDrawer")?.addEventListener("click", () => {
      drawer.classList.add("hidden");
    });
    drawer.querySelectorAll("[data-la-country]").forEach((btn) => {
      btn.addEventListener("click", () => {
        activeCountryFilter = btn.dataset.laCountry || "all";
        activeLeagueFilter = "all";
        renderLeagueArchiveDrawer();
      });
    });
    drawer.querySelector("#laAssignTargetSel")?.addEventListener("change", (ev) => {
      leagueAssignTarget = ev.target.value;
    });
    drawer.querySelector("#laDraftTargetSel")?.addEventListener("change", (ev) => {
      activeDraftForArchive = Number(ev.target.value);
    });
    drawer.querySelector("#laSearchInput")?.addEventListener("input", (ev) => {
      leagueSearchQuery = ev.target.value;
      const caret = ev.target.selectionStart || leagueSearchQuery.length;
      renderLeagueArchiveDrawer();
      const inp = document.getElementById("laSearchInput");
      if (inp) {
        inp.focus();
        try { inp.setSelectionRange(caret, caret); } catch (_e) {}
      }
    });
    drawer.querySelectorAll("[data-la-league]").forEach((btn) => {
      btn.addEventListener("click", () => {
        activeLeagueFilter = btn.dataset.laLeague || "all";
        renderLeagueArchiveDrawer();
      });
    });
    drawer.querySelectorAll("[data-la-club]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const clubName = btn.dataset.laClub || "";
        const ageGroup = btn.dataset.laAge || btn.dataset.laLabel || "";
        if (leagueAssignTarget === "new_team") {
          try {
            const created = await window.DavidAPI.createTeam({
              club: clubName,
              name: ageGroup || clubName,
            });
            await refreshTeamsAndDirectory();
            await onTeamsChanged();
            if (draftItems[targetIdx]) {
              draftItems[targetIdx].teamId = created.id;
              draftItems[targetIdx].isNeutralScouting = false;
              renderDraftList();
            }
            toast(`🏠 ${formatTeamOptionLabel(created)} angelegt & ausgewählt!`, "success");
          } catch (err) {
            toast(err.message || "Team konnte nicht angelegt werden.", "error");
          }
          return;
        }
        if (!draftItems.length) {
          toast(_t("prep.league_pick_video_first", "Lade zuerst links ein Video rein, um einen Verein zuzuweisen."), "error");
          return;
        }
        const d = draftItems[targetIdx] || draftItems[0];
        if (leagueAssignTarget === "home") {
          d.isNeutralScouting = true;
          d.homeClub = clubName;
          d.homeLevel = ageGroup;
          toast(`🔵 Team A: ${clubName}${ageGroup ? ` (${ageGroup})` : ""}`, "success");
        } else {
          d.club = clubName;
          d.level = ageGroup;
          toast(`🎯 Gegner: ${clubName}${ageGroup ? ` (${ageGroup})` : ""}`, "success");
        }
        renderDraftList();
        if (isKitPickerOpen() && draftItems[kpDraftIdx] === d) renderKitPicker();
      });
    });
  }

  function addVideoToDraft(video) {
    if (!video || !video.id) return;
    if (draftItems.some((d) => Number(d.video.id) === Number(video.id))) return;
    const curState = getState?.() || {};
    const defaultTeamId = video.team_id || curState.teamId || (teamsCache[0]?.id ?? null);
    const item = {
      video,
      scope: document.getElementById("prepDefaultScope")?.value || "full_index",
      targetJerseys: "",
      teamId: defaultTeamId,
      isNeutralScouting: Boolean(video.is_neutral_scouting),
      homeClub: video.home_club || "",
      homeLevel: video.home_team_level || "",
      club: video.opponent_club || video.opponent || "",
      level: video.opponent_team_level || "",
      matchDate: video.match_date || "",
      inlineNewTeamOpen: false,
      forceReanalyze: false,
      preview: null,
      previewLoading: false,
      kitProfiles: emptyKitProfiles(),
    };
    draftItems.push(item);
    activeDraftForArchive = draftItems.length - 1;
    renderDraftList();
    if (!document.getElementById("prepLeagueArchiveDrawer")?.classList.contains("hidden")) {
      renderLeagueArchiveDrawer();
    }
    loadPreviewForDraft(item, 0);
  }

  function kitMiniSwatches(list) {
    if (!list || !list.length) return "";
    return list
      .slice(0, 3)
      .map(
        (s) =>
          `<span class="kit-mini-pair" title="Trikot ${esc(s.jersey_hex)} / Hose ${esc(s.shorts_hex)}"><i style="background:${esc(s.jersey_hex)}"></i><i style="background:${esc(s.shorts_hex)}"></i></span>`
      )
      .join("");
  }

  function renderDraftList() {
    const box = document.getElementById("prepDraftList");
    const btnStart = document.getElementById("btnPrepStartQueue");
    if (!box) return;
    if (btnStart) btnStart.disabled = draftItems.length === 0;
    if (draftItems.length === 0) {
      box.innerHTML = `<div class="prep-empty small muted">${esc(_t("prep.empty_draft", "Wähle links ein oder mehrere Videos vom PC oder aus dem Archiv – danach kannst du Trikotfarben & Gegner kurz zuordnen."))}</div>`;
      return;
    }

    box.innerHTML = draftItems
      .map((d, idx) => {
        const kp = ensureKitProfiles(d);
        const ready = computeReadiness(kp);
        const prev = d.preview;
        const specCount = Number(prev?.spectators_filtered || 0);
        const labels = getDraftTeamLabels(d);
        const roleChips = ROLE_DEFS.map((rd) => {
          const arr = kp[rd.key] || [];
          const ok = arr.length > 0;
          const rIcon = rd.key === "own" ? labels.ownIcon : rd.icon;
          return `<span class="prep-role-summary ${ok ? "is-done" : rd.required ? "is-missing" : ""}">${rIcon} ${ok ? `${arr.length} ✓` : rd.required ? "fehlt" : "opt."} ${kitMiniSwatches(arr)}</span>`;
        }).join("");

        const teamOptionsHtml = teamsCache
          .map(
            (t) =>
              `<option value="${t.id}" ${Number(t.id) === Number(d.teamId) ? "selected" : ""}>${esc(formatTeamOptionLabel(t))}</option>`
          )
          .join("");

        const matchBoxHtml = d.isNeutralScouting
          ? `
            <div class="prep-match-box is-neutral">
              <div class="row" style="justify-content:space-between;gap:6px;flex-wrap:wrap">
                <div class="prep-mode-pills">
                  <button type="button" class="sm" data-draft-mode="own" data-draft-idx="${idx}">${esc(_t("prep.mode_own_team", "🏠 Mein Team vs. Gegner"))}</button>
                  <button type="button" class="sm active" data-draft-mode="neutral" data-draft-idx="${idx}">${esc(_t("prep.mode_neutral", "🔍 Fremdspiel (2 fremde Teams)"))}</button>
                </div>
                <button type="button" class="ghost sm" data-draft-open-archive="${idx}">${esc(_t("prep.pick_from_rl", "🏆 Liga-Archiv"))}</button>
              </div>
              <div class="prep-meta-grid">
                <input type="text" data-draft-home-club="${idx}" value="${esc(d.homeClub)}" placeholder="${esc(_t("prep.home_club_ph", "🔵 Team A – Verein"))}" list="npClubDatalist">
                <input type="text" data-draft-home-level="${idx}" value="${esc(d.homeLevel)}" placeholder="${esc(_t("prep.home_level_ph", "Altersklasse (z. B. mB-Jugend)"))}" list="prepLevelDatalist">
              </div>
              <div class="prep-meta-grid">
                <input type="text" data-draft-club="${idx}" value="${esc(d.club)}" placeholder="${esc(_t("prep.opp_club_neutral_ph", "🎯 Team B – Verein"))}" list="npClubDatalist">
                <input type="text" data-draft-level="${idx}" value="${esc(d.level)}" placeholder="${esc(_t("prep.level_placeholder", "Altersklasse / Team (z. B. mB-Jugend)"))}" list="prepLevelDatalist">
                <input type="date" data-draft-date="${idx}" value="${esc(d.matchDate)}">
              </div>
            </div>
          `
          : `
            <div class="prep-match-box">
              <div class="row" style="justify-content:space-between;gap:6px;flex-wrap:wrap">
                <div class="prep-mode-pills">
                  <button type="button" class="sm active" data-draft-mode="own" data-draft-idx="${idx}">${esc(_t("prep.mode_own_team", "🏠 Mein Team vs. Gegner"))}</button>
                  <button type="button" class="sm" data-draft-mode="neutral" data-draft-idx="${idx}">${esc(_t("prep.mode_neutral", "🔍 Fremdspiel (2 fremde Teams)"))}</button>
                </div>
                <button type="button" class="ghost sm" data-draft-open-archive="${idx}">${esc(_t("prep.pick_from_rl", "🏆 Liga-Archiv"))}</button>
              </div>
              <div class="row" style="gap:6px;flex-wrap:wrap;align-items:center">
                <span class="small muted" style="min-width:86px">${esc(_t("prep.own_team_label", "🏠 Mein Team:"))}</span>
                <select data-draft-team="${idx}" style="flex:1;min-width:170px">
                  ${teamOptionsHtml || `<option value="">${esc(_t("prep.no_teams_yet", "— Team anlegen —"))}</option>`}
                </select>
                <button type="button" class="sm" data-draft-new-team-toggle="${idx}">${esc(_t("prep.new_team_btn", "+ Neu"))}</button>
              </div>
              ${
                d.inlineNewTeamOpen
                  ? `
                    <div class="prep-inline-new-team">
                      <input type="text" id="prepInlineClub_${idx}" placeholder="${esc(_t("prep.inline_club_ph", "Verein (z. B. Walddörfer SV)"))}" list="npClubDatalist">
                      <input type="text" id="prepInlineName_${idx}" placeholder="${esc(_t("prep.inline_name_ph", "Mannschaft (z. B. mB-Jugend)"))}" list="prepLevelDatalist">
                      <button type="button" class="primary sm" data-draft-save-new-team="${idx}">✓ ${esc(_t("prep.save_btn", "Speichern"))}</button>
                      <button type="button" class="ghost sm" data-draft-new-team-toggle="${idx}">✕</button>
                    </div>
                  `
                  : ""
              }
              <div class="prep-meta-grid">
                <input type="text" data-draft-club="${idx}" value="${esc(d.club)}" placeholder="${esc(_t("prep.club_placeholder", "🎯 Gegner-Vereinsname"))}" list="npClubDatalist">
                <input type="text" data-draft-level="${idx}" value="${esc(d.level)}" placeholder="${esc(_t("prep.level_placeholder", "Altersklasse / Team (z. B. mB-Jugend)"))}" list="prepLevelDatalist">
                <input type="date" data-draft-date="${idx}" value="${esc(d.matchDate)}">
              </div>
            </div>
          `;

        let previewHtml = `<div class="prep-preview-placeholder small muted">${d.previewLoading ? "⏳ Suche bestes Spielbild &amp; filtere Zuschauer…" : "🖼 Vorschau wird geladen…"}</div>`;
        if (prev && prev.preview_url) {
          previewHtml = `
            <div class="prep-preview-card-row">
              <div class="prep-thumb-wrap" data-open-kit-picker="${idx}" title="${esc(_t("kit_picker.click_to_enlarge", "Klicken für großes Bild & Spieler-Auswahl"))}">
                <img class="prep-preview-img-lg" src="${esc(prev.preview_url)}" alt="${esc(d.video.title)}">
                <span class="prep-thumb-cta">🔍 ${esc(_t("kit_picker.open_btn", "Groß öffnen & Spieler anklicken"))}</span>
              </div>
              <div class="col" style="flex:1;min-width:170px;gap:7px">
                <div class="row" style="gap:6px;flex-wrap:wrap">
                  <span class="pillar-status-pill ${ready.cls}">${esc(ready.shortLabel)}</span>
                  ${specCount > 0 ? `<span class="small muted">🚫 ${specCount} Zuschauer entfernt</span>` : ""}
                </div>
                <div class="prep-role-summary-grid">${roleChips}</div>
                <button type="button" class="${ready.pct < 85 ? "primary" : ""} sm" data-open-kit-picker="${idx}">
                  ${ready.pct < 85 ? `👆 ${_t("kit_picker.btn_assign", "Spieler jetzt anklicken")}` : `✏️ ${_t("kit_picker.btn_edit", "Auswahl anpassen")}`}
                </button>
              </div>
            </div>
          `;
        } else if (prev && prev.error) {
          previewHtml = `<div class="prep-preview-placeholder small muted">${esc(_t("prep.preview_unavailable", "Vorschaubild nicht verfügbar – Video wird normal vorbereitet."))}</div>`;
        }

        const partialHint =
          d.video.analysis_status === "partial" && Number(d.video.analysis_progress_sec || 0) > 0
            ? `<span class="pillar-status-pill is-gold">▶ Ab ${fmtClock(d.video.analysis_progress_sec)}</span>`
            : "";
        const gStatus = d.video.analysis_guard?.status || "fresh";
        const gVer = d.video.analysis_guard?.current_engine || "2.2";
        const versionBadge =
          gStatus === "up_to_date"
            ? `<span class="pillar-status-pill is-green">✅ ${_t("analyze.badge_current", "Aktuell")} (v${esc(d.video.analysis_engine_version || gVer)})</span>
               <label class="row small muted" style="gap:4px;cursor:pointer;white-space:nowrap" title="${esc(_t("analyze.force_reanalyze", "Trotzdem neu analysieren"))}">
                 <input type="checkbox" data-draft-force="${idx}" ${d.forceReanalyze ? "checked" : ""}> <span>↻</span>
               </label>`
            : gStatus === "upgrade_available"
            ? `<span class="pillar-status-pill is-gold">✨ Update → v${esc(gVer)}</span>`
            : "";

        return `
          <div class="prep-draft-card" data-draft-idx="${idx}">
            <div class="row" style="justify-content:space-between;gap:8px;flex-wrap:wrap">
              <div class="row" style="gap:6px;min-width:0;flex:1;flex-wrap:wrap">
                <strong style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(d.video.title)}</strong>
                ${partialHint}${versionBadge}
              </div>
              <select class="prep-item-scope" data-draft-scope="${idx}" style="width:auto">
                <option value="full_index" ${d.scope === "full_index" ? "selected" : ""}>${esc(_t("prep.scope_full", "🧠 Voll-Index (Alle)"))}</option>
                <option value="own_team" ${d.scope === "own_team" ? "selected" : ""}>${esc(_t("prep.scope_own", "🏠 Nur eigenes Team"))}</option>
                <option value="target_players" ${d.scope === "target_players" ? "selected" : ""}>${esc(_t("prep.scope_target", "🎯 Bestimmte Nummern"))}</option>
                <option value="quick" ${d.scope === "quick" ? "selected" : ""}>${esc(_t("prep.scope_quick", "⚡ Blitz (~30 s)"))}</option>
              </select>
              <button type="button" class="ghost sm" data-draft-remove="${idx}" title="Entfernen">✕</button>
            </div>
            ${
              d.scope === "target_players"
                ? `<div class="row" style="gap:6px"><span class="small muted">${esc(_t("prep.target_nums_label", "Trikotnummern:"))}</span><input type="text" class="prep-target-nums" data-draft-nums="${idx}" value="${esc(d.targetJerseys)}" placeholder="z. B. 8, 14" style="width:140px"></div>`
                : ""
            }
            ${previewHtml}
            ${matchBoxHtml}
          </div>
        `;
      })
      .join("");

    box.querySelectorAll("[data-open-kit-picker]").forEach((el) => {
      el.addEventListener("click", () => openKitPicker(Number(el.dataset.openKitPicker)));
    });
    box.querySelectorAll("[data-draft-remove]").forEach((btn) => {
      btn.addEventListener("click", () => {
        draftItems.splice(Number(btn.dataset.draftRemove), 1);
        activeDraftForArchive = Math.max(0, Math.min(draftItems.length - 1, activeDraftForArchive));
        renderDraftList();
      });
    });
    box.querySelectorAll("[data-draft-scope]").forEach((sel) => {
      sel.addEventListener("change", () => {
        draftItems[Number(sel.dataset.draftScope)].scope = sel.value;
        renderDraftList();
      });
    });
    box.querySelectorAll("[data-draft-nums]").forEach((inp) => {
      inp.addEventListener("input", () => {
        draftItems[Number(inp.dataset.draftNums)].targetJerseys = inp.value;
      });
    });
    box.querySelectorAll("[data-draft-mode]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const idx = Number(btn.dataset.draftIdx);
        const isNeutral = btn.dataset.draftMode === "neutral";
        draftItems[idx].isNeutralScouting = isNeutral;
        if (isNeutral) draftItems[idx].inlineNewTeamOpen = false;
        renderDraftList();
      });
    });
    box.querySelectorAll("[data-draft-team]").forEach((sel) => {
      sel.addEventListener("change", () => {
        draftItems[Number(sel.dataset.draftTeam)].teamId = sel.value ? Number(sel.value) : null;
      });
    });
    box.querySelectorAll("[data-draft-new-team-toggle]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const idx = Number(btn.dataset.draftNewTeamToggle);
        draftItems[idx].inlineNewTeamOpen = !draftItems[idx].inlineNewTeamOpen;
        renderDraftList();
        if (draftItems[idx].inlineNewTeamOpen) {
          setTimeout(() => document.getElementById(`prepInlineClub_${idx}`)?.focus(), 30);
        }
      });
    });
    box.querySelectorAll("[data-draft-save-new-team]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const idx = Number(btn.dataset.draftSaveNewTeam);
        const club = document.getElementById(`prepInlineClub_${idx}`)?.value.trim() || "";
        const name = document.getElementById(`prepInlineName_${idx}`)?.value.trim() || "";
        if (!club && !name) {
          toast(_t("prep.err_team_name", "Bitte Verein oder Mannschaftsbezeichnung eingeben."), "error");
          return;
        }
        btn.disabled = true;
        try {
          const created = await window.DavidAPI.createTeam({
            club,
            name: name || club,
          });
          await refreshTeamsAndDirectory();
          await onTeamsChanged();
          draftItems[idx].teamId = created.id;
          draftItems[idx].inlineNewTeamOpen = false;
          renderDraftList();
          toast(`🏠 ${formatTeamOptionLabel(created)} angelegt & ausgewählt!`, "success");
        } catch (err) {
          toast(err.message || "Team konnte nicht angelegt werden.", "error");
          btn.disabled = false;
        }
      });
    });
    box.querySelectorAll("[data-draft-open-archive]").forEach((btn) => {
      btn.addEventListener("click", () => {
        activeDraftForArchive = Number(btn.dataset.draftOpenArchive);
        const d = draftItems[activeDraftForArchive];
        leagueAssignTarget = d?.isNeutralScouting && !d?.homeClub ? "home" : "opponent";
        const drawer = document.getElementById("prepLeagueArchiveDrawer");
        if (drawer) {
          drawer.classList.remove("hidden");
          renderLeagueArchiveDrawer();
          drawer.scrollIntoView({ behavior: "smooth", block: "nearest" });
        }
      });
    });
    box.querySelectorAll("[data-draft-home-club]").forEach((inp) => {
      inp.addEventListener("input", () => {
        draftItems[Number(inp.dataset.draftHomeClub)].homeClub = inp.value;
      });
    });
    box.querySelectorAll("[data-draft-home-level]").forEach((inp) => {
      inp.addEventListener("input", () => {
        draftItems[Number(inp.dataset.draftHomeLevel)].homeLevel = inp.value;
      });
    });
    box.querySelectorAll("[data-draft-club]").forEach((inp) => {
      inp.addEventListener("input", () => {
        draftItems[Number(inp.dataset.draftClub)].club = inp.value;
      });
    });
    box.querySelectorAll("[data-draft-level]").forEach((inp) => {
      inp.addEventListener("input", () => {
        draftItems[Number(inp.dataset.draftLevel)].level = inp.value;
      });
    });
    box.querySelectorAll("[data-draft-date]").forEach((inp) => {
      inp.addEventListener("change", () => {
        draftItems[Number(inp.dataset.draftDate)].matchDate = inp.value;
      });
    });
    box.querySelectorAll("[data-draft-force]").forEach((chk) => {
      chk.addEventListener("change", () => {
        draftItems[Number(chk.dataset.draftForce)].forceReanalyze = Boolean(chk.checked);
      });
    });
  }

  // ---------------- Interactive Large „Wer-ist-wer?“ Studio ----------------

  function openKitPicker(draftIdx) {
    const d = draftItems[draftIdx];
    if (!d) return;
    ensureKitProfiles(d);
    kpDraftIdx = draftIdx;
    kpPendingMisclick = null;
    kpPipetteMode = false;
    // Focus first incomplete required role
    if (!d.kitProfiles.own.length) kpActiveRole = "own";
    else if (!d.kitProfiles.opponent.length) kpActiveRole = "opponent";
    else if (!d.kitProfiles.gk.length) kpActiveRole = "gk";
    else kpActiveRole = "referee";

    const titleEl = document.getElementById("kitPickerTitle");
    const labels = getDraftTeamLabels(d);
    if (titleEl) {
      titleEl.textContent = `${_t("kit_picker.title", "Wer ist wer?")} – ${labels.ownName} vs. ${labels.oppName}`;
    }
    document.getElementById("kitPickerModal")?.classList.remove("hidden");
    if (!d.preview || !Array.isArray(d.preview.players)) {
      loadPreviewForDraft(d, 0);
    }
    renderKitPicker();
  }

  function addSampleToRole(player, role, opts = {}) {
    const bypassGuard = typeof opts === "boolean" ? opts : Boolean(opts?.bypassGuard);
    const d = draftItems[kpDraftIdx];
    if (!d || !player) return;
    const kp = ensureKitProfiles(d);
    const sceneIdx = Number(opts?.sceneIdx ?? d.preview?.scene_index ?? 0);
    const source = opts?.source === "pipette" ? "pipette" : "box";
    const sampleKey = opts?.sampleKey || makeSampleKey(sceneIdx, player.id);

    // 1. Strict duplicate prevention per player box / pipette spot!
    if ((kp[role] || []).some((s) => s && s.sample_key === sampleKey)) {
      closeBoxPopover();
      toast(_t("kit_picker.already_in_role", "Dieser Spieler ist dieser Rolle bereits zugeordnet."));
      return;
    }

    // 2. If moving from another role, remove from old role first
    const oldRole = findSampleRoleByKey(kp, sampleKey);
    if (oldRole && oldRole !== role) {
      kp[oldRole] = kp[oldRole].filter((s) => s && s.sample_key !== sampleKey);
    }

    // 3. Remove from excluded/ignored if previously deleted
    kp.excluded_keys = kp.excluded_keys.filter((k) => k !== sampleKey);
    kp.ignored_zones = kp.ignored_zones.filter((z) => z && z.key !== sampleKey);
    kp.non_player = kp.non_player.filter((z) => z && z.key !== sampleKey);

    const labels = getDraftTeamLabels(d);
    const roleDef = ROLE_DEFS.find((r) => r.key === role);
    const activeIcon = role === "own" ? labels.ownIcon : (roleDef?.icon || "");
    const activeLabel = roleDef ? getRoleDisplayLabel(roleDef, labels) : role;

    // 4. Cross-role collision guard for pipette clicks (prevent accidentally tapping own team/floor for GK)
    if (!bypassGuard && source === "pipette") {
      for (const otherRole of ROLE_KEYS) {
        if (otherRole === role) continue;
        if (!(kp[otherRole] || []).length) continue;
        if (minRoleDist(player, kp[otherRole]) < 15) {
          const otherDef = ROLE_DEFS.find((r) => r.key === otherRole);
          const otherIcon = otherRole === "own" ? labels.ownIcon : (otherDef?.icon || "");
          const otherLabel = otherDef ? getRoleDisplayLabel(otherDef, labels) : otherRole;
          kpPendingMisclick = { player, role, sceneIdx, sampleKey, source: "pipette" };
          const txtEl = document.getElementById("kitMisclickText");
          if (txtEl) {
            txtEl.textContent = `⚠ ${_t("kit_picker.pipette_conflict_warn", "Diese Farbe ähnelt stark")} [${otherIcon} ${otherLabel}] – ${_t("kit_picker.pipette_conflict_ask", "trotzdem für")} [${activeIcon} ${activeLabel}] ${_t("kit_picker.misclick_ask", "übernehmen?")}`;
          }
          document.getElementById("kitMisclickBanner")?.classList.remove("hidden");
          closeBoxPopover();
          return;
        }
      }
    }

    const list = kp[role] || [];
    if (!bypassGuard && list.length >= 1) {
      const dist = kitDist(player, list[0]);
      if (dist > 36) {
        kpPendingMisclick = { player, role, sceneIdx, sampleKey, source };
        const txtEl = document.getElementById("kitMisclickText");
        if (txtEl) {
          txtEl.textContent = `⚠ ${_t("kit_picker.misclick_warn", "Dieses Trikot/Hose sieht ganz anders aus als Klick 1")} (${activeLabel}) – ${_t("kit_picker.misclick_ask", "wirklich hinzufügen?")}`;
        }
        document.getElementById("kitMisclickBanner")?.classList.remove("hidden");
        closeBoxPopover();
        return;
      }
    }

    kpPendingMisclick = null;
    document.getElementById("kitMisclickBanner")?.classList.add("hidden");
    closeBoxPopover();

    const sample = {
      sample_key: sampleKey,
      player_id: Number(player.id),
      scene_index: sceneIdx,
      source,
      jersey_hex: player.jersey_hex,
      shorts_hex: player.shorts_hex,
      jersey_lab: player.jersey_lab,
      shorts_lab: player.shorts_lab,
      shorts_valid: player.shorts_valid !== false,
      crop_b64: player.crop_b64 || "",
    };
    if (list.length >= 3) list.shift();
    list.push(sample);
    kp[role] = list;

    const wasPipette = kpPipetteMode || source === "pipette";
    if (wasPipette) {
      kpPipetteMode = false;
      toast(`💧 ${activeIcon} ${activeLabel}: ${_t("kit_picker.pipette_saved_toast", "Trikotfarbe übernommen – Pipette automatisch beendet.")}`, "success");
    }

    // Smart gentle step advance ONLY after 1st click of Own -> Opponent
    if (role === "own" && list.length === 1 && !kp.opponent.length) {
      kpActiveRole = "opponent";
    }

    renderKitPicker();
    renderDraftList();
  }

  function excludePlayerBox(player, sceneIdx = 0) {
    const d = draftItems[kpDraftIdx];
    if (!d || !player) return;
    const kp = ensureKitProfiles(d);
    const sk = makeSampleKey(sceneIdx, player.id);

    // Remove from all roles if assigned
    ROLE_KEYS.forEach((r) => {
      kp[r] = (kp[r] || []).filter((s) => s && s.sample_key !== sk);
    });
    if (!kp.excluded_keys.includes(sk)) kp.excluded_keys.push(sk);
    if (!kp.ignored_zones.some((z) => z && z.key === sk)) {
      kp.ignored_zones.push({
        key: sk,
        x: Number(player.x),
        y: Number(player.y),
        w: Number(player.w),
        h: Number(player.h),
      });
    }
    if (!kp.non_player.some((z) => z && z.key === sk)) {
      kp.non_player.push({
        key: sk,
        jersey_hex: player.jersey_hex,
        shorts_hex: player.shorts_hex,
        jersey_lab: player.jersey_lab,
        shorts_lab: player.shorts_lab,
        shorts_valid: player.shorts_valid !== false,
      });
    }
    closeBoxPopover();
    renderKitPicker();
    renderDraftList();
    toast(_t("kit_picker.deleted_toast", "🚫 Box gelöscht (wird bei der Analyse ignoriert)."));
  }

  function unassignPlayerBox(player, sceneIdx = 0) {
    const d = draftItems[kpDraftIdx];
    if (!d || !player) return;
    const kp = ensureKitProfiles(d);
    const sk = makeSampleKey(sceneIdx, player.id);
    ROLE_KEYS.forEach((r) => {
      kp[r] = (kp[r] || []).filter((s) => s && s.sample_key !== sk);
    });
    closeBoxPopover();
    renderKitPicker();
    renderDraftList();
  }

  function getRoleDisplayLabel(rd, labels) {
    if (rd.key === "own") return labels.ownName;
    if (rd.key === "gk") return `TW ${labels.ownName}`;
    if (rd.key === "opponent") return labels.oppName;
    if (rd.key === "opp_gk") return `TW ${labels.oppName}`;
    return _t(rd.labelKey, rd.fallback);
  }

  function openBoxPopover(player, sceneIdx) {
    const d = draftItems[kpDraftIdx];
    const pop = document.getElementById("kitBoxPopover");
    const stage = document.getElementById("kitStageWrap");
    if (!d || !pop || !stage || !player) return;
    const kp = ensureKitProfiles(d);
    const labels = getDraftTeamLabels(d);
    const sk = makeSampleKey(sceneIdx, player.id);
    const pinnedRole = findSampleRoleByKey(kp, sk);
    const liveRole = classifyLivePlayer(player, kp, sceneIdx);
    kpPopoverPlayerId = Number(player.id);

    const roleBtns = ROLE_DEFS.map((rd) => {
      const icon = rd.key === "own" ? labels.ownIcon : rd.icon;
      const lbl = getRoleDisplayLabel(rd, labels);
      const isCur = liveRole === rd.key;
      return `<button type="button" class="sm ${isCur ? "is-current" : ""}" data-pop-role="${rd.key}" title="${esc(lbl)}">${icon} ${esc(lbl)}${isCur ? " ✓" : ""}</button>`;
    }).join("");

    pop.innerHTML = `
      <div class="kit-popover-head">
        <span>${esc(_t("kit_picker.popover_hint", "Box neu zuordnen"))}</span>
        <button type="button" class="ghost sm" data-pop-close="1" style="padding:0 5px">✕</button>
      </div>
      <div class="kit-popover-grid">${roleBtns}</div>
      <button type="button" class="danger sm kit-popover-delete" data-pop-delete="1">${esc(_t("kit_picker.delete_box", "🚫 Löschen (Zuschauer / ignorieren)"))}</button>
      ${pinnedRole ? `<button type="button" class="ghost sm kit-popover-delete" data-pop-unassign="1">${esc(_t("kit_picker.unassign_btn", "↺ Zuordnung lösen"))}</button>` : ""}
    `;

    // Position clamped inside #kitStageWrap so popover never clips
    const boxCenterX = (Number(player.x) + Number(player.w) * 0.5) * 100;
    const boxTopY = Number(player.y) * 100;
    const boxBotY = (Number(player.y) + Number(player.h)) * 100;
    const leftPct = Math.max(2, Math.min(64, boxCenterX - 12));
    const placeBelow = boxTopY < 38;
    pop.style.left = `${leftPct.toFixed(1)}%`;
    if (placeBelow) {
      pop.style.top = `${Math.min(72, boxBotY + 1).toFixed(1)}%`;
      pop.style.bottom = "auto";
    } else {
      pop.style.top = "auto";
      pop.style.bottom = `${Math.max(2, 100 - boxTopY + 1).toFixed(1)}%`;
    }
    pop.classList.remove("hidden");

    document.querySelectorAll(".kit-player-box").forEach((el) => {
      el.classList.toggle("is-popover-open", Number(el.dataset.kpPlayer) === kpPopoverPlayerId);
    });

    pop.querySelector("[data-pop-close]")?.addEventListener("click", (e) => {
      e.stopPropagation();
      closeBoxPopover();
    });
    pop.querySelectorAll("[data-pop-role]").forEach((btn) => {
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        addSampleToRole(player, btn.dataset.popRole, { bypassGuard: true, sceneIdx });
      });
    });
    pop.querySelector("[data-pop-delete]")?.addEventListener("click", (e) => {
      e.stopPropagation();
      excludePlayerBox(player, sceneIdx);
    });
    pop.querySelector("[data-pop-unassign]")?.addEventListener("click", (e) => {
      e.stopPropagation();
      unassignPlayerBox(player, sceneIdx);
    });
  }

  function renderKitPicker() {
    const d = draftItems[kpDraftIdx];
    if (!d) return;
    const kp = ensureKitProfiles(d);
    const prev = d.preview;
    const ready = computeReadiness(kp);

    // Readiness Traffic Light
    const bar = document.getElementById("kitReadinessBar");
    const pctEl = document.getElementById("kitReadinessPct");
    const txtEl = document.getElementById("kitReadinessText");
    const fillEl = document.getElementById("kitReadinessFill");
    if (bar) bar.className = `kit-readiness-bar ${ready.cls}`;
    if (pctEl) pctEl.textContent = `${ready.pct} %`;
    if (txtEl) txtEl.textContent = ready.text;
    if (fillEl) fillEl.style.width = `${ready.pct}%`;

    // 5 Role Cards (with real team names & Own GK / Opponent GK!)
    const labels = getDraftTeamLabels(d);
    const curScene = Number(prev?.scene_index || 0);
    const rolesEl = document.getElementById("kitRoleCards");
    if (rolesEl) {
      rolesEl.innerHTML = ROLE_DEFS.map((rd) => {
        const samples = kp[rd.key] || [];
        const isActive = kpActiveRole === rd.key;
        const done = samples.length > 0;
        const displayIcon = rd.key === "own" ? labels.ownIcon : rd.icon;
        const displayLabel = getRoleDisplayLabel(rd, labels);
        const statusTxt = done
          ? `🟢 ${samples.length} gewählt ✓`
          : rd.required
          ? `🟡 ${_t("kit_picker.status_needed", "Noch antippen")}`
          : `⚪ ${_t("kit_picker.status_optional", "Optional")}`;
        const thumbs = samples
          .map(
            (s, si) => {
              const colorHtml =
                s.shorts_valid === false
                  ? `<span class="kit-sample-pipette-dot" title="${esc(_t("kit_picker.pipette_chip_tip", "Per Pipette (nur Trikot)"))}"><i style="background:${esc(s.jersey_hex)}"></i>💧</span>`
                  : `<span class="kit-mini-pair"><i style="background:${esc(s.jersey_hex)}"></i><i style="background:${esc(s.shorts_hex)}"></i></span>`;
              return `
                <div class="kit-sample-chip">
                  ${s.crop_b64 ? `<img src="${s.crop_b64}" alt="">` : ""}
                  ${colorHtml}
                  <button type="button" class="kit-sample-rm" data-rm-role="${rd.key}" data-rm-idx="${si}" title="Entfernen">✕</button>
                </div>
              `;
            }
          )
          .join("");
        return `
          <div class="kit-role-card ${isActive ? "is-active" : ""} ${done ? "is-done" : rd.required ? "is-missing" : "is-opt"}" data-sel-role="${rd.key}" style="--role-col:${rd.color}">
            <strong title="${esc(displayLabel)}">${displayIcon} ${esc(displayLabel)}</strong>
            <span class="kit-role-status">${esc(statusTxt)}</span>
            <div class="kit-samples-row">${thumbs || `<span class="small muted">${isActive ? _t("kit_picker.click_player_now", "Spieler anklicken ↓") : _t("kit_picker.max_three", "1–3 Klicks")}</span>`}</div>
          </div>
        `;
      }).join("");

      rolesEl.querySelectorAll("[data-sel-role]").forEach((card) => {
        card.addEventListener("click", (ev) => {
          if (ev.target.closest("[data-rm-role]")) return;
          kpActiveRole = card.dataset.selRole;
          renderKitPicker();
        });
      });
      rolesEl.querySelectorAll("[data-rm-role]").forEach((btn) => {
        btn.addEventListener("click", (ev) => {
          ev.stopPropagation();
          const r = btn.dataset.rmRole;
          const si = Number(btn.dataset.rmIdx);
          kp[r].splice(si, 1);
          kpActiveRole = r;
          renderKitPicker();
          renderDraftList();
        });
      });
    }

    // Smart Pipette Mode visibility, guided banner & crosshair stage
    const missingRoles = getMissingRoles(kp);
    const allRolesFilled = missingRoles.length === 0;
    if (allRolesFilled && kpPipetteMode) {
      kpPipetteMode = false;
    }
    const pipBtn = document.getElementById("btnKitPipetteToggle");
    if (pipBtn) {
      pipBtn.classList.toggle("hidden", allRolesFilled);
      pipBtn.classList.toggle("is-active", kpPipetteMode && !allRolesFilled);
      pipBtn.setAttribute("aria-pressed", kpPipetteMode && !allRolesFilled ? "true" : "false");
    }
    const pipBanner = document.getElementById("kitPipetteBanner");
    const stageWrap = document.getElementById("kitStageWrap");
    const activeRoleDef = ROLE_DEFS.find((r) => r.key === kpActiveRole) || ROLE_DEFS[0];
    const activeRoleIcon = activeRoleDef.key === "own" ? labels.ownIcon : activeRoleDef.icon;
    const activeRoleLabel = getRoleDisplayLabel(activeRoleDef, labels);
    if (stageWrap) {
      stageWrap.classList.toggle("is-pipette-active", kpPipetteMode && !allRolesFilled);
      stageWrap.style.setProperty("--role-col", activeRoleDef.color || "#38bdf8");
    }
    if (pipBanner) {
      const showBanner = kpPipetteMode && !allRolesFilled;
      pipBanner.classList.toggle("hidden", !showBanner);
      if (showBanner) {
        pipBanner.style.setProperty("--role-col", activeRoleDef.color || "#38bdf8");
        const titleEl = document.getElementById("kitPipetteBannerTitle");
        const hintEl = document.getElementById("kitPipetteBannerHint");
        const pillsEl = document.getElementById("kitPipetteRolePills");
        if (titleEl) {
          titleEl.textContent = `💧 ${_t("kit_picker.pipette_active_for", "Pipette aktiv für:")} ${activeRoleIcon} ${activeRoleLabel}`;
        }
        if (hintEl) {
          hintEl.textContent = _t(
            "kit_picker.pipette_instruction",
            "Tippe jetzt 1× genau auf die Mitte des Trikots dieses Spielers im Bild – nicht auf Boden, Wand oder Zuschauer. Danach schaltet sich die Pipette automatisch wieder ab."
          );
        }
        if (pillsEl) {
          const pillRoles = missingRoles.includes(kpActiveRole)
            ? missingRoles
            : [kpActiveRole, ...missingRoles];
          const switchPrefix = `<span class="small muted" style="align-self:center;margin-right:2px">${esc(_t("kit_picker.pipette_switch_role", "Rolle:"))}</span>`;
          pillsEl.innerHTML =
            switchPrefix +
            pillRoles
              .map((rk) => {
                const rd = ROLE_DEFS.find((r) => r.key === rk);
                if (!rd) return "";
                const rIcon = rd.key === "own" ? labels.ownIcon : rd.icon;
                const rLbl = getRoleDisplayLabel(rd, labels);
                return `<button type="button" class="kit-pipette-role-pill ${rk === kpActiveRole ? "is-active" : ""}" data-pip-role="${rk}" style="--pill-col:${rd.color}">${rIcon} ${esc(rLbl)}</button>`;
              })
              .join("");
          pillsEl.querySelectorAll("[data-pip-role]").forEach((btn) => {
            btn.addEventListener("click", () => {
              kpActiveRole = btn.dataset.pipRole;
              renderKitPicker();
            });
          });
        }
      }
    }

    // Scene buttons (1..4)
    const scEl = document.getElementById("kitSceneButtons");
    const scTimes = Array.isArray(prev?.scene_times) ? prev.scene_times : [];
    if (scEl) {
      scEl.innerHTML = scTimes
        .map(
          (t, i) =>
            `<button type="button" class="sm ${i === curScene ? "primary" : ""}" data-kp-scene="${i}">${_t("kit_picker.scene_label", "Bild")} ${i + 1} (${fmtClock(t)})</button>`
        )
        .join("");
      scEl.querySelectorAll("[data-kp-scene]").forEach((btn) => {
        btn.addEventListener("click", () => {
          closeBoxPopover();
          loadPreviewForDraft(d, Number(btn.dataset.kpScene));
        });
      });
    }

    // Spectator filtered chip & Restore deleted chip
    const specEl = document.getElementById("kitSpectatorChip");
    const specCnt = Number(prev?.spectators_filtered || 0);
    if (specEl) {
      specEl.classList.toggle("hidden", specCnt <= 0);
      specEl.textContent = `🚫 ${specCnt} ${_t("kit_picker.spectators_hidden", "sitzende Zuschauer ausgeblendet")}`;
    }
    const restoreBtn = document.getElementById("btnKitRestoreDeleted");
    const delCount = (kp.excluded_keys || []).length;
    if (restoreBtn) {
      restoreBtn.classList.toggle("hidden", delCount <= 0);
      restoreBtn.textContent = `🗑 ${delCount} ${_t("kit_picker.deleted_chip", "gelöscht")} · ↺`;
    }

    // Bottom Cut Slider
    const cutSlider = document.getElementById("kitBottomCutSlider");
    const cutVal = document.getElementById("kitBottomCutVal");
    const cutMask = document.getElementById("kitBottomCutMask");
    const cutPct = Math.round(Number(kp.bottom_cut_y ?? 1.0) * 100);
    if (cutSlider) cutSlider.value = String(cutPct);
    if (cutVal) cutVal.textContent = cutPct >= 99 ? _t("kit_picker.cut_off", "Aus") : `${100 - cutPct} %`;
    if (cutMask) {
      cutMask.classList.toggle("hidden", cutPct >= 99);
      cutMask.style.top = `${cutPct}%`;
    }

    // Stage image + Live SVG/Div boxes
    const imgEl = document.getElementById("kitStageImg");
    const overlayEl = document.getElementById("kitOverlayLayer");
    if (imgEl && prev?.preview_url) {
      if (imgEl.getAttribute("data-src-url") !== prev.preview_url) {
        imgEl.setAttribute("data-src-url", prev.preview_url);
        imgEl.src = prev.preview_url;
      }
    }
    if (overlayEl) {
      const players = (Array.isArray(prev?.players) ? prev.players : []).filter(
        (p) => !kp.excluded_keys.includes(makeSampleKey(curScene, p.id))
      );
      overlayEl.innerHTML = players
        .map((p) => {
          const sk = makeSampleKey(curScene, p.id);
          const liveRole = classifyLivePlayer(p, kp, curScene);
          const isPinned = Boolean(findSampleRoleByKey(kp, sk));
          const badgeTxt =
            liveRole === "own" ? labels.ownIcon :
            liveRole === "opponent" ? "🎯" :
            liveRole === "gk" ? "🧤" :
            liveRole === "opp_gk" ? "🧤" :
            liveRole === "referee" ? "🦓" :
            liveRole === "cut" ? "✂" : "";
          const cls = [
            "kit-player-box",
            liveRole ? `is-${liveRole}` : "",
            isPinned ? "is-pinned" : "",
            kpPopoverPlayerId === Number(p.id) ? "is-popover-open" : "",
          ].filter(Boolean).join(" ");
          return `
            <div role="button" tabindex="0"
              class="${cls}"
              data-kp-player="${p.id}"
              style="left:${(p.x * 100).toFixed(2)}%;top:${(p.y * 100).toFixed(2)}%;width:${(p.w * 100).toFixed(2)}%;height:${(p.h * 100).toFixed(2)}%"
              title="Trikot ${esc(p.jersey_hex)} / Hose ${esc(p.shorts_hex)}${liveRole ? " – klicken zum Neu-Zuordnen/Löschen" : " – klicken zum Zuordnen"}">
              ${badgeTxt ? `<span class="kit-box-badge">${badgeTxt}</span>` : ""}
              <button type="button" class="kit-box-del" data-kp-del-player="${p.id}" title="${esc(_t("kit_picker.delete_box", "Box löschen (Zuschauer / ignorieren)"))}">✕</button>
            </div>
          `;
        })
        .join("");

      overlayEl.querySelectorAll("[data-kp-del-player]").forEach((delBtn) => {
        delBtn.addEventListener("click", (ev) => {
          ev.stopPropagation();
          const pid = Number(delBtn.dataset.kpDelPlayer);
          const p = (prev?.players || []).find((x) => Number(x.id) === pid);
          if (p) excludePlayerBox(p, curScene);
        });
      });

      overlayEl.querySelectorAll("[data-kp-player]").forEach((boxEl) => {
        boxEl.addEventListener("click", (ev) => {
          if (ev.target.closest("[data-kp-del-player]")) return;
          ev.stopPropagation();
          const pid = Number(boxEl.dataset.kpPlayer);
          const p = (prev?.players || []).find((x) => Number(x.id) === pid);
          if (!p) return;
          const liveRole = classifyLivePlayer(p, kp, curScene);
          if (liveRole && liveRole !== "deleted") {
            openBoxPopover(p, curScene);
          } else {
            addSampleToRole(p, kpActiveRole, { sceneIdx: curScene });
          }
        });
        boxEl.addEventListener("contextmenu", (ev) => {
          ev.preventDefault();
          ev.stopPropagation();
          const pid = Number(boxEl.dataset.kpPlayer);
          const p = (prev?.players || []).find((x) => Number(x.id) === pid);
          if (p) openBoxPopover(p, curScene);
        });
      });
    }

    // Quick Cutouts Strip (real enlarged player photos, hides deleted boxes!)
    const stripEl = document.getElementById("kitCutoutsStrip");
    if (stripEl) {
      const clusters = (Array.isArray(prev?.clusters) ? prev.clusters : []).filter((cl) => {
        const repId = Number(cl.sample_player_id);
        return !kp.excluded_keys.includes(makeSampleKey(curScene, repId));
      });
      if (!clusters.length) {
        stripEl.innerHTML = `<span class="small muted">${esc(_t("kit_picker.no_players_scene", "Keine bewegten Spieler erkannt – klicke oben „🔄 Andere Szene“."))}</span>`;
      } else {
        stripEl.innerHTML = clusters
          .map((cl) => {
            const liveRole = classifyLivePlayer({ ...cl, id: cl.sample_player_id }, kp, curScene);
            return `
              <button type="button" class="kit-cutout-card ${liveRole ? `is-${liveRole}` : ""}" data-kp-cluster="${cl.sample_player_id}">
                ${cl.sample_crop_b64 ? `<img src="${cl.sample_crop_b64}" alt="">` : ""}
                <div class="row" style="justify-content:center;gap:5px">
                  <span class="kit-mini-pair"><i style="background:${esc(cl.jersey_hex)}"></i><i style="background:${esc(cl.shorts_hex)}"></i></span>
                  <span class="small" style="font-weight:700">${cl.count}×</span>
                </div>
              </button>
            `;
          })
          .join("");
        stripEl.querySelectorAll("[data-kp-cluster]").forEach((btn) => {
          btn.addEventListener("click", () => {
            const pid = Number(btn.dataset.kpCluster);
            const p = (prev?.players || []).find((x) => Number(x.id) === pid);
            if (!p) return;
            const liveRole = classifyLivePlayer(p, kp, curScene);
            if (liveRole && liveRole !== "deleted") openBoxPopover(p, curScene);
            else addSampleToRole(p, kpActiveRole, { sceneIdx: curScene });
          });
        });
      }
    }
  }

  // ---------------- Queue List & Controls ----------------

  function renderQueueList() {
    const box = document.getElementById("prepQueueList");
    const wlBadge = document.getElementById("prepWakeLockBadge");
    if (wlBadge) wlBadge.classList.toggle("hidden", !queueStatus?.wake_lock_active);
    const throttleBadge = document.getElementById("prepThrottleBadge");
    if (throttleBadge) throttleBadge.classList.toggle("hidden", !queueStatus?.playback_throttled);
    if (!box) return;
    const items = queueStatus?.items || [];
    if (items.length === 0) {
      box.innerHTML = `<div class="small muted">${esc(_t("prep.queue_empty", "Aktuell keine Videos in der Warteschlange."))}</div>`;
      return;
    }

    box.innerHTML = items
      .map((it) => {
        const pct = Math.round(Number(it.progress_pct || 0));
        const st = it.status;
        const statusCls = st === "completed" ? "green" : st === "running" ? "blue" : st === "paused" ? "gold" : st === "failed" ? "red" : "muted";
        const stLabel =
          st === "completed" ? "✅ Fertig" :
          st === "running" ? `⏳ ${pct} %` :
          st === "paused" ? `⏸ ${fmtClock(it.checkpoint_sec)}` :
          st === "queued" ? "🕒 Wartet" :
          st === "failed" ? "⚠ Fehler" : st;

        let actions = "";
        if (st === "running" || st === "queued") {
          actions += `<button type="button" class="sm" data-pq-pause="${it.id}">⏸ Pause</button>`;
        } else if (st === "paused" || st === "failed") {
          actions += `<button type="button" class="primary sm" data-pq-resume="${it.id}">▶ Weiter</button>`;
        }
        actions += `<button type="button" class="ghost sm" data-pq-del="${it.id}" title="Aus Liste entfernen">🗑</button>`;

        const subParts = [scopeLabel(it.scope)];
        const hLabel = it.is_neutral_scouting
          ? (it.home_club || "Team A")
          : (it.team_club || it.team_name || it.home_club || "");
        if (hLabel && it.opponent_club) subParts.push(`${it.is_neutral_scouting ? "🔍 " : ""}${hLabel} vs. ${it.opponent_club}`);
        else if (it.opponent_club) subParts.push(it.opponent_club);
        else if (hLabel) subParts.push(hLabel);
        if (it.opponent_team_level) subParts.push(it.opponent_team_level);
        if (it.error) subParts.push(it.error);
        const npExcl = it.summary?.stage_b?.excluded_non_players || 0;
        if (st === "completed" && npExcl > 0) subParts.push(`${npExcl} Nicht-Spieler ausgeblendet`);

        return `
          <div class="prep-queue-row">
            <div class="row" style="justify-content:space-between;gap:8px">
              <div style="min-width:0;flex:1">
                <div class="small" style="font-weight:700;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(it.video_title)}</div>
                <div class="small muted">${esc(subParts.join(" · "))}</div>
              </div>
              <span class="pillar-status-pill is-${statusCls}">${esc(stLabel)}</span>
              <div class="row" style="gap:4px">${actions}</div>
            </div>
            ${st === "running" || st === "paused" ? `<div class="progress-bar" style="height:5px;margin-top:5px"><div class="progress-fill" style="width:${pct}%"></div></div>` : ""}
          </div>
        `;
      })
      .join("");

    box.querySelectorAll("[data-pq-pause]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        await window.DavidAPI.pausePrepItem(Number(btn.dataset.pqPause));
        await refreshStatus();
      });
    });
    box.querySelectorAll("[data-pq-resume]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const wl = Boolean(document.getElementById("prepWakeLockChk")?.checked);
        await window.DavidAPI.resumePrepItem(Number(btn.dataset.pqResume), wl);
        ensurePolling();
        await refreshStatus();
      });
    });
    box.querySelectorAll("[data-pq-del]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        await window.DavidAPI.deletePrepItem(Number(btn.dataset.pqDel));
        await refreshStatus();
      });
    });
  }

  async function pickMultipleFromPC() {
    const btn = document.getElementById("btnPrepPickFiles");
    if (btn) btn.disabled = true;
    try {
      const res = await window.DavidAPI.pickNativeFiles();
      if (!res?.ok && res?.error) {
        toast(res.error, "error");
        return;
      }
      const paths = res?.paths || [];
      if (paths.length === 0) return;
      const curState = getState?.() || {};
      let linked = 0;
      let reused = 0;
      for (const fp of paths) {
        try {
          const vid = await window.DavidAPI.linkVideo({ file_path: fp, team_id: curState.teamId || null });
          if (vid.already_exists) reused += 1;
          addVideoToDraft(vid);
          linked += 1;
        } catch (err) {
          toast(err.message || `Fehler bei ${fp}`, "error");
        }
      }
      if (linked > 0) {
        toast(
          reused > 0
            ? `📥 ${linked} Video(s) geladen (${reused} bereits im Archiv – kein Duplikat angelegt).`
            : `📥 ${linked} Video(s) hinzugefügt – beste Spielszene wird gesucht.`,
          "success"
        );
      }
    } finally {
      if (btn) btn.disabled = false;
    }
  }

  async function openArchivePicker() {
    const box = document.getElementById("prepArchivePicker");
    if (!box) return;
    if (!box.classList.contains("hidden")) {
      box.classList.add("hidden");
      return;
    }
    try {
      const vids = await window.DavidAPI.listVideos();
      box.innerHTML = vids.length
        ? vids
            .map((v) => {
              const badge = v.analysis_status === "indexed" ? "Index ✓" : v.analysis_status === "partial" ? "Pausiert" : "";
              return `<button type="button" class="prep-arch-item" data-pick-vid="${v.id}"><span>${esc(v.title)}</span><span class="small muted">${esc(badge)}</span></button>`;
            })
            .join("")
        : `<div class="small muted">${esc(_t("prep.no_archive_videos", "Noch keine Videos im Archiv."))}</div>`;
      box.querySelectorAll("[data-pick-vid]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const v = vids.find((x) => Number(x.id) === Number(btn.dataset.pickVid));
          if (v) addVideoToDraft(v);
        });
      });
      box.classList.remove("hidden");
    } catch (err) {
      toast(err.message || "Archiv konnte nicht geladen werden.", "error");
    }
  }

  function stripB64ForApi(kp) {
    const cleanList = (arr) =>
      (arr || []).map((s) => ({
        jersey_hex: s.jersey_hex,
        shorts_hex: s.shorts_hex,
        jersey_lab: s.jersey_lab,
        shorts_lab: s.shorts_lab,
        shorts_valid: s.shorts_valid !== false,
      }));
    return {
      own: cleanList(kp?.own),
      gk: cleanList(kp?.gk),
      opponent: cleanList(kp?.opponent),
      opp_gk: cleanList(kp?.opp_gk),
      referee: cleanList(kp?.referee),
      non_player: cleanList(kp?.non_player),
      ignored_zones: (kp?.ignored_zones || []).map((z) => ({
        x: Number(z.x),
        y: Number(z.y),
        w: Number(z.w),
        h: Number(z.h),
      })),
      bottom_cut_y: Number(kp?.bottom_cut_y ?? 1.0),
    };
  }

  async function startQueueFromDrafts() {
    if (draftItems.length === 0) return;
    const skipPauses = Boolean(document.getElementById("prepSkipPausesChk")?.checked);
    const excludeNp = Boolean(document.getElementById("prepExcludeNpChk")?.checked);
    const wakeLock = Boolean(document.getElementById("prepWakeLockChk")?.checked);
    const cpuProfile = document.getElementById("prepCpuProfileSelect")?.value || "balanced";

    const payloadItems = draftItems.map((d) => {
      const kp = stripB64ForApi(ensureKitProfiles(d));
      return {
        video_id: d.video.id,
        scope: d.scope,
        target_jerseys: d.targetJerseys,
        team_id: d.isNeutralScouting ? null : (d.teamId || null),
        is_neutral_scouting: Boolean(d.isNeutralScouting),
        home_club: d.isNeutralScouting ? d.homeClub : "",
        home_team_level: d.isNeutralScouting ? d.homeLevel : "",
        own_color_hex: kp.own[0]?.jersey_hex || "",
        opponent_color_hex: kp.opponent[0]?.jersey_hex || "",
        referee_color_hex: kp.referee[0]?.jersey_hex || "",
        kit_profiles: kp,
        opponent_club: d.club,
        opponent_team_level: d.level,
        match_date: d.matchDate,
        skip_pauses: skipPauses,
        exclude_non_players: excludeNp,
        cpu_profile: cpuProfile,
        force_reanalyze: Boolean(d.forceReanalyze),
      };
    });

    try {
      const qRes = await window.DavidAPI.enqueuePrepVideos({
        items: payloadItems,
        wake_lock: wakeLock,
        auto_start: true,
      });
      const skippedCount = Array.isArray(qRes?.skipped_up_to_date) ? qRes.skipped_up_to_date.length : 0;
      draftItems = [];
      renderDraftList();
      ensurePolling();
      await refreshStatus();
      if (skippedCount > 0 && !(qRes?.enqueued_ids || []).length) {
        toast(`✅ ${skippedCount} Video(s) übersprungen – bereits mit aktueller Erkennung analysiert.`, "success");
      } else if (skippedCount > 0) {
        toast(`🌙 Vorbereitung gestartet (${skippedCount} bereits aktuelle Videos übersprungen).`, "success");
      } else {
        toast(`🌙 ${_t("prep.started_toast", "Vorbereitung läuft im Hintergrund – du kannst jederzeit pausieren oder weiterarbeiten.")}`, "success");
      }
    } catch (err) {
      toast(err.message || "Warteschlange konnte nicht gestartet werden.", "error");
    }
  }

  async function open() {
    const modal = document.getElementById("prepWorkbenchModal");
    if (!modal) return;
    modal.classList.remove("hidden");
    await refreshTeamsAndDirectory();
    renderDraftList();
    await refreshStatus();
    ensurePolling();
  }

  function init(opts = {}) {
    onQueueUpdated = opts.onQueueUpdated || onQueueUpdated;
    onTeamsChanged = opts.onTeamsChanged || onTeamsChanged;
    toast = opts.toast || toast;
    getState = opts.getState || getState;

    document.getElementById("btnPrepPickFiles")?.addEventListener("click", pickMultipleFromPC);
    document.getElementById("btnPrepPickArchive")?.addEventListener("click", openArchivePicker);
    document.getElementById("btnPrepToggleLeagueArchive")?.addEventListener("click", async () => {
      const drawer = document.getElementById("prepLeagueArchiveDrawer");
      if (!drawer) return;
      if (!drawer.classList.contains("hidden")) {
        drawer.classList.add("hidden");
        return;
      }
      if (!clubDirectory?.items?.length) await refreshTeamsAndDirectory();
      drawer.classList.remove("hidden");
      renderLeagueArchiveDrawer();
    });
    document.getElementById("btnPrepStartQueue")?.addEventListener("click", startQueueFromDrafts);
    document.getElementById("btnPrepPauseAll")?.addEventListener("click", async () => {
      await window.DavidAPI.pausePrepQueue();
      await refreshStatus();
      toast(_t("prep.paused_toast", "Warteschlange pausiert – Fortschritt ist sicher gespeichert."));
    });
    document.getElementById("btnPrepResumeAll")?.addEventListener("click", async () => {
      const wl = Boolean(document.getElementById("prepWakeLockChk")?.checked);
      await window.DavidAPI.startPrepQueue(wl);
      ensurePolling();
      await refreshStatus();
    });

    // Kit-Picker Studio bindings
    document.getElementById("btnKitPipetteToggle")?.addEventListener("click", () => {
      setPipetteMode(!kpPipetteMode);
    });
    document.getElementById("btnKitPipetteCancel")?.addEventListener("click", () => {
      setPipetteMode(false);
    });
    document.getElementById("kitStageImg")?.addEventListener("click", (ev) => {
      if (kpPipetteMode) {
        ev.stopPropagation();
        samplePipetteAtEvent(ev);
      }
    });
    document.querySelectorAll('[data-close="kitPickerModal"]').forEach((btn) => {
      btn.addEventListener("click", () => {
        kpPipetteMode = false;
        closeBoxPopover();
      });
    });
    document.addEventListener("keydown", (ev) => {
      if (ev.key === "Escape" && isKitPickerOpen() && kpPipetteMode) {
        ev.stopPropagation();
        setPipetteMode(false);
      }
    });
    document.getElementById("btnKitNextScene")?.addEventListener("click", () => {
      const d = draftItems[kpDraftIdx];
      if (!d || kpLoading) return;
      const scTimes = d.preview?.scene_times || [];
      const nextIdx = scTimes.length > 1 ? ((Number(d.preview?.scene_index || 0) + 1) % scTimes.length) : 0;
      loadPreviewForDraft(d, nextIdx);
    });
    document.getElementById("kitBottomCutSlider")?.addEventListener("input", (ev) => {
      const d = draftItems[kpDraftIdx];
      if (!d) return;
      const kp = ensureKitProfiles(d);
      kp.bottom_cut_y = Math.max(0.55, Math.min(1.0, Number(ev.target.value) / 100.0));
      renderKitPicker();
    });
    document.getElementById("btnKitResetAll")?.addEventListener("click", () => {
      const d = draftItems[kpDraftIdx];
      if (!d) return;
      d.kitProfiles = emptyKitProfiles();
      kpActiveRole = "own";
      kpPipetteMode = false;
      closeBoxPopover();
      renderKitPicker();
      renderDraftList();
    });
    document.getElementById("btnKitRestoreDeleted")?.addEventListener("click", () => {
      const d = draftItems[kpDraftIdx];
      if (!d) return;
      const kp = ensureKitProfiles(d);
      kp.excluded_keys = [];
      kp.ignored_zones = [];
      kp.non_player = [];
      closeBoxPopover();
      renderKitPicker();
      renderDraftList();
      toast(_t("kit_picker.restored_toast", "↺ Gelöschte Boxen wiederhergestellt."));
    });
    document.getElementById("kitStageWrap")?.addEventListener("click", (ev) => {
      if (kpPipetteMode) return;
      if (!ev.target.closest("#kitBoxPopover") && !ev.target.closest(".kit-player-box")) {
        closeBoxPopover();
      }
    });
    document.getElementById("btnKitApply")?.addEventListener("click", () => {
      kpPipetteMode = false;
      closeBoxPopover();
      document.getElementById("kitPickerModal")?.classList.add("hidden");
      renderDraftList();
      const d = draftItems[kpDraftIdx];
      if (d) {
        const r = computeReadiness(ensureKitProfiles(d));
        toast(`✓ ${r.shortLabel}`, r.pct >= 85 ? "success" : "");
      }
    });
    document.getElementById("btnKitMisclickYes")?.addEventListener("click", () => {
      if (kpPendingMisclick) {
        addSampleToRole(kpPendingMisclick.player, kpPendingMisclick.role, {
          bypassGuard: true,
          sceneIdx: kpPendingMisclick.sceneIdx,
          sampleKey: kpPendingMisclick.sampleKey,
          source: kpPendingMisclick.source,
        });
      }
    });
    document.getElementById("btnKitMisclickNo")?.addEventListener("click", () => {
      kpPendingMisclick = null;
      document.getElementById("kitMisclickBanner")?.classList.add("hidden");
    });
  }

  return {
    init,
    open,
    openKitPicker,
    refreshStatus,
    addVideoToDraft,
    getStatus: () => queueStatus,
  };
})();
