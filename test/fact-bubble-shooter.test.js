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
  "web-poc/shared/hex-bubble-engine.js",
  "web-poc/shared/fact-family-rules.js",
];

// 1. Module Existence, Zero-DOM, Portability & Offline Policy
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

const Engine = require(path.join(ROOT, "web-poc/shared/hex-bubble-engine.js"));
const Rules = require(path.join(ROOT, "web-poc/shared/fact-family-rules.js"));

// 2. 7-Column Hex Grid Coordinates & Neighbor Symmetry
test("2. 7-column hex grid geometry (7 even / 6 odd) and exact unit neighbor distance", () => {
  assert.strictEqual(Engine.EVEN_ROW_COLS, 7);
  assert.strictEqual(Engine.ODD_ROW_COLS, 6);
  assert.strictEqual(Engine.getRowCols(0, 0), 7);
  assert.strictEqual(Engine.getRowCols(1, 0), 6);
  assert.strictEqual(Engine.getRowCols(2, 0), 7);
  assert.strictEqual(Engine.getRowCols(0, 1), 6);
  assert.strictEqual(Engine.getRowCols(1, 1), 7);

  const grid = Engine.createEmptyGrid(10, 0);
  assert.strictEqual(grid.length, 10);
  assert.strictEqual(grid[0].length, 7);
  assert.strictEqual(grid[1].length, 6);

  for (const [r, c] of [[2, 3], [3, 2]]) {
    const nbs = Engine.getNeighbors(grid, r, c, 0);
    assert.strictEqual(nbs.length, 6, `Interior cell (${r},${c}) must have 6 neighbors`);
    const center = Engine.cellCenter(r, c, 0);
    for (const nb of nbs) {
      const nc = Engine.cellCenter(nb.row, nb.col, 0);
      const dist = Math.hypot(nc.x - center.x, nc.y - center.y);
      assert.ok(Math.abs(dist - 1.0) < 1e-6, `Expected neighbor dist 1.0, got ${dist}`);
      const reverse = Engine.getNeighbors(grid, nb.row, nb.col, 0);
      assert.ok(
        reverse.some((rev) => rev.row === r && rev.col === c),
        `Neighbor symmetry broken between (${r},${c}) and (${nb.row},${nb.col})`
      );
    }
  }
});

// 3. Discrete Column Aiming & Outer Column Clamping
test("3. Discrete column aiming defaults to center (3) and clamps cleanly at 0 and 6", () => {
  const state = Engine.createGameState({ mode: "clear", currentBubble: 4, nextBubble: 6 });
  assert.strictEqual(state.aimIndex, 3);

  const r1 = Engine.stepAim(state, "left");
  assert.deepStrictEqual(r1, { aimIndex: 2, moved: true, hitEdge: false });
  Engine.stepAim(state, "left");
  Engine.stepAim(state, "left");
  assert.strictEqual(state.aimIndex, 0);
  const edgeLeft = Engine.stepAim(state, "left");
  assert.deepStrictEqual(edgeLeft, { aimIndex: 0, moved: false, hitEdge: true });

  for (let i = 0; i < 6; i += 1) {
    Engine.stepAim(state, "right");
  }
  assert.strictEqual(state.aimIndex, 6);
  const edgeRight = Engine.stepAim(state, "right");
  assert.deepStrictEqual(edgeRight, { aimIndex: 6, moved: false, hitEdge: true });
});

// 4. Straight-Line Raycasting (No Wall Bounces) & Landing Slot Resolution
test("4. Straight-line raycasting lands cleanly on ceiling or bubble without wall bounces", () => {
  const state = Engine.createGameState({ mode: "clear", currentBubble: 5, nextBubble: 2 });

  // Center column shoots strictly straight up (ux === 0)
  const trajCenter = Engine.computeTrajectory(state, 3);
  assert.strictEqual(trajCenter.hitType, "ceiling");
  assert.strictEqual(trajCenter.direction.ux, 0);
  assert.ok(trajCenter.direction.uy < 0);
  assert.deepStrictEqual(trajCenter.landingCell, { row: 0, col: 3 });

  // Outer columns stay strictly within [0, BOARD_WIDTH] with straight-line ray (no reflection)
  for (const col of [0, 1, 5, 6]) {
    const traj = Engine.computeTrajectory(state, col);
    assert.strictEqual(traj.hitType, "ceiling");
    assert.deepStrictEqual(traj.landingCell, { row: 0, col });
    assert.ok(traj.points.length >= 2);
    for (const pt of traj.points) {
      assert.ok(pt.x >= 0 && pt.x <= Engine.BOARD_WIDTH, `Point out of bounds: ${pt.x}`);
    }
  }

  // Occupied bubble in center column stops ray and lands in adjacent empty slot below
  state.grid[0][3] = { value: 4 };
  const trajHit = Engine.computeTrajectory(state, 3);
  assert.strictEqual(trajHit.hitType, "bubble");
  assert.ok(trajHit.landingCell && trajHit.landingCell.row === 1);
  assert.ok(trajHit.landingCell.col === 2 || trajHit.landingCell.col === 3);
});

// 5. Ordered Fact-Family Matches: Triangle & Ordered Chains
test("5. Ordered fact-family matches accept triangles and ordered chains (4-6-10, 6-4-10, 10-6-4)", () => {
  // Triangle: (0,2)=4, (0,3)=6, (1,2)=10
  {
    const g = Engine.createEmptyGrid(6, 0);
    g[0][2] = { value: 4 };
    g[0][3] = { value: 6 };
    g[1][2] = { value: 10 };
    const res = Rules.findFactSentenceMatches(g, { row: 1, col: 2 }, { parityOffset: 0 });
    assert.strictEqual(res.groups.length, 1);
    assert.strictEqual(res.groups[0].equation, "4 + 6 = 10");
    assert.strictEqual(res.groups[0].shape, "triangle");
    assert.strictEqual(res.matchedCells.length, 3);
  }

  // Ordered chain: 4 - 6 - 10
  {
    const g = Engine.createEmptyGrid(6, 0);
    g[0][1] = { value: 4 };
    g[0][2] = { value: 6 };
    g[0][3] = { value: 10 };
    const res = Rules.findFactSentenceMatches(g, { row: 0, col: 3 }, { parityOffset: 0 });
    assert.strictEqual(res.groups.length, 1);
    assert.strictEqual(res.groups[0].equation, "4 + 6 = 10");
    assert.strictEqual(res.groups[0].shape, "chain");
  }

  // Ordered chain: 6 - 4 - 10
  {
    const g = Engine.createEmptyGrid(6, 0);
    g[0][1] = { value: 6 };
    g[0][2] = { value: 4 };
    g[0][3] = { value: 10 };
    const res = Rules.findFactSentenceMatches(g, { row: 0, col: 3 }, { parityOffset: 0 });
    assert.strictEqual(res.groups.length, 1);
    assert.strictEqual(res.groups[0].equation, "4 + 6 = 10");
  }

  // Reverse ordered chain: 10 - 6 - 4
  {
    const g = Engine.createEmptyGrid(6, 0);
    g[0][1] = { value: 10 };
    g[0][2] = { value: 6 };
    g[0][3] = { value: 4 };
    const res = Rules.findFactSentenceMatches(g, { row: 0, col: 3 }, { parityOffset: 0 });
    assert.strictEqual(res.groups.length, 1);
    assert.strictEqual(res.groups[0].equation, "4 + 6 = 10");
  }
});

// 6. Strict Rejection of Split-Parts (4-10-6) & Support for Doubles (3-3-6)
test("6. Strictly rejects split-parts (4-10-6, 3-6-3) and accepts doubles (3-3-6)", () => {
  // Split-parts: 4 - 10 - 6 (parts 4 and 6 do not touch)
  {
    const g = Engine.createEmptyGrid(6, 0);
    g[0][1] = { value: 4 };
    g[0][2] = { value: 10 };
    g[0][3] = { value: 6 };
    const res = Rules.findFactSentenceMatches(g, { row: 0, col: 3 }, { parityOffset: 0 });
    assert.strictEqual(res.groups.length, 0);
    assert.strictEqual(res.matchedCells.length, 0);
  }

  // Split-parts doubles: 3 - 6 - 3
  {
    const g = Engine.createEmptyGrid(6, 0);
    g[0][1] = { value: 3 };
    g[0][2] = { value: 6 };
    g[0][3] = { value: 3 };
    const res = Rules.findFactSentenceMatches(g, { row: 0, col: 3 }, { parityOffset: 0 });
    assert.strictEqual(res.groups.length, 0);
    assert.strictEqual(res.matchedCells.length, 0);
  }

  // Valid ordered doubles: 3 - 3 - 6
  {
    const g = Engine.createEmptyGrid(6, 0);
    g[0][1] = { value: 3 };
    g[0][2] = { value: 3 };
    g[0][3] = { value: 6 };
    const res = Rules.findFactSentenceMatches(g, { row: 0, col: 3 }, { parityOffset: 0 });
    assert.strictEqual(res.groups.length, 1);
    assert.strictEqual(res.groups[0].equation, "3 + 3 = 6");
  }
});

