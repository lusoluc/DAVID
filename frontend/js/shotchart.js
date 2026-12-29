/* Interactive 3x3 Handball Goal Shot Chart & Goalkeeper Save-% Heatmap */
window.DavidShotChart = (() => {
  const ZONES = [
    { id: 1, col: 0, row: 0, label: "OL" },
    { id: 2, col: 1, row: 0, label: "OM" },
    { id: 3, col: 2, row: 0, label: "OR" },
    { id: 4, col: 0, row: 1, label: "ML" },
    { id: 5, col: 1, row: 1, label: "MM" },
    { id: 6, col: 2, row: 1, label: "MR" },
    { id: 7, col: 0, row: 2, label: "UL" },
    { id: 8, col: 1, row: 2, label: "UM" },
    { id: 9, col: 2, row: 2, label: "UR" },
  ];

  let selectedZone = null;
  let selectedOrigin = "";
  let selectedOutcome = "";
  let allClips = [];
  let onChange = () => {};

  function render() {
    const svg = document.getElementById("goalSvg");
    if (!svg) return;

    // Aggregate per-zone stats
    const stats = {};
    for (let z = 1; z <= 9; z++) stats[z] = { total: 0, saves: 0, goals: 0 };
    for (const c of allClips) {
      if (c.shot_zone >= 1 && c.shot_zone <= 9) {
        stats[c.shot_zone].total += 1;
        if (c.shot_outcome === "save") stats[c.shot_zone].saves += 1;
        else if (c.shot_outcome === "goal") stats[c.shot_zone].goals += 1;
      }
    }

    const parts = [
      // Red/white handball goal posts frame
      `<rect x="6" y="6" width="198" height="128" fill="#0f172a" stroke="#ef4444" stroke-width="5" rx="3" />`,
    ];
    const cw = 62;
    const ch = 39;
    for (const z of ZONES) {
      const x = 12 + z.col * cw;
      const y = 12 + z.row * ch;
      const s = stats[z.id];
      let fill = "#16223b";
      if (s.total > 0) {
        const rate = s.saves / Math.max(1, s.saves + s.goals);
        if (s.saves + s.goals === 0) fill = "#1e3a5f";
        else if (rate >= 0.5) fill = "rgba(34, 197, 94, 0.42)";
        else if (rate >= 0.25) fill = "rgba(245, 158, 11, 0.38)";
        else fill = "rgba(239, 68, 68, 0.42)";
      }
      const isSel = selectedZone === z.id;
      const pctText = s.saves + s.goals > 0 ? `${Math.round((s.saves / (s.saves + s.goals)) * 100)}%` : "—";
      const zoneKey = `shotchart.zones.${z.id}`;
      const zoneLabel = window.DavidI18n?.t ? (window.DavidI18n.t(zoneKey) !== zoneKey ? window.DavidI18n.t(zoneKey) : z.label) : z.label;
      parts.push(`
        <g data-zone="${z.id}" class="goal-cell ${isSel ? "selected" : ""}">
          <rect x="${x + 1}" y="${y + 1}" width="${cw - 2}" height="${ch - 2}" fill="${fill}" stroke="${isSel ? "#facc15" : "#334155"}" stroke-width="${isSel ? 3 : 1}" rx="3" />
          <text x="${x + cw / 2}" y="${y + 16}" text-anchor="middle" fill="#cbd5e1" font-size="9.5" font-weight="600">${zoneLabel}</text>
          <text x="${x + cw / 2}" y="${y + 30}" text-anchor="middle" fill="#f8fafc" font-size="11" font-weight="800">${s.total > 0 ? `${s.saves}/${s.total} (${pctText})` : ""}</text>
        </g>
      `);
    }
    svg.innerHTML = parts.join("");

    svg.querySelectorAll("[data-zone]").forEach((g) => {
      g.addEventListener("click", () => {
        const z = Number(g.dataset.zone);
        selectedZone = selectedZone === z ? null : z;
        render();
        onChange({ shot_zone: selectedZone, shot_origin: selectedOrigin, shot_outcome: selectedOutcome });
      });
    });

    document.querySelectorAll("#shotOriginPills button[data-origin]").forEach((b) => {
      b.classList.toggle("active", b.dataset.origin === selectedOrigin);
      const ok = `shotchart.origin_${b.dataset.origin}`;
      const lbl = window.DavidI18n?.t ? window.DavidI18n.t(ok) : "";
      if (lbl && lbl !== ok) b.textContent = lbl;
    });
    document.querySelectorAll("#shotOutcomeRow button[data-outcome]").forEach((b) => {
      b.classList.toggle("active", b.dataset.outcome === selectedOutcome);
      const ok = `shotchart.outcome_${b.dataset.outcome}`;
      const lbl = window.DavidI18n?.t ? window.DavidI18n.t(ok) : "";
      if (lbl && lbl !== ok) b.textContent = lbl;
    });
  }

  function init(cb) {
    onChange = cb || onChange;
    document.querySelectorAll("#shotOriginPills button[data-origin]").forEach((b) => {
      b.addEventListener("click", () => {
        selectedOrigin = selectedOrigin === b.dataset.origin ? "" : b.dataset.origin;
        render();
        onChange({ shot_zone: selectedZone, shot_origin: selectedOrigin, shot_outcome: selectedOutcome });
      });
    });
    document.querySelectorAll("#shotOutcomeRow button[data-outcome]").forEach((b) => {
      b.addEventListener("click", () => {
        selectedOutcome = selectedOutcome === b.dataset.outcome ? "" : b.dataset.outcome;
        render();
        onChange({ shot_zone: selectedZone, shot_origin: selectedOrigin, shot_outcome: selectedOutcome });
      });
    });
    document.getElementById("btnClearShotChart")?.addEventListener("click", () => {
      selectedZone = null;
      selectedOrigin = "";
      selectedOutcome = "";
      render();
      onChange({ shot_zone: null, shot_origin: "", shot_outcome: "" });
    });
    window.DavidI18n?.onChange?.(() => render());
    render();
  }

  function setSelection(zone, origin, outcome) {
    selectedZone = zone || null;
    selectedOrigin = origin || "";
    selectedOutcome = outcome || "";
    render();
  }

  function setClips(clips) {
    allClips = Array.isArray(clips) ? clips : [];
    render();
  }

  return { init, render, setSelection, setClips, getSelection: () => ({ shot_zone: selectedZone, shot_origin: selectedOrigin, shot_outcome: selectedOutcome }) };
})();
