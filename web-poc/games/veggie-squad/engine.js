(function (root, factory) {
  const api = factory();
  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  }
  if (root) {
    root.Apps4KidsVeggieSquadEngine = api;
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  const INITIAL_LIVES = 3;
  const BOSSES_TO_WIN = 3;
  const BASELINE_WAVE_MS = 10000;
  const TIER1_BASELINE_WAVE_MS = 12000;
  const SLOW_MO_STEP_MS = 2000;
  const RECOVERY_STEP_MS = 1000;
  const TIER4_STREAK_STEP_MS = 500;
  const MIN_TIER4_WAVE_MS = 8000;
  const MAX_WAVE_MS = 16000;
  const MIN_SQUAD_COUNT = 2;

  const OP_SYMBOLS = Object.freeze({
    "+": "+",
    "-": "-",
    "*": "\u00d7",
    "/": "\u00f7",
  });

  const TIER_CONFIGS = Object.freeze({
    1: Object.freeze({
      tier: 1,
      label: "Tier 1 (Ages 5-6)",
      ops: Object.freeze(["+", "-"]),
      mulDivFactors: Object.freeze([]),
      minGates: 3,
      maxGates: 3,
      minSteps: 2,
      maxSteps: 2,
      minSquad: MIN_SQUAD_COUNT,
      maxSquad: 20,
      minTargets: 2,
      maxTargets: 2,
      preferredAddSubMax: 8,
      initialWaveMs: TIER1_BASELINE_WAVE_MS,
      minWaveMs: TIER1_BASELINE_WAVE_MS,
    }),
    2: Object.freeze({
      tier: 2,
      label: "Tier 2 (Ages 6-7)",
      ops: Object.freeze(["+", "-", "*", "/"]),
      mulDivFactors: Object.freeze([2]),
      minGates: 3,
      maxGates: 3,
      minSteps: 2,
      maxSteps: 2,
      minSquad: MIN_SQUAD_COUNT,
      maxSquad: 40,
      minTargets: 2,
      maxTargets: 2,
      preferredAddSubMax: 12,
      initialWaveMs: BASELINE_WAVE_MS,
      minWaveMs: BASELINE_WAVE_MS,
    }),
    3: Object.freeze({
      tier: 3,
      label: "Tier 3 (Ages 7-8)",
      ops: Object.freeze(["+", "-", "*", "/"]),
      mulDivFactors: Object.freeze([2, 3, 4, 5]),
      minGates: 3,
      maxGates: 3,
      minSteps: 3,
      maxSteps: 3,
      minSquad: MIN_SQUAD_COUNT,
      maxSquad: 60,
      minTargets: 2,
      maxTargets: 3,
      preferredAddSubMax: 15,
      initialWaveMs: BASELINE_WAVE_MS,
      minWaveMs: BASELINE_WAVE_MS,
    }),
    4: Object.freeze({
      tier: 4,
      label: "Tier 4 (Ages 8-9)",
      ops: Object.freeze(["+", "-", "*", "/"]),
      mulDivFactors: Object.freeze([2, 3, 4, 5, 6, 7, 8, 9, 10]),
      minGates: 4,
      maxGates: 4,
      minSteps: 3,
      maxSteps: 4,
      minSquad: MIN_SQUAD_COUNT,
      maxSquad: 100,
      minTargets: 2,
      maxTargets: 3,
      preferredAddSubMax: 20,
      initialWaveMs: BASELINE_WAVE_MS,
      minWaveMs: MIN_TIER4_WAVE_MS,
    }),
  });

  function createSeededRng(seed) {
    let s = (Number(seed) || 1) >>> 0;
    if (s === 0) s = 1;
    return function nextRandom() {
      s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
      return s / 0x100000000;
    };
  }

  function resolveRng(options) {
    if (options && typeof options.rng === "function") {
      return options.rng;
    }
    if (options && options.seed !== undefined && options.seed !== null) {
      return createSeededRng(options.seed);
    }
    return Math.random;
  }

  function randInt(rng, min, max) {
    const lo = Math.ceil(min);
    const hi = Math.floor(max);
    if (hi <= lo) return lo;
    return lo + Math.floor(rng() * (hi - lo + 1));
  }

  function shuffleInPlace(arr, rng) {
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      const tmp = arr[i];
      arr[i] = arr[j];
      arr[j] = tmp;
    }
    return arr;
  }

  function getTierConfig(tier) {
    const num = Number(tier);
    return TIER_CONFIGS[num] || TIER_CONFIGS[1];
  }

  function formatGateLabel(op, operand) {
    const sym = OP_SYMBOLS[op] || op;
    return sym + " " + operand;
  }

  function makeGate(op, operand, isOptimal) {
    return {
      op: op,
      symbol: OP_SYMBOLS[op] || op,
      operand: operand,
      label: formatGateLabel(op, operand),
      isOptimal: Boolean(isOptimal),
    };
  }

  function applyGate(squadCount, gate) {
    const n = Number(squadCount);
    const k = Number(gate && gate.operand);
    const op = gate && gate.op;
    if (!Number.isInteger(n) || !Number.isInteger(k) || k <= 0) {
      return NaN;
    }
    if (op === "+") return n + k;
    if (op === "-") return n - k;
    if (op === "*") return n * k;
    if (op === "/") {
      if (n % k !== 0) return NaN;
      return n / k;
    }
    return NaN;
  }

  function isGateValidForSquad(squadCount, gate, tierConfig) {
    if (!gate || !tierConfig) return false;
    const op = gate.op;
    const k = gate.operand;
    if (!tierConfig.ops.includes(op)) return false;
    if (!Number.isInteger(k) || k < 1) return false;

    if (op === "/") {
      if (!tierConfig.mulDivFactors.includes(k)) return false;
      if (squadCount % k !== 0) return false;
      const out = squadCount / k;
      return Number.isInteger(out) && out >= tierConfig.minSquad && out <= tierConfig.maxSquad;
    }
    if (op === "*") {
      if (!tierConfig.mulDivFactors.includes(k)) return false;
      const out = squadCount * k;
      return Number.isInteger(out) && out >= tierConfig.minSquad && out <= tierConfig.maxSquad;
    }
    if (op === "-") {
      const out = squadCount - k;
      return Number.isInteger(out) && out >= tierConfig.minSquad && out <= tierConfig.maxSquad;
    }
    if (op === "+") {
      const out = squadCount + k;
      return Number.isInteger(out) && out >= tierConfig.minSquad && out <= tierConfig.maxSquad;
    }
    return false;
  }

  function hasDivisibleFactor(n, tierConfig) {
    if (!tierConfig.mulDivFactors || tierConfig.mulDivFactors.length === 0) {
      return true;
    }
    for (let i = 0; i < tierConfig.mulDivFactors.length; i++) {
      const d = tierConfig.mulDivFactors[i];
      if (n % d === 0 && n / d >= tierConfig.minSquad) {
        return true;
      }
    }
    return false;
  }

  function buildCandidateGates(squadCount, tierConfig, options) {
    const opts = options || {};
    const allowWideAddSub = Boolean(opts.allowWideAddSub);
    const maxAddSub = allowWideAddSub
      ? tierConfig.maxSquad - tierConfig.minSquad
      : tierConfig.preferredAddSubMax;
    const candidates = [];

    // Division candidates (strictly whole-number & >= minSquad)
    if (tierConfig.ops.includes("/")) {
      for (let i = 0; i < tierConfig.mulDivFactors.length; i++) {
        const d = tierConfig.mulDivFactors[i];
        if (squadCount % d === 0 && squadCount / d >= tierConfig.minSquad) {
          candidates.push(makeGate("/", d, false));
        }
      }
    }

    // Multiplication candidates (stay within tier maxSquad)
    if (tierConfig.ops.includes("*")) {
      for (let i = 0; i < tierConfig.mulDivFactors.length; i++) {
        const f = tierConfig.mulDivFactors[i];
        if (squadCount * f <= tierConfig.maxSquad) {
          candidates.push(makeGate("*", f, false));
        }
      }
    }

    // Addition candidates
    if (tierConfig.ops.includes("+")) {
      const maxK = Math.min(maxAddSub, tierConfig.maxSquad - squadCount);
      for (let k = 1; k <= maxK; k++) {
        candidates.push(makeGate("+", k, false));
      }
    }

    // Subtraction candidates (never below minSquad)
    if (tierConfig.ops.includes("-")) {
      const maxK = Math.min(maxAddSub, squadCount - tierConfig.minSquad);
      for (let k = 1; k <= maxK; k++) {
        candidates.push(makeGate("-", k, false));
      }
    }

    return candidates;
  }

  function findDirectGateToTarget(squadCount, target, tierConfig) {
    if (squadCount === target) return null;
    // Prefer division or multiplication when cleanly available in tier
    if (tierConfig.ops.includes("/") && target < squadCount && squadCount % target === 0) {
      const d = squadCount / target;
      if (tierConfig.mulDivFactors.includes(d)) {
        return makeGate("/", d, true);
      }
    }
    if (tierConfig.ops.includes("*") && target > squadCount && target % squadCount === 0) {
      const f = target / squadCount;
      if (tierConfig.mulDivFactors.includes(f)) {
        return makeGate("*", f, true);
      }
    }
    if (target > squadCount && tierConfig.ops.includes("+")) {
      return makeGate("+", target - squadCount, true);
    }
    if (target < squadCount && tierConfig.ops.includes("-")) {
      return makeGate("-", squadCount - target, true);
    }
    return null;
  }

  function isTargetReachableInSteps(squadCount, targets, remainingSteps, tierConfig) {
    if (!Array.isArray(targets) || targets.length === 0) return false;
    if (remainingSteps <= 0) {
      return targets.includes(squadCount);
    }
    if (remainingSteps === 1) {
      for (let i = 0; i < targets.length; i++) {
        if (findDirectGateToTarget(squadCount, targets[i], tierConfig)) {
          return true;
        }
      }
      return false;
    }
    // With >= 2 steps and >= 2 distinct targets in [minSquad, maxSquad],
    // any valid squadCount in [minSquad, maxSquad] can reach a target.
    return squadCount >= tierConfig.minSquad && squadCount <= tierConfig.maxSquad;
  }

  function pickStartSquad(tierConfig, rng) {
    const candidates = [];
    const upper = Math.max(tierConfig.minSquad + 4, Math.floor(tierConfig.maxSquad * 0.6));
    for (let n = Math.max(4, tierConfig.minSquad); n <= upper; n++) {
      if (tierConfig.mulDivFactors.length === 0 || hasDivisibleFactor(n, tierConfig)) {
        candidates.push(n);
      }
    }
    if (candidates.length === 0) {
      return Math.min(tierConfig.maxSquad, Math.max(tierConfig.minSquad, 6));
    }
    return candidates[randInt(rng, 0, candidates.length - 1)];
  }

  function generateRowForSquad(squadCount, tierConfig, rng, opts) {
    const options = opts || {};
    const gateCount =
      options.gateCount || randInt(rng, tierConfig.minGates, tierConfig.maxGates);
    const targets = Array.isArray(options.targets) ? options.targets : [];
    const remainingSteps = Number(options.remainingSteps) || 1;
    const forcedOptimalGate = options.forcedOptimalGate || null;
    const forbidTargets = Boolean(options.forbidTargets);

    const chosen = [];
    const usedOperands = new Set();

    // 1. Place guaranteed optimal/solvable gate first
    let optimalGate = null;
    if (forcedOptimalGate && isGateValidForSquad(squadCount, forcedOptimalGate, tierConfig)) {
      optimalGate = makeGate(forcedOptimalGate.op, forcedOptimalGate.operand, true);
    } else if (remainingSteps === 1 && targets.length > 0) {
      // Final wave: pick a gate that lands directly on a target
      const shuffledTargets = shuffleInPlace(targets.slice(), rng);
      for (let i = 0; i < shuffledTargets.length; i++) {
        const direct = findDirectGateToTarget(squadCount, shuffledTargets[i], tierConfig);
        if (direct && isGateValidForSquad(squadCount, direct, tierConfig)) {
          optimalGate = direct;
          break;
        }
      }
    } else {
      // Non-final wave: pick a clean gate (preferring factorable results for tiers 2-4)
      const cands = buildCandidateGates(squadCount, tierConfig, { allowWideAddSub: false });
      shuffleInPlace(cands, rng);
      const preferred = cands.filter(function (g) {
        const nextN = applyGate(squadCount, g);
        if (!isTargetReachableInSteps(nextN, targets, remainingSteps - 1, tierConfig)) {
          return false;
        }
        return tierConfig.mulDivFactors.length === 0 || hasDivisibleFactor(nextN, tierConfig);
      });
      const pool = preferred.length > 0 ? preferred : cands;
      if (pool.length > 0) {
        // Favor * or / slightly on tiers 2-4 so multiplication/division appear regularly
        const mulDiv = pool.filter(function (g) {
          return g.op === "*" || g.op === "/";
        });
        const pick =
          mulDiv.length > 0 && rng() < 0.45
            ? mulDiv[randInt(rng, 0, mulDiv.length - 1)]
            : pool[0];
        optimalGate = makeGate(pick.op, pick.operand, true);
      }
    }

    if (optimalGate) {
      chosen.push(optimalGate);
      usedOperands.add(optimalGate.operand);
    }

    // 2. Fill remaining distractor gates with strictly unique operands
    const narrowCands = buildCandidateGates(squadCount, tierConfig, { allowWideAddSub: false });
    shuffleInPlace(narrowCands, rng);

    const addFromPool = function (pool, preferDifferentOp) {
      for (let i = 0; i < pool.length && chosen.length < gateCount; i++) {
        const g = pool[i];
        if (usedOperands.has(g.operand)) continue;
        if (preferDifferentOp && chosen.some(function (c) { return c.op === g.op; })) {
          continue;
        }
        // Avoid accidental duplicate target-hitting gates on final wave or Wave 0 1-step hits
        const nextN = applyGate(squadCount, g);
        if (forbidTargets && targets.includes(nextN)) continue;
        const isAlsoOptimal =
          remainingSteps === 1 ? targets.includes(nextN) : false;
        chosen.push(makeGate(g.op, g.operand, isAlsoOptimal));
        usedOperands.add(g.operand);
      }
    };

    // First pass: prefer operator diversity
    addFromPool(narrowCands, true);
    // Second pass: any narrow candidate with unique operand
    addFromPool(narrowCands, false);

    // Third pass (fallback): widen +/- range if needed to guarantee gateCount unique operands
    if (chosen.length < gateCount) {
      const wideCands = buildCandidateGates(squadCount, tierConfig, { allowWideAddSub: true });
      shuffleInPlace(wideCands, rng);
      addFromPool(wideCands, false);
    }

    shuffleInPlace(chosen, rng);
    return chosen;
  }

  function validateRowForSquad(row, squadCount, tierConfig) {
    if (!Array.isArray(row) || row.length === 0) return false;
    const seenOperands = new Set();
    for (let i = 0; i < row.length; i++) {
      const g = row[i];
      if (!isGateValidForSquad(squadCount, g, tierConfig)) return false;
      if (seenOperands.has(g.operand)) return false;
      seenOperands.add(g.operand);
    }
    return true;
  }

  function canReusePreviewRow(previewRow, nextSquad, targets, remainingStepsAfterMove, tierConfig) {
    if (!validateRowForSquad(previewRow, nextSquad, tierConfig)) {
      return false;
    }
    for (let i = 0; i < previewRow.length; i++) {
      const candidateOut = applyGate(nextSquad, previewRow[i]);
      if (isTargetReachableInSteps(candidateOut, targets, remainingStepsAfterMove - 1, tierConfig)) {
        return true;
      }
    }
    return false;
  }

  function recomputeOptimalFlags(row, squadCount, targets, remainingSteps, tierConfig) {
    return row.map(function (g) {
      const out = applyGate(squadCount, g);
      const solvable =
        remainingSteps === 1
          ? targets.includes(out)
          : isTargetReachableInSteps(out, targets, remainingSteps - 1, tierConfig);
      return makeGate(g.op, g.operand, g.isOptimal && solvable);
    });
  }

  function buildPlannedRound(tierConfig, rng) {
    const totalSteps = randInt(rng, tierConfig.minSteps, tierConfig.maxSteps);
    const targetCount = randInt(rng, tierConfig.minTargets, tierConfig.maxTargets);
    const startSquad = pickStartSquad(tierConfig, rng);

    // Build a primary optimal path of length totalSteps (guaranteeing >= 2 steps to reach target)
    const plannedGates = [];
    let cursor = startSquad;
    let firstStepSquad = null;
    for (let step = 0; step < totalSteps; step++) {
      const cands = buildCandidateGates(cursor, tierConfig, { allowWideAddSub: false });
      shuffleInPlace(cands, rng);
      const isLast = step === totalSteps - 1;
      const preferred = cands.filter(function (g) {
        const nextN = applyGate(cursor, g);
        if (nextN === cursor) return false;
        if (isLast && (nextN === startSquad || nextN === firstStepSquad)) {
          return false;
        }
        if (!isLast && tierConfig.mulDivFactors.length > 0) {
          return hasDivisibleFactor(nextN, tierConfig);
        }
        return true;
      });
      let pool = preferred;
      if (pool.length === 0 && isLast) {
        pool = cands.filter(function (g) {
          const nextN = applyGate(cursor, g);
          return nextN !== startSquad && nextN !== firstStepSquad;
        });
      }
      if (pool.length === 0) {
        pool = cands;
      }
      const mulDiv = pool.filter(function (g) {
        return g.op === "*" || g.op === "/";
      });
      const chosenGate =
        mulDiv.length > 0 && rng() < 0.5
          ? mulDiv[randInt(rng, 0, mulDiv.length - 1)]
          : pool[0];
      plannedGates.push(makeGate(chosenGate.op, chosenGate.operand, true));
      cursor = applyGate(cursor, chosenGate);
      if (step === 0) {
        firstStepSquad = cursor;
      }
    }

    const primaryTarget = cursor;
    const targetSet = new Set([primaryTarget]);

    // Build secondary targets via alternative valid paths from startSquad
    let attempts = 0;
    while (targetSet.size < targetCount && attempts < 40) {
      attempts++;
      let alt = startSquad;
      for (let step = 0; step < totalSteps; step++) {
        const cands = buildCandidateGates(alt, tierConfig, { allowWideAddSub: false });
        if (cands.length === 0) break;
        const g = cands[randInt(rng, 0, cands.length - 1)];
        alt = applyGate(alt, g);
      }
      if (
        alt >= tierConfig.minSquad &&
        alt <= tierConfig.maxSquad &&
        alt !== startSquad &&
        alt !== firstStepSquad
      ) {
        targetSet.add(alt);
      }
    }

    // Fallback to guarantee targetCount distinct targets in [minSquad, maxSquad]
    let fallbackVal = tierConfig.minSquad;
    while (targetSet.size < targetCount && fallbackVal <= tierConfig.maxSquad) {
      if (
        !targetSet.has(fallbackVal) &&
        fallbackVal !== startSquad &&
        fallbackVal !== firstStepSquad
      ) {
        targetSet.add(fallbackVal);
      }
      fallbackVal += 2;
    }
    fallbackVal = tierConfig.minSquad;
    while (targetSet.size < targetCount && fallbackVal <= tierConfig.maxSquad) {
      if (fallbackVal !== startSquad && fallbackVal !== firstStepSquad) {
        targetSet.add(fallbackVal);
      }
      fallbackVal += 1;
    }

    const targets = Array.from(targetSet).sort(function (a, b) {
      return a - b;
    });

    const activeRow = generateRowForSquad(startSquad, tierConfig, rng, {
      targets: targets,
      remainingSteps: totalSteps,
      forcedOptimalGate: plannedGates[0],
      forbidTargets: true,
    });

    let previewRow = null;
    if (totalSteps > 1) {
      const afterFirst = applyGate(startSquad, plannedGates[0]);
      previewRow = generateRowForSquad(afterFirst, tierConfig, rng, {
        targets: targets,
        remainingSteps: totalSteps - 1,
        forcedOptimalGate: plannedGates[1],
      });
    }

    return {
      startSquad: startSquad,
      totalSteps: totalSteps,
      targets: targets,
      activeRow: activeRow,
      previewRow: previewRow,
      plannedGates: plannedGates,
    };
  }

  function createGameState(options) {
    const opts = options || {};
    const tierConfig = getTierConfig(opts.tier || 1);
    const rng = resolveRng(opts);
    const round = buildPlannedRound(tierConfig, rng);

    return {
      tier: tierConfig.tier,
      tierConfig: tierConfig,
      status: "playing",
      lives: INITIAL_LIVES,
      maxLives: INITIAL_LIVES,
      bossesDefeated: 0,
      targetBosses: BOSSES_TO_WIN,
      waveDurationMs: tierConfig.initialWaveMs || BASELINE_WAVE_MS,
      optimalStreak: 0,
      waveIndex: 0,
      totalSteps: round.totalSteps,
      startSquad: round.startSquad,
      squadCount: round.startSquad,
      targets: round.targets,
      activeRow: round.activeRow,
      previewRow: round.previewRow,
      lastEvent: null,
      history: [],
      _rng: rng,
    };
  }

  function adjustWaveDuration(state, isOptimal) {
    const baselineMs =
      (state.tierConfig && state.tierConfig.initialWaveMs) || BASELINE_WAVE_MS;
    const minWaveMs =
      (state.tierConfig && state.tierConfig.minWaveMs) || baselineMs;
    if (isOptimal) {
      state.optimalStreak += 1;
      if (state.waveDurationMs > baselineMs) {
        state.waveDurationMs = Math.max(
          baselineMs,
          state.waveDurationMs - RECOVERY_STEP_MS
        );
      } else if (state.tier === 4 && state.optimalStreak >= 2) {
        state.waveDurationMs = Math.max(
          minWaveMs,
          state.waveDurationMs - TIER4_STREAK_STEP_MS
        );
      }
    } else {
      state.optimalStreak = 0;
      state.waveDurationMs = Math.min(
        MAX_WAVE_MS,
        state.waveDurationMs + SLOW_MO_STEP_MS
      );
    }
    return state.waveDurationMs;
  }

  function advanceToNextWave(state, nextSquad, opts) {
    const options = opts || {};
    const fromTimeout = Boolean(options.fromTimeout);
    const tierConfig = state.tierConfig;
    const rng = state._rng;
    const nextWaveIndex = state.waveIndex + 1;

    if (nextWaveIndex >= state.totalSteps) {
      const hitTarget = state.targets.includes(nextSquad);
      if (hitTarget) {
        state.bossesDefeated = (Number(state.bossesDefeated) || 0) + 1;
        const targetBosses = Number(state.targetBosses) || BOSSES_TO_WIN;
        if (state.bossesDefeated >= targetBosses) {
          state.waveIndex = nextWaveIndex;
          state.activeRow = [];
          state.previewRow = null;
          state.status = "won";
          return { rerolled: false, bossOutcome: "run_won" };
        }
        const nextRound = buildPlannedRound(tierConfig, rng);
        state.waveIndex = 0;
        state.totalSteps = nextRound.totalSteps;
        state.startSquad = nextRound.startSquad;
        state.squadCount = nextRound.startSquad;
        state.targets = nextRound.targets;
        state.activeRow = nextRound.activeRow;
        state.previewRow = nextRound.previewRow;
        state.status = "playing";
        return { rerolled: false, bossOutcome: "boss_defeated" };
      }

      if (!fromTimeout) {
        state.lives = Math.max(0, state.lives - 1);
      }
      if (state.lives === 0) {
        state.waveIndex = nextWaveIndex;
        state.activeRow = [];
        state.previewRow = null;
        state.status = "lost";
        return { rerolled: false, bossOutcome: "run_lost" };
      }
      const retryRound = buildPlannedRound(tierConfig, rng);
      state.waveIndex = 0;
      state.totalSteps = retryRound.totalSteps;
      state.startSquad = retryRound.startSquad;
      state.squadCount = retryRound.startSquad;
      state.targets = retryRound.targets;
      state.activeRow = retryRound.activeRow;
      state.previewRow = retryRound.previewRow;
      state.status = "playing";
      return { rerolled: false, bossOutcome: "boss_missed_retry" };
    }

    const remainingSteps = state.totalSteps - nextWaveIndex;
    let rerolled = false;
    let nextActiveRow = null;

    if (
      state.previewRow &&
      canReusePreviewRow(state.previewRow, nextSquad, state.targets, remainingSteps, tierConfig)
    ) {
      nextActiveRow = recomputeOptimalFlags(
        state.previewRow,
        nextSquad,
        state.targets,
        remainingSteps,
        tierConfig
      );
      // Ensure at least one gate is marked optimal when reused
      if (!nextActiveRow.some(function (g) { return g.isOptimal; })) {
        for (let i = 0; i < nextActiveRow.length; i++) {
          const out = applyGate(nextSquad, nextActiveRow[i]);
          if (isTargetReachableInSteps(out, state.targets, remainingSteps - 1, tierConfig)) {
            nextActiveRow[i].isOptimal = true;
            break;
          }
        }
      }
      rerolled = false;
    } else {
      nextActiveRow = generateRowForSquad(nextSquad, tierConfig, rng, {
        targets: state.targets,
        remainingSteps: remainingSteps,
      });
      rerolled = true;
    }

    state.waveIndex = nextWaveIndex;
    state.activeRow = nextActiveRow;

    if (nextWaveIndex < state.totalSteps - 1) {
      const optGate =
        nextActiveRow.find(function (g) { return g.isOptimal; }) || nextActiveRow[0];
      const expectedAfterNext = applyGate(nextSquad, optGate);
      state.previewRow = generateRowForSquad(expectedAfterNext, tierConfig, rng, {
        targets: state.targets,
        remainingSteps: remainingSteps - 1,
      });
    } else {
      state.previewRow = null;
    }

    return { rerolled: rerolled };
  }

  function selectGate(state, gateIndex) {
    if (!state || state.status !== "playing") {
      return { ok: false, reason: "not_playing" };
    }
    const idx = Number(gateIndex);
    if (!Number.isInteger(idx) || idx < 0 || idx >= state.activeRow.length) {
      return { ok: false, reason: "invalid_gate_index" };
    }

    const gate = state.activeRow[idx];
    const previousSquad = state.squadCount;
    const nextSquad = applyGate(previousSquad, gate);
    if (!Number.isInteger(nextSquad)) {
      return { ok: false, reason: "invalid_gate_math" };
    }

    const isFinalWave = state.waveIndex === state.totalSteps - 1;
    const isOptimal = isFinalWave
      ? state.targets.includes(nextSquad)
      : Boolean(gate.isOptimal);

    state.squadCount = nextSquad;
    adjustWaveDuration(state, isOptimal);

    const advanceResult = advanceToNextWave(state, nextSquad, { fromTimeout: false });
    const equationText =
      previousSquad + " " + gate.symbol + " " + gate.operand + " = " + nextSquad;

    const event = {
      ok: true,
      type: "gateSelected",
      gateIndex: idx,
      gate: gate,
      equationText: equationText,
      previousSquad: previousSquad,
      nextSquad: nextSquad,
      isOptimal: isOptimal,
      rerolled: advanceResult.rerolled,
      bossOutcome: advanceResult.bossOutcome || null,
      bossesDefeated: state.bossesDefeated,
      targetBosses: state.targetBosses,
      livesRemaining: state.lives,
      waveDurationMs: state.waveDurationMs,
      status: state.status,
    };

    state.lastEvent = event;
    state.history.push(event);
    return event;
  }

  function handleWaveTimeout(state) {
    if (!state || state.status !== "playing") {
      return { ok: false, reason: "not_playing" };
    }
    if (!Array.isArray(state.activeRow) || state.activeRow.length === 0) {
      return { ok: false, reason: "no_active_row" };
    }

    state.lives = Math.max(0, state.lives - 1);
    const chosenGateIndex = randInt(state._rng, 0, state.activeRow.length - 1);
    const chosenGate = state.activeRow[chosenGateIndex];
    const previousSquad = state.squadCount;
    const nextSquad = applyGate(previousSquad, chosenGate);

    state.squadCount = nextSquad;
    adjustWaveDuration(state, false);

    let rerolled = false;
    let bossOutcome = null;
    if (state.lives === 0) {
      state.status = "lost";
      state.activeRow = [];
      state.previewRow = null;
      bossOutcome = "run_lost";
    } else {
      const advanceResult = advanceToNextWave(state, nextSquad, { fromTimeout: true });
      rerolled = advanceResult.rerolled;
      bossOutcome = advanceResult.bossOutcome || null;
    }

    const equationText =
      previousSquad + " " + chosenGate.symbol + " " + chosenGate.operand + " = " + nextSquad;

    const event = {
      ok: true,
      type: "timeoutLifeLost",
      reason: "no_command",
      gateIndex: chosenGateIndex,
      gate: chosenGate,
      equationText: equationText,
      previousSquad: previousSquad,
      nextSquad: nextSquad,
      isOptimal: false,
      rerolled: rerolled,
      bossOutcome: bossOutcome,
      bossesDefeated: state.bossesDefeated,
      targetBosses: state.targetBosses,
      livesRemaining: state.lives,
      waveDurationMs: state.waveDurationMs,
      status: state.status,
    };

    state.lastEvent = event;
    state.history.push(event);
    return event;
  }

  return {
    INITIAL_LIVES: INITIAL_LIVES,
    BOSSES_TO_WIN: BOSSES_TO_WIN,
    BASELINE_WAVE_MS: BASELINE_WAVE_MS,
    TIER1_BASELINE_WAVE_MS: TIER1_BASELINE_WAVE_MS,
    SLOW_MO_STEP_MS: SLOW_MO_STEP_MS,
    RECOVERY_STEP_MS: RECOVERY_STEP_MS,
    TIER4_STREAK_STEP_MS: TIER4_STREAK_STEP_MS,
    MIN_TIER4_WAVE_MS: MIN_TIER4_WAVE_MS,
    MAX_WAVE_MS: MAX_WAVE_MS,
    MIN_SQUAD_COUNT: MIN_SQUAD_COUNT,
    OP_SYMBOLS: OP_SYMBOLS,
    TIER_CONFIGS: TIER_CONFIGS,
    createSeededRng: createSeededRng,
    getTierConfig: getTierConfig,
    formatGateLabel: formatGateLabel,
    applyGate: applyGate,
    isGateValidForSquad: isGateValidForSquad,
    validateRowForSquad: validateRowForSquad,
    canReusePreviewRow: canReusePreviewRow,
    createGameState: createGameState,
    selectGate: selectGate,
    handleWaveTimeout: handleWaveTimeout,
  };
});
