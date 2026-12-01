(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory();
  } else {
    root.Apps4KidsSteppingStonesEngine = factory();
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  const SUPPORTED_DOMAINS = Object.freeze([
    "02_numbers_quantities",
    "04_shapes_spatial",
    "05_colors_measurement",
  ]);

  const TIER_CONFIG = Object.freeze({
    1: Object.freeze({
      tier: 1,
      rows: 4,
      stonesPerRow: 2,
      idleHintMs: 12000,
      maxRetriesBeforeHint: 2,
      postHintGraceMs: 6000,
    }),
    2: Object.freeze({
      tier: 2,
      rows: 4,
      stonesPerRow: 3,
      idleHintMs: 10500,
      maxRetriesBeforeHint: 2,
      postHintGraceMs: 5000,
    }),
    3: Object.freeze({
      tier: 3,
      rows: 5,
      stonesPerRow: 3,
      idleHintMs: 9000,
      maxRetriesBeforeHint: 2,
      postHintGraceMs: 4500,
    }),
    4: Object.freeze({
      tier: 4,
      rows: 5,
      stonesPerRow: 3,
      idleHintMs: 7500,
      maxRetriesBeforeHint: 2,
      postHintGraceMs: 4000,
    }),
  });

  function createSeededRng(seed) {
    let s;
    if (seed === undefined || seed === null) {
      s = 1;
    } else if (typeof seed === "number") {
      s = seed >>> 0;
    } else {
      const str = String(seed);
      let hash = 2166136261;
      for (let i = 0; i < str.length; i++) {
        hash ^= str.charCodeAt(i);
        hash = Math.imul(hash, 16777619);
      }
      s = hash >>> 0;
    }
    if (s === 0) s = 1;

    return function rng() {
      s = (s + 0x6d2b79f5) >>> 0;
      let t = Math.imul(s ^ (s >>> 15), 1 | s);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function normalizeUtteranceSet(item) {
    const out = new Set();
    if (!item || !Array.isArray(item.accepted_utterances)) return out;
    for (const u of item.accepted_utterances) {
      const norm = String(u || "")
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9\s]/g, "")
        .replace(/\s+/g, " ");
      if (norm) out.add(norm);
    }
    return out;
  }

  function isConfusablePair(itemA, itemB) {
    if (!itemA || !itemB) return false;
    if (itemA.id === itemB.id) return true;

    const confA = Array.isArray(itemA.confusable_with) ? itemA.confusable_with : [];
    const confB = Array.isArray(itemB.confusable_with) ? itemB.confusable_with : [];
    if (confA.includes(itemB.id) || confB.includes(itemA.id)) return true;

    const setA = normalizeUtteranceSet(itemA);
    const setB = normalizeUtteranceSet(itemB);
    for (const u of setA) {
      if (setB.has(u)) return true;
    }
    return false;
  }

  function normalizeDomainKey(domain) {
    return String(domain || "")
      .trim()
      .toLowerCase()
      .replace(/^\d+_/, "");
  }

  function filterItemsForSession(items, domains, tier) {
    if (!Array.isArray(items)) return [];
    const allowedDomains =
      Array.isArray(domains) && domains.length > 0
        ? new Set(domains.map(normalizeDomainKey))
        : new Set(SUPPORTED_DOMAINS.map(normalizeDomainKey));
    const maxTier = Number(tier) || 1;

    return items.filter((item) => {
      if (!item || !item.id) return false;
      if (!Array.isArray(item.accepted_utterances) || item.accepted_utterances.length === 0) {
        return false;
      }
      const itemDomain = normalizeDomainKey(item.domain || item.domain_id);
      if (itemDomain && !allowedDomains.has(itemDomain)) return false;
      const itemTier = Number(item.tier || 1);
      if (itemTier > maxTier) return false;
      return true;
    });
  }

  function shuffleArray(arr, rng) {
    const copy = arr.slice();
    for (let i = copy.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      const tmp = copy[i];
      copy[i] = copy[j];
      copy[j] = tmp;
    }
    return copy;
  }

  function createSteppingStonesEngine(options) {
    const opts = options || {};
    const rawItems = Array.isArray(opts.items) ? opts.items : [];
    const items = rawItems.filter(
      (it) => it && it.id && Array.isArray(it.accepted_utterances) && it.accepted_utterances.length > 0
    );
    if (items.length === 0) {
      throw new Error("createSteppingStonesEngine requires a non-empty items array");
    }
    const voiceMatcher = opts.voiceMatcher;
    if (!voiceMatcher || typeof voiceMatcher.createCurriculumMatcher !== "function") {
      throw new Error("createSteppingStonesEngine requires voiceMatcher.createCurriculumMatcher");
    }

    const tierNum = Number(opts.tier || 1);
    const config = TIER_CONFIG[tierNum] || TIER_CONFIG[1];
    const rng =
      typeof opts.rng === "function"
        ? opts.rng
        : opts.seed !== undefined && opts.seed !== null
          ? createSeededRng(opts.seed)
          : Math.random;

    const matcher = voiceMatcher.createCurriculumMatcher(items);

    let status = "idle";
    let trail = [];
    let currentRowIndex = 0;
    let stars = 0;
    let bonusStarsEarned = 0;
    let splashCount = 0;
    let totalHints = 0;
    let unrecognizedCount = 0;
    let micGated = false;
    let lastActivityMs = 0;
    let pathHistory = [];

    function buildTrail() {
      let drawDeck = shuffleArray(items, rng);
      let deckPos = 0;

      function nextCandidatePool() {
        if (deckPos >= drawDeck.length) {
          drawDeck = shuffleArray(items, rng);
          deckPos = 0;
        }
        const ordered = drawDeck.slice(deckPos).concat(drawDeck.slice(0, deckPos));
        deckPos = (deckPos + 1) % drawDeck.length;
        return ordered;
      }

      const built = [];
      for (let rowIndex = 0; rowIndex < config.rows; rowIndex++) {
        let targetKinds;
        if (config.stonesPerRow === 2) {
          targetKinds = rowIndex % 2 === 0 ? ["safe", "bonus"] : ["safe", "muddy"];
        } else {
          targetKinds = ["safe", "bonus", "muddy"];
          while (targetKinds.length < config.stonesPerRow) {
            targetKinds.push("safe");
          }
        }

        const chosen = [];
        const pool = nextCandidatePool();

        for (const kind of targetKinds) {
          let picked = null;
          for (const candidate of pool) {
            if (chosen.every((existing) => !isConfusablePair(candidate, existing.item))) {
              picked = candidate;
              break;
            }
          }
          if (picked) {
            chosen.push({ item: picked, kind });
          } else if (chosen.length === 0 && pool.length > 0) {
            chosen.push({ item: pool[0], kind: kind === "muddy" ? "safe" : kind });
          }
        }

        const shuffled = shuffleArray(chosen, rng);
        const stones = shuffled.map((entry, stoneIndex) => ({
          uid: "stone-" + rowIndex + "-" + stoneIndex,
          rowIndex,
          stoneIndex,
          itemId: entry.item.id,
          item: entry.item,
          kind: entry.kind,
          bonusStars: entry.kind === "bonus" ? 1 : 0,
          hinted: false,
          splashed: false,
          stepped: false,
        }));

        built.push({
          rowIndex,
          stones,
          completed: false,
        });
      }
      return built;
    }

    function getCurrentRow() {
      return status === "playing" && trail[currentRowIndex] ? trail[currentRowIndex] : null;
    }

    function getState() {
      return {
        status,
        tier: config.tier,
        totalRows: trail.length,
        currentRowIndex,
        stars,
        bonusStarsEarned,
        splashCount,
        totalHints,
        unrecognizedCount,
        micGated,
        currentRow: getCurrentRow(),
        trail: trail.slice(),
        pathHistory: pathHistory.slice(),
      };
    }

    function start(nowMs) {
      const t = typeof nowMs === "number" ? nowMs : Date.now();
      status = "playing";
      currentRowIndex = 0;
      stars = 0;
      bonusStarsEarned = 0;
      splashCount = 0;
      totalHints = 0;
      unrecognizedCount = 0;
      micGated = false;
      pathHistory = [];
      lastActivityMs = t;
      trail = buildTrail();
      return getState();
    }

    function stop() {
      status = "stopped";
      micGated = false;
      return getState();
    }

    function pickHintStone(row) {
      const safeStones = row.stones.filter((s) => s.kind !== "muddy");
      const unhinted = safeStones.find((s) => !s.hinted);
      return unhinted || safeStones[0] || row.stones[0];
    }

    function tick(nowMs) {
      if (status !== "playing" || micGated) return [];
      const row = trail[currentRowIndex];
      if (!row) return [];
      const t = typeof nowMs === "number" ? nowMs : Date.now();
      if (t - lastActivityMs >= config.idleHintMs) {
        const hintStone = pickHintStone(row);
        hintStone.hinted = true;
        micGated = true;
        totalHints += 1;
        lastActivityMs = t;
        return [
          {
            type: "hint",
            trigger: "idle",
            rowIndex: currentRowIndex,
            stone: hintStone,
            audioSequence: ["prompt:hint_try_saying", "item:" + hintStone.itemId],
          },
        ];
      }
      return [];
    }

    function handleUtterance(rawText, callOpts) {
      if (status !== "playing") {
        return { action: "ignored_not_playing", status };
      }
      if (micGated) {
        return { action: "ignored_mic_gated" };
      }

      const cOpts = callOpts || {};
      const t = typeof cOpts.nowMs === "number" ? cOpts.nowMs : Date.now();
      const row = trail[currentRowIndex];
      const activeIds = row ? row.stones.map((s) => s.itemId) : [];

      const matchOpts = {};
      if (cOpts.confidence !== undefined) matchOpts.confidence = cOpts.confidence;
      if (cOpts.minConfidence !== undefined) matchOpts.minConfidence = cOpts.minConfidence;
      const match = matcher.matchActiveMoles(rawText, activeIds, matchOpts);

      if (match && match.command === "stop") {
        status = "stopped";
        return { action: "command", command: "stop", match };
      }
      if (match && match.command === "repeat") {
        lastActivityMs = t;
        return { action: "command", command: "repeat", match };
      }

      if (match && match.matched && match.matchedId && row) {
        const stone = row.stones.find((s) => s.itemId === match.matchedId);
        if (stone) {
          if (stone.kind === "muddy") {
            stone.splashed = true;
            splashCount += 1;
            unrecognizedCount = 0;
            lastActivityMs = t;
            return {
              action: "splash",
              sfx: "duck_down",
              rowIndex: currentRowIndex,
              stone,
              splashCount,
              match,
            };
          }

          stone.stepped = true;
          row.completed = true;
          const starsAwarded = stone.kind === "bonus" ? 2 : 1;
          stars += starsAwarded;
          if (stone.kind === "bonus") {
            bonusStarsEarned += 1;
          }
          unrecognizedCount = 0;
          lastActivityMs = t;

          const prevRowIndex = currentRowIndex;
          currentRowIndex += 1;
          pathHistory.push({
            rowIndex: prevRowIndex,
            stoneIndex: stone.stoneIndex,
            itemId: stone.itemId,
            kind: stone.kind,
            starsAwarded,
          });

          const roundComplete = currentRowIndex >= trail.length;
          if (roundComplete) {
            status = "round_complete";
          }

          return {
            action: "step",
            sfx: "bop",
            winSfx: roundComplete ? "round_win" : null,
            roundComplete,
            bonus: stone.kind === "bonus",
            starsAwarded,
            stars,
            bonusStarsEarned,
            rowIndex: prevRowIndex,
            nextRowIndex: currentRowIndex,
            stone,
            match,
          };
        }
      }

      if (match && match.reason !== "empty") {
        unrecognizedCount += 1;
        lastActivityMs = t;
        if (unrecognizedCount >= config.maxRetriesBeforeHint) {
          unrecognizedCount = 0;
          const hintStone = pickHintStone(row);
          hintStone.hinted = true;
          micGated = true;
          totalHints += 1;
          return {
            action: "hint",
            trigger: "retries",
            rowIndex: currentRowIndex,
            stone: hintStone,
            audioSequence: ["prompt:hint_try_saying", "item:" + hintStone.itemId],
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
      lastActivityMs = t;
      return getState();
    }

    function getGrammar() {
      return matcher.buildConstrainedGrammar(
        items.map((it) => it.id),
        { includeCommands: true }
      );
    }

    return {
      start,
      stop,
      tick,
      handleUtterance,
      finishHintPlayback,
      getGrammar,
      getCurrentRow,
      getState,
    };
  }

  return {
    SUPPORTED_DOMAINS,
    TIER_CONFIG,
    createSeededRng,
    normalizeUtteranceSet,
    isConfusablePair,
    normalizeDomainKey,
    filterItemsForSession,
    createSteppingStonesEngine,
  };
});
