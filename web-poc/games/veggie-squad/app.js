(function (root, factory) {
  const api = factory(
    root && root.Apps4KidsVeggieSquadEngine,
    root && root.Apps4KidsArithmeticVoice
  );
  if (typeof module === "object" && module.exports) {
    module.exports = api;
  }
  if (root) {
    root.Apps4KidsVeggieSquadApp = api;
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function (
  globalEngineMod,
  globalVoiceMod
) {
  "use strict";

  const id = "veggie-squad";
  const CANVAS_WIDTH = 400;
  const CANVAS_HEIGHT = 500;
  const AUTOSHOOT_INTERVAL_MS = 260;
  const PROJECTILE_SPEED_PER_SEC = 440;
  const FADE_DURATION_MS = 650;
  const SHIMMER_DURATION_MS = 700;
  const EQUATION_POPUP_MS = 1400;
  const VICTORY_BARRAGE_MS = 950;
  const CHEERING_CRITTERS = Object.freeze(["frog", "bunny", "panda"]);
  const VEGGIE_TYPES = Object.freeze(["carrot", "tomato", "broccoli"]);

  const OP_PALETTE = Object.freeze({
    "+": Object.freeze({ fill: "#16a34a", stroke: "#14532d", text: "#ffffff" }),
    "-": Object.freeze({ fill: "#ea580c", stroke: "#7c2d12", text: "#ffffff" }),
    "*": Object.freeze({ fill: "#2563eb", stroke: "#1e3a8a", text: "#ffffff" }),
    "/": Object.freeze({ fill: "#7c3aed", stroke: "#4c1d95", text: "#ffffff" }),
  });

  function resolveEngineMod(overrideMod) {
    if (overrideMod && typeof overrideMod.createGameState === "function") {
      return overrideMod;
    }
    if (globalEngineMod && typeof globalEngineMod.createGameState === "function") {
      return globalEngineMod;
    }
    if (typeof require === "function") {
      try {
        return require("./engine.js");
      } catch (_err) {
        // Ignore in browser
      }
    }
    return null;
  }

  function resolveVoiceMod(overrideMod) {
    if (overrideMod && typeof overrideMod.matchArithmeticUtterance === "function") {
      return overrideMod;
    }
    if (globalVoiceMod && typeof globalVoiceMod.matchArithmeticUtterance === "function") {
      return globalVoiceMod;
    }
    if (typeof require === "function") {
      try {
        return require("../../shared/arithmetic-voice.js");
      } catch (_err) {
        // Ignore in browser
      }
    }
    return null;
  }

  function isStopUtterance(rawText) {
    const cleaned = String(rawText || "")
      .toLowerCase()
      .replace(/[^a-z\s]/g, " ")
      .replace(/\s+/g, " ")
      .trim();
    if (!cleaned) return false;
    const tokens = cleaned.split(" ");
    return tokens.includes("stop") || tokens.includes("quit") || tokens.includes("exit");
  }

  function buildSessionGrammar(state, voiceMod) {
    const phrases = [];
    const seen = new Set();
    const add = function (p) {
      if (p && !seen.has(p)) {
        seen.add(p);
        phrases.push(p);
      }
    };

    if (voiceMod && state && Array.isArray(state.activeRow)) {
      const wavePhrases = voiceMod.buildArithmeticGrammar(state.activeRow, { includeUnk: false });
      for (let i = 0; i < wavePhrases.length; i += 1) add(wavePhrases[i]);
    }

    if (voiceMod && state && state.tierConfig) {
      const tc = state.tierConfig;
      const ops = Array.isArray(tc.ops) ? tc.ops : ["+", "-"];
      const maxOp = Math.min(Number(tc.maxSquad) || 20, 100);
      for (let oi = 0; oi < ops.length; oi += 1) {
        const op = ops[oi];
        const synonyms = (voiceMod.GRAMMAR_SYNONYMS && voiceMod.GRAMMAR_SYNONYMS[op]) || [];
        if (op === "*" || op === "/") {
          const factors = Array.isArray(tc.mulDivFactors) ? tc.mulDivFactors : [];
          for (let fi = 0; fi < factors.length; fi += 1) {
            const w = voiceMod.numberToWords(factors[fi]);
            if (!w) continue;
            for (let si = 0; si < synonyms.length; si += 1) add(synonyms[si] + " " + w);
          }
        } else {
          for (let k = 1; k <= maxOp; k += 1) {
            const w = voiceMod.numberToWords(k);
            if (!w) continue;
            for (let si = 0; si < synonyms.length; si += 1) add(synonyms[si] + " " + w);
          }
        }
      }
    }

    add("stop");
    add("quit");
    add("exit");
    add("[unk]");
    return phrases;
  }

  function buildRoundSummary(state) {
    const won = Boolean(state && state.status === "won");
    const squad = state ? state.squadCount : 0;
    const targets = state && Array.isArray(state.targets) ? state.targets.join(", ") : "";
    const lives = state ? state.lives : 0;
    if (won) {
      return {
        status: "won",
        headline: "Boss Shield Popped!",
        detail: "Final Squad: " + squad + " \u00b7 Lives Left: " + lives + "/" + (state.maxLives || 3),
        squadCount: squad,
        livesRemaining: lives,
        cheeringCritters: CHEERING_CRITTERS.slice(),
      };
    }
    return {
      status: "lost",
      headline: "Nice Try, Veggie Squad!",
      detail:
        lives <= 0
          ? "Out of lives \u2014 let's run the bridge again!"
          : "Final Squad: " + squad + " (Targets: " + targets + ")",
      squadCount: squad,
      livesRemaining: lives,
      cheeringCritters: CHEERING_CRITTERS.slice(),
    };
  }

  function computeLaneCenterX(laneIndex, laneCount, widthAtY, canvasWidth) {
    const count = Math.max(1, Number(laneCount) || 2);
    const idx = Math.max(0, Math.min(count - 1, Number(laneIndex) || 0));
    const leftEdge = (canvasWidth - widthAtY) / 2;
    const laneW = widthAtY / count;
    return leftEdge + laneW * (idx + 0.5);
  }

  function bridgeWidthAtY(y) {
    const topY = 92;
    const botY = CANVAS_HEIGHT - 24;
    const t = Math.max(0, Math.min(1, (y - topY) / (botY - topY)));
    return 184 + (368 - 184) * t;
  }

  function drawBridgeCanvas(ctx, snapshot) {
    if (!ctx || typeof ctx.clearRect !== "function") return;
    const w = CANVAS_WIDTH;
    const h = CANVAS_HEIGHT;
    const state = snapshot.state;
    const laneCount =
      state && Array.isArray(state.activeRow) && state.activeRow.length > 0
        ? state.activeRow.length
        : state && state.tierConfig
          ? state.tierConfig.maxGates
          : 2;

    ctx.clearRect(0, 0, w, h);

    // 1. Sky & Horizon Meadow
    ctx.fillStyle = "#bae6fd";
    ctx.fillRect(0, 0, w, 108);
    ctx.fillStyle = "#86efac";
    ctx.fillRect(0, 96, w, h - 96);

    // 2. Pseudo-3D Bridge Trapezoid
    const topY = 92;
    const botY = h - 24;
    const topW = bridgeWidthAtY(topY);
    const botW = bridgeWidthAtY(botY);

    ctx.fillStyle = "#d97706";
    ctx.beginPath();
    ctx.moveTo((w - topW) / 2 - 8, topY);
    ctx.lineTo((w + topW) / 2 + 8, topY);
    ctx.lineTo((w + botW) / 2 + 12, botY);
    ctx.lineTo((w - botW) / 2 - 12, botY);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = "#fde68a";
    ctx.beginPath();
    ctx.moveTo((w - topW) / 2, topY);
    ctx.lineTo((w + topW) / 2, topY);
    ctx.lineTo((w + botW) / 2, botY);
    ctx.lineTo((w - botW) / 2, botY);
    ctx.closePath();
    ctx.fill();

    // Horizontal bridge planks (subtle perspective spacing)
    ctx.strokeStyle = "rgba(180, 83, 9, 0.25)";
    ctx.lineWidth = 1.5;
    for (let p = 1; p <= 8; p += 1) {
      const py = topY + Math.pow(p / 9, 1.35) * (botY - topY);
      const pw = bridgeWidthAtY(py);
      ctx.beginPath();
      ctx.moveTo((w - pw) / 2, py);
      ctx.lineTo((w + pw) / 2, py);
      ctx.stroke();
    }

    // Perspective lane dividers
    ctx.strokeStyle = "rgba(146, 64, 14, 0.4)";
    ctx.lineWidth = 2;
    for (let l = 1; l < laneCount; l += 1) {
      const tx = (w - topW) / 2 + (topW / laneCount) * l;
      const bx = (w - botW) / 2 + (botW / laneCount) * l;
      ctx.beginPath();
      ctx.moveTo(tx, topY);
      ctx.lineTo(bx, botY);
      ctx.stroke();
    }

    // 3. Silly Zombie Bosses at the Finish Line with Target Shield Numbers
    const targets = state && Array.isArray(state.targets) ? state.targets : [];
    const bossY = 56;
    const bossSpan = Math.min(280, Math.max(160, targets.length * 96));
    for (let i = 0; i < targets.length; i += 1) {
      const bx =
        targets.length === 1
          ? w / 2
          : (w - bossSpan) / 2 + (bossSpan / (targets.length - 1)) * i;
      const targetVal = targets[i];
      const isPopped = Boolean(snapshot.victoryBarrage && state.squadCount === targetVal);

      // Boss body
      ctx.fillStyle = isPopped ? "#a7f3d0" : "#84cc16";
      ctx.beginPath();
      ctx.arc(bx, bossY - 6, 20, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = "#365314";
      ctx.lineWidth = 2.5;
      ctx.stroke();

      // Googly eyes
      ctx.fillStyle = "#ffffff";
      ctx.beginPath();
      ctx.arc(bx - 7, bossY - 10, 5, 0, Math.PI * 2);
      ctx.arc(bx + 7, bossY - 10, 5, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#1e293b";
      ctx.beginPath();
      ctx.arc(bx - 6, bossY - 10, 2.2, 0, Math.PI * 2);
      ctx.arc(bx + 8, bossY - 10, 2.2, 0, Math.PI * 2);
      ctx.fill();

      // Target shield badge
      ctx.fillStyle = isPopped ? "#fef08a" : "#ef4444";
      ctx.strokeStyle = isPopped ? "#ca8a04" : "#7f1d1d";
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(bx, bossY + 18, 17, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = isPopped ? "#713f12" : "#ffffff";
      ctx.font = "bold 14px system-ui, sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(isPopped ? "POP!" : String(targetVal), bx, bossY + 18);
    }

    // 4. Dimmed 1-Row Lookahead Preview Gates (further up the bridge)
    if (state && Array.isArray(state.previewRow) && state.previewRow.length > 0) {
      const prevY = 162;
      const prevW = bridgeWidthAtY(prevY);
      const prevCount = state.previewRow.length;
      const slotW = prevW / prevCount;
      ctx.save();
      ctx.globalAlpha = snapshot.shimmerActive ? 0.92 : 0.56;
      for (let i = 0; i < prevCount; i += 1) {
        const g = state.previewRow[i];
        const pal = OP_PALETTE[g.op] || OP_PALETTE["+"];
        const cx = computeLaneCenterX(i, prevCount, prevW, w);
        const boxW = Math.max(46, slotW - 10);
        const boxH = 34;

        ctx.fillStyle = snapshot.shimmerActive ? "#fde047" : pal.fill;
        ctx.strokeStyle = snapshot.shimmerActive ? "#ca8a04" : pal.stroke;
        ctx.lineWidth = snapshot.shimmerActive ? 3 : 2;
        ctx.fillRect(cx - boxW / 2, prevY - boxH / 2, boxW, boxH);
        ctx.strokeRect(cx - boxW / 2, prevY - boxH / 2, boxW, boxH);

        ctx.fillStyle = snapshot.shimmerActive ? "#713f12" : pal.text;
        ctx.font = "bold 13px system-ui, sans-serif";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(g.label, cx, prevY);
      }
      ctx.restore();
    }

    // 5. Active Math Gates (color-coded by operator)
    if (state && Array.isArray(state.activeRow) && state.activeRow.length > 0) {
      const gateY = 264;
      const gateW = bridgeWidthAtY(gateY);
      const count = state.activeRow.length;
      const slotW = gateW / count;
      for (let i = 0; i < count; i += 1) {
        const g = state.activeRow[i];
        const pal = OP_PALETTE[g.op] || OP_PALETTE["+"];
        const cx = computeLaneCenterX(i, count, gateW, w);
        const boxW = Math.max(60, slotW - 12);
        const boxH = 52;

        ctx.fillStyle = pal.fill;
        ctx.strokeStyle = pal.stroke;
        ctx.lineWidth = 3;
        ctx.fillRect(cx - boxW / 2, gateY - boxH / 2, boxW, boxH);
        ctx.strokeRect(cx - boxW / 2, gateY - boxH / 2, boxW, boxH);

        ctx.fillStyle = pal.text;
        ctx.font = "bold 18px system-ui, sans-serif";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(g.label, cx, gateY);
      }
    }

    // 6. Autoshoot Veggie Projectiles
    const projectiles = snapshot.projectiles || [];
    for (let i = 0; i < projectiles.length; i += 1) {
      const p = projectiles[i];
      ctx.fillStyle =
        p.veggie === "carrot" ? "#f97316" : p.veggie === "tomato" ? "#ef4444" : "#15803d";
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.radius || 6, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = "#ffffff";
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }

    // 7. Clustered Veggie Squad + Bold Numeric Count Badge
    const squadY = 420;
    const squadX = snapshot.squadX;
    const squadCount = state ? state.squadCount : 0;
    const visibleMembers = Math.max(1, Math.min(9, squadCount));

    ctx.save();
    ctx.globalAlpha = snapshot.isFading ? 0.25 : 1;
    for (let m = 0; m < visibleMembers; m += 1) {
      const angle = (m / visibleMembers) * Math.PI * 2;
      const dist = m === 0 ? 0 : 18 + (m % 2) * 8;
      const mx = squadX + Math.cos(angle) * dist;
      const my = squadY + Math.sin(angle) * (dist * 0.55);
      const kind = VEGGIE_TYPES[m % VEGGIE_TYPES.length];
      ctx.fillStyle = kind === "carrot" ? "#fb923c" : kind === "tomato" ? "#f87171" : "#22c55e";
      ctx.strokeStyle = "#14532d";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(mx, my, 9, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }

    // Bold squad count badge
    ctx.fillStyle = "#14532d";
    ctx.strokeStyle = "#fef08a";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(squadX, squadY - 26, 20, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = "#ffffff";
    ctx.font = "bold 16px system-ui, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(String(squadCount), squadX, squadY - 26);
    ctx.restore();
  }

  function createController(deps) {
    const opts = deps || {};
    const engineMod = resolveEngineMod(opts.engineMod);
    const voiceMod = resolveVoiceMod(opts.voiceMod);
    const boardEl = opts.boardEl || null;
    const dryRunBarEl = opts.dryRunBarEl || null;
    const getRecognizer = typeof opts.getRecognizer === "function" ? opts.getRecognizer : () => null;
    const renderStars = typeof opts.renderStars === "function" ? opts.renderStars : () => {};
    const setMicIndicator = typeof opts.setMicIndicator === "function" ? opts.setMicIndicator : () => {};
    const playSfx = typeof opts.playSfx === "function" ? opts.playSfx : () => {};
    const onRoundWin = typeof opts.onRoundWin === "function" ? opts.onRoundWin : () => {};
    const onStopCommand = typeof opts.onStopCommand === "function" ? opts.onStopCommand : () => {};
    const fadeDurationMs =
      typeof opts.fadeDurationMs === "number" ? Math.max(0, opts.fadeDurationMs) : FADE_DURATION_MS;
    const shimmerDurationMs =
      typeof opts.shimmerDurationMs === "number" ? Math.max(0, opts.shimmerDurationMs) : SHIMMER_DURATION_MS;
    const equationPopupMs =
      typeof opts.equationPopupMs === "number" ? Math.max(0, opts.equationPopupMs) : EQUATION_POPUP_MS;
    const victoryBarrageMs =
      typeof opts.victoryBarrageMs === "number" ? Math.max(0, opts.victoryBarrageMs) : VICTORY_BARRAGE_MS;

    let state = null;
    let sessionTier = 1;
    let sessionSeed = undefined;
    let currentLaneIndex = 0;
    let squadX = CANVAS_WIDTH / 2;
    let targetSquadX = CANVAS_WIDTH / 2;
    let projectiles = [];
    let lastTickMs = 0;
    let waveElapsedMs = 0;
    let autoshootAccMs = 0;
    let fadeUntilMs = 0;
    let shimmerUntilMs = 0;
    let equationText = "";
    let equationUntilMs = 0;
    let heardText = "";
    let heardMode = "idle";
    let victoryBarrageUntilMs = 0;
    let pendingEndSummary = null;
    let endDispatched = false;
    let projectileSeq = 0;

    let domNodes = null;

    function computeLaneXForState(laneIdx) {
      const count =
        state && Array.isArray(state.activeRow) && state.activeRow.length > 0
          ? state.activeRow.length
          : state && state.tierConfig
            ? state.tierConfig.maxGates
            : 2;
      return computeLaneCenterX(laneIdx, count, bridgeWidthAtY(420), CANVAS_WIDTH);
    }

    function resetTransientVisuals(nowMs) {
      const ts = typeof nowMs === "number" ? nowMs : 0;
      currentLaneIndex = 0;
      squadX = computeLaneXForState(0);
      targetSquadX = squadX;
      projectiles = [];
      lastTickMs = ts;
      waveElapsedMs = 0;
      autoshootAccMs = 0;
      fadeUntilMs = 0;
      shimmerUntilMs = 0;
      equationText = "";
      equationUntilMs = 0;
      heardText = "";
      heardMode = "idle";
      victoryBarrageUntilMs = 0;
      pendingEndSummary = null;
      endDispatched = false;
    }

    function buildEngineWrapper() {
      return {
        getState: function () {
          return state;
        },
        getTier: function () {
          return sessionTier;
        },
        getActiveWaveGrammar: function () {
          if (!voiceMod || !state) return ["[unk]"];
          return voiceMod.buildArithmeticGrammar(state.activeRow);
        },
        getGrammar: function () {
          return buildSessionGrammar(state, voiceMod);
        },
      };
    }

    function createEngineForSession(_sessionItems, sessionConfig, extraOpts) {
      sessionTier = (sessionConfig && Number(sessionConfig.tier)) || 1;
      sessionSeed = extraOpts && extraOpts.seed !== undefined ? extraOpts.seed : undefined;
      state = engineMod.createGameState({ tier: sessionTier, seed: sessionSeed });
      resetTransientVisuals(0);
      return buildEngineWrapper();
    }

    function ensureDom() {
      if (!boardEl || domNodes) return domNodes;
      const doc = boardEl.ownerDocument || (typeof document !== "undefined" ? document : null);
      if (!doc || typeof doc.createElement !== "function") return null;

      boardEl.innerHTML = "";

      const hud = doc.createElement("div");
      hud.className = "veggie-hud-bar";

      const livesEl = doc.createElement("div");
      livesEl.className = "veggie-lives";
      livesEl.setAttribute("aria-label", "Lives remaining");
      const lifeIcons = [];
      for (let i = 0; i < 3; i += 1) {
        const icon = doc.createElement("span");
        icon.className = "veggie-life-icon";
        icon.textContent = "\u2665";
        livesEl.appendChild(icon);
        lifeIcons.push(icon);
      }

      const timerWrap = doc.createElement("div");
      timerWrap.className = "veggie-timer-wrap";
      const timerLabel = doc.createElement("div");
      timerLabel.className = "veggie-timer-label";
      const waveTag = doc.createElement("span");
      const speedTag = doc.createElement("span");
      timerLabel.appendChild(waveTag);
      timerLabel.appendChild(speedTag);

      const timerBar = doc.createElement("progress");
      timerBar.className = "veggie-timer-bar";
      timerBar.max = 1000;
      timerBar.value = 1000;
      timerBar.setAttribute("aria-label", "Wave timer");
      timerWrap.appendChild(timerLabel);
      timerWrap.appendChild(timerBar);

      const heardPill = doc.createElement("div");
      heardPill.className = "veggie-heard-pill";
      heardPill.setAttribute("aria-live", "polite");

      hud.appendChild(livesEl);
      hud.appendChild(timerWrap);
      hud.appendChild(heardPill);

      const stageWrap = doc.createElement("div");
      stageWrap.className = "veggie-stage-wrap";

      const canvas = doc.createElement("canvas");
      canvas.className = "veggie-canvas";
      canvas.width = CANVAS_WIDTH;
      canvas.height = CANVAS_HEIGHT;
      canvas.setAttribute("aria-label", "Veggie Squad bridge runner");

      const eqPopup = doc.createElement("div");
      eqPopup.className = "veggie-equation-popup";
      eqPopup.hidden = true;

      stageWrap.appendChild(canvas);
      stageWrap.appendChild(eqPopup);

      const statusBanner = doc.createElement("div");
      statusBanner.className = "veggie-status-banner";
      statusBanner.hidden = true;

      boardEl.appendChild(hud);
      boardEl.appendChild(stageWrap);
      boardEl.appendChild(statusBanner);

      domNodes = {
        hud,
        livesEl,
        lifeIcons,
        waveTag,
        speedTag,
        timerBar,
        heardPill,
        canvas,
        eqPopup,
        statusBanner,
      };
      return domNodes;
    }

    function renderDryRunBar() {
      if (!dryRunBarEl) return;
      const recognizer = getRecognizer();
      if (!recognizer || recognizer.mode !== "dry-run" || !state || state.status !== "playing") {
        dryRunBarEl.hidden = true;
        dryRunBarEl.innerHTML = "";
        return;
      }
      const doc = dryRunBarEl.ownerDocument || (typeof document !== "undefined" ? document : null);
      if (!doc || typeof doc.createElement !== "function") return;
      dryRunBarEl.hidden = false;
      dryRunBarEl.innerHTML = "";
      for (let i = 0; i < state.activeRow.length; i += 1) {
        const g = state.activeRow[i];
        const spokenList = voiceMod
          ? voiceMod.buildArithmeticGrammar([g], { includeUnk: false })
          : [];
        const phrase = spokenList[0] || g.label;
        const btn = doc.createElement("button");
        btn.type = "button";
        btn.className = "sim-btn";
        btn.textContent = phrase;
        btn.addEventListener("click", function () {
          recognizer.simulateWord(phrase);
        });
        dryRunBarEl.appendChild(btn);
      }
    }

    function getVisualState(nowMs) {
      const ts = typeof nowMs === "number" ? nowMs : lastTickMs;
      const dur = state ? state.waveDurationMs : 8000;
      const remainingRatio = Math.max(0, Math.min(1, 1 - waveElapsedMs / Math.max(1, dur)));
      const isFading = fadeUntilMs > 0 && ts < fadeUntilMs;
      const shimmerActive = shimmerUntilMs > 0 && ts < shimmerUntilMs;
      const victoryBarrage = victoryBarrageUntilMs > 0 && ts < victoryBarrageUntilMs;
      const equationVisible = Boolean(equationText && equationUntilMs > 0 && ts < equationUntilMs);
      const isSlowMo = Boolean(state && state.waveDurationMs > engineMod.BASELINE_WAVE_MS);

      return {
        status: state ? state.status : "idle",
        tier: state ? state.tier : sessionTier,
        squadCount: state ? state.squadCount : 0,
        lives: state ? state.lives : 0,
        maxLives: state ? state.maxLives : 3,
        waveIndex: state ? state.waveIndex : 0,
        totalSteps: state ? state.totalSteps : 0,
        waveDurationMs: dur,
        waveElapsedMs: waveElapsedMs,
        remainingRatio: remainingRatio,
        isSlowMo: isSlowMo,
        currentLaneIndex: currentLaneIndex,
        squadX: squadX,
        isFading: isFading,
        shimmerActive: shimmerActive,
        victoryBarrage: victoryBarrage,
        equationText: equationVisible ? equationText : "",
        heardText: heardText,
        heardMode: heardMode,
        projectileCount: projectiles.length,
        endDispatched: endDispatched,
      };
    }

    function renderBoard(nowMs) {
      if (!state) return;
      const ts = typeof nowMs === "number" ? nowMs : lastTickMs;
      const vis = getVisualState(ts);

      renderStars(state.waveIndex, Math.max(1, state.totalSteps));
      setMicIndicator(vis.isFading || vis.victoryBarrage || state.status !== "playing");

      const nodes = ensureDom();
      if (nodes) {
        for (let i = 0; i < nodes.lifeIcons.length; i += 1) {
          const alive = i < state.lives;
          if (nodes.lifeIcons[i].classList) {
            nodes.lifeIcons[i].classList.toggle("is-lost", !alive);
          } else {
            nodes.lifeIcons[i].className = alive ? "veggie-life-icon" : "veggie-life-icon is-lost";
          }
        }

        const shownWave = Math.min(state.waveIndex + 1, Math.max(1, state.totalSteps));
        nodes.waveTag.textContent = "Wave " + shownWave + "/" + Math.max(1, state.totalSteps);
        nodes.speedTag.textContent = vis.isSlowMo ? "Slow-Mo" : (state.waveDurationMs / 1000).toFixed(1) + "s";

        nodes.timerBar.value = Math.round(vis.remainingRatio * 1000);
        if (nodes.timerBar.classList) {
          nodes.timerBar.classList.toggle("is-slow-mo", vis.isSlowMo);
          nodes.timerBar.classList.toggle("is-low", vis.remainingRatio < 0.25 && !vis.isSlowMo);
        } else {
          nodes.timerBar.className =
            "veggie-timer-bar" +
            (vis.isSlowMo ? " is-slow-mo" : vis.remainingRatio < 0.25 ? " is-low" : "");
        }

        const fallbackPrompt =
          state.activeRow && state.activeRow[0]
            ? "Listening\u2026 say a gate (" + state.activeRow[0].label + ")"
            : "Listening\u2026";
        nodes.heardPill.textContent = heardText ? "Heard: " + heardText : fallbackPrompt;
        nodes.heardPill.className =
          "veggie-heard-pill" +
          (heardMode === "matched" ? " is-matched" : heardMode === "timeout" ? " is-timeout" : "");

        nodes.eqPopup.textContent = vis.equationText;
        nodes.eqPopup.hidden = !vis.equationText;

        if (state.status === "won" || state.status === "lost") {
          const sum = buildRoundSummary(state);
          nodes.statusBanner.textContent = sum.headline + " " + sum.detail;
          nodes.statusBanner.hidden = false;
        } else {
          nodes.statusBanner.textContent = "";
          nodes.statusBanner.hidden = true;
        }

        if (typeof nodes.canvas.getContext === "function") {
          const ctx = nodes.canvas.getContext("2d");
          if (ctx) {
            drawBridgeCanvas(ctx, {
              state: state,
              squadX: squadX,
              projectiles: projectiles,
              isFading: vis.isFading,
              shimmerActive: vis.shimmerActive,
              victoryBarrage: vis.victoryBarrage,
            });
          }
        }
      }

      renderDryRunBar();
    }

    function spawnProjectile(x, y, radius) {
      projectileSeq += 1;
      projectiles.push({
        x: x,
        y: y,
        radius: radius || 6,
        veggie: VEGGIE_TYPES[projectileSeq % VEGGIE_TYPES.length],
      });
    }

    function spawnVictoryBarrage() {
      const burstCount = Math.max(6, Math.min(18, state ? state.squadCount : 8));
      for (let i = 0; i < burstCount; i += 1) {
        const offset = ((i % 5) - 2) * 14;
        const yOff = Math.floor(i / 5) * 18;
        spawnProjectile(squadX + offset, 404 - yOff, 8);
      }
    }

    function dispatchEndIfReady(nowMs) {
      if (endDispatched || !pendingEndSummary) return;
      if (victoryBarrageUntilMs > 0 && nowMs < victoryBarrageUntilMs) return;
      if (fadeUntilMs > 0 && nowMs < fadeUntilMs) return;
      endDispatched = true;
      const summary = pendingEndSummary;
      const sfx = summary.status === "won" ? "veggie_victory" : "veggie_life_fade";
      const filled = summary.status === "won" ? state.lives : 0;
      onRoundWin(filled, state.maxLives || 3, sfx, summary);
    }

    function startRound(nowMs) {
      if (!state && engineMod) {
        state = engineMod.createGameState({ tier: sessionTier, seed: sessionSeed });
      }
      resetTransientVisuals(typeof nowMs === "number" ? nowMs : Date.now());
      renderBoard(lastTickMs);
    }

    function advanceRound(nowMs) {
      if (!engineMod) return;
      const nextSeed = typeof sessionSeed === "number" ? sessionSeed + 1 : undefined;
      sessionSeed = nextSeed;
      state = engineMod.createGameState({ tier: sessionTier, seed: sessionSeed });
      resetTransientVisuals(typeof nowMs === "number" ? nowMs : Date.now());
      renderBoard(lastTickMs);
    }

    function handleTick(nowMs) {
      if (!state) return;
      const ts = typeof nowMs === "number" ? nowMs : Date.now();
      const dt = lastTickMs > 0 ? Math.max(0, Math.min(1000, ts - lastTickMs)) : 0;
      lastTickMs = ts;

      // Smooth lane dash interpolation
      squadX += (targetSquadX - squadX) * 0.35;
      if (Math.abs(targetSquadX - squadX) < 0.5) squadX = targetSquadX;

      // Advance projectiles
      const dy = (PROJECTILE_SPEED_PER_SEC * dt) / 1000;
      const nextProjectiles = [];
      for (let i = 0; i < projectiles.length; i += 1) {
        const p = projectiles[i];
        p.y -= dy;
        if (p.y > 54) nextProjectiles.push(p);
      }
      projectiles = nextProjectiles;

      let isFading = false;
      if (fadeUntilMs > 0) {
        if (ts < fadeUntilMs) {
          isFading = true;
        } else {
          // Fade just completed on this tick; reform squad without charging fade dt to the next wave
          fadeUntilMs = 0;
          isFading = true;
        }
      }
      const isBarrage = victoryBarrageUntilMs > 0 && ts < victoryBarrageUntilMs;

      if (state.status === "playing") {
        if (!isFading) {
          // Continuous autoshoot down current lane
          autoshootAccMs += dt;
          if (autoshootAccMs >= AUTOSHOOT_INTERVAL_MS) {
            autoshootAccMs -= AUTOSHOOT_INTERVAL_MS;
            spawnProjectile(squadX, 392, 6);
            playSfx("veggie_launch");
          }

          // Wave countdown timer
          waveElapsedMs += dt;
          if (waveElapsedMs >= state.waveDurationMs) {
            const ev = engineMod.handleWaveTimeout(state);
            if (ev && ev.ok) {
              waveElapsedMs = 0;
              currentLaneIndex = ev.gateIndex;
              targetSquadX = computeLaneXForState(ev.gateIndex);
              squadX = targetSquadX;
              equationText = ev.equationText;
              equationUntilMs = ts + equationPopupMs;
              heardText = "Time's up!";
              heardMode = "timeout";
              fadeUntilMs = fadeDurationMs > 0 ? ts + fadeDurationMs : 0;
              playSfx("veggie_life_fade");
              if (ev.rerolled) {
                shimmerUntilMs = shimmerDurationMs > 0 ? ts + shimmerDurationMs : 0;
                playSfx("veggie_preview_shimmer");
              }
              if (state.status === "lost") {
                pendingEndSummary = buildRoundSummary(state);
              }
            }
          }
        }
      } else if (pendingEndSummary && !endDispatched) {
        if (isBarrage && dt > 0) {
          spawnProjectile(squadX + ((projectileSeq % 3) - 1) * 18, 386, 8);
        }
        dispatchEndIfReady(ts);
      }

      if (pendingEndSummary && !endDispatched) {
        dispatchEndIfReady(ts);
      }

      renderBoard(ts);
    }

    function processUtterance(payload, isPartial) {
      if (!state || state.status !== "playing") return null;
      const rawText = payload && typeof payload.text === "string" ? payload.text : "";
      if (!rawText.trim()) return null;

      const ts =
        payload && typeof payload.timestampMs === "number" && payload.timestampMs > 0
          ? payload.timestampMs
          : lastTickMs || Date.now();

      if (!isPartial && isStopUtterance(rawText)) {
        onStopCommand();
        return { matched: false, stopped: true };
      }

      // Pause command acceptance during active life-loss fade
      if (fadeUntilMs > 0 && ts < fadeUntilMs) {
        return null;
      }

      heardText = rawText.trim();
      heardMode = "listening";

      const match = voiceMod ? voiceMod.matchArithmeticUtterance(rawText, state.activeRow) : null;
      if (!match) {
        renderBoard(ts);
        return null;
      }

      const ev = engineMod.selectGate(state, match.gateIndex);
      if (!ev || !ev.ok) {
        renderBoard(ts);
        return null;
      }

      currentLaneIndex = match.gateIndex;
      targetSquadX = computeLaneXForState(match.gateIndex);
      squadX = targetSquadX;
      waveElapsedMs = 0;
      heardText = match.matchedPhrase;
      heardMode = "matched";
      equationText = ev.equationText;
      equationUntilMs = ts + equationPopupMs;

      spawnProjectile(squadX, 340, 7);
      playSfx("veggie_gate_pop");

      if (ev.rerolled) {
        shimmerUntilMs = shimmerDurationMs > 0 ? ts + shimmerDurationMs : 0;
        playSfx("veggie_preview_shimmer");
      }

      if (state.status === "won") {
        victoryBarrageUntilMs = victoryBarrageMs > 0 ? ts + victoryBarrageMs : 0;
        spawnVictoryBarrage();
        playSfx("veggie_victory");
        pendingEndSummary = buildRoundSummary(state);
        dispatchEndIfReady(ts);
      } else if (state.status === "lost") {
        playSfx("veggie_life_fade");
        pendingEndSummary = buildRoundSummary(state);
        dispatchEndIfReady(ts);
      }

      renderBoard(ts);
      return { matched: true, match: match, event: ev };
    }

    function onVoiceResult(payload) {
      return processUtterance(payload, false);
    }

    function onPartialVoiceResult(payload) {
      return processUtterance(payload, true);
    }

    function unmount() {
      state = null;
      domNodes = null;
      resetTransientVisuals(0);
      if (boardEl) {
        boardEl.innerHTML = "";
      }
      if (dryRunBarEl) {
        dryRunBarEl.hidden = true;
        dryRunBarEl.innerHTML = "";
      }
    }

    return {
      createEngineForSession: createEngineForSession,
      getEngine: function () {
        return state ? buildEngineWrapper() : null;
      },
      getState: function () {
        return state;
      },
      getVisualState: getVisualState,
      startRound: startRound,
      advanceRound: advanceRound,
      handleTick: handleTick,
      onVoiceResult: onVoiceResult,
      onPartialVoiceResult: onPartialVoiceResult,
      renderBoard: renderBoard,
      unmount: unmount,
      reset: unmount,
    };
  }

  const gRoot =
    typeof globalThis !== "undefined" ? globalThis : typeof window !== "undefined" ? window : null;

  const plugin = {
    id: id,
    boardId: "veggieBoard",
    inputMode: "voice_only",
    captureFrameSize: 4096,
    focusedGrammarOnSkipCalib: true,
    supportsPartialResults: true,
    tickIntervalMs: 50,
    createController: function (hostContext) {
      const ctx = hostContext || {};
      return createController({
        engineMod: gRoot && gRoot.Apps4KidsVeggieSquadEngine,
        voiceMod: gRoot && gRoot.Apps4KidsArithmeticVoice,
        boardEl: ctx.boardEl,
        dryRunBarEl: ctx.dryRunBarEl,
        getRecognizer: ctx.getRecognizer,
        renderStars: ctx.renderStars,
        setMicIndicator: ctx.setMicIndicator,
        playSfx: ctx.playSfx,
        onRoundWin: ctx.onRoundWin,
        onStopCommand: ctx.onStopCommand,
      });
    },
  };

  if (
    gRoot &&
    gRoot.Apps4KidsGameRegistry &&
    typeof gRoot.Apps4KidsGameRegistry.register === "function"
  ) {
    gRoot.Apps4KidsGameRegistry.register(plugin);
  }

  return {
    id: id,
    CANVAS_WIDTH: CANVAS_WIDTH,
    CANVAS_HEIGHT: CANVAS_HEIGHT,
    AUTOSHOOT_INTERVAL_MS: AUTOSHOOT_INTERVAL_MS,
    FADE_DURATION_MS: FADE_DURATION_MS,
    SHIMMER_DURATION_MS: SHIMMER_DURATION_MS,
    EQUATION_POPUP_MS: EQUATION_POPUP_MS,
    VICTORY_BARRAGE_MS: VICTORY_BARRAGE_MS,
    OP_PALETTE: OP_PALETTE,
    buildSessionGrammar: buildSessionGrammar,
    buildRoundSummary: buildRoundSummary,
    computeLaneCenterX: computeLaneCenterX,
    drawBridgeCanvas: drawBridgeCanvas,
    createController: createController,
    plugin: plugin,
  };
});
