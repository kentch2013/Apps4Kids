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
  const GATE_MAX_HP = 5;
  const AUTOSHOOT_INTERVAL_MS = 160;
  const ROUND_BREAK_DELAY_MS = 1500;
  const LIFE_LOSS_ANIM_MS = 1300;
  const PROJECTILE_SPEED_PER_SEC = 440;
  const FADE_DURATION_MS = LIFE_LOSS_ANIM_MS;
  const SHIMMER_DURATION_MS = 700;
  const EQUATION_POPUP_MS = 1400;
  const VICTORY_BARRAGE_MS = 950;
  const SHARD_DURATION_MS = 480;
  const MAX_VISUAL_VEGGIES = 100;
  const BRIDGE_TOP_Y = 88;
  const BRIDGE_BOT_Y = CANVAS_HEIGHT;
  const BRIDGE_TOP_W = 148;
  const BRIDGE_BOT_W = CANVAS_WIDTH;
  const GATE_START_Y = 128;
  const GATE_IMPACT_Y = 362;
  const TEN_CLUSTER_RING_RATIO = 0.46;
  const TEN_CLUSTER_SPRITE_SCALE = 1.18;
  const CHEERING_CRITTERS = Object.freeze(["frog", "bunny", "panda"]);
  const VEGGIE_TYPES = Object.freeze(["carrot", "broccoli", "tomato"]);
  const SPRITE_PATHS = Object.freeze({
    carrot: "../assets/visuals/veggie-squad/carrot.png",
    broccoli: "../assets/visuals/veggie-squad/broccoli.png",
    tomato: "../assets/visuals/veggie-squad/tomato.png",
    snail: "../assets/visuals/veggie-squad/snail.png",
    bridge: "../assets/visuals/veggie-squad/bridge.jpg",
  });

  const OP_PALETTE = Object.freeze({
    "+": Object.freeze({ fill: "#16a34a", stroke: "#14532d", gloss: "#86efac", text: "#ffffff" }),
    "-": Object.freeze({ fill: "#ea580c", stroke: "#7c2d12", gloss: "#fdba74", text: "#ffffff" }),
    "*": Object.freeze({ fill: "#2563eb", stroke: "#1e3a8a", gloss: "#93c5fd", text: "#ffffff" }),
    "/": Object.freeze({ fill: "#7c3aed", stroke: "#4c1d95", gloss: "#c4b5fd", text: "#ffffff" }),
  });

  function createSpriteBank(onSpriteLoaded) {
    const entries = {};
    const keys = Object.keys(SPRITE_PATHS);
    const hasImageCtor = typeof Image === "function";
    for (let i = 0; i < keys.length; i += 1) {
      const key = keys[i];
      const src = SPRITE_PATHS[key];
      const entry = { key: key, src: src, img: null, loaded: false, failed: false };
      if (hasImageCtor) {
        const img = new Image();
        entry.img = img;
        img.onload = function () {
          entry.loaded = true;
          if (typeof onSpriteLoaded === "function") onSpriteLoaded(key);
        };
        img.onerror = function () {
          entry.failed = true;
        };
        img.src = src;
      }
      entries[key] = entry;
    }
    return {
      entries: entries,
      getImage: function (key) {
        const e = entries[key];
        if (!e || !e.loaded || !e.img) return null;
        if (typeof e.img.naturalWidth === "number" && e.img.naturalWidth <= 0) return null;
        return e.img;
      },
      getLoadedCount: function () {
        let count = 0;
        for (let i = 0; i < keys.length; i += 1) {
          if (entries[keys[i]].loaded) count += 1;
        }
        return count;
      },
      total: keys.length,
    };
  }

  function decomposeBase10(count) {
    const clamped = Math.max(0, Math.min(MAX_VISUAL_VEGGIES, Math.floor(Number(count) || 0)));
    return {
      total: clamped,
      tenClusters: Math.floor(clamped / 10),
      singletons: clamped % 10,
    };
  }

  function computePedagogicalGrouping(squadCount, gate) {
    const base = Math.max(0, Math.floor(Number(squadCount) || 0));
    const op = gate && gate.op ? gate.op : "+";
    const operand = Math.max(0, Math.floor(Number(gate && gate.operand) || 0));

    let resultCount = base;
    if (op === "+") resultCount = Math.max(0, base + operand);
    else if (op === "-") resultCount = Math.max(0, base - operand);
    else if (op === "*") resultCount = Math.max(0, base * operand);
    else if (op === "/") resultCount = operand > 0 ? Math.max(0, Math.floor(base / operand)) : 0;

    const visualTotal = Math.min(MAX_VISUAL_VEGGIES, resultCount);

    if (op === "*") {
      if (visualTotal === 0 || base === 0 || operand === 0) {
        return {
          op: op,
          resultCount: resultCount,
          visualTotal: 0,
          mode: "factored_groups",
          groups: [],
          tenClusters: 0,
          singletons: 0,
        };
      }
      if (base === 10 || operand === 10) {
        const numTens = Math.min(10, base === 10 ? operand : base);
        const groups = [];
        for (let i = 0; i < numTens; i += 1) groups.push({ size: 10, circled: true });
        return {
          op: op,
          resultCount: resultCount,
          visualTotal: numTens * 10,
          mode: "factored_groups",
          groups: groups,
          tenClusters: numTens,
          singletons: 0,
        };
      }
      if (operand <= 10) {
        const maxGroups = Math.min(base, Math.floor(MAX_VISUAL_VEGGIES / Math.max(1, operand)));
        const groups = [];
        for (let i = 0; i < maxGroups; i += 1) {
          groups.push({ size: operand, circled: operand === 10 });
        }
        return {
          op: op,
          resultCount: resultCount,
          visualTotal: maxGroups * operand,
          mode: "factored_groups",
          groups: groups,
          tenClusters: operand === 10 ? maxGroups : 0,
          singletons: 0,
        };
      }
    }

    const b10 = decomposeBase10(visualTotal);
    const groups = [];
    for (let i = 0; i < b10.tenClusters; i += 1) groups.push({ size: 10, circled: true });
    if (b10.singletons > 0) groups.push({ size: b10.singletons, circled: false });
    return {
      op: op,
      resultCount: resultCount,
      visualTotal: visualTotal,
      mode: op === "/" ? "equal_share" : op === "*" ? "factored_groups" : "base10_clusters",
      groups: groups,
      tenClusters: b10.tenClusters,
      singletons: b10.singletons,
    };
  }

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
    const bossesDefeated = state ? Number(state.bossesDefeated) || 0 : 0;
    const targetBosses = state ? Number(state.targetBosses) || 3 : 3;
    if (won) {
      return {
        status: "won",
        headline: "Boss Shield Popped!",
        detail:
          "Bosses: " +
          bossesDefeated +
          "/" +
          targetBosses +
          " \u00b7 Final Squad: " +
          squad +
          " \u00b7 Lives Left: " +
          lives +
          "/" +
          (state.maxLives || 3),
        squadCount: squad,
        livesRemaining: lives,
        bossesDefeated: bossesDefeated,
        targetBosses: targetBosses,
        cheeringCritters: CHEERING_CRITTERS.slice(),
      };
    }
    return {
      status: "lost",
      headline: "Nice Try, Veggie Squad!",
      detail:
        lives <= 0
          ? "Bosses: " +
            bossesDefeated +
            "/" +
            targetBosses +
            " \u00b7 Out of lives \u2014 let's run the bridge again!"
          : "Final Squad: " + squad + " (Targets: " + targets + ")",
      squadCount: squad,
      livesRemaining: lives,
      bossesDefeated: bossesDefeated,
      targetBosses: targetBosses,
      cheeringCritters: CHEERING_CRITTERS.slice(),
    };
  }

  function computeLaneCenterX(laneIndex, laneCount, widthAtY, canvasWidth) {
    const count = Math.max(1, Number(laneCount) || 3);
    const idx = Math.max(0, Math.min(count - 1, Number(laneIndex) || 0));
    const leftEdge = (canvasWidth - widthAtY) / 2;
    const laneW = widthAtY / count;
    return leftEdge + laneW * (idx + 0.5);
  }

  function bridgeWidthAtY(y) {
    const t = Math.max(0, Math.min(1, (y - BRIDGE_TOP_Y) / (BRIDGE_BOT_Y - BRIDGE_TOP_Y)));
    return BRIDGE_TOP_W + (BRIDGE_BOT_W - BRIDGE_TOP_W) * t;
  }

  function computeGateY(waveElapsedMs, waveDurationMs) {
    const dur = Number(waveDurationMs) || 0;
    const elapsed = Number(waveElapsedMs) || 0;
    const progress = Math.max(0, Math.min(1, dur > 0 ? elapsed / dur : 0));
    return GATE_START_Y + (GATE_IMPACT_Y - GATE_START_Y) * progress;
  }

  function traceRoundedRect(ctx, x, y, width, height, radius) {
    const r = Math.max(0, Math.min(radius, width / 2, height / 2));
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.lineTo(x + width - r, y);
    if (typeof ctx.quadraticCurveTo === "function") {
      ctx.quadraticCurveTo(x + width, y, x + width, y + r);
      ctx.lineTo(x + width, y + height - r);
      ctx.quadraticCurveTo(x + width, y + height, x + width - r, y + height);
      ctx.lineTo(x + r, y + height);
      ctx.quadraticCurveTo(x, y + height, x, y + height - r);
      ctx.lineTo(x, y + r);
      ctx.quadraticCurveTo(x, y, x + r, y);
    } else {
      ctx.lineTo(x + width, y);
      ctx.lineTo(x + width, y + height);
      ctx.lineTo(x, y + height);
    }
    ctx.closePath();
  }

  function drawVeggieSprite(ctx, spriteBank, kind, cx, cy, size) {
    const img = spriteBank && typeof spriteBank.getImage === "function" ? spriteBank.getImage(kind) : null;
    if (img && typeof ctx.drawImage === "function") {
      ctx.drawImage(img, cx - size / 2, cy - size / 2, size, size);
      return;
    }
    const r = Math.max(3, size * 0.42);
    ctx.fillStyle = kind === "carrot" ? "#fb923c" : kind === "tomato" ? "#ef4444" : "#22c55e";
    ctx.strokeStyle = "#14532d";
    ctx.lineWidth = Math.max(1, size * 0.1);
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }

  function drawCircledTenCluster(ctx, spriteBank, cx, cy, radius, veggieSize, baseIndex, showPip) {
    // Glowing unmistakable circle around tight 10-veggie formation
    ctx.save();
    ctx.fillStyle = showPip ? "rgba(254, 240, 138, 0.34)" : "rgba(255, 255, 255, 0.22)";
    ctx.strokeStyle = showPip ? "#fde047" : "#fef08a";
    ctx.lineWidth = showPip ? 2.6 : 1.8;
    ctx.beginPath();
    ctx.arc(cx, cy, radius, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // 1 center + 9 tightly packed shoulder-to-shoulder ring = exact 10 veggies
    const packedSize = veggieSize * TEN_CLUSTER_SPRITE_SCALE;
    drawVeggieSprite(ctx, spriteBank, VEGGIE_TYPES[baseIndex % 3], cx, cy, packedSize);
    const ringR = radius * TEN_CLUSTER_RING_RATIO;
    for (let k = 0; k < 9; k += 1) {
      const ang = (k / 9) * Math.PI * 2 - Math.PI / 2;
      const vx = cx + Math.cos(ang) * ringR;
      const vy = cy + Math.sin(ang) * ringR;
      drawVeggieSprite(ctx, spriteBank, VEGGIE_TYPES[(baseIndex + k + 1) % 3], vx, vy, packedSize);
    }

    // "10" rim pip badge on player squad clusters
    if (showPip) {
      const pipX = cx + radius * 0.72;
      const pipY = cy - radius * 0.72;
      ctx.fillStyle = "#14532d";
      ctx.strokeStyle = "#fde047";
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(pipX, pipY, 8.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = "#fef08a";
      ctx.font = "bold 9px system-ui, sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText("10", pipX, pipY);
    }
    ctx.restore();
  }

  function drawGhostlyGroup(ctx, spriteBank, group, cx, cy, maxW, maxH, baseIndex) {
    const size = Math.max(0, group.size || 0);
    if (size === 0) return;

    if (group.circled && size === 10) {
      const r = Math.max(9, Math.min(maxW * 0.45, maxH * 0.45, 17));
      const vSize = Math.max(6, Math.min(10, r * 0.54));
      drawCircledTenCluster(ctx, spriteBank, cx, cy, r, vSize, baseIndex, false);
      return;
    }

    const cols = size <= 2 ? size : size <= 4 ? 2 : size <= 6 ? 3 : Math.min(4, Math.ceil(Math.sqrt(size)));
    const rows = Math.ceil(size / cols);
    const cellW = Math.min(13, maxW / Math.max(1, cols));
    const cellH = Math.min(13, maxH / Math.max(1, rows));
    const vSize = Math.max(6, Math.min(12, Math.min(cellW, cellH) * 0.92));

    // Light dashed enclosure for factored equal groups (size > 1)
    if (size > 1 && group.enclose) {
      const boxW = Math.min(maxW, cols * cellW + 4);
      const boxH = Math.min(maxH, rows * cellH + 4);
      ctx.save();
      ctx.fillStyle = "rgba(255, 255, 255, 0.14)";
      ctx.strokeStyle = "rgba(254, 240, 138, 0.75)";
      ctx.lineWidth = 1.2;
      if (typeof ctx.setLineDash === "function") ctx.setLineDash([3, 2]);
      traceRoundedRect(ctx, cx - boxW / 2, cy - boxH / 2, boxW, boxH, 6);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }

    for (let i = 0; i < size; i += 1) {
      const r = Math.floor(i / cols);
      const c = i % cols;
      const itemsInRow = r === rows - 1 ? size - r * cols : cols;
      const vx = cx + (c - (itemsInRow - 1) / 2) * cellW;
      const vy = cy + (r - (rows - 1) / 2) * cellH;
      drawVeggieSprite(ctx, spriteBank, VEGGIE_TYPES[(baseIndex + i) % 3], vx, vy, vSize);
    }
  }

  function drawGhostlyLanePreview(ctx, spriteBank, squadCount, gate, laneLeft, laneW, topY, height, laneSeed) {
    const grouping = computePedagogicalGrouping(squadCount, gate);
    if (!grouping || grouping.visualTotal <= 0) return;

    const padX = 3;
    const padY = 3;
    const innerLeft = laneLeft + padX;
    const innerW = Math.max(8, laneW - padX * 2);
    const innerTop = topY + padY;
    const innerH = Math.max(8, height - padY * 2);
    const centerX = innerLeft + innerW / 2;

    ctx.save();
    if (typeof ctx.rect === "function" && typeof ctx.clip === "function") {
      ctx.beginPath();
      ctx.rect(innerLeft, innerTop, innerW, innerH);
      ctx.clip();
    }
    ctx.globalAlpha = 0.56;

    const groups = grouping.groups || [];
    const gCount = groups.length;
    if (gCount > 0) {
      const cols = gCount === 1 ? 1 : gCount <= 4 ? 2 : gCount <= 6 ? 2 : 3;
      const rows = Math.ceil(gCount / cols);
      const slotW = innerW / cols;
      const slotH = innerH / rows;
      const enclose = grouping.mode === "factored_groups" && gCount > 1;
      for (let i = 0; i < gCount; i += 1) {
        const r = Math.floor(i / cols);
        const c = i % cols;
        const itemsInRow = r === rows - 1 ? gCount - r * cols : cols;
        const gx = centerX + (c - (itemsInRow - 1) / 2) * slotW;
        const gy = innerTop + (r + 0.5) * slotH;
        const grp = { size: groups[i].size, circled: groups[i].circled, enclose: enclose };
        drawGhostlyGroup(ctx, spriteBank, grp, gx, gy, slotW - 3, slotH - 3, laneSeed + i * 3);
      }
    }

    ctx.restore();
  }

  function drawBridgeCanvas(ctx, snapshot) {
    if (!ctx || typeof ctx.clearRect !== "function") return;
    const w = CANVAS_WIDTH;
    const h = CANVAS_HEIGHT;
    const state = snapshot.state;
    const spriteBank = snapshot.spriteBank || null;
    const animTimeMs = typeof snapshot.animTimeMs === "number" ? snapshot.animTimeMs : 0;
    const laneCount =
      state && Array.isArray(state.activeRow) && state.activeRow.length > 0
        ? state.activeRow.length
        : state && state.tierConfig
          ? state.tierConfig.maxGates
          : 3;

    const waveProgress =
      typeof snapshot.waveProgress === "number"
        ? Math.max(0, Math.min(1, snapshot.waveProgress))
        : 0;
    const gateY =
      typeof snapshot.gateY === "number" ? snapshot.gateY : computeGateY(waveProgress, 1);
    const inRoundBreakDelay = Boolean(snapshot.inRoundBreakDelay);
    const inLifeLossAnim = Boolean(snapshot.inLifeLossAnim || snapshot.isFading);
    const lifeLossProgress =
      typeof snapshot.lifeLossAnimProgress === "number"
        ? Math.max(0, Math.min(1, snapshot.lifeLossAnimProgress))
        : inLifeLossAnim
          ? 0.25
          : 0;

    ctx.clearRect(0, 0, w, h);
    ctx.save();
    if (inLifeLossAnim && lifeLossProgress < 0.38 && typeof ctx.translate === "function") {
      const shakeAmp = (1 - lifeLossProgress / 0.38) * 7;
      const shakeX = Math.sin(lifeLossProgress * 42) * shakeAmp;
      const shakeY = Math.cos(lifeLossProgress * 34) * (shakeAmp * 0.5);
      ctx.translate(shakeX, shakeY);
    }

    // 1. Deep-Horizon Sunny Garden Arcade + Meadow Stream Bridge Backdrop
    const topY = BRIDGE_TOP_Y;
    const botY = BRIDGE_BOT_Y;
    const topW = bridgeWidthAtY(topY);
    const botW = bridgeWidthAtY(botY);
    const bridgeImg = spriteBank && typeof spriteBank.getImage === "function" ? spriteBank.getImage("bridge") : null;

    if (bridgeImg && typeof ctx.drawImage === "function") {
      // Center-crop bridge.jpg (1280x720) so finish arch is centered & bridge fills 100% bottom width
      const srcW = Math.min(bridgeImg.naturalWidth || 1280, Math.round((bridgeImg.naturalWidth || 1280) * 0.72));
      const srcX = Math.round(((bridgeImg.naturalWidth || 1280) - srcW) / 2);
      ctx.drawImage(bridgeImg, srcX, 0, srcW, bridgeImg.naturalHeight || 720, 0, 0, w, h);
    } else {
      ctx.fillStyle = "#7dd3fc";
      ctx.fillRect(0, 0, w, 108);
      ctx.fillStyle = "#86efac";
      ctx.fillRect(0, 94, w, h - 94);
      ctx.fillStyle = "#38bdf8";
      ctx.fillRect(0, 114, w, 82);

      // Wooden bridge trapezoid (deep horizon -> 100% full bottom width)
      ctx.fillStyle = "#92400e";
      ctx.beginPath();
      ctx.moveTo((w - topW) / 2 - 6, topY);
      ctx.lineTo((w + topW) / 2 + 6, topY);
      ctx.lineTo((w + botW) / 2 + 6, botY);
      ctx.lineTo((w - botW) / 2 - 6, botY);
      ctx.closePath();
      ctx.fill();

      ctx.fillStyle = "#eab366";
      ctx.beginPath();
      ctx.moveTo((w - topW) / 2, topY);
      ctx.lineTo((w + topW) / 2, topY);
      ctx.lineTo((w + botW) / 2, botY);
      ctx.lineTo((w - botW) / 2, botY);
      ctx.closePath();
      ctx.fill();

      // Horizontal planks
      ctx.strokeStyle = "rgba(120, 53, 15, 0.28)";
      ctx.lineWidth = 1.5;
      for (let p = 1; p <= 10; p += 1) {
        const py = topY + Math.pow(p / 11, 1.35) * (botY - topY);
        const pw = bridgeWidthAtY(py);
        ctx.beginPath();
        ctx.moveTo((w - pw) / 2, py);
        ctx.lineTo((w + pw) / 2, py);
        ctx.stroke();
      }
    }

    // Subtle left-to-right animated water shimmer on left & right stream banks
    ctx.save();
    ctx.strokeStyle = "rgba(255, 255, 255, 0.42)";
    ctx.lineWidth = 2;
    const flowPhase = (animTimeMs * 0.025) % 44;
    for (let s = 0; s < 4; s += 1) {
      const sy = 124 + s * 16;
      const bw = bridgeWidthAtY(sy);
      const leftBankMax = (w - bw) / 2 - 8;
      const rightBankMin = (w + bw) / 2 + 8;
      if (leftBankMax > 14) {
        const lx = ((s * 17 + flowPhase) % Math.max(12, leftBankMax - 12));
        ctx.beginPath();
        ctx.moveTo(lx, sy);
        ctx.lineTo(Math.min(leftBankMax, lx + 16), sy);
        ctx.stroke();
      }
      if (w - rightBankMin > 14) {
        const rx = rightBankMin + ((s * 19 + flowPhase) % Math.max(12, w - rightBankMin - 14));
        ctx.beginPath();
        ctx.moveTo(rx, sy);
        ctx.lineTo(Math.min(w - 4, rx + 16), sy);
        ctx.stroke();
      }
    }
    ctx.restore();

    // Clearly marked dashed perspective lane divider lines (finish arch -> bottom edge)
    ctx.save();
    for (let l = 1; l < laneCount; l += 1) {
      const tx = (w - topW) / 2 + (topW / laneCount) * l;
      const bx = (w - botW) / 2 + (botW / laneCount) * l;

      ctx.strokeStyle = "rgba(69, 26, 3, 0.55)";
      ctx.lineWidth = 4;
      if (typeof ctx.setLineDash === "function") ctx.setLineDash([8, 6]);
      ctx.beginPath();
      ctx.moveTo(tx, topY);
      ctx.lineTo(bx, botY);
      ctx.stroke();

      ctx.strokeStyle = "rgba(254, 249, 195, 0.9)";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(tx, topY);
      ctx.lineTo(bx, botY);
      ctx.stroke();
    }
    if (typeof ctx.setLineDash === "function") ctx.setLineDash([]);
    ctx.restore();

    // 2. Cheeky Garden Snails perched at the Finish-Line Arch with Gold Target Shields
    const targets = state && Array.isArray(state.targets) ? state.targets : [];
    const bossY = 52;
    const bossSpan = Math.min(260, Math.max(140, targets.length * 88));
    const snailImg = spriteBank && typeof spriteBank.getImage === "function" ? spriteBank.getImage("snail") : null;
    for (let i = 0; i < targets.length; i += 1) {
      const bx =
        targets.length === 1
          ? w / 2
          : (w - bossSpan) / 2 + (bossSpan / (targets.length - 1)) * i;
      const bob = Math.sin(animTimeMs * 0.004 + i * 1.4) * 1.6;
      const by = bossY + bob;
      const targetVal = targets[i];
      const isPopped = Boolean(snapshot.victoryBarrage && state.squadCount === targetVal);

      if (snailImg && typeof ctx.drawImage === "function") {
        const sw = 68;
        const sh = 72;
        ctx.save();
        if (isPopped) ctx.globalAlpha = 0.55;
        ctx.drawImage(snailImg, bx - sw / 2, by - sh / 2, sw, sh);
        ctx.restore();
      } else {
        // Fallback procedural snail & gold shield
        ctx.fillStyle = isPopped ? "#a7f3d0" : "#a855f7";
        ctx.beginPath();
        ctx.arc(bx, by - 4, 19, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = "#4c1d95";
        ctx.lineWidth = 2.2;
        ctx.stroke();

        ctx.fillStyle = isPopped ? "#fef08a" : "#f59e0b";
        ctx.strokeStyle = "#78350f";
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.arc(bx, by + 15, 16, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }

      // Bold high-contrast target numeral centered on the snail's gold shield
      const shieldY = by + 15;
      ctx.font = "900 16px system-ui, sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      if (typeof ctx.strokeText === "function") {
        ctx.strokeStyle = isPopped ? "#fef08a" : "#451a03";
        ctx.lineWidth = 3.5;
        ctx.strokeText(isPopped ? "POP!" : String(targetVal), bx, shieldY);
      }
      ctx.fillStyle = isPopped ? "#14532d" : "#ffffff";
      ctx.fillText(isPopped ? "POP!" : String(targetVal), bx, shieldY);
    }

    // Subtle danger threshold line near player squad (brightens when waveProgress > 0.72)
    ctx.save();
    const dangerW = bridgeWidthAtY(GATE_IMPACT_Y);
    const dangerActive = waveProgress > 0.72 && !inRoundBreakDelay && !inLifeLossAnim;
    ctx.strokeStyle = dangerActive ? "rgba(239, 68, 68, 0.85)" : "rgba(251, 191, 36, 0.35)";
    ctx.lineWidth = dangerActive ? 3 : 2;
    if (typeof ctx.setLineDash === "function") ctx.setLineDash([7, 5]);
    ctx.beginPath();
    ctx.moveTo((w - dangerW) / 2 + 6, GATE_IMPACT_Y);
    ctx.lineTo((w + dangerW) / 2 - 6, GATE_IMPACT_Y);
    ctx.stroke();
    if (typeof ctx.setLineDash === "function") ctx.setLineDash([]);
    ctx.restore();

    // 3. Dimmed 1-Row Lookahead Preview Gates (near horizon)
    if (state && Array.isArray(state.previewRow) && state.previewRow.length > 0) {
      const prevY = 104;
      const prevW = bridgeWidthAtY(prevY);
      const prevCount = state.previewRow.length;
      const slotW = prevW / prevCount;
      ctx.save();
      ctx.globalAlpha = snapshot.shimmerActive ? 0.94 : 0.6;
      for (let i = 0; i < prevCount; i += 1) {
        const g = state.previewRow[i];
        const pal = OP_PALETTE[g.op] || OP_PALETTE["+"];
        const cx = computeLaneCenterX(i, prevCount, prevW, w);
        const boxW = Math.max(38, slotW - 8);
        const boxH = 22;

        ctx.fillStyle = snapshot.shimmerActive ? "#fde047" : pal.fill;
        ctx.strokeStyle = snapshot.shimmerActive ? "#ca8a04" : pal.stroke;
        ctx.lineWidth = snapshot.shimmerActive ? 2.5 : 1.8;
        traceRoundedRect(ctx, cx - boxW / 2, prevY - boxH / 2, boxW, boxH, 7);
        ctx.fill();
        ctx.stroke();

        ctx.fillStyle = snapshot.shimmerActive ? "#713f12" : pal.text;
        ctx.font = "bold 11px system-ui, sans-serif";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(g.label, cx, prevY);
      }
      ctx.restore();
    }

    const activeBoxH = Math.round(38 + waveProgress * 20);
    const activeGateTop = gateY - activeBoxH / 2;

    // 4. Pedagogical Ghostly Lane Result Previews (strictly bounded behind each descending gate)
    if (!inRoundBreakDelay && !snapshot.victoryBarrage && state && Array.isArray(state.activeRow) && state.activeRow.length > 0) {
      const ghostHeight = Math.round(44 + waveProgress * 32);
      const ghostTop = Math.max(BRIDGE_TOP_Y + 2, activeGateTop - ghostHeight - 4);
      const ghostMidY = ghostTop + ghostHeight / 2;
      const ghostBridgeW = bridgeWidthAtY(ghostMidY);
      const count = state.activeRow.length;
      const laneW = ghostBridgeW / count;
      const bridgeLeft = (w - ghostBridgeW) / 2;
      for (let i = 0; i < count; i += 1) {
        drawGhostlyLanePreview(
          ctx,
          spriteBank,
          state.squadCount,
          state.activeRow[i],
          bridgeLeft + laneW * i,
          laneW,
          ghostTop,
          ghostHeight,
          i * 7
        );
      }
    }

    // 5. Active Descending Chunky Jelly-Glass Math Gates
    if (!inRoundBreakDelay && !snapshot.victoryBarrage && state && Array.isArray(state.activeRow) && state.activeRow.length > 0) {
      const gateW = bridgeWidthAtY(gateY);
      const count = state.activeRow.length;
      const slotW = gateW / count;
      const gateHpArr = Array.isArray(snapshot.gateHp) ? snapshot.gateHp : null;
      const maxHp = Math.max(1, Number(snapshot.gateMaxHp) || GATE_MAX_HP);
      const targetLane = typeof snapshot.answeredLaneIndex === "number" ? snapshot.answeredLaneIndex : -1;

      for (let i = 0; i < count; i += 1) {
        const g = state.activeRow[i];
        const pal = OP_PALETTE[g.op] || OP_PALETTE["+"];
        const cx = computeLaneCenterX(i, count, gateW, w);
        const boxW = Math.max(44, slotW - 10);
        const boxH = activeBoxH;
        const left = cx - boxW / 2;
        const top = gateY - boxH / 2;
        const hp = gateHpArr && typeof gateHpArr[i] === "number" ? gateHpArr[i] : maxHp;
        const isTargeted = targetLane === i;

        // Chunky bevel base
        ctx.fillStyle = pal.stroke;
        traceRoundedRect(ctx, left, top + 3, boxW, boxH, 12);
        ctx.fill();

        // Translucent jelly-glass body
        ctx.save();
        ctx.globalAlpha = 0.9;
        ctx.fillStyle = pal.fill;
        ctx.strokeStyle = isTargeted ? "#fde047" : pal.stroke;
        ctx.lineWidth = isTargeted ? 3.2 : 2.5;
        traceRoundedRect(ctx, left, top, boxW, boxH - 2, 12);
        ctx.fill();
        ctx.stroke();

        // Top specular glass highlight bar
        ctx.fillStyle = "rgba(255, 255, 255, 0.34)";
        traceRoundedRect(ctx, left + 5, top + 4, Math.max(8, boxW - 10), 9, 4);
        ctx.fill();

        // Crack lines + HP progress bar when damaged
        if (hp < maxHp) {
          const dmgSteps = Math.max(1, maxHp - hp);
          ctx.strokeStyle = "rgba(255, 255, 255, 0.8)";
          ctx.lineWidth = 1.6;
          for (let c = 0; c < dmgSteps; c += 1) {
            const sx = left + boxW * (0.22 + c * 0.16);
            ctx.beginPath();
            ctx.moveTo(sx, top + 6);
            ctx.lineTo(sx + 6, top + boxH * 0.48);
            ctx.lineTo(sx - 4, top + boxH - 10);
            ctx.stroke();
          }

          const barW = Math.max(14, boxW - 14);
          const barX = left + (boxW - barW) / 2;
          const barY = top + boxH - 8;
          ctx.fillStyle = "rgba(15, 23, 42, 0.72)";
          ctx.fillRect(barX, barY, barW, 4);
          ctx.fillStyle = "#fde047";
          ctx.fillRect(barX, barY, barW * Math.max(0, Math.min(1, hp / maxHp)), 4);
        }
        ctx.restore();

        const fontSize = Math.round(14 + waveProgress * 4);
        ctx.font = "900 " + fontSize + "px system-ui, sans-serif";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        if (typeof ctx.strokeText === "function") {
          ctx.strokeStyle = pal.stroke;
          ctx.lineWidth = 3;
          ctx.strokeText(g.label, cx, gateY + 1);
        }
        ctx.fillStyle = pal.text;
        ctx.fillText(g.label, cx, gateY + 1);
      }
    }

    // 6. Juicy Shatter Glass Shards
    const shards = snapshot.shards || [];
    for (let i = 0; i < shards.length; i += 1) {
      const sh = shards[i];
      if (sh.alpha <= 0.02) continue;
      ctx.save();
      ctx.globalAlpha = Math.max(0, Math.min(1, sh.alpha));
      ctx.fillStyle = sh.color || "#fde047";
      ctx.strokeStyle = "rgba(255, 255, 255, 0.85)";
      ctx.lineWidth = 1;
      const sz = sh.size || 6;
      ctx.beginPath();
      ctx.moveTo(sh.x, sh.y - sz);
      ctx.lineTo(sh.x + sz * 0.75, sh.y);
      ctx.lineTo(sh.x, sh.y + sz);
      ctx.lineTo(sh.x - sz * 0.75, sh.y);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }

    // 7. Autoshoot Veggie Projectiles
    const projectiles = snapshot.projectiles || [];
    for (let i = 0; i < projectiles.length; i += 1) {
      const p = projectiles[i];
      const pSize = (p.radius || 6) * 2.4;
      drawVeggieSprite(ctx, spriteBank, p.veggie || "carrot", p.x, p.y, pSize);
    }

    // 8. Exact 1-to-1 Player Veggie Squad + Tight Circled 10-Clusters + Bold Numeric Badge
    const squadY = 424;
    const squadX = snapshot.squadX;
    const squadCount = state ? state.squadCount : 0;
    const b10 = decomposeBase10(squadCount);

    ctx.save();
    ctx.globalAlpha = inLifeLossAnim
      ? 0.32 + Math.abs(Math.sin(lifeLossProgress * Math.PI * 5)) * 0.55
      : 1;

    const tenCount = b10.tenClusters;
    const singleCount = b10.singletons;

    if (tenCount > 0) {
      const clusterCols = tenCount <= 3 ? tenCount : Math.min(5, Math.ceil(tenCount / 2));
      const clusterRows = Math.ceil(tenCount / clusterCols);
      const clusterR = tenCount <= 2 ? 25 : tenCount <= 4 ? 21 : 18;
      const vSize = tenCount <= 2 ? 15 : tenCount <= 4 ? 12 : 10;
      const stepX = clusterR * 2 + 10;
      const stepY = clusterR * 2 + 8;
      const totalW = clusterCols * stepX;
      const anchorX = Math.max(totalW / 2 + 12, Math.min(w - totalW / 2 - 12, squadX));
      const baseCy = singleCount > 0 && tenCount >= 3 ? squadY - 12 : squadY + 4;

      for (let c = 0; c < tenCount; c += 1) {
        const row = Math.floor(c / clusterCols);
        const col = c % clusterCols;
        const rowItems = row === clusterRows - 1 ? tenCount - row * clusterCols : clusterCols;
        const cx = anchorX + (col - (rowItems - 1) / 2) * stepX;
        const cy = baseCy + (row - (clusterRows - 1) / 2) * stepY + Math.sin(animTimeMs * 0.005 + c) * 1.4;
        drawCircledTenCluster(ctx, spriteBank, cx, cy, clusterR, vSize, c * 10, true);
      }

      // Render lone singletons clearly outside the circled 10-clusters
      if (singleCount > 0) {
        const sSize = 18;
        const sGap = 20;
        const sRowY = Math.min(h - 16, baseCy + (clusterRows * stepY) / 2 + 14);
        const sTotalW = singleCount * sGap;
        const sAnchorX = Math.max(sTotalW / 2 + 14, Math.min(w - sTotalW / 2 - 14, squadX));
        for (let s = 0; s < singleCount; s += 1) {
          const sx = sAnchorX + (s - (singleCount - 1) / 2) * sGap;
          const sy = sRowY + Math.sin(animTimeMs * 0.006 + s) * 1.6;
          drawVeggieSprite(ctx, spriteBank, VEGGIE_TYPES[(tenCount * 10 + s) % 3], sx, sy, sSize);
        }
      }
    } else if (singleCount > 0) {
      // Exact 1-to-1 Classic Garden Trio formation (1..9 singletons)
      const cols = singleCount <= 3 ? singleCount : singleCount <= 6 ? 3 : 5;
      const rows = Math.ceil(singleCount / cols);
      const sSize = singleCount <= 4 ? 26 : 22;
      const stepX = sSize + 2;
      const stepY = sSize - 2;
      const totalW = cols * stepX;
      const anchorX = Math.max(totalW / 2 + 14, Math.min(w - totalW / 2 - 14, squadX));
      for (let s = 0; s < singleCount; s += 1) {
        const row = Math.floor(s / cols);
        const col = s % cols;
        const rowItems = row === rows - 1 ? singleCount - row * cols : cols;
        const sx = anchorX + (col - (rowItems - 1) / 2) * stepX;
        const sy = squadY + 6 + (row - (rows - 1) / 2) * stepY + Math.sin(animTimeMs * 0.006 + s) * 1.8;
        drawVeggieSprite(ctx, spriteBank, VEGGIE_TYPES[s % 3], sx, sy, sSize);
      }
    }

    // Bold squad count badge
    const badgeX = Math.max(26, Math.min(w - 26, squadX));
    const badgeY = tenCount >= 4 ? 356 : 374;
    ctx.fillStyle = "#0f172a";
    ctx.strokeStyle = "#fde047";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(badgeX, badgeY, 20, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = "#ffffff";
    ctx.font = "900 16px system-ui, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(String(squadCount), badgeX, badgeY);
    ctx.restore();

    // 9. Gate-Impact Life-Loss Overlay (red flash + shockwave ring + "-1 Life!" badge)
    if (inLifeLossAnim) {
      ctx.save();
      const flashAlpha = Math.max(0, (1 - lifeLossProgress) * 0.28);
      if (flashAlpha > 0.01) {
        ctx.fillStyle = "rgba(239, 68, 68, " + flashAlpha.toFixed(3) + ")";
        ctx.fillRect(0, 0, w, h);
      }

      const ringAlpha = Math.max(0, (1 - lifeLossProgress) * 0.9);
      const ringR = 18 + lifeLossProgress * 86;
      ctx.strokeStyle = "rgba(248, 113, 113, " + ringAlpha.toFixed(3) + ")";
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(squadX, 412, ringR, 0, Math.PI * 2);
      ctx.stroke();

      const textY = 352 - lifeLossProgress * 34;
      ctx.font = "900 18px system-ui, sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      if (typeof ctx.strokeText === "function") {
        ctx.strokeStyle = "#450a0a";
        ctx.lineWidth = 4;
        ctx.strokeText("-1 Life!", squadX, textY);
      }
      ctx.fillStyle = "#fecaca";
      ctx.fillText("-1 Life!", squadX, textY);
      ctx.restore();
    }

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
    const gateMaxHp =
      typeof opts.gateMaxHp === "number" ? Math.max(1, Math.floor(opts.gateMaxHp)) : GATE_MAX_HP;
    const autoshootIntervalMs =
      typeof opts.autoshootIntervalMs === "number"
        ? Math.max(10, opts.autoshootIntervalMs)
        : AUTOSHOOT_INTERVAL_MS;
    const roundBreakDelayMs =
      typeof opts.roundBreakDelayMs === "number"
        ? Math.max(0, opts.roundBreakDelayMs)
        : ROUND_BREAK_DELAY_MS;
    const lifeLossAnimMs =
      typeof opts.lifeLossAnimMs === "number"
        ? Math.max(0, opts.lifeLossAnimMs)
        : typeof opts.fadeDurationMs === "number"
          ? Math.max(0, opts.fadeDurationMs)
          : LIFE_LOSS_ANIM_MS;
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
    let answeredLaneIndex = -1;
    let gateHp = [];
    let squadX = CANVAS_WIDTH / 2;
    let targetSquadX = CANVAS_WIDTH / 2;
    let projectiles = [];
    let shards = [];
    let lastTickMs = 0;
    let animTimeMs = 0;
    const spriteBank = createSpriteBank(function () {
      if (state) renderBoard(lastTickMs);
    });
    let waveElapsedMs = 0;
    let autoshootAccMs = 0;
    let roundBreakUntilMs = 0;
    let lifeLossAnimStartMs = 0;
    let lifeLossAnimUntilMs = 0;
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

    function initGateHpForState() {
      if (state && Array.isArray(state.activeRow) && state.activeRow.length > 0) {
        gateHp = state.activeRow.map(function () {
          return gateMaxHp;
        });
      } else {
        gateHp = [];
      }
    }

    function computeLaneXForState(laneIdx) {
      const count =
        state && Array.isArray(state.activeRow) && state.activeRow.length > 0
          ? state.activeRow.length
          : state && state.tierConfig
            ? state.tierConfig.maxGates
            : 3;
      return computeLaneCenterX(laneIdx, count, bridgeWidthAtY(420), CANVAS_WIDTH);
    }

    function resetTransientVisuals(nowMs) {
      const ts = typeof nowMs === "number" ? nowMs : 0;
      currentLaneIndex = 0;
      answeredLaneIndex = -1;
      initGateHpForState();
      squadX = computeLaneXForState(0);
      targetSquadX = squadX;
      projectiles = [];
      shards = [];
      lastTickMs = ts;
      animTimeMs = 0;
      waveElapsedMs = 0;
      autoshootAccMs = 0;
      roundBreakUntilMs = 0;
      lifeLossAnimStartMs = 0;
      lifeLossAnimUntilMs = 0;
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

      const bossPill = doc.createElement("span");
      bossPill.className = "veggie-boss-pill";
      bossPill.setAttribute("aria-label", "Boss progress");

      const heardPill = doc.createElement("div");
      heardPill.className = "veggie-heard-pill";
      heardPill.setAttribute("aria-live", "polite");

      hud.appendChild(livesEl);
      hud.appendChild(bossPill);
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
        bossPill,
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
      const dur = state ? state.waveDurationMs : 10000;
      const waveProgress = Math.max(0, Math.min(1, dur > 0 ? waveElapsedMs / dur : 0));
      const remainingRatio = Math.max(0, Math.min(1, 1 - waveProgress));
      const inRoundBreakDelay = roundBreakUntilMs > 0 && ts < roundBreakUntilMs;
      const inLifeLossAnim = lifeLossAnimUntilMs > 0 && ts < lifeLossAnimUntilMs;
      const lifeLossAnimProgress =
        inLifeLossAnim && lifeLossAnimMs > 0
          ? Math.max(0, Math.min(1, (ts - lifeLossAnimStartMs) / lifeLossAnimMs))
          : 0;
      const shimmerActive = shimmerUntilMs > 0 && ts < shimmerUntilMs;
      const victoryBarrage = victoryBarrageUntilMs > 0 && ts < victoryBarrageUntilMs;
      const equationVisible = Boolean(equationText && equationUntilMs > 0 && ts < equationUntilMs);
      const tierBaselineMs =
        (state && state.tierConfig && state.tierConfig.initialWaveMs) ||
        (engineMod && engineMod.BASELINE_WAVE_MS) ||
        10000;
      const isSlowMo = Boolean(state && state.waveDurationMs > tierBaselineMs);
      const gateY = computeGateY(waveElapsedMs, dur);

      return {
        status: state ? state.status : "idle",
        tier: state ? state.tier : sessionTier,
        squadCount: state ? state.squadCount : 0,
        lives: state ? state.lives : 0,
        maxLives: state ? state.maxLives : 3,
        bossesDefeated: state ? Number(state.bossesDefeated) || 0 : 0,
        targetBosses: state ? Number(state.targetBosses) || 3 : 3,
        waveIndex: state ? state.waveIndex : 0,
        totalSteps: state ? state.totalSteps : 0,
        waveDurationMs: dur,
        waveElapsedMs: waveElapsedMs,
        waveProgress: waveProgress,
        remainingRatio: remainingRatio,
        isSlowMo: isSlowMo,
        currentLaneIndex: currentLaneIndex,
        answeredLaneIndex: answeredLaneIndex,
        gateY: gateY,
        gateHp: gateHp.slice(),
        gateMaxHp: gateMaxHp,
        inRoundBreakDelay: inRoundBreakDelay,
        inLifeLossAnim: inLifeLossAnim,
        lifeLossAnimProgress: lifeLossAnimProgress,
        squadX: squadX,
        isFading: inLifeLossAnim,
        shimmerActive: shimmerActive,
        victoryBarrage: victoryBarrage,
        equationText: equationVisible ? equationText : "",
        heardText: heardText,
        heardMode: heardMode,
        projectileCount: projectiles.length,
        shardCount: shards.length,
        spritesLoaded: spriteBank.getLoadedCount(),
        spritesTotal: spriteBank.total,
        endDispatched: endDispatched,
      };
    }

    function renderBoard(nowMs) {
      if (!state) return;
      const ts = typeof nowMs === "number" ? nowMs : lastTickMs;
      const vis = getVisualState(ts);

      const targetBosses = Math.max(1, Number(state.targetBosses) || 3);
      const bossesDefeated = Math.max(0, Number(state.bossesDefeated) || 0);
      renderStars(bossesDefeated, targetBosses);
      setMicIndicator(
        vis.inLifeLossAnim || vis.inRoundBreakDelay || vis.victoryBarrage || state.status !== "playing"
      );

      const nodes = ensureDom();
      if (nodes) {
        if (nodes.livesEl.classList) {
          nodes.livesEl.classList.toggle("is-life-lost", vis.inLifeLossAnim);
        } else {
          nodes.livesEl.className = vis.inLifeLossAnim ? "veggie-lives is-life-lost" : "veggie-lives";
        }
        for (let i = 0; i < nodes.lifeIcons.length; i += 1) {
          const alive = i < state.lives;
          if (nodes.lifeIcons[i].classList) {
            nodes.lifeIcons[i].classList.toggle("is-lost", !alive);
          } else {
            nodes.lifeIcons[i].className = alive ? "veggie-life-icon" : "veggie-life-icon is-lost";
          }
        }

        if (nodes.bossPill) {
          const shownBoss = Math.min(bossesDefeated + 1, targetBosses);
          nodes.bossPill.textContent = "Boss " + shownBoss + "/" + targetBosses;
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
              shards: shards,
              spriteBank: spriteBank,
              animTimeMs: animTimeMs,
              gateY: vis.gateY,
              waveProgress: vis.waveProgress,
              gateHp: vis.gateHp,
              gateMaxHp: vis.gateMaxHp,
              answeredLaneIndex: vis.answeredLaneIndex,
              inRoundBreakDelay: vis.inRoundBreakDelay,
              inLifeLossAnim: vis.inLifeLossAnim,
              lifeLossAnimProgress: vis.lifeLossAnimProgress,
              isFading: vis.isFading,
              shimmerActive: vis.shimmerActive,
              victoryBarrage: vis.victoryBarrage,
            });
          }
        }
      }

      renderDryRunBar();
    }

    function spawnProjectile(x, y, radius, laneIndex) {
      projectileSeq += 1;
      projectiles.push({
        x: x,
        y: y,
        radius: radius || 6,
        laneIndex: typeof laneIndex === "number" ? laneIndex : -1,
        veggie: VEGGIE_TYPES[projectileSeq % VEGGIE_TYPES.length],
      });
    }

    function spawnGateShatter(gateIndex, op, laneCount, yPos) {
      const gateY = typeof yPos === "number" ? yPos : computeGateY(waveElapsedMs, state ? state.waveDurationMs : 10000);
      const cx = computeLaneCenterX(gateIndex, laneCount, bridgeWidthAtY(gateY), CANVAS_WIDTH);
      const pal = OP_PALETTE[op] || OP_PALETTE["+"];
      for (let i = 0; i < 12; i += 1) {
        const ang = (i / 12) * Math.PI * 2 + (i % 2) * 0.2;
        const speed = 55 + (i % 4) * 28;
        shards.push({
          x: cx + Math.cos(ang) * 8,
          y: gateY + Math.sin(ang) * 6,
          vx: Math.cos(ang) * speed,
          vy: Math.sin(ang) * speed - 35,
          size: 4 + (i % 3) * 2,
          color: i % 3 === 0 ? pal.gloss : pal.fill,
          ageMs: 0,
          alpha: 1,
        });
      }
      if (shards.length > 48) {
        shards = shards.slice(shards.length - 48);
      }
    }

    function spawnVictoryBarrage() {
      const burstCount = Math.max(6, Math.min(18, state ? state.squadCount : 8));
      for (let i = 0; i < burstCount; i += 1) {
        const offset = ((i % 5) - 2) * 14;
        const yOff = Math.floor(i / 5) * 18;
        spawnProjectile(squadX + offset, 404 - yOff, 8, -1);
      }
    }

    function dispatchEndIfReady(nowMs) {
      if (endDispatched || !pendingEndSummary) return;
      if (victoryBarrageUntilMs > 0 && nowMs < victoryBarrageUntilMs) return;
      if (lifeLossAnimUntilMs > 0 && nowMs < lifeLossAnimUntilMs) return;
      endDispatched = true;
      const summary = pendingEndSummary;
      const sfx = summary.status === "won" ? "veggie_victory" : "veggie_life_fade";
      const filled = summary.status === "won" ? state.lives : 0;
      onRoundWin(filled, state.maxLives || 3, sfx, summary);
    }

    function breakGate(laneIndex, hitGateY, ts) {
      const prevLaneCount =
        Array.isArray(state.activeRow) && state.activeRow.length > 0 ? state.activeRow.length : 3;
      const matchedGate = state.activeRow && state.activeRow[laneIndex];
      const matchedOp = matchedGate ? matchedGate.op : "+";

      const ev = engineMod.selectGate(state, laneIndex);
      if (!ev || !ev.ok) return null;

      spawnGateShatter(laneIndex, matchedOp, prevLaneCount, hitGateY);
      playSfx("veggie_gate_pop");

      equationText = ev.equationText;
      equationUntilMs = ts + equationPopupMs;
      projectiles = [];
      answeredLaneIndex = -1;
      autoshootAccMs = 0;
      waveElapsedMs = 0;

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
        lifeLossAnimStartMs = ts;
        lifeLossAnimUntilMs = lifeLossAnimMs > 0 ? ts + lifeLossAnimMs : 0;
        playSfx("veggie_life_fade");
        pendingEndSummary = buildRoundSummary(state);
        dispatchEndIfReady(ts);
      } else if (ev.bossOutcome === "boss_defeated") {
        victoryBarrageUntilMs = victoryBarrageMs > 0 ? ts + victoryBarrageMs : 0;
        spawnVictoryBarrage();
        playSfx("veggie_victory");
        if (victoryBarrageUntilMs === 0) {
          initGateHpForState();
        }
      } else if (ev.bossOutcome === "boss_missed_retry") {
        lifeLossAnimStartMs = ts;
        lifeLossAnimUntilMs = lifeLossAnimMs > 0 ? ts + lifeLossAnimMs : 0;
        playSfx("veggie_life_fade");
        if (lifeLossAnimUntilMs === 0) {
          initGateHpForState();
        }
      } else {
        roundBreakUntilMs = roundBreakDelayMs > 0 ? ts + roundBreakDelayMs : 0;
        if (roundBreakUntilMs === 0) {
          initGateHpForState();
        }
      }
      return ev;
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
      animTimeMs += dt;

      // Calm & Smooth lane dash interpolation
      squadX += (targetSquadX - squadX) * 0.28;
      if (Math.abs(targetSquadX - squadX) < 0.5) squadX = targetSquadX;

      // Advance Juicy Shatter glass shards
      const dtSec = dt / 1000;
      if (shards.length > 0 && dt > 0) {
        const nextShards = [];
        for (let i = 0; i < shards.length; i += 1) {
          const sh = shards[i];
          sh.ageMs += dt;
          if (sh.ageMs < SHARD_DURATION_MS) {
            sh.x += sh.vx * dtSec;
            sh.y += sh.vy * dtSec;
            sh.vy += 210 * dtSec;
            sh.alpha = Math.max(0, 1 - sh.ageMs / SHARD_DURATION_MS);
            nextShards.push(sh);
          }
        }
        shards = nextShards;
      }

      let inRoundBreakDelay = false;
      if (roundBreakUntilMs > 0) {
        if (ts < roundBreakUntilMs) {
          inRoundBreakDelay = true;
        } else {
          // 1.5s celebration delay completed; start next wave cleanly without charging delay dt
          roundBreakUntilMs = 0;
          waveElapsedMs = 0;
          initGateHpForState();
          inRoundBreakDelay = true;
        }
      }

      let inLifeLossAnim = false;
      if (lifeLossAnimUntilMs > 0) {
        if (ts < lifeLossAnimUntilMs) {
          inLifeLossAnim = true;
        } else {
          // Life-loss animation completed; reform squad cleanly without charging anim dt
          lifeLossAnimUntilMs = 0;
          lifeLossAnimStartMs = 0;
          waveElapsedMs = 0;
          initGateHpForState();
          inLifeLossAnim = true;
        }
      }

      let inVictoryBarrage = false;
      if (victoryBarrageUntilMs > 0) {
        if (ts < victoryBarrageUntilMs) {
          inVictoryBarrage = true;
        } else {
          victoryBarrageUntilMs = 0;
          if (state.status === "playing") {
            waveElapsedMs = 0;
            answeredLaneIndex = -1;
            projectiles = [];
            initGateHpForState();
            currentLaneIndex = 0;
            targetSquadX = computeLaneXForState(0);
            squadX = targetSquadX;
            inVictoryBarrage = true;
          }
        }
      }
      const isBarrage = inVictoryBarrage;
      let gateBrokenThisTick = false;

      if (state.status === "playing" && !inRoundBreakDelay && !inLifeLossAnim && !inVictoryBarrage) {
        waveElapsedMs += dt;
        const currentGateY = computeGateY(waveElapsedMs, state.waveDurationMs);

        // Verbalized-only auto-shooting down the spoken lane
        if (answeredLaneIndex >= 0) {
          autoshootAccMs += dt;
          let shots = 0;
          while (autoshootAccMs >= autoshootIntervalMs && shots < gateMaxHp) {
            autoshootAccMs -= autoshootIntervalMs;
            spawnProjectile(squadX, 392, 6, answeredLaneIndex);
            playSfx("veggie_launch");
            shots += 1;
          }
        }

        // Advance projectiles and check descending gate impacts
        const dy = PROJECTILE_SPEED_PER_SEC * dtSec;
        const nextProjectiles = [];
        for (let i = 0; i < projectiles.length; i += 1) {
          const p = projectiles[i];
          p.y -= dy;
          if (
            !gateBrokenThisTick &&
            p.laneIndex >= 0 &&
            p.laneIndex < gateHp.length &&
            p.y <= currentGateY + 14
          ) {
            gateHp[p.laneIndex] = Math.max(0, gateHp[p.laneIndex] - 1);
            if (gateHp[p.laneIndex] <= 0) {
              gateBrokenThisTick = true;
              breakGate(p.laneIndex, currentGateY, ts);
              break;
            }
          } else if (p.y > 54) {
            nextProjectiles.push(p);
          }
        }
        if (!gateBrokenThisTick) {
          projectiles = nextProjectiles;
        }

        // Wave countdown timeout (descending gates reach player line before breaking)
        if (!gateBrokenThisTick && state.status === "playing" && waveElapsedMs >= state.waveDurationMs) {
          const ev = engineMod.handleWaveTimeout(state);
          if (ev && ev.ok) {
            projectiles = [];
            answeredLaneIndex = -1;
            autoshootAccMs = 0;
            waveElapsedMs = 0;
            currentLaneIndex = ev.gateIndex;
            targetSquadX = computeLaneXForState(ev.gateIndex);
            squadX = targetSquadX;
            equationText = ev.equationText;
            equationUntilMs = ts + equationPopupMs;
            heardText = "Time's up!";
            heardMode = "timeout";
            lifeLossAnimStartMs = ts;
            lifeLossAnimUntilMs = lifeLossAnimMs > 0 ? ts + lifeLossAnimMs : 0;
            playSfx("veggie_life_fade");
            if (ev.rerolled) {
              shimmerUntilMs = shimmerDurationMs > 0 ? ts + shimmerDurationMs : 0;
              playSfx("veggie_preview_shimmer");
            }
            if (state.status === "lost") {
              pendingEndSummary = buildRoundSummary(state);
            } else if (lifeLossAnimUntilMs === 0) {
              initGateHpForState();
            }
          }
        }
      } else {
        // Advance victory barrage or stray projectiles during non-playing states
        const dy = PROJECTILE_SPEED_PER_SEC * dtSec;
        const nextProjectiles = [];
        for (let i = 0; i < projectiles.length; i += 1) {
          const p = projectiles[i];
          p.y -= dy;
          if (p.y > 54) nextProjectiles.push(p);
        }
        projectiles = nextProjectiles;

        if (isBarrage && dt > 0) {
          spawnProjectile(squadX + ((projectileSeq % 3) - 1) * 18, 386, 8, -1);
        }
        if (pendingEndSummary && !endDispatched) {
          dispatchEndIfReady(ts);
        }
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

      // Reject utterances during post-break delay, life-loss animation, or boss victory barrage
      if (
        (roundBreakUntilMs > 0 && ts < roundBreakUntilMs) ||
        (lifeLossAnimUntilMs > 0 && ts < lifeLossAnimUntilMs) ||
        (victoryBarrageUntilMs > 0 && ts < victoryBarrageUntilMs)
      ) {
        return null;
      }

      heardText = rawText.trim();
      heardMode = "listening";

      const match = voiceMod ? voiceMod.matchArithmeticUtterance(rawText, state.activeRow) : null;
      if (!match) {
        renderBoard(ts);
        return null;
      }

      // Target spoken lane (supports mid-volley lane switching) and prime immediate shot
      answeredLaneIndex = match.gateIndex;
      currentLaneIndex = match.gateIndex;
      targetSquadX = computeLaneXForState(match.gateIndex);
      heardText = match.matchedPhrase;
      heardMode = "matched";
      autoshootAccMs = autoshootIntervalMs;

      renderBoard(ts);
      return { matched: true, match: match, targetingLane: match.gateIndex };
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
    GATE_MAX_HP: GATE_MAX_HP,
    AUTOSHOOT_INTERVAL_MS: AUTOSHOOT_INTERVAL_MS,
    ROUND_BREAK_DELAY_MS: ROUND_BREAK_DELAY_MS,
    LIFE_LOSS_ANIM_MS: LIFE_LOSS_ANIM_MS,
    FADE_DURATION_MS: FADE_DURATION_MS,
    SHIMMER_DURATION_MS: SHIMMER_DURATION_MS,
    EQUATION_POPUP_MS: EQUATION_POPUP_MS,
    VICTORY_BARRAGE_MS: VICTORY_BARRAGE_MS,
    SHARD_DURATION_MS: SHARD_DURATION_MS,
    MAX_VISUAL_VEGGIES: MAX_VISUAL_VEGGIES,
    GATE_START_Y: GATE_START_Y,
    GATE_IMPACT_Y: GATE_IMPACT_Y,
    TEN_CLUSTER_RING_RATIO: TEN_CLUSTER_RING_RATIO,
    TEN_CLUSTER_SPRITE_SCALE: TEN_CLUSTER_SPRITE_SCALE,
    SPRITE_PATHS: SPRITE_PATHS,
    OP_PALETTE: OP_PALETTE,
    createSpriteBank: createSpriteBank,
    decomposeBase10: decomposeBase10,
    computePedagogicalGrouping: computePedagogicalGrouping,
    bridgeWidthAtY: bridgeWidthAtY,
    computeGateY: computeGateY,
    buildSessionGrammar: buildSessionGrammar,
    buildRoundSummary: buildRoundSummary,
    computeLaneCenterX: computeLaneCenterX,
    drawBridgeCanvas: drawBridgeCanvas,
    createController: createController,
    plugin: plugin,
  };
});