// 7. Multi-Family Combos in a Single Shot
test("7. Multi-family combo returns all completed fact sentences and deduplicated cells", () => {
  const g = Engine.createEmptyGrid(6, 0);
  g[0][2] = { value: 4 };
  g[0][3] = { value: 6 };
  g[1][1] = { value: 2 };
  g[2][2] = { value: 8 };
  g[1][2] = { value: 10 };

  const res = Rules.findFactSentenceMatches(g, { row: 1, col: 2 }, { parityOffset: 0 });
  const eqs = res.groups.map((gr) => gr.equation);
  assert.ok(eqs.includes("4 + 6 = 10"), "Must include 4 + 6 = 10");
  assert.ok(eqs.includes("2 + 8 = 10"), "Must include 2 + 8 = 10");
  assert.strictEqual(res.matchedCells.length, 5);
});

// 8. Floating-Cluster BFS Drops & Clear-the-Board Win Condition
test("8. BFS ceiling-anchor drops unanchored hanging bubbles and wins Clear the Board", () => {
  const g = Engine.createEmptyGrid(8, 0);
  g[0][2] = { value: 4 };
  g[0][3] = { value: 6 };
  g[1][1] = { value: 9 }; // hangs off (0,2), not ceiling-anchored

  const state = Engine.createGameState({
    mode: "clear",
    initialGrid: g,
    currentBubble: 10,
    nextBubble: 2,
  });

  const shot = Engine.fireBubble(state, {
    matchRule: (grid, placed, ctx) =>
      Rules.findFactSentenceMatches(grid, placed, ctx),
    spawnNext: () => 3,
  });

  assert.strictEqual(shot.ok, true);
  assert.strictEqual(shot.matchedCells.length, 3);
  assert.strictEqual(shot.matchGroups.length, 1);
  assert.strictEqual(shot.matchGroups[0].equation, "4 + 6 = 10");
  assert.strictEqual(shot.droppedCells.length, 1);
  assert.deepStrictEqual(
    { row: shot.droppedCells[0].row, col: shot.droppedCells[0].col },
    { row: 1, col: 1 }
  );
  assert.strictEqual(Engine.countOccupied(state.grid), 0);
  assert.strictEqual(shot.status, "won");
  assert.strictEqual(state.status, "won");
});

// 9. Endless Mode Row Insertion, Parity Preservation & Danger-Line Overflow
test("9. Endless mode inserts alternating top rows every N shots and detects danger overflow", () => {
  const g = Engine.createEmptyGrid(6, 0);
  g[0][0] = { value: 2 };

  const state = Engine.createGameState({
    mode: "endless",
    maxRows: 6,
    dangerRow: 4,
    endlessRowInterval: 2,
    initialGrid: g,
    aimIndex: 6,
    currentBubble: 3,
    nextBubble: 4,
  });

  const s1 = Engine.fireBubble(state, {
    spawnNext: () => 5,
    generateTopRow: (cols) => new Array(cols).fill({ value: 7 }),
  });
  assert.strictEqual(s1.insertedRow, null);
  assert.strictEqual(state.rowParityOffset, 0);

  const s2 = Engine.fireBubble(state, {
    spawnNext: () => 5,
    generateTopRow: (cols) => new Array(cols).fill({ value: 7 }),
  });
  assert.ok(s2.insertedRow && s2.insertedRow.inserted === true);
  assert.strictEqual(state.rowParityOffset, 1);
  assert.strictEqual(state.grid[0].length, 6);
  assert.strictEqual(state.grid[1].length, 7);
  assert.strictEqual(state.grid[1][0].value, 2);

  // Pushing bubbles down past dangerRow triggers lost status
  state.grid[3][0] = { value: 8 };
  const overflow = Engine.insertTopRow(state, [1, 2, 3, 4, 5, 6, 7]);
  assert.strictEqual(overflow.overflowed, true);
  assert.strictEqual(state.status, "lost");
});

// 10. Configurable Number Ranges Strictly Under 12 (Testing Presets) & Extensible Cap
test("10. Number range presets stay strictly under 12 (no 0) while engine remains extensible", () => {
  assert.strictEqual(Rules.TESTING_MAX_CAP, 11);
  assert.strictEqual(Rules.RANGE_PRESETS.length, 4);
  for (const preset of Rules.RANGE_PRESETS) {
    assert.strictEqual(preset.minNumber, 1);
    assert.ok(preset.maxNumber < 12, `Testing preset ${preset.id} must be < 12`);
  }

  assert.deepStrictEqual(Rules.normalizeRange("1-5"), { minNumber: 1, maxNumber: 5 });
  assert.deepStrictEqual(Rules.normalizeRange("1-11"), { minNumber: 1, maxNumber: 11 });
  assert.deepStrictEqual(Rules.normalizeRange({ minNumber: 0, maxNumber: 8 }), {
    minNumber: 1,
    maxNumber: 8,
  });
  // Engine remains open to higher caps later
  assert.deepStrictEqual(Rules.normalizeRange({ minNumber: 1, maxNumber: 20 }), {
    minNumber: 1,
    maxNumber: 20,
  });
});

// 11. Solvability-Aware Spawner (~78% Normal Weighting & 100% Endgame <= 4 Bubbles)
test("11. Solvability-aware spawner weights completers (~78% normal, 100% when <= 4 bubbles)", () => {
  // Endgame Clear-the-Board (<= 4 bubbles): 100% completers
  const endgameGrid = Engine.createEmptyGrid(6, 0);
  endgameGrid[0][2] = { value: 4 };
  endgameGrid[0][3] = { value: 5 };
  const rngEnd = makeSeededRng(101);
  for (let i = 0; i < 40; i += 1) {
    const val = Rules.pickNextBubbleValue(endgameGrid, {
      mode: "clear",
      maxNumber: 10,
      rng: rngEnd,
    });
    assert.ok(val === 9 || val === 1, `Endgame must spawn completer 1 or 9, got ${val}`);
  }

  // Mid-game board (> 4 bubbles): completers appear ~75-80%+ of the time
  const midGrid = Engine.createEmptyGrid(6, 0);
  midGrid[0][0] = { value: 2 };
  midGrid[0][1] = { value: 3 };
  midGrid[0][2] = { value: 7 };
  midGrid[0][3] = { value: 1 };
  midGrid[0][4] = { value: 4 };
  const completerSet = new Set(
    Rules.findExposedCompleterValues(midGrid, { maxNumber: 10 })
  );
  assert.ok(completerSet.has(5), "Exposed pair (2,3) should offer completer 5");

  const rngMid = makeSeededRng(202);
  let hits = 0;
  const trials = 400;
  for (let i = 0; i < trials; i += 1) {
    const val = Rules.pickNextBubbleValue(midGrid, {
      mode: "clear",
      maxNumber: 10,
      rng: rngMid,
    });
    assert.ok(val >= 1 && val <= 10, `Out of range spawn: ${val}`);
    if (completerSet.has(val)) hits += 1;
  }
  const rate = hits / trials;
  assert.ok(rate >= 0.72, `Expected completer spawn rate >= 0.72, got ${rate.toFixed(3)}`);
});

