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

// 11. Launcher Registration, HTML Setup/Board Markup, Script Load Order & Voice-Only Policy
test("11. Launcher registers sequence-snake with setup controls, #snakeBoard, and zero touch D-pad", () => {
  const manifest = JSON.parse(
    fs.readFileSync(path.join(ROOT, "web-poc/games.manifest.json"), "utf8")
  );
  const game = manifest.games.find((g) => g.id === "sequence-snake");
  assert.ok(game, "games.manifest.json must register sequence-snake");
  assert.strictEqual(game.input_mode, "voice_only");
  assert.strictEqual(game.entry, "./games/sequence-snake/app.js");

  const html = fs.readFileSync(path.join(ROOT, "web-poc/index.html"), "utf8");
  assert.ok(html.includes('id="snakeSetupCard"'), "index.html must include #snakeSetupCard");
  assert.ok(html.includes('id="snakeModeList"'), "index.html must include #snakeModeList");
  assert.ok(html.includes('id="snakeAvatarList"'), "index.html must include #snakeAvatarList");
  assert.ok(html.includes('id="snakeBoard"'), "index.html must include #snakeBoard");
  assert.ok(!/\bstyle\s*=/i.test(html), "web-poc/index.html must contain zero inline style= attributes");

  const engIdx = html.indexOf("./shared/sequence-snake-engine.js");
  const voiceIdx = html.indexOf("./shared/directional-voice.js");
  const appIdx = html.indexOf("./games/sequence-snake/app.js");
  const hostIdx = html.indexOf("./core/shell/host.js");
  assert.ok(engIdx > 0 && voiceIdx > engIdx && appIdx > voiceIdx && hostIdx > appIdx, "Script load order must load sequence-snake shared modules and plugin before host app.js");

  const css = fs.readFileSync(path.join(ROOT, "web-poc/games/sequence-snake/styles.css"), "utf8");
  assert.ok(/\.snake-setup-card\[hidden\]\s*\{[^}]*display\s*:\s*none/s.test(css), "sequence-snake/styles.css must hide .snake-setup-card[hidden]");
  assert.ok(/\.snake-board\[hidden\]\s*\{[^}]*display\s*:\s*none/s.test(css), "sequence-snake/styles.css must hide .snake-board[hidden]");
  assert.ok(/\.snake-hint-banner\[hidden\]\s*\{[^}]*display\s*:\s*none/s.test(css), "sequence-snake/styles.css must hide .snake-hint-banner[hidden]");
  assert.ok(/\.snake-avatar-btn\s*\{[^}]*min-height\s*:\s*44px/s.test(css), "sequence-snake/styles.css .snake-avatar-btn must enforce >= 44px touch target");
});

