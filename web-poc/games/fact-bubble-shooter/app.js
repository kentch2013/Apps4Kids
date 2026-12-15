(function (root, factory) {
  const api = factory(
    root && root.Apps4KidsHexBubbleEngine,
    root && root.Apps4KidsFactFamilyRules,
    root && root.Apps4KidsCritters
  );
  if (typeof module === "object" && module.exports) {
    module.exports = api;
  }
  if (root) {
    root.Apps4KidsFactBubbleApp = api;
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function (
  globalHexEngine,
  globalRulesMod,
  globalCrittersMod
) {
  "use strict";

  const id = "fact-bubble-shooter";
  const VOICE_GRAMMAR = Object.freeze(["left", "right", "shoot", "fire", "[unk]"]);
  const AIM_PARTIAL_DEBOUNCE_MS = 320;
  const FINAL_DEDUPE_MS = 650;
  const SHOOT_MIN_CONFIDENCE = 0.78;
  const AIM_MIN_CONFIDENCE = 0.55;
  const FLIGHT_ANIM_MS = 360;
  const FLIGHT_LOCK_MS = 450;
  const POP_ANIM_MS = 450;
  const EQUATION_BANNER_MS = 1600;
  const CANNON_MUZZLE_OFFSET_PX = 22;
  const CELL_PX = 44;
  const BOARD_PAD_X = 16;
  const BOARD_PAD_Y = 12;
  const LAUNCHER_EXTRA_Y = 58;
  const DEFAULT_MASCOT_SPECIES = "frog";
  const DEFAULT_CRITTER_PREFIX = "../assets/visuals/critters/";
  const CHEERING_CRITTERS = Object.freeze(["frog", "bunny", "panda"]);
  const BEST_SCORE_STORAGE_KEY = "apps4kids_fact_bubble_best_v1";
  const FALLBACK_DIR_ALIASES = Object.freeze({
    left: "left",
    lef: "left",
    leff: "left",
    laft: "left",
    right: "right",
    rite: "right",
    write: "right",
    wright: "right",
    ryte: "right",
    ryt: "right",
  });

  function formatEquationBanner(matchGroups) {
    if (!Array.isArray(matchGroups) || matchGroups.length === 0) return "";
    const seen = new Set();
    const out = [];
    for (let i = 0; i < matchGroups.length; i += 1) {
      const g = matchGroups[i];
      const eq = g && typeof g.equation === "string" ? g.equation.trim() : "";
      if (eq && !seen.has(eq)) {
        seen.add(eq);
        out.push(eq);
      }
    }
    return out.join(" \u00b7 ");
  }

  function readStoredBestScore(mode) {
    try {
      if (typeof localStorage === "undefined") return 0;
      const raw = localStorage.getItem(BEST_SCORE_STORAGE_KEY);
      const parsed = raw ? JSON.parse(raw) : {};
      const val = Number(parsed && parsed[mode]);
      return Number.isFinite(val) && val > 0 ? val : 0;
    } catch (_err) {
      return 0;
    }
  }

  function writeStoredBestScore(mode, score) {
    try {
      if (typeof localStorage === "undefined") return;
      const raw = localStorage.getItem(BEST_SCORE_STORAGE_KEY);
      const parsed = raw ? JSON.parse(raw) : {};
      const prev = Number(parsed && parsed[mode]) || 0;
      if (score > prev) {
        parsed[mode] = score;
        localStorage.setItem(BEST_SCORE_STORAGE_KEY, JSON.stringify(parsed));
      }
    } catch (_err) {
      // Ignore storage failures in private/offline contexts
    }
  }

  function buildRoundSummary(st, previousBestScore) {
    const mode = st && st.mode === "endless" ? "endless" : "clear";
    const status = st && st.status === "won" ? "won" : "lost";
    const families = Number(st && st.familiesPopped) || 0;
    const score = Number(st && st.score) || 0;
    const prevBest = Number(previousBestScore) || 0;
    const bestScore = Math.max(prevBest, score);
    if (mode === "clear" && status === "won") {
      return {
        mode: mode,
        status: status,
        headline: "Board Cleared!",
        detail:
          families +
          (families === 1 ? " fact family popped" : " fact families popped") +
          " \u00b7 Score " +
          score +
          " \u00b7 Best " +
          bestScore,
        familiesPopped: families,
        score: score,
        bestScore: bestScore,
        cheeringCritters: CHEERING_CRITTERS.slice(),
      };
    }
    return {
      mode: mode,
      status: status,
      headline: mode === "endless" ? "Great Math Run!" : "Nice Try!",
      detail:
        "Families Popped: " +
        families +
        " \u00b7 Score: " +
        score +
        " \u00b7 Best: " +
        bestScore,
      familiesPopped: families,
      score: score,
      bestScore: bestScore,
      cheeringCritters: CHEERING_CRITTERS.slice(),
    };
  }

  function normalizeText(raw) {
    return String(raw || "")
      .toLowerCase()
      .replace(/[^a-z\s]/g, " ")
      .replace(/\s+/g, " ")
      .trim();
  }

  function resolveDirectionalVoiceMod(overrideMod) {
    if (overrideMod && typeof overrideMod.normalizeDirectionToken === "function") {
      return overrideMod;
    }
    if (
      typeof globalThis !== "undefined" &&
      globalThis.Apps4KidsDirectionalVoice &&
      typeof globalThis.Apps4KidsDirectionalVoice.normalizeDirectionToken === "function"
    ) {
      return globalThis.Apps4KidsDirectionalVoice;
    }
    if (typeof require === "function") {
      try {
        const loaded = require("../../shared/directional-voice.js");
        if (loaded && typeof loaded.normalizeDirectionToken === "function") {
          return loaded;
        }
      } catch (_err) {
        // Ignore when bundled in browser without CommonJS require
      }
    }
    return null;
  }

  function classifyCommandToken(tok, dirMod) {
    if (!tok || tok === "unk") return null;
    if (tok === "stop" || tok === "quit" || tok === "exit") return "stop";
    if (tok === "shoot" || tok === "fire") return "shoot";
    if (dirMod) {
      const dir = dirMod.normalizeDirectionToken(tok);
      if (dir === "left" || dir === "right") return dir;
    }
    if (Object.prototype.hasOwnProperty.call(FALLBACK_DIR_ALIASES, tok)) {
      return FALLBACK_DIR_ALIASES[tok];
    }
    return null;
  }

  function parseVoiceCommands(rawText, directionalVoiceMod, wordEntries) {
    const dirMod = resolveDirectionalVoiceMod(directionalVoiceMod);
    const commands = [];

    if (Array.isArray(wordEntries) && wordEntries.length > 0) {
      for (let i = 0; i < wordEntries.length; i += 1) {
        const entry = wordEntries[i];
        if (!entry || typeof entry.word !== "string") continue;
        const cleanWord = normalizeText(entry.word);
        if (!cleanWord) continue;
        const subTokens = cleanWord.split(" ");
        for (let j = 0; j < subTokens.length; j += 1) {
          const cmd = classifyCommandToken(subTokens[j], dirMod);
          if (!cmd) continue;
          if (typeof entry.conf === "number" && Number.isFinite(entry.conf)) {
            if (cmd === "shoot" && entry.conf < SHOOT_MIN_CONFIDENCE) continue;
            if ((cmd === "left" || cmd === "right") && entry.conf < AIM_MIN_CONFIDENCE) continue;
          }
          commands.push(cmd);
        }
      }
      return commands;
    }

    const clean = normalizeText(rawText);
    if (!clean) return commands;
    const tokens = clean.split(" ");
    for (let i = 0; i < tokens.length; i += 1) {
      const cmd = classifyCommandToken(tokens[i], dirMod);
      if (cmd) {
        commands.push(cmd);
      }
    }
    return commands;
  }

  function parseVoiceCommand(rawText, directionalVoiceMod) {
    const commands = parseVoiceCommands(rawText, directionalVoiceMod);
    return commands.length > 0 ? commands[commands.length - 1] : null;
  }

  function toSvgX(boardX) {
    return Number((BOARD_PAD_X + boardX * CELL_PX).toFixed(2));
  }

  function toSvgY(boardY) {
    return Number((BOARD_PAD_Y + boardY * CELL_PX).toFixed(2));
  }

  function escapeXml(val) {
    return String(val == null ? "" : val)
      .replace(/&/g, "&amp;")
      .replace(/"/g, "&quot;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;");
  }

  function createController(deps) {
    const hexEngine = (deps && deps.hexEngine) || globalHexEngine;
    const rulesMod = (deps && deps.rulesMod) || globalRulesMod;
    const crittersMod = (deps && deps.crittersMod) || globalCrittersMod;
    const directionalVoiceMod = (deps && deps.directionalVoiceMod) || null;
    let boardEl = (deps && deps.boardEl) || null;
    const dryRunBarEl = (deps && deps.dryRunBarEl) || null;
    const getRecognizer = (deps && deps.getRecognizer) || function () { return null; };
    const renderStars = (deps && deps.renderStars) || function () {};
    const playSfx = (deps && deps.playSfx) || function () {};
    const onRoundWin = (deps && deps.onRoundWin) || function () {};
    const onStopCommand = (deps && deps.onStopCommand) || function () {};
    const setTimeoutFn = (deps && deps.setTimeoutFn) || setTimeout;
    const clearTimeoutFn = (deps && deps.clearTimeoutFn) || clearTimeout;

    let state = null;
    let adapter = null;
    let sessionOptions = { mode: "clear", rangePreset: "1-10" };
    let flightLocked = false;
    let flightLockTimer = null;
    let flightImpactTimer = null;
    let popAnimTimer = null;
    let flightRafId = null;
    let activeFlight = null;
    let roundEndTimer = null;
    let equationBannerTimer = null;
    let activeEquationBanner = "";
    let animatingPopCells = [];
    let animatingDropCells = [];
    let lastShotSummary = null;
    let consumedCmdsInUtterance = [];
    let keydownHandler = null;

    function cancelFlightRaf() {
      if (flightRafId !== null && typeof cancelAnimationFrame === "function") {
        cancelAnimationFrame(flightRafId);
      }
      flightRafId = null;
    }

    function clearTimers() {
      cancelFlightRaf();
      if (flightImpactTimer !== null) {
        clearTimeoutFn(flightImpactTimer);
        flightImpactTimer = null;
      }
      if (popAnimTimer !== null) {
        clearTimeoutFn(popAnimTimer);
        popAnimTimer = null;
      }
      if (flightLockTimer !== null) {
        clearTimeoutFn(flightLockTimer);
        flightLockTimer = null;
      }
      if (roundEndTimer !== null) {
        clearTimeoutFn(roundEndTimer);
        roundEndTimer = null;
      }
      if (equationBannerTimer !== null) {
        clearTimeoutFn(equationBannerTimer);
        equationBannerTimer = null;
      }
      flightLocked = false;
      activeFlight = null;
      activeEquationBanner = "";
      animatingPopCells = [];
      animatingDropCells = [];
      consumedCmdsInUtterance = [];
    }

    function computeCannonAngleDeg(launcherOrigin, aimIndex, trajectory, parityOffset) {
      let aimTarget = null;
      if (trajectory && trajectory.landingCenter) {
        aimTarget = trajectory.landingCenter;
      } else if (trajectory && trajectory.landingCell) {
        aimTarget = hexEngine.cellCenter(
          trajectory.landingCell.row,
          trajectory.landingCell.col,
          parityOffset !== undefined ? parityOffset : state ? state.rowParityOffset : 0
        );
      } else {
        aimTarget = hexEngine.getAimTarget(aimIndex, state);
      }
      const dx = aimTarget.x - launcherOrigin.x;
      const dy = aimTarget.y - launcherOrigin.y;
      const rad = Math.atan2(dx, -dy);
      return Number(((rad * 180) / Math.PI).toFixed(1));
    }

    function getMuzzleSvgPoint(lx, ly, angleDeg) {
      const rad = (angleDeg * Math.PI) / 180;
      return {
        x: Number((lx + Math.sin(rad) * CANNON_MUZZLE_OFFSET_PX).toFixed(2)),
        y: Number((ly - Math.cos(rad) * CANNON_MUZZLE_OFFSET_PX).toFixed(2)),
      };
    }

    function startFlightAnimationLoop(flight) {
      cancelFlightRaf();
      if (
        !flight ||
        !boardEl ||
        typeof boardEl.querySelector !== "function" ||
        typeof requestAnimationFrame !== "function"
      ) {
        return;
      }
      const waypoints = flight.waypoints;
      if (!Array.isArray(waypoints) || waypoints.length < 2) return;
      const startTime =
        typeof performance !== "undefined" && typeof performance.now === "function"
          ? performance.now()
          : Date.now();
      const totalDx = flight.endX - flight.startX;
      const totalDy = flight.endY - flight.startY;

      function step(nowTs) {
        if (!activeFlight || activeFlight !== flight) {
          flightRafId = null;
          return;
        }
        const elapsed = Math.max(0, (Number.isFinite(nowTs) ? nowTs : Date.now()) - startTime);
        const rawT = Math.min(1, elapsed / FLIGHT_ANIM_MS);
        const easedT = 1 - Math.pow(1 - rawT, 2);
        const flyingEl = boardEl.querySelector(".bubble-flying");
        if (flyingEl && typeof flyingEl.setAttribute === "function") {
          const dx = Number((totalDx * easedT).toFixed(2));
          const dy = Number((totalDy * easedT).toFixed(2));
          flyingEl.setAttribute("transform", "translate(" + dx + " " + dy + ")");
        }
        if (rawT < 1) {
          flightRafId = requestAnimationFrame(step);
        } else {
          flightRafId = null;
        }
      }

      flightRafId = requestAnimationFrame(step);
    }

    function getRangeConfig() {
      return rulesMod.normalizeRange({ preset: sessionOptions.rangePreset || "1-10" });
    }

    function spawnNextForState(st) {
      const range = getRangeConfig();
      return rulesMod.pickNextBubbleValue(st.grid, {
        mode: st.mode,
        minNumber: range.minNumber,
        maxNumber: range.maxNumber,
        rowParityOffset: st.rowParityOffset,
      });
    }

    function buildFreshState(opts) {
      const mode = opts && opts.mode === "endless" ? "endless" : "clear";
      const rangePreset = (opts && opts.rangePreset) || "1-10";
      const range = rulesMod.normalizeRange({ preset: rangePreset });
      const initialGrid = rulesMod.generateInitialBoard({
        minNumber: range.minNumber,
        maxNumber: range.maxNumber,
        rows: 3,
        maxRows: hexEngine.DEFAULT_MAX_ROWS,
        rowParityOffset: 0,
      });
      const currentVal = rulesMod.pickNextBubbleValue(initialGrid, {
        mode: mode,
        minNumber: range.minNumber,
        maxNumber: range.maxNumber,
        rowParityOffset: 0,
      });
      const nextVal = rulesMod.pickNextBubbleValue(initialGrid, {
        mode: mode,
        minNumber: range.minNumber,
        maxNumber: range.maxNumber,
        rowParityOffset: 0,
      });
      return hexEngine.createGameState({
        mode: mode,
        initialGrid: initialGrid,
        currentBubble: currentVal,
        nextBubble: nextVal,
      });
    }

    function getActiveGrammar() {
      return VOICE_GRAMMAR.slice();
    }

    function syncDryRunBar() {
      if (!dryRunBarEl || !dryRunBarEl.ownerDocument) return;
      const rec = getRecognizer();
      const isDry = Boolean(rec && (rec.mode === "dry-run" || rec.isDryRun));
      dryRunBarEl.hidden = !isDry;
      if (!isDry) {
        dryRunBarEl.innerHTML = "";
        return;
      }
      const doc = dryRunBarEl.ownerDocument;
      dryRunBarEl.innerHTML = "";
      const label = doc.createElement("span");
      label.textContent = "Dry-run voice commands:";
      dryRunBarEl.appendChild(label);
      const cmds = ["left", "right", "shoot", "fire"];
      for (let i = 0; i < cmds.length; i += 1) {
        const cmd = cmds[i];
        const btn = doc.createElement("button");
        btn.type = "button";
        btn.className = "sim-btn";
        btn.textContent = cmd;
        btn.setAttribute("data-bubble-sim", cmd);
        btn.addEventListener("click", function () {
          if (rec && typeof rec.simulateWord === "function") {
            rec.simulateWord(cmd);
          } else {
            onVoiceResult({ text: cmd, isFinal: true });
          }
        });
        dryRunBarEl.appendChild(btn);
      }
    }

    function renderBoard() {
      if (!boardEl || !state) return;
      const doc = boardEl.ownerDocument;
      if (!doc) return;

      const svgWidth = Math.round(BOARD_PAD_X * 2 + hexEngine.BOARD_WIDTH * CELL_PX);
      const dangerBoardY = hexEngine.BUBBLE_RADIUS + state.dangerRow * hexEngine.ROW_HEIGHT;
      const launcherOrigin = hexEngine.getLauncherOrigin(state.maxRows);
      const svgHeight = Math.round(
        BOARD_PAD_Y + launcherOrigin.y * CELL_PX + LAUNCHER_EXTRA_Y
      );
      const trajectory = hexEngine.computeTrajectory(state);

      boardEl.innerHTML = "";

      const hud = doc.createElement("div");
      hud.className = "bubble-hud-strip";
      const modePill = doc.createElement("span");
      modePill.className = "bubble-pill";
      modePill.textContent = state.mode === "endless" ? "Endless" : "Clear the Board";
      const rangePill = doc.createElement("span");
      rangePill.className = "bubble-pill";
      rangePill.textContent = "Range " + (sessionOptions.rangePreset || "1-10");
      const famPill = doc.createElement("span");
      famPill.className = "bubble-pill bubble-pill-score";
      famPill.textContent = "Families: " + String(state.familiesPopped || 0);
      hud.appendChild(modePill);
      hud.appendChild(rangePill);
      hud.appendChild(famPill);
      boardEl.appendChild(hud);

      const eqBanner = doc.createElement("div");
      eqBanner.className = "bubble-equation-banner";
      eqBanner.setAttribute("role", "status");
      eqBanner.setAttribute("aria-live", "polite");
      eqBanner.hidden = !activeEquationBanner || Boolean(activeFlight);
      eqBanner.textContent = activeEquationBanner;
      boardEl.appendChild(eqBanner);

      const stageWrap = doc.createElement("div");
      stageWrap.className = "bubble-stage-wrap";

      const dangerLineY = toSvgY(dangerBoardY - hexEngine.BUBBLE_RADIUS * 0.4);
      const bubbleRadiusPx = Number((hexEngine.BUBBLE_RADIUS * CELL_PX - 2).toFixed(2));
      const ghostRadiusPx = Number((hexEngine.BUBBLE_RADIUS * CELL_PX - 3).toFixed(2));
      const lx = toSvgX(launcherOrigin.x);
      const ly = toSvgY(launcherOrigin.y);
      const displayAimIndex = activeFlight ? activeFlight.aimIndex : state.aimIndex;
      const cannonAngleDeg = activeFlight
        ? activeFlight.angleDeg
        : computeCannonAngleDeg(launcherOrigin, state.aimIndex, trajectory, state.rowParityOffset);
      const muzzlePt = getMuzzleSvgPoint(lx, ly, cannonAngleDeg);

      const svgParts = [
        '<svg class="bubble-svg" viewBox="0 0 ' +
          svgWidth +
          " " +
          svgHeight +
          '" role="img" aria-label="Fact Bubbles hex board">',
        '<line class="bubble-danger-line" x1="' +
          BOARD_PAD_X +
          '" y1="' +
          dangerLineY +
          '" x2="' +
          (svgWidth - BOARD_PAD_X) +
          '" y2="' +
          dangerLineY +
          '" />',
      ];

      if (!activeFlight && trajectory && trajectory.landingCell) {
        const landCenter = hexEngine.cellCenter(
          trajectory.landingCell.row,
          trajectory.landingCell.col,
          state.rowParityOffset
        );
        svgParts.push(
          '<line class="bubble-trajectory-line" x1="' +
            muzzlePt.x +
            '" y1="' +
            muzzlePt.y +
            '" x2="' +
            toSvgX(landCenter.x) +
            '" y2="' +
            toSvgY(landCenter.y) +
            '" />'
        );
        svgParts.push(
          '<circle class="bubble-ghost-ring" cx="' +
            toSvgX(landCenter.x) +
            '" cy="' +
            toSvgY(landCenter.y) +
            '" r="' +
            ghostRadiusPx +
            '" />'
        );
      }

      const gridToRender = activeFlight ? activeFlight.preShotGrid : state.grid;
      const parityToRender = activeFlight ? activeFlight.preShotParityOffset : state.rowParityOffset;

      for (let r = 0; r < gridToRender.length; r += 1) {
        for (let c = 0; c < gridToRender[r].length; c += 1) {
          const cell = gridToRender[r][c];
          if (!cell) continue;
          const val = typeof cell === "object" ? cell.value : cell;
          const center = hexEngine.cellCenter(r, c, parityToRender);
          const cx = toSvgX(center.x);
          const cy = toSvgY(center.y);
          svgParts.push(
            '<g class="bubble-cell" data-row="' +
              r +
              '" data-col="' +
              c +
              '" data-value="' +
              escapeXml(val) +
              '"><circle class="bubble-circle" cx="' +
              cx +
              '" cy="' +
              cy +
              '" r="' +
              bubbleRadiusPx +
              '" /><text class="bubble-label" x="' +
              cx +
              '" y="' +
              cy +
              '">' +
              escapeXml(val) +
              "</text></g>"
          );
        }
      }

      if (!activeFlight) {
        for (let i = 0; i < animatingPopCells.length; i += 1) {
          const pc = animatingPopCells[i];
          const center = hexEngine.cellCenter(pc.row, pc.col, state.rowParityOffset);
          const cx = toSvgX(center.x);
          const cy = toSvgY(center.y);
          svgParts.push(
            '<g class="bubble-cell bubble-cell-popping" data-row="' +
              pc.row +
              '" data-col="' +
              pc.col +
              '"><circle class="bubble-circle bubble-circle-popping" cx="' +
              cx +
              '" cy="' +
              cy +
              '" r="' +
              bubbleRadiusPx +
              '" /><text class="bubble-label" x="' +
              cx +
              '" y="' +
              cy +
              '">' +
              escapeXml(pc.value != null ? pc.value : "") +
              "</text></g>"
          );
        }

        for (let i = 0; i < animatingDropCells.length; i += 1) {
          const dc = animatingDropCells[i];
          const center = hexEngine.cellCenter(dc.row, dc.col, state.rowParityOffset);
          const cx = toSvgX(center.x);
          const cy = toSvgY(center.y);
          svgParts.push(
            '<g class="bubble-cell bubble-cell-dropping" data-row="' +
              dc.row +
              '" data-col="' +
              dc.col +
              '"><circle class="bubble-circle bubble-circle-dropping" cx="' +
              cx +
              '" cy="' +
              cy +
              '" r="' +
              bubbleRadiusPx +
              '" /><text class="bubble-label" x="' +
              cx +
              '" y="' +
              cy +
              '">' +
              escapeXml(dc.value != null ? dc.value : "") +
              "</text></g>"
          );
        }
      }

      const curLabel = escapeXml(state.currentBubble != null ? state.currentBubble : "");
      const cannonMarkup =
        '<g class="bubble-launcher-node' +
        (flightLocked ? " is-locked" : "") +
        (activeFlight && activeFlight.recoil ? " is-recoiling" : "") +
        '" data-aim-index="' +
        displayAimIndex +
        '" data-cannon-angle="' +
        cannonAngleDeg +
        '">' +
        '<g class="bubble-cannon-barrel-group" data-cannon-angle="' +
        cannonAngleDeg +
        '" transform="rotate(' +
        cannonAngleDeg +
        " " +
        lx +
        " " +
        ly +
        ')">' +
        '<rect class="bubble-cannon-barrel" x="' +
        Number((lx - 18).toFixed(2)) +
        '" y="' +
        Number((ly - 38).toFixed(2)) +
        '" width="36" height="44" rx="12" />' +
        '<rect class="bubble-cannon-stripe" x="' +
        Number((lx - 16).toFixed(2)) +
        '" y="' +
        Number((ly - 24).toFixed(2)) +
        '" width="32" height="7" rx="3" />' +
        '<rect class="bubble-cannon-muzzle" x="' +
        Number((lx - 22).toFixed(2)) +
        '" y="' +
        Number((ly - 44).toFixed(2)) +
        '" width="44" height="10" rx="5" />' +
        (activeFlight && activeFlight.recoil
          ? '<circle class="bubble-cannon-puff" cx="' +
            lx +
            '" cy="' +
            Number((ly - 50).toFixed(2)) +
            '" r="14" />'
          : "") +
        "</g>" +
        '<g class="bubble-cannon-base">' +
        '<rect class="bubble-cannon-carriage" x="' +
        Number((lx - 28).toFixed(2)) +
        '" y="' +
        Number((ly + 4).toFixed(2)) +
        '" width="56" height="18" rx="9" />' +
        '<circle class="bubble-cannon-wheel" cx="' +
        Number((lx - 22).toFixed(2)) +
        '" cy="' +
        Number((ly + 18).toFixed(2)) +
        '" r="10" />' +
        '<circle class="bubble-cannon-wheel-hub" cx="' +
        Number((lx - 22).toFixed(2)) +
        '" cy="' +
        Number((ly + 18).toFixed(2)) +
        '" r="4" />' +
        '<circle class="bubble-cannon-wheel" cx="' +
        Number((lx + 22).toFixed(2)) +
        '" cy="' +
        Number((ly + 18).toFixed(2)) +
        '" r="10" />' +
        '<circle class="bubble-cannon-wheel-hub" cx="' +
        Number((lx + 22).toFixed(2)) +
        '" cy="' +
        Number((ly + 18).toFixed(2)) +
        '" r="4" />' +
        '<circle class="bubble-cannon-pivot" cx="' +
        lx +
        '" cy="' +
        ly +
        '" r="20" />' +
        "</g>" +
        (!activeFlight
          ? '<circle class="bubble-circle bubble-launcher-bubble" cx="' +
            muzzlePt.x +
            '" cy="' +
            muzzlePt.y +
            '" r="' +
            bubbleRadiusPx +
            '" /><text class="bubble-launcher-label bubble-label" x="' +
            muzzlePt.x +
            '" y="' +
            muzzlePt.y +
            '">' +
            curLabel +
            "</text>"
          : "") +
        "</g>";

      svgParts.push(cannonMarkup);

      if (activeFlight) {
        svgParts.push(
          '<g class="bubble-flying" data-value="' +
            escapeXml(activeFlight.value != null ? activeFlight.value : "") +
            '" data-flight-phase="flying" data-from-x="' +
            activeFlight.startX +
            '" data-from-y="' +
            activeFlight.startY +
            '" data-to-x="' +
            activeFlight.endX +
            '" data-to-y="' +
            activeFlight.endY +
            '" transform="translate(0 0)">' +
            '<circle class="bubble-circle bubble-flying-circle" cx="' +
            activeFlight.startX +
            '" cy="' +
            activeFlight.startY +
            '" r="' +
            bubbleRadiusPx +
            '" /><text class="bubble-flying-label bubble-label" x="' +
            activeFlight.startX +
            '" y="' +
            activeFlight.startY +
            '">' +
            escapeXml(activeFlight.value != null ? activeFlight.value : "") +
            "</text></g>"
        );
      }

      svgParts.push("</svg>");

      stageWrap.innerHTML = svgParts.join("");
      boardEl.appendChild(stageWrap);

      const dock = doc.createElement("div");
      dock.className = "bubble-dock";

      const mascotWrap = doc.createElement("div");
      mascotWrap.className = "bubble-mascot-wrap";
      const mascotImg = doc.createElement("img");
      mascotImg.className = "bubble-mascot-img";
      mascotImg.alt = "Launcher mascot";
      mascotImg.src =
        crittersMod && typeof crittersMod.getCritterSpritePath === "function"
          ? crittersMod.getCritterSpritePath(
              DEFAULT_MASCOT_SPECIES,
              "normal",
              DEFAULT_CRITTER_PREFIX
            )
          : DEFAULT_CRITTER_PREFIX + DEFAULT_MASCOT_SPECIES + "_normal.webp";
      mascotWrap.appendChild(mascotImg);

      const voiceCue = doc.createElement("div");
      voiceCue.className = "bubble-voice-cue";
      voiceCue.textContent = 'Say "left", "right", or "shoot"';

      const nextBadge = doc.createElement("div");
      nextBadge.className = "bubble-next-badge";
      nextBadge.setAttribute("aria-label", "Next bubble " + String(state.nextBubble));
      const nextCaption = doc.createElement("span");
      nextCaption.className = "bubble-next-caption";
      nextCaption.textContent = "Next";
      const nextOrb = doc.createElement("span");
      nextOrb.className = "bubble-next-orb";
      nextOrb.textContent = String(state.nextBubble != null ? state.nextBubble : "");
      nextBadge.appendChild(nextCaption);
      nextBadge.appendChild(nextOrb);

      dock.appendChild(mascotWrap);
      dock.appendChild(voiceCue);
      dock.appendChild(nextBadge);
      boardEl.appendChild(dock);

      renderStars(Math.min(5, state.familiesPopped || 0), 5);
      syncDryRunBar();
    }

    function handleCommand(cmd) {
      if (!state || !cmd) return { action: "ignore" };
      if (cmd === "stop") {
        onStopCommand();
        return { action: "stop" };
      }
      if (state.status !== "playing") {
        return { action: "ignore", reason: "round_finished" };
      }
      if (flightLocked) {
        return { action: "ignore", reason: "flight_locked" };
      }
      if (cmd === "left" || cmd === "right") {
        const res = hexEngine.stepAim(state, cmd);
        const hitEdge = Boolean(res.hitEdge || res.clamped);
        playSfx(hitEdge ? "bubble_edge_bump" : "bubble_aim_tick");
        renderBoard();
        return { action: "aim", direction: cmd, aimIndex: res.aimIndex, clamped: hitEdge, hitEdge: hitEdge };
      }
      if (cmd === "shoot") {
        const range = getRangeConfig();
        const preShotGrid = hexEngine.cloneGrid(state.grid);
        const preShotParityOffset = state.rowParityOffset;
        const preShotTrajectory = hexEngine.computeTrajectory(state);
        const launcherOrigin = hexEngine.getLauncherOrigin(state.maxRows);
        const lx = toSvgX(launcherOrigin.x);
        const ly = toSvgY(launcherOrigin.y);
        const angleDeg = computeCannonAngleDeg(
          launcherOrigin,
          state.aimIndex,
          preShotTrajectory,
          preShotParityOffset
        );
        const muzzlePt = getMuzzleSvgPoint(lx, ly, angleDeg);
        let endX = muzzlePt.x;
        let endY = muzzlePt.y;
        if (preShotTrajectory && preShotTrajectory.landingCell) {
          const landCenter = hexEngine.cellCenter(
            preShotTrajectory.landingCell.row,
            preShotTrajectory.landingCell.col,
            preShotParityOffset
          );
          endX = toSvgX(landCenter.x);
          endY = toSvgY(landCenter.y);
        }
        const flightPayload = {
          value: state.currentBubble,
          aimIndex: state.aimIndex,
          angleDeg: angleDeg,
          startX: muzzlePt.x,
          startY: muzzlePt.y,
          endX: endX,
          endY: endY,
          waypoints: [
            { x: muzzlePt.x, y: muzzlePt.y },
            { x: endX, y: endY },
          ],
          landingCell: preShotTrajectory ? preShotTrajectory.landingCell : null,
          preShotGrid: preShotGrid,
          preShotParityOffset: preShotParityOffset,
          recoil: true,
        };

        flightLocked = true;
        activeFlight = flightPayload;
        playSfx("bubble_launch");
        const shotRes = hexEngine.fireBubble(state, {
          matchRule: function (grid, placedCell, ctx) {
            return rulesMod.findFactSentenceMatches(grid, placedCell, {
              parityOffset: ctx.parityOffset,
              getNeighbors: ctx.getNeighbors,
            });
          },
          spawnNext: function (st) {
            return spawnNextForState(st);
          },
          generateTopRow: function (cols) {
            return rulesMod.generateEndlessRow(cols, {
              minNumber: range.minNumber,
              maxNumber: range.maxNumber,
            });
          },
        });
        lastShotSummary = shotRes;
        animatingPopCells = Array.isArray(shotRes.matchedCells) ? shotRes.matchedCells.slice() : [];
        animatingDropCells = Array.isArray(shotRes.droppedCells) ? shotRes.droppedCells.slice() : [];

        if (shotRes.matchedCells && shotRes.matchedCells.length > 0) {
          playSfx("bubble_pop_cheer");
          const bannerText = formatEquationBanner(shotRes.matchGroups);
          if (bannerText) {
            activeEquationBanner = bannerText;
            if (equationBannerTimer !== null) {
              clearTimeoutFn(equationBannerTimer);
            }
            equationBannerTimer = setTimeoutFn(function () {
              equationBannerTimer = null;
              activeEquationBanner = "";
              renderBoard();
            }, EQUATION_BANNER_MS);
          }
        }
        if (shotRes.droppedCells && shotRes.droppedCells.length > 0) {
          playSfx("bubble_cascade_drop");
        }
        renderBoard();
        startFlightAnimationLoop(flightPayload);

        if (flightImpactTimer !== null) {
          clearTimeoutFn(flightImpactTimer);
        }
        flightImpactTimer = setTimeoutFn(function () {
          flightImpactTimer = null;
          cancelFlightRaf();
          activeFlight = null;
          renderBoard();
          if (animatingPopCells.length > 0 || animatingDropCells.length > 0) {
            if (popAnimTimer !== null) {
              clearTimeoutFn(popAnimTimer);
            }
            popAnimTimer = setTimeoutFn(function () {
              popAnimTimer = null;
              animatingPopCells = [];
              animatingDropCells = [];
              renderBoard();
            }, POP_ANIM_MS);
          }
        }, FLIGHT_ANIM_MS);

        if (flightLockTimer !== null) {
          clearTimeoutFn(flightLockTimer);
        }
        flightLockTimer = setTimeoutFn(function () {
          flightLockTimer = null;
          cancelFlightRaf();
          activeFlight = null;
          flightLocked = false;
          if (popAnimTimer === null) {
            animatingPopCells = [];
            animatingDropCells = [];
          }
          renderBoard();
        }, FLIGHT_LOCK_MS);

        if (state.status === "won" || state.status === "lost") {
          const finalStatus = state.status;
          const starsEarned = finalStatus === "won" ? 5 : Math.min(5, Math.max(1, state.familiesPopped));
          const prevBest = readStoredBestScore(state.mode);
          const roundSummary = buildRoundSummary(state, prevBest);
          writeStoredBestScore(state.mode, roundSummary.bestScore);
          const winSfx = finalStatus === "won" ? "bubble_board_clear" : "bubble_pop_cheer";
          roundEndTimer = setTimeoutFn(function () {
            roundEndTimer = null;
            onRoundWin(starsEarned, 5, winSfx, roundSummary);
          }, FLIGHT_LOCK_MS);
        }

        return {
          action: "shoot",
          shot: shotRes,
          flightLocked: true,
        };
      }
      return { action: "ignore" };
    }

    function onVoiceResult(payload) {
      if (!state || !payload) return { action: "ignore" };
      const text = typeof payload === "string" ? payload : payload.text || "";
      const isPartial = Boolean(payload && typeof payload === "object" && payload.isPartial);
      const wordEntries =
        payload && typeof payload === "object" && Array.isArray(payload.words)
          ? payload.words
          : null;

      if (isPartial) {
        const cleanPartial = normalizeText(text);
        if (!cleanPartial) {
          consumedCmdsInUtterance = [];
          return { action: "ignore" };
        }
        const allPartialCmds = parseVoiceCommands(text, directionalVoiceMod);
        if (allPartialCmds.length === 0) {
          return { action: "ignore" };
        }
        const aimCmds = allPartialCmds.filter(function (c) {
          return c === "left" || c === "right";
        });
        if (aimCmds.length === 0) {
          return { action: "ignore", reason: "partial_shoot_ignored" };
        }

        let isPrefix = consumedCmdsInUtterance.length <= aimCmds.length;
        if (isPrefix) {
          for (let i = 0; i < consumedCmdsInUtterance.length; i += 1) {
            if (aimCmds[i] !== consumedCmdsInUtterance[i]) {
              isPrefix = false;
              break;
            }
          }
        }
        if (!isPrefix) {
          consumedCmdsInUtterance = [];
        }

        const delta = aimCmds.slice(consumedCmdsInUtterance.length);
        if (delta.length === 0) {
          return { action: "ignore", reason: "debounced" };
        }

        let lastRes = { action: "ignore" };
        for (let i = 0; i < delta.length; i += 1) {
          const stepRes = handleCommand(delta[i]);
          consumedCmdsInUtterance.push(delta[i]);
          if (stepRes) {
            lastRes = stepRes;
          }
        }
        return lastRes;
      }

      // Final result: unconditionally clear utterance cursor so prior commands never influence future ones
      const prevConsumed = consumedCmdsInUtterance.slice();
      consumedCmdsInUtterance = [];

      const cmds = parseVoiceCommands(text, directionalVoiceMod, wordEntries);
      if (cmds.length === 0) {
        if (
          wordEntries &&
          wordEntries.length > 0 &&
          parseVoiceCommands(text, directionalVoiceMod).length > 0
        ) {
          return { action: "ignore", reason: "low_confidence" };
        }
        return { action: "ignore" };
      }

      let matchedPrefix = 0;
      while (
        matchedPrefix < prevConsumed.length &&
        matchedPrefix < cmds.length &&
        cmds[matchedPrefix] === prevConsumed[matchedPrefix]
      ) {
        matchedPrefix += 1;
      }

      const delta = cmds.slice(matchedPrefix);
      if (delta.length === 0) {
        return { action: "ignore", reason: "deduped_final" };
      }

      let lastRes = { action: "ignore" };
      for (let i = 0; i < delta.length; i += 1) {
        const stepCmd = delta[i];
        const stepRes = handleCommand(stepCmd);
        if (stepRes) {
          lastRes = stepRes;
        }
        if (stepCmd === "shoot" || stepCmd === "stop" || !state || state.status !== "playing") {
          break;
        }
      }
      return lastRes;
    }

    function installKeyboardFallback() {
      removeKeyboardFallback();
      if (typeof document === "undefined" || typeof document.addEventListener !== "function") {
        return;
      }
      keydownHandler = function (ev) {
        if (!state || state.status !== "playing") return;
        if (boardEl && boardEl.hidden) return;
        const key = ev && ev.key ? ev.key : "";
        if (key === "ArrowLeft") {
          if (typeof ev.preventDefault === "function") ev.preventDefault();
          handleCommand("left");
        } else if (key === "ArrowRight") {
          if (typeof ev.preventDefault === "function") ev.preventDefault();
          handleCommand("right");
        } else if (key === " " || key === "Spacebar" || key === "Enter") {
          if (typeof ev.preventDefault === "function") ev.preventDefault();
          handleCommand("shoot");
        }
      };
      document.addEventListener("keydown", keydownHandler);
    }

    function removeKeyboardFallback() {
      if (
        keydownHandler &&
        typeof document !== "undefined" &&
        typeof document.removeEventListener === "function"
      ) {
        document.removeEventListener("keydown", keydownHandler);
      }
      keydownHandler = null;
    }

    function installTestHook() {
      if (typeof window !== "undefined") {
        window.__apps4kidsFactBubbleTestHook = {
          dispatchCommand: function (cmd) {
            return onVoiceResult({ text: String(cmd || ""), isFinal: true });
          },
          getState: function () {
            return state;
          },
          getActiveGrammar: getActiveGrammar,
          isFlightLocked: function () {
            return flightLocked;
          },
          isBubbleInFlight: function () {
            return Boolean(activeFlight);
          },
          getEquationBanner: function () {
            return activeEquationBanner;
          },
        };
      }
    }

    function removeTestHook() {
      if (typeof window !== "undefined" && window.__apps4kidsFactBubbleTestHook) {
        delete window.__apps4kidsFactBubbleTestHook;
      }
    }

    function mount(container, sessionConfig) {
      clearTimers();
      if (container) {
        boardEl = container;
      }
      const cfg = sessionConfig || {};
      const opts = cfg.bubbleOptions || cfg;
      sessionOptions = {
        mode: opts.mode === "endless" ? "endless" : "clear",
        rangePreset: opts.rangePreset || "1-10",
      };
      state = buildFreshState(sessionOptions);
      lastShotSummary = null;
      adapter = {
        getGrammar: getActiveGrammar,
        getState: function () {
          return state;
        },
        getLastShotSummary: function () {
          return lastShotSummary;
        },
      };
      installTestHook();
      installKeyboardFallback();
      renderBoard();
      return adapter;
    }

    function createEngineForSession(sessionItems, sessionConfig) {
      void sessionItems;
      return mount(boardEl, sessionConfig);
    }

    function getEngine() {
      return adapter;
    }

    function getState() {
      return state;
    }

    function startRound() {
      clearTimers();
      if (!state) return;
      renderBoard();
    }

    function advanceRound() {
      clearTimers();
      state = buildFreshState(sessionOptions);
      lastShotSummary = null;
    }

    function unmount() {
      clearTimers();
      removeTestHook();
      removeKeyboardFallback();
      state = null;
      adapter = null;
      lastShotSummary = null;
      if (boardEl) {
        boardEl.innerHTML = "";
      }
    }

    return {
      mount: mount,
      createEngineForSession: createEngineForSession,
      getEngine: getEngine,
      getState: getState,
      getActiveGrammar: getActiveGrammar,
      startRound: startRound,
      advanceRound: advanceRound,
      onVoiceResult: onVoiceResult,
      renderBoard: renderBoard,
      isFlightLocked: function () {
        return flightLocked;
      },
      isBubbleInFlight: function () {
        return Boolean(activeFlight);
      },
      getEquationBanner: function () {
        return activeEquationBanner;
      },
      unmount: unmount,
      reset: unmount,
    };
  }

  const gRoot = typeof globalThis !== "undefined" ? globalThis : typeof window !== "undefined" ? window : null;

  let selectedBubbleMode = "clear";
  let selectedBubbleRange = "1-10";

  function renderBubbleSetupOptions(isSelected, doc) {
    const d = doc || (typeof document !== "undefined" ? document : null);
    if (!d) return;
    const card = d.getElementById("bubbleSetupCard");
    if (!card) return;
    card.hidden = !isSelected;
    if (!isSelected) return;

    const modeList = d.getElementById("bubbleModeList");
    if (modeList) {
      modeList.innerHTML = "";
      const modes = [
        { id: "clear", label: "Clear the Board" },
        { id: "endless", label: "Endless" },
      ];
      for (const m of modes) {
        const btn = d.createElement("button");
        btn.type = "button";
        btn.className = "chip" + (selectedBubbleMode === m.id ? " selected" : "");
        btn.textContent = m.label;
        btn.addEventListener("click", function () {
          selectedBubbleMode = m.id;
          renderBubbleSetupOptions(true, d);
        });
        modeList.appendChild(btn);
      }
    }

    const rangeList = d.getElementById("bubbleRangeList");
    if (rangeList) {
      rangeList.innerHTML = "";
      const rulesMod = gRoot && gRoot.Apps4KidsFactFamilyRules;
      const presets =
        rulesMod && Array.isArray(rulesMod.RANGE_PRESETS)
          ? rulesMod.RANGE_PRESETS
          : [
              { id: "1-5", label: "1–5" },
              { id: "1-8", label: "1–8" },
              { id: "1-10", label: "1–10" },
              { id: "1-11", label: "1–11" },
            ];
      for (const p of presets) {
        const btn = d.createElement("button");
        btn.type = "button";
        btn.className = "chip" + (selectedBubbleRange === p.id ? " selected" : "");
        btn.textContent = p.label;
        btn.addEventListener("click", function () {
          selectedBubbleRange = p.id;
          renderBubbleSetupOptions(true, d);
        });
        rangeList.appendChild(btn);
      }
    }
  }

  const plugin = {
    id: id,
    boardId: "bubbleBoard",
    inputMode: "voice_only",
    captureFrameSize: 4096,
    focusedGrammarOnSkipCalib: true,
    supportsPartialResults: true,
    tickIntervalMs: 0,
    renderSetupOptions: renderBubbleSetupOptions,
    prepareSessionInput: function (sessionItems, sessionCfg) {
      return {
        items: sessionItems,
        config: Object.assign({}, sessionCfg, {
          bubbleOptions: {
            mode: selectedBubbleMode,
            rangePreset: selectedBubbleRange,
          },
        }),
      };
    },
    createController: function (hostContext) {
      return createController({
        hexEngine: gRoot && gRoot.Apps4KidsHexBubbleEngine,
        rulesMod: gRoot && gRoot.Apps4KidsFactFamilyRules,
        crittersMod: hostContext.crittersMod,
        boardEl: hostContext.boardEl,
        dryRunBarEl: hostContext.dryRunBarEl,
        getRecognizer: hostContext.getRecognizer,
        renderStars: hostContext.renderStars,
        playSfx: hostContext.playSfx,
        onRoundWin: hostContext.onRoundWin,
        onStopCommand: hostContext.onStopCommand,
      });
    },
  };

  if (gRoot && gRoot.Apps4KidsGameRegistry && typeof gRoot.Apps4KidsGameRegistry.register === "function") {
    gRoot.Apps4KidsGameRegistry.register(plugin);
  }

  return {
    id: id,
    VOICE_GRAMMAR: VOICE_GRAMMAR,
    AIM_PARTIAL_DEBOUNCE_MS: AIM_PARTIAL_DEBOUNCE_MS,
    FINAL_DEDUPE_MS: FINAL_DEDUPE_MS,
    SHOOT_MIN_CONFIDENCE: SHOOT_MIN_CONFIDENCE,
    AIM_MIN_CONFIDENCE: AIM_MIN_CONFIDENCE,
    FLIGHT_ANIM_MS: FLIGHT_ANIM_MS,
    FLIGHT_LOCK_MS: FLIGHT_LOCK_MS,
    EQUATION_BANNER_MS: EQUATION_BANNER_MS,
    CHEERING_CRITTERS: CHEERING_CRITTERS,
    parseVoiceCommand: parseVoiceCommand,
    parseVoiceCommands: parseVoiceCommands,
    formatEquationBanner: formatEquationBanner,
    buildRoundSummary: buildRoundSummary,
    createController: createController,
    plugin: plugin,
  };
});
