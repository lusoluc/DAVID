/* Modals: Team/Roster/Plays Manager, Auto-Analyse, Learning Status, Export, Unknown Players, Quick Add */
window.DavidModals = (() => {
  let ctx = {
    getState: () => ({}),
    onTeamsChanged: async () => {},
    onLineupChanged: async () => {},
    onAnalysisComplete: async () => {},
    onUnknownResolved: async () => {},
    onQuickPlayerCreated: async () => {},
    onJobStarted: () => {},
    getFilteredClips: () => [],
    toast: () => {},
  };

  let activeAnalyzeJobId = null;
  let analyzePollTimer = null;
  let exportPollTimer = null;
  let stageBReadyFlag = false;
  let analyzeModeSelected = "quick"; // "two_phase" | "quick" | "deep"
  let manageTeamId = null;
  let editingTeamId = null;
  let editingPlayerId = null;
  let editingPlayId = null;
  let playSideFilter = "own";
  let lineupDraft = [];
  let lineupAllPlayers = [];
  let membershipsPlayer = null;
  let allTeamsCache = [];
  let clubDirCache = { countries: [], leagues: [], items: [], unique_clubs: [] };
  let clubDirCountryFilter = null; // null -> auto from UI lang
  let clubDirLeagueFilter = "all";
  let clubDirSearch = "";

  function formatEta(seconds) {
    const s = Number(seconds);
    if (!Number.isFinite(s) || s <= 0) return "";
    const total = Math.round(s);
    const lang = window.DavidI18n?.getLang?.() || "de";
    const approx = lang === "de" ? "ca." : (lang === "en" ? "~" : "aprox.");
    const secLbl = lang === "en" ? "s" : (lang === "de" ? "Sek." : "seg.");
    const minLbl = lang === "en" ? "min" : (lang === "de" ? "Min." : "min");
    if (total < 60) return `${approx} ${total} ${secLbl}`;
    const m = Math.floor(total / 60);
    const rem = total % 60;
    return `${approx} ${m}:${String(rem).padStart(2, "0")} ${minLbl}`;
  }

  function esc(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function openModal(id) {
    document.getElementById(id)?.classList.remove("hidden");
  }
  function closeModal(id) {
    const el = document.getElementById(id);
    if (id === "settingsModal" && el && !el.classList.contains("hidden") && window.DavidSettings?.close) {
      el.classList.add("hidden");
      window.DavidSettings.close();
      return;
    }
    el?.classList.add("hidden");
    if (id === "unknownPlayerModal") {
      document.getElementById("unknownGifZoomModal")?.classList.add("hidden");
    }
  }
  function resetPolls() {
    clearInterval(analyzePollTimer);
    clearInterval(exportPollTimer);
    analyzePollTimer = null;
    exportPollTimer = null;
    activeAnalyzeJobId = null;
    const btnA = document.getElementById("btnStartAnalyze");
    if (btnA) btnA.disabled = false;
    const btnE = document.getElementById("btnStartExport");
    if (btnE) btnE.disabled = false;
  }

  function parseBulkPlayersText(text) {
    const lines = String(text || "").split(/\r?\n/);
    const players = [];
    const invalidLines = [];
    lines.forEach((raw, idx) => {
      const line = raw.trim();
      if (!line) return;
      const parts = line.split(/[,;\t|]+/).map((p) => p.trim());
      if (parts.length < 2) {
        invalidLines.push(`Zeile ${idx + 1}: "${line}"`);
        return;
      }
      const num = parseInt(parts[0], 10);
      const name = parts[1];
      if (Number.isNaN(num) || !name) {
        invalidLines.push(`Zeile ${idx + 1}: "${line}"`);
        return;
      }
      const validPos = ["TW", "LA", "RL", "RM", "RR", "RA", "KM"];
      const rawPos = (parts[2] || "RM").toUpperCase();
      const position = validPos.includes(rawPos) ? rawPos : "RM";
      const rawHand = (parts[3] || "rechts").toLowerCase();
      const handedness = rawHand.startsWith("l") ? "links" : "rechts";
      const notes = parts[4] || "";
      players.push({ jersey_number: num, name, position, handedness, notes });
    });
    return { players, invalidLines };
  }

  // ---------------- Team / Roster / Plays Manager ----------------
  async function refreshTeamManager() {
    try {
      const teams = await window.DavidAPI.listTeams();
      allTeamsCache = teams;
      if (!manageTeamId || !teams.some((t) => t.id === manageTeamId)) {
        manageTeamId = teams[0]?.id || null;
      }

      const tbody = document.getElementById("teamsTableBody");
      if (tbody) {
        tbody.innerHTML = teams
          .map((t) => {
            if (editingTeamId === t.id) {
              return `
                <tr>
                  <td>
                    <input id="editTeamName_${t.id}" type="text" value="${esc(t.name)}" placeholder="Teamname" style="margin-bottom:4px">
                    <input id="editTeamClub_${t.id}" type="text" value="${esc(t.club || "")}" placeholder="Verein (optional)">
                  </td>
                  <td style="white-space:nowrap">
                    <input id="editTeamColor_${t.id}" type="color" value="${esc(t.primary_color || "#1d4ed8")}" title="Trikotfarbe Feld" style="width:36px;height:28px;padding:1px">
                    <input id="editTeamGkColor_${t.id}" type="color" value="${esc(t.gk_color || "#eab308")}" title="Torwartfarbe" style="width:36px;height:28px;padding:1px;margin-left:4px">
                  </td>
                  <td>${t.player_count || 0}</td>
                  <td>${t.play_count || 0}</td>
                  <td style="text-align:right;white-space:nowrap">
                    <button class="sm primary" data-save-team="${t.id}">Speichern</button>
                    <button class="sm ghost" data-cancel-team>Abbrechen</button>
                  </td>
                </tr>
              `;
            }
            return `
              <tr>
                <td><strong>${esc(t.name)}</strong><div class="small muted">${esc(t.club || "")}</div></td>
                <td>
                  <span style="display:inline-block;width:14px;height:14px;border-radius:3px;background:${esc(t.primary_color)};border:1px solid #fff3"></span>
                  <span style="display:inline-block;width:14px;height:14px;border-radius:3px;background:${esc(t.gk_color)};border:1px solid #fff3;margin-left:3px"></span>
                </td>
                <td>${t.player_count || 0}</td>
                <td>${t.play_count || 0}</td>
                <td style="text-align:right;white-space:nowrap">
                  <button class="sm" data-edit-team="${t.id}" title="Name & Farben bearbeiten">✎</button>
                  <button class="sm" data-manage-team="${t.id}">Kader</button>
                  <button class="sm danger" data-del-team="${t.id}">✕</button>
                </td>
              </tr>
            `;
          })
          .join("");

        tbody.querySelectorAll("[data-edit-team]").forEach((b) => {
          b.addEventListener("click", () => {
            editingTeamId = Number(b.dataset.editTeam);
            refreshTeamManager();
          });
        });
        tbody.querySelectorAll("[data-cancel-team]").forEach((b) => {
          b.addEventListener("click", () => {
            editingTeamId = null;
            refreshTeamManager();
          });
        });
        tbody.querySelectorAll("[data-save-team]").forEach((b) => {
          b.addEventListener("click", async () => {
            const id = Number(b.dataset.saveTeam);
            const name = document.getElementById(`editTeamName_${id}`)?.value.trim();
            if (!name) {
              ctx.toast("Teamname darf nicht leer sein.", "error");
              return;
            }
            b.disabled = true;
            try {
              await window.DavidAPI.updateTeam(id, {
                name,
                club: document.getElementById(`editTeamClub_${id}`)?.value.trim() || "",
                primary_color: document.getElementById(`editTeamColor_${id}`)?.value || "#1d4ed8",
                gk_color: document.getElementById(`editTeamGkColor_${id}`)?.value || "#eab308",
              });
              editingTeamId = null;
              await refreshTeamManager();
              await ctx.onTeamsChanged();
              ctx.toast(`Team "${name}" aktualisiert.`, "success");
            } catch (err) {
              ctx.toast(err.message || "Team konnte nicht gespeichert werden.", "error");
              b.disabled = false;
            }
          });
        });
        tbody.querySelectorAll("[data-manage-team]").forEach((b) => {
          b.addEventListener("click", () => {
            manageTeamId = Number(b.dataset.manageTeam);
            editingPlayerId = null;
            switchTeamTab("players");
            refreshTeamManager();
          });
        });
        tbody.querySelectorAll("[data-del-team]").forEach((b) => {
          b.addEventListener("click", async () => {
            if (!window.confirm("Dieses Team inklusive Kader und Spielzügen löschen?")) return;
            try {
              await window.DavidAPI.deleteTeam(Number(b.dataset.delTeam));
              if (editingTeamId === Number(b.dataset.delTeam)) editingTeamId = null;
              await refreshTeamManager();
              await ctx.onTeamsChanged();
              ctx.toast("Team gelöscht.");
            } catch (err) {
              ctx.toast(err.message || "Löschen fehlgeschlagen.", "error");
            }
          });
        });
      }

      const teamOpts = teams
        .map((t) => `<option value="${t.id}" ${t.id === manageTeamId ? "selected" : ""}>${esc(t.name)}</option>`)
        .join("");
      const selP = document.getElementById("manageTeamSelectPlayers");
      const selPl = document.getElementById("manageTeamSelectPlays");
      if (selP) selP.innerHTML = teamOpts;
      if (selPl) selPl.innerHTML = teamOpts;

      if (manageTeamId) {
        const [players, plays] = await Promise.all([
          window.DavidAPI.listPlayers(manageTeamId),
          window.DavidAPI.listPlays(manageTeamId),
        ]);

        const ptb = document.getElementById("playersTableBody");
        if (ptb) {
          if (players.length === 0) {
            ptb.innerHTML = `<tr><td colspan="6" class="muted">Noch keine Spieler im Kader. Lege oben einzelne Spieler oder per Mehrfachanlage an.</td></tr>`;
          } else {
            ptb.innerHTML = players
              .map((p) => {
                if (editingPlayerId === p.id) {
                  const posOpts = ["TW", "LA", "RL", "RM", "RR", "RA", "KM"]
                    .map((pos) => `<option value="${pos}" ${p.position === pos ? "selected" : ""}>${pos}</option>`)
                    .join("");
                  return `
                    <tr>
                      <td><input id="editPNum_${p.id}" type="number" min="0" max="99" value="${esc(p.jersey_number)}" style="width:56px;padding:4px"></td>
                      <td><input id="editPName_${p.id}" type="text" value="${esc(p.name)}" style="padding:4px"></td>
                      <td><select id="editPPos_${p.id}" style="width:70px;padding:4px">${posOpts}</select></td>
                      <td>
                        <select id="editPHand_${p.id}" style="width:82px;padding:4px">
                          <option value="rechts" ${p.handedness !== "links" ? "selected" : ""}>Rechts</option>
                          <option value="links" ${p.handedness === "links" ? "selected" : ""}>Links</option>
                        </select>
                      </td>
                      <td><input id="editPNotes_${p.id}" type="text" value="${esc(p.notes || "")}" placeholder="Notiz..." style="padding:4px"></td>
                      <td style="text-align:right;white-space:nowrap">
                        <button class="sm primary" data-save-player="${p.id}">✓</button>
                        <button class="sm ghost" data-cancel-player>✕</button>
                      </td>
                    </tr>
                  `;
                }
                return `
                  <tr>
                    <td class="mono"><strong>#${esc(p.jersey_number)}</strong></td>
                    <td>
                      ${esc(p.name)}
                      ${p.is_membership && p.primary_team_name ? `<div class="small muted">${esc(p.membership_role_label || p.primary_team_name)}</div>` : ""}
                    </td>
                    <td><span class="chip">${esc(p.position)}</span></td>
                    <td class="muted">${esc(p.handedness)}</td>
                    <td class="muted small" style="max-width:140px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap" title="${esc(p.notes || "")}">${esc(p.notes || "—")}</td>
                    <td style="text-align:right;white-space:nowrap">
                      <button class="sm" data-player-memberships="${p.id}" data-player-name="${esc(p.name)}" data-player-pos="${esc(p.position)}" title="Weiteren Teams zuordnen (z. B. Auswahl)">🔗 Teams</button>
                      <button class="sm" data-edit-player="${p.id}" title="Spieler bearbeiten">✎</button>
                      <button class="sm danger" data-del-player="${p.id}" title="Spieler löschen">✕</button>
                    </td>
                  </tr>
                `;
              })
              .join("");

            ptb.querySelectorAll("[data-player-memberships]").forEach((b) => {
              b.addEventListener("click", () => {
                openMembershipsModal({
                  id: Number(b.dataset.playerMemberships),
                  name: b.dataset.playerName || "Spieler",
                  position: b.dataset.playerPos || "RM",
                });
              });
            });

            ptb.querySelectorAll("[data-edit-player]").forEach((b) => {
              b.addEventListener("click", () => {
                editingPlayerId = Number(b.dataset.editPlayer);
                refreshTeamManager();
              });
            });
            ptb.querySelectorAll("[data-cancel-player]").forEach((b) => {
              b.addEventListener("click", () => {
                editingPlayerId = null;
                refreshTeamManager();
              });
            });
            ptb.querySelectorAll("[data-save-player]").forEach((b) => {
              b.addEventListener("click", async () => {
                const id = Number(b.dataset.savePlayer);
                const num = parseInt(document.getElementById(`editPNum_${id}`)?.value, 10);
                const name = document.getElementById(`editPName_${id}`)?.value.trim();
                if (!name || Number.isNaN(num)) {
                  ctx.toast("Bitte gültige Trikotnummer und Namen eingeben.", "error");
                  return;
                }
                b.disabled = true;
                try {
                  await window.DavidAPI.updatePlayer(id, {
                    jersey_number: num,
                    name,
                    position: document.getElementById(`editPPos_${id}`)?.value || "RM",
                    handedness: document.getElementById(`editPHand_${id}`)?.value || "rechts",
                    notes: document.getElementById(`editPNotes_${id}`)?.value.trim() || "",
                  });
                  editingPlayerId = null;
                  await refreshTeamManager();
                  await ctx.onTeamsChanged();
                  ctx.toast(`Spieler #${num} ${name} gespeichert.`, "success");
                } catch (err) {
                  ctx.toast(err.message || "Speichern fehlgeschlagen.", "error");
                  b.disabled = false;
                }
              });
            });
            ptb.querySelectorAll("[data-del-player]").forEach((b) => {
              b.addEventListener("click", async () => {
                if (!window.confirm("Diesen Spieler aus dem Kader entfernen?")) return;
                try {
                  await window.DavidAPI.deletePlayer(Number(b.dataset.delPlayer));
                  await refreshTeamManager();
                  await ctx.onTeamsChanged();
                  ctx.toast("Spieler gelöscht.");
                } catch (err) {
                  ctx.toast(err.message || "Löschen fehlgeschlagen.", "error");
                }
              });
            });
          }
        }

        const countOwn = plays.filter((pl) => (pl.side || "own") === "own").length;
        const countOpp = plays.filter((pl) => (pl.side || "own") === "opponent").length;
        const ownBadge = document.getElementById("playCountOwn");
        const oppBadge = document.getElementById("playCountOpponent");
        if (ownBadge) ownBadge.textContent = String(countOwn);
        if (oppBadge) oppBadge.textContent = String(countOpp);

        document.getElementById("btnPlaySideOwn")?.classList.toggle("active", playSideFilter === "own");
        document.getElementById("btnPlaySideOpponent")?.classList.toggle("active", playSideFilter === "opponent");
        document.getElementById("playOpponentBar")?.classList.toggle("hidden", playSideFilter !== "opponent");

        // Populate known opponents datalist from plays + current video
        const oppSet = new Set();
        plays.forEach((pl) => {
          if (pl.opponent_name) oppSet.add(String(pl.opponent_name).trim());
        });
        const curVidOpp = String(ctx.getState?.()?.video?.opponent || "").trim();
        if (curVidOpp) oppSet.add(curVidOpp);
        const oppListEl = document.getElementById("knownOpponentsList");
        if (oppListEl) {
          oppListEl.innerHTML = [...oppSet].map((o) => `<option value="${esc(o)}"></option>`).join("");
        }

        const oppFilterInput = document.getElementById("playOpponentInput");
        const oppFilterOnly = Boolean(document.getElementById("chkFilterOnlyOpponent")?.checked);
        const oppFilterVal = String(oppFilterInput?.value || "").trim().toLowerCase();

        const visiblePlays = plays.filter((pl) => {
          const s = (pl.side || "own") === "opponent" ? "opponent" : "own";
          if (s !== playSideFilter) return false;
          if (s === "opponent" && oppFilterOnly && oppFilterVal) {
            return String(pl.opponent_name || "").trim().toLowerCase() === oppFilterVal;
          }
          return true;
        });

        const pltb = document.getElementById("playsTableBody");
        if (pltb) {
          const emptyMsg = playSideFilter === "opponent"
            ? "Noch keine Gegner-Spielzüge angelegt. Trage oben einen Spielzug &amp; sein Vorbereitungs-Merkmal ein."
            : "Noch keine eigenen Spielzüge angelegt.";
          pltb.innerHTML = visiblePlays.length === 0
            ? `<tr><td colspan="5" class="muted">${emptyMsg}</td></tr>`
            : visiblePlays
                .map((pl) => {
                  const pSide = (pl.side || "own") === "opponent" ? "opponent" : "own";
                  const samples = Number(pl.learned_samples || 0);
                  const negSamples = Number(pl.negative_samples || 0);
                  const badgeTitle = samples > 0
                    ? `${samples} gelernte Clips (Setup: ${pl.setup_samples || 0}, Voll: ${pl.full_samples || 0}${negSamples ? `, Korrekturen: ${negSamples}` : ""})`
                    : "Noch kein Clip zugewiesen – weise Clips zu, damit DAVID dieses Muster lernt.";
                  const badgeHtml = `<span class="play-samples-badge ${samples > 0 ? "trained" : ""}" title="${esc(badgeTitle)}">${samples > 0 ? `🧠 ${samples} Muster` : "0 Muster"}</span>`;

                  if (editingPlayId === pl.id) {
                    return `
                      <tr>
                        <td colspan="2">
                          <div class="col" style="gap:4px">
                            <div class="row" style="gap:4px">
                              <input id="editPlayName_${pl.id}" type="text" value="${esc(pl.name)}" placeholder="Spielzugname" style="flex:1">
                              ${pSide === "opponent" ? `<input id="editPlayOpp_${pl.id}" type="text" list="knownOpponentsList" value="${esc(pl.opponent_name || "")}" placeholder="Gegnername" style="width:140px">` : ""}
                            </div>
                            <input id="editPlaySetupCue_${pl.id}" type="text" value="${esc(pl.setup_cue || "")}" placeholder="⚡ Vorbereitung / Umbau-Merkmal">
                            <input id="editPlayDesc_${pl.id}" type="text" value="${esc(pl.description || "")}" placeholder="Kurzbeschreibung / Ablauf">
                          </div>
                        </td>
                        <td>
                          <select id="editPlayCat_${pl.id}" style="margin-bottom:4px">
                            <option value="angriff" ${pl.category === "angriff" ? "selected" : ""}>Angriff</option>
                            <option value="gegenstoss" ${pl.category === "gegenstoss" ? "selected" : ""}>Gegenstoß</option>
                            <option value="ueberzahl" ${pl.category === "ueberzahl" ? "selected" : ""}>Überzahl</option>
                            <option value="standard" ${pl.category === "standard" ? "selected" : ""}>Standard</option>
                          </select>
                          <select id="editPlayDef_${pl.id}">
                            ${["6:0", "5:1", "3:2:1", "4:2", "offen"].map((d) => `<option ${pl.defense_type === d ? "selected" : ""}>${d}</option>`).join("")}
                          </select>
                        </td>
                        <td>${badgeHtml}</td>
                        <td style="text-align:right;white-space:nowrap">
                          <button type="button" class="sm primary" data-save-play="${pl.id}">✓</button>
                          <button type="button" class="sm ghost" data-cancel-play>✕</button>
                        </td>
                      </tr>
                    `;
                  }
                  return `
                    <tr>
                      <td>
                        <div>
                          <strong>${esc(pl.name)}</strong>
                          ${pSide === "opponent" && pl.opponent_name ? `<span class="play-opp-chip">${esc(pl.opponent_name)}</span>` : ""}
                        </div>
                        ${pl.setup_cue ? `<div class="play-cue-inline">⚡ Vorbereitung: ${esc(pl.setup_cue)}</div>` : ""}
                        ${pl.auto_setup_cue ? `<div class="play-auto-cue">🧠 Auto-Muster: ${esc(pl.auto_setup_cue)}</div>` : ""}
                        ${pl.description ? `<div class="small muted">${esc(pl.description)}</div>` : ""}
                      </td>
                      <td><span class="chip">${esc(pl.category)}</span></td>
                      <td class="muted">${esc(pl.defense_type)}</td>
                      <td>${badgeHtml}</td>
                      <td style="text-align:right;white-space:nowrap">
                        <button type="button" class="sm" data-edit-play="${pl.id}" title="Spielzug bearbeiten">✎</button>
                        <button type="button" class="sm danger" data-del-play="${pl.id}" title="Spielzug löschen">✕</button>
                      </td>
                    </tr>
                  `;
                })
                .join("");

          pltb.querySelectorAll("[data-edit-play]").forEach((b) => {
            b.addEventListener("click", () => {
              editingPlayId = Number(b.dataset.editPlay);
              refreshTeamManager();
            });
          });
          pltb.querySelectorAll("[data-cancel-play]").forEach((b) => {
            b.addEventListener("click", () => {
              editingPlayId = null;
              refreshTeamManager();
            });
          });
          pltb.querySelectorAll("[data-save-play]").forEach((b) => {
            b.addEventListener("click", async () => {
              const id = Number(b.dataset.savePlay);
              const name = document.getElementById(`editPlayName_${id}`)?.value.trim();
              if (!name) {
                ctx.toast("Spielzugname darf nicht leer sein.", "error");
                return;
              }
              b.disabled = true;
              try {
                const payload = {
                  name,
                  category: document.getElementById(`editPlayCat_${id}`)?.value || "angriff",
                  defense_type: document.getElementById(`editPlayDef_${id}`)?.value || "6:0",
                  setup_cue: document.getElementById(`editPlaySetupCue_${id}`)?.value.trim() || "",
                  description: document.getElementById(`editPlayDesc_${id}`)?.value.trim() || "",
                };
                const oppEl = document.getElementById(`editPlayOpp_${id}`);
                if (oppEl) payload.opponent_name = oppEl.value.trim();
                await window.DavidAPI.updatePlay(id, payload);
                editingPlayId = null;
                await refreshTeamManager();
                await ctx.onTeamsChanged();
                ctx.toast(`Spielzug "${name}" gespeichert.`, "success");
              } catch (err) {
                ctx.toast(err.message || "Speichern fehlgeschlagen.", "error");
                b.disabled = false;
              }
            });
          });
          pltb.querySelectorAll("[data-del-play]").forEach((b) => {
            b.addEventListener("click", async () => {
              if (!window.confirm("Diesen Spielzug wirklich löschen?")) return;
              try {
                await window.DavidAPI.deletePlay(Number(b.dataset.delPlay));
                if (editingPlayId === Number(b.dataset.delPlay)) editingPlayId = null;
                await refreshTeamManager();
                await ctx.onTeamsChanged();
              } catch (err) {
                ctx.toast(err.message || "Löschen fehlgeschlagen.", "error");
              }
            });
          });
        }
      }
    } catch (err) {
      ctx.toast(err.message || "Kader konnte nicht geladen werden.", "error");
    }
  }

  let clubDirShowLimit = 120;

  async function renderClubArchivePane() {
    const pane = document.getElementById("paneClubArchive");
    if (!pane) return;
    if (clubDirCountryFilter === null) {
      const lang = String(window.DavidI18n?.getLang?.() || "de").toLowerCase();
      clubDirCountryFilter = lang === "pt-pt" ? "PT" : lang === "pt-br" ? "BR" : lang === "de" ? "DE" : "all";
    }
    try {
      const res = await window.DavidAPI.listClubDirectory();
      if (res && Array.isArray(res.items)) clubDirCache = res;
    } catch (_e) {}

    const allItems = Array.isArray(clubDirCache.items) ? clubDirCache.items : [];
    const countryMeta = Array.isArray(clubDirCache.country_meta) && clubDirCache.country_meta.length
      ? clubDirCache.country_meta
      : [
          { code: "DE", flag: "🇩🇪", name: "Deutschland", count: allItems.filter((x) => (x.country || "DE") === "DE").length },
          { code: "PT", flag: "🇵🇹", name: "Portugal", count: allItems.filter((x) => x.country === "PT").length },
        ];
    const flagMap = Object.fromEntries(countryMeta.map((c) => [c.code, c.flag]));

    const countryItems = allItems.filter((it) => {
      if (clubDirCountryFilter === "all") return true;
      return String(it.country || "DE").toUpperCase() === clubDirCountryFilter;
    });

    const allLeagues = Array.isArray(clubDirCache.leagues) ? clubDirCache.leagues : [];
    const leagues = allLeagues.filter((lg) => countryItems.some((x) => x.league === lg));
    if (clubDirLeagueFilter !== "all" && !leagues.includes(clubDirLeagueFilter)) {
      clubDirLeagueFilter = "all";
    }

    const q = clubDirSearch.trim().toLowerCase();
    const filtered = countryItems.filter((it) => {
      if (clubDirLeagueFilter !== "all" && it.league !== clubDirLeagueFilter) return false;
      if (q) {
        const hay = `${it.club_name} ${it.team_label || ""} ${it.league || ""} ${it.age_group || ""} ${it.region || ""} ${it.country || ""}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    const shortLg = (lg) => {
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
      return s;
    };

    const countryPills = `
      <div class="country-pills-strip">
        <button type="button" class="sm ${clubDirCountryFilter === "all" ? "active" : ""}" data-ca-country="all">🌍 Alle (${allItems.length})</button>
        ${countryMeta
          .map(
            (c) => `<button type="button" class="sm ${clubDirCountryFilter === c.code ? "active" : ""}" data-ca-country="${esc(c.code)}" title="${esc(c.name)}">${esc(c.code)} (${c.count})</button>`
          )
          .join("")}
      </div>
    `;

    const countrySelectOpts = countryMeta
      .filter((c) => c.code !== "CUSTOM")
      .map((c) => `<option value="${esc(c.code)}" ${clubDirCountryFilter === c.code ? "selected" : ""}>${esc(c.code)} – ${esc(c.name)}</option>`)
      .join("") + `<option value="CUSTOM">🌍 Andere</option>`;

    const chips = [
      `<button type="button" class="sm ${clubDirLeagueFilter === "all" ? "primary" : ""}" data-ca-league="all">Alle (${countryItems.length})</button>`,
      ...leagues.map((lg) => {
        const cnt = countryItems.filter((x) => x.league === lg).length;
        return `<button type="button" class="sm ${clubDirLeagueFilter === lg ? "primary" : ""}" data-ca-league="${esc(lg)}">${esc(shortLg(lg))} (${cnt})</button>`;
      }),
    ].join("");

    const visibleRows = filtered.slice(0, clubDirShowLimit);
    const remainingCount = Math.max(0, filtered.length - visibleRows.length);

    const rowsHtml = visibleRows.length
      ? visibleRows
          .map(
            (it) => {
              const logoUrl = it.logo_url || `/api/clubs/directory/${it.id}/logo`;
              return `
                <tr>
                  <td>
                    <div class="row" style="gap:8px;align-items:center">
                      <img class="club-crest-sm" src="${esc(logoUrl)}" loading="lazy" alt="${esc(it.club_name)}">
                      <div style="min-width:0">
                        <strong>${esc(it.club_name)}</strong> <span class="small muted">${esc(it.country || "")}</span>${it.is_builtin ? "" : ` <span class="small muted">(Eigen)</span>`}
                        ${it.has_custom_logo ? ` <span class="small" style="color:#86efac" title="Eigenes lokales Logo">●</span>` : ""}
                      </div>
                    </div>
                  </td>
                  <td>${esc(it.age_group || it.team_label || "—")}</td>
                  <td class="small muted">${esc(shortLg(it.league))} · ${esc(it.season || "2026/2027")}</td>
                  <td style="text-align:right;white-space:nowrap">
                    <div class="club-logo-actions">
                      <button type="button" class="ghost sm" data-ca-upload-logo="${it.id}" title="Eigenes Logo (PNG/JPG/SVG) hochladen">📤</button>
                      <button type="button" class="ghost sm" data-ca-fetch-logo="${it.id}" title="Logo lokal von Wikipedia/Wikimedia laden (optional)">🌐</button>
                      ${it.has_custom_logo ? `<button type="button" class="ghost sm" data-ca-reset-logo="${it.id}" title="Auf Vereinsfarben-Wappen zurücksetzen">↺</button>` : ""}
                      <button type="button" class="sm" data-ca-add-own="${it.id}" data-ca-club="${esc(it.club_name)}" data-ca-age="${esc(it.age_group || "")}" title="Als eigenes Team mit eigenem Kader übernehmen">+ Team</button>
                      ${!it.is_builtin ? `<button type="button" class="sm danger" data-ca-del="${it.id}" title="Aus Archiv entfernen">✕</button>` : ""}
                    </div>
                  </td>
                </tr>
              `;
            }
          )
          .join("")
      : `<tr><td colspan="4" class="muted">Keine passenden Vereine gefunden.</td></tr>`;

    const showMoreHtml = remainingCount > 0
      ? `<div style="text-align:center;padding:8px"><button id="btnCaShowMore" type="button" class="sm">Weitere ${remainingCount} Vereine anzeigen</button></div>`
      : "";

    pane.innerHTML = `
      <div class="row" style="justify-content:space-between;gap:8px;flex-wrap:wrap;align-items:center">
        <div class="small muted" style="flex:1;min-width:240px">
          Internationales Archiv (<strong>15 Länder</strong>, <strong>${allItems.length} Teams</strong>, Saison 2026/2027). Rechtssichere Farben-Wappen inklusive – hochgeladene/geladene Logos (PNG/JPG/SVG) bleiben <strong>nur lokal auf deinem PC</strong>.
        </div>
        <button id="btnCaImportLogosFolder" type="button" class="sm" title="Ordner mit PNG/JPG/SVG-Vereinslogos automatisch zuordnen &amp; lokal importieren">📁 Logo-Ordner importieren</button>
      </div>
      ${countryPills}
      <div class="row" style="gap:6px;flex-wrap:wrap">
        <input id="caSearch" type="text" value="${esc(clubDirSearch)}" placeholder="Verein oder Liga suchen…" style="width:210px">
        <input id="caNewClub" type="text" placeholder="Neuer Verein" style="flex:1;min-width:130px">
        <input id="caNewAge" type="text" list="prepLevelDatalist" placeholder="Altersklasse" style="width:125px">
        <input id="caNewLeague" type="text" placeholder="Liga (opt.)" style="width:110px">
        <select id="caNewCountry" style="width:auto">${countrySelectOpts}</select>
        <button id="btnCaAddEntry" type="button" class="primary sm">+ Archiv</button>
      </div>
      <input id="caLogoFileInput" type="file" accept=".png,.jpg,.jpeg,.svg,.webp,image/png,image/jpeg,image/svg+xml,image/webp" class="hidden">
      <div class="row" style="gap:5px;flex-wrap:wrap;max-height:76px;overflow-y:auto">${chips}</div>
      <div style="max-height:330px;overflow-y:auto">
        <table class="data-table">
          <thead><tr><th>Verein</th><th>Klasse</th><th>Liga / Saison</th><th style="text-align:right">Logo &amp; Aktion</th></tr></thead>
          <tbody>${rowsHtml}</tbody>
        </table>
        ${showMoreHtml}
      </div>
    `;

    pane.querySelectorAll("[data-ca-country]").forEach((b) => {
      b.addEventListener("click", () => {
        clubDirCountryFilter = b.dataset.caCountry || "all";
        clubDirLeagueFilter = "all";
        clubDirShowLimit = 120;
        renderClubArchivePane();
      });
    });
    pane.querySelectorAll("[data-ca-league]").forEach((b) => {
      b.addEventListener("click", () => {
        clubDirLeagueFilter = b.dataset.caLeague || "all";
        clubDirShowLimit = 120;
        renderClubArchivePane();
      });
    });
    pane.querySelector("#btnCaShowMore")?.addEventListener("click", () => {
      clubDirShowLimit += 200;
      renderClubArchivePane();
    });
    pane.querySelector("#caSearch")?.addEventListener("input", (ev) => {
      clubDirSearch = ev.target.value;
      clubDirShowLimit = 120;
      const caret = ev.target.selectionStart || clubDirSearch.length;
      renderClubArchivePane();
      const inp = document.getElementById("caSearch");
      if (inp) {
        inp.focus();
        try { inp.setSelectionRange(caret, caret); } catch (_e) {}
      }
    });
    pane.querySelector("#btnCaImportLogosFolder")?.addEventListener("click", async () => {
      const btn = document.getElementById("btnCaImportLogosFolder");
      if (btn) btn.disabled = true;
      try {
        const res = await window.DavidAPI.importClubLogosFolder({ pick_folder: true });
        if (res?.cancelled) return;
        if (!res?.ok) {
          ctx.toast(res?.error || "Import fehlgeschlagen.", "error");
          return;
        }
        ctx.toast(`📁 ${res.imported || 0} Vereinslogo(s) lokal zugeordnet (${(res.unmatched || []).length} nicht zugeordnet).`, "success");
        renderClubArchivePane();
      } catch (err) {
        ctx.toast(err.message || "Ordner-Import fehlgeschlagen.", "error");
      } finally {
        if (btn) btn.disabled = false;
      }
    });

    let pendingLogoEntryId = null;
    const fileInput = pane.querySelector("#caLogoFileInput");
    fileInput?.addEventListener("change", async () => {
      const file = fileInput.files?.[0];
      if (!file || !pendingLogoEntryId) return;
      try {
        await window.DavidAPI.uploadClubLogo(pendingLogoEntryId, file);
        ctx.toast(`✓ Logo gespeichert (${file.name}).`, "success");
        renderClubArchivePane();
      } catch (err) {
        ctx.toast(err.message || "Logo-Upload fehlgeschlagen.", "error");
      } finally {
        fileInput.value = "";
        pendingLogoEntryId = null;
      }
    });

    pane.querySelectorAll("[data-ca-upload-logo]").forEach((b) => {
      b.addEventListener("click", () => {
        pendingLogoEntryId = Number(b.dataset.caUploadLogo);
        fileInput?.click();
      });
    });
    pane.querySelectorAll("[data-ca-fetch-logo]").forEach((b) => {
      b.addEventListener("click", async () => {
        const id = Number(b.dataset.caFetchLogo);
        b.disabled = true;
        b.textContent = "⏳";
        try {
          const res = await window.DavidAPI.fetchClubLogo(id);
          if (res?.ok) {
            ctx.toast(`🌐 ${res.message || "Logo lokal geladen."}`, "success");
            renderClubArchivePane();
          } else {
            ctx.toast(res?.error || "Kein freies Logo gefunden.", "error");
            b.disabled = false;
            b.textContent = "🌐";
          }
        } catch (err) {
          ctx.toast(err.message || "Logo konnte nicht geladen werden.", "error");
          b.disabled = false;
          b.textContent = "🌐";
        }
      });
    });
    pane.querySelectorAll("[data-ca-reset-logo]").forEach((b) => {
      b.addEventListener("click", async () => {
        try {
          await window.DavidAPI.deleteClubLogo(Number(b.dataset.caResetLogo));
          ctx.toast("↺ Zurück auf Vereinsfarben-Wappen.", "success");
          renderClubArchivePane();
        } catch (err) {
          ctx.toast(err.message || "Zurücksetzen fehlgeschlagen.", "error");
        }
      });
    });
    pane.querySelector("#btnCaAddEntry")?.addEventListener("click", async () => {
      const club_name = document.getElementById("caNewClub")?.value.trim() || "";
      if (!club_name) {
        ctx.toast("Bitte Vereinsnamen eingeben.", "error");
        return;
      }
      try {
        await window.DavidAPI.addClubDirectoryEntry({
          club_name,
          age_group: document.getElementById("caNewAge")?.value.trim() || "",
          league: document.getElementById("caNewLeague")?.value.trim() || "Eigene Einträge",
          country: document.getElementById("caNewCountry")?.value || "CUSTOM",
        });
        ctx.toast(`Verein "${club_name}" ins Archiv aufgenommen.`, "success");
        renderClubArchivePane();
      } catch (err) {
        ctx.toast(err.message || "Speichern fehlgeschlagen.", "error");
      }
    });
    pane.querySelectorAll("[data-ca-add-own]").forEach((b) => {
      b.addEventListener("click", async () => {
        const club = b.dataset.caClub || "";
        const age = b.dataset.caAge || "";
        try {
          await window.DavidAPI.createTeam({ club, name: age || club });
          await refreshTeamManager();
          await ctx.onTeamsChanged();
          ctx.toast(`🏠 ${club}${age ? ` – ${age}` : ""} als eigenes Team angelegt!`, "success");
        } catch (err) {
          ctx.toast(err.message || "Team konnte nicht angelegt werden.", "error");
        }
      });
    });
    pane.querySelectorAll("[data-ca-del]").forEach((b) => {
      b.addEventListener("click", async () => {
        try {
          await window.DavidAPI.deleteClubDirectoryEntry(Number(b.dataset.caDel));
          renderClubArchivePane();
        } catch (err) {
          ctx.toast(err.message || "Löschen fehlgeschlagen.", "error");
        }
      });
    });
  }

  function switchTeamTab(tab) {
    [
      { key: "teams", tabId: "tabTeams", paneId: "paneTeams" },
      { key: "players", tabId: "tabPlayers", paneId: "panePlayers" },
      { key: "plays", tabId: "tabPlays", paneId: "panePlays" },
      { key: "archive", tabId: "tabClubArchive", paneId: "paneClubArchive" },
    ].forEach((x) => {
      document.getElementById(x.tabId)?.classList.toggle("active", x.key === tab);
      document.getElementById(x.paneId)?.classList.toggle("hidden", x.key !== tab);
    });
    if (tab === "archive") {
      renderClubArchivePane();
    }
  }

  async function openTeamManager(preferredTeamId = null, preferredTab = "teams", preferredPlaySide = null) {
    if (preferredTeamId) manageTeamId = preferredTeamId;
    editingTeamId = null;
    editingPlayerId = null;
    editingPlayId = null;
    const st = ctx.getState?.() || {};
    if (preferredPlaySide === "own" || preferredPlaySide === "opponent") {
      playSideFilter = preferredPlaySide;
    } else if (preferredTab === "plays" && st.mode === "coach_topic" && st.topic === "gegner") {
      playSideFilter = "opponent";
    }
    const oppInput = document.getElementById("playOpponentInput");
    if (oppInput && !oppInput.value && st.video?.opponent) {
      oppInput.value = st.video.opponent;
    }
    switchTeamTab(preferredTab);
    await refreshTeamManager();
    openModal("teamModal");
  }

  // ---------------- Player Multi-Team Memberships Modal ----------------
  async function refreshMembershipsList() {
    if (!membershipsPlayer) return;
    const tbody = document.getElementById("membershipsTableBody");
    const teamSel = document.getElementById("memTeamSelect");
    const [teams, memberships] = await Promise.all([
      window.DavidAPI.listTeams(),
      window.DavidAPI.listPlayerMemberships(membershipsPlayer.id),
    ]);
    allTeamsCache = teams;

    if (tbody) {
      if (!memberships || memberships.length === 0) {
        tbody.innerHTML = `<tr><td colspan="5" class="muted">Noch keine Team-Zuordnungen gespeichert.</td></tr>`;
      } else {
        tbody.innerHTML = memberships
          .map(
            (m) => `
              <tr>
                <td><strong>${esc(m.team_name || `Team ${m.team_id}`)}</strong></td>
                <td class="mono"><strong>#${esc(m.jersey_number)}</strong></td>
                <td><span class="chip">${esc(m.position || membershipsPlayer.position || "RM")}</span></td>
                <td class="muted small">${esc(m.role_label || "—")}</td>
                <td style="text-align:right">
                  <button type="button" class="sm danger" data-del-mem="${m.id}" title="Zuordnung entfernen">✕</button>
                </td>
              </tr>
            `
          )
          .join("");
        tbody.querySelectorAll("[data-del-mem]").forEach((btn) => {
          btn.addEventListener("click", async () => {
            btn.disabled = true;
            try {
              await window.DavidAPI.removePlayerMembership(membershipsPlayer.id, Number(btn.dataset.delMem));
              await refreshMembershipsList();
              await refreshTeamManager();
              await ctx.onTeamsChanged();
              ctx.toast("Team-Zuordnung entfernt.");
            } catch (err) {
              ctx.toast(err.message || "Zuordnung konnte nicht entfernt werden.", "error");
              btn.disabled = false;
            }
          });
        });
      }
    }

    if (teamSel) {
      const existingIds = new Set((memberships || []).map((m) => m.team_id));
      const available = teams.filter((t) => !existingIds.has(t.id));
      const list = available.length > 0 ? available : teams;
      teamSel.innerHTML = list
        .map((t) => `<option value="${t.id}">${esc(t.name)}${existingIds.has(t.id) ? " (aktualisieren)" : ""}</option>`)
        .join("");
    }
  }

  async function openMembershipsModal(player) {
    if (!player) return;
    membershipsPlayer = player;
    const title = document.getElementById("membershipsModalTitle");
    if (title) title.textContent = `🔗 Teams & Trikotnummern: ${player.name}`;
    const posSel = document.getElementById("memPosition");
    if (posSel && player.position) posSel.value = player.position;
    const numEl = document.getElementById("memJerseyNum");
    if (numEl) numEl.value = "";
    const roleEl = document.getElementById("memRoleLabel");
    if (roleEl) roleEl.value = "";
    try {
      await refreshMembershipsList();
      openModal("membershipsModal");
    } catch (err) {
      ctx.toast(err.message || "Team-Zuordnungen konnten nicht geladen werden.", "error");
    }
  }

  // ---------------- Match-Day Lineup & Jersey Numbers Modal ----------------
  function computeLineupDuplicates(entries) {
    const byNum = new Map();
    entries.forEach((e) => {
      if (!e.played) return;
      const num = Number(e.jersey_number);
      if (!Number.isFinite(num) || num < 0) return;
      if (!byNum.has(num)) byNum.set(num, []);
      byNum.get(num).push(e);
    });
    const dups = [];
    byNum.forEach((list, num) => {
      if (list.length > 1) {
        dups.push({
          jersey_number: num,
          player_ids: list.map((x) => x.player_id),
          player_names: list.map((x) => x.name),
        });
      }
    });
    dups.sort((a, b) => a.jersey_number - b.jersey_number);
    return dups;
  }

  function updateLineupDuplicateBanner() {
    const banner = document.getElementById("lineupDuplicateWarning");
    const summary = document.getElementById("lineupSummaryInfo");
    const dups = computeLineupDuplicates(lineupDraft);
    const dupNums = new Set(dups.map((d) => d.jersey_number));

    if (banner) {
      if (dups.length === 0) {
        banner.classList.add("hidden");
        banner.innerHTML = "";
      } else {
        banner.classList.remove("hidden");
        banner.innerHTML = dups
          .map(
            (d) =>
              `<div>⚠ Trikot #${esc(d.jersey_number)} ist doppelt vergeben: <strong>${esc(d.player_names.join(" & "))}</strong> – bitte Spieltags-Nummer anpassen</div>`
          )
          .join("");
      }
    }

    document.querySelectorAll("#lineupTableBody .lineup-num-input").forEach((inp) => {
      const idx = Number(inp.dataset.lineupIdx);
      const entry = lineupDraft[idx];
      const isDup = Boolean(entry?.played && dupNums.has(Number(entry.jersey_number)));
      inp.classList.toggle("is-dup", isDup);
    });

    if (summary) {
      const playedCount = lineupDraft.filter((e) => e.played).length;
      const overrideCount = lineupDraft.filter((e) => Number(e.jersey_number) !== Number(e.default_jersey_number)).length;
      summary.textContent = `${playedCount} von ${lineupDraft.length} Spielern eingesetzt${overrideCount ? ` • ${overrideCount} abweichende Spieltags-Nr.` : ""}`;
    }
  }

  function renderLineupGuestOptions() {
    const sel = document.getElementById("lineupAddGuestSelect");
    if (!sel) return;
    const inList = new Set(lineupDraft.map((e) => e.player_id));
    const guests = (lineupAllPlayers || []).filter((p) => !inList.has(p.id));
    if (guests.length === 0) {
      sel.innerHTML = `<option value="">— Alle Spieler bereits in der Liste —</option>`;
      return;
    }
    sel.innerHTML = `<option value="">— Spieler aus anderem Team wählen —</option>` +
      guests
        .map((p) => {
          const team = p.primary_team_name ? ` • ${p.primary_team_name}` : "";
          return `<option value="${p.id}">#${esc(p.jersey_number)} ${esc(p.name)} (${esc(p.position)}${esc(team)})</option>`;
        })
        .join("");
  }

  function renderLineupTable() {
    const tbody = document.getElementById("lineupTableBody");
    if (!tbody) return;
    if (lineupDraft.length === 0) {
      tbody.innerHTML = `<tr><td colspan="5" class="muted">Keine Spieler gefunden. Lege zuerst Spieler im Kader an oder füge oben einen Gastspieler hinzu.</td></tr>`;
      updateLineupDuplicateBanner();
      renderLineupGuestOptions();
      return;
    }
    tbody.innerHTML = lineupDraft
      .map((e, idx) => {
        const overridden = Number(e.jersey_number) !== Number(e.default_jersey_number);
        const guestBadge = e.is_guest ? `<span class="badge blue" style="font-size:10px;padding:1px 6px;margin-left:4px">Gast</span>` : "";
        const stdHint = overridden ? `<span class="lineup-override-tag" title="Standardnummer im Kader">Std: #${esc(e.default_jersey_number)}</span>` : "";
        return `
          <tr>
            <td style="text-align:center">
              <input type="checkbox" data-lineup-played="${idx}" ${e.played ? "checked" : ""}>
            </td>
            <td style="white-space:nowrap">
              <div class="row" style="gap:4px">
                <input type="number" min="0" max="99" class="lineup-num-input" data-lineup-num="${idx}" data-lineup-idx="${idx}" value="${esc(e.jersey_number)}">
                ${stdHint}
              </div>
            </td>
            <td>
              <strong>${esc(e.name)}</strong>${guestBadge}
              ${e.is_guest && e.team_name ? `<div class="small muted">${esc(e.team_name)}</div>` : ""}
            </td>
            <td><span class="chip">${esc(e.position || "RM")}</span></td>
            <td>
              <input type="text" data-lineup-notes="${idx}" value="${esc(e.notes || "")}" placeholder="z. B. Ersatztrikot, Gastspiel..." style="padding:4px 7px">
            </td>
          </tr>
        `;
      })
      .join("");

    tbody.querySelectorAll("[data-lineup-played]").forEach((chk) => {
      chk.addEventListener("change", () => {
        const idx = Number(chk.dataset.lineupPlayed);
        if (lineupDraft[idx]) lineupDraft[idx].played = chk.checked;
        updateLineupDuplicateBanner();
      });
    });
    tbody.querySelectorAll("[data-lineup-num]").forEach((inp) => {
      inp.addEventListener("input", () => {
        const idx = Number(inp.dataset.lineupNum);
        const val = parseInt(inp.value, 10);
        if (lineupDraft[idx]) lineupDraft[idx].jersey_number = Number.isNaN(val) ? "" : val;
        updateLineupDuplicateBanner();
      });
    });
    tbody.querySelectorAll("[data-lineup-notes]").forEach((inp) => {
      inp.addEventListener("input", () => {
        const idx = Number(inp.dataset.lineupNotes);
        if (lineupDraft[idx]) lineupDraft[idx].notes = inp.value;
      });
    });

    updateLineupDuplicateBanner();
    renderLineupGuestOptions();
  }

  async function openLineupModal() {
    const st = ctx.getState();
    if (!st.video) {
      ctx.toast("Bitte lade zuerst ein Spielvideo.", "error");
      return;
    }
    try {
      const [lineupRes, allPlayers] = await Promise.all([
        window.DavidAPI.getVideoLineup(st.video.id),
        window.DavidAPI.listAllPlayers().catch(() => []),
      ]);
      lineupAllPlayers = Array.isArray(allPlayers) ? allPlayers : [];
      lineupDraft = (lineupRes.entries || []).map((e) => ({
        player_id: e.player_id,
        name: e.name,
        position: e.position,
        team_id: e.team_id,
        team_name: e.team_name,
        is_guest: Boolean(e.is_guest),
        default_jersey_number: e.default_jersey_number ?? e.jersey_number,
        jersey_number: e.effective_jersey_number ?? e.jersey_number,
        played: e.played !== false,
        notes: e.notes || "",
      }));
      const sub = document.getElementById("lineupSubtitle");
      if (sub) {
        const opp = st.video.opponent ? ` vs. ${st.video.opponent}` : "";
        sub.textContent = `Spiel: ${st.video.title}${opp} – Spieltags-Nummern gelten nur für dieses Video. Dein Stammkader bleibt unverändert!`;
      }
      renderLineupTable();
      openModal("lineupModal");
    } catch (err) {
      ctx.toast(err.message || "Aufstellung konnte nicht geladen werden.", "error");
    }
  }

  // ---------------- Quick Add Player Modal (from Clip Editor) ----------------
  function openQuickPlayerModal() {
    const st = ctx.getState();
    if (!st.teamId) {
      ctx.toast("Bitte zuerst ein Team auswählen.", "error");
      return;
    }
    document.getElementById("qpNum").value = "";
    document.getElementById("qpName").value = "";
    document.getElementById("qpNotes").value = "";
    openModal("quickPlayerModal");
    setTimeout(() => document.getElementById("qpNum")?.focus(), 0);
  }

  // ---------------- Unknown Players Resolution Modal (Turbo + 6-Frame GIF) ----------------
  let unknownViewMode = "turbo"; // "turbo" | "list"
  let unknownCandidatesState = [];
  let unknownPlayersState = [];
  let unknownInitialTotal = 0;
  let unknownCurrentIndex = 0;
  let unknownNewFormOpenIds = new Set();
  let unknownListRosterOpenIds = new Set();
  let unknownGifRequested = new Set();
  let unknownGifInFlight = new Set();
  let unknownGifQueueRunning = false;
  let unknownActionBusy = false;

  function sortUnknownCandidates(candidates) {
    return (candidates || [])
      .filter((c) => c && c.status === "pending")
      .slice()
      .sort((a, b) => {
        const occA = Number(a.occurrences || 1);
        const occB = Number(b.occurrences || 1);
        const prioA = occA >= 2 ? 0 : 1;
        const prioB = occB >= 2 ? 0 : 1;
        if (prioA !== prioB) return prioA - prioB;
        if (occB !== occA) return occB - occA;
        const confDiff = Number(b.confidence || 0) - Number(a.confidence || 0);
        if (confDiff !== 0) return confDiff;
        return Number(a.first_seen || 0) - Number(b.first_seen || 0);
      });
  }

  function formatUnknownClock(sec) {
    return window.DavidPlayer ? window.DavidPlayer.formatClock(sec || 0) : `${Math.round(sec || 0)}s`;
  }

  function shortPlayerName(name) {
    const clean = String(name || "").trim();
    if (!clean) return "";
    const parts = clean.split(/\s+/);
    if (parts.length === 1) return parts[0];
    return `${parts[0]} ${parts[1][0]}.`;
  }

  function needsCandidateGif(c) {
    return Boolean(c && (!c.preview_gif_url || !c.gif_has_marker));
  }

  function getGifBadgeMeta(c) {
    if (unknownGifInFlight.has(c.id)) return { cls: "is-loading", text: "⏳ Markiere Spieler…" };
    if (c.preview_gif_url && c.gif_has_marker) return { cls: "is-gif", text: "🟥 6-Bilder-Loop" };
    if (c.preview_gif_url) return { cls: "is-gif", text: "🎞 6-Bilder-Loop" };
    if (c.sample_image_url) return { cls: "is-still", text: "🖼 Standbild" };
    return { cls: "is-empty", text: "Kein Bild" };
  }

  function renderGifMediaHtml(c, isCompact = false) {
    const src = c.preview_gif_url || c.sample_image_url || "";
    const badge = getGifBadgeMeta(c);
    const boxCls = isCompact ? "unknown-gif-box is-compact" : "unknown-gif-box";
    const imgHtml = src
      ? `<img class="unknown-gif-img" src="${esc(src)}" alt="Spieler #${esc(c.detected_number)}" loading="eager">`
      : `<div class="unknown-gif-placeholder">#${esc(c.detected_number)}</div>`;
    return `
      <div class="${boxCls}" data-gif-container="${c.id}" data-zoom-candidate="${c.id}" title="${src ? "Klicken für Großansicht" : "Keine Vorschau verfügbar"}">
        ${imgHtml}
        <span class="unknown-gif-badge ${badge.cls}" data-gif-badge="${c.id}">${badge.text}</span>
      </div>
    `;
  }

  function patchCandidateGifDom(c) {
    const listEl = document.getElementById("unknownPlayersList");
    if (!listEl) return;
    const container = listEl.querySelector(`[data-gif-container="${c.id}"]`);
    if (!container) return;
    const src = c.preview_gif_url || c.sample_image_url || "";
    const badge = getGifBadgeMeta(c);
    let img = container.querySelector("img.unknown-gif-img");
    if (src) {
      if (!img) {
        container.querySelector(".unknown-gif-placeholder")?.remove();
        img = document.createElement("img");
        img.className = "unknown-gif-img";
        img.alt = `Spieler #${c.detected_number}`;
        container.prepend(img);
      }
      if (img.getAttribute("src") !== src) img.setAttribute("src", src);
      container.title = "Klicken für Großansicht";
    }
    const badgeEl = container.querySelector(`[data-gif-badge="${c.id}"]`);
    if (badgeEl) {
      badgeEl.className = `unknown-gif-badge ${badge.cls}`;
      badgeEl.textContent = badge.text;
    }
  }

  async function requestCandidateGifOnDemand(candidate, force = false) {
    if (!candidate || (!force && !needsCandidateGif(candidate))) return;
    if (!force && unknownGifRequested.has(candidate.id)) return;
    if (unknownGifInFlight.has(candidate.id)) return;
    if (typeof window.DavidAPI?.generateUnknownPlayerGif !== "function") return;

    unknownGifRequested.add(candidate.id);
    unknownGifInFlight.add(candidate.id);
    patchCandidateGifDom(candidate);

    try {
      const updated = await window.DavidAPI.generateUnknownPlayerGif(candidate.id, { force });
      unknownGifInFlight.delete(candidate.id);
      const target = unknownCandidatesState.find((x) => x.id === candidate.id);
      if (target && updated && typeof updated === "object") {
        Object.assign(target, updated);
        patchCandidateGifDom(target);
      } else {
        patchCandidateGifDom(candidate);
      }
      // Keep zoom lightbox live-updated if this exact candidate is currently open
      const zoomModal = document.getElementById("unknownGifZoomModal");
      if (zoomModal && !zoomModal.classList.contains("hidden") && Number(zoomModal.dataset.candidateId) === candidate.id) {
        const nextSrc = (target || updated)?.preview_gif_url || (target || updated)?.sample_image_url;
        const zoomImg = document.getElementById("unknownGifZoomImg");
        if (nextSrc && zoomImg) zoomImg.src = nextSrc;
      }
    } catch (_err) {
      unknownGifInFlight.delete(candidate.id);
      const target = unknownCandidatesState.find((x) => x.id === candidate.id);
      if (target) patchCandidateGifDom(target);
    }
  }

  async function drainListGifQueue() {
    if (unknownGifQueueRunning || unknownViewMode !== "list") return;
    const modal = document.getElementById("unknownPlayerModal");
    if (!modal || modal.classList.contains("hidden")) return;
    unknownGifQueueRunning = true;
    try {
      for (const c of unknownCandidatesState.slice()) {
        if (unknownViewMode !== "list") break;
        if (modal.classList.contains("hidden")) break;
        if (needsCandidateGif(c) && !unknownGifRequested.has(c.id)) {
          await requestCandidateGifOnDemand(c);
        }
      }
    } finally {
      unknownGifQueueRunning = false;
    }
  }

  function openGifZoom(candidate) {
    if (!candidate) return;
    const src = candidate.preview_gif_url || candidate.sample_image_url;
    if (!src) {
      ctx.toast("Für diesen Kandidaten liegt noch kein Vorschaubild vor.");
      return;
    }
    const modal = document.getElementById("unknownGifZoomModal");
    const img = document.getElementById("unknownGifZoomImg");
    const caption = document.getElementById("unknownGifZoomCaption");
    if (!modal || !img) return;
    modal.dataset.candidateId = String(candidate.id);
    img.src = src;
    img.alt = `Spieler #${candidate.detected_number}`;
    if (caption) {
      const occ = Number(candidate.occurrences || 1);
      caption.textContent = `#${candidate.detected_number} • ${occ}× gesehen • ${formatUnknownClock(candidate.first_seen)}${candidate.gif_has_marker ? " • Roter Kasten = gesuchter Spieler" : ""}`;
    }
    openModal("unknownGifZoomModal");
  }

  function closeGifZoom() {
    closeModal("unknownGifZoomModal");
  }

  function getCandidateSuggestions(c) {
    if (!Array.isArray(c?.suggested_players)) return [];
    return c.suggested_players.slice(0, 3).filter((s) => s && s.player_id);
  }

  function getRemainingRosterPlayers(c) {
    const suggestedIds = new Set(getCandidateSuggestions(c).map((s) => Number(s.player_id)));
    return (unknownPlayersState || [])
      .filter((p) => p && !suggestedIds.has(Number(p.id)))
      .slice()
      .sort((a, b) => Number(a.jersey_number || 0) - Number(b.jersey_number || 0));
  }

  function updateUnknownHeaderUI() {
    const total = unknownCandidatesState.length;
    const singlesCount = unknownCandidatesState.filter((c) => Number(c.occurrences || 1) <= 1).length;
    const opponentsCount = unknownCandidatesState.filter((c) => Boolean(c.likely_opponent)).length;

    const progressText = document.getElementById("unknownProgressText");
    const progressFill = document.getElementById("unknownProgressFill");
    const singlesSpan = document.getElementById("unknownSinglesCount");
    const oppSpan = document.getElementById("unknownOpponentsCount");
    const btnSingles = document.getElementById("btnBulkIgnoreSingles");
    const btnOpp = document.getElementById("btnBulkIgnoreOpponents");
    const btnTurbo = document.getElementById("btnUnknownModeTurbo");
    const btnList = document.getElementById("btnUnknownModeList");
    const bulkBar = document.getElementById("unknownBulkBar");

    if (singlesSpan) singlesSpan.textContent = String(singlesCount);
    if (oppSpan) oppSpan.textContent = String(opponentsCount);
    if (btnSingles) btnSingles.disabled = singlesCount === 0 || unknownActionBusy;
    if (btnOpp) btnOpp.disabled = opponentsCount === 0 || unknownActionBusy;
    if (bulkBar) bulkBar.classList.toggle("hidden", total === 0);

    if (btnTurbo) btnTurbo.classList.toggle("active", unknownViewMode === "turbo");
    if (btnList) btnList.classList.toggle("active", unknownViewMode === "list");

    const baseTotal = Math.max(unknownInitialTotal, total, 1);
    const resolved = Math.max(0, baseTotal - total);
    const pct = total === 0 ? 100 : Math.min(100, Math.round((resolved / baseTotal) * 100));
    if (progressFill) progressFill.style.width = `${pct}%`;

    if (progressText) {
      if (total === 0) {
        progressText.textContent = "Alle Kandidaten geklärt 🎉";
      } else if (unknownViewMode === "turbo") {
        const cur = unknownCandidatesState[unknownCurrentIndex] || unknownCandidatesState[0];
        const occ = Number(cur?.occurrences || 1);
        const tStr = formatUnknownClock(cur?.first_seen || 0);
        progressText.textContent = `Kandidat ${unknownCurrentIndex + 1} von ${total} • Häufigkeit: ${occ}× gesehen • Zeit: ${tStr}`;
      } else {
        progressText.textContent = `${total} offene Kandidaten (Mehrfach-Treffer zuerst)`;
      }
    }
  }

  function buildSuggestionsHtml(c, isCompact = false) {
    const suggestions = getCandidateSuggestions(c);
    if (suggestions.length === 0) {
      return `<div class="small muted">Keine direkten Ziffern-Vorschläge – wähle einen Spieler unten oder ignoriere.</div>`;
    }
    return `
      <div class="unknown-top-suggestions ${isCompact ? "is-compact" : ""}">
        ${suggestions
          .map((s, idx) => {
            const reason = s.reason ? `<span class="unknown-suggest-reason">${esc(s.reason)}</span>` : "";
            return `
              <button type="button" class="unknown-suggest-btn" data-resolve-assign-direct="${c.id}" data-player-id="${s.player_id}" title="1-Klick: Zuordnen zu #${esc(s.jersey_number)} ${esc(s.name)} (${esc(s.position || "")})">
                <span class="unknown-suggest-key">[${idx + 1}]</span>
                <span class="unknown-suggest-main"><strong>#${esc(s.jersey_number)}</strong> ${esc(s.name)}</span>
                ${reason}
              </button>
            `;
          })
          .join("")}
      </div>
    `;
  }

  function buildRosterChipsHtml(c) {
    const remaining = getRemainingRosterPlayers(c);
    if (remaining.length === 0) return "";
    return `
      <div class="unknown-roster-section">
        <div class="small muted">Oder anderer Spieler aus dem Kader (1 Klick):</div>
        <div class="unknown-roster-chips">
          ${remaining
            .map(
              (p) => `
                <button type="button" class="unknown-roster-chip" data-resolve-assign-direct="${c.id}" data-player-id="${p.id}" title="#${esc(p.jersey_number)} ${esc(p.name)} (${esc(p.position || "")})">
                  <strong>#${esc(p.jersey_number)}</strong> ${esc(shortPlayerName(p.name))}
                </button>
              `
            )
            .join("")}
        </div>
      </div>
    `;
  }

  function buildNewPlayerFormHtml(c, isOpen) {
    const posOpts = ["TW", "LA", "RL", "RM", "RR", "RA", "KM"]
      .map((pos) => `<option value="${pos}" ${pos === "RM" ? "selected" : ""}>${pos}</option>`)
      .join("");
    return `
      <div class="unknown-new-form-wrap">
        <button type="button" class="ghost sm unknown-new-toggle" data-toggle-new-form="${c.id}">
          ${isOpen ? "▾ Neues Spieler-Formular schließen" : "+ Ist ein neuer Spieler (in Kader aufnehmen)"}
        </button>
        <div class="unknown-option-box ${isOpen ? "" : "hidden"}" data-new-form-box="${c.id}">
          <div class="row" style="flex-wrap:wrap;gap:6px">
            <input type="number" min="0" max="99" data-new-num="${c.id}" value="${esc(c.detected_number)}" style="width:66px" title="Trikotnummer">
            <input type="text" data-new-name="${c.id}" placeholder="Name (z. B. Lukas Weber)" style="flex:1;min-width:150px">
            <select data-new-pos="${c.id}" style="width:74px">${posOpts}</select>
            <select data-new-hand="${c.id}" style="width:86px">
              <option value="rechts">Rechts</option>
              <option value="links">Links</option>
            </select>
            <button type="button" class="primary sm" data-resolve-add="${c.id}">Aufnehmen</button>
          </div>
        </div>
      </div>
    `;
  }

  function buildColorMetaHtml(c) {
    const parts = [];
    if (c.jersey_color_hex) {
      parts.push(`
        <span class="unknown-color-pill" title="Erkannte mittlere Trikotfarbe">
          <i class="unknown-color-dot" style="background:${esc(c.jersey_color_hex)}"></i>
          <span>${esc(c.jersey_color_hex)}</span>
        </span>
      `);
    }
    if (c.likely_opponent) {
      parts.push(`<span class="badge amber unknown-opponent-badge">⚠ Vermutlich Gegnerfarbe</span>`);
    }
    if (parts.length === 0) return "";
    return `<div class="row-wrap" style="justify-content:center;gap:5px">${parts.join("")}</div>`;
  }

  function seekToUnknownCandidate(c) {
    if (!c) return;
    const t = Number(c.first_seen || 0);
    closeGifZoom();
    closeModal("unknownPlayerModal");
    if (window.DavidPlayer) window.DavidPlayer.seek(t);
    ctx.toast(`Sprung zu ${formatUnknownClock(t)} – Banner oben öffnet die Turbo-Zuordnung wieder.`);
  }

  function stepUnknownIndex(delta) {
    const total = unknownCandidatesState.length;
    if (total <= 1) return;
    unknownCurrentIndex = (unknownCurrentIndex + delta + total) % total;
    renderUnknownPlayersModal();
  }

  async function resolveUnknownCandidate(cid, payload, btn = null) {
    if (unknownActionBusy) return;
    unknownActionBusy = true;
    if (btn) btn.disabled = true;
    updateUnknownHeaderUI();
    try {
      const res = await window.DavidAPI.resolveUnknownPlayer(cid, payload);
      if (payload.action === "add_to_roster") {
        ctx.toast(`#${res.player?.jersey_number ?? payload.jersey_number ?? ""} ${res.player?.name ?? payload.name ?? ""} dauerhaft aufgenommen!`, "success");
      } else if (payload.action === "assign_existing") {
        const player = (unknownPlayersState || []).find((p) => Number(p.id) === Number(payload.player_id));
        const pLabel = player ? `#${player.jersey_number} ${player.name}` : "Spieler";
        const autoClips = Number(res?.auto_updated_clips || 0);
        const autoMsg = autoClips > 0 ? ` • ${autoClips} KI-Clip${autoClips === 1 ? "" : "s"} automatisch aktualisiert` : "";
        ctx.toast(`Zugeordnet zu ${pLabel} & OCR gelernt!${autoMsg}`, "success");
      } else {
        ctx.toast("Als Gegner / ignoriert markiert.");
      }

      unknownNewFormOpenIds.delete(cid);
      unknownListRosterOpenIds.delete(cid);
      const remaining = await ctx.onUnknownResolved();
      const st = ctx.getState();
      unknownPlayersState = Array.isArray(st.players) ? st.players : unknownPlayersState;

      if (Array.isArray(remaining)) {
        unknownCandidatesState = sortUnknownCandidates(remaining);
      } else {
        unknownCandidatesState = unknownCandidatesState.filter((x) => x.id !== cid);
      }

      if (unknownCandidatesState.length === 0) {
        updateUnknownHeaderUI();
        closeGifZoom();
        closeModal("unknownPlayerModal");
        ctx.toast("Alle unbekannten Spieler wurden geklärt! 🎉", "success");
        return;
      }

      if (unknownCurrentIndex >= unknownCandidatesState.length) {
        unknownCurrentIndex = 0;
      }
      renderUnknownPlayersModal();
    } catch (err) {
      ctx.toast(err.message || "Zuordnung fehlgeschlagen.", "error");
      if (btn) btn.disabled = false;
    } finally {
      unknownActionBusy = false;
      updateUnknownHeaderUI();
    }
  }

  async function handleBulkResolveUnknown(action, label) {
    const st = ctx.getState();
    const videoId = st.video?.id;
    if (!videoId || unknownActionBusy) return;
    unknownActionBusy = true;
    updateUnknownHeaderUI();
    try {
      const payload = action === "ignore_single_hits"
        ? { action: "ignore_single_hits", max_occurrences: 1 }
        : { action: "ignore_likely_opponents" };
      const res = await window.DavidAPI.bulkResolveUnknownPlayers(videoId, payload);
      const count = Number(res?.resolved_count || 0);
      ctx.toast(`${label}: ${count} Kandidat${count === 1 ? "" : "en"} aussortiert.`, count > 0 ? "success" : "");

      const remaining = await ctx.onUnknownResolved();
      const nextState = ctx.getState();
      unknownPlayersState = Array.isArray(nextState.players) ? nextState.players : unknownPlayersState;
      unknownCandidatesState = Array.isArray(remaining)
        ? sortUnknownCandidates(remaining)
        : [];
      unknownCurrentIndex = 0;

      if (unknownCandidatesState.length === 0) {
        updateUnknownHeaderUI();
        closeGifZoom();
        closeModal("unknownPlayerModal");
        return;
      }
      renderUnknownPlayersModal();
    } catch (err) {
      ctx.toast(err.message || "Stapel-Aktion fehlgeschlagen.", "error");
    } finally {
      unknownActionBusy = false;
      updateUnknownHeaderUI();
    }
  }

  function bindUnknownListEvents(listEl) {
    listEl.querySelectorAll("[data-zoom-candidate]").forEach((el) => {
      el.addEventListener("click", () => {
        const cid = Number(el.dataset.zoomCandidate);
        const cand = unknownCandidatesState.find((x) => x.id === cid);
        openGifZoom(cand);
      });
    });

    listEl.querySelectorAll("[data-seek-candidate]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const cid = Number(btn.dataset.seekCandidate);
        const cand = unknownCandidatesState.find((x) => x.id === cid);
        seekToUnknownCandidate(cand);
      });
    });

    listEl.querySelectorAll("[data-turbo-prev]").forEach((btn) => {
      btn.addEventListener("click", () => stepUnknownIndex(-1));
    });

    listEl.querySelectorAll("[data-turbo-skip]").forEach((btn) => {
      btn.addEventListener("click", () => stepUnknownIndex(1));
    });

    listEl.querySelectorAll("[data-resolve-assign-direct]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const cid = Number(btn.dataset.resolveAssignDirect);
        const pid = Number(btn.dataset.playerId || 0);
        if (!pid) return;
        resolveUnknownCandidate(cid, { action: "assign_existing", player_id: pid }, btn);
      });
    });

    listEl.querySelectorAll("[data-resolve-ignore]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const cid = Number(btn.dataset.resolveIgnore);
        resolveUnknownCandidate(cid, { action: "ignore" }, btn);
      });
    });

    listEl.querySelectorAll("[data-toggle-new-form]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const cid = Number(btn.dataset.toggleNewForm);
        const box = listEl.querySelector(`[data-new-form-box="${cid}"]`);
        const willOpen = !unknownNewFormOpenIds.has(cid);
        if (willOpen) unknownNewFormOpenIds.add(cid);
        else unknownNewFormOpenIds.delete(cid);
        if (box) box.classList.toggle("hidden", !willOpen);
        btn.textContent = willOpen
          ? "▾ Neues Spieler-Formular schließen"
          : "+ Ist ein neuer Spieler (in Kader aufnehmen)";
        if (willOpen) {
          listEl.querySelector(`[data-new-name="${cid}"]`)?.focus();
        }
      });
    });

    listEl.querySelectorAll("[data-toggle-list-roster]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const cid = Number(btn.dataset.toggleListRoster);
        const box = listEl.querySelector(`[data-list-roster-box="${cid}"]`);
        const willOpen = !unknownListRosterOpenIds.has(cid);
        if (willOpen) unknownListRosterOpenIds.add(cid);
        else unknownListRosterOpenIds.delete(cid);
        if (box) box.classList.toggle("hidden", !willOpen);
        btn.textContent = willOpen ? "▴ Kader / Neu" : "▾ Kader / Neu";
      });
    });

    listEl.querySelectorAll("[data-resolve-add]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const cid = Number(btn.dataset.resolveAdd);
        const name = listEl.querySelector(`[data-new-name="${cid}"]`)?.value.trim();
        const num = parseInt(listEl.querySelector(`[data-new-num="${cid}"]`)?.value, 10);
        const position = listEl.querySelector(`[data-new-pos="${cid}"]`)?.value || "RM";
        const handedness = listEl.querySelector(`[data-new-hand="${cid}"]`)?.value || "rechts";
        if (!name || Number.isNaN(num)) {
          ctx.toast("Bitte Name und Trikotnummer eingeben.", "error");
          return;
        }
        resolveUnknownCandidate(cid, { action: "add_to_roster", name, jersey_number: num, position, handedness }, btn);
      });
    });

    listEl.querySelectorAll("[data-new-name], [data-new-num]").forEach((inp) => {
      inp.addEventListener("keydown", (ev) => {
        if (ev.key === "Enter") {
          ev.preventDefault();
          const cid = inp.dataset.newName || inp.dataset.newNum;
          listEl.querySelector(`[data-resolve-add="${cid}"]`)?.click();
        }
      });
    });
  }

  function renderUnknownPlayersModal() {
    const listEl = document.getElementById("unknownPlayersList");
    if (!listEl) return;

    const total = unknownCandidatesState.length;
    if (unknownCurrentIndex >= total) unknownCurrentIndex = 0;
    if (unknownCurrentIndex < 0) unknownCurrentIndex = 0;

    updateUnknownHeaderUI();

    if (total === 0) {
      listEl.innerHTML = `<div class="setup-box small muted">Alle erkannten Spieler wurden bereits geklärt. 🎉</div>`;
      return;
    }

    if (unknownViewMode === "turbo") {
      const c = unknownCandidatesState[unknownCurrentIndex];
      const occ = Number(c.occurrences || 1);
      const conf = c.confidence ? `${Math.round(Number(c.confidence) * 100)}%` : "—";
      const seenRange = c.first_seen !== undefined ? `${formatUnknownClock(c.first_seen)} – ${formatUnknownClock(c.last_seen)}` : "";
      const isFormOpen = unknownNewFormOpenIds.has(c.id);

      listEl.innerHTML = `
        <div class="unknown-turbo-card" data-candidate-id="${c.id}">
          <div class="unknown-turbo-card-top">
            <div class="row-wrap" style="gap:6px">
              <strong style="font-size:16px">Erkannte Nummer: #${esc(c.detected_number)}</strong>
              <span class="chip ai">${occ}× gesehen</span>
              <span class="small muted mono">OCR: „${esc(c.raw_ocr || c.detected_number)}“ · ${conf}${seenRange ? ` · ${seenRange}` : ""}</span>
            </div>
            <div class="row" style="gap:5px">
              <button type="button" class="sm" data-turbo-prev ${total <= 1 ? "disabled" : ""} title="Vorheriger Kandidat (←)">← Zurück</button>
              <button type="button" class="sm" data-turbo-skip ${total <= 1 ? "disabled" : ""} title="Überspringen (S / →)">Überspringen →</button>
            </div>
          </div>

          <div class="unknown-turbo-body">
            <div class="unknown-turbo-media">
              ${renderGifMediaHtml(c, false)}
              <div class="row" style="gap:6px;width:100%">
                <button type="button" class="sm" style="flex:1" data-seek-candidate="${c.id}" title="Im Video zeigen (V)">▶ Video [V]</button>
                <button type="button" class="sm" data-zoom-candidate="${c.id}" title="Vorschau vergrößern">🔍 Zoom</button>
              </div>
              <div class="small muted" style="text-align:center;font-size:11px">🟥 Roter Kasten + Punkt = dieser Spieler</div>
              ${buildColorMetaHtml(c)}
            </div>

            <div class="unknown-turbo-actions">
              <div class="small" style="font-weight:700;color:#86efac">1-Klick-Zuordnung (OCR lernt sofort mit!)</div>
              ${buildSuggestionsHtml(c, false)}
              ${buildRosterChipsHtml(c)}

              <div class="unknown-decision-row">
                <button type="button" class="danger unknown-ignore-btn" data-resolve-ignore="${c.id}" title="Als Gegner oder Fehllesung ignorieren (G / Entf)">✕ Gegner / Ignorieren [G]</button>
                <button type="button" class="unknown-skip-btn" data-turbo-skip ${total <= 1 ? "disabled" : ""} title="Später entscheiden (S / →)">Überspringen [S]</button>
              </div>

              ${buildNewPlayerFormHtml(c, isFormOpen)}
            </div>
          </div>
        </div>
      `;

      bindUnknownListEvents(listEl);
      if (needsCandidateGif(c)) {
        requestCandidateGifOnDemand(c);
      }
      return;
    }

    // List View ("📋 Liste")
    listEl.innerHTML = unknownCandidatesState
      .map((c) => {
        const occ = Number(c.occurrences || 1);
        const conf = c.confidence ? `${Math.round(Number(c.confidence) * 100)}%` : "—";
        const isRosterOpen = unknownListRosterOpenIds.has(c.id);
        const isFormOpen = unknownNewFormOpenIds.has(c.id);
        return `
          <div class="unknown-list-card" data-candidate-id="${c.id}">
            <div class="unknown-list-media">
              ${renderGifMediaHtml(c, true)}
            </div>
            <div class="col" style="flex:1;min-width:0;gap:7px">
              <div class="row-wrap" style="justify-content:space-between;gap:6px">
                <div class="row-wrap" style="gap:6px">
                  <strong style="font-size:14px">#${esc(c.detected_number)}</strong>
                  <span class="chip ai">${occ}× gesehen</span>
                  <span class="small muted mono">${formatUnknownClock(c.first_seen)} · OCR „${esc(c.raw_ocr || c.detected_number)}“ · ${conf}</span>
                  ${c.jersey_color_hex ? `<i class="unknown-color-dot" style="background:${esc(c.jersey_color_hex)}" title="Trikotfarbe: ${esc(c.jersey_color_hex)}"></i>` : ""}
                  ${c.likely_opponent ? `<span class="badge amber unknown-opponent-badge">⚠ Gegnerfarbe</span>` : ""}
                </div>
                <div class="row" style="gap:5px">
                  <button type="button" class="sm" data-seek-candidate="${c.id}">▶ Video</button>
                  <button type="button" class="sm danger" data-resolve-ignore="${c.id}">✕ Ignorieren</button>
                  <button type="button" class="sm ghost" data-toggle-list-roster="${c.id}">${isRosterOpen ? "▴ Kader / Neu" : "▾ Kader / Neu"}</button>
                </div>
              </div>
              ${buildSuggestionsHtml(c, true)}
              <div class="unknown-list-expand ${isRosterOpen ? "" : "hidden"}" data-list-roster-box="${c.id}">
                ${buildRosterChipsHtml(c)}
                ${buildNewPlayerFormHtml(c, isFormOpen)}
              </div>
            </div>
          </div>
        `;
      })
      .join("");

    bindUnknownListEvents(listEl);
    drainListGifQueue();
  }

  function openUnknownPlayersModal(candidates, players) {
    unknownCandidatesState = sortUnknownCandidates(candidates);
    unknownPlayersState = Array.isArray(players) ? players : (ctx.getState().players || []);
    unknownInitialTotal = unknownCandidatesState.length;
    unknownCurrentIndex = 0;
    unknownNewFormOpenIds = new Set();
    unknownListRosterOpenIds = new Set();
    unknownActionBusy = false;
    renderUnknownPlayersModal();
    openModal("unknownPlayerModal");
  }

  // ---------------- Auto-Analyse Modal ----------------
  function formatEstShort(seconds) {
    const s = Math.max(5, Math.round(Number(seconds || 0)));
    if (s < 60) return `ca. ${s} Sek.`;
    const m = Math.round(s / 60);
    return `ca. ${m} Min.`;
  }

  function getAiSettings() {
    const s = ctx.getState?.()?.settings || window.DavidSettings?.getCachedSettings?.() || {};
    const ai = s?.ai || s?.performance || {};
    return {
      mode: ai.default_analyze_mode || "two_phase",
      cpu_profile: ai.cpu_profile || "balanced",
      sample_fps: Number(ai.sample_fps ?? 2.0),
    };
  }

  function updateAnalyzeSummaryUI() {
    const fps = Number(document.getElementById("sampleFpsSlider")?.value || 2.0);
    const profile = document.querySelector("input[name='cpuProfile']:checked")?.value || "balanced";
    const profLabel = profile === "eco" ? "🌿 Schonend" : (profile === "fast" ? "🚀 Schnell" : "⚖ Ausgewogen");
    const recTitle = document.getElementById("analyzeRecTitle");
    if (recTitle) {
      if (analyzeModeSelected === "quick") recTitle.textContent = "⚡ Schnell-Analyse (Sofort, ohne KI)";
      else if (analyzeModeSelected === "deep") recTitle.textContent = "🔬 Tiefen-Analyse (YOLO + OCR)";
      else recTitle.textContent = "⚡ Schnell-Start + 🔬 Tiefen-Analyse";
    }
    const sumEl = document.getElementById("analyzeSummaryLine");
    if (sumEl) {
      sumEl.textContent = `${profLabel} · ${fps.toFixed(1)} FPS`;
    }
  }

  function updateAnalyzeTimeEstimate() {
    updateAnalyzeSummaryUI();
    const el = document.getElementById("analyzeTimeEstimate");
    if (!el) return;
    const st = ctx.getState();
    const durMin = Math.max(0.5, Number(st.video?.duration || 600) / 60.0);
    const fps = Number(document.getElementById("sampleFpsSlider")?.value || 2.0);
    const profile = document.querySelector("input[name='cpuProfile']:checked")?.value || "balanced";
    const profMult = profile === "eco" ? 1.45 : (profile === "fast" ? 0.72 : 1.0);
    const quickSec = Math.max(6, durMin * 1.15 * profMult);
    // Rough honest notebook CPU estimate for YOLO+OCR at 480px + cap.grab()
    const deepSec = Math.max(20, durMin * 14.0 * (fps / 2.0) * profMult);

    if (analyzeModeSelected === "quick") {
      el.innerHTML = `⏱ Geschätzt: <strong>${formatEstShort(quickSec)}</strong> (sofort fertig).`;
    } else if (analyzeModeSelected === "deep") {
      el.innerHTML = `⏱ Geschätzt im Hintergrund: <strong>${formatEstShort(deepSec)}</strong> (${fps.toFixed(1)} FPS).`;
    } else {
      el.innerHTML = `⏱ Phase 1: <strong>${formatEstShort(quickSec)}</strong> · Phase 2 (Hintergrund): <strong>${formatEstShort(deepSec)}</strong>.`;
    }
  }

  let latestEngineVersion = "2.2";
  let latestEngineChangelog = "";

  function _compareVer(a, b) {
    const pa = String(a || "").match(/\d+/g)?.map(Number) || [0];
    const pb = String(b || "").match(/\d+/g)?.map(Number) || [0];
    const len = Math.max(pa.length, pb.length);
    for (let i = 0; i < len; i++) {
      const va = pa[i] || 0;
      const vb = pb[i] || 0;
      if (va < vb) return -1;
      if (va > vb) return 1;
    }
    return 0;
  }

  function _mt(key, fallback) {
    const fn = window.DavidI18n?.t;
    if (typeof fn === "function") {
      const val = fn(key);
      if (val && val !== key) return val;
    }
    return fallback;
  }

  function updateAnalyzeGuardUI() {
    const banner = document.getElementById("analyzeGuardBanner");
    const titleEl = document.getElementById("analyzeGuardTitle");
    const descEl = document.getElementById("analyzeGuardDesc");
    const forceRow = document.getElementById("analyzeForceRow");
    const forceChk = document.getElementById("chkForceReanalyze");
    const startBtn = document.getElementById("btnStartAnalyze");
    if (!banner || !startBtn) return;

    const vid = ctx.getState()?.video;
    if (!vid) {
      banner.classList.add("hidden");
      return;
    }

    const wantB = analyzeModeSelected !== "quick" && stageBReadyFlag;
    const targetPid = document.getElementById("analyzeTargetPlayer")?.value;
    const reqScope = targetPid ? "target_players" : (wantB ? "full_index" : "quick");
    const scopeRank = { "": 0, quick: 1, target_players: 2, own_team: 3, full_index: 4 };
    const vidStatus = String(vid.analysis_status || "none").toLowerCase();
    const vidVer = String(vid.analysis_engine_version || "");
    const vidScope = String(vid.analysis_scope || "").toLowerCase();
    const mods = Array.isArray(vid.analyzed_modules) ? vid.analyzed_modules : [];

    let gStatus = "fresh";
    let gReason = "never_analyzed";
    if (vidStatus === "partial") {
      gStatus = "partial";
      gReason = "resume_checkpoint";
    } else if (vidStatus !== "none" || mods.length > 0) {
      if (!vidVer || _compareVer(vidVer, latestEngineVersion) < 0) {
        gStatus = "upgrade_available";
        gReason = "engine_upgraded";
      } else if (wantB && !mods.includes("stage_b")) {
        gStatus = "upgrade_available";
        gReason = "stage_missing";
      } else if (!wantB && !mods.includes("stage_a")) {
        gStatus = "upgrade_available";
        gReason = "stage_missing";
      } else if (wantB && (scopeRank[reqScope] || 0) > (scopeRank[vidScope] || 0)) {
        gStatus = "upgrade_available";
        gReason = "scope_expanded";
      } else {
        gStatus = "up_to_date";
        gReason = "already_current";
      }
    }

    if (gStatus === "up_to_date") {
      banner.className = "analyze-guard-banner is-current";
      if (titleEl) titleEl.textContent = `✅ ${_mt("analyze.guard_current_title", "Bereits mit aktueller Erkennung analysiert")} (v${vidVer || latestEngineVersion})`;
      if (descEl) descEl.textContent = _mt("analyze.guard_current_desc", "Keine Doppelarbeit nötig. Alle Marker und Spuren sind auf dem neuesten Stand.");
      forceRow?.classList.remove("hidden");
      const forced = Boolean(forceChk?.checked);
      startBtn.disabled = !forced;
      startBtn.textContent = forced
        ? `↻ ${_mt("analyze.btn_reanalyze", "Neu analysieren")}`
        : `✅ ${_mt("analyze.btn_up_to_date", "Bereits aktuell")}`;
    } else if (gStatus === "upgrade_available") {
      banner.className = "analyze-guard-banner is-upgrade";
      if (titleEl) {
        titleEl.textContent =
          gReason === "engine_upgraded"
            ? `✨ ${_mt("analyze.guard_upgrade_title", "Verbesserte Erkennung verfügbar")} (${vidVer ? `v${vidVer}` : "Alt"} → v${latestEngineVersion})`
            : `✨ ${_mt("analyze.guard_expand_title", "Zusätzliche Analyse-Stufe / größerer Umfang verfügbar")}`;
      }
      if (descEl) {
        descEl.textContent =
          gReason === "engine_upgraded" && latestEngineChangelog
            ? `${latestEngineChangelog} · ${_mt("analyze.guard_keeps_clips", "Manuelle Clips & Zeichnungen bleiben erhalten.")}`
            : _mt("analyze.guard_keeps_clips", "Manuelle Clips & Zeichnungen bleiben erhalten.");
      }
      forceRow?.classList.add("hidden");
      if (forceChk) forceChk.checked = false;
      startBtn.disabled = false;
      startBtn.textContent = `✨ ${_mt("analyze.btn_upgrade", "Aktualisieren")} (v${latestEngineVersion})`;
    } else {
      banner.classList.add("hidden");
      forceRow?.classList.add("hidden");
      if (forceChk) forceChk.checked = false;
      startBtn.disabled = false;
      startBtn.textContent = `⚡ ${_mt("analyze.btn_start", "Analyse starten")}`;
    }
  }

  function applyAnalyzeMode(mode) {
    let eff = mode || (stageBReadyFlag ? "two_phase" : "quick");
    if (!stageBReadyFlag && (eff === "two_phase" || eff === "deep")) {
      eff = "quick";
    }
    analyzeModeSelected = eff;
    const chkA = document.getElementById("chkStageA");
    const chkB = document.getElementById("chkStageB");
    if (chkA) chkA.checked = eff !== "deep";
    if (chkB) chkB.checked = eff !== "quick" && stageBReadyFlag;
    document.querySelectorAll("#analyzeModeCards .analyze-mode-card").forEach((card) => {
      const m = card.dataset.amode;
      card.classList.toggle("selected", m === eff);
      card.classList.toggle("disabled", !stageBReadyFlag && (m === "two_phase" || m === "deep"));
    });
    updateAnalyzeTimeEstimate();
    updateAnalyzeGuardUI();
  }

  async function openAnalyzeModal() {
    const st = ctx.getState();
    if (!st.video) {
      ctx.toast("Bitte lade zuerst ein Video.", "error");
      return;
    }
    try {
      const caps = await window.DavidAPI.getCapabilities();
      stageBReadyFlag = Boolean(caps.stage_b_ready);
      if (caps.engine_version) latestEngineVersion = String(caps.engine_version);
      if (caps.engine_changelog) latestEngineChangelog = String(caps.engine_changelog);
      const forceChkEl = document.getElementById("chkForceReanalyze");
      if (forceChkEl) forceChkEl.checked = false;
      const chkB = document.getElementById("chkStageB");
      const capText = document.getElementById("stageBCapabilityText");
      const installBar = document.getElementById("stageBInstallBar");
      const missingHint = document.getElementById("analyzeStageBMissingHint");
      if (caps.stage_b_ready) {
        if (chkB) chkB.disabled = false;
        if (installBar) installBar.classList.add("hidden");
        if (missingHint) missingHint.classList.add("hidden");
        if (capText) {
          capText.innerHTML = caps.ocr_ready
            ? `✅ Bereit auf CPU (YOLO + ByteTrack + OCR: <strong>${esc(caps.ocr_engine)}</strong>).`
            : `⚠ YOLO bereit, aber OCR fehlt noch (${esc((caps.missing_packages || []).join(", "))}).`;
        }
      } else {
        if (chkB) {
          chkB.checked = false;
          chkB.disabled = true;
        }
        if (installBar) installBar.classList.remove("hidden");
        if (missingHint) missingHint.classList.remove("hidden");
        if (capText) {
          capText.innerHTML = `⚠ Optionale Pakete noch nicht installiert (fehlend: ${esc((caps.missing_packages || []).join(", "))}).`;
        }
      }
      const aiCfg = getAiSettings();
      const fpsSlider = document.getElementById("sampleFpsSlider");
      const fpsVal = document.getElementById("sampleFpsVal");
      if (fpsSlider) fpsSlider.value = String(aiCfg.sample_fps);
      if (fpsVal) fpsVal.textContent = aiCfg.sample_fps.toFixed(1);
      const profRadio = document.querySelector(`#cpuProfileGrid input[name='cpuProfile'][value='${aiCfg.cpu_profile}']`);
      if (profRadio) profRadio.checked = true;
      const advBox = document.getElementById("analyzeAdvancedBox");
      if (advBox) advBox.open = false;

      const sel = document.getElementById("analyzeTargetPlayer");
      if (sel) {
        sel.innerHTML = `<option value="">— Alle Spieler des Kaders —</option>` +
          (st.players || []).map((p) => `<option value="${p.id}" ${st.focusPlayerId === p.id ? "selected" : ""}>#${esc(p.jersey_number)} ${esc(p.name)}</option>`).join("");
      }
      document.querySelectorAll("#cpuProfileGrid .cpu-profile-card").forEach((card) => {
        const radio = card.querySelector("input[name='cpuProfile']");
        card.classList.toggle("selected", Boolean(radio?.checked));
      });
      const prefMode = ["two_phase", "quick", "deep"].includes(aiCfg.mode) ? aiCfg.mode : "two_phase";
      applyAnalyzeMode(stageBReadyFlag ? prefMode : "quick");
      openModal("analyzeModal");
    } catch (err) {
      ctx.toast(err.message || "Analyse-Status konnte nicht geprüft werden.", "error");
    }
  }

  function pollAnalyzeJob(jobId, deepJobId = null) {
    clearInterval(analyzePollTimer);
    activeAnalyzeJobId = jobId;
    const box = document.getElementById("analyzeJobBox");
    const msg = document.getElementById("analyzeJobMsg");
    const eta = document.getElementById("analyzeJobEta");
    const pct = document.getElementById("analyzeJobPct");
    const fill = document.getElementById("analyzeJobFill");
    box.classList.remove("hidden");
    if (eta) eta.textContent = "";

    analyzePollTimer = setInterval(async () => {
      try {
        const job = await window.DavidAPI.getJob(jobId);
        msg.textContent = job.message || job.status;
        if (eta) eta.textContent = formatEta(job.eta_seconds);
        pct.textContent = `${Math.round(job.progress || 0)}%`;
        fill.style.width = `${job.progress || 0}%`;

        if (["completed", "failed", "cancelled"].includes(job.status)) {
          clearInterval(analyzePollTimer);
          activeAnalyzeJobId = null;
          if (eta) eta.textContent = "";
          document.getElementById("btnStartAnalyze").disabled = false;
          if (job.status === "completed") {
            if (job.type === "install_ai") {
              ctx.toast("Stufe B installiert & sofort einsatzbereit! 🎉", "success");
              const btnInst = document.getElementById("btnInstallStageB");
              if (btnInst) btnInst.disabled = false;
              await openAnalyzeModal();
              applyAnalyzeMode("two_phase");
            } else if (deepJobId && job.phase === "quick") {
              await ctx.onAnalysisComplete();
              closeModal("analyzeModal");
              ctx.onJobStarted?.();
              ctx.toast("⚡ Schnell-Analyse fertig – du kannst jetzt schon schneiden! 🔬 Tiefen-Analyse läuft im Hintergrund weiter.", "success");
            } else {
              ctx.toast("Auto-Analyse abgeschlossen!", "success");
              await ctx.onAnalysisComplete();
            }
          } else if (job.status === "failed") {
            const btnInst = document.getElementById("btnInstallStageB");
            if (btnInst) btnInst.disabled = false;
            ctx.toast(job.error || "Analyse fehlgeschlagen", "error");
          } else if (job.status === "cancelled") {
            const btnInst = document.getElementById("btnInstallStageB");
            if (btnInst) btnInst.disabled = false;
          }
        }
      } catch (_e) {
        clearInterval(analyzePollTimer);
        activeAnalyzeJobId = null;
        document.getElementById("btnStartAnalyze").disabled = false;
      }
    }, 800);
  }

  // ---------------- Learning Status Modal ----------------
  async function openLearningModal() {
    try {
      const st = ctx.getState();
      const summary = await window.DavidAPI.getLearningSummary(st.teamId || null);
      const box = document.getElementById("learningSummaryContent");
      if (!box) return;

      const ocrRows = (summary.ocr_rules || [])
        .map((r) => `<tr><td class="mono">${esc(r.raw_text)}</td><td class="mono"><strong>#${esc(r.corrected_number)}</strong></td><td>${r.count}×</td></tr>`)
        .join("") || `<tr><td colspan="3" class="muted">Noch keine OCR-Korrekturen gelernt. Bestätige oder korrigiere KI-Clips!</td></tr>`;

      const timingRows = (summary.timing_stats || [])
        .filter((t) => t.samples > 0)
        .slice(0, 10)
        .map((t) => `<tr><td>${esc(t.tag_key)}</td><td class="mono">-${t.avg_pre_roll.toFixed(1)}s</td><td class="mono">+${t.avg_post_roll.toFixed(1)}s</td><td>${t.samples}</td></tr>`)
        .join("") || `<tr><td colspan="4" class="muted">Noch keine Clip-Längen angepasst. Ziehe auf der Timeline die Clip-Ränder!</td></tr>`;

      const colorBadges = (summary.learned_team_colors || [])
        .map((tc) => {
          const fh = tc.learned_hsv?.field_hex;
          const gh = tc.learned_hsv?.goalkeeper_hex;
          return `<div class="row small"><strong>${esc(tc.team_name)}:</strong>
            <span>Feld ${fh ? `<i style="display:inline-block;width:12px;height:12px;background:${esc(fh)};border-radius:2px;vertical-align:middle"></i> ${esc(fh)}` : "Standard"}</span>
            <span>TW ${gh ? `<i style="display:inline-block;width:12px;height:12px;background:${esc(gh)};border-radius:2px;vertical-align:middle"></i> ${esc(gh)}` : "Standard"}</span>
          </div>`;
        })
        .join("");

      const learnedPlayRows = (summary.learned_plays || [])
        .slice(0, 10)
        .map((pl) => `<tr><td><strong>${esc(pl.name)}</strong>${pl.side === "opponent" ? ` <span class="play-opp-chip">Gegner${pl.opponent_name ? `: ${esc(pl.opponent_name)}` : ""}</span>` : ""}</td><td>${pl.setup_samples || 0} Setup / ${pl.full_samples || 0} Voll</td><td class="small muted">${esc(pl.auto_setup_cue || pl.setup_cue || "—")}</td></tr>`)
        .join("") || `<tr><td colspan="3" class="muted">Noch keine Spielzug-Muster gelernt. Weise Clips im Editor einem Spielzug zu!</td></tr>`;

      box.innerHTML = `
        <div class="stat-grid" style="grid-template-columns:repeat(5,1fr)">
          <div class="stat-box"><div class="stat-val">${summary.maturity_score}%</div><div class="stat-lbl">Lernfortschritt</div></div>
          <div class="stat-box"><div class="stat-val">${summary.ocr_rule_count}</div><div class="stat-lbl">OCR-Regeln</div></div>
          <div class="stat-box"><div class="stat-val">${summary.learned_timing_count}</div><div class="stat-lbl">Lern-Timings</div></div>
          <div class="stat-box"><div class="stat-val">${summary.training_sample_count}</div><div class="stat-lbl">Bild-Samples</div></div>
          <div class="stat-box"><div class="stat-val">${summary.play_signature_count || 0}</div><div class="stat-lbl">Spielzug-Muster</div></div>
        </div>
        <div>
          <div class="small muted" style="margin-bottom:4px">Gelernte Teamfarben</div>
          ${colorBadges || '<div class="small muted">—</div>'}
        </div>
        <div>
          <div class="small muted" style="margin-bottom:4px">Gelernte Spielzug- &amp; Vorbereitungs-Muster (ohne KI • Korrekturen: ${summary.play_confusion_count || 0})</div>
          <table class="data-table"><thead><tr><th>Spielzug</th><th>Muster</th><th>Erkanntes Merkmal</th></tr></thead><tbody>${learnedPlayRows}</tbody></table>
        </div>
        <div>
          <div class="small muted" style="margin-bottom:4px">Gelernte OCR-Korrekturen (Trikotnummern)</div>
          <table class="data-table"><thead><tr><th>OCR gelesen</th><th>Gelernte Nr.</th><th>Bestätigt</th></tr></thead><tbody>${ocrRows}</tbody></table>
        </div>
        <div>
          <div class="small muted" style="margin-bottom:4px">Angelernte Vor-/Nachlaufzeiten je Tag (EMA)</div>
          <table class="data-table"><thead><tr><th>Tag</th><th>Vorlauf</th><th>Nachlauf</th><th>Beispiele</th></tr></thead><tbody>${timingRows}</tbody></table>
        </div>
      `;
      openModal("learningModal");
    } catch (err) {
      ctx.toast(err.message || "Lern-Status konnte nicht geladen werden.", "error");
    }
  }

  function updateExportSummaryLine() {
    const sumEl = document.getElementById("exportSummaryLine");
    if (!sumEl) return;
    const h = document.getElementById("exportMaxHeight")?.value || "720";
    const parts = [`${h}p`];
    if (document.getElementById("expHud")?.checked) parts.push("Info-Balken");
    if (document.getElementById("expDrawings")?.checked) parts.push("Zeichnungen");
    if (document.getElementById("expFreeze")?.checked) parts.push("Freeze");
    if (document.getElementById("expApplyCrop")?.checked) parts.push("Crop");
    sumEl.textContent = `Standard: ${parts.join(" · ")}`;
  }

  // ---------------- Export Modal ----------------
  function openExportModal() {
    const st = ctx.getState();
    if (!st.video) {
      ctx.toast("Kein Video geladen.", "error");
      return;
    }
    const s = st.settings || window.DavidSettings?.getCachedSettings?.() || {};
    const expCfg = s?.export || {};
    const mh = document.getElementById("exportMaxHeight");
    if (mh) mh.value = String(expCfg.max_height === 1080 ? 1080 : 720);
    const hud = document.getElementById("expHud");
    if (hud) hud.checked = expCfg.include_hud !== undefined ? Boolean(expCfg.include_hud) : true;
    const drw = document.getElementById("expDrawings");
    if (drw) drw.checked = expCfg.include_drawings !== undefined ? Boolean(expCfg.include_drawings) : true;
    const frz = document.getElementById("expFreeze");
    if (frz) frz.checked = expCfg.include_freeze !== undefined ? Boolean(expCfg.include_freeze) : true;
    const crp = document.getElementById("expApplyCrop");
    const cropPref = expCfg.apply_clip_crop ?? expCfg.apply_crop;
    if (crp) crp.checked = cropPref !== undefined ? Boolean(cropPref) : true;
    const advBox = document.getElementById("exportAdvancedBox");
    if (advBox) advBox.open = false;
    updateExportSummaryLine();

    const filtered = ctx.getFilteredClips();
    document.getElementById("expFilteredCount").textContent = String(filtered.length);
    document.getElementById("expAllCount").textContent = String((st.clips || []).length);
    document.getElementById("exportResultBox").classList.add("hidden");
    document.getElementById("exportJobBox").classList.add("hidden");
    document.getElementById("btnStartExport").disabled = false;
    openModal("exportModal");
  }

  function pollExportJob(jobId) {
    clearInterval(exportPollTimer);
    const box = document.getElementById("exportJobBox");
    const msg = document.getElementById("exportJobMsg");
    const pct = document.getElementById("exportJobPct");
    const fill = document.getElementById("exportJobFill");
    const resBox = document.getElementById("exportResultBox");
    box.classList.remove("hidden");
    resBox.classList.add("hidden");

    exportPollTimer = setInterval(async () => {
      try {
        const job = await window.DavidAPI.getJob(jobId);
        msg.textContent = job.message || job.status;
        pct.textContent = `${Math.round(job.progress || 0)}%`;
        fill.style.width = `${job.progress || 0}%`;

        if (["completed", "failed", "cancelled"].includes(job.status)) {
          clearInterval(exportPollTimer);
          document.getElementById("btnStartExport").disabled = false;
          if (job.status === "completed" && job.result) {
            const mb = (job.result.size_bytes / (1024 * 1024)).toFixed(1);
            resBox.innerHTML = `<a href="${esc(job.result.download_url)}" class="primary sm" style="text-decoration:none;padding:7px 14px;border-radius:6px;background:var(--green);color:#052e16;font-weight:700">⬇ Herunterladen: ${esc(job.result.filename)} (${mb} MB)</a>`;
            resBox.classList.remove("hidden");
            ctx.toast("Export fertig!", "success");
          } else if (job.status === "failed") {
            ctx.toast(job.error || "Export fehlgeschlagen", "error");
          }
        }
      } catch (_e) {
        clearInterval(exportPollTimer);
        document.getElementById("btnStartExport").disabled = false;
      }
    }, 800);
  }

  function init(options) {
    ctx = { ...ctx, ...options };

    // Generic close buttons & backdrop click
    document.querySelectorAll("[data-close]").forEach((btn) => {
      btn.addEventListener("click", () => closeModal(btn.dataset.close));
    });
    [
      "teamModal",
      "analyzeModal",
      "learningModal",
      "exportModal",
      "helpModal",
      "imprintModal",
      "unknownPlayerModal",
      "quickPlayerModal",
      "lineupModal",
      "membershipsModal",
      "settingsModal",
    ].forEach((id) => {
      document.getElementById(id)?.addEventListener("click", (ev) => {
        if (ev.target.id === id) closeModal(id);
      });
    });

    // Unknown Players Turbo Modal controls & Lightbox
    document.getElementById("btnUnknownModeTurbo")?.addEventListener("click", () => {
      if (unknownViewMode === "turbo") return;
      unknownViewMode = "turbo";
      renderUnknownPlayersModal();
    });
    document.getElementById("btnUnknownModeList")?.addEventListener("click", () => {
      if (unknownViewMode === "list") return;
      unknownViewMode = "list";
      renderUnknownPlayersModal();
    });
    document.getElementById("btnBulkIgnoreSingles")?.addEventListener("click", () => {
      handleBulkResolveUnknown("ignore_single_hits", "1×-Ausreißer");
    });
    document.getElementById("btnBulkIgnoreOpponents")?.addEventListener("click", () => {
      handleBulkResolveUnknown("ignore_likely_opponents", "Gegner-Farben");
    });
    document.getElementById("btnCloseGifZoom")?.addEventListener("click", () => closeGifZoom());
    document.getElementById("unknownGifZoomModal")?.addEventListener("click", (ev) => {
      if (ev.target.id === "unknownGifZoomModal") closeGifZoom();
    });

    // Keyboard Turbo Shortcuts (capture phase so Esc closes lightbox before modal)
    window.addEventListener("keydown", (ev) => {
      const zoomModal = document.getElementById("unknownGifZoomModal");
      if (zoomModal && !zoomModal.classList.contains("hidden")) {
        if (ev.key === "Escape") {
          ev.preventDefault();
          ev.stopPropagation();
          ev.stopImmediatePropagation();
          closeGifZoom();
        }
        return;
      }

      const modal = document.getElementById("unknownPlayerModal");
      if (!modal || modal.classList.contains("hidden")) return;

      const tag = ev.target?.tagName || "";
      if (tag === "INPUT" || tag === "SELECT" || tag === "TEXTAREA") return;
      if (ev.ctrlKey || ev.metaKey || ev.altKey) return;
      if (unknownViewMode !== "turbo" || unknownCandidatesState.length === 0) return;

      const cur = unknownCandidatesState[unknownCurrentIndex];
      if (!cur) return;

      if (ev.key === "1" || ev.key === "2" || ev.key === "3") {
        const idx = Number(ev.key) - 1;
        const sugg = getCandidateSuggestions(cur)[idx];
        if (sugg && sugg.player_id) {
          ev.preventDefault();
          ev.stopPropagation();
          resolveUnknownCandidate(cur.id, { action: "assign_existing", player_id: sugg.player_id });
        }
      } else if (ev.key === "g" || ev.key === "G" || ev.key === "Delete") {
        ev.preventDefault();
        ev.stopPropagation();
        resolveUnknownCandidate(cur.id, { action: "ignore" });
      } else if (ev.key === "s" || ev.key === "S" || ev.key === "ArrowRight") {
        ev.preventDefault();
        ev.stopPropagation();
        stepUnknownIndex(1);
      } else if (ev.key === "ArrowLeft") {
        ev.preventDefault();
        ev.stopPropagation();
        stepUnknownIndex(-1);
      } else if (ev.key === "v" || ev.key === "V") {
        ev.preventDefault();
        ev.stopPropagation();
        seekToUnknownCandidate(cur);
      }
    }, true);

    // Team Manager tabs
    document.getElementById("tabTeams")?.addEventListener("click", () => switchTeamTab("teams"));
    document.getElementById("tabPlayers")?.addEventListener("click", () => switchTeamTab("players"));
    document.getElementById("tabPlays")?.addEventListener("click", () => switchTeamTab("plays"));
    document.getElementById("tabClubArchive")?.addEventListener("click", () => switchTeamTab("archive"));
    document.getElementById("manageTeamSelectPlayers")?.addEventListener("change", (e) => {
      manageTeamId = Number(e.target.value);
      editingPlayerId = null;
      refreshTeamManager();
    });
    document.getElementById("manageTeamSelectPlays")?.addEventListener("change", (e) => {
      manageTeamId = Number(e.target.value);
      editingPlayId = null;
      refreshTeamManager();
    });
    document.getElementById("btnPlaySideOwn")?.addEventListener("click", () => {
      playSideFilter = "own";
      editingPlayId = null;
      refreshTeamManager();
    });
    document.getElementById("btnPlaySideOpponent")?.addEventListener("click", () => {
      playSideFilter = "opponent";
      editingPlayId = null;
      const oppInput = document.getElementById("playOpponentInput");
      const curOpp = String(ctx.getState?.()?.video?.opponent || "").trim();
      if (oppInput && !oppInput.value && curOpp) oppInput.value = curOpp;
      refreshTeamManager();
    });
    document.getElementById("chkFilterOnlyOpponent")?.addEventListener("change", () => refreshTeamManager());
    document.getElementById("playOpponentInput")?.addEventListener("input", () => {
      if (document.getElementById("chkFilterOnlyOpponent")?.checked) refreshTeamManager();
    });

    document.getElementById("btnAddTeam")?.addEventListener("click", async () => {
      const btn = document.getElementById("btnAddTeam");
      const club = document.getElementById("newTeamClub")?.value.trim() || "";
      const rawName = document.getElementById("newTeamName").value.trim();
      const name = rawName || club;
      if (!name) {
        ctx.toast("Bitte einen Verein oder Teamnamen eingeben.", "error");
        return;
      }
      btn.disabled = true;
      try {
        await window.DavidAPI.createTeam({
          name,
          club,
          primary_color: document.getElementById("newTeamColor").value,
          gk_color: document.getElementById("newTeamGkColor").value,
        });
        document.getElementById("newTeamName").value = "";
        if (document.getElementById("newTeamClub")) document.getElementById("newTeamClub").value = "";
        await refreshTeamManager();
        await ctx.onTeamsChanged();
        ctx.toast(`Team "${club ? `${club} – ${name}` : name}" gespeichert.`, "success");
      } catch (err) {
        ctx.toast(err.message || "Team konnte nicht erstellt werden.", "error");
      } finally {
        btn.disabled = false;
      }
    });

    document.getElementById("btnAddPlayer")?.addEventListener("click", async () => {
      if (!manageTeamId) return;
      const btn = document.getElementById("btnAddPlayer");
      const num = parseInt(document.getElementById("newPlayerNum").value, 10);
      const name = document.getElementById("newPlayerName").value.trim();
      if (!name || Number.isNaN(num)) {
        ctx.toast("Bitte Trikotnummer und Namen eingeben.", "error");
        return;
      }
      btn.disabled = true;
      try {
        await window.DavidAPI.createPlayer(manageTeamId, {
          jersey_number: num,
          name,
          position: document.getElementById("newPlayerPos").value,
          handedness: document.getElementById("newPlayerHand").value,
        });
        document.getElementById("newPlayerNum").value = "";
        document.getElementById("newPlayerName").value = "";
        await refreshTeamManager();
        await ctx.onTeamsChanged();
        ctx.toast(`Spieler #${num} ${name} angelegt.`, "success");
      } catch (err) {
        ctx.toast(err.message || "Spieler konnte nicht angelegt werden.", "error");
      } finally {
        btn.disabled = false;
      }
    });

    // Bulk player add
    document.getElementById("btnToggleBulkPlayers")?.addEventListener("click", () => {
      document.getElementById("bulkPlayersBox")?.classList.toggle("hidden");
    });
    document.getElementById("btnBulkAddPlayers")?.addEventListener("click", async () => {
      if (!manageTeamId) {
        ctx.toast("Bitte zuerst ein Team auswählen.", "error");
        return;
      }
      const btn = document.getElementById("btnBulkAddPlayers");
      const raw = document.getElementById("bulkPlayersTextarea")?.value || "";
      const { players, invalidLines } = parseBulkPlayersText(raw);
      if (players.length === 0) {
        ctx.toast("Keine gültigen Zeilen gefunden. Format: Nr, Name, Position, Wurfhand", "error");
        return;
      }
      btn.disabled = true;
      try {
        const res = await window.DavidAPI.bulkCreatePlayers(manageTeamId, {
          players,
          skip_duplicates: Boolean(document.getElementById("bulkSkipDuplicates")?.checked),
        });
        document.getElementById("bulkPlayersTextarea").value = "";
        document.getElementById("bulkPlayersBox")?.classList.add("hidden");
        await refreshTeamManager();
        await ctx.onTeamsChanged();
        const extra = [
          res.skipped_count ? `${res.skipped_count} übersprungen` : "",
          invalidLines.length ? `${invalidLines.length} ungültige Zeilen` : "",
          res.errors?.length ? `${res.errors.length} Fehler` : "",
        ].filter(Boolean).join(", ");
        ctx.toast(`${res.created_count || 0} Spieler gespeichert${extra ? ` (${extra})` : ""}.`, "success");
      } catch (err) {
        ctx.toast(err.message || "Mehrfachanlage fehlgeschlagen.", "error");
      } finally {
        btn.disabled = false;
      }
    });

    document.getElementById("btnAddPlay")?.addEventListener("click", async () => {
      if (!manageTeamId) return;
      const btn = document.getElementById("btnAddPlay");
      const name = document.getElementById("newPlayName").value.trim();
      if (!name) {
        ctx.toast("Bitte einen Spielzugnamen eingeben.", "error");
        return;
      }
      const side = playSideFilter === "opponent" ? "opponent" : "own";
      const opponent_name = side === "opponent"
        ? (document.getElementById("playOpponentInput")?.value.trim() || "")
        : "";
      const setup_cue = document.getElementById("newPlaySetupCue")?.value.trim() || "";
      const description = document.getElementById("newPlayDesc")?.value.trim() || "";
      btn.disabled = true;
      try {
        await window.DavidAPI.createPlay(manageTeamId, {
          name,
          category: document.getElementById("newPlayCat").value,
          defense_type: document.getElementById("newPlayDef").value,
          side,
          opponent_name,
          setup_cue,
          description,
        });
        document.getElementById("newPlayName").value = "";
        if (document.getElementById("newPlaySetupCue")) document.getElementById("newPlaySetupCue").value = "";
        if (document.getElementById("newPlayDesc")) document.getElementById("newPlayDesc").value = "";
        await refreshTeamManager();
        await ctx.onTeamsChanged();
        ctx.toast(`${side === "opponent" ? "Gegner-Spielzug" : "Spielzug"} "${name}" angelegt.`, "success");
      } catch (err) {
        ctx.toast(err.message || "Spielzug konnte nicht angelegt werden.", "error");
      } finally {
        btn.disabled = false;
      }
    });

    // Enter key shortcuts inside add forms
    ["newTeamName"].forEach((id) => {
      document.getElementById(id)?.addEventListener("keydown", (ev) => {
        if (ev.key === "Enter") { ev.preventDefault(); document.getElementById("btnAddTeam")?.click(); }
      });
    });
    ["newPlayerNum", "newPlayerName"].forEach((id) => {
      document.getElementById(id)?.addEventListener("keydown", (ev) => {
        if (ev.key === "Enter") { ev.preventDefault(); document.getElementById("btnAddPlayer")?.click(); }
      });
    });
    ["newPlayName", "newPlaySetupCue", "newPlayDesc"].forEach((id) => {
      document.getElementById(id)?.addEventListener("keydown", (ev) => {
        if (ev.key === "Enter") { ev.preventDefault(); document.getElementById("btnAddPlay")?.click(); }
      });
    });
    ["qpNum", "qpName", "qpNotes"].forEach((id) => {
      document.getElementById(id)?.addEventListener("keydown", (ev) => {
        if (ev.key === "Enter") { ev.preventDefault(); document.getElementById("btnSaveQuickPlayer")?.click(); }
      });
    });

    // Quick add player modal submit
    document.getElementById("btnSaveQuickPlayer")?.addEventListener("click", async () => {
      const st = ctx.getState();
      if (!st.teamId) return;
      const btn = document.getElementById("btnSaveQuickPlayer");
      const num = parseInt(document.getElementById("qpNum").value, 10);
      const name = document.getElementById("qpName").value.trim();
      if (!name || Number.isNaN(num)) {
        ctx.toast("Bitte Trikotnummer und Namen eingeben.", "error");
        return;
      }
      btn.disabled = true;
      try {
        const created = await window.DavidAPI.createPlayer(st.teamId, {
          jersey_number: num,
          name,
          position: document.getElementById("qpPos").value,
          handedness: document.getElementById("qpHand").value,
          notes: document.getElementById("qpNotes").value.trim(),
        });
        closeModal("quickPlayerModal");
        await ctx.onQuickPlayerCreated(created);
        ctx.toast(`Spieler #${created.jersey_number} ${created.name} gespeichert & ausgewählt!`, "success");
      } catch (err) {
        ctx.toast(err.message || "Spieler konnte nicht angelegt werden.", "error");
      } finally {
        btn.disabled = false;
      }
    });

    // Memberships modal handlers
    document.getElementById("btnAddMembership")?.addEventListener("click", async () => {
      if (!membershipsPlayer) return;
      const teamId = Number(document.getElementById("memTeamSelect")?.value || 0);
      const num = parseInt(document.getElementById("memJerseyNum")?.value, 10);
      const position = document.getElementById("memPosition")?.value || "RM";
      const role_label = document.getElementById("memRoleLabel")?.value.trim() || "";
      if (!teamId || Number.isNaN(num)) {
        ctx.toast("Bitte Team und Trikotnummer angeben.", "error");
        return;
      }
      const btn = document.getElementById("btnAddMembership");
      btn.disabled = true;
      try {
        await window.DavidAPI.addPlayerMembership(membershipsPlayer.id, {
          team_id: teamId,
          jersey_number: num,
          position,
          role_label,
        });
        document.getElementById("memJerseyNum").value = "";
        document.getElementById("memRoleLabel").value = "";
        await refreshMembershipsList();
        await refreshTeamManager();
        await ctx.onTeamsChanged();
        ctx.toast(`${membershipsPlayer.name} mit #${num} zugeordnet!`, "success");
      } catch (err) {
        ctx.toast(err.message || "Team-Zuordnung fehlgeschlagen.", "error");
      } finally {
        btn.disabled = false;
      }
    });

    // Lineup modal handlers
    document.getElementById("btnLineupAddGuest")?.addEventListener("click", () => {
      const sel = document.getElementById("lineupAddGuestSelect");
      const pid = Number(sel?.value || 0);
      if (!pid) {
        ctx.toast("Bitte zuerst einen Gastspieler auswählen.", "error");
        return;
      }
      const p = lineupAllPlayers.find((x) => x.id === pid);
      if (!p) return;
      const customNumRaw = document.getElementById("lineupAddGuestNum")?.value;
      const customNum = customNumRaw !== "" ? parseInt(customNumRaw, 10) : p.jersey_number;
      lineupDraft.push({
        player_id: p.id,
        name: p.name,
        position: p.position,
        team_id: p.team_id,
        team_name: p.primary_team_name || "",
        is_guest: true,
        default_jersey_number: p.jersey_number,
        jersey_number: Number.isNaN(customNum) ? p.jersey_number : customNum,
        played: true,
        notes: "Gastspieler",
      });
      if (document.getElementById("lineupAddGuestNum")) {
        document.getElementById("lineupAddGuestNum").value = "";
      }
      renderLineupTable();
    });

    document.getElementById("btnSaveLineup")?.addEventListener("click", async () => {
      const st = ctx.getState();
      if (!st.video) return;
      const invalid = lineupDraft.find((e) => e.played && (e.jersey_number === "" || Number.isNaN(Number(e.jersey_number))));
      if (invalid) {
        ctx.toast(`Bitte eine gültige Trikotnummer für ${invalid.name} eingeben.`, "error");
        return;
      }
      const btn = document.getElementById("btnSaveLineup");
      btn.disabled = true;
      try {
        const res = await window.DavidAPI.saveVideoLineup(st.video.id, {
          entries: lineupDraft.map((e) => ({
            player_id: e.player_id,
            jersey_number: Number(e.jersey_number),
            played: Boolean(e.played),
            notes: e.notes || "",
          })),
        });
        await ctx.onLineupChanged(res);
        if (Array.isArray(res.duplicate_numbers) && res.duplicate_numbers.length > 0) {
          const warn = res.duplicate_numbers.map((d) => `#${d.jersey_number}`).join(", ");
          ctx.toast(`Gespeichert – Hinweis: doppelte Nummern (${warn}).`, "error");
        } else {
          ctx.toast("Spieltags-Aufstellung & Nummern gespeichert!", "success");
          closeModal("lineupModal");
        }
      } catch (err) {
        ctx.toast(err.message || "Aufstellung konnte nicht gespeichert werden.", "error");
      } finally {
        btn.disabled = false;
      }
    });

    // CPU Profile selector cards
    document.querySelectorAll("#cpuProfileGrid input[name='cpuProfile']").forEach((radio) => {
      radio.addEventListener("change", () => {
        document.querySelectorAll("#cpuProfileGrid .cpu-profile-card").forEach((card) => {
          card.classList.toggle("selected", Boolean(card.querySelector("input[name='cpuProfile']")?.checked));
        });
        updateAnalyzeTimeEstimate();
      });
    });

    // 3-mode analysis selector cards
    document.querySelectorAll("#analyzeModeCards .analyze-mode-card").forEach((card) => {
      card.addEventListener("click", () => {
        const mode = card.dataset.amode;
        if (!stageBReadyFlag && (mode === "two_phase" || mode === "deep")) {
          ctx.toast("Installiere zuerst einmalig Stufe B, um die Tiefen-Analyse zu nutzen.", "error");
          return;
        }
        applyAnalyzeMode(mode);
      });
    });

    document.getElementById("btnAnalyzeCustomize")?.addEventListener("click", () => {
      const box = document.getElementById("analyzeAdvancedBox");
      if (box) box.open = !box.open;
    });
    document.getElementById("btnExportCustomize")?.addEventListener("click", () => {
      const box = document.getElementById("exportAdvancedBox");
      if (box) box.open = !box.open;
    });
    ["exportMaxHeight", "expHud", "expDrawings", "expFreeze", "expApplyCrop"].forEach((id) => {
      document.getElementById(id)?.addEventListener("change", updateExportSummaryLine);
    });

    // Analyze controls
    document.getElementById("btnRecheckStageB")?.addEventListener("click", async () => {
      await openAnalyzeModal();
      ctx.toast("Stufe-B-Status aktualisiert.");
    });
    document.getElementById("btnInstallStageB")?.addEventListener("click", async () => {
      const btn = document.getElementById("btnInstallStageB");
      if (btn) btn.disabled = true;
      try {
        const res = await window.DavidAPI.installStageB();
        if (res.already_ready) {
          ctx.toast("Stufe B ist bereits komplett installiert!", "success");
          await openAnalyzeModal();
          if (btn) btn.disabled = false;
          return;
        }
        ctx.onJobStarted?.();
        ctx.toast("Installation gestartet (läuft im Hintergrund, ca. 3–5 Min.)…", "success");
        pollAnalyzeJob(res.job_id);
      } catch (err) {
        if (btn) btn.disabled = false;
        ctx.toast(err.message || "Installation konnte nicht gestartet werden.", "error");
      }
    });
    document.getElementById("sampleFpsSlider")?.addEventListener("input", (e) => {
      document.getElementById("sampleFpsVal").textContent = Number(e.target.value).toFixed(1);
      updateAnalyzeTimeEstimate();
    });
    document.getElementById("btnStartAnalyze")?.addEventListener("click", async () => {
      const st = ctx.getState();
      if (!st.video) return;
      const stageA = document.getElementById("chkStageA").checked;
      const stageB = document.getElementById("chkStageB").checked;
      if (!stageA && !stageB) {
        ctx.toast("Bitte wähle einen Analyse-Modus aus.", "error");
        return;
      }
      const cpuProfile = document.querySelector("input[name='cpuProfile']:checked")?.value || "balanced";
      const btn = document.getElementById("btnStartAnalyze");
      btn.disabled = true;
      try {
        const forceReanalyze = Boolean(document.getElementById("chkForceReanalyze")?.checked);
        const res = await window.DavidAPI.startAnalyze(st.video.id, {
          stage_a: stageA,
          stage_b: stageB,
          two_phase: Boolean(stageA && stageB),
          quick_stage_a: true,
          cpu_profile: cpuProfile,
          sample_fps: Number(document.getElementById("sampleFpsSlider").value || 2.0),
          target_player_id: document.getElementById("analyzeTargetPlayer").value
            ? Number(document.getElementById("analyzeTargetPlayer").value)
            : null,
          create_clips: true,
          force_reanalyze: forceReanalyze,
        });
        if (res && res.skipped_up_to_date) {
          btn.disabled = false;
          updateAnalyzeGuardUI();
          ctx.toast(res.message || _mt("analyze.guard_current_title", "Bereits mit aktueller Erkennung analysiert."), "success");
          return;
        }
        ctx.onJobStarted?.();
        pollAnalyzeJob(res.quick_job_id || res.job_id, res.two_phase ? res.deep_job_id : null);
      } catch (err) {
        btn.disabled = false;
        ctx.toast(err.message || "Analyse konnte nicht gestartet werden.", "error");
      }
    });
    document.getElementById("chkForceReanalyze")?.addEventListener("change", () => {
      updateAnalyzeGuardUI();
    });
    document.getElementById("analyzeTargetPlayer")?.addEventListener("change", () => {
      updateAnalyzeGuardUI();
    });
    document.getElementById("btnCancelAnalyze")?.addEventListener("click", async () => {
      if (activeAnalyzeJobId) {
        try {
          await window.DavidAPI.cancelJob(activeAnalyzeJobId);
        } catch (err) {
          ctx.toast(err.message || "Abbruch fehlgeschlagen.", "error");
        }
      }
    });

    // Note: destructive learning reset now lives in ⚙ Einstellungen → System & Wartung

    // Export
    document.getElementById("btnStartExport")?.addEventListener("click", async () => {
      const st = ctx.getState();
      if (!st.video) return;
      const scope = document.querySelector("input[name='exportScope']:checked")?.value || "filtered";
      const mode = document.querySelector("input[name='exportMode']:checked")?.value || "highlight_reel";
      let targetClips = [];
      if (scope === "filtered") targetClips = ctx.getFilteredClips();
      else if (scope === "all") targetClips = st.clips || [];
      else if (scope === "selected" && st.selectedClipId) {
        targetClips = (st.clips || []).filter((c) => c.id === st.selectedClipId);
      }
      if (targetClips.length === 0) {
        ctx.toast("Keine Clips in der gewählten Auswahl.", "error");
        return;
      }
      const btn = document.getElementById("btnStartExport");
      btn.disabled = true;
      try {
        const res = await window.DavidAPI.startExport(st.video.id, {
          clip_ids: targetClips.map((c) => c.id),
          mode,
          include_hud: document.getElementById("expHud").checked,
          include_drawings: document.getElementById("expDrawings").checked,
          include_freeze: document.getElementById("expFreeze").checked,
          apply_clip_crop: Boolean(document.getElementById("expApplyCrop")?.checked),
          max_height: Number(document.getElementById("exportMaxHeight").value || 720),
        });
        ctx.onJobStarted?.();
        pollExportJob(res.job_id);
      } catch (err) {
        btn.disabled = false;
        ctx.toast(err.message || "Export konnte nicht gestartet werden.", "error");
      }
    });
  }

  return {
    init,
    openTeamManager,
    openLineupModal,
    openMembershipsModal,
    openQuickPlayerModal,
    openUnknownPlayersModal,
    openAnalyzeModal,
    openLearningModal,
    openExportModal,
    openModal,
    closeModal,
    resetPolls,
    formatEta,
  };
})();