// 12. Starter Board Generator Produces Valid Range & Zero Pre-Existing Deadlocks
test("12. Starter board generator stays within configured range and yields completable pairs", () => {
  const rng = makeSeededRng(303);
  const board = Rules.generateInitialBoard({ preset: "1-8", rows: 3, maxRows: 10, rng });
  assert.strictEqual(board.length, 10);
  assert.strictEqual(board[0].length, 7);
  assert.strictEqual(board[1].length, 6);
  for (let r = 0; r < 3; r += 1) {
    for (let c = 0; c < board[r].length; c += 1) {
      assert.ok(board[r][c] && board[r][c].value >= 1 && board[r][c].value <= 8);
    }
  }
  const completers = Rules.findExposedCompleterValues(board, { preset: "1-8" });
  assert.ok(completers.length > 0, "Initial board must expose at least one completable pair");
});
// 13. Launcher Registration, HTML Setup/Board Markup, Script Load Order & Uniform CSS
test("13. Launcher registration, HTML setup/board markup, script load order, and uniform bubble CSS", () => {
  const manifest = JSON.parse(
    fs.readFileSync(path.join(ROOT, "web-poc/games.manifest.json"), "utf8")
  );
  const bubbleGame = manifest.games.find((g) => g.id === "fact-bubble-shooter");
  assert.ok(bubbleGame, "games.manifest.json must register fact-bubble-shooter");
  assert.strictEqual(bubbleGame.name, "Fact Bubbles");
  assert.strictEqual(bubbleGame.entry, "./games/fact-bubble-shooter/app.js");
  assert.strictEqual(bubbleGame.input_mode, "voice_only");

  const html = fs.readFileSync(path.join(ROOT, "web-poc/index.html"), "utf8");
  assert.ok(html.includes('id="bubbleSetupCard"'), "index.html must include #bubbleSetupCard");
  assert.ok(html.includes('id="bubbleModeList"'), "index.html must include #bubbleModeList");
  assert.ok(html.includes('id="bubbleRangeList"'), "index.html must include #bubbleRangeList");
  assert.ok(html.includes('id="bubbleBoard"'), "index.html must include #bubbleBoard");
  assert.ok(!/\bstyle\s*=/i.test(html), "index.html must contain zero inline style= attributes");

  const idxHex = html.indexOf('./shared/hex-bubble-engine.js');
  const idxRules = html.indexOf('./shared/fact-family-rules.js');
  const idxApp = html.indexOf('./games/fact-bubble-shooter/app.js');
  const idxHost = html.indexOf('./core/shell/host.js');
  assert.ok(
    idxHex > 0 && idxRules > idxHex && idxApp > idxRules && idxHost > idxApp,
    "index.html must load hex-bubble-engine.js -> fact-family-rules.js -> fact-bubble-shooter/app.js -> core/shell/host.js"
  );

  const css = fs.readFileSync(path.join(ROOT, "web-poc/games/fact-bubble-shooter/styles.css"), "utf8");
  assert.ok(css.includes(".bubble-board[hidden]"), "fact-bubble-shooter/styles.css must guard .bubble-board[hidden]");
  assert.ok(css.includes(".bubble-circle"), "styles.css must define uniform .bubble-circle styling");
  assert.ok(css.includes(".bubble-trajectory-line"), "styles.css must style dotted .bubble-trajectory-line");
  assert.ok(css.includes("stroke-dasharray"), "styles.css must use stroke-dasharray for dotted trajectory");
  assert.ok(css.includes(".bubble-ghost-ring"), "styles.css must style .bubble-ghost-ring landing preview");
  assert.ok(css.includes(".bubble-next-badge"), "styles.css must style .bubble-next-badge preview");
});

