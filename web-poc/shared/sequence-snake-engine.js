(function (root, factory) {
  const api = factory();
  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  }
  if (root) {
    root.Apps4KidsSequenceSnakeEngine = api;
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  const DEFAULT_COLS = 12;
  const DEFAULT_ROWS = 12;
  const FOOD_SIZE = 2;
  const DEFAULT_MUNCH_MS = 1000;
  const MUNCH_BITES = 3;
  const DEFAULT_TICK_MS = 480;

  const DIRECTIONS = Object.freeze(["up", "down", "left", "right"]);

  const OPPOSITE_DIRECTION = Object.freeze({
    up: "down",
    down: "up",
    left: "right",
    right: "left",
  });

  const DIRECTION_VECTORS = Object.freeze({
    up: Object.freeze({ dx: 0, dy: -1 }),
    down: Object.freeze({ dx: 0, dy: 1 }),
    left: Object.freeze({ dx: -1, dy: 0 }),
    right: Object.freeze({ dx: 1, dy: 0 }),
  });

  const AVATAR_IDS = Object.freeze([
    "red",
    "orange",
    "yellow",
    "green",
    "blue",
    "purple",
    "rainbow",
  ]);

  const DEFAULT_AVATAR_ID = "green";

  const STARTER_WORDS = Object.freeze({
    CAT: Object.freeze({
      word: "CAT",
      letters: Object.freeze(["C", "A", "T"]),
      cueType: "critter",
      cueId: "kitten",
    }),
    DOG: Object.freeze({
      word: "DOG",
      letters: Object.freeze(["D", "O", "G"]),
      cueType: "critter",
      cueId: "puppy",
    }),
    SUN: Object.freeze({
      word: "SUN",
      letters: Object.freeze(["S", "U", "N"]),
      cueType: "svg",
      cueId: "sun",
    }),
    FROG: Object.freeze({
      word: "FROG",
      letters: Object.freeze(["F", "R", "O", "G"]),
      cueType: "critter",
      cueId: "frog",
    }),
  });

  const STARTER_WORD_LIST = Object.freeze(["CAT", "DOG", "SUN", "FROG"]);

  const SEQUENCE_MODES = Object.freeze({
    numbers_1_5: Object.freeze({
      id: "numbers_1_5",
      label: "Numbers 1-5",
      type: "numbers",
      items: Object.freeze(["1", "2", "3", "4", "5"]),
    }),
    numbers_1_10: Object.freeze({
      id: "numbers_1_10",
      label: "Numbers 1-10",
      type: "numbers",
      items: Object.freeze(["1", "2", "3", "4", "5", "6", "7", "8", "9", "10"]),
    }),
    words: Object.freeze({
      id: "words",
      label: "Starter Words",
      type: "words",
      words: STARTER_WORD_LIST,
    }),
  });

  function wrapCoord(value, max) {
    return ((value % max) + max) % max;
  }

  function isValidDirection(dir) {
    return typeof dir === "string" && Object.prototype.hasOwnProperty.call(DIRECTION_VECTORS, dir);
  }

  function isOppositeDirection(dirA, dirB) {
    if (!isValidDirection(dirA) || !isValidDirection(dirB)) return false;
    return OPPOSITE_DIRECTION[dirA] === dirB;
  }

  function normalizeAvatarId(avatarId) {
    if (typeof avatarId === "string") {
      const key = avatarId.trim().toLowerCase();
      if (AVATAR_IDS.indexOf(key) !== -1) {
        return key;
      }
    }
    return DEFAULT_AVATAR_ID;
  }

  function stepPosition(pos, direction, cols, rows) {
    const gridCols = Number.isInteger(cols) && cols > 0 ? cols : DEFAULT_COLS;
    const gridRows = Number.isInteger(rows) && rows > 0 ? rows : DEFAULT_ROWS;
    const vec = DIRECTION_VECTORS[direction] || DIRECTION_VECTORS.right;
    const rawX = pos.x + vec.dx;
    const rawY = pos.y + vec.dy;

    let wrappedEdge = null;
    if (rawX < 0) wrappedEdge = "left";
    else if (rawX >= gridCols) wrappedEdge = "right";
    else if (rawY < 0) wrappedEdge = "top";
    else if (rawY >= gridRows) wrappedEdge = "bottom";

    return {
      x: wrapCoord(rawX, gridCols),
      y: wrapCoord(rawY, gridRows),
      wrapped: wrappedEdge !== null,
      wrappedEdge,
    };
  }

  function getFoodCells(tile) {
    const w = Number.isInteger(tile.width) && tile.width > 0 ? tile.width : FOOD_SIZE;
    const h = Number.isInteger(tile.height) && tile.height > 0 ? tile.height : FOOD_SIZE;
    const cells = [];
    for (let dy = 0; dy < h; dy += 1) {
      for (let dx = 0; dx < w; dx += 1) {
        cells.push({ x: tile.x + dx, y: tile.y + dy });
      }
    }
    return cells;
  }

  function isPointInFoodTile(pos, tile) {
    if (!pos || !tile) return false;
    const w = Number.isInteger(tile.width) && tile.width > 0 ? tile.width : FOOD_SIZE;
    const h = Number.isInteger(tile.height) && tile.height > 0 ? tile.height : FOOD_SIZE;
    return (
      pos.x >= tile.x &&
      pos.x < tile.x + w &&
      pos.y >= tile.y &&
      pos.y < tile.y + h
    );
  }

  function resolveSequenceConfig(mode, word, rng) {
    const rand = typeof rng === "function" ? rng : Math.random;
    const modeId =
      typeof mode === "string" && Object.prototype.hasOwnProperty.call(SEQUENCE_MODES, mode)
        ? mode
        : "numbers_1_5";

    if (modeId === "words") {
      const requested = typeof word === "string" ? word.trim().toUpperCase() : "";
      let chosenWord = requested;
      if (!Object.prototype.hasOwnProperty.call(STARTER_WORDS, chosenWord)) {
        const idx = Math.floor(rand() * STARTER_WORD_LIST.length) % STARTER_WORD_LIST.length;
        chosenWord = STARTER_WORD_LIST[idx];
      }
      const meta = STARTER_WORDS[chosenWord];
      return {
        mode: "words",
        word: meta.word,
        wordMeta: meta,
        sequence: meta.letters.slice(),
      };
    }

    const def = SEQUENCE_MODES[modeId];
    return {
      mode: modeId,
      word: null,
      wordMeta: null,
      sequence: def.items.slice(),
    };
  }

  function cellKey(x, y) {
    return `${x},${y}`;
  }

  function canPlaceFoodAt(x, y, cols, rows, occupied) {
    if (x < 0 || y < 0 || x + FOOD_SIZE > cols || y + FOOD_SIZE > rows) {
      return false;
    }
    for (let dy = 0; dy < FOOD_SIZE; dy += 1) {
      for (let dx = 0; dx < FOOD_SIZE; dx += 1) {
        if (occupied.has(cellKey(x + dx, y + dy))) {
          return false;
        }
      }
    }
    return true;
  }

  function markFoodOccupied(x, y, occupied) {
    for (let dy = 0; dy < FOOD_SIZE; dy += 1) {
      for (let dx = 0; dx < FOOD_SIZE; dx += 1) {
        occupied.add(cellKey(x + dx, y + dy));
      }
    }
  }

  function spawnFoodTiles(sequenceItems, snakeSegments, cols, rows, rng) {
    const rand = typeof rng === "function" ? rng : Math.random;
    const occupied = new Set();
    for (const seg of snakeSegments) {
      occupied.add(cellKey(seg.x, seg.y));
    }

    // Build aligned 2x2 super-cell slots first so 10+ tiles are guaranteed to fit on 12x12
    const alignedSlots = [];
    for (let y = 0; y + FOOD_SIZE <= rows; y += FOOD_SIZE) {
      for (let x = 0; x + FOOD_SIZE <= cols; x += FOOD_SIZE) {
        if (canPlaceFoodAt(x, y, cols, rows, occupied)) {
          alignedSlots.push({ x, y });
        }
      }
    }

    // Deterministic Fisher-Yates shuffle on aligned slots
    for (let i = alignedSlots.length - 1; i > 0; i -= 1) {
      const j = Math.floor(rand() * (i + 1));
      const tmp = alignedSlots[i];
      alignedSlots[i] = alignedSlots[j];
      alignedSlots[j] = tmp;
    }

    const foods = [];
    for (let i = 0; i < sequenceItems.length; i += 1) {
      let chosen = null;

      while (alignedSlots.length > 0 && !chosen) {
        const candidate = alignedSlots.pop();
        if (canPlaceFoodAt(candidate.x, candidate.y, cols, rows, occupied)) {
          chosen = candidate;
        }
      }

      if (!chosen) {
        // Fallback: scan all valid coordinates
        const fallbackCandidates = [];
        for (let y = 0; y + FOOD_SIZE <= rows; y += 1) {
          for (let x = 0; x + FOOD_SIZE <= cols; x += 1) {
            if (canPlaceFoodAt(x, y, cols, rows, occupied)) {
              fallbackCandidates.push({ x, y });
            }
          }
        }
        if (fallbackCandidates.length > 0) {
          const idx = Math.floor(rand() * fallbackCandidates.length);
          chosen = fallbackCandidates[idx];
        }
      }

      if (!chosen) {
        throw new Error(`Unable to place 2x2 food tile #${i} (${sequenceItems[i]}) on ${cols}x${rows} grid`);
      }

      markFoodOccupied(chosen.x, chosen.y, occupied);
      foods.push({
        id: `food-${i}-${sequenceItems[i]}`,
        label: String(sequenceItems[i]),
        sequenceIndex: i,
        x: chosen.x,
        y: chosen.y,
        width: FOOD_SIZE,
        height: FOOD_SIZE,
        eaten: false,
      });
    }

    return foods;
  }

  function relocateFoodTile(state, hitFood, rng) {
    if (!state || !hitFood) {
      return { relocated: false, prevX: null, prevY: null, x: null, y: null };
    }
    const rand =
      typeof rng === "function"
        ? rng
        : typeof state._rng === "function"
          ? state._rng
          : Math.random;
    const cols = state.cols;
    const rows = state.rows;
    const prevX = hitFood.x;
    const prevY = hitFood.y;

    const occupied = new Set();
    for (const seg of state.snake) {
      occupied.add(cellKey(seg.x, seg.y));
    }
    for (const food of state.foods) {
      if (food.id === hitFood.id) continue;
      markFoodOccupied(food.x, food.y, occupied);
    }

    // Prefer aligned 2x2 super-cell slots first (excluding previous origin)
    const alignedCandidates = [];
    for (let y = 0; y + FOOD_SIZE <= rows; y += FOOD_SIZE) {
      for (let x = 0; x + FOOD_SIZE <= cols; x += FOOD_SIZE) {
        if (x === prevX && y === prevY) continue;
        if (canPlaceFoodAt(x, y, cols, rows, occupied)) {
          alignedCandidates.push({ x, y });
        }
      }
    }

    let chosen = null;
    if (alignedCandidates.length > 0) {
      chosen = alignedCandidates[Math.floor(rand() * alignedCandidates.length)];
    } else {
      // Fallback: any valid non-overlapping 2x2 coordinate (excluding previous origin)
      const fallbackCandidates = [];
      for (let y = 0; y + FOOD_SIZE <= rows; y += 1) {
        for (let x = 0; x + FOOD_SIZE <= cols; x += 1) {
          if (x === prevX && y === prevY) continue;
          if (canPlaceFoodAt(x, y, cols, rows, occupied)) {
            fallbackCandidates.push({ x, y });
          }
        }
      }
      if (fallbackCandidates.length > 0) {
        chosen = fallbackCandidates[Math.floor(rand() * fallbackCandidates.length)];
      }
    }

    if (!chosen) {
      return { relocated: false, prevX, prevY, x: prevX, y: prevY };
    }

    hitFood.x = chosen.x;
    hitFood.y = chosen.y;
    return { relocated: true, prevX, prevY, x: chosen.x, y: chosen.y };
  }

  function createGameState(options) {
    const opts = options && typeof options === "object" ? options : {};
    const cols = Number.isInteger(opts.cols) && opts.cols >= 6 ? opts.cols : DEFAULT_COLS;
    const rows = Number.isInteger(opts.rows) && opts.rows >= 6 ? opts.rows : DEFAULT_ROWS;
    const munchDurationMs =
      Number.isFinite(opts.munchDurationMs) && opts.munchDurationMs > 0
        ? opts.munchDurationMs
        : DEFAULT_MUNCH_MS;
    const tickMs =
      Number.isFinite(opts.tickMs) && opts.tickMs > 0 ? opts.tickMs : DEFAULT_TICK_MS;
    const avatarId = normalizeAvatarId(opts.avatarId);
    const rand = typeof opts.rng === "function" ? opts.rng : Math.random;

    const seqConfig = resolveSequenceConfig(opts.mode, opts.word, rand);

    const startX = Math.floor(cols / 2);
    const startY = Math.floor(rows / 2);
    const snake = [
      { x: startX, y: startY },
      { x: wrapCoord(startX - 1, cols), y: startY },
      { x: wrapCoord(startX - 2, cols), y: startY },
    ];

    const foods = spawnFoodTiles(seqConfig.sequence, snake, cols, rows, rand);

    return {
      cols,
      rows,
      mode: seqConfig.mode,
      word: seqConfig.word,
      wordMeta: seqConfig.wordMeta,
      avatarId,
      sequence: seqConfig.sequence,
      expectedIndex: 0,
      snake,
      direction: "right",
      queuedDirection: null,
      foods,
      eatenFoods: [],
      status: "playing",
      munch: null,
      munchDurationMs,
      tickMs,
      score: 0,
      eatenCount: 0,
      wrongBoops: 0,
      lastEvent: null,
      _rng: rand,
    };
  }

  function queueDirection(state, dir) {
    if (!state || !isValidDirection(dir)) {
      return {
        accepted: false,
        reason: "invalid_direction",
        direction: state ? state.direction : null,
        queuedDirection: state ? state.queuedDirection : null,
      };
    }

    if (isOppositeDirection(state.direction, dir)) {
      return {
        accepted: false,
        reason: "reverse_blocked",
        direction: state.direction,
        queuedDirection: state.queuedDirection,
      };
    }

    state.queuedDirection = dir;
    return {
      accepted: true,
      reason: "queued",
      direction: state.direction,
      queuedDirection: state.queuedDirection,
    };
  }

  function getExpectedLabel(state) {
    if (!state || !Array.isArray(state.sequence)) return null;
    if (state.expectedIndex < 0 || state.expectedIndex >= state.sequence.length) {
      return null;
    }
    return state.sequence[state.expectedIndex];
  }

  function computeBiteIndex(elapsedMs, durationMs) {
    if (durationMs <= 0) return MUNCH_BITES;
    const clamped = Math.max(0, elapsedMs);
    const stage = Math.floor((clamped / durationMs) * MUNCH_BITES) + 1;
    return Math.min(MUNCH_BITES, Math.max(1, stage));
  }

  function tick(state, dtMs, rng) {
    if (!state) {
      throw new Error("tick requires a valid game state");
    }

    if (state.status === "round_complete") {
      return { event: "round_complete", state };
    }

    const stepMs = Number.isFinite(dtMs) && dtMs > 0 ? dtMs : state.tickMs;

    if (state.status === "munching" && state.munch) {
      const prevBite = state.munch.biteIndex;
      state.munch.elapsedMs += stepMs;
      const nextBite = computeBiteIndex(state.munch.elapsedMs, state.munch.durationMs);
      state.munch.biteIndex = nextBite;

      if (state.munch.elapsedMs >= state.munch.durationMs) {
        const eatenId = state.munch.foodId;
        const ateLabel = state.munch.label;
        const foodIdx = state.foods.findIndex((f) => f.id === eatenId);
        if (foodIdx !== -1) {
          const removed = state.foods.splice(foodIdx, 1)[0];
          removed.eaten = true;
          state.eatenFoods.push(removed);
        }

        // Grow caterpillar by 1 segment at the tail
        const tail = state.snake[state.snake.length - 1];
        state.snake.push({ x: tail.x, y: tail.y });

        state.expectedIndex += 1;
        state.eatenCount += 1;
        state.score += 10;
        state.munch = null;

        if (state.expectedIndex >= state.sequence.length) {
          state.status = "round_complete";
          state.lastEvent = "round_complete";
          return {
            event: "round_complete",
            ateLabel,
            biteIndex: MUNCH_BITES,
            state,
          };
        }

        state.status = "playing";
        state.lastEvent = "munch_complete";
        return {
          event: "munch_complete",
          ateLabel,
          biteIndex: MUNCH_BITES,
          expectedNext: getExpectedLabel(state),
          state,
        };
      }

      const evt = nextBite !== prevBite ? "munch_bite" : "munching";
      state.lastEvent = evt;
      return {
        event: evt,
        biteIndex: nextBite,
        label: state.munch.label,
        state,
      };
    }

    // Apply 1-step turn buffer if valid and non-reversing
    if (state.queuedDirection && !isOppositeDirection(state.direction, state.queuedDirection)) {
      state.direction = state.queuedDirection;
    }
    state.queuedDirection = null;

    const nextHead = stepPosition(state.snake[0], state.direction, state.cols, state.rows);

    // Forgiving non-fatal self-overlap check (ages 3-4 never lose unfairly)
    const bodyWithoutTail = state.snake.slice(0, Math.max(0, state.snake.length - 1));
    const selfOverlap = bodyWithoutTail.some(
      (seg) => seg.x === nextHead.x && seg.y === nextHead.y
    );

    // Move caterpillar forward by 1 cell
    state.snake.unshift({ x: nextHead.x, y: nextHead.y });
    state.snake.pop();

    // Check 2x2 food tile contact
    const hitFood = state.foods.find((tile) => isPointInFoodTile(nextHead, tile)) || null;
    if (hitFood) {
      if (hitFood.sequenceIndex === state.expectedIndex) {
        state.status = "munching";
        state.munch = {
          foodId: hitFood.id,
          label: hitFood.label,
          sequenceIndex: hitFood.sequenceIndex,
          x: hitFood.x,
          y: hitFood.y,
          biteIndex: 1,
          elapsedMs: 0,
          durationMs: state.munchDurationMs,
        };
        state.lastEvent = "munch_start";
        return {
          event: "munch_start",
          biteIndex: 1,
          food: hitFood,
          wrapped: nextHead.wrapped,
          wrappedEdge: nextHead.wrappedEdge,
          selfOverlap,
          state,
        };
      }

      // Wrong-sequence tile: forgiving boop without segment loss or game over;
      // respawn the wrongly eaten tile in a new unoccupied 2x2 slot
      const relocation = relocateFoodTile(state, hitFood, rng);
      state.wrongBoops += 1;
      state.lastEvent = "wrong_boop";
      return {
        event: "wrong_boop",
        food: hitFood,
        relocated: relocation.relocated,
        relocatedFrom: { x: relocation.prevX, y: relocation.prevY },
        expectedLabel: getExpectedLabel(state),
        wrapped: nextHead.wrapped,
        wrappedEdge: nextHead.wrappedEdge,
        selfOverlap,
        state,
      };
    }

    const moveEvent = nextHead.wrapped ? "wrap" : "move";
    state.lastEvent = moveEvent;
    return {
      event: moveEvent,
      wrapped: nextHead.wrapped,
      wrappedEdge: nextHead.wrappedEdge,
      selfOverlap,
      state,
    };
  }

  return {
    DEFAULT_COLS,
    DEFAULT_ROWS,
    FOOD_SIZE,
    DEFAULT_MUNCH_MS,
    MUNCH_BITES,
    DEFAULT_TICK_MS,
    DIRECTIONS,
    OPPOSITE_DIRECTION,
    DIRECTION_VECTORS,
    AVATAR_IDS,
    DEFAULT_AVATAR_ID,
    STARTER_WORDS,
    STARTER_WORD_LIST,
    SEQUENCE_MODES,
    wrapCoord,
    isValidDirection,
    isOppositeDirection,
    normalizeAvatarId,
    stepPosition,
    getFoodCells,
    isPointInFoodTile,
    resolveSequenceConfig,
    spawnFoodTiles,
    relocateFoodTile,
    createGameState,
    queueDirection,
    getExpectedLabel,
    computeBiteIndex,
    tick,
  };
});
