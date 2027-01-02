/* DAVID 1.0 - REST API client (zero external dependencies) */
window.DavidAPI = (() => {
  const DEFAULT_TIMEOUT_MS = 30000;
  const DOWNLOAD_TIMEOUT_MS = 120000;
  const UPLOAD_TIMEOUT_MS = 600000;
  const REPEAT_GUARD_MS = 250;
  const SLOW_API_THRESHOLD_MS = 2500;

  const inFlightMutations = new Map();
  const lastMutationAt = new Map();

  function safeApiPath(rawUrl) {
    try {
      const s = String(rawUrl || "");
      const qIdx = s.indexOf("?");
      return (qIdx >= 0 ? s.slice(0, qIdx) : s).slice(0, 180);
    } catch (_e) {
      return "/api/unknown";
    }
  }

  function recordApiTelemetry(method, url, status, durationMs, ok, errObj = null, message = "") {
    const path = safeApiPath(url);
    if (path === "/api/system/client-log") return;
    if (ok && durationMs <= SLOW_API_THRESHOLD_MS) return;
    try {
      window.DavidGuard?.recordApiEvent?.({
        method: String(method || "GET").toUpperCase(),
        path,
        status: Number(status || 0),
        durationMs: Math.round(Number(durationMs || 0)),
        ok: Boolean(ok),
        errorId: errObj?.error_id || errObj?.errorId || "",
        message: String(message || "").slice(0, 220),
      });
    } catch (_e) {
      // never fail API call due to telemetry
    }
  }

  function getActiveLang() {
    return window.DavidI18n?.getLang?.() || "de";
  }

  function langHeaders() {
    const lang = getActiveLang();
    return { "Accept-Language": lang, "X-David-Lang": lang };
  }

  function buildErrorFromResponse(res, errObj, fallback) {
    const detail = errObj?.detail || errObj?.message || fallback;
    return new Error(detail);
  }

  function extractFilenameFromCD(cdHeader, fallbackFilename) {
    const cd = String(cdHeader || "");
    const utf8Match = cd.match(/filename\*\s*=\s*UTF-8''([^;\s]+)/i);
    if (utf8Match && utf8Match[1]) {
      try {
        const decoded = decodeURIComponent(utf8Match[1].replace(/^"|"$/g, "")).trim();
        if (decoded) return decoded;
      } catch (_e) {
        // fallback below
      }
    }
    const quotedMatch = cd.match(/filename\s*=\s*"([^"]+)"/i);
    if (quotedMatch && quotedMatch[1]) return quotedMatch[1].trim();
    const plainMatch = cd.match(/filename\s*=\s*([^;\s]+)/i);
    if (plainMatch && plainMatch[1]) return plainMatch[1].replace(/^"|"$/g, "").trim();
    return fallbackFilename;
  }

  function pruneLastMutationAt(now) {
    if (lastMutationAt.size <= 100) return;
    for (const [k, ts] of lastMutationAt.entries()) {
      if (now - ts > 5000) lastMutationAt.delete(k);
    }
  }

  async function request(url, options = {}) {
    const {
      timeoutMs = DEFAULT_TIMEOUT_MS,
      allowRepeat = false,
      headers: customHeaders,
      ...restOptions
    } = options;
    const method = String(restOptions.method || "GET").toUpperCase();
    const isMutating = method === "POST" || method === "PUT" || method === "DELETE";
    const bodyKey = typeof restOptions.body === "string" ? restOptions.body : "";
    const guardKey = `${method}:${url}:${bodyKey}`;

    if (isMutating && !allowRepeat) {
      const existing = inFlightMutations.get(guardKey);
      if (existing) {
        return existing;
      }
      const prevTs = lastMutationAt.get(guardKey) || 0;
      if (Date.now() - prevTs < REPEAT_GUARD_MS) {
        const dupErr = new Error("Aktion wurde gerade erst ausgeführt – bitte einen Moment warten.");
        dupErr.isDuplicateGuard = true;
        dupErr.code = "DUPLICATE_GUARD";
        throw dupErr;
      }
    }

    const execute = async () => {
      const startedAt = Date.now();
      const controller = typeof AbortController !== "undefined" ? new AbortController() : null;
      const timer = controller && timeoutMs > 0
        ? setTimeout(() => controller.abort(), timeoutMs)
        : null;
      const opts = {
        headers: { "Content-Type": "application/json", ...langHeaders(), ...(customHeaders || {}) },
        ...restOptions,
        signal: restOptions.signal || (controller ? controller.signal : undefined),
      };
      try {
        const res = await fetch(url, opts);
        const durationMs = Date.now() - startedAt;
        if (!res.ok) {
          let errObj = null;
          try {
            errObj = await res.json();
          } catch (_e) {
            // ignore JSON parse error
          }
          const builtErr = buildErrorFromResponse(res, errObj, `HTTP ${res.status}`);
          recordApiTelemetry(method, url, res.status, durationMs, false, errObj, builtErr.message);
          builtErr.recordedTelemetry = true;
          throw builtErr;
        }
        recordApiTelemetry(method, url, res.status, durationMs, true, null, "");
        const contentType = res.headers.get("content-type") || "";
        if (contentType.includes("application/json")) return await res.json();
        return await res.text();
      } catch (err) {
        const durationMs = Date.now() - startedAt;
        if (err && err.name === "AbortError") {
          const tErr = new Error("Zeitüberschreitung: Der Server hat nicht rechtzeitig geantwortet.");
          tErr.isTimeout = true;
          recordApiTelemetry(method, url, 0, durationMs, false, null, "Timeout");
          throw tErr;
        }
        if (err && !/HTTP \d+/.test(String(err.message || "")) && !err.recordedTelemetry) {
          recordApiTelemetry(method, url, 0, durationMs, false, null, err.message || "Network error");
        }
        throw err;
      } finally {
        if (timer) clearTimeout(timer);
      }
    };

    if (!isMutating || allowRepeat) {
      return execute();
    }

    const promise = execute().finally(() => {
      inFlightMutations.delete(guardKey);
      const now = Date.now();
      lastMutationAt.set(guardKey, now);
      pruneLastMutationAt(now);
    });
    inFlightMutations.set(guardKey, promise);
    return promise;
  }

  async function downloadPost(url, payload, fallbackFilename = "download.csv", options = {}) {
    const startedAt = Date.now();
    const timeoutMs = Number(options.timeoutMs || DOWNLOAD_TIMEOUT_MS);
    const controller = typeof AbortController !== "undefined" ? new AbortController() : null;
    const timer = controller && timeoutMs > 0
      ? setTimeout(() => controller.abort(), timeoutMs)
      : null;
    try {
      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...langHeaders() },
        body: JSON.stringify(payload || {}),
        signal: controller ? controller.signal : undefined,
      });
      const durationMs = Date.now() - startedAt;
      if (!res.ok) {
        let errObj = null;
        try {
          errObj = await res.json();
        } catch (_e) {
          // ignore JSON parse error
        }
        const builtErr = buildErrorFromResponse(res, errObj, `HTTP ${res.status}`);
        recordApiTelemetry("POST", url, res.status, durationMs, false, errObj, builtErr.message);
        builtErr.recordedTelemetry = true;
        throw builtErr;
      }
      recordApiTelemetry("POST", url, res.status, durationMs, true, null, "");
      const blob = await res.blob();
      const cd = res.headers.get("content-disposition") || "";
      const filename = extractFilenameFromCD(cd, fallbackFilename);
      const objUrl = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = objUrl;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(objUrl), 2500);
      return { filename, size: blob.size };
    } catch (err) {
      const durationMs = Date.now() - startedAt;
      if (err && err.name === "AbortError") {
        const tErr = new Error("Zeitüberschreitung beim Download.");
        tErr.isTimeout = true;
        recordApiTelemetry("POST", url, 0, durationMs, false, null, "Download timeout");
        throw tErr;
      }
      throw err;
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  function uploadVideoRaw(file, meta = {}, onProgress = null) {
    return new Promise((resolve, reject) => {
      const params = new URLSearchParams({
        filename: file.name || "video.mp4",
        title: meta.title || (file.name || "video").replace(/\.[^.]+$/, ""),
      });
      if (meta.team_id) params.set("team_id", String(meta.team_id));
      if (meta.opponent) params.set("opponent", meta.opponent);
      if (meta.match_date) params.set("match_date", meta.match_date);
      if (Array.isArray(meta.labels) && meta.labels.length > 0) {
        params.set("labels", meta.labels.join(","));
      }
      if (file && typeof file.lastModified === "number" && file.lastModified > 0) {
        params.set("file_mtime", String(Math.floor(file.lastModified / 1000)));
      }

      const xhr = new XMLHttpRequest();
      xhr.open("POST", `/api/videos/upload?${params.toString()}`);
      xhr.timeout = UPLOAD_TIMEOUT_MS;
      xhr.setRequestHeader("Content-Type", "application/octet-stream");
      const activeLang = getActiveLang();
      xhr.setRequestHeader("Accept-Language", activeLang);
      xhr.setRequestHeader("X-David-Lang", activeLang);
      if (onProgress && xhr.upload) {
        xhr.upload.onprogress = (ev) => {
          if (ev.lengthComputable) onProgress(Math.round((ev.loaded / ev.total) * 100));
        };
      }
      xhr.onload = () => {
        if (xhr.status >= 200 && xhr.status < 300) {
          try {
            resolve(JSON.parse(xhr.responseText));
          } catch (e) {
            reject(e);
          }
        } else {
          try {
            const err = JSON.parse(xhr.responseText);
            reject(new Error(err.detail || `Upload fehlgeschlagen (${xhr.status})`));
          } catch (_e) {
            reject(new Error(`Upload fehlgeschlagen (${xhr.status})`));
          }
        }
      };
      xhr.onerror = () => reject(new Error("Netzwerkfehler beim Video-Upload."));
      xhr.ontimeout = () => reject(new Error("Zeitüberschreitung beim Video-Upload (10 Min.)."));
      xhr.send(file);
    });
  }

  return {
    health: () => request("/api/health"),
    getI18nBundle: (lang) => request(`/api/i18n/${encodeURIComponent(lang)}`),
    getPreferences: () => request("/api/preferences"),
    savePreferences: (data) => request("/api/preferences", { method: "PUT", body: JSON.stringify(data) }),

    getSettings: () => request("/api/settings"),
    updateSettings: (patch) => request("/api/settings", { method: "PUT", body: JSON.stringify(patch || {}) }),

    getHardwareCheck: (benchmark = true) =>
      request(`/api/system/hardware-check?benchmark=${benchmark ? "true" : "false"}`, { timeoutMs: 45000 }),
    runAutoTune: (data = {}) =>
      request("/api/system/auto-tune", { method: "POST", body: JSON.stringify(data || {}), timeoutMs: 45000 }),
    getStorageSummary: () => request("/api/system/storage-summary"),
    purgeCache: (targets) =>
      request("/api/system/purge-cache", { method: "POST", body: JSON.stringify({ targets: Array.isArray(targets) ? targets : [] }) }),
    getSystemDoctor: () => request("/api/system/doctor", { timeoutMs: 45000 }),
    runAutoRepair: () => request("/api/system/doctor/repair", { method: "POST", body: JSON.stringify({}), timeoutMs: 60000 }),
    listBackups: () => request("/api/system/backups"),
    createBackup: () => request("/api/system/backups", { method: "POST", body: JSON.stringify({}) }),
    restoreBackup: (filename) =>
      request(`/api/system/backups/${encodeURIComponent(filename)}/restore`, { method: "POST", body: JSON.stringify({}) }),
    getSystemLogs: (lines = 200) => request(`/api/system/logs?lines=${encodeURIComponent(lines)}`),
    sendClientLog: (payload) =>
      request("/api/system/client-log", {
        method: "POST",
        body: JSON.stringify(payload || {}),
        timeoutMs: 8000,
        allowRepeat: true,
      }),
    downloadDiagnosticsPack: (payload = {}) =>
      downloadPost("/api/system/diagnostics-pack", payload || {}, "DAVID_Diagnose.zip"),
    generateDebugReport: (data = {}) =>
      request("/api/system/debug-report", {
        method: "POST",
        body: JSON.stringify(data || {}),
        timeoutMs: 30000,
        allowRepeat: true,
      }),
    downloadDebugBundle: (data = {}) =>
      downloadPost("/api/system/debug-bundle", data || {}, "DAVID_AI_Debug.zip"),

    createMobileUploadSession: (data = {}) =>
      request("/api/mobile-upload/session", { method: "POST", body: JSON.stringify(data || {}), allowRepeat: true }),
    getMobileUploadStatus: (token) =>
      request(`/api/mobile-upload/${encodeURIComponent(token)}/status`, { timeoutMs: 10000 }),

    listLiveTagInbox: () => request("/api/live-tags/inbox"),
    deleteLiveTagInbox: (id) =>
      request(`/api/live-tags/inbox/${encodeURIComponent(id)}`, { method: "DELETE" }),
    importLiveTagsToVideo: (videoId, data) =>
      request(`/api/videos/${encodeURIComponent(videoId)}/import-live-tags`, {
        method: "POST",
        body: JSON.stringify(data || {}),
        timeoutMs: 45000,
      }),

    exportTeamStarterPack: (teamId, options = {}) =>
      downloadPost(`/api/teams/${encodeURIComponent(teamId)}/export-starter-pack`, options || {}, "Team_Starter.davidteam"),
    previewTeamStarterPack: (packObj) =>
      request("/api/teams/import-starter-pack/preview", { method: "POST", body: JSON.stringify(packObj || {}) }),
    importTeamStarterPack: (data) =>
      request("/api/teams/import-starter-pack", { method: "POST", body: JSON.stringify(data || {}) }),

    listTeams: () => request("/api/teams"),
    createTeam: (data) => request("/api/teams", { method: "POST", body: JSON.stringify(data) }),
    updateTeam: (id, data) => request(`/api/teams/${id}`, { method: "PUT", body: JSON.stringify(data) }),
    deleteTeam: (id) => request(`/api/teams/${id}`, { method: "DELETE" }),

    listPlayers: (teamId) => request(`/api/teams/${teamId}/players`),
    listAllPlayers: () => request("/api/players/all"),
    createPlayer: (teamId, data) => request(`/api/teams/${teamId}/players`, { method: "POST", body: JSON.stringify(data) }),
    bulkCreatePlayers: (teamId, data) => request(`/api/teams/${teamId}/players/bulk`, { method: "POST", body: JSON.stringify(data) }),
    updatePlayer: (id, data) => request(`/api/players/${id}`, { method: "PUT", body: JSON.stringify(data) }),
    deletePlayer: (id) => request(`/api/players/${id}`, { method: "DELETE" }),

    listPlayerMemberships: (playerId) => request(`/api/players/${playerId}/memberships`),
    addPlayerMembership: (playerId, data) => request(`/api/players/${playerId}/memberships`, { method: "POST", body: JSON.stringify(data) }),
    removePlayerMembership: (playerId, membershipId) => request(`/api/players/${playerId}/memberships/${membershipId}`, { method: "DELETE" }),
    listPlayerVideos: (playerId) => request(`/api/players/${playerId}/videos`),

    listPlays: (teamId, params = {}) => {
      const qs = new URLSearchParams();
      if (params.side) qs.set("side", params.side);
      if (params.opponent_name) qs.set("opponent_name", params.opponent_name);
      const q = qs.toString();
      return request(`/api/teams/${teamId}/plays${q ? `?${q}` : ""}`);
    },
    createPlay: (teamId, data) => request(`/api/teams/${teamId}/plays`, { method: "POST", body: JSON.stringify(data) }),
    updatePlay: (id, data) => request(`/api/plays/${id}`, { method: "PUT", body: JSON.stringify(data) }),
    deletePlay: (id) => request(`/api/plays/${id}`, { method: "DELETE" }),
    suggestPlay: (videoId, data) => request(`/api/videos/${videoId}/suggest-play`, { method: "POST", body: JSON.stringify(data || {}) }),
    playFeedback: (data) => request("/api/plays/feedback", { method: "POST", body: JSON.stringify(data || {}) }),

    pickNativeFile: () => request("/api/system/pick-file", { method: "POST" }),
    pickNativeFolder: () => request("/api/system/pick-folder", { method: "POST" }),
    listVideoLabels: () => request("/api/video-labels"),
    createVideoLabel: (data) => request("/api/video-labels", { method: "POST", body: JSON.stringify(data) }),
    updateVideoLabel: (id, data) => request(`/api/video-labels/${id}`, { method: "PUT", body: JSON.stringify(data) }),
    deleteVideoLabel: (id) => request(`/api/video-labels/${id}`, { method: "DELETE" }),
    compressVideo: (id, data = {}) => request(`/api/videos/${id}/compress`, { method: "POST", body: JSON.stringify(data) }),
    archiveVideo: (id, data = {}) => request(`/api/videos/${id}/archive`, { method: "POST", body: JSON.stringify(data) }),
    fetchVideoLocal: (id) => request(`/api/videos/${id}/fetch-local`, { method: "POST" }),
    releaseVideoLocal: (id, data = {}) => request(`/api/videos/${id}/release-local`, { method: "POST", body: JSON.stringify(data) }),
    reconnectArchiveFolder: (data = {}) => request("/api/archive/reconnect", { method: "POST", body: JSON.stringify(data) }),
    listVideos: () => request("/api/videos"),
    linkVideo: (data) => request("/api/videos/link", { method: "POST", body: JSON.stringify(data) }),
    uploadVideoRaw,
    getVideo: (id) => request(`/api/videos/${id}`),
    updateVideo: (id, data) => request(`/api/videos/${id}`, { method: "PUT", body: JSON.stringify(data) }),
    checkVideoQuality: (id) => request(`/api/videos/${id}/quality-check`, { method: "POST" }),
    saveVideoCalibration: (id, data) => request(`/api/videos/${id}/calibration`, { method: "PUT", body: JSON.stringify(data || {}) }),
    deleteVideo: (id) => request(`/api/videos/${id}`, { method: "DELETE" }),

    getVideoLineup: (videoId) => request(`/api/videos/${videoId}/lineup`),
    saveVideoLineup: (videoId, data) => request(`/api/videos/${videoId}/lineup`, { method: "PUT", body: JSON.stringify(data) }),

    listStints: (videoId) => request(`/api/videos/${videoId}/stints`),
    createStint: (videoId, data) => request(`/api/videos/${videoId}/stints`, { method: "POST", body: JSON.stringify(data) }),
    toggleStint: (videoId, data) => request(`/api/videos/${videoId}/stints/toggle`, { method: "POST", body: JSON.stringify(data) }),
    deleteStint: (stintId) => request(`/api/stints/${stintId}`, { method: "DELETE" }),

    listUnknownPlayers: (videoId, status = "") => {
      const qs = status ? `?status=${encodeURIComponent(status)}` : "";
      return request(`/api/videos/${videoId}/unknown-players${qs}`);
    },
    createUnknownPlayer: (videoId, data) =>
      request(`/api/videos/${videoId}/unknown-players`, { method: "POST", body: JSON.stringify(data) }),
    resolveUnknownPlayer: (candidateId, data) =>
      request(`/api/unknown-players/${candidateId}/resolve`, { method: "POST", body: JSON.stringify(data) }),
    generateUnknownPlayerGif: (candidateId, data = {}) =>
      request(`/api/unknown-players/${candidateId}/generate-gif`, { method: "POST", body: JSON.stringify(data || {}) }),
    bulkResolveUnknownPlayers: (videoId, data) =>
      request(`/api/videos/${videoId}/unknown-players/bulk-resolve`, { method: "POST", body: JSON.stringify(data || {}) }),

    listClips: (videoId) => request(`/api/videos/${videoId}/clips`),
    createClip: (videoId, data) => request(`/api/videos/${videoId}/clips`, { method: "POST", body: JSON.stringify(data) }),
    updateClip: (id, data) => request(`/api/clips/${id}`, { method: "PUT", body: JSON.stringify(data) }),
    clipFeedback: (id, data) => request(`/api/clips/${id}/feedback`, { method: "POST", body: JSON.stringify(data) }),
    deleteClip: (id) => request(`/api/clips/${id}`, { method: "DELETE" }),

    listDrawings: (videoId) => request(`/api/videos/${videoId}/drawings`),
    createDrawing: (videoId, data) => request(`/api/videos/${videoId}/drawings`, { method: "POST", body: JSON.stringify(data) }),
    updateDrawing: (id, data) => request(`/api/drawings/${id}`, { method: "PUT", body: JSON.stringify(data) }),
    deleteDrawing: (id) => request(`/api/drawings/${id}`, { method: "DELETE" }),

    listMarkers: (videoId) => request(`/api/videos/${videoId}/markers`),
    listTracks: (videoId) => request(`/api/videos/${videoId}/tracks`),

    getCapabilities: () => request("/api/analyzer/capabilities"),
    installStageB: () => request("/api/analyzer/install-stage-b", { method: "POST" }),
    startAnalyze: (videoId, data) => request(`/api/videos/${videoId}/analyze`, { method: "POST", body: JSON.stringify(data) }),
    listJobs: (limit = 20) => request(`/api/jobs?limit=${encodeURIComponent(limit)}`),
    getJob: (jobId) => request(`/api/jobs/${jobId}`),
    cancelJob: (jobId) => request(`/api/jobs/${jobId}/cancel`, { method: "POST" }),

    startExport: (videoId, data) => request(`/api/videos/${videoId}/export`, { method: "POST", body: JSON.stringify(data) }),

    listSocialTemplates: (teamId = null) =>
      request(teamId ? `/api/social-templates?team_id=${encodeURIComponent(teamId)}` : "/api/social-templates"),
    createSocialTemplate: (data) =>
      request("/api/social-templates", { method: "POST", body: JSON.stringify(data) }),
    updateSocialTemplate: (id, data) =>
      request(`/api/social-templates/${id}`, { method: "PUT", body: JSON.stringify(data) }),
    deleteSocialTemplate: (id) =>
      request(`/api/social-templates/${id}`, { method: "DELETE" }),

    seasonStats: (payload) => request("/api/season/stats", { method: "POST", body: JSON.stringify(payload || {}) }),
    exportSeasonCsv: (payload) => downloadPost("/api/season/export-csv", payload || {}, "david_saison_statistik.csv"),

    getNetworkInfo: () => request("/api/system/network-info"),
    listSessions: () => request("/api/sessions"),
    getSession: (id) => request(`/api/sessions/${id}`),
    createSession: (data) => request("/api/sessions", { method: "POST", body: JSON.stringify(data || {}) }),
    updateSession: (id, data) => request(`/api/sessions/${id}`, { method: "PUT", body: JSON.stringify(data || {}) }),
    deleteSession: (id) => request(`/api/sessions/${id}`, { method: "DELETE" }),
    prepareSession: (id, data = {}) => request(`/api/sessions/${id}/prepare`, { method: "POST", body: JSON.stringify(data || {}) }),
    exportSessionPack: (id, data = {}) => request(`/api/sessions/${id}/export-pack`, { method: "POST", body: JSON.stringify(data || {}) }),
    listSessionExports: () => request("/api/session-exports"),
    deleteSessionExport: (filename) => request(`/api/session-exports/${encodeURIComponent(filename)}`, { method: "DELETE" }),
    copySessionExportToArchive: (filename) => request(`/api/session-exports/${encodeURIComponent(filename)}/copy-to-archive`, { method: "POST" }),

    getLearningSummary: (teamId = null) =>
      request(teamId ? `/api/learning/summary?team_id=${teamId}` : "/api/learning/summary"),
    getSuggestions: (mode) => request(`/api/learning/suggestions?mode=${encodeURIComponent(mode)}&entity_type=tag`),
    resetLearning: (data = {}) => request("/api/learning/reset", { method: "POST", body: JSON.stringify(data) }),

    // Player Showcase / Scouting-Reel Studio
    showcaseMeta: () => request("/api/showcase/meta"),
    showcaseQuickPlayer: (data) =>
      request("/api/showcase/quick-player", { method: "POST", body: JSON.stringify(data || {}) }),
    showcaseGetProfile: (playerId) => request(`/api/showcase/profiles/${encodeURIComponent(playerId)}`),
    showcaseSaveProfile: (playerId, data) =>
      request(`/api/showcase/profiles/${encodeURIComponent(playerId)}`, { method: "PUT", body: JSON.stringify(data || {}), allowRepeat: true }),
    showcasePlayerClips: (playerId) => request(`/api/showcase/players/${encodeURIComponent(playerId)}/clips`, { timeoutMs: 30000 }),
    showcaseListProjects: (playerId) =>
      request(playerId ? `/api/showcase/projects?player_id=${encodeURIComponent(playerId)}` : "/api/showcase/projects"),
    showcaseCreateProject: (data) => request("/api/showcase/projects", { method: "POST", body: JSON.stringify(data || {}) }),
    showcaseGetProject: (id) => request(`/api/showcase/projects/${encodeURIComponent(id)}`, { timeoutMs: 30000 }),
    showcaseUpdateProject: (id, data) =>
      request(`/api/showcase/projects/${encodeURIComponent(id)}`, { method: "PUT", body: JSON.stringify(data || {}), allowRepeat: true, timeoutMs: 30000 }),
    showcaseDeleteProject: (id) => request(`/api/showcase/projects/${encodeURIComponent(id)}`, { method: "DELETE" }),
    showcaseAutoPick: (id, data = {}) =>
      request(`/api/showcase/projects/${encodeURIComponent(id)}/auto-pick`, { method: "POST", body: JSON.stringify(data || {}), allowRepeat: true, timeoutMs: 30000 }),
    showcaseExport: (id, data = {}) =>
      request(`/api/showcase/projects/${encodeURIComponent(id)}/export`, { method: "POST", body: JSON.stringify(data || {}) }),

    // 3-Säulen-Modell: Projects, Prep Queue, Pre-Analysis Preview, Index Extraction & Global Inbox
    pickNativeFiles: () => request("/api/system/pick-native-files", { method: "POST", timeoutMs: 185000 }),
    listProjects: (includeDone = true) => request(`/api/projects?include_done=${includeDone ? "true" : "false"}`),
    getProject: (id) => request(`/api/projects/${encodeURIComponent(id)}`),
    createProject: (data) => request("/api/projects", { method: "POST", body: JSON.stringify(data || {}) }),
    updateProject: (id, data) => request(`/api/projects/${encodeURIComponent(id)}`, { method: "PUT", body: JSON.stringify(data || {}), allowRepeat: true }),
    deleteProject: (id) => request(`/api/projects/${encodeURIComponent(id)}`, { method: "DELETE" }),
    attachProjectClip: (projectId, clipId) =>
      request(`/api/projects/${encodeURIComponent(projectId)}/clips`, { method: "POST", body: JSON.stringify({ clip_id: clipId }) }),
    detachProjectClip: (projectId, clipId) =>
      request(`/api/projects/${encodeURIComponent(projectId)}/clips/${encodeURIComponent(clipId)}`, { method: "DELETE" }),
    getClubHistory: (club = "") => request(`/api/clubs/history${club ? `?club=${encodeURIComponent(club)}` : ""}`),
    listClubDirectory: (params = {}) => {
      const qs = new URLSearchParams();
      if (params.country) qs.set("country", params.country);
      if (params.league) qs.set("league", params.league);
      if (params.age_group) qs.set("age_group", params.age_group);
      if (params.q) qs.set("q", params.q);
      const q = qs.toString();
      return request(`/api/clubs/directory${q ? `?${q}` : ""}`);
    },
    addClubDirectoryEntry: (data) =>
      request("/api/clubs/directory", { method: "POST", body: JSON.stringify(data || {}) }),
    deleteClubDirectoryEntry: (id) =>
      request(`/api/clubs/directory/${encodeURIComponent(id)}`, { method: "DELETE" }),
    uploadClubLogo: async (entryId, file) => {
      const fn = encodeURIComponent(file?.name || "logo.png");
      const res = await fetch(`/api/clubs/directory/${encodeURIComponent(entryId)}/logo/upload?filename=${fn}`, {
        method: "POST",
        headers: { "Content-Type": "application/octet-stream", ...langHeaders() },
        body: file,
      });
      if (!res.ok) {
        let errObj = null;
        try { errObj = await res.json(); } catch (_e) {}
        throw buildErrorFromResponse(res, errObj, `HTTP ${res.status}`);
      }
      return res.json();
    },
    fetchClubLogo: (entryId) =>
      request(`/api/clubs/directory/${encodeURIComponent(entryId)}/logo/fetch`, { method: "POST", timeoutMs: 25000, allowRepeat: true }),
    deleteClubLogo: (entryId) =>
      request(`/api/clubs/directory/${encodeURIComponent(entryId)}/logo`, { method: "DELETE" }),
    importClubLogosFolder: (data = {}) =>
      request("/api/clubs/directory/import-logos-folder", { method: "POST", body: JSON.stringify(data || {}), timeoutMs: 120000 }),
    getPlayerHistory: (playerId) => request(`/api/players/${encodeURIComponent(playerId)}/history`),

    getPrepPreview: (videoId, opts = {}) => {
      const qs = new URLSearchParams();
      if (opts.scene !== undefined && opts.scene !== null) qs.set("scene", String(opts.scene));
      if (opts.t !== undefined && opts.t !== null) qs.set("t", String(opts.t));
      const q = qs.toString();
      return request(`/api/videos/${encodeURIComponent(videoId)}/prep-preview${q ? `?${q}` : ""}`, { timeoutMs: 60000 });
    },
    extractClipsFromIndex: (videoId, data) =>
      request(`/api/videos/${encodeURIComponent(videoId)}/extract-clips`, { method: "POST", body: JSON.stringify(data || {}), allowRepeat: true }),
    getPrepQueue: () => request("/api/prep/queue"),
    enqueuePrepVideos: (data) => request("/api/prep/queue", { method: "POST", body: JSON.stringify(data || {}) }),
    startPrepQueue: (wakeLock = true) => request("/api/prep/queue/start", { method: "POST", body: JSON.stringify({ wake_lock: wakeLock }) }),
    pausePrepQueue: () => request("/api/prep/queue/pause", { method: "POST" }),
    pausePrepItem: (queueId) => request(`/api/prep/queue/${encodeURIComponent(queueId)}/pause`, { method: "POST" }),
    resumePrepItem: (queueId, wakeLock = true) =>
      request(`/api/prep/queue/${encodeURIComponent(queueId)}/resume`, { method: "POST", body: JSON.stringify({ wake_lock: wakeLock }) }),
    deletePrepItem: (queueId) => request(`/api/prep/queue/${encodeURIComponent(queueId)}`, { method: "DELETE" }),
    sendPlaybackHeartbeat: () => request("/api/prep/playback-heartbeat", { method: "POST", allowRepeat: true, timeoutMs: 5000 }),

    listInboxUnknownPlayers: (params = {}) => {
      const qs = new URLSearchParams();
      if (params.status) qs.set("status", params.status);
      if (params.video_id) qs.set("video_id", String(params.video_id));
      if (params.target_number !== undefined && params.target_number !== "") qs.set("target_number", String(params.target_number));
      if (params.include_fuzzy !== undefined) qs.set("include_fuzzy", params.include_fuzzy ? "true" : "false");
      const q = qs.toString();
      return request(`/api/inbox/unknown-players${q ? `?${q}` : ""}`);
    },
    bulkResolveInboxUnknownPlayers: (data) =>
      request("/api/inbox/unknown-players/bulk-resolve", { method: "POST", body: JSON.stringify(data || {}) }),

    // Auto-Events: Stufe 1 (Scoreboard Goals), Stufe 2 (Tactics), Stufe 3 (Similar Plays)
    autoDetectScoreboard: (videoId) =>
      request(`/api/videos/${encodeURIComponent(videoId)}/scoreboard/auto-detect`, { method: "POST", timeoutMs: 45000, allowRepeat: true }),
    saveScoreboardRoi: (videoId, roi) =>
      request(`/api/videos/${encodeURIComponent(videoId)}/scoreboard/roi`, { method: "PUT", body: JSON.stringify({ roi }), allowRepeat: true }),
    startAutoGoalsScan: (videoId, data = {}) =>
      request(`/api/videos/${encodeURIComponent(videoId)}/auto-events/goals`, { method: "POST", body: JSON.stringify(data || {}) }),
    runAutoTactics: (videoId) =>
      request(`/api/videos/${encodeURIComponent(videoId)}/auto-events/tactics`, { method: "POST", timeoutMs: 30000, allowRepeat: true }),
    startSimilarPlaysScan: (videoId, data = {}) =>
      request(`/api/videos/${encodeURIComponent(videoId)}/auto-events/similar-plays`, { method: "POST", body: JSON.stringify(data || {}) }),
    createAutoEventClips: (videoId, events) =>
      request(`/api/videos/${encodeURIComponent(videoId)}/auto-events/create-clips`, { method: "POST", body: JSON.stringify({ events }) }),
  };
})();