// 12. Swappable Plugin Contract, 7 Selectable Avatars & Strictly Voice-Only Controls
test("12. Sequence Snake plugin exposes 7 avatars (including rainbow), voice-only UI, and zero inline styles", () => {
  const pluginPath = path.join(ROOT, "web-poc/games/sequence-snake/app.js");
  assert.ok(fs.existsSync(pluginPath), "Missing web-poc/games/sequence-snake/app.js");
  const pluginSrc = fs.readFileSync(pluginPath, "utf8");
  assert.ok(!/https?:\/\//i.test(pluginSrc), "sequence-snake/app.js must contain zero external URLs");
  assert.ok(!/\bstyle\s*=/i.test(pluginSrc), "sequence-snake/app.js must contain zero inline style= attributes");

  const SnakeApp = require(pluginPath);
  assert.strictEqual(SnakeApp.id, "sequence-snake");
  assert.strictEqual(SnakeApp.AVATAR_OPTIONS.length, 7);
  assert.deepStrictEqual(
    SnakeApp.AVATAR_OPTIONS.map((a) => a.id),
    ["red", "orange", "yellow", "green", "blue", "purple", "rainbow"]
  );
  assert.ok(Array.isArray(SnakeApp.AVATAR_PALETTES.rainbow.rainbowStops));

  const mockBoard = { innerHTML: "" };
  const mockDryRun = { hidden: false, innerHTML: "<button>old</button>" };
  const ctrl = SnakeApp.createController({
    engineMod: Engine,
    voiceMod: Voice,
    boardEl: mockBoard,
    dryRunBarEl: mockDryRun,
    setIntervalFn: () => 1,
    clearIntervalFn: () => {},
    setTimeoutFn: () => 1,
    clearTimeoutFn: () => {},
  });

  ctrl.mount(mockBoard, { snakeOptions: { mode: "words", avatarId: "rainbow", word: "SUN" } });
  assert.deepStrictEqual(ctrl.getActiveGrammar(), ["up", "down", "left", "right", "[unk]"]);
  ctrl.startRound();

  // Strictly voice-only: zero buttons/D-pad rendered on #snakeBoard and dry-run bar forced hidden
  assert.strictEqual(mockDryRun.hidden, true, "Dry-run bar must stay hidden for voice-only Sequence Snake");
  assert.ok(!/<button\b/i.test(mockBoard.innerHTML), "#snakeBoard must render zero touch D-pad or steering buttons");
  assert.ok(mockBoard.innerHTML.includes('data-avatar="rainbow"'), "Board SVG must reflect selected rainbow avatar");
  assert.ok(mockBoard.innerHTML.includes("snake-cue-sun"), "SUN word mode must render offline storybook sun SVG cue");

  // Partial voice steering queues direction immediately
  const turnRes = ctrl.onVoiceResult({ text: "upp", isPartial: true, timestampMs: 1000 });
  assert.strictEqual(turnRes.action, "turn");
  assert.strictEqual(turnRes.direction, "up");
  assert.strictEqual(ctrl.getState().queuedDirection, "up");

  ctrl.unmount();
  assert.strictEqual(ctrl.getState(), null);
});

// 13. 3-Bite Hinged Jaw-Drop Munching Renderer & Progressive Scalloped Cutouts
test("13. 3-bite munching renderer drops lower jaw visibly and carves 1->2->3 scalloped cutouts with crumbs", () => {
  const SnakeApp = require(path.join(ROOT, "web-poc/games/sequence-snake/app.js"));
  const state = Engine.createGameState({ mode: "numbers_1_5", avatarId: "blue", rng: makeSeededRng(77) });
  const target = state.foods[0];
  state.snake = [
    { x: Engine.wrapCoord(target.x - 1, state.cols), y: target.y },
    { x: Engine.wrapCoord(target.x - 2, state.cols), y: target.y },
    { x: Engine.wrapCoord(target.x - 3, state.cols), y: target.y },
  ];
  state.direction = "right";

  // Idle state: jaw closed
  const idleVis = SnakeApp.getMunchVisualState(state, false);
  assert.strictEqual(idleVis.mouthOpen, false);
  assert.strictEqual(idleVis.jawDropPx, 0);

  // Enter munching (bite 1)
  const startRes = Engine.tick(state, 480);
  assert.strictEqual(startRes.event, "munch_start");
  const vis1 = SnakeApp.getMunchVisualState(state, false);
  assert.strictEqual(vis1.mouthOpen, true);
  assert.strictEqual(vis1.biteIndex, 1);
  assert.ok(vis1.jawDropPx > 0, "Lower jaw must drop downward on bite 1");
  const svg1 = SnakeApp.renderBoardSvg(state, {});
  assert.ok(svg1.includes("snake-jaw-lower"), "SVG must render hinged .snake-jaw-lower during munching");
  assert.ok(svg1.includes("snake-mouth-interior") && svg1.includes("snake-tongue"), "SVG must reveal mouth interior and tongue");
  assert.strictEqual((svg1.match(/snake-bite-cutout/g) || []).length, 1, "Bite 1 must carve 1 scalloped cutout");
  assert.ok(svg1.includes("snake-crumb"), "Munching must render flying crumbs");

  // Advance to bite 2 and bite 3
  Engine.tick(state, 350);
  const svg2 = SnakeApp.renderBoardSvg(state, {});
  assert.strictEqual((svg2.match(/snake-bite-cutout/g) || []).length, 2, "Bite 2 must carve 2 scalloped cutouts");

  Engine.tick(state, 350);
  const svg3 = SnakeApp.renderBoardSvg(state, {});
  assert.strictEqual((svg3.match(/snake-bite-cutout/g) || []).length, 3, "Bite 3 must carve 3 scalloped cutouts");

  // Complete munch -> happy smile & sparkles visual state
  Engine.tick(state, 350);
  const happyVis = SnakeApp.getMunchVisualState(state, true);
  assert.strictEqual(happyVis.happySmile, true);
  assert.strictEqual(happyVis.sparkles, true);
  const svgHappy = SnakeApp.renderBoardSvg(state, { sparkleActive: true });
  assert.ok(svgHappy.includes("snake-happy-smile") && svgHappy.includes("snake-sparkle"));
});

// 14. Low-Latency Vosk Partial Streaming, 2048 Capture Frame & Dynamic SW Lockstep
test("14. Vosk adapter supports onPartialResult, host uses 2048 frameSize for snake, and SW stays in lockstep", () => {
  const voskSrc = fs.readFileSync(path.join(ROOT, "web-poc/spike-voice/vosk-adapter.js"), "utf8");
  assert.ok(voskSrc.includes("onPartialResult"), "vosk-adapter.js must accept onPartialResult callback");
  assert.ok(voskSrc.includes('"partialresult"'), "vosk-adapter.js must subscribe to Vosk partialresult events");

  const hostSrc = fs.readFileSync(path.join(ROOT, "web-poc/core/shell/host.js"), "utf8");
  const snakePluginSrc = fs.readFileSync(path.join(ROOT, "web-poc/games/sequence-snake/app.js"), "utf8");
  assert.ok(hostSrc.includes("handlePartialRecognizedPayload"), "core/shell/host.js must wire onPartialResult handler");
  assert.ok(hostSrc.includes("activePlugin.captureFrameSize") && snakePluginSrc.includes("captureFrameSize: 2048"), "core/shell/host.js and sequence-snake plugin must use 2048-sample low-latency capture chunks");
  assert.ok(hostSrc.includes("Apps4KidsVoiceController"), "core/shell/host.js must delegate voice capture to Apps4KidsVoiceController");
  assert.ok(hostSrc.includes("Apps4KidsVersion"), "core/shell/host.js must consume Apps4KidsVersion");

  const swMod = require(path.join(ROOT, "web-poc/sw.js"));
  const versionMod = require(path.join(ROOT, "web-poc/core/version.js"));
  assert.strictEqual(versionMod.SW_CACHE_NAME, swMod.CACHE_NAME);
  assert.ok(swMod.PRECACHE_ASSETS.includes("./shared/sequence-snake-engine.js"));
  assert.ok(swMod.PRECACHE_ASSETS.includes("./shared/directional-voice.js"));
  assert.ok(swMod.PRECACHE_ASSETS.includes("./games/sequence-snake/app.js"));
});

// 15. Dedicated Offline Sequence Snake SFX Assets, Attribution & Synchronized 3-Bite/Hint Audio Wiring
test("15. Dedicated offline Sequence Snake SFX assets, attribution, 3-bite crunch, wrap whoosh, and spoken hint wiring", () => {
  const REQUIRED_SNAKE_SFX = [
    "snake_bite_1",
    "snake_bite_2",
    "snake_bite_3",
    "snake_munch_complete",
    "snake_wrong_boop",
    "snake_wrap_whoosh",
    "snake_round_win",
  ];

  const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, "assets/manifest.json"), "utf8"));
  const attribution = JSON.parse(fs.readFileSync(path.join(ROOT, "assets/ATTRIBUTION.json"), "utf8"));
  const attrByPath = new Map((attribution.assets || []).map((a) => [a.path, a]));

  for (const key of REQUIRED_SNAKE_SFX) {
    const entry = manifest.sfx && manifest.sfx[key];
    assert.ok(entry && entry.path, `assets/manifest.json missing sfx.${key}`);
    const abs = path.join(ROOT, entry.path);
    assert.ok(fs.existsSync(abs), `Missing SFX WAV file: ${entry.path}`);
    assert.ok(fs.statSync(abs).size > 44, `SFX WAV file too small: ${entry.path}`);
    const attr = attrByPath.get(entry.path);
    assert.ok(attr, `assets/ATTRIBUTION.json missing entry for ${entry.path}`);
    assert.strictEqual(attr.creation_method, "procedural_pcm_synthesis");
    assert.strictEqual(attr.commercial_terms_verified, true);
  }

  const SnakeApp = require(path.join(ROOT, "web-poc/games/sequence-snake/app.js"));
  const Critters = require(path.join(ROOT, "web-poc/shared/critters.js"));
  assert.strictEqual(typeof SnakeApp.buildCapturedAudioSequence, "function");
  assert.strictEqual(typeof SnakeApp.buildHintAudioSequence, "function");
  assert.deepStrictEqual(SnakeApp.buildCapturedAudioSequence("3"), ["item:num-digit-3"]);
  assert.deepStrictEqual(SnakeApp.buildCapturedAudioSequence("C"), []);
  assert.deepStrictEqual(SnakeApp.buildHintAudioSequence("2"), [
    "prompt:try_again_gentle",
    "item:num-digit-2",
  ]);
  assert.deepStrictEqual(SnakeApp.buildHintAudioSequence("A"), ["prompt:try_again_gentle"]);

  const sfxLog = [];
  const promptLog = [];
  const winPayloads = [];
  const mockBoard = { innerHTML: "" };
  const ctrl = SnakeApp.createController({
    engineMod: Engine,
    voiceMod: Voice,
    crittersMod: Critters,
    boardEl: mockBoard,
    playSfx: (name) => sfxLog.push(name),
    playPromptSequence: (seq) => promptLog.push(seq),
    onRoundWin: (filled, total, winSfx, summary) => {
      winPayloads.push({ filled, total, winSfx, summary });
    },
    setIntervalFn: () => 1,
    clearIntervalFn: () => {},
    setTimeoutFn: () => 1,
    clearTimeoutFn: () => {},
  });

  ctrl.mount(mockBoard, { snakeOptions: { mode: "numbers_1_5", avatarId: "green" } });
  const st = ctrl.getState();

  // Trigger edge wrap -> snake_wrap_whoosh
  st.foods = [];
  st.snake = [
    { x: 11, y: 5 },
    { x: 10, y: 5 },
    { x: 9, y: 5 },
  ];
  st.direction = "right";
  sfxLog.length = 0;
  ctrl.stepTick(480);
  assert.ok(sfxLog.includes("snake_wrap_whoosh"), "Edge wrap must play snake_wrap_whoosh");

  // Trigger wrong_boop -> snake_wrong_boop + gentle spoken hint for expected '1'
  st.foods = [
    { id: "f-1", label: "1", sequenceIndex: 0, x: 8, y: 8, width: 2, height: 2 },
    { id: "f-3", label: "3", sequenceIndex: 2, x: 4, y: 4, width: 2, height: 2 },
  ];
  st.expectedIndex = 0;
  st.snake = [
    { x: 3, y: 4 },
    { x: 2, y: 4 },
    { x: 1, y: 4 },
  ];
  st.direction = "right";
  sfxLog.length = 0;
  promptLog.length = 0;
  ctrl.stepTick(480);
  assert.ok(sfxLog.includes("snake_wrong_boop"), "Wrong tile must play snake_wrong_boop");
  assert.deepStrictEqual(promptLog[0], ["prompt:try_again_gentle", "item:num-digit-1"]);

  // Trigger synchronized 3-bite munch (bite 1 -> bite 2 -> bite 3 -> complete)
  st.snake = [
    { x: 7, y: 8 },
    { x: 6, y: 8 },
    { x: 5, y: 8 },
  ];
  st.direction = "right";
  sfxLog.length = 0;
  promptLog.length = 0;
  ctrl.stepTick(480);
  assert.strictEqual(sfxLog[sfxLog.length - 1], "snake_bite_1");
  ctrl.stepTick(350);
  assert.strictEqual(sfxLog[sfxLog.length - 1], "snake_bite_2");
  ctrl.stepTick(350);
  assert.strictEqual(sfxLog[sfxLog.length - 1], "snake_bite_3");
  ctrl.stepTick(350);
  assert.strictEqual(sfxLog[sfxLog.length - 1], "snake_munch_complete");
  assert.deepStrictEqual(promptLog[0], ["item:num-digit-1"]);

  // Complete final tile -> snake_round_win
  st.sequence = ["1", "2"];
  st.expectedIndex = 1;
  st.foods = [{ id: "f-2", label: "2", sequenceIndex: 1, x: 4, y: 2, width: 2, height: 2 }];
  st.snake = [
    { x: 3, y: 2 },
    { x: 2, y: 2 },
    { x: 1, y: 2 },
  ];
  st.direction = "right";
  ctrl.stepTick(480);
  ctrl.stepTick(1000);
  assert.strictEqual(winPayloads.length, 1);
  assert.strictEqual(winPayloads[0].winSfx, "snake_round_win");

  const hostSrc = fs.readFileSync(path.join(ROOT, "web-poc/core/shell/host.js"), "utf8");
  const snakePluginSrc = fs.readFileSync(path.join(ROOT, "web-poc/games/sequence-snake/app.js"), "utf8");
  assert.ok(
    hostSrc.includes("playPromptSequence: playPromptSequence") &&
      snakePluginSrc.includes("playPromptSequence: hostContext.playPromptSequence"),
    "core/shell/host.js and sequence-snake plugin must wire playPromptSequence from host"
  );

  ctrl.unmount();
});

