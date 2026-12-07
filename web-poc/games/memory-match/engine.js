(function (root, factory) {
  let CoordinateGrid = null;
  let ConceptKey = null;
  let Critters = null;

  if (typeof require === "function") {
    CoordinateGrid = require("../../shared/coordinate-grid.js");
    ConceptKey = require("../../shared/concept-key.js");
    Critters = require("../../shared/critters.js");
  } else if (root) {
    CoordinateGrid = root.Apps4KidsCoordinateGrid || null;
    ConceptKey = root.Apps4KidsConceptKey || null;
    Critters = root.Apps4KidsSharedCritters || root.Apps4KidsCritters || null;
  }

  const api = factory(CoordinateGrid, ConceptKey, Critters);
  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  }
  if (root) {
    root.Apps4KidsMemoryMatchEngine = api;
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function (
  CoordinateGrid,
  ConceptKey,
  Critters
) {
  "use strict";

  const GAME_ID = "memory-match";
  const DECK_TYPES = Object.freeze(["colors", "shapes", "critters"]);
  const DEFAULT_MISMATCH_HOLD_MS = 1800;
  const GRID_PRESETS = CoordinateGrid.GRID_PRESETS;
  const ALPHABET_CHUNKS = CoordinateGrid.ALPHABET_CHUNKS;

  function shuffleArray(arr, rng) {
    const copy = arr.slice();
    const randomFn = typeof rng === "function" ? rng : Math.random;
    for (let i = copy.length - 1; i > 0; i--) {
      const j = Math.floor(randomFn() * (i + 1));
      const tmp = copy[i];
      copy[i] = copy[j];
      copy[j] = tmp;
    }
    return copy;
  }

  function buildDeckPairs(deckType, pairCount, options = {}) {
    const normalizedType = DECK_TYPES.includes(deckType) ? deckType : "colors";

    if (normalizedType === "critters") {
      const speciesList = (Critters && Critters.CRITTER_SPECIES) || [];
      const pairs = [];
      for (const species of speciesList) {
        if (pairs.length >= pairCount) break;
        const conceptKey = ConceptKey.getCanonicalConceptKey({
          id: `critter-${species}`,
          spoken_text: species,
          label: species,
        });
        pairs.push({
          conceptKey,
          deckType: "critters",
          id: `critter-${species}`,
          label: species.charAt(0).toUpperCase() + species.slice(1),
          spokenText: species,
          imagePath: Critters.getCritterSpritePath(species, "normal"),
        });
      }
      return pairs;
    }

    const curriculumItems = Array.isArray(options.curriculumItems)
      ? options.curriculumItems
      : [];
    const seenConcepts = new Set();
    const pairs = [];

    for (const item of curriculumItems) {
      if (pairs.length >= pairCount) break;
      if (!item || typeof item !== "object") continue;

      const cat = String(item.category || "").toLowerCase();
      const idStr = String(item.id || "").toLowerCase();
      const matchesCategory =
        normalizedType === "colors"
          ? cat === "colors" || idStr.startsWith("color-")
          : cat === "shapes" || cat === "shapes_spatial" || idStr.startsWith("shape-");

      if (!matchesCategory) continue;

      const conceptKey = ConceptKey.getCanonicalConceptKey(item);
      if (seenConcepts.has(conceptKey)) continue;
      seenConcepts.add(conceptKey);

      pairs.push({
        conceptKey,
        deckType: normalizedType,
        id: item.id || conceptKey,
        label: item.label || item.spoken_text || conceptKey,
        spokenText: item.spoken_text || item.label || conceptKey,
        imagePath: item.image_path || null,
        colorHex: item.color_hex || null,
      });
    }

    return pairs;
  }

  function createGameState(options = {}) {
    const preset = options.preset === "5x4" ? "5x4" : "5x2";
    const deckType = DECK_TYPES.includes(options.deckType) ? options.deckType : "colors";
    const autoAdvanceChunk = options.autoAdvanceChunk !== false;
    const mismatchHoldMs =
      typeof options.mismatchHoldMs === "number"
        ? options.mismatchHoldMs
        : DEFAULT_MISMATCH_HOLD_MS;
    const rng = typeof options.rng === "function" ? options.rng : Math.random;
    const curriculumItems = Array.isArray(options.curriculumItems)
      ? options.curriculumItems
      : [];

    const grid = CoordinateGrid.buildGridCoordinates({
      preset,
      chunkId: options.chunkId,
      chunkIndex: options.chunkIndex !== undefined ? options.chunkIndex : 0,
    });

    const presetCfg = GRID_PRESETS[preset];
    const pairs = buildDeckPairs(deckType, presetCfg.pairCount, { curriculumItems });

    const deckCards = [];
    for (const pair of pairs) {
      deckCards.push({ ...pair });
      deckCards.push({ ...pair });
    }

    const shuffled = shuffleArray(deckCards, rng);
    const cards = grid.coordinates.map((coord, idx) => {
      const item = shuffled[idx] || {
        conceptKey: `concept:fallback-${idx}`,
        deckType,
        id: `fallback-${idx}`,
        label: `Card ${idx + 1}`,
        spokenText: `card ${idx + 1}`,
        imagePath: null,
      };
      return {
        id: coord.id,
        col: coord.col,
        row: coord.row,
        conceptKey: item.conceptKey,
        deckType: item.deckType,
        itemId: item.id,
        label: item.label,
        spokenText: item.spokenText,
        imagePath: item.imagePath || null,
        colorHex: item.colorHex || null,
        status: "face_down",
      };
    });

    return {
      gameId: GAME_ID,
      preset: grid.preset,
      deckType,
      chunkId: grid.chunkId,
      chunkIndex: grid.chunkIndex,
      autoAdvanceChunk,
      columns: grid.columns,
      rows: grid.rows,
      cards,
      highlightedColumn: null,
      highlightedRow: null,
      pendingFlipId: null,
      flippedIds: [],
      matchedIds: [],
      mismatchHoldActive: false,
      mismatchHoldMs,
      moves: 0,
      matchesFound: 0,
      totalPairs: pairs.length,
      status: "playing",
      curriculumItems,
      rng,
    };
  }

  function getActiveCells(state) {
    if (!state || !Array.isArray(state.cards)) return [];
    return state.cards.filter((c) => c.status === "face_down");
  }

  function buildActiveGrammar(state) {
    return CoordinateGrid.buildActiveGrammar(getActiveCells(state));
  }

  function flipCardById(state, cardId) {
    if (!state || state.status === "round_complete") {
      return { action: "ignored", reason: "round_complete", state };
    }
    if (state.mismatchHoldActive) {
      return { action: "ignored", reason: "mismatch_hold_active", state };
    }

    const card = state.cards.find((c) => c.id === cardId);
    if (!card || card.status !== "face_down") {
      return { action: "ignored", reason: "cell_unavailable", cardId, state };
    }

    card.status = "face_up";
    state.flippedIds.push(card.id);
    state.highlightedColumn = null;
    state.highlightedRow = null;
    state.pendingFlipId = null;

    if (state.flippedIds.length === 1) {
      return {
        action: "flipped_first",
        cardId: card.id,
        card,
        state,
      };
    }

    state.moves += 1;
    const firstCard = state.cards.find((c) => c.id === state.flippedIds[0]);
    const secondCard = card;

    if (firstCard && firstCard.conceptKey === secondCard.conceptKey) {
      firstCard.status = "matched";
      secondCard.status = "matched";
      state.matchedIds.push(firstCard.id, secondCard.id);
      state.flippedIds = [];
      state.matchesFound += 1;

      if (state.matchesFound >= state.totalPairs) {
        state.status = "round_complete";
        return {
          action: "round_complete",
          matchedIds: [firstCard.id, secondCard.id],
          conceptKey: firstCard.conceptKey,
          state,
        };
      }

      return {
        action: "pair_matched",
        matchedIds: [firstCard.id, secondCard.id],
        conceptKey: firstCard.conceptKey,
        state,
      };
    }

    state.mismatchHoldActive = true;
    return {
      action: "pair_mismatch",
      flippedIds: state.flippedIds.slice(),
      holdMs: state.mismatchHoldMs,
      state,
    };
  }

  function resolvePendingFlip(state) {
    if (!state || !state.pendingFlipId) {
      return { action: "ignored", reason: "no_pending_flip", state };
    }
    const targetId = state.pendingFlipId;
    return flipCardById(state, targetId);
  }

  function resolveMismatchHold(state) {
    if (!state || !state.mismatchHoldActive) {
      return { action: "ignored", reason: "no_mismatch_hold", state };
    }

    for (const id of state.flippedIds) {
      const card = state.cards.find((c) => c.id === id);
      if (card && card.status === "face_up") {
        card.status = "face_down";
      }
    }
    state.flippedIds = [];
    state.mismatchHoldActive = false;

    return {
      action: "mismatch_reset",
      state,
    };
  }

  function handleVoiceUtterance(state, input) {
    if (!state || state.status === "round_complete") {
      return { action: "ignored", reason: "round_complete", state };
    }
    if (state.mismatchHoldActive) {
      return { action: "ignored", reason: "mismatch_hold_active", state };
    }

    const activeCells = getActiveCells(state);
    const activeColumns = Array.from(new Set(activeCells.map((c) => c.col)));
    const activeRows = Array.from(new Set(activeCells.map((c) => c.row))).sort(
      (a, b) => a - b
    );

    const parsed = CoordinateGrid.parseCoordinateUtterance(input, {
      activeCells,
      columns: activeColumns,
      rows: activeRows,
      highlightedColumn: state.highlightedColumn,
      highlightedRow: state.highlightedRow,
    });

    if (parsed.type === "control") {
      return {
        action: "control",
        command: parsed.command,
        state,
      };
    }

    if (parsed.type === "ambiguous") {
      return {
        action: "ambiguous",
        reason: parsed.reason,
        row: parsed.row,
        candidates: parsed.candidates,
        confidence: parsed.confidence,
        state,
      };
    }

    if (parsed.type === "column") {
      state.highlightedColumn = parsed.col;
      const highlightedCardIds = activeCells
        .filter((c) => c.col === parsed.col)
        .map((c) => c.id);
      return {
        action: "highlight_column",
        col: parsed.col,
        highlightedCardIds,
        state,
      };
    }

    if (parsed.type === "row") {
      state.highlightedRow = parsed.row;
      const highlightedCardIds = activeCells
        .filter((c) => c.row === parsed.row)
        .map((c) => c.id);
      return {
        action: "highlight_row",
        row: parsed.row,
        highlightedCardIds,
        state,
      };
    }

    if (parsed.type === "coordinate") {
      const hadColumn = state.highlightedColumn !== null;
      const hadRow = state.highlightedRow !== null;
      state.highlightedColumn = parsed.col;
      state.highlightedRow = parsed.row;
      state.pendingFlipId = parsed.cardId;

      let transitionSteps;
      if (parsed.combined) {
        transitionSteps = ["highlight_column", "highlight_row", "flip_card"];
      } else if (hadColumn && !hadRow) {
        transitionSteps = ["highlight_row", "flip_card"];
      } else {
        transitionSteps = ["highlight_column", "flip_card"];
      }

      return {
        action: "highlight_and_pending_flip",
        cardId: parsed.cardId,
        col: parsed.col,
        row: parsed.row,
        combined: Boolean(parsed.combined),
        transitionSteps,
        state,
      };
    }

    if (parsed.type === "ignored") {
      return {
        action: "ignored",
        reason: parsed.reason,
        cardId: parsed.cardId,
        state,
      };
    }

    return {
      action: "no_match",
      state,
    };
  }

  function advanceToNextRound(state, overrides = {}) {
    const nextChunkId = state.autoAdvanceChunk
      ? CoordinateGrid.getNextChunkId(state.chunkId)
      : state.chunkId;

    return createGameState({
      preset: overrides.preset || state.preset,
      deckType: overrides.deckType || state.deckType,
      chunkId: overrides.chunkId || nextChunkId,
      autoAdvanceChunk:
        overrides.autoAdvanceChunk !== undefined
          ? overrides.autoAdvanceChunk
          : state.autoAdvanceChunk,
      curriculumItems: overrides.curriculumItems || state.curriculumItems,
      mismatchHoldMs:
        overrides.mismatchHoldMs !== undefined
          ? overrides.mismatchHoldMs
          : state.mismatchHoldMs,
      rng: overrides.rng || state.rng,
    });
  }

  return {
    GAME_ID,
    DECK_TYPES,
    DEFAULT_MISMATCH_HOLD_MS,
    GRID_PRESETS,
    ALPHABET_CHUNKS,
    buildDeckPairs,
    createGameState,
    getActiveCells,
    buildActiveGrammar,
    handleVoiceUtterance,
    resolvePendingFlip,
    flipCardById,
    resolveMismatchHold,
    advanceToNextRound,
  };
});
