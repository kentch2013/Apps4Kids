(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory();
  } else {
    root.Apps4KidsWhackAMoleEngine = factory();
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  const HOLE_COUNT = 6;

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

  const CONCEPT_WORD_TO_NUMBER = Object.freeze({
    zero: 0,
    one: 1,
    two: 2,
    three: 3,
    four: 4,
    five: 5,
    six: 6,
    seven: 7,
    eight: 8,
    nine: 9,
    ten: 10,
    eleven: 11,
    twelve: 12,
    thirteen: 13,
    fourteen: 14,
    fifteen: 15,
    sixteen: 16,
    seventeen: 17,
    eighteen: 18,
    nineteen: 19,
    twenty: 20,
  });

  const CONCEPT_ORDINAL_TO_NUMBER = Object.freeze({
    first: 1,
    "1st": 1,
    second: 2,
    "2nd": 2,
    third: 3,
    "3rd": 3,
    fourth: 4,
    "4th": 4,
    fifth: 5,
    "5th": 5,
    sixth: 6,
    "6th": 6,
    seventh: 7,
    "7th": 7,
    eighth: 8,
    "8th": 8,
    ninth: 9,
    "9th": 9,
    tenth: 10,
    "10th": 10,
  });

  function normalizeConceptText(raw) {
    return String(raw || "")
      .toLowerCase()
      .replace(/\b(five|ten)[\s-]+frame(s)?\b/g, " ")
      .replace(/[^a-z0-9\s]+/g, " ")
      .replace(/\s+/g, " ")
      .trim();
  }

  function extractOrdinalFromText(raw) {
    const tokens = normalizeConceptText(raw).split(" ").filter(Boolean);
    for (const tok of tokens) {
      if (Object.prototype.hasOwnProperty.call(CONCEPT_ORDINAL_TO_NUMBER, tok)) {
        return CONCEPT_ORDINAL_TO_NUMBER[tok];
      }
    }
    return null;
  }

  function extractNumberFromText(raw) {
    const cleaned = normalizeConceptText(raw);
    if (!cleaned) return null;
    const tokens = cleaned.split(" ");
    for (const tok of tokens) {
      if (/^\d+$/.test(tok)) {
        const n = parseInt(tok, 10);
        if (n >= 0 && n <= 20) return n;
      }
      if (Object.prototype.hasOwnProperty.call(CONCEPT_WORD_TO_NUMBER, tok)) {
        return CONCEPT_WORD_TO_NUMBER[tok];
      }
    }
    return null;
  }

  function getCanonicalConceptKey(item) {
    if (!item || typeof item !== "object") return "";

    const ordinalSources = [item.spoken_text, item.label, item.display_token, item.id];
    for (const src of ordinalSources) {
      const ord = extractOrdinalFromText(src);
      if (ord !== null) return `ord:${ord}`;
    }

    if (typeof item.display_token === "string" && /^\d+$/.test(item.display_token.trim())) {
      const n = parseInt(item.display_token.trim(), 10);
      if (n >= 0 && n <= 20) return `num:${n}`;
    }

    const textSources = [item.spoken_text, item.label];
    for (const src of textSources) {
      const n = extractNumberFromText(src);
      if (n !== null) return `num:${n}`;
    }

    if (typeof item.id === "string") {
      const idMatch = item.id.toLowerCase().match(/(?:^|[-_])(\d+|zero|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty)$/);
      if (idMatch) {
        const tok = idMatch[1];
        if (/^\d+$/.test(tok)) {
          const n = parseInt(tok, 10);
          if (n >= 0 && n <= 20) return `num:${n}`;
        } else if (Object.prototype.hasOwnProperty.call(CONCEPT_WORD_TO_NUMBER, tok)) {
          return `num:${CONCEPT_WORD_TO_NUMBER[tok]}`;
        }
      }
    }

    if (Array.isArray(item.accepted_utterances)) {
      for (const utt of item.accepted_utterances) {
        const n = extractNumberFromText(utt);
        if (n !== null) return `num:${n}`;
      }
    }

    const spokenNorm = normalizeConceptText(item.spoken_text);
    if (spokenNorm) return `concept:${spokenNorm}`;

    const labelNorm = normalizeConceptText(item.label);
    if (labelNorm) return `concept:${labelNorm}`;

    if (typeof item.id === "string") {
      const prefixMatch = item.id.toLowerCase().match(/^(?:color|shape-2d|shape-3d|letter)-([a-z0-9-]+)$/);
      if (prefixMatch) {
        const cleanedId = normalizeConceptText(prefixMatch[1]);
        if (cleanedId) return `concept:${cleanedId}`;
      }
    }

    return "";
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
    if (conceptA && conceptB && conceptA === conceptB) {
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
    let totalSpawns = 0;
    let totalHints = 0;
    let unrecognizedCount = 0;
    let micGated = false;
    let lastSpawnMs = -Infinity;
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

    function start(nowMs) {
      const t = typeof nowMs === "number" ? nowMs : Date.now();
      status = "playing";
      bops = 0;
      totalSpawns = 0;
      totalHints = 0;
      unrecognizedCount = 0;
      micGated = false;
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
      const needsImmediate = activeMoles.length === 0;
      const intervalElapsed = t - lastSpawnMs >= config.spawnIntervalMs;
      if (
        activeMoles.length < config.maxSimultaneousMoles &&
        (needsImmediate || intervalElapsed)
      ) {
        const holeIndex = pickFreeHoleIndex();
        const item = pickNextCandidateItem();
        if (holeIndex !== -1 && item) {
          const mole = {
            uid: `mole-${++totalSpawns}`,
            holeIndex,
            itemId: item.id,
            item,
            spawnedAtMs: t,
            expiresAtMs: t + config.dwellMs,
            hinted: false,
          };
          activeMoles.push(mole);
          lastSpawnMs = t;
          events.push({
            type: "pop_up",
            sfx: "pop_up",
            holeIndex: mole.holeIndex,
            itemId: mole.itemId,
            mole,
          });
        }
      }

      return events;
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
          const bopped = activeMoles.splice(idx, 1)[0];
          if (config.bopCooldownMs > 0) {
            recentBops.push({
              item: bopped.item,
              holeIndex: bopped.holeIndex,
              expiresAtMs: t + config.bopCooldownMs,
            });
          }
          bops++;
          unrecognizedCount = 0;
          const roundComplete = bops >= config.roundTargetBops;
          if (roundComplete) {
            status = "round_complete";
          }
          return {
            action: "bop",
            sfx: "bop",
            winSfx: roundComplete ? "round_win" : null,
            roundComplete,
            mole: bopped,
            match,
            bops,
            roundTargetBops: config.roundTargetBops,
          };
        }
      }

      // Unrecognized speech while moles are visible -> 2 retries then gentle prerecorded hint
      if (activeMoles.length > 0 && match.reason !== "empty") {
        unrecognizedCount++;
        if (unrecognizedCount >= config.maxRetriesBeforeHint) {
          unrecognizedCount = 0;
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
      handleUtterance,
      finishHintPlayback,
      getGrammar,
      getState,
    };
  }

  return {
    HOLE_COUNT,
    DEFAULT_BOP_COOLDOWN_MS,
    TIER_CONFIG,
    getCanonicalConceptKey,
    normalizeUtteranceSet,
    isConfusablePair,
    filterItemsForSession,
    createWhackAMoleEngine,
  };
});