// 16. Reusable Picture Cues for All 4 MVP Words (CAT, DOG, SUN, FROG)
test("16. Starter words CAT, DOG, SUN, FROG render crisp offline picture cues reusing shared critters + sun SVG", () => {
  const SnakeApp = require(path.join(ROOT, "web-poc/games/sequence-snake/app.js"));
  const Critters = require(path.join(ROOT, "web-poc/shared/critters.js"));
  assert.strictEqual(typeof SnakeApp.getWordCueSpec, "function");

  const expectedCues = [
    { word: "CAT", kind: "critter", species: "kitten", match: "kitten_normal.webp" },
    { word: "DOG", kind: "critter", species: "puppy", match: "puppy_normal.webp" },
    { word: "SUN", kind: "svg", species: "sun", match: "snake-cue-sun" },
    { word: "FROG", kind: "critter", species: "frog", match: "frog_normal.webp" },
  ];

  for (const spec of expectedCues) {
    const mockBoard = { innerHTML: "" };
    const ctrl = SnakeApp.createController({
      engineMod: Engine,
      voiceMod: Voice,
      crittersMod: Critters,
      boardEl: mockBoard,
      setIntervalFn: () => 1,
      clearIntervalFn: () => {},
      setTimeoutFn: () => 1,
      clearTimeoutFn: () => {},
    });
    ctrl.mount(mockBoard, { snakeOptions: { mode: "words", avatarId: "green", word: spec.word } });
    const cue = SnakeApp.getWordCueSpec(ctrl.getState().wordMeta, Critters);
    assert.strictEqual(cue.kind, spec.kind, `Word ${spec.word} cue kind mismatch`);
    assert.strictEqual(cue.id, spec.species, `Word ${spec.word} cue id mismatch`);
    ctrl.startRound();
    assert.ok(
      mockBoard.innerHTML.includes(`data-word-cue="${spec.word}"`),
      `Sequence strip must render data-word-cue="${spec.word}"`
    );
    assert.ok(
      mockBoard.innerHTML.includes(spec.match),
      `Word ${spec.word} must render expected cue asset/SVG (${spec.match})`
    );
    ctrl.unmount();
  }
});