// 14. Swappable Plugin Contract, Voice-Only Grammar, Flight Lock & Zero Inline Styles
test("14. Fact Bubbles plugin contract, constrained voice grammar, 450ms flight lock, and presets < 12", () => {
  const appPath = path.join(ROOT, "web-poc/games/fact-bubble-shooter/app.js");
  assert.ok(fs.existsSync(appPath), "Missing web-poc/games/fact-bubble-shooter/app.js");
  const appSrc = fs.readFileSync(appPath, "utf8");
  assert.ok(!/https?:\/\//i.test(appSrc), "fact-bubble-shooter/app.js must contain zero external URLs");
  assert.ok(!/\bstyle\s*=\s*["'`]/i.test(appSrc), "fact-bubble-shooter/app.js must contain zero inline style= attributes");

  const BubbleApp = require(appPath);
  const Critters = require(path.join(ROOT, "web-poc/shared/critters.js"));
  assert.strictEqual(BubbleApp.id, "fact-bubble-shooter");
  assert.deepStrictEqual(BubbleApp.VOICE_GRAMMAR, ["left", "right", "shoot", "fire", "[unk]"]);
  assert.strictEqual(BubbleApp.FLIGHT_LOCK_MS, 450);

  const scheduled = [];
  const sfxLog = [];
  const ctrl = BubbleApp.createController({
    hexEngine: Engine,
    rulesMod: Rules,
    crittersMod: Critters,
    playSfx: (name) => sfxLog.push(name),
    setTimeoutFn: (fn, ms) => {
      const id = scheduled.length + 1;
      scheduled.push({ id, fn, ms, cleared: false });
      return id;
    },
    clearTimeoutFn: (id) => {
      const entry = scheduled.find((s) => s.id === id);
      if (entry) entry.cleared = true;
    },
  });

  const adapter = ctrl.mount(null, {
    gameId: "fact-bubble-shooter",
    bubbleOptions: { mode: "clear", rangePreset: "1-8" },
  });
  assert.ok(adapter && typeof adapter.getGrammar === "function");
  assert.deepStrictEqual(ctrl.getActiveGrammar(), ["left", "right", "shoot", "fire", "[unk]"]);
  const initialAim = ctrl.getState().aimIndex;
  assert.strictEqual(initialAim, 2);
  assert.strictEqual(ctrl.getState().mode, "clear");

  // Voice left/right stepping
  const leftRes = ctrl.onVoiceResult({ text: "left", isFinal: true });
  assert.strictEqual(leftRes.action, "aim");
  assert.strictEqual(ctrl.getState().aimIndex, initialAim - 1);

  const rightRes = ctrl.onVoiceResult({ text: "right", isFinal: true });
  assert.strictEqual(rightRes.action, "aim");
  assert.strictEqual(ctrl.getState().aimIndex, initialAim);

  // Voice shoot triggers flight lock (~450ms) and blocks rapid double-shots
  const shootRes = ctrl.onVoiceResult({ text: "shoot", isFinal: true });
  assert.strictEqual(shootRes.action, "shoot");
  assert.strictEqual(ctrl.isFlightLocked(), true);
  assert.strictEqual(ctrl.getState().shotsFired, 1);

  const blockedRes = ctrl.onVoiceResult({ text: "fire", isFinal: true });
  assert.strictEqual(blockedRes.action, "ignore");
  assert.strictEqual(blockedRes.reason, "flight_locked");
  assert.strictEqual(ctrl.getState().shotsFired, 1, "Double-shot during flight lock must be ignored");

  // Flush flight lock timer -> unlocks for next shot
  const lockTask = scheduled.find((s) => !s.cleared && s.ms === 450);
  assert.ok(lockTask, "Flight lock must schedule a 450ms unlock timer");
  lockTask.fn();
  assert.strictEqual(ctrl.isFlightLocked(), false);

  const fireRes = ctrl.onVoiceResult({ text: "fire", isFinal: true });
  assert.strictEqual(fireRes.action, "shoot");
  assert.strictEqual(ctrl.getState().shotsFired, 2);

  // Endless mode mount
  ctrl.mount(null, {
    gameId: "fact-bubble-shooter",
    bubbleOptions: { mode: "endless", rangePreset: "1-11" },
  });
  assert.strictEqual(ctrl.getState().mode, "endless");

  // All presets configured in host app stay strictly under 12
  for (const preset of Rules.RANGE_PRESETS) {
    assert.ok(preset.maxNumber < 12, `Preset ${preset.id} must stay strictly under 12`);
  }

  ctrl.unmount();
  assert.strictEqual(ctrl.getState(), null);
});

// 15. Service Worker Precache & Dynamic SW Lockstep for Fact Bubbles
test("15. Service Worker precaches Fact Bubbles modules and keeps SW cache in lockstep", () => {
  const swMod = require(path.join(ROOT, "web-poc/sw.js"));
  const versionMod = require(path.join(ROOT, "web-poc/core/version.js"));
  assert.strictEqual(versionMod.SW_CACHE_NAME, swMod.CACHE_NAME);
  assert.ok(swMod.PRECACHE_ASSETS.includes("./shared/hex-bubble-engine.js"));
  assert.ok(swMod.PRECACHE_ASSETS.includes("./shared/fact-family-rules.js"));
  assert.ok(swMod.PRECACHE_ASSETS.includes("./games/fact-bubble-shooter/app.js"));

  const hostApp = fs.readFileSync(path.join(ROOT, "web-poc/core/shell/host.js"), "utf8");
  const offlineCacheMod = require(path.join(ROOT, "web-poc/core/shell/offline-cache.js"));
  assert.ok(hostApp.includes("Apps4KidsVersion"));
  assert.ok(offlineCacheMod.REQUIRED_SHELL_URLS.includes("./shared/hex-bubble-engine.js"));
  assert.ok(offlineCacheMod.REQUIRED_SHELL_URLS.includes("./shared/fact-family-rules.js"));
  assert.ok(offlineCacheMod.REQUIRED_SHELL_URLS.includes("./games/fact-bubble-shooter/app.js"));
});

// 16. Floating Equation Banner, Pop/Cascade Animations & End-of-Round Summaries
test("16. Floating equation banner, pop/cascade CSS animations, and Clear/Endless round summaries", () => {
  const css = fs.readFileSync(path.join(ROOT, "web-poc/games/fact-bubble-shooter/styles.css"), "utf8");
  const shellCss = fs.readFileSync(path.join(ROOT, "web-poc/core/shell.css"), "utf8");
  assert.ok(css.includes(".bubble-equation-banner"), "fact-bubble-shooter/styles.css must style .bubble-equation-banner");
  assert.ok(
    /\.bubble-equation-banner\[hidden\]\s*\{[^}]*display\s*:\s*none/s.test(css),
    "fact-bubble-shooter/styles.css must hide .bubble-equation-banner[hidden]"
  );
  assert.ok(css.includes(".bubble-cell-popping"), "fact-bubble-shooter/styles.css must style .bubble-cell-popping");
  assert.ok(css.includes(".bubble-cell-dropping"), "fact-bubble-shooter/styles.css must style .bubble-cell-dropping");
  assert.ok(css.includes("@keyframes bubblePopOut"), "fact-bubble-shooter/styles.css must define bubblePopOut keyframes");
  assert.ok(css.includes("@keyframes bubbleCascadeDrop"), "fact-bubble-shooter/styles.css must define bubbleCascadeDrop keyframes");
  assert.ok(shellCss.includes(".win-summary"), "core/shell.css must style .win-summary");
  assert.ok(
    /\.win-summary\[hidden\]\s*\{[^}]*display\s*:\s*none/s.test(shellCss),
    "core/shell.css must hide .win-summary[hidden]"
  );

  const html = fs.readFileSync(path.join(ROOT, "web-poc/index.html"), "utf8");
  assert.ok(html.includes('id="winSummary"'), "index.html #screenWin must include #winSummary");
  assert.ok(!/\bstyle\s*=/i.test(html), "index.html must contain zero inline style= attributes");

  const BubbleApp = require(path.join(ROOT, "web-poc/games/fact-bubble-shooter/app.js"));
  const Critters = require(path.join(ROOT, "web-poc/shared/critters.js"));
  assert.strictEqual(BubbleApp.EQUATION_BANNER_MS, 1600);
  assert.strictEqual(typeof BubbleApp.formatEquationBanner, "function");
  assert.strictEqual(BubbleApp.formatEquationBanner([]), "");
  assert.strictEqual(
    BubbleApp.formatEquationBanner([{ equation: "4 + 6 = 10" }]),
    "4 + 6 = 10"
  );
  assert.strictEqual(
    BubbleApp.formatEquationBanner([
      { equation: "4 + 6 = 10" },
      { equation: "3 + 7 = 10" },
      { equation: "4 + 6 = 10" },
    ]),
    "4 + 6 = 10 · 3 + 7 = 10"
  );

  assert.strictEqual(typeof BubbleApp.buildRoundSummary, "function");
  const clearSummary = BubbleApp.buildRoundSummary(
    { mode: "clear", status: "won", familiesPopped: 6, score: 340, poppedCount: 18, droppedCount: 2 },
    400
  );
  assert.strictEqual(clearSummary.mode, "clear");
  assert.strictEqual(clearSummary.status, "won");
  assert.ok(clearSummary.headline.includes("Board Cleared"));
  assert.ok(clearSummary.detail.includes("6"));
  assert.ok(Array.isArray(clearSummary.cheeringCritters) && clearSummary.cheeringCritters.length >= 3);

  const endlessSummary = BubbleApp.buildRoundSummary(
    { mode: "endless", status: "lost", familiesPopped: 9, score: 520, poppedCount: 27, droppedCount: 5 },
    480
  );
  assert.strictEqual(endlessSummary.mode, "endless");
  assert.strictEqual(endlessSummary.bestScore, 520, "Endless best score must update to new high");
  assert.ok(endlessSummary.detail.includes("9") && endlessSummary.detail.includes("520"));

  // Verify controller exposes equation banner and auto-clears it after EQUATION_BANNER_MS
  const scheduled = [];
  const winPayloads = [];
  const ctrl = BubbleApp.createController({
    hexEngine: Engine,
    rulesMod: Rules,
    crittersMod: Critters,
    playSfx: () => {},
    onRoundWin: (filled, total, winSfx, summary) => {
      winPayloads.push({ filled, total, winSfx, summary });
    },
    setTimeoutFn: (fn, ms) => {
      const id = scheduled.length + 1;
      scheduled.push({ id, fn, ms, cleared: false });
      return id;
    },
    clearTimeoutFn: (id) => {
      const entry = scheduled.find((s) => s.id === id);
      if (entry) entry.cleared = true;
    },
  });

  ctrl.mount(null, { gameId: "fact-bubble-shooter", bubbleOptions: { mode: "clear", rangePreset: "1-10" } });
  const st = ctrl.getState();
  // Set up deterministic board: (0,2)=4, (0,3)=6, hanging (1,1)=9, aim col 3, shoot 10 -> pops 4+6=10, drops 9, wins!
  st.grid = Engine.createEmptyGrid(st.maxRows, 0);
  st.grid[0][2] = { value: 4 };
  st.grid[0][3] = { value: 6 };
  st.grid[1][1] = { value: 9 };
  const t16Slots = Engine.getLaunchableSlots(st);
  st.aimIndex = t16Slots.findIndex((s) => s.row === 1 && s.col === 2);
  assert.ok(st.aimIndex >= 0, "Target pocket (1,2) must be a launchable slot");
  st.currentBubble = 10;
  st.nextBubble = 2;

  const shot = ctrl.onVoiceResult({ text: "shoot", isFinal: true });
  assert.strictEqual(shot.action, "shoot");
  assert.strictEqual(ctrl.getEquationBanner(), "4 + 6 = 10");

  const bannerTimer = scheduled.find((s) => !s.cleared && s.ms === 1600);
  assert.ok(bannerTimer, "Equation banner must schedule a 1600ms auto-clear timer");
  bannerTimer.fn();
  assert.strictEqual(ctrl.getEquationBanner(), "");

  // Flush round-end timer -> onRoundWin receives bubble_board_clear + summary
  const endTimers = scheduled.filter((s) => !s.cleared && s.ms === 450);
  assert.ok(endTimers.length >= 2, "Must schedule flight lock and round end timers");
  for (const t of endTimers) t.fn();
  assert.strictEqual(winPayloads.length, 1);
  assert.strictEqual(winPayloads[0].winSfx, "bubble_board_clear");
  assert.ok(winPayloads[0].summary && winPayloads[0].summary.headline.includes("Board Cleared"));

  ctrl.unmount();
});

// 17. Dedicated Offline Fact Bubbles SFX Assets, Attribution & Controller Wiring
test("17. Dedicated offline Fact Bubbles SFX assets, attribution, and controller SFX wiring", () => {
  const REQUIRED_BUBBLE_SFX = [
    "bubble_aim_tick",
    "bubble_edge_bump",
    "bubble_launch",
    "bubble_pop_cheer",
    "bubble_cascade_drop",
    "bubble_board_clear",
  ];

  const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, "assets/manifest.json"), "utf8"));
  const attribution = JSON.parse(fs.readFileSync(path.join(ROOT, "assets/ATTRIBUTION.json"), "utf8"));
  const attrByPath = new Map((attribution.assets || []).map((a) => [a.path, a]));

  for (const key of REQUIRED_BUBBLE_SFX) {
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

  const BubbleApp = require(path.join(ROOT, "web-poc/games/fact-bubble-shooter/app.js"));
  const Critters = require(path.join(ROOT, "web-poc/shared/critters.js"));
  const sfxLog = [];
  const scheduled = [];
  const ctrl = BubbleApp.createController({
    hexEngine: Engine,
    rulesMod: Rules,
    crittersMod: Critters,
    playSfx: (name) => sfxLog.push(name),
    setTimeoutFn: (fn, ms) => {
      scheduled.push({ fn, ms });
      return scheduled.length;
    },
    clearTimeoutFn: () => {},
  });

  ctrl.mount(null, { gameId: "fact-bubble-shooter", bubbleOptions: { mode: "clear", rangePreset: "1-10" } });
  const st = ctrl.getState();
  st.aimIndex = 1;
  ctrl.onVoiceResult({ text: "left", isFinal: true });
  assert.strictEqual(sfxLog[sfxLog.length - 1], "bubble_aim_tick");

  // At col 0, another "left" must trigger bubble_edge_bump
  ctrl.onVoiceResult({ text: "left", isFinal: true });
  assert.strictEqual(sfxLog[sfxLog.length - 1], "bubble_edge_bump");

  // Shot that pops a family AND drops a hanging bubble must trigger launch + pop_cheer + cascade_drop
  st.grid = Engine.createEmptyGrid(st.maxRows, 0);
  st.grid[0][2] = { value: 4 };
  st.grid[0][3] = { value: 6 };
  st.grid[0][6] = { value: 5 };
  st.grid[1][1] = { value: 9 };
  const t17Slots = Engine.getLaunchableSlots(st);
  st.aimIndex = t17Slots.findIndex((s) => s.row === 1 && s.col === 2);
  assert.ok(st.aimIndex >= 0, "Target pocket (1,2) must be a launchable slot");
  st.currentBubble = 10;
  sfxLog.length = 0;

  ctrl.onVoiceResult({ text: "shoot", isFinal: true });
  assert.ok(sfxLog.includes("bubble_launch"), "Shot must play bubble_launch");
  assert.ok(sfxLog.includes("bubble_pop_cheer"), "Fact pop must play bubble_pop_cheer");
  assert.ok(sfxLog.includes("bubble_cascade_drop"), "Cascade drop must play bubble_cascade_drop");

  ctrl.unmount();
});

// 18. Deterministic Offline Fact Bubbles Voice Eval Fixtures (scripts/eval-voice.js)
test("18. Offline Fact Bubbles voice-eval fixtures cover left/right/shoot/fire, cooldown bursts, and [unk] noise", () => {
  const evalVoice = require(path.join(ROOT, "scripts/eval-voice.js"));
  assert.strictEqual(typeof evalVoice.evaluateFactBubbleFixtures, "function");
  const summary = evalVoice.evaluateFactBubbleFixtures();
  assert.strictEqual(
    summary.passed,
    true,
    "evaluateFactBubbleFixtures() must pass all cases: " + JSON.stringify(summary.failures)
  );
  assert.ok(summary.totalCases >= 10, "Expected at least 10 Fact Bubbles voice-eval cases");
  assert.strictEqual(summary.failures.length, 0);
  for (const tag of ["left", "right", "shoot", "fire", "cooldown", "noise"]) {
    assert.ok(
      summary.coveredCategories.includes(tag),
      `Fact Bubbles voice eval must cover category: ${tag}`
    );
  }
});

// 19. Issue #85 — Non-Empty Initial Hex Board on Mount & Defensive createGameState({ grid }) Alias
test("19. Fact Bubbles mounts with populated ceiling bubbles and bubble-hit trajectory across all modes and presets", () => {
  const BubbleApp = require(path.join(ROOT, "web-poc/games/fact-bubble-shooter/app.js"));
  const Critters = require(path.join(ROOT, "web-poc/shared/critters.js"));

  function createMockElement(tagName, ownerDoc) {
    const el = {
      tagName: String(tagName || "div").toUpperCase(),
      className: "",
      textContent: "",
      innerHTML: "",
      hidden: false,
      attributes: {},
      children: [],
      ownerDocument: ownerDoc,
      setAttribute(name, value) {
        this.attributes[name] = String(value);
      },
      getAttribute(name) {
        return Object.prototype.hasOwnProperty.call(this.attributes, name)
          ? this.attributes[name]
          : null;
      },
      appendChild(child) {
        this.children.push(child);
        return child;
      },
      addEventListener() {},
      querySelector() {
        return null;
      },
    };
    return el;
  }

  function collectHtml(node) {
    let out = node.innerHTML || "";
    for (const ch of node.children || []) {
      out += collectHtml(ch);
    }
    return out;
  }

  const modes = ["clear", "endless"];
  const presets = ["1-5", "1-8", "1-10", "1-11"];

  for (const mode of modes) {
    for (const rangePreset of presets) {
      const range = Rules.normalizeRange({ preset: rangePreset });
      const mockDoc = {
        createElement(tag) {
          return createMockElement(tag, mockDoc);
        },
      };
      const boardEl = createMockElement("div", mockDoc);
      const ctrl = BubbleApp.createController({
        hexEngine: Engine,
        rulesMod: Rules,
        crittersMod: Critters,
        playSfx: () => {},
      });

      ctrl.mount(boardEl, { mode, rangePreset });
      const st = ctrl.getState();
      assert.ok(st && Array.isArray(st.grid), `State grid must exist for ${mode}/${rangePreset}`);

      const count = Engine.countBubbles(st.grid);
      assert.strictEqual(
        count,
        20,
        `Expected 20 initial ceiling bubbles (7+6+7) for ${mode}/${rangePreset}, got ${count}`
      );

      for (let r = 0; r < 3; r += 1) {
        for (let c = 0; c < st.grid[r].length; c += 1) {
          const cell = st.grid[r][c];
          assert.ok(
            cell && Number.isInteger(cell.value),
            `Row ${r} Col ${c} must be populated for ${mode}/${rangePreset}`
          );
          assert.ok(
            cell.value >= range.minNumber && cell.value <= range.maxNumber,
            `Bubble value ${cell.value} out of range ${rangePreset}`
          );
        }
      }

      const traj = Engine.computeTrajectory(st);
      assert.strictEqual(
        traj.hitType,
        "bubble",
        `Initial trajectory must hit an occupied bubble (not empty ceiling) for ${mode}/${rangePreset}`
      );
      assert.ok(
        traj.landingCell && traj.landingCell.row >= 3,
        `Initial trajectory landing row must be >= 3 (below populated ceiling rows) for ${mode}/${rangePreset}, got ${traj.landingCell && traj.landingCell.row}`
      );

      const renderedHtml = collectHtml(boardEl);
      const renderedCells = renderedHtml.match(/<g class="bubble-cell"/g) || [];
      assert.strictEqual(
        renderedCells.length,
        20,
        `Rendered SVG must contain 20 .bubble-cell elements for ${mode}/${rangePreset}, got ${renderedCells.length}`
      );
      const renderedLabels = renderedHtml.match(/<text class="bubble-label"/g) || [];
      assert.strictEqual(
        renderedLabels.length,
        20,
        `Rendered SVG must contain 20 .bubble-label elements for ${mode}/${rangePreset}, got ${renderedLabels.length}`
      );

      ctrl.unmount();
    }
  }

  // Defensive alias: createGameState({ grid }) must populate identically to createGameState({ initialGrid })
  const sampleGrid = Rules.generateInitialBoard({ minNumber: 1, maxNumber: 10, rows: 3 });
  const viaAlias = Engine.createGameState({ mode: "clear", grid: sampleGrid });
  assert.strictEqual(
    Engine.countBubbles(viaAlias.grid),
    20,
    "hexEngine.createGameState({ grid }) defensive alias must populate all 20 bubbles"
  );
});

// 20. Issue #95 — Partial Voice Debounce/Aliases, Dry-Run Mode Bar, Rotating Cannon & Bubble Flight Animation
test("20. Fact Bubbles partial voice debouncing/aliases, dry-run bar mode check, rotating SVG cannon, and flight animation phase", () => {
  const BubbleApp = require(path.join(ROOT, "web-poc/games/fact-bubble-shooter/app.js"));
  const Critters = require(path.join(ROOT, "web-poc/shared/critters.js"));
  const DirectionalVoice = require(path.join(ROOT, "web-poc/shared/directional-voice.js"));

  // 20a. Phonetic alias support from directional-voice.js
  for (const leftAlias of ["left", "lef", "leff", "laft"]) {
    assert.strictEqual(
      BubbleApp.parseVoiceCommand(leftAlias),
      "left",
      `parseVoiceCommand("${leftAlias}") must map to "left"`
    );
  }
  for (const rightAlias of ["right", "rite", "write", "wright", "ryte", "ryt"]) {
    assert.strictEqual(
      BubbleApp.parseVoiceCommand(rightAlias),
      "right",
      `parseVoiceCommand("${rightAlias}") must map to "right"`
    );
  }

  // 20b. Host app partial-transcript routing and focused grammar when calibration is skipped
  const hostSrc = fs.readFileSync(path.join(ROOT, "web-poc/core/shell/host.js"), "utf8");
  const factPluginSrc = fs.readFileSync(path.join(ROOT, "web-poc/games/fact-bubble-shooter/app.js"), "utf8");
  const partialFnStart = hostSrc.indexOf("function handlePartialRecognizedPayload");
  const partialFnSlice = hostSrc.slice(partialFnStart, partialFnStart + 700);
  assert.ok(
    partialFnSlice.includes("activePlugin.supportsPartialResults") && partialFnSlice.includes("activeController.onVoiceResult(payload)"),
    "handlePartialRecognizedPayload must route partial transcripts to plugins with supportsPartialResults"
  );
  assert.ok(
    hostSrc.includes("plugin.focusedGrammarOnSkipCalib") &&
      hostSrc.includes("skipCalibration") &&
      factPluginSrc.includes("focusedGrammarOnSkipCalib: true") &&
      factPluginSrc.includes("supportsPartialResults: true"),
    "core/shell/host.js and fact-bubble-shooter plugin must keep Fact Bubbles grammar focused when skipCalibration is true"
  );

  // 20c. CSS classes for rotating cannon, recoil puff, and flying bubble (zero inline styles)
  const css = fs.readFileSync(path.join(ROOT, "web-poc/games/fact-bubble-shooter/styles.css"), "utf8");
  for (const selector of [
    ".bubble-cannon-barrel-group",
    ".bubble-cannon-barrel",
    ".bubble-cannon-muzzle",
    ".bubble-cannon-base",
    ".bubble-cannon-puff",
    ".bubble-flying",
  ]) {
    assert.ok(css.includes(selector), `web-poc/games/fact-bubble-shooter/styles.css must define ${selector}`);
  }
  const appSrc = fs.readFileSync(path.join(ROOT, "web-poc/games/fact-bubble-shooter/app.js"), "utf8");
  assert.ok(!/\bstyle\s*=\s*["'`]/i.test(appSrc), "fact-bubble-shooter/app.js must contain zero inline style= attributes");

  // Mock DOM helper
  function createMockElement(tagName, ownerDoc) {
    return {
      tagName: String(tagName || "div").toUpperCase(),
      className: "",
      textContent: "",
      _innerHTML: "",
      get innerHTML() {
        return this._innerHTML;
      },
      set innerHTML(val) {
        this._innerHTML = String(val || "");
        if (!this._innerHTML) this.children = [];
      },
      hidden: false,
      attributes: {},
      children: [],
      ownerDocument: ownerDoc,
      setAttribute(name, value) {
        this.attributes[name] = String(value);
      },
      getAttribute(name) {
        return Object.prototype.hasOwnProperty.call(this.attributes, name)
          ? this.attributes[name]
          : null;
      },
      appendChild(child) {
        this.children.push(child);
        return child;
      },
      addEventListener() {},
      querySelector() {
        return null;
      },
    };
  }

  function collectHtml(node) {
    let out = node.innerHTML || "";
    for (const ch of node.children || []) {
      out += collectHtml(ch);
    }
    return out;
  }

  const mockDoc = {
    createElement(tag) {
      return createMockElement(tag, mockDoc);
    },
  };
  const boardEl = createMockElement("div", mockDoc);
  const dryRunBarEl = createMockElement("div", mockDoc);
  const scheduled = [];

  const ctrl = BubbleApp.createController({
    hexEngine: Engine,
    rulesMod: Rules,
    crittersMod: Critters,
    directionalVoiceMod: DirectionalVoice,
    boardEl,
    dryRunBarEl,
    getRecognizer: () => ({ mode: "dry-run", simulateWord: () => {} }),
    playSfx: () => {},
    setTimeoutFn: (fn, ms) => {
      const id = scheduled.length + 1;
      scheduled.push({ id, fn, ms, cleared: false });
      return id;
    },
    clearTimeoutFn: (id) => {
      const entry = scheduled.find((s) => s.id === id);
      if (entry) entry.cleared = true;
    },
  });

  ctrl.mount(boardEl, { gameId: "fact-bubble-shooter", bubbleOptions: { mode: "clear", rangePreset: "1-10" } });

  // 20d. syncDryRunBar() renders dry-run controls when recognizer.mode === "dry-run"
  assert.strictEqual(dryRunBarEl.hidden, false, 'dryRunBarEl must be visible when recognizer.mode === "dry-run"');
  assert.ok(
    dryRunBarEl.children.some((ch) => ch.getAttribute("data-bubble-sim") === "left") &&
      dryRunBarEl.children.some((ch) => ch.getAttribute("data-bubble-sim") === "right") &&
      dryRunBarEl.children.some((ch) => ch.getAttribute("data-bubble-sim") === "shoot"),
    "dryRunBarEl must render left, right, and shoot simulation buttons"
  );

  // 20e. Partial-transcript debouncing & final dedupe
  const st = ctrl.getState();
  st.aimIndex = 3;
  const p1 = ctrl.onVoiceResult({ text: "lef", isPartial: true, timestampMs: 1000 });
  assert.strictEqual(p1.action, "aim");
  assert.strictEqual(st.aimIndex, 2);

  // Repeated identical partial within debounce window -> ignored
  const p2 = ctrl.onVoiceResult({ text: "lef", isPartial: true, timestampMs: 1120 });
  assert.strictEqual(p2.action, "ignore");
  assert.strictEqual(p2.reason, "debounced");
  assert.strictEqual(st.aimIndex, 2);

  // Matching final result right after partial -> deduped (no double step)
  const f1 = ctrl.onVoiceResult({ text: "left", isFinal: true, timestampMs: 1220 });
  assert.strictEqual(f1.action, "ignore");
  assert.strictEqual(f1.reason, "deduped_final");
  assert.strictEqual(st.aimIndex, 2);

  // New utterance after debounce -> accepted immediately
  const p3 = ctrl.onVoiceResult({ text: "rite", isPartial: true, timestampMs: 1600 });
  assert.strictEqual(p3.action, "aim");
  assert.strictEqual(st.aimIndex, 3);

  // 20f. Rotating SVG cannon markup & monotonic angle progression across all launchable slots
  const starterSlots = Engine.getLaunchableSlots(st);
  assert.strictEqual(starterSlots.length, 6, "3-row starter board must expose 6 distinct Row-3 launchable slots");
  const angles = [];
  for (let idx = 0; idx < starterSlots.length; idx += 1) {
    st.aimIndex = idx;
    ctrl.renderBoard();
    const html = collectHtml(boardEl);
    assert.ok(html.includes('class="bubble-cannon-base"'), "SVG must render .bubble-cannon-base");
    assert.ok(html.includes('class="bubble-cannon-barrel"'), "SVG must render .bubble-cannon-barrel");
    const m = html.match(/class="bubble-cannon-barrel-group"[^>]*data-cannon-angle="(-?\d+(?:\.\d+)?)"[^>]*transform="rotate\((-?\d+(?:\.\d+)?)\s+/);
    assert.ok(m, `Rotating cannon barrel group must expose data-cannon-angle and SVG rotate() transform at aimIndex=${idx}`);
    const deg = Number(m[1]);
    assert.strictEqual(deg, Number(m[2]), "data-cannon-angle must match SVG rotate() angle");
    angles.push(deg);
  }
  assert.ok(angles[0] < 0, `aimIndex=0 should tilt left (< 0 deg), got ${angles[0]}`);
  assert.ok(angles[starterSlots.length - 1] > 0, `Rightmost slot should tilt right (> 0 deg), got ${angles[starterSlots.length - 1]}`);
  for (let i = 1; i < angles.length; i += 1) {
    assert.ok(angles[i] > angles[i - 1], `Cannon angle must increase monotonically across reachable slots (${angles.join(", ")})`);
  }

  // 20g. Visible .bubble-flying flight phase before impact/pop/equation banner resolution
  st.grid = Engine.createEmptyGrid(st.maxRows, 0);
  st.grid[0][2] = { value: 4 };
  st.grid[0][3] = { value: 6 };
  st.grid[0][6] = { value: 5 };
  st.aimIndex = 3;
  st.currentBubble = 10;
  st.nextBubble = 2;
  ctrl.renderBoard();

  const shootRes = ctrl.onVoiceResult({ text: "shoot", isFinal: true, timestampMs: 2500 });
  assert.strictEqual(shootRes.action, "shoot");
  assert.strictEqual(ctrl.isBubbleInFlight(), true, "Controller must enter flight phase on shoot");

  const midFlightHtml = collectHtml(boardEl);
  assert.ok(midFlightHtml.includes('class="bubble-flying"'), "Mid-flight SVG must render .bubble-flying element");
  assert.ok(midFlightHtml.includes('bubble-cannon-puff'), "Mid-flight SVG must render cannon recoil muzzle puff");
  assert.ok(!midFlightHtml.includes("bubble-cell-popping"), "Pop animation must be withheld until bubble impact");
  const midFlightBanner = boardEl.children.find((ch) => ch.className === "bubble-equation-banner");
  assert.ok(midFlightBanner && midFlightBanner.hidden === true, "Equation banner DOM element must stay hidden during flight phase");
  const midFlightCells = midFlightHtml.match(/<g class="bubble-cell"/g) || [];
  assert.strictEqual(midFlightCells.length, 3, "Pre-shot ceiling bubbles (3) must remain intact until impact");

  // Flush impact timer -> flying bubble clears, pop animation & equation banner appear
  const impactTask = scheduled.find((s) => !s.cleared && s.ms === BubbleApp.FLIGHT_ANIM_MS);
  assert.ok(impactTask, "Shoot must schedule a flight impact timer at FLIGHT_ANIM_MS");
  impactTask.fn();
  assert.strictEqual(ctrl.isBubbleInFlight(), false, "Flight phase must end after impact timer");

  const postImpactHtml = collectHtml(boardEl);
  assert.ok(!postImpactHtml.includes('class="bubble-flying"'), ".bubble-flying must be removed on impact");
  assert.ok(postImpactHtml.includes("bubble-cell-popping"), "Pop animation must appear on impact");
  const postImpactBanner = boardEl.children.find((ch) => ch.className === "bubble-equation-banner");
  assert.ok(postImpactBanner && postImpactBanner.hidden === false, "Equation banner DOM element must become visible on impact");

  ctrl.unmount();
});

// 21. Stateless utterance-scoped voice cursor, repeated commands ("left left left"), partial-shoot rejection, and word-confidence gating
test("21. Voice cursor executes repeated commands without cross-utterance bleed, blocks partial shoots, and enforces confidence thresholds", () => {
  const BubbleApp = require(path.join(__dirname, "..", "web-poc", "games", "fact-bubble-shooter", "app.js"));
  const ctrl = BubbleApp.createController({
    hexEngine: Engine,
    rulesMod: Rules,
    playSfx: () => {},
    onRoundWin: () => {},
    onStopCommand: () => {},
  });
  ctrl.mount(null, { gameId: "fact-bubble-shooter", bubbleOptions: { mode: "clear", rangePreset: "1-8" } });
  const st = ctrl.getState();

  // 21a. Multi-command single final "left left left" executes all 3 steps
  st.aimIndex = 3;
  const tripleFinal = ctrl.onVoiceResult({ text: "left left left", isFinal: true, timestampMs: 1000 });
  assert.strictEqual(tripleFinal.action, "aim");
  assert.strictEqual(st.aimIndex, 0, '"left left left" must move aimIndex 3 -> 0');

  // 21b. Incremental growing partials "right" -> "right right" -> "right right right" within <320ms
  const rp1 = ctrl.onVoiceResult({ text: "right", isPartial: true, timestampMs: 1100 });
  assert.strictEqual(rp1.action, "aim");
  assert.strictEqual(st.aimIndex, 1);

  const rp2 = ctrl.onVoiceResult({ text: "right right", isPartial: true, timestampMs: 1150 });
  assert.strictEqual(rp2.action, "aim");
  assert.strictEqual(st.aimIndex, 2, "Second appended token in growing partial must not be blocked by 320ms debounce");

  const rp3 = ctrl.onVoiceResult({ text: "right right right", isPartial: true, timestampMs: 1200 });
  assert.strictEqual(rp3.action, "aim");
  assert.strictEqual(st.aimIndex, 3);

  // Matching final dedupes cleanly and resets utterance cursor
  const rf = ctrl.onVoiceResult({ text: "right right right", isFinal: true, timestampMs: 1250 });
  assert.strictEqual(rf.action, "ignore");
  assert.strictEqual(rf.reason, "deduped_final");
  assert.strictEqual(st.aimIndex, 3);

  // 21c. Immediate next utterance "right" 50ms later is NOT influenced by previous command
  const nextRight = ctrl.onVoiceResult({ text: "right", isFinal: true, timestampMs: 1300 });
  assert.strictEqual(nextRight.action, "aim");
  assert.strictEqual(st.aimIndex, 4, "Immediate subsequent utterance must not be blocked by prior command");

  // 21d. Partial followed by "[unk]" final resets cursor so next identical partial succeeds
  const lp1 = ctrl.onVoiceResult({ text: "left", isPartial: true, timestampMs: 1400 });
  assert.strictEqual(lp1.action, "aim");
  assert.strictEqual(st.aimIndex, 3);

  const unkFinal = ctrl.onVoiceResult({ text: "[unk]", isFinal: true, timestampMs: 1450 });
  assert.strictEqual(unkFinal.action, "ignore");

  const lp2 = ctrl.onVoiceResult({ text: "left", isPartial: true, timestampMs: 1500 });
  assert.strictEqual(lp2.action, "aim");
  assert.strictEqual(st.aimIndex, 2, 'Partial after "[unk]" final must execute cleanly without stale cursor bleed');

  // Clear cursor with empty final
  ctrl.onVoiceResult({ text: "", isFinal: true, timestampMs: 1550 });

  // 21e. Partial "shoot" / "fire" must NEVER trigger a shot
  const shotsBefore = st.shotsFired;
  const partialShoot = ctrl.onVoiceResult({ text: "shoot", isPartial: true, timestampMs: 1600 });
  assert.strictEqual(partialShoot.action, "ignore");
  assert.strictEqual(partialShoot.reason, "partial_shoot_ignored");
  assert.strictEqual(st.shotsFired, shotsBefore, 'Partial "shoot" must never fire');

  const partialFire = ctrl.onVoiceResult({ text: "fire", isPartial: true, timestampMs: 1650 });
  assert.strictEqual(partialFire.action, "ignore");
  assert.strictEqual(partialFire.reason, "partial_shoot_ignored");
  assert.strictEqual(st.shotsFired, shotsBefore, 'Partial "fire" must never fire');

  // 21f. Low-confidence final "shoot" is rejected; high-confidence final "shoot" succeeds
  const lowConfShoot = ctrl.onVoiceResult({
    text: "shoot",
    words: [{ word: "shoot", conf: 0.42 }],
    isFinal: true,
    timestampMs: 1700,
  });
  assert.strictEqual(lowConfShoot.action, "ignore");
  assert.strictEqual(lowConfShoot.reason, "low_confidence");
  assert.strictEqual(st.shotsFired, shotsBefore, "Low-confidence shoot must be rejected");

  const highConfShoot = ctrl.onVoiceResult({
    text: "shoot",
    words: [{ word: "shoot", conf: 0.91 }],
    isFinal: true,
    timestampMs: 1800,
  });
  assert.strictEqual(highConfShoot.action, "shoot");
  assert.strictEqual(st.shotsFired, shotsBefore + 1, "High-confidence final shoot must fire");

  ctrl.unmount();
});

// 22. Frontier-targeted straight-line aiming reaches far-left and far-right slots on populated boards
test("22. Frontier-targeted aiming reaches far-left and far-right playable columns on 3-row and 5-row boards", () => {
  // 3-row full starter board (matches screenshot)
  const st3 = Engine.createGameState({ mode: "clear", currentBubble: 1, nextBubble: 2 });
  for (let r = 0; r < 3; r += 1) {
    for (let c = 0; c < st3.grid[r].length; c += 1) {
      st3.grid[r][c] = { value: 5 };
    }
  }
  const traj3Left = Engine.computeTrajectory(st3, 0);
  const traj3Right = Engine.computeTrajectory(st3, 6);
  assert.strictEqual(traj3Left.hitType, "bubble");
  assert.deepStrictEqual(traj3Left.landingCell, { row: 3, col: 0 }, "aimIndex=0 must reach far-left (3,0)");
  assert.strictEqual(traj3Right.hitType, "bubble");
  assert.deepStrictEqual(traj3Right.landingCell, { row: 3, col: 5 }, "aimIndex=6 must reach far-right (3,5)");
  assert.deepStrictEqual(
    traj3Left.origin,
    Engine.getLauncherOrigin(st3.maxRows),
    "computeTrajectory() must use unified getLauncherOrigin(state.maxRows)"
  );

  // 5-row full board
  const st5 = Engine.createGameState({ mode: "clear", currentBubble: 1, nextBubble: 2 });
  for (let r = 0; r < 5; r += 1) {
    for (let c = 0; c < st5.grid[r].length; c += 1) {
      st5.grid[r][c] = { value: 5 };
    }
  }
  const traj5Left = Engine.computeTrajectory(st5, 0);
  const traj5Right = Engine.computeTrajectory(st5, 6);
  assert.strictEqual(traj5Left.hitType, "bubble");
  assert.deepStrictEqual(traj5Left.landingCell, { row: 5, col: 0 }, "aimIndex=0 must reach far-left (5,0)");
  assert.strictEqual(traj5Right.hitType, "bubble");
  assert.deepStrictEqual(traj5Right.landingCell, { row: 5, col: 5 }, "aimIndex=6 must reach far-right (5,5)");
});

// 23. Dynamic reachable-slot aiming (Repro A & B pockets), zero duplicate steps, post-shot angle preservation, and collinear cannon barrel
test("23. Dynamic reachable-slot aiming reaches open odd-row pockets (Repro A & B), eliminates duplicate steps, and keeps cannon collinear", () => {
  const BubbleApp = require(path.join(ROOT, "web-poc", "games", "fact-bubble-shooter", "app.js"));

  function makeMockEl(tag) {
    const attrs = {};
    let _html = "";
    return {
      tagName: tag.toUpperCase(),
      className: "",
      textContent: "",
      hidden: false,
      get innerHTML() {
        return _html;
      },
      set innerHTML(val) {
        _html = String(val);
        if (_html === "") this.children = [];
      },
      children: [],
      ownerDocument: null,
      setAttribute(k, v) {
        attrs[k] = String(v);
      },
      getAttribute(k) {
        return Object.prototype.hasOwnProperty.call(attrs, k) ? attrs[k] : null;
      },
      appendChild(ch) {
        this.children.push(ch);
        return ch;
      },
      addEventListener() {},
      querySelector() {
        return null;
      },
    };
  }
  const mockDoc = {
    createElement(tag) {
      const el = makeMockEl(tag);
      el.ownerDocument = mockDoc;
      return el;
    },
  };
  function collectHtml(el) {
    let s = el.innerHTML || "";
    for (const ch of el.children || []) {
      s += collectHtml(ch);
    }
    return s;
  }

  // 23a. Repro A: Open Row-1 pocket (1,2) between 7 and 10 must be reachable in monotonic angular order
  const gA = Engine.createEmptyGrid(10, 0);
  [5, 10, 4, 2, 5, 2, 2].forEach((v, c) => {
    gA[0][c] = { value: v };
  });
  [9, 7, null, 10, null, 1].forEach((v, c) => {
    if (v !== null) gA[1][c] = { value: v };
  });
  [4, null, null, null, null, 10, 2].forEach((v, c) => {
    if (v !== null) gA[2][c] = { value: v };
  });
  const stA = Engine.createGameState({
    mode: "clear",
    initialGrid: gA,
    currentBubble: 6,
    nextBubble: 2,
  });
  const slotsA = Engine.getLaunchableSlots(stA);
  for (let i = 1; i < slotsA.length; i += 1) {
    assert.ok(
      slotsA[i].angleRad >= slotsA[i - 1].angleRad - 1e-9,
      "Repro A slots must be sorted strictly left-to-right by launch angle"
    );
  }
  const pocketAIdx = slotsA.findIndex((s) => s.row === 1 && s.col === 2);
  assert.ok(pocketAIdx >= 0, "Repro A must include open Row-1 pocket (1,2)");

  // Step via left/right to reach (1,2) cleanly and fire 6 into (1,2)
  while (stA.aimIndex > pocketAIdx) Engine.stepAim(stA, "left");
  while (stA.aimIndex < pocketAIdx) Engine.stepAim(stA, "right");
  assert.strictEqual(stA.aimIndex, pocketAIdx);
  const trajA = Engine.computeTrajectory(stA);
  assert.deepStrictEqual(trajA.landingCell, { row: 1, col: 2 });
  const fireA = Engine.fireBubble(stA, { spawnNext: () => 3 });
  assert.strictEqual(fireA.ok, true);
  assert.deepStrictEqual(fireA.placedCell, { row: 1, col: 2, value: 6 });
  const slotsAAfter = Engine.getLaunchableSlots(stA);
  assert.ok(
    stA.aimIndex >= 0 && stA.aimIndex < slotsAAfter.length,
    "Post-shot aimIndex must remain valid within recomputed reachable slots"
  );

  // 23b. Repro B: Open Row-3 pocket (3,4) between 6 and 7 must be reachable; blocked (0,1) behind 9 must be excluded
  const gB = Engine.createEmptyGrid(10, 0);
  [5, null, null, null, 5, 2, 2].forEach((v, c) => {
    if (v !== null) gB[0][c] = { value: v };
  });
  [9, null, null, 10, null, 1].forEach((v, c) => {
    if (v !== null) gB[1][c] = { value: v };
  });
  [null, null, null, null, 6, 10, 2].forEach((v, c) => {
    if (v !== null) gB[2][c] = { value: v };
  });
  [null, null, null, null, null, 7].forEach((v, c) => {
    if (v !== null) gB[3][c] = { value: v };
  });
  const stB = Engine.createGameState({
    mode: "clear",
    initialGrid: gB,
    currentBubble: 5,
    nextBubble: 2,
  });
  const slotsB = Engine.getLaunchableSlots(stB);
  const pocketBIdx = slotsB.findIndex((s) => s.row === 3 && s.col === 4);
  assert.ok(pocketBIdx >= 0, "Repro B must include open Row-3 pocket (3,4)");
  assert.strictEqual(
    slotsB.some((s) => s.row === 0 && s.col === 1),
    false,
    "Repro B must exclude blocked ceiling cell (0,1) behind bubble 9 at (1,0)"
  );
  stB.aimIndex = pocketBIdx;
  const fireB = Engine.fireBubble(stB, { spawnNext: () => 1 });
  assert.strictEqual(fireB.ok, true);
  assert.deepStrictEqual(fireB.placedCell, { row: 3, col: 4, value: 5 });

  // 23c. Game-start alignment, zero duplicate steps, and 100% collinear cannon barrel across all aim indices
  const boardEl = makeMockEl("div");
  boardEl.ownerDocument = mockDoc;
  const ctrl = BubbleApp.createController({
    hexEngine: Engine,
    rulesMod: Rules,
    playSfx: () => {},
    onRoundWin: () => {},
    onStopCommand: () => {},
  });
  ctrl.mount(boardEl, { gameId: "fact-bubble-shooter", bubbleOptions: { mode: "clear", rangePreset: "1-10" } });
  const stStart = ctrl.getState();
  const startSlots = Engine.getLaunchableSlots(stStart);
  assert.strictEqual(startSlots.length, 6, "3-row starter board must have exactly 6 launchable slots");
  assert.strictEqual(stStart.aimIndex, 2, "Symmetric 3-row starter board must default to left-center slot (3,2) at index 2");
  const initialTraj = Engine.computeTrajectory(stStart);
  assert.deepStrictEqual(initialTraj.landingCell, { row: 3, col: 2 });

  const seenCells = new Set();
  const origin = Engine.getLauncherOrigin(stStart.maxRows);
  for (let idx = 0; idx < startSlots.length; idx += 1) {
    stStart.aimIndex = idx;
    const traj = Engine.computeTrajectory(stStart);
    const cellKey = `${traj.landingCell.row},${traj.landingCell.col}`;
    assert.strictEqual(seenCells.has(cellKey), false, `Duplicate landing cell ${cellKey} at aimIndex=${idx}`);
    seenCells.add(cellKey);

    ctrl.renderBoard();
    const html = collectHtml(boardEl);
    const m = html.match(/class="bubble-cannon-barrel-group"[^>]*data-cannon-angle="(-?\d+(?:\.\d+)?)"/);
    assert.ok(m, `Missing data-cannon-angle at aimIndex=${idx}`);
    const cannonDeg = Number(m[1]);
    const expectedDeg =
      (Math.atan2(
        traj.landingCenter.x - origin.x,
        -(traj.landingCenter.y - origin.y)
      ) *
        180) /
      Math.PI;
    assert.ok(
      Math.abs(cannonDeg - expectedDeg) <= 0.2,
      `Cannon angle ${cannonDeg} must match landingCenter angle ${expectedDeg.toFixed(2)} within 0.2 deg`
    );
  }

  // Also verify collinearity on Repro B mid-game board (where fixed ceiling target previously diverged by >6 deg)
  stStart.grid = gB;
  const midSlots = Engine.getLaunchableSlots(stStart);
  for (let idx = 0; idx < midSlots.length; idx += 1) {
    stStart.aimIndex = idx;
    const traj = Engine.computeTrajectory(stStart);
    ctrl.renderBoard();
    const html = collectHtml(boardEl);
    const m = html.match(/class="bubble-cannon-barrel-group"[^>]*data-cannon-angle="(-?\d+(?:\.\d+)?)"/);
    assert.ok(m, `Missing data-cannon-angle on Repro B at aimIndex=${idx}`);
    const cannonDeg = Number(m[1]);
    const expectedDeg =
      (Math.atan2(
        traj.landingCenter.x - origin.x,
        -(traj.landingCenter.y - origin.y)
      ) *
        180) /
      Math.PI;
    assert.ok(
      Math.abs(cannonDeg - expectedDeg) <= 0.2,
      `Repro B cannon angle ${cannonDeg} must match landingCenter angle ${expectedDeg.toFixed(2)} within 0.2 deg`
    );
  }

  ctrl.unmount();
});
