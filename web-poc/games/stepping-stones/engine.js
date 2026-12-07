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

  const SHAPE_ATTRIBUTE_RULES = Object.freeze({
    "shape-2d-circle": Object.freeze({
      ruleId: "shape_round",
      promptKey: "trail_shape_round",
      clueText: "Hop to the round shape!",
      ambiguousWith: ["shape-2d-circle", "shape-2d-oval", "shape-3d-sphere", "shape-2d-semicircle"],
    }),
    "shape-2d-triangle": Object.freeze({
      ruleId: "shape_3_sides",
      promptKey: "trail_shape_3_sides",
      clueText: "Hop to the shape with three sides!",
      ambiguousWith: ["shape-2d-triangle", "shape-3d-pyramid", "shape-3d-cone"],
    }),
    "shape-2d-square": Object.freeze({
      ruleId: "shape_4_equal_sides",
      promptKey: "trail_shape_4_equal_sides",
      clueText: "Hop to the shape with four equal sides!",
      ambiguousWith: ["shape-2d-square", "shape-3d-cube"],
    }),
    "shape-2d-rectangle": Object.freeze({
      ruleId: "shape_rectangle",
      promptKey: "trail_shape_rectangle",
      clueText: "Hop to the shape with two long sides and two short sides!",
      ambiguousWith: ["shape-2d-rectangle", "shape-3d-rectangular-prism"],
    }),
    "shape-2d-star": Object.freeze({
      ruleId: "shape_star",
      promptKey: "trail_shape_star",
      clueText: "Hop to the shape that shines in the sky!",
      ambiguousWith: ["shape-2d-star"],
    }),
    "shape-2d-heart": Object.freeze({
      ruleId: "shape_heart",
      promptKey: "trail_shape_heart",
      clueText: "Hop to the shape that means love!",
      ambiguousWith: ["shape-2d-heart"],
    }),
    "shape-2d-oval": Object.freeze({
      ruleId: "shape_oval",
      promptKey: "trail_shape_oval",
      clueText: "Hop to the shape shaped like an egg!",
      ambiguousWith: ["shape-2d-oval", "shape-2d-circle"],
    }),
    "shape-2d-diamond": Object.freeze({
      ruleId: "shape_diamond",
      promptKey: "trail_shape_diamond",
      clueText: "Hop to the shape shaped like a kite!",
      ambiguousWith: ["shape-2d-diamond"],
    }),
    "shape-2d-pentagon": Object.freeze({
      ruleId: "shape_5_sides",
      promptKey: "trail_shape_5_sides",
      clueText: "Hop to the shape with five sides!",
      ambiguousWith: ["shape-2d-pentagon"],
    }),
    "shape-2d-hexagon": Object.freeze({
      ruleId: "shape_6_sides",
      promptKey: "trail_shape_6_sides",
      clueText: "Hop to the shape with six sides!",
      ambiguousWith: ["shape-2d-hexagon"],
    }),
    "shape-2d-octagon": Object.freeze({
      ruleId: "shape_8_sides",
      promptKey: "trail_shape_8_sides",
      clueText: "Hop to the shape with eight sides!",
      ambiguousWith: ["shape-2d-octagon"],
    }),
    "shape-2d-crescent": Object.freeze({
      ruleId: "shape_crescent",
      promptKey: "trail_shape_crescent",
      clueText: "Hop to the shape shaped like the moon!",
      ambiguousWith: ["shape-2d-crescent"],
    }),
    "shape-3d-sphere": Object.freeze({
      ruleId: "shape_sphere",
      promptKey: "trail_shape_sphere",
      clueText: "Hop to the shape shaped like a ball!",
      ambiguousWith: ["shape-3d-sphere", "shape-2d-circle"],
    }),
    "shape-3d-cube": Object.freeze({
      ruleId: "shape_cube",
      promptKey: "trail_shape_cube",
      clueText: "Hop to the shape shaped like a box!",
      ambiguousWith: ["shape-3d-cube", "shape-2d-square", "shape-3d-rectangular-prism"],
    }),
    "shape-3d-cone": Object.freeze({
      ruleId: "shape_cone",
      promptKey: "trail_shape_cone",
      clueText: "Hop to the shape shaped like an ice cream cone!",
      ambiguousWith: ["shape-3d-cone"],
    }),
    "shape-3d-cylinder": Object.freeze({
      ruleId: "shape_cylinder",
      promptKey: "trail_shape_cylinder",
      clueText: "Hop to the shape shaped like a soup can!",
      ambiguousWith: ["shape-3d-cylinder"],
    }),
  });

  const COLOR_ASSOCIATION_RULES = Object.freeze({
    "color-red": Object.freeze({ ruleId: "color_red", promptKey: "trail_color_red", clueText: "Hop to the color of a fire truck!" }),
    "color-blue": Object.freeze({ ruleId: "color_blue", promptKey: "trail_color_blue", clueText: "Hop to the color of the sky!" }),
    "color-yellow": Object.freeze({ ruleId: "color_yellow", promptKey: "trail_color_yellow", clueText: "Hop to the color of the sun!" }),
    "color-green": Object.freeze({ ruleId: "color_green", promptKey: "trail_color_green", clueText: "Hop to the color of grass!" }),
    "color-orange": Object.freeze({ ruleId: "color_orange", promptKey: "trail_color_orange", clueText: "Hop to the color of a pumpkin!" }),
    "color-purple": Object.freeze({ ruleId: "color_purple", promptKey: "trail_color_purple", clueText: "Hop to the color of grapes!" }),
    "color-pink": Object.freeze({ ruleId: "color_pink", promptKey: "trail_color_pink", clueText: "Hop to the color of a flamingo!" }),
    "color-brown": Object.freeze({ ruleId: "color_brown", promptKey: "trail_color_brown", clueText: "Hop to the color of a teddy bear!" }),
    "color-white": Object.freeze({ ruleId: "color_white", promptKey: "trail_color_white", clueText: "Hop to the color of snow!" }),
    "color-black": Object.freeze({ ruleId: "color_black", promptKey: "trail_color_black", clueText: "Hop to the color of the night sky!" }),
    "color-gray": Object.freeze({ ruleId: "color_gray", promptKey: "trail_color_gray", clueText: "Hop to the color of a rainy cloud!" }),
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

  function extractCanonicalNumber(item) {
    const key = getCanonicalConceptKey(item);
    const m = key.match(/^num:(\d+)$/);
    return m ? parseInt(m[1], 10) : null;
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

    const conceptA = getCanonicalConceptKey(itemA);
    const conceptB = getCanonicalConceptKey(itemB);
    if (conceptA && conceptB && conceptA === conceptB) return true;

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

  function buildRowRule(stones, options) {
    const opts = options || {};
    const rng = typeof opts.rng === "function" ? opts.rng : Math.random;
    const tier = Number(opts.tier || 1);
    const sessionItems = Array.isArray(opts.sessionItems) ? opts.sessionItems : [];

    if (!Array.isArray(stones) || stones.length === 0) {
      throw new Error("buildRowRule requires a non-empty stones array");
    }

    const candidates = [];

    // 1. Numbers: bigger / smaller / after-N when ALL stones in the row are numeric with distinct values
    const numEntries = stones.map((s) => ({ stone: s, num: extractCanonicalNumber(s.item) }));
    const allNumeric = numEntries.every((e) => e.num !== null);
    if (allNumeric && stones.length >= 2) {
      const uniqueNums = new Set(numEntries.map((e) => e.num));
      if (uniqueNums.size === stones.length) {
        let maxEntry = numEntries[0];
        let minEntry = numEntries[0];
        for (const e of numEntries) {
          if (e.num > maxEntry.num) maxEntry = e;
          if (e.num < minEntry.num) minEntry = e;
        }
        candidates.push({
          ruleId: "num_bigger",
          promptKey: "trail_num_bigger",
          clueText: "Hop to the bigger number!",
          audioSequence: ["prompt:trail_num_bigger"],
          targetItemId: maxEntry.stone.itemId,
          domain: "02_numbers_quantities",
        });
        candidates.push({
          ruleId: "num_smaller",
          promptKey: "trail_num_smaller",
          clueText: "Hop to the smaller number!",
          audioSequence: ["prompt:trail_num_smaller"],
          targetItemId: minEntry.stone.itemId,
          domain: "02_numbers_quantities",
        });
        if (tier >= 2 && sessionItems.length > 0) {
          for (const e of numEntries) {
            if (e.num >= 1) {
              const prevItem = sessionItems.find(
                (it) => it && it.id && extractCanonicalNumber(it) === e.num - 1
              );
              if (prevItem) {
                candidates.push({
                  ruleId: "num_after",
                  promptKey: "trail_num_after",
                  clueText: "Hop to the number right after " + (e.num - 1) + "!",
                  audioSequence: ["prompt:trail_num_after", "item:" + prevItem.id],
                  targetItemId: e.stone.itemId,
                  domain: "02_numbers_quantities",
                });
              }
            }
          }
        }
      }
    }

    // 2. Shapes: attribute clues with strict single-match anti-ambiguity guard
    const rowItemIds = stones.map((s) => String(s.itemId || "").toLowerCase());
    for (const s of stones) {
      const idKey = String(s.itemId || "").toLowerCase();
      const shapeRule = SHAPE_ATTRIBUTE_RULES[idKey];
      if (shapeRule) {
        const ambigSet = new Set(shapeRule.ambiguousWith);
        const matchCount = rowItemIds.filter((rid) => ambigSet.has(rid)).length;
        if (matchCount === 1) {
          candidates.push({
            ruleId: shapeRule.ruleId,
            promptKey: shapeRule.promptKey,
            clueText: shapeRule.clueText,
            audioSequence: ["prompt:" + shapeRule.promptKey],
            targetItemId: s.itemId,
            domain: "04_shapes_spatial",
          });
        }
      }
    }

    // 3. Colors: real-world association clues (unique per row via isConfusablePair)
    for (const s of stones) {
      const idKey = String(s.itemId || "").toLowerCase();
      const colorRule = COLOR_ASSOCIATION_RULES[idKey];
      if (colorRule) {
        candidates.push({
          ruleId: colorRule.ruleId,
          promptKey: colorRule.promptKey,
          clueText: colorRule.clueText,
          audioSequence: ["prompt:" + colorRule.promptKey],
          targetItemId: s.itemId,
          domain: "05_colors_measurement",
        });
      }
    }

    if (candidates.length > 0) {
      const idx = Math.floor(rng() * candidates.length);
      return candidates[idx];
    }

    // 4. Deterministic fallback: direct spoken clue
    const fallbackIdx = Math.floor(rng() * stones.length);
    const target = stones[fallbackIdx];
    const spoken = (target.item && (target.item.spoken_text || target.item.label)) || target.itemId;
    return {
      ruleId: "direct_hop",
      promptKey: "trail_hop_to",
      clueText: "Hop to " + spoken + "!",
      audioSequence: ["prompt:trail_hop_to", "item:" + target.itemId],
      targetItemId: target.itemId,
      domain: (target.item && (target.item.domain || target.item.domain_id)) || "",
    };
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
        const chosenItems = [];
        const pool = nextCandidatePool();

        for (let slot = 0; slot < config.stonesPerRow; slot++) {
          let picked = null;
          for (const candidate of pool) {
            if (chosenItems.every((existing) => !isConfusablePair(candidate, existing))) {
              picked = candidate;
              break;
            }
          }
          if (picked) {
            chosenItems.push(picked);
          } else if (chosenItems.length === 0 && pool.length > 0) {
            chosenItems.push(pool[0]);
          }
        }

        const shuffledItems = shuffleArray(chosenItems, rng);
        const draftStones = shuffledItems.map((item, stoneIndex) => ({
          uid: "stone-" + rowIndex + "-" + stoneIndex,
          rowIndex,
          stoneIndex,
          itemId: item.id,
          item,
        }));

        const rule = buildRowRule(draftStones, {
          tier: config.tier,
          rng,
          sessionItems: items,
        });

        const stones = draftStones.map((entry) => {
          const isTarget = entry.itemId === rule.targetItemId;
          return {
            uid: entry.uid,
            rowIndex: entry.rowIndex,
            stoneIndex: entry.stoneIndex,
            itemId: entry.itemId,
            item: entry.item,
            isTarget,
            kind: isTarget ? "correct" : "wrong",
            hinted: false,
            splashed: false,
            stepped: false,
          };
        });

        built.push({
          rowIndex,
          stones,
          targetItemId: rule.targetItemId,
          rule,
          completed: false,
        });
      }
      return built;
    }

    function getCurrentRow() {
      return status === "playing" && trail[currentRowIndex] ? trail[currentRowIndex] : null;
    }

    function getCurrentRule() {
      const row = getCurrentRow();
      return row ? row.rule : null;
    }

    function getState() {
      return {
        status,
        tier: config.tier,
        totalRows: trail.length,
        currentRowIndex,
        stars,
        splashCount,
        totalHints,
        unrecognizedCount,
        micGated,
        currentRow: getCurrentRow(),
        currentRule: getCurrentRule(),
        trail: trail.slice(),
        pathHistory: pathHistory.slice(),
      };
    }

    function start(nowMs) {
      const t = typeof nowMs === "number" ? nowMs : Date.now();
      status = "playing";
      currentRowIndex = 0;
      stars = 0;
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
      if (!row || !Array.isArray(row.stones) || row.stones.length === 0) return null;
      return row.stones.find((s) => s.isTarget) || row.stones[0];
    }

    function tick(nowMs) {
      if (status !== "playing" || micGated) return [];
      const row = trail[currentRowIndex];
      if (!row) return [];
      const t = typeof nowMs === "number" ? nowMs : Date.now();
      if (t - lastActivityMs >= config.idleHintMs) {
        const hintStone = pickHintStone(row);
        if (!hintStone) return [];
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
        const rule = row ? row.rule : null;
        return {
          action: "command",
          command: "repeat",
          rule,
          audioSequence: rule && Array.isArray(rule.audioSequence) ? rule.audioSequence.slice() : [],
          match,
        };
      }

      if (match && match.matched && match.matchedId && row) {
        const stone = row.stones.find((s) => s.itemId === match.matchedId);
        if (stone) {
          if (!stone.isTarget) {
            stone.splashed = true;
            splashCount += 1;
            unrecognizedCount = 0;
            lastActivityMs = t;
            const clueSeq = row.rule && Array.isArray(row.rule.audioSequence) ? row.rule.audioSequence : [];
            return {
              action: "splash",
              sfx: "river_splash",
              rowIndex: currentRowIndex,
              stone,
              splashCount,
              rule: row.rule,
              audioSequence: ["prompt:try_again_gentle"].concat(clueSeq),
              match,
            };
          }

          stone.stepped = true;
          row.completed = true;
          const starsAwarded = 1;
          stars += starsAwarded;
          unrecognizedCount = 0;
          lastActivityMs = t;

          const prevRowIndex = currentRowIndex;
          currentRowIndex += 1;
          pathHistory.push({
            rowIndex: prevRowIndex,
            stoneIndex: stone.stoneIndex,
            itemId: stone.itemId,
            ruleId: row.rule ? row.rule.ruleId : "",
            starsAwarded,
          });

          const roundComplete = currentRowIndex >= trail.length;
          if (roundComplete) {
            status = "round_complete";
          }
          const nextRow = !roundComplete && trail[currentRowIndex] ? trail[currentRowIndex] : null;

          return {
            action: "step",
            sfx: "river_hop",
            winSfx: roundComplete ? "river_cheer" : null,
            roundComplete,
            starsAwarded,
            stars,
            rowIndex: prevRowIndex,
            nextRowIndex: currentRowIndex,
            nextRule: nextRow ? nextRow.rule : null,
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
          if (hintStone) {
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
      getCurrentRule,
      getState,
    };
  }

  return {
    SUPPORTED_DOMAINS,
    TIER_CONFIG,
    SHAPE_ATTRIBUTE_RULES,
    COLOR_ASSOCIATION_RULES,
    createSeededRng,
    getCanonicalConceptKey,
    normalizeUtteranceSet,
    isConfusablePair,
    normalizeDomainKey,
    filterItemsForSession,
    buildRowRule,
    createSteppingStonesEngine,
  };
});
