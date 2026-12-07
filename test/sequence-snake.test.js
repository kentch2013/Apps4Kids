"use strict";

const assert = require("assert");
const fs = require("fs");
const path = require("path");

const ROOT = path.resolve(__dirname, "..");

function test(name, fn) {
  try {
    fn();
    console.log(`PASS: ${name}`);
  } catch (err) {
    console.error(`FAIL: ${name}`);
    console.error(err);
    process.exitCode = 1;
  }
}

function makeSeededRng(seed) {
  let s = seed >>> 0;
  return function () {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 0x100000000;
  };
}

const MODULE_PATHS = [
  "web-poc/shared/sequence-snake-engine.js",
  "web-poc/shared/directional-voice.js",
];

// 1. Module Existence, Zero-DOM, UMD Portability & Offline Policy
test("1. Module existence, zero-DOM, UMD portability, and offline policy", () => {
  for (const rel of MODULE_PATHS) {
    const abs = path.join(ROOT, rel);
    assert.ok(fs.existsSync(abs), `Missing module: ${rel}`);
    const src = fs.readFileSync(abs, "utf8");
    assert.ok(!/https?:\/\//i.test(src), `External URL found in ${rel}`);
    assert.ok(!/\bdocument\b|\bwindow\b/.test(src), `DOM global reference found in ${rel}`);
    assert.ok(src.includes("module.exports"), `UMD CommonJS export missing in ${rel}`);
    const loaded = require(abs);
    assert.ok(loaded && typeof loaded === "object", `Failed to load ${rel}`);
  }
});

const Engine = require(path.join(ROOT, "web-poc/shared/sequence-snake-engine.js"));
const Voice = require(path.join(ROOT, "web-poc/shared/directional-voice.js"));

// 2. Toroidal Wrap-Around on All 4 Edges (Zero Walls)
test("2. Toroidal wrap-around seamlessly crosses left, right, top, and bottom edges", () => {
  const rightWrap = Engine.stepPosition({ x: 11, y: 4 }, "right", 12, 12);
  assert.deepStrictEqual(rightWrap, { x: 0, y: 4, wrapped: true, wrappedEdge: "right" });

  const leftWrap = Engine.stepPosition({ x: 0, y: 4 }, "left", 12, 12);
  assert.deepStrictEqual(leftWrap, { x: 11, y: 4, wrapped: true, wrappedEdge: "left" });

  const topWrap = Engine.stepPosition({ x: 5, y: 0 }, "up", 12, 12);
  assert.deepStrictEqual(topWrap, { x: 5, y: 11, wrapped: true, wrappedEdge: "top" });

  const bottomWrap = Engine.stepPosition({ x: 5, y: 11 }, "down", 12, 12);
  assert.deepStrictEqual(bottomWrap, { x: 5, y: 0, wrapped: true, wrappedEdge: "bottom" });

  const interior = Engine.stepPosition({ x: 5, y: 5 }, "up", 12, 12);
  assert.deepStrictEqual(interior, { x: 5, y: 4, wrapped: false, wrappedEdge: null });
});

// 3. 2x2 Multi-Cell Food Hitboxes & Non-Overlapping Placement
test("3. 2x2 food tiles have 4-cell hitboxes and never overlap each other or caterpillar", () => {
  const tile = { id: "food-0-1", label: "1", sequenceIndex: 0, x: 4, y: 6, width: 2, height: 2 };
  const cells = Engine.getFoodCells(tile);
  assert.strictEqual(cells.length, 4);
  for (const c of cells) {
    assert.strictEqual(Engine.isPointInFoodTile(c, tile), true);
  }
  assert.strictEqual(Engine.isPointInFoodTile({ x: 3, y: 6 }, tile), false);
  assert.strictEqual(Engine.isPointInFoodTile({ x: 6, y: 6 }, tile), false);
  assert.strictEqual(Engine.isPointInFoodTile({ x: 4, y: 8 }, tile), false);

  // Stress-test Numbers 1-10 (10 tiles = 40 cells) across 20 deterministic seeds
  for (let seed = 1; seed <= 20; seed += 1) {
    const state = Engine.createGameState({
      mode: "numbers_1_10",
      rng: makeSeededRng(seed * 97),
    });
    assert.strictEqual(state.foods.length, 10);
    const seen = new Set();
    for (const seg of state.snake) {
      seen.add(`${seg.x},${seg.y}`);
    }
    for (const f of state.foods) {
      assert.strictEqual(f.width, 2);
      assert.strictEqual(f.height, 2);
      assert.ok(f.x >= 0 && f.x + 2 <= state.cols, "Food x out of bounds");
      assert.ok(f.y >= 0 && f.y + 2 <= state.rows, "Food y out of bounds");
      for (const c of Engine.getFoodCells(f)) {
        const key = `${c.x},${c.y}`;
        assert.ok(!seen.has(key), `Overlap detected at ${key} on seed ${seed}`);
        seen.add(key);
      }
    }
  }
});

// 4. Curriculum Modes: Numbers 1-5, Numbers 1-10, and Starter Words (CAT, DOG, SUN, FROG)
test("4. Curriculum modes support Numbers 1-5 (default), 1-10, and CAT/DOG/SUN/FROG", () => {
  const defState = Engine.createGameState({ rng: makeSeededRng(11) });
  assert.strictEqual(defState.mode, "numbers_1_5");
  assert.deepStrictEqual(defState.sequence, ["1", "2", "3", "4", "5"]);
  assert.strictEqual(defState.expectedIndex, 0);

  const tenState = Engine.createGameState({ mode: "numbers_1_10", rng: makeSeededRng(12) });
  assert.strictEqual(tenState.mode, "numbers_1_10");
  assert.deepStrictEqual(tenState.sequence, ["1", "2", "3", "4", "5", "6", "7", "8", "9", "10"]);

  const expectedWords = {
    CAT: ["C", "A", "T"],
    DOG: ["D", "O", "G"],
    SUN: ["S", "U", "N"],
    FROG: ["F", "R", "O", "G"],
  };
  for (const [word, letters] of Object.entries(expectedWords)) {
    const ws = Engine.createGameState({ mode: "words", word, rng: makeSeededRng(13) });
    assert.strictEqual(ws.mode, "words");
    assert.strictEqual(ws.word, word);
    assert.deepStrictEqual(ws.sequence, letters);
    assert.strictEqual(ws.foods.length, letters.length);
    assert.ok(ws.wordMeta && ws.wordMeta.cueId, `Missing cueId for ${word}`);
  }
});

// 5. 3-Bite Munching State (~1000ms), Tile Removal, Growth & Round Completion
test("5. Correct next-sequence tile triggers 3-bite ~1000ms munch, grows tail, and completes round", () => {
  const state = Engine.createGameState({
    mode: "words",
    word: "CAT",
    munchDurationMs: 1000,
    rng: makeSeededRng(21),
  });

  // Place caterpillar head directly left of 'C' (hitting bottom-left cell of 2x2 tile)
  const tileC = state.foods[0];
  state.snake = [
    { x: Engine.wrapCoord(tileC.x - 1, state.cols), y: tileC.y + 1 },
    { x: Engine.wrapCoord(tileC.x - 2, state.cols), y: tileC.y + 1 },
    { x: Engine.wrapCoord(tileC.x - 3, state.cols), y: tileC.y + 1 },
  ];
  state.direction = "right";
  const initialLen = state.snake.length;

  // Step onto bottom-left cell of 2x2 'C' tile
  const rStart = Engine.tick(state, 480);
  assert.strictEqual(rStart.event, "munch_start");
  assert.strictEqual(state.status, "munching");
  assert.strictEqual(state.munch.biteIndex, 1);
  assert.strictEqual(state.munch.label, "C");
  assert.strictEqual(state.foods.length, 3, "Tile remains visible during bites 1-2");

  // Bite 2 (~350ms elapsed)
  const rBite2 = Engine.tick(state, 350);
  assert.strictEqual(rBite2.event, "munch_bite");
  assert.strictEqual(rBite2.biteIndex, 2);
  assert.strictEqual(state.status, "munching");

  // Bite 3 (~700ms elapsed)
  const rBite3 = Engine.tick(state, 350);
  assert.strictEqual(rBite3.event, "munch_bite");
  assert.strictEqual(rBite3.biteIndex, 3);
  assert.strictEqual(state.status, "munching");

  // Finish munch (>= 1000ms elapsed)
  const rDone = Engine.tick(state, 350);
  assert.strictEqual(rDone.event, "munch_complete");
  assert.strictEqual(rDone.ateLabel, "C");
  assert.strictEqual(rDone.expectedNext, "A");
  assert.strictEqual(state.status, "playing");
  assert.strictEqual(state.expectedIndex, 1);
  assert.strictEqual(state.snake.length, initialLen + 1);
  assert.strictEqual(state.foods.length, 2);
  assert.strictEqual(state.eatenFoods.length, 1);

  // Eat 'A' then 'T' to complete round
  for (const expectedLetter of ["A", "T"]) {
    const nextTile = state.foods.find((f) => f.label === expectedLetter);
    state.snake[0] = { x: Engine.wrapCoord(nextTile.x - 1, state.cols), y: nextTile.y };
    state.direction = "right";
    const startEvt = Engine.tick(state, 480);
    assert.strictEqual(startEvt.event, "munch_start");
    const finishEvt = Engine.tick(state, 1000);
    if (expectedLetter === "T") {
      assert.strictEqual(finishEvt.event, "round_complete");
      assert.strictEqual(state.status, "round_complete");
      assert.strictEqual(state.foods.length, 0);
      assert.strictEqual(state.snake.length, initialLen + 3);
    } else {
      assert.strictEqual(finishEvt.event, "munch_complete");
    }
  }
});

// 6. Forgiving Wrong-Sequence Boop & Non-Fatal Self-Overlap
test("6. Out-of-order tile emits forgiving wrong_boop and self-overlap is non-fatal", () => {
  const state = Engine.createGameState({
    mode: "numbers_1_5",
    rng: makeSeededRng(33),
  });

  // Position head right next to '3' while expecting '1'
  const tile3 = state.foods.find((f) => f.label === "3");
  state.snake = [
    { x: Engine.wrapCoord(tile3.x - 1, state.cols), y: tile3.y },
    { x: Engine.wrapCoord(tile3.x - 2, state.cols), y: tile3.y },
    { x: Engine.wrapCoord(tile3.x - 3, state.cols), y: tile3.y },
  ];
  state.direction = "right";
  const lenBefore = state.snake.length;

  const boop = Engine.tick(state, 480);
  assert.strictEqual(boop.event, "wrong_boop");
  assert.strictEqual(boop.food.label, "3");
  assert.strictEqual(boop.expectedLabel, "1");
  assert.strictEqual(state.status, "playing");
  assert.strictEqual(state.snake.length, lenBefore, "No segment loss on wrong_boop");
  assert.strictEqual(state.foods.length, 5, "Wrong tile stays on board");
  assert.strictEqual(state.wrongBoops, 1);

  // Force self-overlap loop (clear foods so only movement is tested)
  state.foods = [];
  state.snake = [
    { x: 5, y: 5 },
    { x: 5, y: 6 },
    { x: 6, y: 6 },
    { x: 6, y: 5 },
    { x: 6, y: 4 },
  ];
  state.direction = "right";
  const overlapRes = Engine.tick(state, 480);
  assert.strictEqual(overlapRes.selfOverlap, true);
  assert.strictEqual(state.status, "playing", "Self-overlap must be non-fatal for ages 3-4");
  assert.strictEqual(state.snake.length, 5);
});

// 7. 1-Step Turn Queue Buffer & 180-Degree Self-Reversal Guard
test("7. 1-step turn queue buffer executes on next tick and blocks 180-degree self-reversal", () => {
  const state = Engine.createGameState({ rng: makeSeededRng(44) });
  state.foods = [];
  state.direction = "right";

  // 180-degree reversal ("left" while moving "right") is blocked
  const rev = Engine.queueDirection(state, "left");
  assert.strictEqual(rev.accepted, false);
  assert.strictEqual(rev.reason, "reverse_blocked");
  assert.strictEqual(state.queuedDirection, null);

  // Valid turn queued ahead of next tick
  const qUp = Engine.queueDirection(state, "up");
  assert.strictEqual(qUp.accepted, true);
  assert.strictEqual(state.direction, "right", "Direction waits until next glide tick");
  assert.strictEqual(state.queuedDirection, "up");

  // Re-queuing another valid turn replaces the 1-step buffer
  const qDown = Engine.queueDirection(state, "down");
  assert.strictEqual(qDown.accepted, true);
  assert.strictEqual(state.queuedDirection, "down");

  // Tick applies queued direction and clears buffer
  const yBefore = state.snake[0].y;
  Engine.tick(state, 480);
  assert.strictEqual(state.direction, "down");
  assert.strictEqual(state.queuedDirection, null);
  assert.strictEqual(state.snake[0].y, Engine.wrapCoord(yBefore + 1, state.rows));

  // Now moving "down", "up" must be blocked
  const revUp = Engine.queueDirection(state, "up");
  assert.strictEqual(revUp.accepted, false);
  assert.strictEqual(revUp.reason, "reverse_blocked");
});

// 8. 7 Selectable Caterpillar Avatar IDs
test("8. Supports all 7 selectable caterpillar avatar IDs with green default fallback", () => {
  assert.deepStrictEqual(Engine.AVATAR_IDS, [
    "red",
    "orange",
    "yellow",
    "green",
    "blue",
    "purple",
    "rainbow",
  ]);
  for (const id of Engine.AVATAR_IDS) {
    const s = Engine.createGameState({ avatarId: id, rng: makeSeededRng(50) });
    assert.strictEqual(s.avatarId, id);
  }
  const fallback = Engine.createGameState({ avatarId: "sparkles", rng: makeSeededRng(51) });
  assert.strictEqual(fallback.avatarId, "green");
});

// 9. Low-Latency Directional Voice Grammar, Homophones & [unk] Rejection
test("9. Directional voice grammar is tightly locked and normalizes 1-syllable homophones", () => {
  assert.deepStrictEqual(Voice.getDirectionalGrammar(), [
    "up",
    "down",
    "left",
    "right",
    "[unk]",
  ]);
  assert.strictEqual(Voice.normalizeDirectionToken("rite"), "right");
  assert.strictEqual(Voice.normalizeDirectionToken("write"), "right");
  assert.strictEqual(Voice.normalizeDirectionToken("upp"), "up");
  assert.strictEqual(Voice.normalizeDirectionToken("LEF"), "left");
  assert.strictEqual(Voice.normalizeDirectionToken("doun"), "down");
  assert.strictEqual(Voice.normalizeDirectionToken("[unk]"), null);
  assert.strictEqual(Voice.normalizeDirectionToken("banana"), null);
});

// 10. Low-Latency Partial-Result Parsing & ~300ms Duplicate-Token Debounce
test("10. parsePartialDirection triggers on newest token, debounces duplicates (<300ms), and passes instant turns", () => {
  const vState = Voice.createVoiceParserState({ debounceMs: 300 });

  // Ignore [unk] noise
  const rNoise = Voice.parsePartialDirection("[unk] [unk]", vState, 1000);
  assert.strictEqual(rNoise.accepted, false);
  assert.strictEqual(rNoise.direction, null);

  // First partial fires immediately
  const r1 = Voice.parsePartialDirection("rite", vState, 1000);
  assert.strictEqual(r1.accepted, true);
  assert.strictEqual(r1.direction, "right");

  // Repeated/held partial within 300ms is debounced
  const r2 = Voice.parsePartialDirection("write", vState, 1180);
  assert.strictEqual(r2.accepted, false);
  assert.strictEqual(r2.reason, "debounced");
  assert.strictEqual(r2.direction, null);

  // Distinct direction in growing partial fires immediately (zero debounce delay)
  const r3 = Voice.parsePartialDirection("right upp", vState, 1210);
  assert.strictEqual(r3.accepted, true);
  assert.strictEqual(r3.direction, "up");

  // Same direction again after >= 300ms is accepted
  const r4 = Voice.parsePartialDirection("up", vState, 1520);
  assert.strictEqual(r4.accepted, true);
  assert.strictEqual(r4.direction, "up");
});
