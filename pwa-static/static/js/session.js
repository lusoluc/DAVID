/**
 * DAVID 1.0 — Kabinen-App Controller (iPad / Android / TV-Mode / Offline PWA)
 * Supports all 3 playback modes identically:
 *  - live_source (streams original PC video sliced by [clip_start, clip_end])
 *  - prepared_clip (streams cached 720p faststart MP4, clip_start=0)
 *  - offline (IndexedDB Blob via URL.createObjectURL, clip_start=0)
 */
(function () {
  "use strict";

  const IDB_NAME = "david_kabine_v1";
  const IDB_VERSION = 1;
  const STORE_SESSIONS = "sessions";
  const STORE_BLOBS = "blobs";
  const FRAME_STEP_S = 1 / 25;

  // ---------- Utility helpers ----------
  const $ = (id) => document.getElementById(id);

  function fmtTime(sec) {
    const s = Math.max(0, Math.floor(Number(sec) || 0));
    const m = Math.floor(s / 60);
    const r = s % 60;
    return `${String(m).padStart(2, "0")}:${String(r).padStart(2, "0")}`;
  }

  function fmtBytes(bytes) {
    const b = Number(bytes) || 0;
    if (b < 1024) return `${b} B`;
    if (b < 1024 * 1024) return `${(b / 1024).toFixed(0)} KB`;
    if (b < 1024 * 1024 * 1024) return `${(b / (1024 * 1024)).toFixed(1)} MB`;
    return `${(b / (1024 * 1024 * 1024)).toFixed(2)} GB`;
  }

  function escHtml(str) {
    return String(str == null ? "" : str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function mimeFromName(name) {
    const lower = String(name || "").toLowerCase();
    if (lower.endsWith(".json")) return "application/json";
    if (lower.endsWith(".mp4") || lower.endsWith(".m4v")) return "video/mp4";
    if (lower.endsWith(".webm")) return "video/webm";
    if (lower.endsWith(".jpg") || lower.endsWith(".jpeg")) return "image/jpeg";
    if (lower.endsWith(".png")) return "image/png";
    return "application/octet-stream";
  }

  // ---------- Localization (DE / EN / PT-PT Andebol / PT-BR Handebol) ----------
  const SUPPORTED_LANGS = ["de", "en", "pt-PT", "pt-BR"];
  const DATE_LOCALES = { de: "de-DE", en: "en-GB", "pt-PT": "pt-PT", "pt-BR": "pt-BR" };

  const TAB_STR = {
    de: {
      storage_checking: "Speicher wird geprüft…",
      storage_used: "Offline belegt: {used}",
      storage_free: " · Frei: ca. {free}",
      storage_active: "Offline belegt · Lokaler Speicher aktiv",
      importing_pack: "Importiere Paket…",
      unpacking_pack: "Entpacke .davidpack…",
      reading_entry: "Lese {name}…",
      saving_idb: "Speichere lokal in IndexedDB…",
      done: "Fertig!",
      error_prefix: "Fehler: {msg}",
      save_offline_title: "Session offline speichern",
      live_tag_link: "⏱ Live-Tag",
      swipe_hint: "◀ Wischen = nächste Szene ▶",
      toggle_note_title: "Coaching-Notiz anzeigen",
      toggle_tv_title: "TV / Beamer Vollbild",
      toggle_drawer_title: "Szenenliste",
      undo_btn: "↩ Rückgängig",
      prev_clip_title: "Vorherige Szene",
      back_2s_title: "2 Sekunden zurück",
      step_back_title: "1 Bild zurück",
      play_pause_title: "Abspielen / Pause",
      step_fwd_title: "1 Bild vor",
      fwd_2s_title: "2 Sekunden vor",
      next_clip_title: "Nächste Szene",
      loop_title: "Szene wiederholen",
      pen_title: "Live Taktik-Stift",
      badge_offline_ready: "🟢 Offline bereit",
      badge_offline_short: "🟢 Offline",
      badge_offline_mode: "📵 Offline-Modus",
      badge_wifi_live: "📶 WLAN-Live",
      badge_live_short: "📶 Live",
      badge_720_ready: "⚡ 720p bereit",
      badge_720_short: "⚡ 720p",
      scenes_meta: "{count} Szenen",
      scenes_count: "Szenen ({count})",
      scene_fallback: "Szene {idx}",
      scene_header: "Szene {idx}/{total}: {title}",
      note_label: "Notiz",
      no_scenes: "Keine Szenen vorhanden",
      open_btn: "▶ Öffnen",
      start_btn: "▶ Starten",
      delete_offline_title: "Offline-Session löschen",
      confirm_delete_offline: "Offline-Session von diesem Gerät löschen?",
      online_none_pc: "Auf dem PC sind noch keine Kabinen-Sessions angelegt.",
      online_no_contact: "Kein Kontakt zum DAVID-PC — nutze oben deine gespeicherten Offline-Sessions.",
      session_fallback: "Session",
      session_default_title: "Kabinen-Session",
      toast_offline_copy: "📵 Offline-Kopie geladen",
      server_unreachable: "Server nicht erreichbar. Prüfe das WLAN oder öffne eine Offline-Session.",
      pin_wrong: "PIN falsch. Bitte erneut versuchen.",
      pin_required_input: "Bitte PIN eingeben.",
      session_load_failed: "Session konnte nicht geladen werden (HTTP {status}).",
      missing_offline_video: "⚠ Videodatei fehlt im Offline-Speicher",
      no_video_url: "⚠ Keine Video-URL verfügbar",
      toast_speed: "Tempo {speed}×",
      freeze_timed: "⏸ Standbild ({sec}s)",
      toast_tv_hint: "📺 TV-Modus · Lang drücken = Laser · 2-Finger-Tap = Beenden",
      toast_zoom_reset: "Zoom zurückgesetzt",
      toast_draw_paused: "✏️ Zeichnen (Pausiert)",
      toast_loop_on: "🔁 Loop an",
      toast_loop_off: "Loop aus",
      toast_pencil: "✒ Apple Pencil erkannt",
      dl_start: "Lade .davidpack Paket vom PC…",
      dl_progress_total: "Lade Paket… {got} / {total}",
      dl_progress: "Lade Paket… {got}",
      dl_failed: "Download fehlgeschlagen (HTTP {status}).",
      dl_unknown_err: "Unbekannter Fehler beim Offline-Speichern.",
      toast_offline_saved: "🟢 Session offline gespeichert!",
      toast_offline_ready: "🟢 Offline-Session bereit",
      err_idb_unsupported: "IndexedDB wird von diesem Browser nicht unterstützt.",
      err_idb_open: "IndexedDB konnte nicht geöffnet werden.",
      err_deflate_unsupported: "Deflate-komprimierte ZIP-Einträge werden von diesem Browser nicht unterstützt.",
      err_zip_invalid: "Ungültige .davidpack- / ZIP-Datei (EOCD nicht gefunden).",
      err_zip_header: "Beschädigter ZIP-Header in .davidpack.",
      err_zip_local: "Ungültiger lokaler Header für {name}.",
      err_zip_incomplete: "Unvollständiger Eintrag: {name}.",
      err_zip_compression: "Nicht unterstützte ZIP-Kompression ({method}) bei {name}.",
      err_manifest_missing: "In der .davidpack-Datei wurde keine session.json gefunden.",
      err_manifest_invalid: "Ungültiges Manifest in session.json.",
    },
    en: {
      storage_checking: "Checking storage…",
      storage_used: "Offline used: {used}",
      storage_free: " · Free: approx. {free}",
      storage_active: "Offline storage active",
      importing_pack: "Importing package…",
      unpacking_pack: "Unpacking .davidpack…",
      reading_entry: "Reading {name}…",
      saving_idb: "Saving locally to IndexedDB…",
      done: "Done!",
      error_prefix: "Error: {msg}",
      save_offline_title: "Save session offline",
      live_tag_link: "⏱ Live Tag",
      swipe_hint: "◀ Swipe = next scene ▶",
      toggle_note_title: "Show coaching note",
      toggle_tv_title: "TV / Projector fullscreen",
      toggle_drawer_title: "Scenes list",
      undo_btn: "↩ Undo",
      prev_clip_title: "Previous scene",
      back_2s_title: "Back 2 seconds",
      step_back_title: "Back 1 frame",
      play_pause_title: "Play / Pause",
      step_fwd_title: "Forward 1 frame",
      fwd_2s_title: "Forward 2 seconds",
      next_clip_title: "Next scene",
      loop_title: "Loop scene",
      pen_title: "Live Tactics Pen",
      badge_offline_ready: "🟢 Ready offline",
      badge_offline_short: "🟢 Offline",
      badge_offline_mode: "📵 Offline mode",
      badge_wifi_live: "📶 Wi-Fi Live",
      badge_live_short: "📶 Live",
      badge_720_ready: "⚡ 720p ready",
      badge_720_short: "⚡ 720p",
      scenes_meta: "{count} scenes",
      scenes_count: "Scenes ({count})",
      scene_fallback: "Scene {idx}",
      scene_header: "Scene {idx}/{total}: {title}",
      note_label: "Note",
      no_scenes: "No scenes available",
      open_btn: "▶ Open",
      start_btn: "▶ Start",
      delete_offline_title: "Delete offline session",
      confirm_delete_offline: "Delete this offline session from this device?",
      online_none_pc: "No locker room sessions have been created on the PC yet.",
      online_no_contact: "Cannot reach the DAVID PC — use your saved offline sessions above.",
      session_fallback: "Session",
      session_default_title: "Locker Room Session",
      toast_offline_copy: "📵 Offline copy loaded",
      server_unreachable: "Server unreachable. Check Wi-Fi or open an offline session.",
      pin_wrong: "Incorrect PIN. Please try again.",
      pin_required_input: "Please enter the PIN.",
      session_load_failed: "Could not load session (HTTP {status}).",
      missing_offline_video: "⚠ Video file missing from offline storage",
      no_video_url: "⚠ No video URL available",
      toast_speed: "Speed {speed}×",
      freeze_timed: "⏸ Freeze ({sec}s)",
      toast_tv_hint: "📺 TV mode · Long press = Laser · 2-finger tap = Exit",
      toast_zoom_reset: "Zoom reset",
      toast_draw_paused: "✏️ Drawing (Paused)",
      toast_loop_on: "🔁 Loop on",
      toast_loop_off: "Loop off",
      toast_pencil: "✒ Apple Pencil detected",
      dl_start: "Downloading .davidpack from PC…",
      dl_progress_total: "Downloading… {got} / {total}",
      dl_progress: "Downloading… {got}",
      dl_failed: "Download failed (HTTP {status}).",
      dl_unknown_err: "Unknown error while saving offline.",
      toast_offline_saved: "🟢 Session saved offline!",
      toast_offline_ready: "🟢 Offline session ready",
      err_idb_unsupported: "IndexedDB is not supported by this browser.",
      err_idb_open: "Could not open IndexedDB.",
      err_deflate_unsupported: "Deflate-compressed ZIP entries are not supported by this browser.",
      err_zip_invalid: "Invalid .davidpack / ZIP file (EOCD not found).",
      err_zip_header: "Corrupted ZIP header in .davidpack.",
      err_zip_local: "Invalid local header for {name}.",
      err_zip_incomplete: "Incomplete entry: {name}.",
      err_zip_compression: "Unsupported ZIP compression ({method}) for {name}.",
      err_manifest_missing: "No session.json found inside .davidpack.",
      err_manifest_invalid: "Invalid manifest in session.json.",
    },
    "pt-PT": {
      storage_checking: "A verificar armazenamento…",
      storage_used: "Offline ocupado: {used}",
      storage_free: " · Livre: aprox. {free}",
      storage_active: "Armazenamento offline ativo",
      importing_pack: "A importar pacote…",
      unpacking_pack: "A descompactar .davidpack…",
      reading_entry: "A ler {name}…",
      saving_idb: "A guardar localmente em IndexedDB…",
      done: "Concluído!",
      error_prefix: "Erro: {msg}",
      save_offline_title: "Guardar sessão offline",
      live_tag_link: "⏱ Direto",
      swipe_hint: "◀ Deslizar = lance seguinte ▶",
      toggle_note_title: "Mostrar nota técnica",
      toggle_tv_title: "Ecrã inteiro TV / Projetor",
      toggle_drawer_title: "Lista de lances",
      undo_btn: "↩ Desfazer",
      prev_clip_title: "Lance anterior",
      back_2s_title: "Recuar 2 segundos",
      step_back_title: "Recuar 1 fotograma",
      play_pause_title: "Reproduzir / Pausa",
      step_fwd_title: "Avançar 1 fotograma",
      fwd_2s_title: "Avançar 2 segundos",
      next_clip_title: "Lance seguinte",
      loop_title: "Repetir lance",
      pen_title: "Caneta Tática em direto",
      badge_offline_ready: "🟢 Pronto offline",
      badge_offline_short: "🟢 Offline",
      badge_offline_mode: "📵 Modo offline",
      badge_wifi_live: "📶 Wi-Fi em direto",
      badge_live_short: "📶 Direto",
      badge_720_ready: "⚡ 720p pronto",
      badge_720_short: "⚡ 720p",
      scenes_meta: "{count} lances",
      scenes_count: "Lances ({count})",
      scene_fallback: "Lance {idx}",
      scene_header: "Lance {idx}/{total}: {title}",
      note_label: "Nota",
      no_scenes: "Sem lances disponíveis",
      open_btn: "▶ Abrir",
      start_btn: "▶ Iniciar",
      delete_offline_title: "Eliminar sessão offline",
      confirm_delete_offline: "Eliminar esta sessão offline deste dispositivo?",
      online_none_pc: "Ainda não existem sessões de balneário no PC.",
      online_no_contact: "Sem ligação ao PC DAVID — utiliza as tuas sessões offline guardadas acima.",
      session_fallback: "Sessão",
      session_default_title: "Sessão de Balneário",
      toast_offline_copy: "📵 Cópia offline carregada",
      server_unreachable: "Servidor inacessível. Verifica o Wi-Fi ou abre uma sessão offline.",
      pin_wrong: "PIN incorreto. Tenta novamente.",
      pin_required_input: "Introduz o PIN.",
      session_load_failed: "Não foi possível carregar a sessão (HTTP {status}).",
      missing_offline_video: "⚠ Ficheiro de vídeo em falta no armazenamento offline",
      no_video_url: "⚠ Sem URL de vídeo disponível",
      toast_speed: "Velocidade {speed}×",
      freeze_timed: "⏸ Pausa de imagem ({sec}s)",
      toast_tv_hint: "📺 Modo TV · Pressão longa = Laser · Toque 2 dedos = Sair",
      toast_zoom_reset: "Zoom reposto",
      toast_draw_paused: "✏️ A desenhar (Pausado)",
      toast_loop_on: "🔁 Repetir ativo",
      toast_loop_off: "Repetir desativado",
      toast_pencil: "✒ Apple Pencil detetado",
      dl_start: "A transferir pacote .davidpack do PC…",
      dl_progress_total: "A transferir pacote… {got} / {total}",
      dl_progress: "A transferir pacote… {got}",
      dl_failed: "Falha na transferência (HTTP {status}).",
      dl_unknown_err: "Erro desconhecido ao guardar offline.",
      toast_offline_saved: "🟢 Sessão guardada offline!",
      toast_offline_ready: "🟢 Sessão offline pronta",
      err_idb_unsupported: "IndexedDB não é suportado neste browser.",
      err_idb_open: "Não foi possível abrir o IndexedDB.",
      err_deflate_unsupported: "Entradas ZIP comprimidas (Deflate) não são suportadas neste browser.",
      err_zip_invalid: "Ficheiro .davidpack / ZIP inválido (EOCD não encontrado).",
      err_zip_header: "Cabeçalho ZIP danificado em .davidpack.",
      err_zip_local: "Cabeçalho local inválido para {name}.",
      err_zip_incomplete: "Entrada incompleta: {name}.",
      err_zip_compression: "Compressão ZIP não suportada ({method}) em {name}.",
      err_manifest_missing: "Não foi encontrado session.json no ficheiro .davidpack.",
      err_manifest_invalid: "Manifesto inválido em session.json.",
    },
    "pt-BR": {
      storage_checking: "Verificando armazenamento…",
      storage_used: "Offline ocupado: {used}",
      storage_free: " · Livre: aprox. {free}",
      storage_active: "Armazenamento offline ativo",
      importing_pack: "Importando pacote…",
      unpacking_pack: "Descompactando .davidpack…",
      reading_entry: "Lendo {name}…",
      saving_idb: "Salvando localmente no IndexedDB…",
      done: "Concluído!",
      error_prefix: "Erro: {msg}",
      save_offline_title: "Salvar sessão offline",
      live_tag_link: "⏱ Ao vivo",
      swipe_hint: "◀ Deslizar = próximo lance ▶",
      toggle_note_title: "Mostrar nota técnica",
      toggle_tv_title: "Tela cheia TV / Projetor",
      toggle_drawer_title: "Lista de lances",
      undo_btn: "↩ Desfazer",
      prev_clip_title: "Lance anterior",
      back_2s_title: "Voltar 2 segundos",
      step_back_title: "Voltar 1 quadro",
      play_pause_title: "Reproduzir / Pausa",
      step_fwd_title: "Avançar 1 quadro",
      fwd_2s_title: "Avançar 2 segundos",
      next_clip_title: "Próximo lance",
      loop_title: "Repetir lance",
      pen_title: "Caneta Tática ao vivo",
      badge_offline_ready: "🟢 Pronto offline",
      badge_offline_short: "🟢 Offline",
      badge_offline_mode: "📵 Modo offline",
      badge_wifi_live: "📶 Wi-Fi ao vivo",
      badge_live_short: "📶 Ao vivo",
      badge_720_ready: "⚡ 720p pronto",
      badge_720_short: "⚡ 720p",
      scenes_meta: "{count} lances",
      scenes_count: "Lances ({count})",
      scene_fallback: "Lance {idx}",
      scene_header: "Lance {idx}/{total}: {title}",
      note_label: "Nota",
      no_scenes: "Nenhum lance disponível",
      open_btn: "▶ Abrir",
      start_btn: "▶ Iniciar",
      delete_offline_title: "Excluir sessão offline",
      confirm_delete_offline: "Excluir esta sessão offline deste dispositivo?",
      online_none_pc: "Ainda não há sessões de vestiário criadas no PC.",
      online_no_contact: "Sem contato com o PC DAVID — use suas sessões offline salvas acima.",
      session_fallback: "Sessão",
      session_default_title: "Sessão de Vestiário",
      toast_offline_copy: "📵 Cópia offline carregada",
      server_unreachable: "Servidor inacessível. Verifique o Wi-Fi ou abra uma sessão offline.",
      pin_wrong: "PIN incorreto. Tente novamente.",
      pin_required_input: "Digite o PIN.",
      session_load_failed: "Não foi possível carregar a sessão (HTTP {status}).",
      missing_offline_video: "⚠ Arquivo de vídeo ausente no armazenamento offline",
      no_video_url: "⚠ Nenhuma URL de vídeo disponível",
      toast_speed: "Velocidade {speed}×",
      freeze_timed: "⏸ Pausa de quadro ({sec}s)",
      toast_tv_hint: "📺 Modo TV · Pressionar = Laser · Toque 2 dedos = Sair",
      toast_zoom_reset: "Zoom redefinido",
      toast_draw_paused: "✏️ Desenhando (Pausado)",
      toast_loop_on: "🔁 Repetir ativado",
      toast_loop_off: "Repetir desativado",
      toast_pencil: "✒ Apple Pencil detectado",
      dl_start: "Baixando pacote .davidpack do PC…",
      dl_progress_total: "Baixando pacote… {got} / {total}",
      dl_progress: "Baixando pacote… {got}",
      dl_failed: "Falha no download (HTTP {status}).",
      dl_unknown_err: "Erro desconhecido ao salvar offline.",
      toast_offline_saved: "🟢 Sessão salva offline!",
      toast_offline_ready: "🟢 Sessão offline pronta",
      err_idb_unsupported: "IndexedDB não é suportado por este navegador.",
      err_idb_open: "Não foi possível abrir o IndexedDB.",
      err_deflate_unsupported: "Entradas ZIP compactadas (Deflate) não são suportadas por este navegador.",
      err_zip_invalid: "Arquivo .davidpack / ZIP inválido (EOCD não encontrado).",
      err_zip_header: "Cabeçalho ZIP danificado em .davidpack.",
      err_zip_local: "Cabeçalho local inválido para {name}.",
      err_zip_incomplete: "Entrada incompleta: {name}.",
      err_zip_compression: "Compactação ZIP não suportada ({method}) em {name}.",
      err_manifest_missing: "Nenhum session.json encontrado no arquivo .davidpack.",
      err_manifest_invalid: "Manifesto inválido em session.json.",
    },
  };

  function normLocalLang(raw) {
    const s = String(raw || "").trim().toLowerCase();
    if (s === "en" || s.startsWith("en-")) return "en";
    if (s === "pt-br" || s === "pt_br") return "pt-BR";
    if (s === "pt-pt" || s === "pt_pt" || s === "pt") return "pt-PT";
    return "de";
  }

  function getLang() {
    if (window.DavidI18n && typeof window.DavidI18n.getLang === "function") {
      return normLocalLang(window.DavidI18n.getLang());
    }
    try {
      const saved = localStorage.getItem("david_lang");
      if (saved) return normLocalLang(saved);
    } catch {}
    return "de";
  }

  function formatVars(str, vars) {
    if (!vars) return str;
    return String(str).replace(/\{(\w+)\}/g, (_, k) => (vars[k] != null ? String(vars[k]) : ""));
  }

  function L(key, vars) {
    const lang = getLang();
    const dict = TAB_STR[lang] || TAB_STR.de;
    const raw = dict[key] != null ? dict[key] : (TAB_STR.en[key] != null ? TAB_STR.en[key] : (TAB_STR.de[key] || key));
    return formatVars(raw, vars);
  }

  function tr(i18nKey, fallbackKey, vars) {
    if (window.DavidI18n && typeof window.DavidI18n.t === "function") {
      const val = window.DavidI18n.t(i18nKey, vars);
      if (val && val !== i18nKey) return val;
    }
    return L(fallbackKey, vars);
  }

  function langHeaders(extra = {}) {
    const lang = getLang();
    return Object.assign({ "Accept-Language": lang, "X-David-Lang": lang }, extra);
  }

  function translateTag(tagKey) {
    if (!tagKey) return "";
    if (window.DavidI18n && typeof window.DavidI18n.tagLabel === "function") {
      const res = window.DavidI18n.tagLabel(tagKey);
      if (res) return res;
    }
    return tagKey;
  }

  function syncLangSelects(lang) {
    const cur = SUPPORTED_LANGS.includes(lang) ? lang : getLang();
    const s1 = $("sessionLangSelect");
    const s2 = $("playerLangSelect");
    if (s1 && s1.value !== cur) s1.value = cur;
    if (s2 && s2.value !== cur) s2.value = cur;
  }

  function applyLocalStaticAttrs() {
    document.querySelectorAll("[data-tab-i18n]").forEach((el) => {
      el.textContent = L(el.getAttribute("data-tab-i18n"));
    });
    document.querySelectorAll("[data-tab-i18n-title]").forEach((el) => {
      el.setAttribute("title", L(el.getAttribute("data-tab-i18n-title")));
    });
    document.querySelectorAll("[data-tab-i18n-aria]").forEach((el) => {
      el.setAttribute("aria-label", L(el.getAttribute("data-tab-i18n-aria")));
    });
  }

  function updateModeBadge(itemModeOverride) {
    const badge = $("modeBadge");
    if (!badge) return;
    if (state.sourceMode === "offline") {
      badge.className = "badge offline";
      badge.textContent = state.offlineSessionId ? L("badge_offline_short") : L("badge_offline_ready");
    } else {
      const effectiveMode = itemModeOverride || state.currentItemMode || state.sourceMode;
      if (effectiveMode === "prepared_clip") {
        badge.className = "badge prepared";
        badge.textContent = L("badge_720_short");
      } else {
        badge.className = "badge live";
        badge.textContent = L("badge_live_short");
      }
    }
  }

  function applyTabletTranslations() {
    const lang = getLang();
    document.documentElement.lang = lang;
    syncLangSelects(lang);

    if (window.DavidI18n && typeof window.DavidI18n.applyDom === "function") {
      try {
        window.DavidI18n.applyDom(document);
      } catch {}
    } else {
      document.title = tr("tablet.app_title", "session_default_title");
    }

    applyLocalStaticAttrs();

    if (state.view === "overview") {
      renderOfflineCards(state.lastOfflineList);
      renderOnlineCards(state.lastOnlineList, state.onlineReachable);
      updateStorageEstimate();
    } else if (state.view === "player") {
      // Preserve live playback & Taktik-Stift drawings completely untouched!
      updateHeaderChrome();
      const total = state.items.length;
      if (total === 0) {
        $("phSceneTitle").textContent = L("no_scenes");
      } else {
        const idx = Math.max(0, Math.min(total - 1, state.currentIndex));
        $("phSceneTitle").textContent = L("scene_header", {
          idx: idx + 1,
          total,
          title: itemDisplayTitle(state.items[idx], idx),
        });
      }
      const freezeEl = $("freezeBanner");
      if (freezeEl && !freezeEl.classList.contains("hidden")) {
        if (state.activeFreezeDuration > 0) {
          freezeEl.textContent = L("freeze_timed", { sec: state.activeFreezeDuration.toFixed(1) });
        } else {
          freezeEl.textContent = tr("tablet.freeze", "freeze_timed");
        }
      }
      // Re-translate existing clip list items in-place without destroying Blob thumb URLs
      const updateClipLabelsInContainer = (container) => {
        if (!container) return;
        container.querySelectorAll("[data-clip-idx]").forEach((btn) => {
          const i = Number(btn.dataset.clipIdx);
          const it = state.items[i];
          if (!it) return;
          const titleEl = btn.querySelector(".drawer-item-title");
          if (titleEl) titleEl.textContent = itemDisplayTitle(it, i);
          const noteEl = btn.querySelector(".drawer-item-note");
          if (noteEl && it.coach_note) {
            noteEl.textContent = `📝 ${L("note_label")}: ${it.coach_note}`;
          }
        });
      };
      updateClipLabelsInContainer($("drawerList"));
      updateClipLabelsInContainer($("portraitClips"));
    }
  }

  async function switchLanguage(rawLang) {
    const lang = normLocalLang(rawLang);
    try { localStorage.setItem("david_lang", lang); } catch {}
    if (window.DavidI18n && typeof window.DavidI18n.setLanguage === "function") {
      try {
        await window.DavidI18n.setLanguage(lang, { persistServer: false });
        applyTabletTranslations();
        return;
      } catch {}
    }
    applyTabletTranslations();
  }

  // ---------- IndexedDB wrapper ----------
  let dbPromise = null;
  function openDB() {
    if (dbPromise) return dbPromise;
    dbPromise = new Promise((resolve, reject) => {
      if (!("indexedDB" in window)) {
        reject(new Error(L("err_idb_unsupported")));
        return;
      }
      const req = indexedDB.open(IDB_NAME, IDB_VERSION);
      req.onupgradeneeded = (ev) => {
        const db = ev.target.result;
        if (!db.objectStoreNames.contains(STORE_SESSIONS)) {
          db.createObjectStore(STORE_SESSIONS, { keyPath: "id" });
        }
        if (!db.objectStoreNames.contains(STORE_BLOBS)) {
          const bs = db.createObjectStore(STORE_BLOBS, { keyPath: "key" });
          bs.createIndex("by_session", "session_id", { unique: false });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error || new Error(L("err_idb_open")));
    });
    return dbPromise;
  }

  async function idbListSessions() {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_SESSIONS, "readonly");
      const req = tx.objectStore(STORE_SESSIONS).getAll();
      req.onsuccess = () => {
        const list = Array.isArray(req.result) ? req.result : [];
        list.sort((a, b) => String(b.saved_at || "").localeCompare(String(a.saved_at || "")));
        resolve(list);
      };
      req.onerror = () => reject(req.error);
    });
  }

  async function idbGetSession(id) {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_SESSIONS, "readonly");
      const req = tx.objectStore(STORE_SESSIONS).get(id);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => reject(req.error);
    });
  }

  async function idbGetBlob(key) {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_BLOBS, "readonly");
      const req = tx.objectStore(STORE_BLOBS).get(key);
      req.onsuccess = () => resolve(req.result ? req.result.blob : null);
      req.onerror = () => reject(req.error);
    });
  }

  async function idbDeleteSession(id) {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction([STORE_SESSIONS, STORE_BLOBS], "readwrite");
      tx.objectStore(STORE_SESSIONS).delete(id);
      const blobStore = tx.objectStore(STORE_BLOBS);
      const idx = blobStore.index("by_session");
      const cursorReq = idx.openCursor(IDBKeyRange.only(id));
      cursorReq.onsuccess = (ev) => {
        const cursor = ev.target.result;
        if (cursor) {
          cursor.delete();
          cursor.continue();
        }
      };
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }

  async function idbPutSessionWithBlobs(sessionRecord, blobEntries) {
    const db = await openDB();
    // Delete any old blobs for same session ID first to avoid stale orphans
    await idbDeleteSession(sessionRecord.id).catch(() => {});
    return new Promise((resolve, reject) => {
      const tx = db.transaction([STORE_SESSIONS, STORE_BLOBS], "readwrite");
      tx.objectStore(STORE_SESSIONS).put(sessionRecord);
      const bs = tx.objectStore(STORE_BLOBS);
      for (const entry of blobEntries) {
        bs.put({
          key: entry.key,
          session_id: sessionRecord.id,
          blob: entry.blob,
        });
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }

  async function requestPersistentStorage() {
    try {
      if (navigator.storage && typeof navigator.storage.persist === "function") {
        await navigator.storage.persist();
      }
    } catch {
      // Ignore silently
    }
  }

  // ---------- Pure-JS ZIP Reader (ZIP_STORED + DecompressionStream deflate-raw fallback) ----------
  async function inflateRawBytes(uint8) {
    if (typeof DecompressionStream === "undefined") {
      throw new Error(L("err_deflate_unsupported"));
    }
    const ds = new DecompressionStream("deflate-raw");
    const writer = ds.writable.getWriter();
    writer.write(uint8);
    writer.close();
    const res = new Response(ds.readable);
    return new Uint8Array(await res.arrayBuffer());
  }

  async function unzipArrayBuffer(arrayBuffer, onProgress) {
    const view = new DataView(arrayBuffer);
    const bytes = new Uint8Array(arrayBuffer);
    const len = bytes.length;

    // Locate End of Central Directory record (0x06054b50)
    const minPos = Math.max(0, len - 65557);
    let eocdOffset = -1;
    for (let i = len - 22; i >= minPos; i--) {
      if (view.getUint32(i, true) === 0x06054b50) {
        eocdOffset = i;
        break;
      }
    }
    if (eocdOffset < 0) {
      throw new Error(L("err_zip_invalid"));
    }

    const totalEntries = view.getUint16(eocdOffset + 10, true);
    const cdOffset = view.getUint32(eocdOffset + 16, true);
    const decoder = new TextDecoder("utf-8");

    const files = new Map();
    let ptr = cdOffset;

    for (let i = 0; i < totalEntries; i++) {
      if (ptr + 46 > len || view.getUint32(ptr, true) !== 0x02014b50) {
        throw new Error(L("err_zip_header"));
      }
      const method = view.getUint16(ptr + 10, true);
      const compSize = view.getUint32(ptr + 20, true);
      const nameLen = view.getUint16(ptr + 28, true);
      const extraLen = view.getUint16(ptr + 30, true);
      const commentLen = view.getUint16(ptr + 32, true);
      const localOffset = view.getUint32(ptr + 42, true);

      const rawName = decoder.decode(bytes.subarray(ptr + 46, ptr + 46 + nameLen));
      ptr += 46 + nameLen + extraLen + commentLen;

      const normName = rawName.replace(/\\/g, "/").replace(/^\/+/, "");
      if (!normName || normName.endsWith("/") || normName.includes("..")) {
        continue;
      }

      if (localOffset + 30 > len || view.getUint32(localOffset, true) !== 0x04034b50) {
        throw new Error(L("err_zip_local", { name: normName }));
      }
      const lNameLen = view.getUint16(localOffset + 26, true);
      const lExtraLen = view.getUint16(localOffset + 28, true);
      const dataStart = localOffset + 30 + lNameLen + lExtraLen;
      const dataEnd = dataStart + compSize;
      if (dataEnd > len) {
        throw new Error(L("err_zip_incomplete", { name: normName }));
      }

      const slice = bytes.subarray(dataStart, dataEnd);
      let fileBytes = slice;
      if (method === 8) {
        fileBytes = await inflateRawBytes(slice);
      } else if (method !== 0) {
        throw new Error(L("err_zip_compression", { method, name: normName }));
      }

      files.set(normName, new Blob([fileBytes], { type: mimeFromName(normName) }));
      if (onProgress) {
        onProgress((i + 1) / Math.max(1, totalEntries), normName);
      }
    }

    return files;
  }

  async function importPackArrayBuffer(arrayBuffer, onProgress) {
    if (onProgress) onProgress(0.05, L("unpacking_pack"));
    const files = await unzipArrayBuffer(arrayBuffer, (frac, name) => {
      if (onProgress) onProgress(0.05 + frac * 0.55, L("reading_entry", { name }));
    });

    // Find session.json at root or inside a single top-level folder
    let manifestKey = null;
    for (const k of files.keys()) {
      if (k === "session.json" || k.endsWith("/session.json")) {
        manifestKey = k;
        break;
      }
    }
    if (!manifestKey) {
      throw new Error(L("err_manifest_missing"));
    }

    const prefix = manifestKey === "session.json" ? "" : manifestKey.slice(0, -"session.json".length);
    const manifestText = await files.get(manifestKey).text();
    const manifest = JSON.parse(manifestText);

    if (!manifest || !Array.isArray(manifest.items)) {
      throw new Error(L("err_manifest_invalid"));
    }

    const sessionId = manifest.share_token
      ? `tok_${manifest.share_token}`
      : `pack_${manifest.id || Date.now()}_${Math.random().toString(36).slice(2, 7)}`;

    const blobEntries = [];
    let totalBytes = 0;

    for (const [entryName, blob] of files.entries()) {
      if (entryName === manifestKey) continue;
      const relPath = prefix && entryName.startsWith(prefix) ? entryName.slice(prefix.length) : entryName;
      blobEntries.push({
        key: `${sessionId}::${relPath}`,
        blob,
      });
      totalBytes += blob.size;
    }

    if (onProgress) onProgress(0.75, L("saving_idb"));

    const record = {
      id: sessionId,
      share_token: manifest.share_token || "",
      title: manifest.title || L("session_default_title"),
      description: manifest.description || "",
      saved_at: new Date().toISOString(),
      total_size_bytes: totalBytes,
      item_count: manifest.items.length,
      manifest,
    };

    await idbPutSessionWithBlobs(record, blobEntries);
    await requestPersistentStorage();

    if (onProgress) onProgress(1, L("done"));
    return record;
  }

  // ---------- Application State ----------
  const state = {
    view: "overview",
    sourceMode: "live_source", // 'live_source' | 'prepared_clip' | 'offline'
    offlineSessionId: null,
    shareToken: null,
    pin: "",
    session: null,
    items: [],
    currentIndex: 0,
    seenIds: new Set(),
    showNote: true,
    loopEnabled: false,
    autoFadeOnPlay: true,
    playbackRate: 1,
    drawerOpen: false,
    tvMode: false,

    // Active clip bounds
    clipStart: 0,
    clipEnd: 0,
    clipDuration: 0,
    pendingSeek: null,

    // Object URLs to revoke cleanly on switch
    activeVideoObjUrl: null,
    drawerThumbUrls: [],

    // Freeze cues tracking
    firedFreezeIds: new Set(),
    freezeTimer: null,

    // Render loop state
    rvfcHandle: null,
    rafHandle: null,
    useRvfc: false,

    // Scrubbing
    scrubbing: false,
    wasPlayingBeforeScrub: false,

    // Zoom & Pan
    zoom: 1,
    panX: 0,
    panY: 0,

    // Wake Lock
    wakeLock: null,

    // Cached overview data for instant re-render on language switch (even offline)
    lastOfflineList: [],
    lastOnlineList: [],
    onlineReachable: null, // null = not yet fetched, true/false
    currentItemMode: "live_source",
    activeFreezeDuration: 0,

    // UI helpers
    toastTimer: null,
    flashTimer: null,
  };

  let sessionCanvas = null;

  // ---------- DOM references ----------
  const video = $("sessionVideo");
  const canvasEl = $("sessionCanvas");
  const stageWrap = $("stageWrap");
  const zoomLayer = $("zoomLayer");

  // ---------- Service Worker registration ----------
  if ("serviceWorker" in navigator) {
    window.addEventListener("load", () => {
      navigator.serviceWorker.register("./sw.js", { scope: "./" }).catch(() => {
        // SW requires HTTPS or localhost; silently ignored on HTTP LAN
      });
    });
  }

  // ---------- Wake Lock ----------
  async function acquireWakeLock() {
    if (state.view !== "player") return;
    try {
      if ("wakeLock" in navigator && document.visibilityState === "visible") {
        if (!state.wakeLock) {
          state.wakeLock = await navigator.wakeLock.request("screen");
          state.wakeLock.addEventListener("release", () => {
            state.wakeLock = null;
          });
        }
      }
    } catch {
      // Not available on HTTP LAN or unsupported
    }
  }

  function releaseWakeLock() {
    if (state.wakeLock) {
      state.wakeLock.release().catch(() => {});
      state.wakeLock = null;
    }
  }

  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible" && state.view === "player") {
      acquireWakeLock();
    }
  });

  // ---------- Toast & Flash ----------
  function showToast(msg, ms = 1900) {
    const el = $("stageToast");
    el.textContent = msg;
    el.classList.add("visible");
    if (state.toastTimer) clearTimeout(state.toastTimer);
    state.toastTimer = setTimeout(() => el.classList.remove("visible"), ms);
  }

  function flashPlayIcon(icon) {
    const el = $("stagePlayFlash");
    el.textContent = icon;
    el.classList.add("show");
    if (state.flashTimer) clearTimeout(state.flashTimer);
    state.flashTimer = setTimeout(() => el.classList.remove("show"), 320);
  }

  // ---------- URL & View switching ----------
  function showOverview(pushUrl = true) {
    stopRenderLoop();
    clearFreezeTimer();
    video.pause();
    revokeVideoObjUrl();
    revokeDrawerThumbUrls();
    releaseWakeLock();
    exitTvMode();
    resetZoom();

    state.view = "overview";
    state.session = null;
    state.items = [];
    state.offlineSessionId = null;
    state.shareToken = null;

    $("playerView").classList.add("hidden");
    $("overviewView").classList.remove("hidden");
    $("pinModal").classList.add("hidden");

    if (pushUrl && window.location.pathname !== "/session") {
      window.history.pushState({}, "", window.location.pathname || "./index.html");
    }
    loadOverview();
  }

  function enterPlayerView() {
    $("overviewView").classList.add("hidden");
    $("playerView").classList.remove("hidden");
    state.view = "player";
    acquireWakeLock();
    if (sessionCanvas) {
      requestAnimationFrame(() => sessionCanvas.syncLayout());
    }
  }

  function revokeVideoObjUrl() {
    if (state.activeVideoObjUrl) {
      try {
        URL.revokeObjectURL(state.activeVideoObjUrl);
      } catch {}
      state.activeVideoObjUrl = null;
    }
  }

  function revokeDrawerThumbUrls() {
    for (const u of state.drawerThumbUrls) {
      try {
        URL.revokeObjectURL(u);
      } catch {}
    }
    state.drawerThumbUrls = [];
  }

  // ---------- Overview Logic ----------
  async function updateStorageEstimate() {
    const line = $("storageInfoLine");
    if (!line) return;
    try {
      const offlineList = await idbListSessions();
      const offlineSum = offlineList.reduce((acc, s) => acc + (Number(s.total_size_bytes) || 0), 0);
      let extra = "";
      if (navigator.storage && typeof navigator.storage.estimate === "function") {
        const est = await navigator.storage.estimate();
        if (est && est.quota) {
          extra = L("storage_free", { free: fmtBytes(Math.max(0, est.quota - (est.usage || 0))) });
        }
      }
      line.textContent = L("storage_used", { used: fmtBytes(offlineSum) }) + extra;
    } catch {
      line.textContent = L("storage_active");
    }
  }

  function renderOfflineCards(offlineList) {
    const offGrid = $("offlineSessionsGrid");
    const offEmpty = $("offlineEmptyMsg");
    const list = Array.isArray(offlineList) ? offlineList : [];
    $("offlineCountBadge").textContent = String(list.length);
    offGrid.innerHTML = "";
    if (list.length === 0) {
      offEmpty.textContent = tr("tablet.offline_empty", "online_none_pc");
      offEmpty.classList.remove("hidden");
      return;
    }
    offEmpty.classList.add("hidden");
    const locale = DATE_LOCALES[getLang()] || "de-DE";
    for (const s of list) {
      const card = document.createElement("article");
      card.className = "session-card";
      const dateStr = s.saved_at ? new Date(s.saved_at).toLocaleDateString(locale) : "";
      card.innerHTML = `
        <div class="session-card-top">
          <div>
            <h3 class="session-card-title">${escHtml(s.title)}</h3>
            ${s.description ? `<p class="session-card-desc">${escHtml(s.description)}</p>` : ""}
          </div>
          <span class="badge offline">${escHtml(L("badge_offline_ready"))}</span>
        </div>
        <div class="session-card-meta">
          <span>🎬 ${escHtml(L("scenes_meta", { count: s.item_count || 0 }))}</span>
          <span>💾 ${fmtBytes(s.total_size_bytes || 0)}</span>
          ${dateStr ? `<span>📅 ${escHtml(dateStr)}</span>` : ""}
        </div>
        <div class="session-card-actions">
          <button class="btn primary" data-open-offline="${escHtml(s.id)}" type="button">${escHtml(L("open_btn"))}</button>
          <button class="btn danger icon-only" data-del-offline="${escHtml(s.id)}" type="button" title="${escHtml(L("delete_offline_title"))}">🗑</button>
        </div>
      `;
      offGrid.appendChild(card);
    }
  }

  function renderOnlineCards(onlineList, reachable) {
    const onGrid = $("onlineSessionsGrid");
    const onEmpty = $("onlineEmptyMsg");
    const netBadge = $("networkStatusBadge");
    if (reachable === null) {
      netBadge.className = "badge live";
      netBadge.textContent = tr("tablet.connecting", "badge_wifi_live");
      return;
    }
    if (!reachable) {
      netBadge.className = "badge offline";
      netBadge.textContent = L("badge_offline_mode");
      $("onlineCountBadge").textContent = "0";
      onGrid.innerHTML = "";
      onEmpty.textContent = L("online_no_contact");
      onEmpty.classList.remove("hidden");
      return;
    }
    const list = Array.isArray(onlineList) ? onlineList : [];
    netBadge.className = "badge live";
    netBadge.textContent = L("badge_wifi_live");
    $("onlineCountBadge").textContent = String(list.length);
    onGrid.innerHTML = "";
    if (list.length === 0) {
      onEmpty.textContent = L("online_none_pc");
      onEmpty.classList.remove("hidden");
      return;
    }
    onEmpty.classList.add("hidden");
    for (const s of list) {
      const isPrepared = s.prepared_status === "ready";
      const card = document.createElement("article");
      card.className = "session-card";
      const badgeHtml = isPrepared
        ? `<span class="badge prepared">${escHtml(L("badge_720_ready"))}</span>`
        : `<span class="badge live">${escHtml(L("badge_wifi_live"))}</span>`;
      const lockIcon = s.has_pin || s.pin_required ? "🔒 " : "";
      card.innerHTML = `
        <div class="session-card-top">
          <div>
            <h3 class="session-card-title">${lockIcon}${escHtml(s.title)}</h3>
            ${s.description ? `<p class="session-card-desc">${escHtml(s.description)}</p>` : ""}
          </div>
          ${badgeHtml}
        </div>
        <div class="session-card-meta">
          <span>🎬 ${escHtml(L("scenes_meta", { count: s.item_count || 0 }))}</span>
          ${s.total_size_bytes ? `<span>💾 ${fmtBytes(s.total_size_bytes)}</span>` : ""}
          ${s.team_name ? `<span>🤾 ${escHtml(s.team_name)}</span>` : ""}
        </div>
        <div class="session-card-actions">
          <button class="btn primary" data-open-online="${escHtml(s.share_token)}" type="button">${escHtml(L("start_btn"))}</button>
        </div>
      `;
      onGrid.appendChild(card);
    }
  }

  async function loadOverview() {
    // 1. Offline sessions from IndexedDB
    let offlineList = [];
    try {
      offlineList = await idbListSessions();
    } catch {
      offlineList = [];
    }
    state.lastOfflineList = offlineList;
    renderOfflineCards(offlineList);
    updateStorageEstimate();

    // 2. Online PC sessions
    try {
      const resp = await fetch("/api/sessions/public", { cache: "no-store", headers: langHeaders() });
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      const data = await resp.json();
      const onlineList = Array.isArray(data) ? data : (data.sessions || []);
      state.lastOnlineList = onlineList;
      state.onlineReachable = true;
      renderOnlineCards(onlineList, true);
    } catch {
      state.lastOnlineList = [];
      state.onlineReachable = false;
      renderOnlineCards([], false);
    }
  }

  // ---------- Open Sessions ----------
  async function openOfflineSession(id, pushUrl = true) {
    const rec = await idbGetSession(id);
    if (!rec || !rec.manifest) {
      showOverview(true);
      return;
    }
    state.offlineSessionId = id;
    state.shareToken = rec.share_token || null;
    state.sourceMode = "offline";
    state.session = rec.manifest;
    state.items = Array.isArray(rec.manifest.items) ? rec.manifest.items : [];
    state.currentIndex = 0;
    state.seenIds = new Set();

    if (pushUrl) {
      window.history.pushState({}, "", `${window.location.pathname || "./index.html"}?offline=${encodeURIComponent(id)}`);
    }

    enterPlayerView();
    updateHeaderChrome();
    await buildClipLists();
    await loadClip(0, false);
  }

  function showPinModal(errText = "") {
    $("pinError").textContent = errText;
    $("pinInput").value = "";
    $("pinModal").classList.remove("hidden");
    setTimeout(() => $("pinInput").focus(), 60);
  }

  async function openOnlineSession(token, pin = "", pushUrl = true) {
    state.shareToken = token;
    state.pin = pin || state.pin || "";
    const headers = langHeaders();
    if (state.pin) headers["X-Session-Pin"] = state.pin;

    let resp;
    try {
      resp = await fetch(`/api/sessions/by-token/${encodeURIComponent(token)}`, {
        headers,
        cache: "no-store",
      });
    } catch {
      // Fallback: check if we already have this session offline in IndexedDB!
      const offlineRec = await idbGetSession(`tok_${token}`).catch(() => null);
      if (offlineRec) {
        await openOfflineSession(offlineRec.id, false);
        showToast(L("toast_offline_copy"));
        return;
      }
      alert(L("server_unreachable"));
      showOverview(true);
      return;
    }

    if (resp.status === 401) {
      let body = {};
      try { body = await resp.json(); } catch {}
      const errMsg = state.pin ? L("pin_wrong") : (body.detail || "");
      showPinModal(errMsg);
      return;
    }

    if (!resp.ok) {
      alert(L("session_load_failed", { status: resp.status }));
      showOverview(true);
      return;
    }

    $("pinModal").classList.add("hidden");
    const manifest = await resp.json();

    state.session = manifest;
    state.items = Array.isArray(manifest.items) ? manifest.items : [];
    state.currentIndex = 0;
    state.seenIds = new Set();

    const anyPrepared = manifest.prepared_status === "ready" ||
      Boolean(manifest.all_prepared) ||
      state.items.some((it) => isPreparedItem(it));
    state.sourceMode = anyPrepared ? "prepared_clip" : "live_source";

    if (pushUrl && window.location.pathname !== `/session/${token}`) {
      window.history.pushState({}, "", `/session/${encodeURIComponent(token)}`);
    }

    enterPlayerView();
    updateHeaderChrome();
    await buildClipLists();
    await loadClip(0, false);
  }

  function isPreparedItem(it) {
    if (!it) return false;
    return (
      it.media_mode === "prepared_clip" ||
      it.mode === "prepared_clip" ||
      it.playback_mode === "prepared_clip" ||
      Boolean(it.prepared || it.is_prepared)
    );
  }

  function itemSeenKey(it, idx) {
    if (it && it.item_id != null) return it.item_id;
    if (it && it.id != null) return it.id;
    return idx;
  }

  function itemDisplayTitle(it, idx) {
    if (it && (it.display_title || it.title || it.clip_title)) {
      return it.display_title || it.title || it.clip_title;
    }
    if (it && it.tag) {
      return translateTag(it.tag);
    }
    return L("scene_fallback", { idx: idx + 1 });
  }

  function appendPinQuery(url) {
    if (!url || !state.pin) return url;
    if (url.includes("pin=")) return url;
    const sep = url.includes("?") ? "&" : "?";
    return `${url}${sep}pin=${encodeURIComponent(state.pin)}`;
  }

  function updateHeaderChrome() {
    const saveBtn = $("btnSaveOffline");
    updateModeBadge();
    if (state.sourceMode === "offline") {
      saveBtn.classList.add("hidden");
    } else {
      saveBtn.classList.remove("hidden");
    }

    $("phSessionName").textContent = (state.session && state.session.title) || L("session_fallback");
    $("drawerTitle").textContent = tr("tablet.scenes_count", "scenes_count", { count: state.items.length });
  }

  // ---------- Clip Drawer & Portrait List ----------
  async function buildClipLists() {
    revokeDrawerThumbUrls();
    const drawerList = $("drawerList");
    const portraitList = $("portraitClips");
    drawerList.innerHTML = "";
    portraitList.innerHTML = "";

    for (let i = 0; i < state.items.length; i++) {
      const it = state.items[i];
      let thumbSrc = "";

      if (state.sourceMode === "offline" && state.offlineSessionId && it.thumb_file) {
        try {
          const blob = await idbGetBlob(`${state.offlineSessionId}::${it.thumb_file}`);
          if (blob) {
            thumbSrc = URL.createObjectURL(blob);
            state.drawerThumbUrls.push(thumbSrc);
          }
        } catch {}
      } else if (it.thumb_url) {
        thumbSrc = appendPinQuery(it.thumb_url);
      }

      const dur = Math.max(0, Number(it.duration || (it.clip_end - it.clip_start) || 0));
      const drawCount = Array.isArray(it.drawings) ? it.drawings.length : 0;
      const html = `
        <div class="drawer-thumb">
          ${thumbSrc ? `<img src="${escHtml(thumbSrc)}" alt="" loading="lazy">` : "🎬"}
          <span class="drawer-idx">${i + 1}</span>
          ${state.seenIds.has(itemSeenKey(it, i)) ? `<span class="drawer-seen">✓</span>` : ""}
        </div>
        <div class="drawer-meta">
          <div class="drawer-item-title">${escHtml(itemDisplayTitle(it, i))}</div>
          <div class="drawer-item-sub">
            <span>${fmtTime(dur)}</span>
            ${drawCount > 0 ? `<span>· ✎ ${drawCount}</span>` : ""}
            ${isPreparedItem(it) ? "<span>· 720p</span>" : ""}
          </div>
          ${it.coach_note ? `<div class="drawer-item-note">📝 ${escHtml(L("note_label"))}: ${escHtml(it.coach_note)}</div>` : ""}
        </div>
      `;

      const b1 = document.createElement("button");
      b1.type = "button";
      b1.className = "drawer-item" + (i === state.currentIndex ? " active" : "");
      b1.dataset.clipIdx = String(i);
      b1.innerHTML = html;
      drawerList.appendChild(b1);

      const b2 = b1.cloneNode(true);
      portraitList.appendChild(b2);
    }
  }

  function refreshClipListActiveStates() {
    document.querySelectorAll("[data-clip-idx]").forEach((btn) => {
      const idx = Number(btn.dataset.clipIdx);
      btn.classList.toggle("active", idx === state.currentIndex);
      const it = state.items[idx];
      const key = itemSeenKey(it, idx);
      const thumb = btn.querySelector(".drawer-thumb");
      if (thumb) {
        let seenEl = thumb.querySelector(".drawer-seen");
        if (state.seenIds.has(key) && !seenEl) {
          seenEl = document.createElement("span");
          seenEl.className = "drawer-seen";
          seenEl.textContent = "✓";
          thumb.appendChild(seenEl);
        }
      }
    });
  }

  // ---------- Load & Play Clip (ALL 3 MODES) ----------
  function clearFreezeTimer() {
    if (state.freezeTimer) {
      clearTimeout(state.freezeTimer);
      state.freezeTimer = null;
    }
    state.activeFreezeDuration = 0;
    $("freezeBanner").classList.add("hidden");
  }

  async function loadClip(index, autoplay = true) {
    if (state.items.length === 0) {
      $("phSceneTitle").textContent = L("no_scenes");
      return;
    }
    const clampedIdx = Math.max(0, Math.min(state.items.length - 1, index));
    state.currentIndex = clampedIdx;
    const item = state.items[clampedIdx];
    const itemKey = itemSeenKey(item, clampedIdx);
    state.seenIds.add(itemKey);

    stopRenderLoop();
    clearFreezeTimer();
    resetZoom();
    video.pause();
    state.firedFreezeIds.clear();

    if (sessionCanvas) {
      sessionCanvas.clearLive();
    }

    // Update titles & note pill
    const total = state.items.length;
    $("phSceneTitle").textContent = L("scene_header", {
      idx: clampedIdx + 1,
      total,
      title: itemDisplayTitle(item, clampedIdx),
    });
    const notePill = $("notePill");
    if (item.coach_note && item.coach_note.trim()) {
      notePill.textContent = item.coach_note.trim();
      notePill.classList.toggle("hidden", !state.showNote);
    } else {
      notePill.textContent = "";
      notePill.classList.add("hidden");
    }

    // Default speed & loop from item
    const defSpeed = Number(item.default_speed || 1);
    setPlaybackSpeed(defSpeed, false);
    state.loopEnabled = Boolean(item.loop_enabled);
    $("btnLoop").classList.toggle("active", state.loopEnabled);

    // Clip bounds math
    const itemMode = state.sourceMode === "offline"
      ? "offline"
      : (isPreparedItem(item) ? "prepared_clip" : "live_source");

    if (itemMode === "live_source") {
      state.clipStart = Math.max(0, Number(item.clip_start != null ? item.clip_start : (item.start_time || 0)));
      const rawEnd = Number(item.clip_end != null ? item.clip_end : (item.end_time || (state.clipStart + Number(item.duration || 10))));
      state.clipEnd = Math.max(state.clipStart + 0.2, rawEnd);
      state.clipDuration = state.clipEnd - state.clipStart;
    } else {
      state.clipStart = 0;
      const d = Number(item.duration || 0);
      state.clipEnd = d > 0 ? d : 0;
      state.clipDuration = state.clipEnd;
    }

    // Set prepared drawings on Layer 1 (default off if burned into prepared/offline clip to prevent double-render)
    if (sessionCanvas) {
      const hasBurnedDrawings = Boolean(
        item.burn_drawings ||
        (itemMode !== "live_source" && state.session && state.session.burn_drawings)
      );
      const showD = !hasBurnedDrawings && item.show_drawings !== false && item.show_drawings !== 0;
      sessionCanvas.setPreparedDrawings(item.drawings || [], { showPrepared: showD });
      $("btnTogglePrepared").classList.toggle("active", showD);
    }

    renderScrubMarkers();
    updateScrubUI(0);
    $("btnPrevClip").disabled = clampedIdx <= 0;
    $("btnNextClip").disabled = clampedIdx >= total - 1;
    refreshClipListActiveStates();

    // Update badge per current clip
    state.currentItemMode = itemMode;
    if (state.sourceMode !== "offline") {
      updateModeBadge(itemMode);
    }

    // Load video source (check active logical key before revoking an in-use offline Blob URL!)
    const curSrc = video.getAttribute("data-logical-src");
    if (state.sourceMode === "offline") {
      const relFile = item.clip_file || item.file;
      const offlineKey = `${state.offlineSessionId}::${relFile}`;
      if (curSrc === offlineKey && state.activeVideoObjUrl && video.readyState >= 1) {
        state.pendingSeek = { targetTime: state.clipStart, autoplay };
        applyPendingSeek();
        return;
      }
      revokeVideoObjUrl();
      const blob = relFile ? await idbGetBlob(offlineKey) : null;
      if (!blob) {
        showToast(L("missing_offline_video"), 2800);
        return;
      }
      const srcUrl = URL.createObjectURL(blob);
      state.activeVideoObjUrl = srcUrl;
      state.pendingSeek = { targetTime: state.clipStart, autoplay };
      video.setAttribute("data-logical-src", offlineKey);
      video.src = srcUrl;
      video.load();
    } else {
      revokeVideoObjUrl();
      const srcUrl = appendPinQuery(item.stream_url || "");
      if (!srcUrl) {
        showToast(L("no_video_url"));
        return;
      }
      state.pendingSeek = { targetTime: state.clipStart, autoplay };
      if (curSrc === srcUrl && video.readyState >= 1) {
        applyPendingSeek();
      } else {
        video.setAttribute("data-logical-src", srcUrl);
        video.src = srcUrl;
        video.load();
      }
    }
  }

  function applyPendingSeek() {
    if (!state.pendingSeek) return;
    const { targetTime, autoplay } = state.pendingSeek;
    state.pendingSeek = null;

    // For prepared/offline clips, fallback to actual video.duration if manifest lacked it
    if (state.clipStart === 0 && Number.isFinite(video.duration) && video.duration > 0) {
      if (!state.clipDuration || state.clipEnd <= 0 || state.clipEnd > video.duration + 0.5) {
        state.clipDuration = video.duration;
        state.clipEnd = video.duration;
        renderScrubMarkers();
      }
    }

    const clamped = Math.max(0, Math.min(video.duration || targetTime, targetTime));
    try {
      video.currentTime = clamped;
    } catch {}
    video.playbackRate = state.playbackRate;
    updateScrubUI(getRelTime());
    if (sessionCanvas) {
      sessionCanvas.syncLayout();
      sessionCanvas.render(getRelTime());
    }
    if (autoplay) {
      playVideo();
    }
  }

  function getRelTime() {
    const raw = Number(video.currentTime) || 0;
    const rel = raw - state.clipStart;
    if (state.clipDuration > 0) {
      return Math.max(0, Math.min(state.clipDuration, rel));
    }
    return Math.max(0, rel);
  }

  function seekToRel(relT) {
    const dur = state.clipDuration || video.duration || 0;
    const clampedRel = Math.max(0, Math.min(dur, relT));
    const absT = state.clipStart + clampedRel;
    state.firedFreezeIds.clear();
    clearFreezeTimer();
    try {
      video.currentTime = Math.max(0, Math.min(video.duration || absT, absT));
    } catch {}
    updateScrubUI(clampedRel);
    if (sessionCanvas) sessionCanvas.render(clampedRel);
  }

  async function playVideo() {
    clearFreezeTimer();
    if (state.autoFadeOnPlay && sessionCanvas && sessionCanvas.hasLiveStrokes()) {
      sessionCanvas.fadeOutLive(500);
    }
    // If at end of clip, restart from beginning of clip
    if (state.clipDuration > 0 && getRelTime() >= state.clipDuration - 0.08) {
      seekToRel(0);
    }
    video.playbackRate = state.playbackRate;
    try {
      await video.play();
    } catch {
      // Autoplay might be blocked on first load
    }
    updatePlayButton();
  }

  function pauseVideo() {
    video.pause();
    stopRenderLoop();
    updatePlayButton();
  }

  function togglePlayPause() {
    if (video.paused || video.ended) {
      playVideo();
      flashPlayIcon("▶");
    } else {
      pauseVideo();
      flashPlayIcon("⏸");
    }
  }

  function updatePlayButton() {
    const btn = $("btnPlayPause");
    btn.textContent = video.paused || video.ended ? "▶" : "⏸";
  }

  function setPlaybackSpeed(speed, announce = false) {
    const s = Number(speed) || 1;
    state.playbackRate = s;
    video.playbackRate = s;
    document.querySelectorAll(".speed-pill").forEach((pill) => {
      pill.classList.toggle("active", Math.abs(Number(pill.dataset.speed) - s) < 0.01);
    });
    if (announce) showToast(L("toast_speed", { speed: s }), 900);
  }

  // ---------- On-Demand Render Loop (0% CPU when paused!) ----------
  function startRenderLoop() {
    stopRenderLoop();
    if (typeof video.requestVideoFrameCallback === "function") {
      state.useRvfc = true;
      const tick = () => {
        if (video.paused || video.ended) {
          state.rvfcHandle = null;
          return;
        }
        onPlaybackTick();
        state.rvfcHandle = video.requestVideoFrameCallback(tick);
      };
      state.rvfcHandle = video.requestVideoFrameCallback(tick);
    } else {
      state.useRvfc = false;
      const tick = () => {
        if (video.paused || video.ended) {
          state.rafHandle = null;
          return;
        }
        onPlaybackTick();
        state.rafHandle = requestAnimationFrame(tick);
      };
      state.rafHandle = requestAnimationFrame(tick);
    }
  }

  function stopRenderLoop() {
    if (state.rvfcHandle !== null && typeof video.cancelVideoFrameCallback === "function") {
      video.cancelVideoFrameCallback(state.rvfcHandle);
      state.rvfcHandle = null;
    }
    if (state.rafHandle !== null) {
      cancelAnimationFrame(state.rafHandle);
      state.rafHandle = null;
    }
  }

  function onPlaybackTick() {
    if (state.scrubbing) return;
    const relT = getRelTime();

    // Check optional freeze_seconds cue
    if (!video.paused && sessionCanvas) {
      const cues = sessionCanvas.getFreezeCues();
      for (const cue of cues) {
        if (!state.firedFreezeIds.has(cue.id) && relT >= cue.t && relT <= cue.t + 0.25) {
          state.firedFreezeIds.add(cue.id);
          pauseVideo();
          const banner = $("freezeBanner");
          state.activeFreezeDuration = cue.duration;
          banner.textContent = L("freeze_timed", { sec: cue.duration.toFixed(1) });
          banner.classList.remove("hidden");
          state.freezeTimer = setTimeout(() => {
            banner.classList.add("hidden");
            state.activeFreezeDuration = 0;
            state.freezeTimer = null;
            if (state.view === "player") {
              playVideo();
            }
          }, cue.duration * 1000);
          updateScrubUI(relT);
          sessionCanvas.render(relT);
          return;
        }
      }
    }

    // Clamp/loop at clip end
    if (state.clipEnd > 0 && video.currentTime >= state.clipEnd - 0.04) {
      if (state.loopEnabled) {
        seekToRel(0);
        if (video.paused) playVideo();
      } else {
        pauseVideo();
        seekToRel(state.clipDuration);
      }
      return;
    }

    updateScrubUI(relT);
    if (sessionCanvas) sessionCanvas.render(relT);
  }

  // ---------- Scrub Bar UI & Interaction ----------
  function renderScrubMarkers() {
    const host = $("scrubMarkers");
    host.innerHTML = "";
    const dur = state.clipDuration || 0;
    if (!sessionCanvas || dur <= 0) return;

    for (const m of sessionCanvas.getMarkerTimes()) {
      const pct = Math.max(0, Math.min(100, (m.t / dur) * 100));
      const dot = document.createElement("span");
      dot.className = "scrub-dot" + (m.freeze > 0 ? " freeze" : "");
      dot.style.left = `${pct}%`;
      if (m.freeze <= 0 && m.color) {
        dot.style.background = m.color;
      }
      host.appendChild(dot);
    }
  }

  function updateScrubUI(relT) {
    const dur = state.clipDuration || video.duration || 0;
    const pct = dur > 0 ? Math.max(0, Math.min(100, (relT / dur) * 100)) : 0;
    $("scrubFill").style.width = `${pct}%`;
    $("scrubThumb").style.left = `${pct}%`;
    $("timeCurrent").textContent = fmtTime(relT);
    $("timeDuration").textContent = fmtTime(dur);
  }

  function initScrubBar() {
    const wrap = $("scrubTrackWrap");
    const bubble = $("scrubBubble");
    let activePid = null;

    function clientXToRel(clientX) {
      const rect = wrap.getBoundingClientRect();
      const frac = Math.max(0, Math.min(1, (clientX - rect.left) / Math.max(1, rect.width)));
      const dur = state.clipDuration || video.duration || 0;
      return { frac, relT: frac * dur };
    }

    wrap.addEventListener("pointerdown", (ev) => {
      if (ev.isPrimary === false) return;
      ev.preventDefault();
      activePid = ev.pointerId;
      state.scrubbing = true;
      state.wasPlayingBeforeScrub = !video.paused;
      if (state.wasPlayingBeforeScrub) video.pause();
      try { wrap.setPointerCapture(ev.pointerId); } catch {}
      const { frac, relT } = clientXToRel(ev.clientX);
      bubble.classList.remove("hidden");
      bubble.style.left = `${frac * 100}%`;
      bubble.textContent = fmtTime(relT);
      seekToRel(relT);
    });

    wrap.addEventListener("pointermove", (ev) => {
      if (!state.scrubbing || ev.pointerId !== activePid) return;
      ev.preventDefault();
      const { frac, relT } = clientXToRel(ev.clientX);
      bubble.style.left = `${frac * 100}%`;
      bubble.textContent = fmtTime(relT);
      seekToRel(relT);
    });

    function endScrub(ev) {
      if (!state.scrubbing || ev.pointerId !== activePid) return;
      try {
        if (wrap.hasPointerCapture && wrap.hasPointerCapture(ev.pointerId)) {
          wrap.releasePointerCapture(ev.pointerId);
        }
      } catch {}
      activePid = null;
      state.scrubbing = false;
      bubble.classList.add("hidden");
      if (state.wasPlayingBeforeScrub) {
        playVideo();
      }
    }

    wrap.addEventListener("pointerup", endScrub);
    wrap.addEventListener("pointercancel", endScrub);
  }

  // ---------- Zoom / Pan / Tap / TV-Mode Laser Gestures ----------
  function applyZoomTransform() {
    zoomLayer.style.transform = `translate(${state.panX}px, ${state.panY}px) scale(${state.zoom})`;
    const badge = $("zoomResetBadge");
    if (state.zoom > 1.02) {
      badge.textContent = `${state.zoom.toFixed(1)}× ↺`;
      badge.classList.remove("hidden");
    } else {
      badge.classList.add("hidden");
    }
  }

  function clampPan() {
    if (state.zoom <= 1) {
      state.panX = 0;
      state.panY = 0;
      return;
    }
    const rect = stageWrap.getBoundingClientRect();
    const maxX = (rect.width * (state.zoom - 1)) / 2;
    const maxY = (rect.height * (state.zoom - 1)) / 2;
    state.panX = Math.max(-maxX, Math.min(maxX, state.panX));
    state.panY = Math.max(-maxY, Math.min(maxY, state.panY));
  }

  function resetZoom() {
    state.zoom = 1;
    state.panX = 0;
    state.panY = 0;
    applyZoomTransform();
  }

  function enterTvMode() {
    state.tvMode = true;
    setDrawMode(false);
    setDrawerOpen(false);
    $("playerView").classList.add("tv-mode");
    showToast(L("toast_tv_hint"), 2400);
    requestAnimationFrame(() => sessionCanvas && sessionCanvas.syncLayout());
  }

  function exitTvMode() {
    if (!state.tvMode) return;
    state.tvMode = false;
    $("playerView").classList.remove("tv-mode");
    if (sessionCanvas) sessionCanvas.clearLaserPoint();
    requestAnimationFrame(() => sessionCanvas && sessionCanvas.syncLayout());
  }

  function initStageGestures() {
    let activePointers = new Map();
    let pinchStartDist = 0;
    let pinchStartZoom = 1;
    let twoFingerStartTs = 0;
    let twoFingerMoved = false;

    let tapStartTs = 0;
    let tapStartX = 0;
    let tapStartY = 0;
    let lastTapTs = 0;
    let panStartX = 0;
    let panStartY = 0;
    let panOriginX = 0;
    let panOriginY = 0;
    let isPanning = false;
    let longPressTimer = null;
    let laserActive = false;

    function isInteractiveTarget(el) {
      return el && el.closest && el.closest("button, a, input, select, .clip-drawer, .draw-palette, .note-pill");
    }

    function cancelLongPress() {
      if (longPressTimer) {
        clearTimeout(longPressTimer);
        longPressTimer = null;
      }
    }

    stageWrap.addEventListener("pointerdown", (ev) => {
      if (isInteractiveTarget(ev.target)) return;
      if (ev.pointerType === "pen") return; // Handled by DavidSessionCanvas auto-arm!
      if (sessionCanvas && sessionCanvas.isDrawEnabled()) return;

      activePointers.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });

      if (activePointers.size === 2) {
        cancelLongPress();
        if (laserActive && sessionCanvas) {
          laserActive = false;
          sessionCanvas.clearLaserPoint();
        }
        const pts = [...activePointers.values()];
        pinchStartDist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
        pinchStartZoom = state.zoom;
        twoFingerStartTs = performance.now();
        twoFingerMoved = false;
        isPanning = false;
        return;
      }

      if (activePointers.size === 1) {
        tapStartTs = performance.now();
        tapStartX = ev.clientX;
        tapStartY = ev.clientY;
        panStartX = ev.clientX;
        panStartY = ev.clientY;
        panOriginX = state.panX;
        panOriginY = state.panY;
        isPanning = state.zoom > 1.02;

        if (state.tvMode) {
          cancelLongPress();
          longPressTimer = setTimeout(() => {
            laserActive = true;
            if (sessionCanvas) {
              const pt = sessionCanvas.getVideoRectNormalized(ev.clientX, ev.clientY);
              if (pt) sessionCanvas.setLaserPoint(pt.x, pt.y);
            }
          }, 360);
        }
      }
    });

    stageWrap.addEventListener("pointermove", (ev) => {
      if (!activePointers.has(ev.pointerId)) return;
      activePointers.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });

      if (activePointers.size === 2) {
        const pts = [...activePointers.values()];
        const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
        if (Math.abs(dist - pinchStartDist) > 12) {
          twoFingerMoved = true;
          const nextZoom = Math.max(1, Math.min(4, pinchStartZoom * (dist / Math.max(1, pinchStartDist))));
          state.zoom = nextZoom;
          clampPan();
          applyZoomTransform();
        }
        return;
      }

      if (laserActive && sessionCanvas) {
        ev.preventDefault();
        const pt = sessionCanvas.getVideoRectNormalized(ev.clientX, ev.clientY);
        if (pt) sessionCanvas.setLaserPoint(pt.x, pt.y);
        return;
      }

      const moved = Math.hypot(ev.clientX - tapStartX, ev.clientY - tapStartY);
      if (moved > 12) cancelLongPress();

      if (isPanning && state.zoom > 1.02) {
        state.panX = panOriginX + (ev.clientX - panStartX);
        state.panY = panOriginY + (ev.clientY - panStartY);
        clampPan();
        applyZoomTransform();
      }
    });

    function onPointerEnd(ev) {
      if (!activePointers.has(ev.pointerId)) return;
      const wasTwo = activePointers.size === 2;
      activePointers.delete(ev.pointerId);
      cancelLongPress();

      if (laserActive && activePointers.size === 0) {
        laserActive = false;
        if (sessionCanvas) sessionCanvas.clearLaserPoint();
        return;
      }

      if (wasTwo) {
        const elapsed = performance.now() - twoFingerStartTs;
        if (state.tvMode && !twoFingerMoved && elapsed < 420) {
          exitTvMode();
        }
        return;
      }

      if (activePointers.size === 0) {
        const elapsed = performance.now() - tapStartTs;
        const moved = Math.hypot(ev.clientX - tapStartX, ev.clientY - tapStartY);
        if (elapsed < 300 && moved < 14) {
          const now = performance.now();
          if (now - lastTapTs < 280) {
            lastTapTs = 0;
            if (state.zoom > 1.02) {
              resetZoom();
              showToast(L("toast_zoom_reset"), 900);
            } else {
              togglePlayPause();
            }
          } else {
            lastTapTs = now;
            togglePlayPause();
          }
        }
      }
    }

    stageWrap.addEventListener("pointerup", onPointerEnd);
    stageWrap.addEventListener("pointercancel", onPointerEnd);
  }

  // ---------- Smartphone Portrait Horizontal Swipe Mode ----------
  function initPortraitSwipe() {
    let startX = 0;
    let startY = 0;
    let startTouches = 0;
    let eligible = false;
    const mqPortrait = window.matchMedia ? window.matchMedia("(max-width: 640px)") : null;
    const notePillEl = $("notePill");

    function onTouchStart(ev) {
      startTouches = ev.touches ? ev.touches.length : 0;
      eligible = false;
      if (state.view !== "player" || state.tvMode) return;
      if (mqPortrait && !mqPortrait.matches) return;
      if (startTouches !== 1) return;
      if (state.zoom > 1.02) return;
      if (sessionCanvas && sessionCanvas.isDrawEnabled()) return;
      const target = ev.target;
      if (target && target.closest && target.closest("button, a, input, select, .clip-drawer, .draw-palette")) {
        return;
      }
      startX = ev.touches[0].clientX;
      startY = ev.touches[0].clientY;
      eligible = true;
    }

    function onTouchEnd(ev) {
      if (!eligible) return;
      eligible = false;
      if (state.zoom > 1.02) return;
      if (sessionCanvas && sessionCanvas.isDrawEnabled()) return;
      if (!ev.changedTouches || ev.changedTouches.length !== 1) return;
      const dx = ev.changedTouches[0].clientX - startX;
      const dy = ev.changedTouches[0].clientY - startY;
      if (Math.abs(dx) > 60 && Math.abs(dy) < 45) {
        if (dx < 0 && state.currentIndex < state.items.length - 1) {
          loadClip(state.currentIndex + 1, true);
        } else if (dx > 0 && state.currentIndex > 0) {
          loadClip(state.currentIndex - 1, true);
        }
      }
    }

    stageWrap.addEventListener("touchstart", onTouchStart, { passive: true });
    stageWrap.addEventListener("touchend", onTouchEnd, { passive: true });
    if (notePillEl) {
      notePillEl.addEventListener("touchstart", onTouchStart, { passive: true });
      notePillEl.addEventListener("touchend", onTouchEnd, { passive: true });
    }
  }

  // ---------- Draw Mode & Drawer Helpers ----------
  function setDrawMode(enabled) {
    const on = Boolean(enabled);
    if (sessionCanvas) sessionCanvas.setDrawEnabled(on);
    $("btnToggleDraw").classList.toggle("active", on);
    $("drawPalette").classList.toggle("hidden", !on);
    if (on && !video.paused) {
      pauseVideo();
      showToast(L("toast_draw_paused"), 1100);
    }
  }

  function setDrawerOpen(open) {
    state.drawerOpen = Boolean(open);
    $("clipDrawer").classList.toggle("open", state.drawerOpen);
    $("btnToggleDrawer").classList.toggle("active", state.drawerOpen);
  }

  // ---------- Download current Online Session for Offline ----------
  async function downloadCurrentSessionOffline() {
    if (!state.session || !state.shareToken) return;
    const modal = $("downloadModal");
    const statusText = $("downloadStatusText");
    const fill = $("downloadProgressFill");
    const errEl = $("downloadError");
    const closeBtn = $("btnDownloadClose");

    modal.classList.remove("hidden");
    closeBtn.classList.add("hidden");
    errEl.textContent = "";
    fill.style.width = "4%";
    statusText.textContent = L("dl_start");

    try {
      const packUrl = appendPinQuery(
        state.session.pack_download_url ||
        state.session.pack_url ||
        `/api/sessions/by-token/${encodeURIComponent(state.shareToken)}/pack`
      );
      const headers = langHeaders();
      if (state.pin) headers["X-Session-Pin"] = state.pin;

      const resp = await fetch(packUrl, { headers });
      if (!resp.ok) {
        throw new Error(L("dl_failed", { status: resp.status }));
      }

      const contentLen = Number(resp.headers.get("content-length") || 0);
      let buffer;
      if (resp.body && typeof resp.body.getReader === "function") {
        const reader = resp.body.getReader();
        const chunks = [];
        let received = 0;
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          chunks.push(value);
          received += value.byteLength;
          if (contentLen > 0) {
            const pct = Math.min(72, Math.round((received / contentLen) * 72));
            fill.style.width = `${pct}%`;
            statusText.textContent = L("dl_progress_total", { got: fmtBytes(received), total: fmtBytes(contentLen) });
          } else {
            statusText.textContent = L("dl_progress", { got: fmtBytes(received) });
          }
        }
        const merged = new Uint8Array(received);
        let offset = 0;
        for (const c of chunks) {
          merged.set(c, offset);
          offset += c.byteLength;
        }
        buffer = merged.buffer;
      } else {
        buffer = await resp.arrayBuffer();
      }

      const rec = await importPackArrayBuffer(buffer, (frac, msg) => {
        fill.style.width = `${Math.round(72 + frac * 28)}%`;
        statusText.textContent = msg;
      });

      state.offlineSessionId = rec.id;
      $("modeBadge").className = "badge offline";
      $("modeBadge").textContent = L("badge_offline_ready");
      modal.classList.add("hidden");
      showToast(L("toast_offline_saved"), 2400);
    } catch (err) {
      errEl.textContent = err.message || L("dl_unknown_err");
      closeBtn.classList.remove("hidden");
    }
  }

  // ---------- Wire Events ----------
  function initEvents() {
    // Language selectors (instant 1-tap switch in overview & player, 100% offline capable)
    const onLangSelectChange = (ev) => {
      switchLanguage(ev.target.value);
    };
    $("sessionLangSelect")?.addEventListener("change", onLangSelectChange);
    $("playerLangSelect")?.addEventListener("change", onLangSelectChange);

    // Overview buttons
    $("btnRefreshOverview").addEventListener("click", () => loadOverview());
    $("btnImportPack").addEventListener("click", () => $("packFileInput").click());

    $("packFileInput").addEventListener("change", async (ev) => {
      const file = ev.target.files && ev.target.files[0];
      ev.target.value = "";
      if (!file) return;

      const box = $("importProgressBox");
      const label = $("importProgressLabel");
      const fill = $("importProgressFill");
      box.classList.remove("hidden");
      fill.style.width = "4%";
      label.textContent = L("reading_entry", { name: file.name });

      try {
        const buf = await file.arrayBuffer();
        const rec = await importPackArrayBuffer(buf, (frac, msg) => {
          fill.style.width = `${Math.round(frac * 100)}%`;
          label.textContent = msg;
        });
        box.classList.add("hidden");
        await loadOverview();
        await openOfflineSession(rec.id, true);
        showToast(L("toast_offline_ready"), 2200);
      } catch (err) {
        label.textContent = L("error_prefix", { msg: err.message || err });
        setTimeout(() => box.classList.add("hidden"), 4200);
      }
    });

    // Delegated clicks on overview session cards
    $("overviewView").addEventListener("click", async (ev) => {
      const openOff = ev.target.closest("[data-open-offline]");
      if (openOff) {
        openOfflineSession(openOff.dataset.openOffline, true);
        return;
      }
      const delOff = ev.target.closest("[data-del-offline]");
      if (delOff) {
        const id = delOff.dataset.delOffline;
        if (window.confirm(L("confirm_delete_offline"))) {
          await idbDeleteSession(id);
          loadOverview();
        }
        return;
      }
      const openOn = ev.target.closest("[data-open-online]");
      if (openOn) {
        state.pin = "";
        openOnlineSession(openOn.dataset.openOnline, "", true);
      }
    });

    // Player header
    $("btnBackSessions").addEventListener("click", () => showOverview(true));
    $("btnSaveOffline").addEventListener("click", () => downloadCurrentSessionOffline());
    $("btnDownloadClose").addEventListener("click", () => $("downloadModal").classList.add("hidden"));

    $("btnToggleNote").addEventListener("click", () => {
      state.showNote = !state.showNote;
      $("btnToggleNote").classList.toggle("active", state.showNote);
      const pill = $("notePill");
      if (pill.textContent.trim()) {
        pill.classList.toggle("hidden", !state.showNote);
      }
    });

    $("btnToggleTv").addEventListener("click", () => {
      if (state.tvMode) exitTvMode();
      else enterTvMode();
    });
    $("btnExitTv").addEventListener("click", () => exitTvMode());

    $("btnToggleDrawer").addEventListener("click", () => setDrawerOpen(!state.drawerOpen));
    $("btnCloseDrawer").addEventListener("click", () => setDrawerOpen(false));
    $("zoomResetBadge").addEventListener("click", () => resetZoom());

    // Delegated clip list clicks (drawer + portrait list)
    function onClipListClick(ev) {
      const btn = ev.target.closest("[data-clip-idx]");
      if (!btn) return;
      const idx = Number(btn.dataset.clipIdx);
      setDrawerOpen(false);
      loadClip(idx, true);
    }
    $("drawerList").addEventListener("click", onClipListClick);
    $("portraitClips").addEventListener("click", onClipListClick);

    // Finger dock controls
    $("btnPrevClip").addEventListener("click", () => loadClip(state.currentIndex - 1, true));
    $("btnNextClip").addEventListener("click", () => loadClip(state.currentIndex + 1, true));
    $("btnBack2s").addEventListener("click", () => seekToRel(getRelTime() - 2));
    $("btnFwd2s").addEventListener("click", () => seekToRel(getRelTime() + 2));
    $("btnStepBack").addEventListener("click", () => {
      pauseVideo();
      seekToRel(getRelTime() - FRAME_STEP_S);
    });
    $("btnStepFwd").addEventListener("click", () => {
      pauseVideo();
      seekToRel(getRelTime() + FRAME_STEP_S);
    });
    $("btnPlayPause").addEventListener("click", () => togglePlayPause());

    document.querySelectorAll(".speed-pill").forEach((pill) => {
      pill.addEventListener("click", () => setPlaybackSpeed(Number(pill.dataset.speed), true));
    });

    $("btnLoop").addEventListener("click", () => {
      state.loopEnabled = !state.loopEnabled;
      $("btnLoop").classList.toggle("active", state.loopEnabled);
      showToast(state.loopEnabled ? L("toast_loop_on") : L("toast_loop_off"), 900);
    });

    $("btnToggleDraw").addEventListener("click", () => {
      setDrawMode(!(sessionCanvas && sessionCanvas.isDrawEnabled()));
    });

    // Taktik-Stift palette
    document.querySelectorAll("#drawPalette [data-tool]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const tool = btn.dataset.tool;
        if (sessionCanvas) sessionCanvas.setTool(tool);
        document.querySelectorAll("#drawPalette [data-tool]").forEach((b) => {
          b.classList.toggle("active", b === btn);
        });
      });
    });

    document.querySelectorAll("#drawPalette [data-color]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const color = btn.dataset.color;
        if (sessionCanvas) sessionCanvas.setColor(color);
        document.querySelectorAll("#drawPalette [data-color]").forEach((b) => {
          b.classList.toggle("active", b === btn);
        });
      });
    });

    $("btnTogglePrepared").addEventListener("click", () => {
      if (!sessionCanvas) return;
      const next = !sessionCanvas.showPrepared;
      sessionCanvas.setShowPrepared(next);
      $("btnTogglePrepared").classList.toggle("active", next);
    });

    $("btnToggleAutoFade").addEventListener("click", () => {
      state.autoFadeOnPlay = !state.autoFadeOnPlay;
      $("btnToggleAutoFade").classList.toggle("active", state.autoFadeOnPlay);
    });

    $("btnUndoLive").addEventListener("click", () => sessionCanvas && sessionCanvas.undo());
    $("btnClearLive").addEventListener("click", () => sessionCanvas && sessionCanvas.clearLive());

    // PIN modal
    $("pinForm").addEventListener("submit", (ev) => {
      ev.preventDefault();
      const val = $("pinInput").value.trim();
      if (!val) {
        $("pinError").textContent = L("pin_required_input");
        return;
      }
      if (state.shareToken) {
        openOnlineSession(state.shareToken, val, false);
      }
    });
    $("btnPinCancel").addEventListener("click", () => {
      $("pinModal").classList.add("hidden");
      showOverview(true);
    });

    // Video lifecycle events (zero polling when paused!)
    video.addEventListener("loadedmetadata", () => {
      if (state.pendingSeek) {
        applyPendingSeek();
      } else if (sessionCanvas) {
        sessionCanvas.syncLayout();
      }
    });
    video.addEventListener("play", () => {
      updatePlayButton();
      startRenderLoop();
    });
    video.addEventListener("pause", () => {
      updatePlayButton();
      stopRenderLoop();
      const t = getRelTime();
      updateScrubUI(t);
      if (sessionCanvas) sessionCanvas.render(t);
    });
    video.addEventListener("ended", () => {
      stopRenderLoop();
      if (state.loopEnabled) {
        seekToRel(0);
        playVideo();
      } else {
        updatePlayButton();
      }
    });
    video.addEventListener("seeked", () => {
      const t = getRelTime();
      updateScrubUI(t);
      if (sessionCanvas) sessionCanvas.render(t);
    });
    video.addEventListener("timeupdate", () => {
      if (video.paused && !state.scrubbing) {
        const t = getRelTime();
        updateScrubUI(t);
        if (sessionCanvas) sessionCanvas.render(t);
      }
    });

    // Keyboard shortcuts (convenient when previewing on PC / iPad Magic Keyboard)
    window.addEventListener("keydown", (ev) => {
      if (state.view !== "player") return;
      if (ev.target && (ev.target.tagName === "INPUT" || ev.target.tagName === "TEXTAREA")) return;
      if (ev.code === "Space") {
        ev.preventDefault();
        togglePlayPause();
      } else if (ev.code === "ArrowLeft") {
        ev.preventDefault();
        seekToRel(getRelTime() - 2);
      } else if (ev.code === "ArrowRight") {
        ev.preventDefault();
        seekToRel(getRelTime() + 2);
      } else if (ev.key === ",") {
        pauseVideo();
        seekToRel(getRelTime() - FRAME_STEP_S);
      } else if (ev.key === ".") {
        pauseVideo();
        seekToRel(getRelTime() + FRAME_STEP_S);
      } else if (ev.key === "Escape" && state.tvMode) {
        exitTvMode();
      }
    });

    // Browser history back/forward
    window.addEventListener("popstate", () => routeFromLocation(false));
  }

  // ---------- Initial Route ----------
  function routeFromLocation(push = false) {
    const path = window.location.pathname || "/session";
    const params = new URLSearchParams(window.location.search || "");
    const offlineId = params.get("offline");

    if (offlineId) {
      openOfflineSession(offlineId, push);
      return;
    }

    const match = path.match(/^\/session\/([^/]+)\/?$/);
    if (match && match[1]) {
      const token = decodeURIComponent(match[1]);
      const pinParam = params.get("pin") || "";
      openOnlineSession(token, pinParam, push);
      return;
    }

    showOverview(push);
  }

  async function boot() {
    // Initialize i18n first (safe offline fallback if i18n.js or server is unreachable)
    try {
      await window.DavidI18n?.init?.();
    } catch {}
    if (window.DavidI18n && typeof window.DavidI18n.onChange === "function") {
      window.DavidI18n.onChange(() => {
        applyTabletTranslations();
      });
    }

    sessionCanvas = new window.DavidSessionCanvas(canvasEl, video, {
      stageEl: stageWrap,
      onPenAutoArm: () => {
        $("btnToggleDraw").classList.add("active");
        $("drawPalette").classList.remove("hidden");
        if (!video.paused) pauseVideo();
        showToast(L("toast_pencil"), 1100);
      },
      onLiveChange: (count) => {
        const disabled = count === 0;
        $("btnUndoLive").disabled = disabled;
        $("btnClearLive").disabled = disabled;
      },
    });

    initScrubBar();
    initStageGestures();
    initPortraitSwipe();
    initEvents();
    applyTabletTranslations();
    routeFromLocation(false);
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot);
  } else {
    boot();
  }
})();
