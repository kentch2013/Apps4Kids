(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory();
  } else {
    root.Apps4KidsWhackAMoleEngine = factory();
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  const HOLE_COUNT = 7;

  const TIER_CONFIG = Object.freeze({
    1: Object.freeze({
      tier: 1,
      maxSimultaneousMoles: 2,
      dwellMs: 12000,
      spawnIntervalMs: 1800,
      roundTargetBops: 8,
      maxRetriesBeforeHint: 2,
      postHintGraceMs: 6000,
    }),
    2: Object.freeze({
      tier: 2,
      maxSimultaneousMoles: 2,
      dwellMs: 9500,
      spawnIntervalMs: 1500,
      roundTargetBops: 10,
      maxRetriesBeforeHint: 2,
      postHintGraceMs: 5000,
    }),
    3: Object.freeze({
      tier: 3,
      maxSimultaneousMoles: 3,
      dwellMs: 7500,
      spawnIntervalMs: 1300,
      roundTargetBops: 12,
      maxRetriesBeforeHint: 2,
      postHintGraceMs: 4500,
    }),
    4: Object.freeze({
      tier: 4,
      maxSimultaneousMoles: 3,
      dwellMs: 6000,
      spawnIntervalMs: 1100,
      roundTargetBops: 14,
      maxRetriesBeforeHint: 2,
      postHintGraceMs: 4000,
    }),
  });

  const DEFAULT_BOP_COOLDOWN_MS = 820;
  const BASE_BOP_POINTS = 100;
  const QUICK_BOP_BONUS = 50;
  const QUICK_BOP_RATIO = 0.4;
  const GOLDEN_SPAWN_CHANCE = 0.18;
  const FINAL_RAMP_REMAINING_BOPS = 3;
  const FINAL_RAMP_PACE_FACTOR = 0.85;
  const DEFAULT_PARTIAL_DEDUPE_MS = 1400;
  const BEST_SCORE_STORAGE_KEY = "apps4kids.whack-a-mole.bestScore.v1";

  let cachedConceptKeyMod = null;
  function getConceptKeyMod() {
    if (cachedConceptKeyMod) return cachedConceptKeyMod;
    if (typeof globalThis !== "undefined" && globalThis.Apps4KidsConceptKey) {
      cachedConceptKeyMod = globalThis.Apps4KidsConceptKey;
      return cachedConceptKeyMod;
    }
    if (typeof require === "function") {
      try {
        cachedConceptKeyMod = require("../../shared/concept-key.js");
        return cachedConceptKeyMod;
      } catch (_err) {
        return null;
      }
    }
    return null;
  }

  function getCanonicalConceptKey(item) {
    if (!item || typeof item !== "object") return "";
    const mod = getConceptKeyMod();
    if (mod && typeof mod.getCanonicalConceptKey === "function") {
      const key = mod.getCanonicalConceptKey(item);
      return key === "concept:unknown" ? "" : key;
    }
    return "";
  }

  function areConceptKeysEquivalent(keyA, keyB) {
    if (!keyA || !keyB) return false;
    const mod = getConceptKeyMod();
    if (mod && typeof mod.areConceptKeysEquivalent === "function") {
      return mod.areConceptKeysEquivalent(keyA, keyB);
    }
    if (keyA === keyB) return true;
    const numA = /^(?:num|ord):(\d+)$/.exec(keyA);
    const numB = /^(?:num|ord):(\d+)$/.exec(keyB);
    return Boolean(numA && numB && numA[1] === numB[1]);
  }

  function getStreakMultiplier(streak) {
    if (streak >= 5) return 3;
    if (streak >= 3) return 2;
    return 1;
  }

  function normalizeSpokenSimple(raw) {
    return String(raw || "")
      .toLowerCase()
      .replace(/[^a-z0-9\s]+/g, " ")
      .replace(/\s+/g, " ")
      .trim();
  }

  function readBestScore(storage) {
    const store = storage || (typeof localStorage !== "undefined" ? localStorage : null);
    if (!store || typeof store.getItem !== "function") return 0;
    try {
      const val = parseInt(store.getItem(BEST_SCORE_STORAGE_KEY), 10);
      return Number.isFinite(val) && val > 0 ? val : 0;
    } catch (_err) {
      return 0;
    }
  }

  function updateBestScore(score, storage) {
    const safeScore = Number.isFinite(score) && score > 0 ? Math.floor(score) : 0;
    const prevBest = readBestScore(storage);
    const isNewBest = safeScore > 0 && safeScore > prevBest;
    const bestScore = isNewBest ? safeScore : prevBest;
    if (isNewBest) {
      const store = storage || (typeof localStorage !== "undefined" ? localStorage : null);
      if (store && typeof store.setItem === "function") {
        try {
          store.setItem(BEST_SCORE_STORAGE_KEY, String(bestScore));
        } catch (_err) {
          // Ignore storage quota/private-mode errors
        }
      }
    }
    return { bestScore, isNewBest, previousBest: prevBest };
  }

  function formatScoreSummary(result, bestInfo) {
    const score = result && Number.isFinite(result.score) ? result.score : 0;
    const maxStreak = result && Number.isFinite(result.maxStreak) ? result.maxStreak : 0;
    const best = bestInfo && Number.isFinite(bestInfo.bestScore) ? bestInfo.bestScore : score;
    const isNewBest = Boolean(bestInfo && bestInfo.isNewBest);
    return {
      headline: isNewBest ? "NEW BEST! " + score + " pts" : "Score: " + score + " pts",
      detail: "Best: " + best + " pts \u00b7 Best Streak: " + maxStreak,
      cheeringCritters: ["fox", "bunny", "bear", "frog"],
    };
  }

  function formatHudHtml(state) {
    const scoreVal = state && Number.isFinite(state.score) ? state.score : 0;
    const bestVal = Math.max(readBestScore(), scoreVal);
    const mult = (state && state.streakMultiplier) || 1;
    const streakVal = (state && state.streak) || 0;
    return (
      '<span class="whack-hud-score">' + scoreVal + " pts</span>" +
      (streakVal >= 2 ? '<span class="whack-hud-streak' + (mult >= 3 ? " streak-x3" : "") + '">' + (mult > 1 ? "x" + mult + " " : "") + "&#9733;" + streakVal + "</span>" : "") +
      (state && state.isFinalRamp ? '<span class="whack-hud-ramp">FINAL 3!</span>' : "") +
      (bestVal > 0 ? '<span class="whack-hud-best">Best ' + bestVal + "</span>" : "")
    );
  }

  function normalizeUtteranceSet(item) {
    const out = new Set();
    if (!item || !Array.isArray(item.accepted_utterances)) return out;
    for (const raw of item.accepted_utterances) {
      if (typeof raw !== "string") continue;
      const cleaned = raw
        .toLowerCase()
        .replace(/[^a-z0-9\s]+/g, " ")
        .replace(/\s+/g, " ")
        .trim();
      if (cleaned) out.add(cleaned);
    }
    return out;
  }

  // Enforces symmetric confusable_with, dynamic utterance-overlap, AND canonical concept equivalence
  function isConfusablePair(itemA, itemB) {
    if (!itemA || !itemB) return false;
    if (itemA.id === itemB.id) return true;

    const confA = Array.isArray(itemA.confusable_with) ? itemA.confusable_with : [];
    const confB = Array.isArray(itemB.confusable_with) ? itemB.confusable_with : [];
    if (confA.includes(itemB.id) || confB.includes(itemA.id)) {
      return true;
    }

    const conceptA = getCanonicalConceptKey(itemA);
    const conceptB = getCanonicalConceptKey(itemB);
    if (conceptA && conceptB && areConceptKeysEquivalent(conceptA, conceptB)) {
      return true;
    }

    const uttA = normalizeUtteranceSet(itemA);
    const uttB = normalizeUtteranceSet(itemB);
    for (const u of uttA) {
      if (uttB.has(u)) return true;
    }
    return false;
  }

  function normalizeDomainKey(domain) {
    return typeof domain === "string" ? domain.trim().toLowerCase().replace(/^\d+_/, "") : "";
  }

  function filterItemsForSession(items, domains, tier) {
    if (!Array.isArray(items)) return [];
    const tierNum = Math.max(1, Math.min(4, Number(tier) || 1));
    const domainSet =
      Array.isArray(domains) && domains.length > 0
        ? new Set(domains.map(normalizeDomainKey).filter(Boolean))
        : null;

    return items.filter(function (item) {
      if (!item || typeof item.id !== "string") return false;
      if (domainSet && item.domain && !domainSet.has(normalizeDomainKey(item.domain))) {
        return false;
      }
      if (typeof item.tier === "number" && item.tier > tierNum) return false;
      if (!Array.isArray(item.accepted_utterances) || item.accepted_utterances.length === 0) {
        return false;
      }
      return true;
    });
  }

  function createWhackAMoleEngine(options) {
    const opts = options || {};
    const items = Array.isArray(opts.items) ? opts.items.slice() : [];
    if (items.length === 0) {
      throw new Error("createWhackAMoleEngine requires a non-empty items array");
    }
    const tier = Math.max(1, Math.min(4, Number(opts.tier) || 1));
    const preset = TIER_CONFIG[tier] || TIER_CONFIG[1];
    const config = {
      tier,
      maxSimultaneousMoles: opts.maxSimultaneousMoles || preset.maxSimultaneousMoles,
      dwellMs: opts.dwellMs || preset.dwellMs,
      spawnIntervalMs: opts.spawnIntervalMs || preset.spawnIntervalMs,
      roundTargetBops: opts.roundTargetBops || preset.roundTargetBops,
      maxRetriesBeforeHint:
        typeof opts.maxRetriesBeforeHint === "number"
          ? opts.maxRetriesBeforeHint
          : preset.maxRetriesBeforeHint,
      postHintGraceMs: opts.postHintGraceMs || preset.postHintGraceMs,
      holeCount: opts.holeCount || HOLE_COUNT,
      bopCooldownMs:
        typeof opts.bopCooldownMs === "number"
          ? Math.max(0, opts.bopCooldownMs)
          : DEFAULT_BOP_COOLDOWN_MS,
      goldenSpawnChance:
        typeof opts.goldenSpawnChance === "number"
          ? Math.max(0, Math.min(1, opts.goldenSpawnChance))
          : GOLDEN_SPAWN_CHANCE,
      partialDedupeMs:
        typeof opts.partialDedupeMs === "number"
          ? Math.max(0, opts.partialDedupeMs)
          : DEFAULT_PARTIAL_DEDUPE_MS,
    };

    const matcherMod = opts.voiceMatcher;
    if (!matcherMod || typeof matcherMod.createCurriculumMatcher !== "function") {
      throw new Error("createWhackAMoleEngine requires voiceMatcher module");
    }
    const matcher = matcherMod.createCurriculumMatcher(items);
    const rng = typeof opts.rng === "function" ? opts.rng : Math.random;

    const itemById = new Map();
    for (const it of items) itemById.set(it.id, it);

    let status = "idle"; // idle | playing | round_complete | stopped
    let bops = 0;
    let score = 0;
    let streak = 0;
    let maxStreak = 0;
    let goldenSpawnedInRound = false;
    let totalSpawns = 0;
    let totalHints = 0;
    let unrecognizedCount = 0;
    let micGated = false;
    let lastSpawnMs = -Infinity;
    let lastPartialBop = null;
    let activeMoles = [];
    let recentBops = [];
    let requeueIds = [];
    let drawDeck = [];

    function refillDeck() {
      drawDeck = items.map(function (it) {
        return it.id;
      });
      // Deterministic Fisher-Yates shuffle using injected rng
      for (let i = drawDeck.length - 1; i > 0; i--) {
        const j = Math.floor(rng() * (i + 1));
        const tmp = drawDeck[i];
        drawDeck[i] = drawDeck[j];
        drawDeck[j] = tmp;
      }
    }

    function pruneRecentBops(nowMs) {
      if (recentBops.length === 0) return;
      recentBops = recentBops.filter(function (entry) {
        return nowMs < entry.expiresAtMs;
      });
    }

    function canCoexistWithActive(candidateItem) {
      for (const mole of activeMoles) {
        if (isConfusablePair(candidateItem, mole.item)) {
          return false;
        }
      }
      for (const entry of recentBops) {
        if (isConfusablePair(candidateItem, entry.item)) {
          return false;
        }
      }
      return true;
    }

    function pickNextCandidateItem() {
      // 1. Prefer gently re-queued items first
      for (let i = 0; i < requeueIds.length; i++) {
        const candidate = itemById.get(requeueIds[i]);
        if (candidate && canCoexistWithActive(candidate)) {
          requeueIds.splice(i, 1);
          return candidate;
        }
      }
      // 2. Draw from shuffled deck
      if (drawDeck.length === 0) refillDeck();
      for (let i = 0; i < drawDeck.length; i++) {
        const candidate = itemById.get(drawDeck[i]);
        if (candidate && canCoexistWithActive(candidate)) {
          drawDeck.splice(i, 1);
          return candidate;
        }
      }
      // 3. Fallback scan across full pool in case deck tail only had conflicting items
      for (const candidate of items) {
        if (canCoexistWithActive(candidate)) {
          return candidate;
        }
      }
      return null;
    }

    function pickFreeHoleIndex() {
      const occupied = new Set(
        activeMoles.map(function (m) {
          return m.holeIndex;
        })
      );
      const coolingHoles = new Set(
        recentBops.map(function (entry) {
          return entry.holeIndex;
        })
      );
      const preferredFree = [];
      const fallbackFree = [];
      for (let i = 0; i < config.holeCount; i++) {
        if (!occupied.has(i)) {
          if (!coolingHoles.has(i)) {
            preferredFree.push(i);
          } else {
            fallbackFree.push(i);
          }
        }
      }
      const free = preferredFree.length > 0 ? preferredFree : fallbackFree;
      if (free.length === 0) return -1;
      const pick = Math.floor(rng() * free.length);
      return free[Math.min(free.length - 1, Math.max(0, pick))];
    }

    function isInFinalRamp() {
      return config.roundTargetBops - bops <= FINAL_RAMP_REMAINING_BOPS;
    }

    function getEffectivePacing() {
      const ramp = isInFinalRamp();
      return {
        isFinalRamp: ramp,
        spawnIntervalMs: ramp
          ? Math.round(config.spawnIntervalMs * FINAL_RAMP_PACE_FACTOR)
          : config.spawnIntervalMs,
        dwellMs: ramp
          ? Math.round(config.dwellMs * FINAL_RAMP_PACE_FACTOR)
          : config.dwellMs,
      };
    }

    function start(nowMs) {
      const t = typeof nowMs === "number" ? nowMs : Date.now();
      status = "playing";
      bops = 0;
      score = 0;
      streak = 0;
      maxStreak = 0;
      goldenSpawnedInRound = false;
      totalSpawns = 0;
      totalHints = 0;
      unrecognizedCount = 0;
      micGated = false;
      lastPartialBop = null;
      activeMoles = [];
      recentBops = [];
      requeueIds = [];
      refillDeck();
      lastSpawnMs = t - config.spawnIntervalMs;
      return getState();
    }

    function stop() {
      status = "stopped";
      micGated = false;
      return getState();
    }

    function tick(nowMs) {
      const t = typeof nowMs === "number" ? nowMs : Date.now();
      const events = [];
      if (status !== "playing") return events;

      pruneRecentBops(t);

      // Pause expiry timers while prerecorded hint audio is playing
      if (!micGated) {
        const remaining = [];
        for (const mole of activeMoles) {
          if (t >= mole.expiresAtMs) {
            streak = 0;
            if (!requeueIds.includes(mole.itemId)) {
              requeueIds.push(mole.itemId);
            }
            events.push({
              type: "duck_down",
              sfx: "duck_down",
              holeIndex: mole.holeIndex,
              itemId: mole.itemId,
            });
          } else {
            remaining.push(mole);
          }
        }
        activeMoles = remaining;
      }

      // Spawn a new mole if below concurrency cap and interval elapsed (or board is empty)
      const pacing = getEffectivePacing();
      const needsImmediate = activeMoles.length === 0;
      const intervalElapsed = t - lastSpawnMs >= pacing.spawnIntervalMs;
      if (
        activeMoles.length < config.maxSimultaneousMoles &&
        (needsImmediate || intervalElapsed)
      ) {
        const holeIndex = pickFreeHoleIndex();
        const item = pickNextCandidateItem();
        if (holeIndex !== -1 && item) {
          const hasActiveGolden = activeMoles.some(function (m) {
            return Boolean(m.isGolden);
          });
          const remainingBops = Math.max(0, config.roundTargetBops - bops);
          const mustGuaranteeGolden =
            !goldenSpawnedInRound &&
            (remainingBops <= 2 || totalSpawns + 1 >= config.roundTargetBops);
          const isGolden =
            mustGuaranteeGolden ||
            (!hasActiveGolden && config.goldenSpawnChance > 0 && rng() < config.goldenSpawnChance);
          if (isGolden) {
            goldenSpawnedInRound = true;
          }
          const mole = {
            uid: `mole-${++totalSpawns}`,
            holeIndex,
            itemId: item.id,
            item,
            spawnedAtMs: t,
            dwellMs: pacing.dwellMs,
            expiresAtMs: t + pacing.dwellMs,
            hinted: false,
            isGolden: Boolean(isGolden),
          };
          activeMoles.push(mole);
          lastSpawnMs = t;
          events.push({
            type: "pop_up",
            sfx: "pop_up",
            holeIndex: mole.holeIndex,
            itemId: mole.itemId,
            isGolden: mole.isGolden,
            mole,
          });
        }
      }

      return events;
    }

    function applyBopAtIndex(idx, t, match, isPartial, rawText) {
      const bopped = activeMoles.splice(idx, 1)[0];
      if (config.bopCooldownMs > 0) {
        recentBops.push({
          item: bopped.item,
          holeIndex: bopped.holeIndex,
          expiresAtMs: t + config.bopCooldownMs,
        });
      }
      bops++;
      streak++;
      if (streak > maxStreak) maxStreak = streak;
      const elapsedMs = Math.max(0, t - bopped.spawnedAtMs);
      const moleDwellMs = bopped.dwellMs || config.dwellMs;
      const isQuickBop = elapsedMs <= moleDwellMs * QUICK_BOP_RATIO;
      const basePoints = BASE_BOP_POINTS + (isQuickBop ? QUICK_BOP_BONUS : 0);
      const streakMultiplier = getStreakMultiplier(streak);
      const goldenMultiplier = bopped.isGolden ? 2 : 1;
      const pointsAwarded = basePoints * streakMultiplier * goldenMultiplier;
      score += pointsAwarded;
      unrecognizedCount = 0;
      if (isPartial && config.partialDedupeMs > 0) {
        lastPartialBop = {
          itemId: bopped.itemId,
          normalizedText: normalizeSpokenSimple(rawText),
          matchedPhrase: normalizeSpokenSimple(match && match.matchedPhrase),
          expiresAtMs: t + config.partialDedupeMs,
        };
      } else {
        lastPartialBop = null;
      }
      const roundComplete = bops >= config.roundTargetBops;
      if (roundComplete) {
        status = "round_complete";
      }
      return {
        action: "bop",
        sfx: "bop",
        winSfx: roundComplete ? "round_win" : null,
        roundComplete,
        isPartial: Boolean(isPartial),
        mole: bopped,
        match,
        bops,
        roundTargetBops: config.roundTargetBops,
        pointsAwarded,
        isQuickBop,
        isGolden: Boolean(bopped.isGolden),
        streak,
        maxStreak,
        streakMultiplier,
        score,
      };
    }

    function isDuplicateOfRecentPartial(rawText, t) {
      if (!lastPartialBop || t > lastPartialBop.expiresAtMs) {
        return false;
      }
      const norm = normalizeSpokenSimple(rawText);
      if (!norm) return false;
      if (
        (lastPartialBop.normalizedText &&
          (norm === lastPartialBop.normalizedText ||
            norm.includes(lastPartialBop.normalizedText) ||
            lastPartialBop.normalizedText.includes(norm))) ||
        (lastPartialBop.matchedPhrase &&
          (norm === lastPartialBop.matchedPhrase || norm.includes(lastPartialBop.matchedPhrase)))
      ) {
        return true;
      }
      const prevMatch = matcher.matchActiveMoles(rawText, [lastPartialBop.itemId]);
      return Boolean(prevMatch && prevMatch.matched && prevMatch.matchedId === lastPartialBop.itemId);
    }

    function handlePartialUtterance(rawText, options) {
      const callOpts = options || {};
      const t = typeof callOpts.nowMs === "number" ? callOpts.nowMs : Date.now();
      if (status !== "playing") {
        return { action: "ignored_not_playing", status };
      }
      if (micGated) {
        return { action: "ignored_mic_gated" };
      }
      const activeIds = activeMoles.map(function (m) {
        return m.itemId;
      });
      if (activeIds.length === 0) {
        return { action: "ignored_partial" };
      }
      const match = matcher.matchActiveMoles(rawText, activeIds, {
        confidence: callOpts.confidence,
        minConfidence: callOpts.minConfidence,
      });
      if (match.command) {
        return { action: "ignored_partial_command", match };
      }
      if (match.matched && match.matchedId) {
        const idx = activeMoles.findIndex(function (m) {
          return m.itemId === match.matchedId;
        });
        if (idx !== -1) {
          return applyBopAtIndex(idx, t, match, true, rawText);
        }
      }
      return { action: "ignored_partial", match };
    }

    function handleUtterance(rawText, options) {
      const callOpts = options || {};
      const t = typeof callOpts.nowMs === "number" ? callOpts.nowMs : Date.now();

      if (status !== "playing") {
        return { action: "ignored_not_playing", status };
      }

      if (micGated) {
        return { action: "ignored_mic_gated" };
      }

      const activeIds = activeMoles.map(function (m) {
        return m.itemId;
      });
      const match = matcher.matchActiveMoles(rawText, activeIds, {
        confidence: callOpts.confidence,
        minConfidence: callOpts.minConfidence,
      });

      if (match.command) {
        if (match.command === "stop") {
          status = "stopped";
        }
        return { action: "command", command: match.command, match };
      }

      if (match.matched && match.matchedId) {
        const idx = activeMoles.findIndex(function (m) {
          return m.itemId === match.matchedId;
        });
        if (idx !== -1) {
          return applyBopAtIndex(idx, t, match, false, rawText);
        }
      }

      if (isDuplicateOfRecentPartial(rawText, t)) {
        const dedupedId = lastPartialBop.itemId;
        lastPartialBop = null;
        return { action: "ignored_partial_dedupe", itemId: dedupedId, match };
      }

      // Unrecognized speech while moles are visible -> 2 retries then gentle prerecorded hint
      if (activeMoles.length > 0 && match.reason !== "empty") {
        unrecognizedCount++;
        if (unrecognizedCount >= config.maxRetriesBeforeHint) {
          unrecognizedCount = 0;
          streak = 0;
          const oldest = activeMoles[0];
          oldest.hinted = true;
          oldest.expiresAtMs = Math.max(oldest.expiresAtMs, t) + config.postHintGraceMs;
          micGated = true;
          totalHints++;
          return {
            action: "hint",
            mole: oldest,
            audioSequence: ["prompt:hint_try_saying", `item:${oldest.itemId}`],
            match,
          };
        }
        return {
          action: "retry",
          unrecognizedCount,
          retriesRemaining: config.maxRetriesBeforeHint - unrecognizedCount,
          match,
        };
      }

      return { action: "ignored", match };
    }

    function finishHintPlayback(nowMs) {
      const t = typeof nowMs === "number" ? nowMs : Date.now();
      micGated = false;
      for (const mole of activeMoles) {
        if (mole.expiresAtMs < t + 2500) {
          mole.expiresAtMs = t + 2500;
        }
      }
      return getState();
    }

    function getGrammar() {
      const sessionIds = items.map(function (it) {
        return it.id;
      });
      return matcher.buildConstrainedGrammar(sessionIds, { includeCommands: true });
    }

    function getState() {
      return {
        status,
        tier: config.tier,
        bops,
        roundTargetBops: config.roundTargetBops,
        score,
        streak,
        maxStreak,
        streakMultiplier: getStreakMultiplier(streak),
        isFinalRamp: isInFinalRamp(),
        goldenSpawnedInRound,
        totalSpawns,
        totalHints,
        unrecognizedCount,
        micGated,
        activeMoles: activeMoles.slice(),
        requeueIds: requeueIds.slice(),
      };
    }

    return {
      config,
      start,
      stop,
      tick,
      handlePartialUtterance,
      handleUtterance,
      finishHintPlayback,
      getGrammar,
      getState,
    };
  }

  return {
    HOLE_COUNT,
    DEFAULT_BOP_COOLDOWN_MS,
    BASE_BOP_POINTS,
    QUICK_BOP_BONUS,
    QUICK_BOP_RATIO,
    GOLDEN_SPAWN_CHANCE,
    FINAL_RAMP_REMAINING_BOPS,
    FINAL_RAMP_PACE_FACTOR,
    DEFAULT_PARTIAL_DEDUPE_MS,
    BEST_SCORE_STORAGE_KEY,
    TIER_CONFIG,
    getStreakMultiplier,
    readBestScore,
    updateBestScore,
    formatScoreSummary,
    formatHudHtml,
    getCanonicalConceptKey,
    areConceptKeysEquivalent,
    normalizeUtteranceSet,
    isConfusablePair,
    filterItemsForSession,
    createWhackAMoleEngine,
  };
});