// 17. Deterministic Offline Low-Latency Directional Voice Eval Fixtures (scripts/eval-voice.js)
test("17. Offline Sequence Snake voice-eval fixtures cover directions, rapid partials, homophones, debounce, 180-deg guard, and [unk] noise", () => {
  const evalVoice = require(path.join(ROOT, "scripts/eval-voice.js"));
  assert.strictEqual(typeof evalVoice.evaluateSequenceSnakeFixtures, "function");
  const summary = evalVoice.evaluateSequenceSnakeFixtures();
  assert.strictEqual(
    summary.passed,
    true,
    "evaluateSequenceSnakeFixtures() must pass all cases: " + JSON.stringify(summary.failures)
  );
  assert.ok(summary.totalCases >= 10, "Expected at least 10 Sequence Snake voice-eval cases");
  assert.strictEqual(summary.failures.length, 0);
  for (const tag of ["directions", "rapid_sequence", "homophones", "debounce", "reverse_guard", "noise"]) {
    assert.ok(
      summary.coveredCategories.includes(tag),
      `Sequence Snake voice eval must cover category: ${tag}`
    );
  }
});

// 18. Issue #142: Wrong-answer tile respawns elsewhere on wrong_boop & uniform tile border (no green dot)
test("18. Wrong-answer tile respawns to an unoccupied 2x2 slot on wrong_boop and tiles omit snake-food-leaf", () => {
  const SnakeApp = require(path.join(ROOT, "web-poc/games/sequence-snake/app.js"));
  const Critters = require(path.join(ROOT, "web-poc/shared/critters.js"));

  assert.strictEqual(
    typeof Engine.relocateFoodTile,
    "function",
    "Engine must export relocateFoodTile"
  );

  // 18a. On wrong_boop, hit tile relocates away from previous (x, y) without overlapping snake or other foods
  const state = Engine.createGameState({
    mode: "numbers_1_5",
    rng: makeSeededRng(142),
  });
  const tile4 = state.foods.find((f) => f.label === "4");
  assert.ok(tile4, "Expected tile '4' in numbers_1_5");
  const prevX = tile4.x;
  const prevY = tile4.y;
  const lenBefore = state.snake.length;

  state.snake = [
    { x: Engine.wrapCoord(tile4.x - 1, state.cols), y: tile4.y },
    { x: Engine.wrapCoord(tile4.x - 2, state.cols), y: tile4.y },
    { x: Engine.wrapCoord(tile4.x - 3, state.cols), y: tile4.y },
  ];
  state.direction = "right";

  const boop = Engine.tick(state, 480);
  assert.strictEqual(boop.event, "wrong_boop");
  assert.strictEqual(boop.relocated, true, "Wrongly hit tile must relocate when free 2x2 slots exist");
  assert.deepStrictEqual(boop.relocatedFrom, { x: prevX, y: prevY });
  assert.strictEqual(state.snake.length, lenBefore, "No segment loss on wrong_boop");
  assert.strictEqual(state.foods.length, 5, "All 5 tiles remain on board after relocation");
  assert.strictEqual(state.expectedIndex, 0, "expectedIndex must not advance on wrong_boop");
  assert.strictEqual(state.wrongBoops, 1);
  assert.ok(
    tile4.x !== prevX || tile4.y !== prevY,
    `Relocated tile '4' must move away from (${prevX},${prevY})`
  );
  assert.ok(
    tile4.x >= 0 &&
      tile4.y >= 0 &&
      tile4.x + Engine.FOOD_SIZE <= state.cols &&
      tile4.y + Engine.FOOD_SIZE <= state.rows,
    "Relocated tile must stay inside grid bounds"
  );

  const newCells = new Set(Engine.getFoodCells(tile4).map((c) => `${c.x},${c.y}`));
  for (const seg of state.snake) {
    assert.strictEqual(
      newCells.has(`${seg.x},${seg.y}`),
      false,
      `Relocated tile must not overlap snake segment at (${seg.x},${seg.y})`
    );
  }
  for (const other of state.foods) {
    if (other.id === tile4.id) continue;
    for (const c of Engine.getFoodCells(other)) {
      assert.strictEqual(
        newCells.has(`${c.x},${c.y}`),
        false,
        `Relocated tile must not overlap food '${other.label}' at (${c.x},${c.y})`
      );
    }
  }

  // 18b. Graceful no-crash fallback when grid has zero alternative free 2x2 slots
  const fullState = Engine.createGameState({
    cols: 6,
    rows: 6,
    mode: "numbers_1_5",
    rng: makeSeededRng(7),
  });
  const blockedTile = fullState.foods[1];
  const blockedPrevX = blockedTile.x;
  const blockedPrevY = blockedTile.y;
  const occupiedSnake = [];
  for (let y = 0; y < fullState.rows; y += 1) {
    for (let x = 0; x < fullState.cols; x += 1) {
      occupiedSnake.push({ x, y });
    }
  }
  fullState.snake = occupiedSnake;
  const fallbackRes = Engine.relocateFoodTile(fullState, blockedTile, makeSeededRng(9));
  assert.strictEqual(fallbackRes.relocated, false, "Should gracefully report relocated=false when no 2x2 slot is free");
  assert.strictEqual(blockedTile.x, blockedPrevX);
  assert.strictEqual(blockedTile.y, blockedPrevY);

  // 18c. Rendered food tiles have uniform border (rect.snake-food-card + text.snake-food-label, zero snake-food-leaf)
  const mockBoard = { innerHTML: "" };
  const ctrl = SnakeApp.createController({
    engineMod: Engine,
    voiceMod: Voice,
    crittersMod: Critters,
    boardEl: mockBoard,
    setIntervalFn: () => 1,
    clearIntervalFn: () => {},
    setTimeoutFn: () => 1,
    clearTimeoutFn: () => {},
  });
  ctrl.mount(mockBoard, { snakeOptions: { mode: "numbers_1_5", avatarId: "green" } });
  ctrl.startRound();
  assert.ok(
    mockBoard.innerHTML.includes('class="snake-food-card"'),
    "Rendered board must include rect.snake-food-card"
  );
  assert.ok(
    mockBoard.innerHTML.includes('class="snake-food-label"'),
    "Rendered board must include text.snake-food-label"
  );
  assert.strictEqual(
    mockBoard.innerHTML.includes("snake-food-leaf"),
    false,
    "Rendered food tiles must NOT include green top dot (snake-food-leaf)"
  );
  ctrl.unmount();

  // 18d. Stylesheet removes unused .snake-food-leaf rule
  const cssSrc = fs.readFileSync(
    path.join(ROOT, "web-poc/games/sequence-snake/styles.css"),
    "utf8"
  );
  assert.strictEqual(
    cssSrc.includes(".snake-food-leaf"),
    false,
    "sequence-snake/styles.css must not define unused .snake-food-leaf rule"
  );
});
