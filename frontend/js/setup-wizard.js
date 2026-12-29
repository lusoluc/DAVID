/* DAVID 1.0 - 60-Sekunden-Erststart-Assistent (window.DavidSetupWizard) */
window.DavidSetupWizard = (() => {
  const STEPS = [
    { id: 1, label: "1. Auto-PC-Check" },
    { id: 2, label: "2. Team & Rolle" },
    { id: 3, label: "3. Speicher & Kabine" },
  ];

  const ROLES = [
    { mode: "full", icon: "🎬", title: "Vollmodus", desc: "Alle Funktionen sichtbar" },
    { mode: "coach_topic", icon: "📋", title: "Trainer-Fokus", desc: "Ein Hauptthema im Blick" },
    { mode: "player_focus", icon: "⭐", title: "Eltern / Spieler", desc: "Einzelspieler verfolgen" },
    { mode: "goalkeeper", icon: "🧤", title: "Torwart-Trainer", desc: "Paraden & Wurfbild" },
    { mode: "instagram", icon: "📱", title: "Instagram / Promo", desc: "Hochformat-Highlights" },
  ];

  const SUBTOPICS = [
    { id: "spielzuege", label: "Spielzüge & Angriff" },
    { id: "abwehr", label: "Abwehr & Rückzug" },
    { id: "gegenstoss", label: "Gegenstoß / Tempo" },
    { id: "ueberzahl", label: "Überzahl / 7g6" },
    { id: "individuell", label: "Individuelle Technik" },
    { id: "gegner", label: "Gegner-Scouting" },
  ];

  const LABEL_COLORS = ["#3b82f6", "#22c55e", "#f59e0b", "#ef4444", "#a855f7", "#06b6d4"];

  const MODE_TO_ROLE = {
    full: "coach",
    coach_topic: "trainer",
    player_focus: "player",
    goalkeeper: "torwart",
    instagram: "social",
  };
  const ROLE_TO_MODE = {
    coach: "full",
    analyst: "full",
    full: "full",
    trainer: "coach_topic",
    coach_topic: "coach_topic",
    player: "player_focus",
    spieler: "player_focus",
    player_focus: "player_focus",
    torwart: "goalkeeper",
    goalkeeper: "goalkeeper",
    social: "instagram",
    instagram: "instagram",
  };

  const COMPRESS_PRESET_MAP = {
    "1080p_crf24": { height: 1080, crf: 24 },
    "720p_crf26": { height: 720, crf: 26 },
    "720p_crf28": { height: 720, crf: 28 },
  };

  let ctx = {
    getState: () => ({}),
    toast: () => {},
    onSettingsChanged: () => {},
    onTeamImported: async () => {},
    openImprint: () => {},
  };

  let initialized = false;
  let currentStep = 1;
  let hwData = null;
  let hwLoading = false;
  let hwError = "";
  let stageBPollTimer = null;
  let stageBInstalling = false;
  let stageBStatusMsg = "";

  let teams = [];
  let labels = [];

  // Wizard draft state
  let draft = {
    mode: "full",
    topic: "spielzuege",
    teamId: null,
    newTeamName: "",
    newTeamColor: "#1d4ed8",
    newTeamGkColor: "#16a34a",
    archiveDir: "",
    importMode: "link",
    kabineAutoArchive: true,
    kabineUsePin: false,
    kabinePin: "",
    lanModeDefault: false,
  };

  // Starter pack import preview state
  let packRawObj = null;
  let packPreview = null;
  let packMergeStrategy = "merge";
  let packError = "";

  function esc(str) {
    if (window.DavidGuard?.esc) return window.DavidGuard.esc(str);
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function toast(msg, kind = "") {
    if (kind === "error" || kind === "success" || !kind) {
      if (window.DavidGuard?.shouldShowToast && !window.DavidGuard.shouldShowToast(msg)) return;
    }
    if (typeof ctx.toast === "function") ctx.toast(msg, kind);
  }

  function runLocked(key, fn, opts) {
    if (window.DavidGuard?.runLocked) return window.DavidGuard.runLocked(key, fn, opts);
    return Promise.resolve().then(fn);
  }

  function getModal() {
    return document.getElementById("setupWizardModal");
  }

  function isOpen() {
    const m = getModal();
    return Boolean(m && !m.classList.contains("hidden"));
  }

  function readHardwareRec(hw) {
    const rs = hw?.recommended_settings || {};
    const rsAi = rs.ai || {};
    const rsKab = rs.kabine || {};
    const rsExp = rs.export || {};
    const rsSto = rs.storage || {};
    const fallback = hw?.recommended || hw?.recommendations || {};
    const preset = rsSto.compress_preset || "720p_crf26";
    const pMeta = COMPRESS_PRESET_MAP[preset] || { height: 720, crf: 26 };
    return {
      cpu_profile: rsAi.cpu_profile || fallback.cpu_profile || "balanced",
      sample_fps: Number(rsAi.sample_fps ?? fallback.sample_fps ?? 2.0),
      yolo_imgsz: Number(rsAi.yolo_imgsz ?? fallback.yolo_imgsz ?? 480),
      quick_stage_a: Boolean(rsAi.quick_stage_a),
      default_analyze_mode: rsAi.default_analyze_mode || fallback.default_analyze_mode || "two_phase",
      kabine_render_profile: rsKab.render_profile || fallback.kabine_render_profile || "720p",
      export_max_height: Number(rsExp.max_height ?? fallback.export_max_height ?? 720),
      compress_preset: preset,
      compress_target_height: Number(rsSto.compress_target_height ?? pMeta.height),
      compress_crf: Number(rsSto.compress_crf ?? pMeta.crf),
    };
  }

  function diskFreeGb(hw) {
    const val = hw?.disk?.free_gb ?? hw?.disk_free_gb ?? hw?.storage?.free_gb;
    return val !== undefined && val !== null && Number.isFinite(Number(val)) ? Number(val) : null;
  }

  function readAiCaps(hw) {
    const caps = hw?.ai_capabilities || hw?.ai || {};
    return {
      stage_b_ready: Boolean(caps.stage_b_ready ?? hw?.stage_b_ready),
      ocr_ready: Boolean(caps.ocr_ready ?? hw?.ocr_ready),
    };
  }

  function stopStageBPoll() {
    if (stageBPollTimer) {
      clearInterval(stageBPollTimer);
      stageBPollTimer = null;
    }
  }

  function tierLabel(tier) {
    const t = String(tier || "").toLowerCase();
    if (t.includes("high") || t.includes("stark") || t.includes("fast") || t.includes("power")) return "Starkes System";
    if (t.includes("low") || t.includes("eco") || t.includes("einsteig")) return "Kompaktes Notebook";
    return "Ausgewogenes Notebook";
  }

  function formatHwSummary(hw) {
    const rec = readHardwareRec(hw);
    const modeName = rec.default_analyze_mode === "two_phase"
      ? "Schnell-Start + Hintergrund-KI"
      : (rec.default_analyze_mode === "deep" ? "Tiefen-Analyse" : "Schnell-Analyse");
    const profName = rec.cpu_profile === "eco"
      ? "Schonend"
      : (rec.cpu_profile === "fast" ? "Schnell" : "Ausgewogen");
    return `Optimiert für dein Notebook: ${modeName} · Profil „${profName}“ (${rec.sample_fps.toFixed(1)} FPS · ${rec.yolo_imgsz}px)`;
  }

  function _tr(deText, enText, ptPtText, ptBrText) {
    const lang = window.DavidI18n?.getLang?.() || "de";
    if (lang === "en") return enText;
    if (lang === "pt-PT") return ptPtText;
    if (lang === "pt-BR") return ptBrText;
    return deText;
  }

  function renderStepper() {
    const host = document.getElementById("setupWizardStepper");
    if (!host) return;
    const stepLabels = [
      _tr("1. Auto-PC-Check", "1. Auto PC Check", "1. Verificação do PC", "1. Checagem do PC"),
      _tr("2. Team & Rolle", "2. Team & Role", "2. Equipa e Função", "2. Equipe e Perfil"),
      _tr("3. Speicher & Kabine", "3. Storage & Locker Room", "3. Armazenamento e Balneário", "3. Armazenamento e Vestiário"),
    ];
    host.innerHTML = STEPS.map((s, idx) => {
      const done = s.id < currentStep;
      const active = s.id === currentStep;
      const bg = active
        ? "var(--accent)"
        : (done ? "var(--green-soft)" : "var(--bg-card)");
      const border = active
        ? "var(--accent)"
        : (done ? "rgba(34,197,94,0.55)" : "var(--border)");
      const color = active
        ? "#fff"
        : (done ? "#86efac" : "var(--text-muted)");
      return `
        <button type="button" data-wiz-step="${s.id}"
          style="flex:1;padding:7px 10px;border-radius:999px;background:${bg};border:1px solid ${border};color:${color};font-weight:${active ? "700" : "500"};font-size:12px;white-space:nowrap">
          ${done ? "✓ " : ""}${esc(stepLabels[idx] || s.label)}
        </button>
      `;
    }).join("");

    host.querySelectorAll("[data-wiz-step]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const target = Number(btn.dataset.wizStep || 1);
        if (target >= 1 && target <= 3) {
          currentStep = target;
          render();
        }
      });
    });
  }

  function syncFooterButtons() {
    const prev = document.getElementById("btnWizardPrev");
    const next = document.getElementById("btnWizardNext");
    const skip = document.getElementById("btnWizardSkip");

    if (prev) {
      prev.classList.toggle("hidden", currentStep <= 1);
      prev.disabled = currentStep <= 1;
    }
    if (skip) {
      skip.textContent = _tr("Überspringen", "Skip", "Ignorar", "Pular");
    }
    if (next) {
      next.textContent = currentStep < 3
        ? _tr("Weiter →", "Next →", "Seguinte →", "Avançar →")
        : _tr("🚀 Einrichtung abschließen", "🚀 Finish setup", "🚀 Concluir configuração", "🚀 Concluir configuração");
      next.classList.add("primary");
    }
  }

  function renderStep1(body) {
    if (hwLoading) {
      body.innerHTML = `
        <div class="setup-box" style="text-align:center;padding:28px 16px">
          <div style="font-size:28px;margin-bottom:8px">🔍</div>
          <div style="font-weight:700;font-size:14px">Dein PC wird kurz geprüft…</div>
          <div class="small muted" style="margin-top:4px">Prozessor, Arbeitsspeicher, freier Speicherplatz und KI-Pakete (dauert nur 2–3 Sekunden).</div>
        </div>
      `;
      return;
    }

    if (hwError && !hwData) {
      body.innerHTML = `
        <div class="setup-box" style="border-color:rgba(245,158,11,0.5)">
          <div style="font-weight:700">🟡 Automatischer PC-Check konnte nicht abgeschlossen werden</div>
          <div class="small muted" style="margin-top:4px">${esc(hwError)} – Kein Problem, du kannst trotzdem sofort mit sicheren Standardwerten fortfahren.</div>
          <div class="row" style="margin-top:10px">
            <button type="button" id="btnWizRetryHw" class="sm">🔄 Erneut prüfen</button>
          </div>
        </div>
      `;
      document.getElementById("btnWizRetryHw")?.addEventListener("click", () => runHwCheck(true));
      return;
    }

    const hw = hwData || {};
    const cpuCores = hw.cpu?.cores ?? hw.cpu_cores ?? "—";
    const cpuName = hw.cpu?.name || hw.cpu_name || "Standard-Prozessor";
    const ramTotal = hw.ram?.total_gb ?? hw.ram_total_gb;
    const ramFree = hw.ram?.available_gb ?? hw.ram?.free_gb ?? hw.ram_free_gb;
    const diskGb = diskFreeGb(hw);
    const aiCaps = readAiCaps(hw);
    const stageBReady = aiCaps.stage_b_ready;
    const ocrReady = aiCaps.ocr_ready;

    const cpuLight = Number(cpuCores) >= 6 ? "🟢" : (Number(cpuCores) >= 4 ? "🟡" : "🟡");
    const ramLight = Number(ramTotal) >= 12 ? "🟢" : (Number(ramTotal) >= 7 ? "🟡" : "🔴");
    const diskLight = diskGb === null ? "🟡" : (diskGb >= 50 ? "🟢" : (diskGb >= 25 ? "🟡" : "🔴"));
    const aiLight = stageBReady ? "🟢" : "🟡";

    const diskWarn = diskGb !== null && diskGb < 25;
    const summaryText = hw.summary_de || hw.summary || formatHwSummary(hw);

    body.innerHTML = `
      <div class="col" style="gap:10px">
        <div class="setup-box" style="background:rgba(59,130,246,0.12);border-color:rgba(59,130,246,0.45)">
          <div style="font-weight:700;color:#bfdbfe">✅ ${esc(summaryText)}</div>
          <div class="small muted" style="margin-top:3px">Einstufung: <strong>${esc(hw.tier_label || tierLabel(hw.tier))}</strong> · Alle Werte können später unter <strong>⚙ Einstellungen → KI &amp; Leistung</strong> angepasst werden.</div>
        </div>

        <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(175px,1fr));gap:8px">
          <div class="setup-box" style="margin:0">
            <div class="row" style="justify-content:space-between">
              <span class="small muted">🖥 Prozessor</span>
              <span>${cpuLight}</span>
            </div>
            <div style="font-weight:700;font-size:14px;margin-top:4px">${esc(cpuCores)} Kerne</div>
            <div class="small muted" style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis" title="${esc(cpuName)}">${esc(cpuName)}</div>
          </div>

          <div class="setup-box" style="margin:0">
            <div class="row" style="justify-content:space-between">
              <span class="small muted">🧠 Arbeitsspeicher</span>
              <span>${ramLight}</span>
            </div>
            <div style="font-weight:700;font-size:14px;margin-top:4px">${ramTotal !== undefined ? `${Number(ramTotal).toFixed(1).replace(".", ",")} GB RAM` : "—"}</div>
            <div class="small muted">${ramFree !== undefined ? `${Number(ramFree).toFixed(1).replace(".", ",")} GB frei` : "Normal verfügbar"}</div>
          </div>

          <div class="setup-box" style="margin:0;${diskWarn ? "border-color:rgba(239,68,68,0.6)" : ""}">
            <div class="row" style="justify-content:space-between">
              <span class="small muted">💾 Freier Speicher</span>
              <span>${diskLight}</span>
            </div>
            <div style="font-weight:700;font-size:14px;margin-top:4px">${diskGb !== null ? `${diskGb.toFixed(1).replace(".", ",")} GB frei` : "—"}</div>
            <div class="small muted">${diskWarn ? "Knapp – Videos besser verlinken" : "Ausreichend für Videos &amp; Clips"}</div>
          </div>

          <div class="setup-box" style="margin:0">
            <div class="row" style="justify-content:space-between">
              <span class="small muted">🤖 KI-Spielererkennung</span>
              <span>${aiLight}</span>
            </div>
            <div style="font-weight:700;font-size:14px;margin-top:4px">${stageBReady ? "Bereit" : "Optional"}</div>
            <div class="small muted">${stageBReady ? (ocrReady ? "Tracking &amp; OCR aktiv" : "Tracking aktiv") : "Stufe A läuft sofort"}</div>
          </div>
        </div>

        ${diskWarn ? `
          <div class="setup-box" style="background:var(--amber-soft);border-color:rgba(245,158,11,0.5)">
            <div style="font-weight:700;color:#fde68a">⚠ Weniger als 25 GB freier Speicher erkannt</div>
            <div class="small" style="margin-top:2px">Empfehlung: Nutze in Schritt 3 <strong>„Direkt vom PC öffnen“</strong> statt Videos zu kopieren, um Festplattenplatz zu sparen.</div>
          </div>
        ` : ""}

        ${!stageBReady ? `
          <div class="setup-box" style="background:#0d1526;border-color:rgba(59,130,246,0.38)">
            <div class="row-wrap" style="justify-content:space-between;gap:8px">
              <div style="flex:1;min-width:220px">
                <div style="font-weight:700">🤖 KI-Spielererkennung (Stufe B) – optional</div>
                <div class="small muted">Erkennt Spieler &amp; Trikotnummern auf CPU (kein NVIDIA nötig). Du kannst sofort weiterklicken, während sie im Hintergrund installiert wird.</div>
                ${stageBStatusMsg ? `<div class="small" style="color:#93c5fd;margin-top:4px">${esc(stageBStatusMsg)}</div>` : ""}
              </div>
              <button type="button" id="btnWizInstallStageB" class="primary sm" ${stageBInstalling ? "disabled" : ""}>
                ${stageBInstalling ? "⏳ Läuft im Hintergrund…" : "⬇ KI-Stufe B im Hintergrund installieren"}
              </button>
            </div>
          </div>
        ` : ""}

        <div class="row" style="justify-content:flex-end">
          <button type="button" id="btnWizRecheckHw" class="ghost sm">🔄 PC-Check wiederholen</button>
        </div>
      </div>
    `;

    document.getElementById("btnWizRecheckHw")?.addEventListener("click", (ev) => {
      runLocked("wiz-hw-check", () => runHwCheck(true), { btn: ev.currentTarget });
    });

    const btnInstall = document.getElementById("btnWizInstallStageB");
    if (btnInstall) {
      btnInstall.addEventListener("click", () => {
        runLocked("wiz-install-stage-b", startStageBInstall, { btn: btnInstall });
      });
    }
  }

  async function startStageBInstall() {
    if (stageBInstalling) return;
    try {
      stageBInstalling = true;
      stageBStatusMsg = "Installation wird gestartet…";
      render();
      const res = await window.DavidAPI.installStageB();
      const jobId = res?.job_id || res?.id;
      toast("KI-Stufe B wird im Hintergrund installiert. Du kannst direkt zu Schritt 2 weitergehen.", "success");
      if (jobId) {
        stopStageBPoll();
        stageBPollTimer = setInterval(async () => {
          try {
            const job = await window.DavidAPI.getJob(jobId);
            const pct = Math.round(Number(job?.progress || 0));
            stageBStatusMsg = `${job?.message || "Installiert…"} (${Math.min(100, Math.max(0, pct))}%)`;
            if (job?.status === "completed" || job?.status === "done") {
              stopStageBPoll();
              stageBInstalling = false;
              stageBStatusMsg = "✅ KI-Stufe B erfolgreich installiert!";
              if (hwData) {
                hwData.stage_b_ready = true;
                if (hwData.ai_capabilities) hwData.ai_capabilities.stage_b_ready = true;
              }
              toast("KI-Stufe B ist jetzt bereit!", "success");
            } else if (job?.status === "failed" || job?.status === "error" || job?.status === "cancelled") {
              stopStageBPoll();
              stageBInstalling = false;
              stageBStatusMsg = `⚠ Installation gestoppt: ${job?.message || job?.error || "Fehler"}`;
            }
            if (isOpen() && currentStep === 1) render();
          } catch (_e) {
            // keep polling quietly
          }
        }, 2500);
      } else {
        stageBInstalling = false;
        stageBStatusMsg = "✅ Installation wurde angestoßen.";
      }
      render();
    } catch (err) {
      stageBInstalling = false;
      stageBStatusMsg = `Fehler: ${err.message || "Unbekannt"}`;
      toast(err.message || "Stufe-B-Installation konnte nicht gestartet werden.", "error");
      render();
    }
  }

  function renderPackPreviewBlock() {
    if (packError) {
      return `<div class="small" style="color:#fca5a5;margin-top:8px">⚠ ${esc(packError)}</div>`;
    }
    if (!packPreview) return "";
    const teamName = packPreview.team_name || packPreview.team?.name || "Team-Paket";
    const playersCount = packPreview.player_count ?? packPreview.summary?.player_count ?? 0;
    const playsCount = packPreview.play_count ?? packPreview.summary?.play_count ?? 0;
    const labelsCount = packPreview.label_count ?? packPreview.summary?.label_count ?? 0;
    const existingName = packPreview.matching_team_name || packPreview.matching_team?.name || "";
    const existingId = packPreview.matching_team_id ?? packPreview.matching_team?.id ?? null;

    return `
      <div class="setup-box" style="margin-top:8px;background:#0d1526;border-color:rgba(34,197,94,0.5)">
        <div style="font-weight:700;color:#86efac">📦 Vorschau: ${esc(teamName)}</div>
        <div class="row-wrap small" style="margin-top:4px;gap:8px">
          <span class="badge blue">${esc(playersCount)} Spieler</span>
          <span class="badge purple">${esc(playsCount)} Spielzüge</span>
          <span class="badge green">${esc(labelsCount)} Labels</span>
        </div>
        ${existingId ? `
          <div class="col" style="margin-top:8px;gap:4px">
            <div class="small muted">Team „${esc(existingName || teamName)}“ existiert bereits. Wie übernehmen?</div>
            <div class="row-wrap" style="gap:12px">
              <label class="row small" style="cursor:pointer">
                <input type="radio" name="wizPackStrategy" value="merge" ${packMergeStrategy === "merge" ? "checked" : ""}>
                <span>Zusammenführen (empfohlen)</span>
              </label>
              <label class="row small" style="cursor:pointer">
                <input type="radio" name="wizPackStrategy" value="create_new" ${packMergeStrategy === "create_new" ? "checked" : ""}>
                <span>Als neues Team anlegen</span>
              </label>
            </div>
          </div>
        ` : ""}
        <div class="row" style="margin-top:8px;gap:8px">
          <button type="button" id="btnWizApplyPack" class="success sm">✅ Team-Paket jetzt übernehmen</button>
          <button type="button" id="btnWizCancelPack" class="ghost sm">Abbrechen</button>
        </div>
      </div>
    `;
  }

  function renderStep2(body) {
    const teamOpts = teams.map((t) =>
      `<option value="${t.id}" ${Number(draft.teamId) === Number(t.id) ? "selected" : ""}>${esc(t.name)}</option>`
    ).join("");

    const labelsHtml = labels.length === 0
      ? `<span class="small muted">Noch keine Labels angelegt.</span>`
      : labels.map((l) => `
          <div class="label-chip-wrap ${l.is_default ? "active" : ""}" style="--lbl-color:${esc(l.color || "#3b82f6")}">
            <span class="label-chip-main" style="cursor:default">
              <span class="label-dot"></span>${esc(l.name)}
            </span>
            <button type="button" class="label-star-btn ${l.is_default ? "is-default" : ""}" data-wiz-lbl-star="${l.id}" title="Als Standard ${l.is_default ? "entfernen" : "festlegen"}">
              ${l.is_default ? "★" : "☆"}
            </button>
          </div>
        `).join("");

    body.innerHTML = `
      <div class="col" style="gap:10px">
        <!-- Highlighted .davidteam Starter Pack Import Card -->
        <div class="setup-box" style="background:rgba(34,197,94,0.08);border-color:rgba(34,197,94,0.42)">
          <div class="row-wrap" style="justify-content:space-between;gap:8px">
            <div style="flex:1;min-width:220px">
              <div style="font-weight:700;color:#bbf7d0">📥 Team-Paket vom Trainer erhalten?</div>
              <div class="small muted">Lädt Kader, Spielzüge, Labels &amp; Vorlagen in 1 Klick aus einer <strong>.davidteam</strong>-Datei.</div>
            </div>
            <button type="button" id="btnWizPickPack" class="success sm">📥 .davidteam laden</button>
            <input id="wizPackFileInput" type="file" accept=".davidteam,.json" class="hidden">
          </div>
          ${renderPackPreviewBlock()}
        </div>

        <!-- Role Picker -->
        <div class="setup-box">
          <div style="font-weight:700;margin-bottom:6px">Deine Hauptrolle beim Start</div>
          <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(130px,1fr));gap:6px" id="wizRoleGrid">
            ${ROLES.map((r) => `
              <button type="button" class="role-card ${draft.mode === r.mode ? "selected" : ""}" data-wiz-role="${r.mode}" style="padding:9px;text-align:left">
                <div style="font-size:18px">${r.icon}</div>
                <div style="font-weight:700;font-size:12.5px">${esc(r.title)}</div>
                <div class="small muted">${esc(r.desc)}</div>
              </button>
            `).join("")}
          </div>
          <div id="wizSubtopicWrap" class="${draft.mode === "coach_topic" ? "" : "hidden"}" style="margin-top:8px">
            <div class="small muted" style="margin-bottom:4px">Fokus-Thema:</div>
            <div class="row-wrap" style="gap:6px">
              ${SUBTOPICS.map((st) => `
                <button type="button" class="topic-chip ${draft.topic === st.id ? "selected" : ""}" data-wiz-topic="${st.id}">${esc(st.label)}</button>
              `).join("")}
            </div>
          </div>
        </div>

        <!-- Team & Quick Creation -->
        <div class="setup-box">
          <div style="font-weight:700;margin-bottom:6px">Dein Standard-Team</div>
          ${teams.length > 0 ? `
            <div class="row" style="gap:8px;margin-bottom:8px">
              <select id="wizTeamSelect" style="flex:1">
                ${teamOpts}
                <option value="__new__" ${draft.teamId === "__new__" ? "selected" : ""}>+ Neues Team direkt anlegen…</option>
              </select>
            </div>
          ` : ""}
          <div id="wizNewTeamWrap" class="${teams.length === 0 || draft.teamId === "__new__" ? "" : "hidden"}">
            <div class="row-wrap" style="gap:8px">
              <input id="wizNewTeamName" type="text" placeholder="z. B. wC-Jugend TV Musterstadt" value="${esc(draft.newTeamName)}" style="flex:1;min-width:180px">
              <label class="row small muted" style="gap:4px">
                Feld <input id="wizNewTeamColor" type="color" value="${esc(draft.newTeamColor)}" style="width:32px;height:28px;padding:1px">
              </label>
              <label class="row small muted" style="gap:4px">
                TW <input id="wizNewTeamGkColor" type="color" value="${esc(draft.newTeamGkColor)}" style="width:32px;height:28px;padding:1px">
              </label>
            </div>
          </div>
        </div>

        <!-- Video Labels -->
        <div class="setup-box">
          <div class="row" style="justify-content:space-between;margin-bottom:6px">
            <span style="font-weight:700">Standard-Video-Labels <span class="small muted">(★ = automatisch vorausgewählt)</span></span>
          </div>
          <div class="label-chips-bar" style="margin-bottom:8px">${labelsHtml}</div>
          <div class="row" style="gap:6px">
            <input id="wizNewLabelName" type="text" placeholder="Neues Label, z. B. HTN oder WSV" style="flex:1">
            <input id="wizNewLabelColor" type="color" value="${esc(LABEL_COLORS[labels.length % LABEL_COLORS.length])}" style="width:34px;height:30px;padding:1px">
            <button type="button" id="btnWizAddLabel" class="sm">+ Label</button>
          </div>
        </div>
      </div>
    `;

    // Bind .davidteam picker
    const fileInput = document.getElementById("wizPackFileInput");
    document.getElementById("btnWizPickPack")?.addEventListener("click", () => fileInput?.click());
    fileInput?.addEventListener("change", (ev) => {
      const f = ev.target?.files?.[0];
      if (f) handlePackFileSelected(f);
      ev.target.value = "";
    });

    body.querySelectorAll('input[name="wizPackStrategy"]').forEach((r) => {
      r.addEventListener("change", () => {
        packMergeStrategy = r.value;
      });
    });
    document.getElementById("btnWizCancelPack")?.addEventListener("click", () => {
      packRawObj = null;
      packPreview = null;
      packError = "";
      render();
    });
    const applyBtn = document.getElementById("btnWizApplyPack");
    if (applyBtn) {
      applyBtn.addEventListener("click", () => {
        runLocked("wiz-apply-pack", applyStarterPack, { btn: applyBtn });
      });
    }

    // Role & subtopic
    body.querySelectorAll("[data-wiz-role]").forEach((btn) => {
      btn.addEventListener("click", () => {
        draft.mode = btn.dataset.wizRole;
        render();
      });
    });
    body.querySelectorAll("[data-wiz-topic]").forEach((btn) => {
      btn.addEventListener("click", () => {
        draft.topic = btn.dataset.wizTopic;
        render();
      });
    });

    // Team selector & quick create inputs
    const teamSel = document.getElementById("wizTeamSelect");
    teamSel?.addEventListener("change", () => {
      draft.teamId = teamSel.value === "__new__" ? "__new__" : Number(teamSel.value);
      document.getElementById("wizNewTeamWrap")?.classList.toggle("hidden", draft.teamId !== "__new__");
    });
    document.getElementById("wizNewTeamName")?.addEventListener("input", (ev) => {
      draft.newTeamName = ev.target.value;
    });
    document.getElementById("wizNewTeamColor")?.addEventListener("input", (ev) => {
      draft.newTeamColor = ev.target.value;
    });
    document.getElementById("wizNewTeamGkColor")?.addEventListener("input", (ev) => {
      draft.newTeamGkColor = ev.target.value;
    });

    // Label star toggle
    body.querySelectorAll("[data-wiz-lbl-star]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const lid = Number(btn.dataset.wizLblStar);
        runLocked(`wiz-lbl-star-${lid}`, async () => {
          const lbl = labels.find((x) => Number(x.id) === lid);
          if (!lbl) return;
          try {
            const updated = await window.DavidAPI.updateVideoLabel(lid, { is_default: !lbl.is_default });
            const idx = labels.findIndex((x) => Number(x.id) === lid);
            if (idx >= 0) labels[idx] = updated;
            render();
          } catch (err) {
            toast(err.message || "Label konnte nicht aktualisiert werden.", "error");
          }
        }, { btn });
      });
    });

    // Quick add label
    const addLblBtn = document.getElementById("btnWizAddLabel");
    addLblBtn?.addEventListener("click", () => {
      runLocked("wiz-add-label", async () => {
        const input = document.getElementById("wizNewLabelName");
        const colorEl = document.getElementById("wizNewLabelColor");
        const raw = input?.value || "";
        const check = window.DavidGuard
          ? window.DavidGuard.validateName(raw, { label: "Label-Name", minLen: 1, maxLen: 32 })
          : { ok: Boolean(raw.trim()), value: raw.trim(), error: "Label-Name darf nicht leer sein." };
        if (!check.ok) {
          toast(check.error, "error");
          input?.focus();
          return;
        }
        try {
          const created = await window.DavidAPI.createVideoLabel({
            name: check.value,
            color: colorEl?.value || "#3b82f6",
            is_default: true,
          });
          labels.push(created);
          if (input) input.value = "";
          toast(`Label „${created.name}“ angelegt und als Standard (★) markiert.`, "success");
          render();
        } catch (err) {
          toast(err.message || "Label konnte nicht angelegt werden.", "error");
        }
      }, { btn: addLblBtn });
    });
  }

  async function handlePackFileSelected(file) {
    packError = "";
    packPreview = null;
    packRawObj = null;

    const sizeCheck = window.DavidGuard
      ? window.DavidGuard.checkFileSize(file, 5, "Team-Paket (.davidteam)")
      : { ok: file.size <= 5 * 1024 * 1024, error: "Datei ist größer als 5 MB." };
    if (!sizeCheck.ok) {
      packError = sizeCheck.error;
      toast(packError, "error");
      render();
      return;
    }

    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      if (!parsed || typeof parsed !== "object") {
        throw new Error("Die Datei enthält kein gültiges Team-Paket.");
      }
      packRawObj = parsed;
      const preview = await window.DavidAPI.previewTeamStarterPack(parsed);
      packPreview = preview;
      packMergeStrategy = "merge";
      toast("Team-Paket gelesen – bitte Vorschau prüfen und übernehmen.", "success");
    } catch (err) {
      packError = err.message || "Team-Paket konnte nicht gelesen werden.";
      toast(packError, "error");
    }
    render();
  }

  async function applyStarterPack() {
    if (!packRawObj) return;
    try {
      const targetTeamId = packMergeStrategy === "merge"
        ? (packPreview?.matching_team_id ?? null)
        : null;
      const res = await window.DavidAPI.importTeamStarterPack({
        pack: packRawObj,
        mode: packMergeStrategy,
        target_team_id: targetTeamId,
      });
      await loadLists();
      const importedId = res?.team_id ?? res?.team?.id;
      if (importedId) draft.teamId = Number(importedId);
      packRawObj = null;
      packPreview = null;
      packError = "";
      toast("Team-Paket erfolgreich übernommen!", "success");
      if (typeof ctx.onTeamImported === "function") {
        await ctx.onTeamImported(res);
      }
      render();
    } catch (err) {
      toast(err.message || "Import fehlgeschlagen.", "error");
    }
  }

  function renderStep3(body) {
    const diskGb = diskFreeGb(hwData);
    const diskWarn = diskGb !== null && diskGb < 25;

    body.innerHTML = `
      <div class="col" style="gap:10px">
        <!-- Archive / Cloud folder -->
        <div class="setup-box">
          <div style="font-weight:700;margin-bottom:4px">☁ Cloud- / Festplatten-Archivordner (optional)</div>
          <div class="small muted" style="margin-bottom:8px">Hierhin können ältere Spiele oder fertige Kabinen-Pakete automatisch gesichert werden (z. B. Google Drive, OneDrive oder externe USB-Platte).</div>
          <div class="row-wrap" style="gap:8px">
            <div style="flex:1;min-width:220px;padding:7px 10px;border-radius:var(--radius-sm);background:#0d1526;border:1px solid var(--border);font-size:12px;word-break:break-all">
              ${draft.archiveDir ? esc(draft.archiveDir) : '<span class="muted">Noch kein Archivordner festgelegt</span>'}
            </div>
            <button type="button" id="btnWizPickArchive" class="sm">📂 Ordner wählen</button>
            <button type="button" id="btnWizClearArchive" class="ghost sm">Später festlegen</button>
          </div>
        </div>

        <!-- Default Video Import Mode -->
        <div class="setup-box">
          <div style="font-weight:700;margin-bottom:6px">Standard beim Hinzufügen neuer Videos</div>
          <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:8px">
            <label class="setup-box" style="margin:0;cursor:pointer;${draft.importMode === "link" ? "border-color:var(--accent);background:var(--accent-soft)" : ""}">
              <div class="row" style="align-items:flex-start;gap:8px">
                <input type="radio" name="wizImportMode" value="link" ${draft.importMode === "link" ? "checked" : ""}>
                <div>
                  <div style="font-weight:700">⚡ Direkt vom PC öffnen (Empfohlen)</div>
                  <div class="small muted">Spart Festplattenplatz &amp; startet sofort ohne Kopier-Wartezeit.</div>
                </div>
              </div>
            </label>
            <label class="setup-box" style="margin:0;cursor:pointer;${draft.importMode === "copy" ? "border-color:var(--accent);background:var(--accent-soft)" : ""}">
              <div class="row" style="align-items:flex-start;gap:8px">
                <input type="radio" name="wizImportMode" value="copy" ${draft.importMode === "copy" ? "checked" : ""}>
                <div>
                  <div style="font-weight:700">📥 Immer Kopie in DAVID speichern</div>
                  <div class="small muted">Sicherer, falls die Originaldatei verschoben oder gelöscht wird.</div>
                </div>
              </div>
            </label>
          </div>
          ${diskWarn && draft.importMode === "copy" ? `
            <div class="small" style="color:#fde68a;margin-top:6px">⚠ Auf deinem PC sind nur ca. ${diskGb.toFixed(1).replace(".", ",")} GB frei. „Direkt vom PC öffnen“ ist hier deutlich sicherer.</div>
          ` : ""}
        </div>

        <!-- Kabine Quick Switches -->
        <div class="setup-box">
          <div style="font-weight:700;margin-bottom:6px">📱 Kabine &amp; Tablet-Schnelleinstellungen</div>
          <div class="col" style="gap:8px">
            <label class="row" style="cursor:pointer">
              <input id="chkWizKabineAutoArch" type="checkbox" ${draft.kabineAutoArchive ? "checked" : ""}>
              <span>Auto-Kopie fertiger Kabinen-Exporte ins Cloud-/Archiv-Verzeichnis</span>
            </label>

            <div class="col" style="gap:4px">
              <label class="row" style="cursor:pointer">
                <input id="chkWizKabineUsePin" type="checkbox" ${draft.kabineUsePin ? "checked" : ""}>
                <span>Standard-PIN für Kabinen-Freigaben festlegen (4 Ziffern)</span>
              </label>
              <div id="wizPinInputWrap" class="${draft.kabineUsePin ? "" : "hidden"}" style="padding-left:24px">
                <input id="wizKabinePinInput" type="text" inputmode="numeric" maxlength="8" placeholder="z. B. 1234" value="${esc(draft.kabinePin)}" style="max-width:160px">
              </div>
            </div>

            <label class="row" style="cursor:pointer">
              <input id="chkWizLanAuto" type="checkbox" ${draft.lanModeDefault ? "checked" : ""}>
              <span>Tablet/WLAN-Modus beim Start automatisch aktivieren</span>
            </label>
          </div>
        </div>
      </div>
    `;

    const pickBtn = document.getElementById("btnWizPickArchive");
    pickBtn?.addEventListener("click", () => {
      runLocked("wiz-pick-archive", async () => {
        try {
          const res = await window.DavidAPI.pickNativeFolder();
          if (res?.cancelled || !res?.path) return;
          draft.archiveDir = res.path;
          render();
        } catch (err) {
          toast(err.message || "Ordnerauswahl fehlgeschlagen.", "error");
        }
      }, { btn: pickBtn });
    });

    document.getElementById("btnWizClearArchive")?.addEventListener("click", () => {
      draft.archiveDir = "";
      render();
    });

    body.querySelectorAll('input[name="wizImportMode"]').forEach((r) => {
      r.addEventListener("change", () => {
        draft.importMode = r.value;
        render();
      });
    });

    document.getElementById("chkWizKabineAutoArch")?.addEventListener("change", (ev) => {
      draft.kabineAutoArchive = ev.target.checked;
    });

    document.getElementById("chkWizKabineUsePin")?.addEventListener("change", (ev) => {
      draft.kabineUsePin = ev.target.checked;
      document.getElementById("wizPinInputWrap")?.classList.toggle("hidden", !draft.kabineUsePin);
      if (draft.kabineUsePin) document.getElementById("wizKabinePinInput")?.focus();
    });

    document.getElementById("wizKabinePinInput")?.addEventListener("input", (ev) => {
      draft.kabinePin = String(ev.target.value || "").replace(/\D+/g, "").slice(0, 8);
      ev.target.value = draft.kabinePin;
    });

    document.getElementById("chkWizLanAuto")?.addEventListener("change", (ev) => {
      draft.lanModeDefault = ev.target.checked;
    });
  }

  function render() {
    renderStepper();
    syncFooterButtons();
    const body = document.getElementById("setupWizardBody");
    if (!body) return;
    if (currentStep === 1) renderStep1(body);
    else if (currentStep === 2) renderStep2(body);
    else renderStep3(body);
  }

  async function runHwCheck(benchmark = true) {
    hwLoading = true;
    hwError = "";
    render();
    try {
      hwData = await window.DavidAPI.getHardwareCheck(benchmark);
      hwError = "";
    } catch (err) {
      hwError = err.message || "Hardware-Check fehlgeschlagen.";
    } finally {
      hwLoading = false;
      render();
    }
  }

  async function loadLists() {
    try {
      const [tList, lList] = await Promise.all([
        window.DavidAPI.listTeams().catch(() => []),
        window.DavidAPI.listVideoLabels().catch(() => []),
      ]);
      teams = Array.isArray(tList) ? tList : [];
      labels = Array.isArray(lList) ? lList : [];
      if (!draft.teamId && teams.length > 0) {
        draft.teamId = teams[0].id;
      } else if (teams.length === 0) {
        draft.teamId = "__new__";
      }
    } catch (_e) {
      teams = [];
      labels = [];
    }
  }

  function hydrateDraftFromSettings(settings) {
    const s = settings || {};
    const defaults = s.defaults || {};
    const storage = s.storage || {};
    const kabine = s.kabine || {};
    const network = s.network || {};

    const rawRole = String(defaults.default_role || "").toLowerCase();
    draft.mode = ROLE_TO_MODE[rawRole] || "full";
    draft.topic = defaults.default_topic || "spielzuege";
    draft.teamId = defaults.default_team_id ?? null;
    draft.archiveDir = storage.archive_dir ?? "";
    draft.importMode = storage.import_mode === "link" || storage.import_mode === "reference" ? "link" : "copy";
    draft.kabineAutoArchive = kabine.auto_copy_to_archive !== undefined ? Boolean(kabine.auto_copy_to_archive) : false;
    const pin = String(kabine.default_pin || "");
    draft.kabineUsePin = Boolean(pin);
    draft.kabinePin = pin;
    draft.lanModeDefault = Boolean(network.lan_mode_default);
  }

  function buildHwPatch(hw) {
    const rec = readHardwareRec(hw);
    return {
      ai: {
        cpu_profile: rec.cpu_profile,
        sample_fps: rec.sample_fps,
        yolo_imgsz: rec.yolo_imgsz,
        quick_stage_a: rec.quick_stage_a,
        default_analyze_mode: rec.default_analyze_mode,
      },
      storage: {
        compress_preset: rec.compress_preset,
        compress_target_height: rec.compress_target_height,
        compress_crf: rec.compress_crf,
      },
      kabine: {
        render_profile: rec.kabine_render_profile,
      },
      export: {
        max_height: rec.export_max_height,
      },
    };
  }

  async function finishWizard() {
    // Validate optional PIN if enabled
    if (draft.kabineUsePin && (draft.kabinePin.length < 4 || draft.kabinePin.length > 8)) {
      toast("Bitte gib eine 4- bis 8-stellige Standard-PIN ein oder deaktiviere die Option.", "error");
      document.getElementById("wizKabinePinInput")?.focus();
      return;
    }

    // Create quick team if requested
    let finalTeamId = draft.teamId && draft.teamId !== "__new__" ? Number(draft.teamId) : null;
    if (draft.teamId === "__new__" && draft.newTeamName.trim()) {
      const check = window.DavidGuard
        ? window.DavidGuard.validateName(draft.newTeamName, { label: "Teamname", minLen: 2, maxLen: 80 })
        : { ok: true, value: draft.newTeamName.trim() };
      if (!check.ok) {
        toast(check.error, "error");
        currentStep = 2;
        render();
        return;
      }
      try {
        const created = await window.DavidAPI.createTeam({
          name: check.value,
          primary_color: draft.newTeamColor || "#1d4ed8",
          gk_color: draft.newTeamGkColor || "#16a34a",
        });
        finalTeamId = created.id;
        teams.push(created);
      } catch (err) {
        toast(err.message || "Team konnte nicht angelegt werden.", "error");
        return;
      }
    }

    const hwPatch = buildHwPatch(hwData);
    const patch = {
      setup: {
        setup_completed: true,
        hardware_tier: hwData?.tier || "",
        last_hardware_check_at: hwData?.checked_at || "",
      },
      defaults: {
        default_role: MODE_TO_ROLE[draft.mode] || "coach",
        default_topic: draft.topic,
        default_team_id: finalTeamId,
      },
      ai: hwPatch.ai,
      storage: {
        ...hwPatch.storage,
        archive_dir: draft.archiveDir || "",
        import_mode: draft.importMode || "link",
      },
      kabine: {
        ...hwPatch.kabine,
        auto_copy_to_archive: Boolean(draft.kabineAutoArchive),
        default_pin: draft.kabineUsePin ? draft.kabinePin : "",
      },
      export: hwPatch.export,
      network: {
        lan_mode_default: Boolean(draft.lanModeDefault),
      },
    };

    try {
      const res = await window.DavidAPI.updateSettings(patch);
      const saved = res?.settings || res;
      toast("Einrichtung abgeschlossen! Alles ist bereit.", "success");
      close();
      if (typeof ctx.onSettingsChanged === "function") ctx.onSettingsChanged(saved);
    } catch (err) {
      toast(err.message || "Einstellungen konnten nicht gespeichert werden.", "error");
    }
  }

  async function skipWizard() {
    const hwPatch = buildHwPatch(hwData);
    const patch = {
      setup: {
        setup_completed: true,
        hardware_tier: hwData?.tier || "",
        last_hardware_check_at: hwData?.checked_at || "",
      },
      ai: hwPatch.ai,
      storage: hwPatch.storage,
      kabine: hwPatch.kabine,
      export: hwPatch.export,
    };
    try {
      const res = await window.DavidAPI.updateSettings(patch);
      const saved = res?.settings || res;
      toast("Standardwerte übernommen. Du kannst alles jederzeit unter ⚙ Einstellungen ändern.", "success");
      close();
      if (typeof ctx.onSettingsChanged === "function") ctx.onSettingsChanged(saved);
    } catch (err) {
      toast(err.message || "Überspringen fehlgeschlagen.", "error");
    }
  }

  function bindChrome() {
    const skipBtn = document.getElementById("btnWizardSkip");
    const prevBtn = document.getElementById("btnWizardPrev");
    const nextBtn = document.getElementById("btnWizardNext");

    skipBtn?.addEventListener("click", () => {
      runLocked("wiz-skip", skipWizard, { btn: skipBtn });
    });

    prevBtn?.addEventListener("click", () => {
      if (currentStep > 1) {
        currentStep -= 1;
        render();
      }
    });

    nextBtn?.addEventListener("click", () => {
      if (currentStep < 3) {
        currentStep += 1;
        render();
      } else {
        runLocked("wiz-finish", finishWizard, { btn: nextBtn });
      }
    });
  }

  function init(options = {}) {
    ctx = { ...ctx, ...options };
    if (initialized) return;
    initialized = true;
    bindChrome();
  }

  async function open(force = false) {
    const modal = getModal();
    if (!modal) return;
    try {
      const res = await window.DavidAPI.getSettings();
      const meta = res?.meta || {};
      if (!force && meta.needs_wizard === false) return;
      hydrateDraftFromSettings(res?.settings);
    } catch (_e) {
      // Allow opening even if settings fetch had an issue
    }

    currentStep = 1;
    packRawObj = null;
    packPreview = null;
    packError = "";
    modal.classList.remove("hidden");
    render();
    await Promise.all([loadLists(), runHwCheck(true)]);
  }

  function close() {
    stopStageBPoll();
    getModal()?.classList.add("hidden");
  }

  function refreshLang() {
    if (!isOpen()) return;
    render();
    window.DavidI18n?.applyDom?.(getModal());
  }

  return {
    init,
    open,
    close,
    refreshLang,
  };
})();
