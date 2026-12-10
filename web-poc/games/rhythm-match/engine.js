(function (root, factory) {
  const api = factory();
  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  }
  if (root) {
    root.Apps4KidsRhythmEngine = api;
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  const TIER_CONFIG = {
    1: { bpmRange: [75, 90], greatWindowMs: 220, goodWindowMs: 320 },
    2: { bpmRange: [85, 100], greatWindowMs: 190, goodWindowMs: 280 },
    3: { bpmRange: [90, 110], greatWindowMs: 165, goodWindowMs: 250 },
    4: { bpmRange: [95, 120], greatWindowMs: 140, goodWindowMs: 220 },
  };

  const MIN_BPM = 70;
  const MAX_BPM = 120;
  const COOLDOWN_MS = 180;
  const DEFAULT_DURATION_SEC = 60;
  const MAX_STARS = 5;
  const VALID_STATUSES = ["idle", "buffering", "countdown", "playing", "complete"];

  function clampBpm(bpm) {
    const n = Number(bpm);
    if (!Number.isFinite(n)) return 90;
    return Math.max(MIN_BPM, Math.min(MAX_BPM, Math.round(n)));
  }

  function createSeededRng(seed) {
    let a = (Number.isFinite(seed) ? Math.floor(seed) : 1337) >>> 0;
    return function next() {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function normalizeTier(tier) {
    const n = Math.floor(Number(tier) || 1);
    if (n < 1) return 1;
    if (n > 4) return 4;
    return n;
  }

  function createRhythmEngine(opts) {
    const cfg = opts || {};
    const tier = normalizeTier(cfg.tier);
    const tierCfg = TIER_CONFIG[tier];
    const rng = createSeededRng(cfg.seed !== undefined ? cfg.seed : tier * 101 + 7);

    let chosenBpm;
    if (Number.isFinite(cfg.bpm) && cfg.bpm > 0) {
      chosenBpm = Math.round(cfg.bpm);
    } else {
      const minBpm = tierCfg.bpmRange[0];
      const maxBpm = tierCfg.bpmRange[1];
      chosenBpm = minBpm + Math.floor(rng() * (maxBpm - minBpm + 1));
    }

    const durationSec = Number.isFinite(cfg.durationSec) && cfg.durationSec > 0
      ? cfg.durationSec
      : DEFAULT_DURATION_SEC;

    const state = {
      status: "idle",
      tier: tier,
      bpm: chosenBpm,
      beatIntervalMs: 60000 / chosenBpm,
      phaseOffsetMs: 0,
      anchorElapsedMs: 0,
      anchorBeatFloat: 0,
      durationMs: Math.round(durationSec * 1000),
      elapsedMs: 0,
      currentBeatIndex: 0,
      hits: 0,
      greatHits: 0,
      goodHits: 0,
      offbeatHits: 0,
      streak: 0,
      bestStreak: 0,
      stars: 0,
      lastClapMs: -Infinity,
      greatWindowMs: tierCfg.greatWindowMs,
      goodWindowMs: tierCfg.goodWindowMs,
      lastGrade: null,
    };

    function getBeatPhase(elapsedMs) {
      const raw = Number.isFinite(elapsedMs) ? elapsedMs : state.elapsedMs;
      const shiftedMs = Math.max(0, raw - state.phaseOffsetMs);
      const beatFloat = state.anchorBeatFloat + (shiftedMs - state.anchorElapsedMs) / state.beatIntervalMs;
      const beatNumber = Math.floor(beatFloat);
      const beatIndex = ((beatNumber % 4) + 4) % 4;
      const beatInBar = beatIndex + 1;
      const normalizedPhase = beatFloat - beatNumber;
      const pendulumAngleDeg = 35 * Math.sin(Math.PI * beatFloat);
      return {
        shiftedMs: shiftedMs,
        beatFloat: beatFloat,
        beatNumber: beatNumber,
        beatIndex: beatIndex,
        beatInBar: beatInBar,
        normalizedPhase: normalizedPhase,
        pendulumAngleDeg: pendulumAngleDeg,
      };
    }

    function start() {
      state.status = "playing";
      state.elapsedMs = 0;
      state.anchorElapsedMs = 0;
      state.anchorBeatFloat = 0;
      state.currentBeatIndex = 0;
      state.hits = 0;
      state.greatHits = 0;
      state.goodHits = 0;
      state.offbeatHits = 0;
      state.streak = 0;
      state.bestStreak = 0;
      state.stars = 0;
      state.lastClapMs = -Infinity;
      state.lastGrade = null;
      return getState();
    }

    function setStatus(nextStatus) {
      if (VALID_STATUSES.indexOf(nextStatus) !== -1) {
        state.status = nextStatus;
      }
      return state.status;
    }

    function setPhaseOffsetMs(offsetMs) {
      if (Number.isFinite(offsetMs)) {
        state.phaseOffsetMs = offsetMs;
      }
      return state.phaseOffsetMs;
    }

    function setBpm(nextBpm, atElapsedMs) {
      const clamped = clampBpm(nextBpm);
      const refMs = Number.isFinite(atElapsedMs) ? atElapsedMs : state.elapsedMs;
      const shiftedMs = Math.max(0, refMs - state.phaseOffsetMs);
      const currentBeatFloat =
        state.anchorBeatFloat + (shiftedMs - state.anchorElapsedMs) / state.beatIntervalMs;
      state.anchorElapsedMs = shiftedMs;
      state.anchorBeatFloat = currentBeatFloat;
      state.bpm = clamped;
      state.beatIntervalMs = 60000 / clamped;
      return state.bpm;
    }

    function registerClap(clapTimeMs) {
      const t = Number.isFinite(clapTimeMs) ? clapTimeMs : state.elapsedMs;
      if (t - state.lastClapMs < COOLDOWN_MS) {
        return { accepted: false, reason: "cooldown" };
      }
      state.lastClapMs = t;

      const shiftedMs = Math.max(0, t - state.phaseOffsetMs);
      const beatFloat = state.anchorBeatFloat + (shiftedMs - state.anchorElapsedMs) / state.beatIntervalMs;
      const nearestBeat = Math.round(beatFloat);
      const deltaMs = (beatFloat - nearestBeat) * state.beatIntervalMs;
      const absDelta = Math.abs(deltaMs);

      let grade;
      if (absDelta <= state.greatWindowMs) {
        grade = "great";
        state.hits += 1;
        state.greatHits += 1;
        state.streak += 1;
        if (state.streak > state.bestStreak) state.bestStreak = state.streak;
      } else if (absDelta <= state.goodWindowMs) {
        grade = "good";
        state.hits += 1;
        state.goodHits += 1;
        state.streak += 1;
        if (state.streak > state.bestStreak) state.bestStreak = state.streak;
      } else {
        grade = "offbeat";
        state.offbeatHits += 1;
        state.streak = 0;
      }

      state.stars = Math.min(MAX_STARS, Math.floor(state.hits / 4));
      state.lastGrade = grade;

      return {
        accepted: true,
        grade: grade,
        deltaMs: deltaMs,
        hits: state.hits,
        greatHits: state.greatHits,
        goodHits: state.goodHits,
        offbeatHits: state.offbeatHits,
        streak: state.streak,
        bestStreak: state.bestStreak,
        stars: state.stars,
      };
    }

    function tick(elapsedMs) {
      const t = Math.max(0, Number(elapsedMs) || 0);
      state.elapsedMs = Math.min(t, state.durationMs);
      const phase = getBeatPhase(state.elapsedMs);
      state.currentBeatIndex = phase.beatIndex;
      if (state.status === "playing" && t >= state.durationMs) {
        state.status = "complete";
      }
      return {
        status: state.status,
        elapsedMs: state.elapsedMs,
        phase: phase,
        completed: state.status === "complete",
      };
    }

    function getState() {
      return Object.assign({}, state);
    }

    function getGrammar() {
      return [];
    }

    return {
      start: start,
      setStatus: setStatus,
      setPhaseOffsetMs: setPhaseOffsetMs,
      setBpm: setBpm,
      getBeatPhase: getBeatPhase,
      registerClap: registerClap,
      tick: tick,
      getState: getState,
      getGrammar: getGrammar,
    };
  }

  return {
    MIN_BPM: MIN_BPM,
    MAX_BPM: MAX_BPM,
    TIER_CONFIG: TIER_CONFIG,
    COOLDOWN_MS: COOLDOWN_MS,
    DEFAULT_DURATION_SEC: DEFAULT_DURATION_SEC,
    MAX_STARS: MAX_STARS,
    clampBpm: clampBpm,
    createSeededRng: createSeededRng,
    createRhythmEngine: createRhythmEngine,
  };
});
