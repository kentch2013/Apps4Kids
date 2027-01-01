"use strict";

const assert = require("assert");
const path = require("path");

const Engine = require(path.resolve(__dirname, "../web-poc/games/veggie-squad/engine.js"));

let passed = 0;

function test(name, fn) {
  try {
    fn();
    passed++;
    console.log("PASS: " + name);
  } catch (err) {
    console.error("FAIL: " + name);
    console.error(err && err.stack ? err.stack : err);
    process.exitCode = 1;
  }
}

function assertRowInvariants(row, squadCount, tierConfig, ctx) {
  assert.ok(Array.isArray(row) && row.length >= tierConfig.minGates && row.length <= tierConfig.maxGates,
    ctx + ": row length out of bounds (" + (row ? row.length : 0) + ")");
  const operands = new Set();
  for (let i = 0; i < row.length; i++) {
    const g = row[i];
    assert.ok(tierConfig.ops.includes(g.op), ctx + ": disallowed op " + g.op);
    assert.strictEqual(operands.has(g.operand), false, ctx + ": duplicate numeric operand " + g.operand);
    operands.add(g.operand);

    if (g.op === "/") {
      assert.strictEqual(squadCount % g.operand, 0, ctx + ": non-integer division " + squadCount + " / " + g.operand);
      assert.ok(squadCount / g.operand >= 2, ctx + ": division result < 2");
      assert.ok(tierConfig.mulDivFactors.includes(g.operand), ctx + ": division factor outside tier");
    }
    if (g.op === "*") {
      assert.ok(tierConfig.mulDivFactors.includes(g.operand), ctx + ": multiplication factor outside tier");
      assert.ok(squadCount * g.operand <= tierConfig.maxSquad, ctx + ": multiplication exceeds ceiling");
    }
    if (g.op === "-") {
      assert.ok(squadCount - g.operand >= 2, ctx + ": subtraction drops below 2");
    }
    if (g.op === "+") {
      assert.ok(squadCount + g.operand <= tierConfig.maxSquad, ctx + ": addition exceeds ceiling");
    }
    const out = Engine.applyGate(squadCount, g);
    assert.ok(Number.isInteger(out) && out >= 2 && out <= tierConfig.maxSquad,
      ctx + ": gate output invalid (" + out + ")");
  }
}

test("1. 4-tier curriculum ladder configs match Ages 5-9 specification", () => {
  const t1 = Engine.getTierConfig(1);
  assert.deepStrictEqual(t1.ops, ["+", "-"]);
  assert.strictEqual(t1.minGates, 3);
  assert.strictEqual(t1.maxGates, 3);
  assert.strictEqual(t1.minSteps, 2);
  assert.strictEqual(t1.maxSteps, 2);
  assert.strictEqual(t1.maxSquad, 20);
  assert.strictEqual(t1.minTargets, 2);
  assert.strictEqual(t1.maxTargets, 2);

  const t2 = Engine.getTierConfig(2);
  assert.deepStrictEqual(t2.ops, ["+", "-", "*", "/"]);
  assert.deepStrictEqual(t2.mulDivFactors, [2]);
  assert.strictEqual(t2.minGates, 3);
  assert.strictEqual(t2.maxGates, 3);
  assert.strictEqual(t2.minSteps, 2);
  assert.strictEqual(t2.maxSteps, 2);
  assert.strictEqual(t2.maxSquad, 40);

  const t3 = Engine.getTierConfig(3);
  assert.deepStrictEqual(t3.mulDivFactors, [2, 3, 4, 5]);
  assert.strictEqual(t3.minGates, 3);
  assert.strictEqual(t3.maxGates, 3);
  assert.strictEqual(t3.minSteps, 3);
  assert.strictEqual(t3.maxSteps, 3);
  assert.strictEqual(t3.maxSquad, 60);
  assert.strictEqual(t3.minTargets, 2);
  assert.strictEqual(t3.maxTargets, 3);

  const t4 = Engine.getTierConfig(4);
  assert.deepStrictEqual(t4.mulDivFactors, [2, 3, 4, 5, 6, 7, 8, 9, 10]);
  assert.strictEqual(t4.minGates, 4);
  assert.strictEqual(t4.maxGates, 4);
  assert.strictEqual(t4.minSteps, 3);
  assert.strictEqual(t4.maxSteps, 4);
  assert.strictEqual(t4.maxSquad, 100);
  assert.strictEqual(t4.minTargets, 2);
  assert.strictEqual(t4.maxTargets, 3);
});

test("2. Deterministic seeded round creation produces identical states", () => {
  const s1 = Engine.createGameState({ tier: 3, seed: 20261215 });
  const s2 = Engine.createGameState({ tier: 3, seed: 20261215 });
  assert.strictEqual(s1.startSquad, s2.startSquad);
  assert.deepStrictEqual(s1.targets, s2.targets);
  assert.deepStrictEqual(s1.activeRow, s2.activeRow);
  assert.deepStrictEqual(s1.previewRow, s2.previewRow);
  assert.strictEqual(s1.lives, 3);
  assert.strictEqual(s1.waveDurationMs, 10000);
  assert.strictEqual(s1.status, "playing");
});

test("3. On-track selection promotes previewRow unchanged (rerolled: false) and reaches won", () => {
  for (let tier = 2; tier <= 4; tier++) {
    const state = Engine.createGameState({ tier: tier, seed: 1000 + tier });
    assert.ok(Array.isArray(state.previewRow) && state.previewRow.length > 0, "Multi-step tier must expose previewRow");
    const expectedPreviewLabels = state.previewRow.map((g) => g.label);
    const optIdx = state.activeRow.findIndex((g) => g.isOptimal);
    assert.ok(optIdx >= 0, "activeRow must contain an optimal gate");

    const ev = Engine.selectGate(state, optIdx);
    assert.strictEqual(ev.ok, true);
    assert.strictEqual(ev.rerolled, false, "On-track move must promote previewRow unchanged");
    assert.deepStrictEqual(
      state.activeRow.map((g) => g.label),
      expectedPreviewLabels,
      "Promoted activeRow labels must match previewRow"
    );

    // Finish remaining waves via optimal gates
    while (state.status === "playing") {
      const nextOpt = state.activeRow.findIndex((g) => g.isOptimal);
      assert.ok(nextOpt >= 0, "Every wave must contain an optimal gate");
      Engine.selectGate(state, nextOpt);
    }
    assert.strictEqual(state.status, "won", "Optimal path must win on tier " + tier);
    assert.ok(state.targets.includes(state.squadCount), "Final squad must match one of targets");
  }
});

test("4. Forced detour breaking previewRow factorability triggers dynamic re-pathing (rerolled: true)", () => {
  // Craft a controlled state where previewRow contains / 3 and player detours to a non-multiple of 3
  const state = Engine.createGameState({ tier: 3, seed: 42 });
  state.squadCount = 12;
  state.waveIndex = 0;
  state.totalSteps = 3;
  state.targets = [10, 20];
  state.activeRow = [
    { op: "+", symbol: "+", operand: 6, label: "+ 6", isOptimal: true },  // 18 (divisible by 3)
    { op: "+", symbol: "+", operand: 1, label: "+ 1", isOptimal: false }, // 13 (NOT divisible by 3)
    { op: "-", symbol: "-", operand: 2, label: "- 2", isOptimal: false },
  ];
  state.previewRow = [
    { op: "/", symbol: "\u00f7", operand: 3, label: "\u00f7 3", isOptimal: true },
    { op: "+", symbol: "+", operand: 2, label: "+ 2", isOptimal: false },
    { op: "-", symbol: "-", operand: 4, label: "- 4", isOptimal: false },
  ];

  const ev = Engine.selectGate(state, 1); // detour: 12 + 1 = 13
  assert.strictEqual(ev.ok, true);
  assert.strictEqual(ev.nextSquad, 13);
  assert.strictEqual(ev.rerolled, true, "Unfactorable previewRow after detour must trigger rerolled: true");
  assert.strictEqual(ev.waveDurationMs, 12000, "Detour must extend wave timer by +2000ms");
  assertRowInvariants(state.activeRow, state.squadCount, state.tierConfig, "post-detour reroll");

  // Complete the rest of the round optimally and confirm target is still reachable
  while (state.status === "playing") {
    const idx = state.activeRow.findIndex((g) => g.isOptimal);
    assert.ok(idx >= 0);
    Engine.selectGate(state, idx);
  }
  assert.strictEqual(state.status, "won");
  assert.ok(state.targets.includes(state.squadCount));
});

test("5. 3-lives timeout state machine decrements 3 -> 2 -> 1 -> 0, applies random gate, and loses at 0", () => {
  const state = Engine.createGameState({ tier: 4, seed: 777 });
  // Ensure 4 steps so 3 consecutive timeouts deplete lives before final wave ends
  state.totalSteps = 4;

  const t1 = Engine.handleWaveTimeout(state);
  assert.strictEqual(t1.ok, true);
  assert.strictEqual(t1.type, "timeoutLifeLost");
  assert.strictEqual(t1.reason, "no_command");
  assert.strictEqual(t1.livesRemaining, 2);
  assert.strictEqual(state.lives, 2);
  assert.strictEqual(state.waveDurationMs, 12000);
  assert.strictEqual(state.status, "playing");
  assert.strictEqual(state.waveIndex, 1);

  const t2 = Engine.handleWaveTimeout(state);
  assert.strictEqual(t2.ok, true);
  assert.strictEqual(t2.type, "timeoutLifeLost");
  assert.strictEqual(t2.livesRemaining, 1);
  assert.strictEqual(state.lives, 1);
  assert.strictEqual(state.waveDurationMs, 14000);
  assert.strictEqual(state.status, "playing");
  assert.strictEqual(state.waveIndex, 2);

  const t3 = Engine.handleWaveTimeout(state);
  assert.strictEqual(t3.ok, true);
  assert.strictEqual(t3.type, "timeoutLifeLost");
  assert.strictEqual(t3.livesRemaining, 0);
  assert.strictEqual(state.lives, 0);
  assert.strictEqual(state.waveDurationMs, 16000);
  assert.strictEqual(state.status, "lost");
  assert.deepStrictEqual(state.activeRow, []);
  assert.strictEqual(state.previewRow, null);

  // Subsequent actions after loss are rejected cleanly
  const afterLoss = Engine.handleWaveTimeout(state);
  assert.strictEqual(afterLoss.ok, false);
  assert.strictEqual(afterLoss.reason, "not_playing");
});

test("6. Adaptive timer expands to 16000ms cap, recovers toward 10000ms (12000ms Tier 1), and reaches 8000ms floor on Tier 4 streaks", () => {
  // 6a. Cap at 16000ms after repeated timeouts/detours
  const sCap = Engine.createGameState({ tier: 3, seed: 55 });
  sCap.lives = 10;
  sCap.totalSteps = 10;
  for (let i = 0; i < 5; i++) {
    Engine.handleWaveTimeout(sCap);
  }
  assert.strictEqual(sCap.waveDurationMs, 16000, "Adaptive timer must cap at 16000ms");

  // 6b. Recovery toward 10000ms on consecutive optimal picks (Tiers 2-3 stop at 10000ms)
  const sRec = Engine.createGameState({ tier: 3, seed: 88 });
  sRec.waveDurationMs = 14000;
  sRec.totalSteps = 8;
  for (let i = 0; i < 6 && sRec.status === "playing"; i++) {
    const idx = sRec.activeRow.findIndex((g) => g.isOptimal);
    Engine.selectGate(sRec, idx);
  }
  assert.strictEqual(sRec.waveDurationMs, 10000, "Tier 3 recovery must settle at 10000ms baseline");

  // 6c. Tier 4 consecutive optimal streak steps down to 8000ms floor
  const sT4 = Engine.createGameState({ tier: 4, seed: 99 });
  sT4.totalSteps = 7;
  const durations = [];
  for (let i = 0; i < 6 && sT4.status === "playing"; i++) {
    const idx = sT4.activeRow.findIndex((g) => g.isOptimal);
    Engine.selectGate(sT4, idx);
    durations.push(sT4.waveDurationMs);
  }
  assert.ok(durations.every((d) => d >= 8000 && d <= 16000), "All durations must stay in [8000, 16000]");
  assert.strictEqual(durations[durations.length - 1], 8000, "Tier 4 streak must reach 8000ms floor");
});

test("7. 1,000-round fuzz suite across all 4 tiers (4,000 total rounds): factorability, unique operands, detours, timeouts, and 100% reachability", () => {
  const ROUNDS_PER_TIER = 1000;
  for (let tier = 1; tier <= 4; tier++) {
    for (let r = 0; r < ROUNDS_PER_TIER; r++) {
      const seed = tier * 100000 + r + 1;
      const state = Engine.createGameState({ tier: tier, seed: seed });
      const tc = state.tierConfig;
      const ctx = "T" + tier + "#R" + r;

      assert.ok(state.totalSteps >= tc.minSteps && state.totalSteps <= tc.maxSteps, ctx + ": steps out of range");
      assert.ok(state.targets.length >= tc.minTargets && state.targets.length <= tc.maxTargets, ctx + ": targets out of range");
      assert.strictEqual(new Set(state.targets).size, state.targets.length, ctx + ": duplicate targets");

      // Play through round:
      // - On r % 3 === 0: pure optimal play -> must win
      // - On r % 3 === 1: force a non-optimal detour on wave 0 (if multi-step), then optimal -> must win
      // - On r % 3 === 2: trigger a timeout on wave 0 (if multi-step), then optimal -> must win (with 2 lives left)
      const mode = r % 3;
      let step = 0;
      while (state.status === "playing") {
        assertRowInvariants(state.activeRow, state.squadCount, tc, ctx + " wave " + step);
        if (state.waveIndex < state.totalSteps - 1) {
          assert.ok(Array.isArray(state.previewRow) && state.previewRow.length >= tc.minGates, ctx + ": missing previewRow");
        } else {
          assert.strictEqual(state.previewRow, null, ctx + ": final wave previewRow must be null");
        }

        if (step === 0 && state.totalSteps > 1 && mode === 1) {
          // Forced detour
          const detourIdx = state.activeRow.findIndex((g) => !g.isOptimal);
          const pickIdx = detourIdx >= 0 ? detourIdx : 0;
          const ev = Engine.selectGate(state, pickIdx);
          assert.strictEqual(ev.ok, true, ctx + ": detour failed");
        } else if (step === 0 && state.totalSteps > 1 && mode === 2) {
          // Forced timeout
          const ev = Engine.handleWaveTimeout(state);
          assert.strictEqual(ev.ok, true, ctx + ": timeout failed");
          assert.strictEqual(ev.type, "timeoutLifeLost");
          assert.strictEqual(state.lives, 2);
        } else {
          const optIdx = state.activeRow.findIndex((g) => g.isOptimal);
          assert.ok(optIdx >= 0, ctx + " wave " + step + ": no optimal gate available!");
          const ev = Engine.selectGate(state, optIdx);
          assert.strictEqual(ev.ok, true, ctx + ": optimal select failed");
        }

        assert.ok(
          state.waveDurationMs >= 8000 && state.waveDurationMs <= 16000,
          ctx + ": waveDurationMs out of bounds (" + state.waveDurationMs + ")"
        );
        step++;
      }

      assert.strictEqual(state.status, "won", ctx + " (mode=" + mode + "): target path was not reachable!");
      assert.ok(state.targets.includes(state.squadCount), ctx + ": final squad not in targets");
    }
  }
});

const fs = require("fs");
const VeggieApp = require(path.resolve(__dirname, "../web-poc/games/veggie-squad/app.js"));
const ArithmeticVoice = require(path.resolve(__dirname, "../web-poc/shared/arithmetic-voice.js"));

function createMockDom() {
  const drawCalls = [];
  function makeCanvasCtx() {
    return {
      clearRect: function () { drawCalls.push(["clearRect"]); },
      fillRect: function () { drawCalls.push(["fillRect"]); },
      strokeRect: function () { drawCalls.push(["strokeRect"]); },
      beginPath: function () {},
      closePath: function () {},
      moveTo: function () {},
      lineTo: function () {},
      arc: function () { drawCalls.push(["arc"]); },
      fill: function () {},
      stroke: function () {},
      save: function () {},
      restore: function () {},
      rect: function () { drawCalls.push(["rect"]); },
      clip: function () { drawCalls.push(["clip"]); },
      quadraticCurveTo: function () {},
      setLineDash: function (d) { drawCalls.push(["setLineDash", d]); },
      drawImage: function () { drawCalls.push(["drawImage"]); },
      strokeText: function (txt) { drawCalls.push(["strokeText", String(txt)]); },
      fillText: function (txt) { drawCalls.push(["fillText", String(txt)]); },
    };
  }
  function makeElement(tag) {
    const el = {
      tagName: String(tag || "div").toUpperCase(),
      className: "",
      textContent: "",
      hidden: false,
      width: 0,
      height: 0,
      max: 0,
      value: 0,
      attrs: {},
      children: [],
      listeners: {},
      setAttribute: function (k, v) { this.attrs[k] = String(v); },
      getAttribute: function (k) { return Object.prototype.hasOwnProperty.call(this.attrs, k) ? this.attrs[k] : null; },
      appendChild: function (child) { this.children.push(child); return child; },
      addEventListener: function (ev, fn) { this.listeners[ev] = fn; },
      getContext: function (kind) { return this.tagName === "CANVAS" && kind === "2d" ? makeCanvasCtx() : null; },
      ownerDocument: null,
    };
    Object.defineProperty(el, "innerHTML", {
      get: function () { return ""; },
      set: function (val) { if (val === "") this.children = []; },
    });
    return el;
  }
  const doc = {
    createElement: function (tag) {
      const node = makeElement(tag);
      node.ownerDocument = doc;
      return node;
    },
  };
  const boardEl = doc.createElement("div");
  const dryRunBarEl = doc.createElement("div");
  function walk(node, acc) {
    acc.push(node);
    for (let i = 0; i < node.children.length; i++) walk(node.children[i], acc);
    return acc;
  }
  return { doc, boardEl, dryRunBarEl, drawCalls, walk };
}

test("8. Canvas controller renders strictly voice-only DOM (zero clickable gate buttons, zero inline style= attributes)", () => {
  assert.strictEqual(VeggieApp.plugin.id, "veggie-squad");
  assert.strictEqual(VeggieApp.plugin.boardId, "veggieBoard");
  assert.strictEqual(VeggieApp.plugin.inputMode, "voice_only");

  const { boardEl, dryRunBarEl, drawCalls, walk } = createMockDom();
  const ctrl = VeggieApp.createController({
    engineMod: Engine,
    voiceMod: ArithmeticVoice,
    boardEl: boardEl,
    dryRunBarEl: dryRunBarEl,
  });

  const wrapped = ctrl.createEngineForSession([], { tier: 2 }, { seed: 20261216 });
  assert.ok(wrapped.getGrammar().includes("[unk]"), "Session grammar must include [unk]");
  assert.ok(wrapped.getActiveWaveGrammar().length >= 2, "Active wave grammar must expose current wave phrases");

  ctrl.startRound(1000);

  const allNodes = walk(boardEl, []);
  const buttons = allNodes.filter((n) => n.tagName === "BUTTON");
  assert.strictEqual(buttons.length, 0, "Gameplay board must contain ZERO clickable lane/gate buttons");
  const canvases = allNodes.filter((n) => n.tagName === "CANVAS");
  assert.strictEqual(canvases.length, 1, "Gameplay board must render a 2D Canvas");
  const styledNodes = allNodes.filter((n) => n.getAttribute("style") !== null);
  assert.strictEqual(styledNodes.length, 0, "Gameplay DOM must contain zero inline style= attributes");

  const st = ctrl.getState();
  const drawnTexts = drawCalls.filter((c) => c[0] === "fillText").map((c) => c[1]);
  assert.ok(drawnTexts.includes(String(st.squadCount)), "Canvas must render squad count badge");
  for (const t of st.targets) {
    assert.ok(drawnTexts.includes(String(t)), "Canvas must render Zombie Boss target shield " + t);
  }
  for (const g of st.activeRow) {
    assert.ok(drawnTexts.includes(g.label), "Canvas must render active gate label " + g.label);
  }

  // Static CSP hygiene on app.js & styles.css
  const appSrc = fs.readFileSync(path.resolve(__dirname, "../web-poc/games/veggie-squad/app.js"), "utf8");
  const cssSrc = fs.readFileSync(path.resolve(__dirname, "../web-poc/games/veggie-squad/styles.css"), "utf8");
  assert.strictEqual(/\bstyle\s*=\s*["']/.test(appSrc), false, "app.js must contain zero inline style= attributes");
  assert.strictEqual(/<style\b/i.test(appSrc), false, "app.js must contain zero <style> tags");
  assert.strictEqual(/https?:\/\//i.test(appSrc), false, "app.js must contain zero external URLs");
  assert.strictEqual(/https?:\/\//i.test(cssSrc), false, "styles.css must contain zero external URLs");
  assert.strictEqual(/@import\b/i.test(cssSrc), false, "styles.css must not use @import");
});

test("9. Voice command drives autoshoot, gate pop, equation popup, and preview shimmer on rerolled: true", () => {
  const sfxLog = [];
  const { boardEl } = createMockDom();
  const ctrl = VeggieApp.createController({
    engineMod: Engine,
    voiceMod: ArithmeticVoice,
    boardEl: boardEl,
    playSfx: (k) => sfxLog.push(k),
    shimmerDurationMs: 700,
    equationPopupMs: 1400,
  });

  ctrl.createEngineForSession([], { tier: 3 }, { seed: 42 });
  const st = ctrl.getState();
  st.squadCount = 12;
  st.waveIndex = 0;
  st.totalSteps = 3;
  st.targets = [10, 20];
  st.activeRow = [
    { op: "+", symbol: "+", operand: 6, label: "+ 6", isOptimal: true },
    { op: "+", symbol: "+", operand: 1, label: "+ 1", isOptimal: false },
    { op: "-", symbol: "-", operand: 2, label: "- 2", isOptimal: false },
  ];
  st.previewRow = [
    { op: "/", symbol: "\u00f7", operand: 3, label: "\u00f7 3", isOptimal: true },
    { op: "+", symbol: "+", operand: 2, label: "+ 2", isOptimal: false },
    { op: "-", symbol: "-", operand: 4, label: "- 4", isOptimal: false },
  ];

  ctrl.startRound(1000);
  // Advance 500ms BEFORE any voice command: zero projectiles must spawn
  ctrl.handleTick(1250);
  ctrl.handleTick(1500);
  assert.strictEqual(ctrl.getVisualState(1500).answeredLaneIndex, -1, "No lane targeted before speech");
  assert.strictEqual(ctrl.getVisualState(1500).projectileCount, 0, "Zero projectiles may spawn before verbalization");
  assert.strictEqual(sfxLog.includes("veggie_launch"), false, "veggie_launch must not fire before verbalization");

  // Spoken detour command ("plus won" homophone -> + 1) targets lane 1 and starts 5-shot volley
  const res = ctrl.onVoiceResult({ text: "plus won", timestampMs: 1550 });
  assert.ok(res && res.matched, "Homophone spoken command must match active gate");
  assert.strictEqual(ctrl.getVisualState(1550).answeredLaneIndex, 1, "Spoken gate must set answeredLaneIndex");

  let clock = 1550;
  for (let i = 0; i < 30 && ctrl.getState().squadCount === 12; i++) {
    clock += 100;
    ctrl.handleTick(clock);
  }

  const vis = ctrl.getVisualState(clock);
  assert.ok(sfxLog.includes("veggie_launch"), "Verbalized autoshoot must trigger veggie_launch SFX");
  assert.strictEqual(vis.squadCount, 13);
  assert.strictEqual(vis.equationText, "12 + 1 = 13");
  assert.strictEqual(vis.inRoundBreakDelay, true, "Gate break must enter 1.5s post-break delay");
  assert.strictEqual(vis.answeredLaneIndex, -1, "Gate break must reset answeredLaneIndex to -1");
  assert.strictEqual(vis.shimmerActive, true, "Rerolled previewRow must activate shimmer animation");
  assert.strictEqual(vis.isSlowMo, true, "Detour must engage adaptive slow-mo");
  assert.ok(sfxLog.includes("veggie_gate_pop"), "Gate blast must play veggie_gate_pop SFX");
  assert.ok(sfxLog.includes("veggie_preview_shimmer"), "Preview reroll must play veggie_preview_shimmer SFX");
});

test("10. Timeout sequence triggers life-loss animation, decrements lives 3 -> 2 -> 1 -> 0, and triggers Try Again", () => {
  const sfxLog = [];
  const endCalls = [];
  const { boardEl } = createMockDom();
  const ctrl = VeggieApp.createController({
    engineMod: Engine,
    voiceMod: ArithmeticVoice,
    boardEl: boardEl,
    playSfx: (k) => sfxLog.push(k),
    onRoundWin: (filled, total, sfx, summary) => endCalls.push({ filled, total, sfx, summary }),
    lifeLossAnimMs: 500,
  });

  ctrl.createEngineForSession([], { tier: 4 }, { seed: 777 });
  ctrl.getState().totalSteps = 4;
  ctrl.startRound(1000);

  let clock = 1000;
  function advanceMs(ms) {
    const step = 500;
    let rem = ms;
    while (rem > 0) {
      const chunk = Math.min(step, rem);
      clock += chunk;
      ctrl.handleTick(clock);
      rem -= chunk;
    }
  }

  // Timeout 1 (10000ms): 3 -> 2
  advanceMs(10000);
  assert.strictEqual(ctrl.getState().lives, 2, "First timeout must decrement lives to 2");
  assert.strictEqual(ctrl.getVisualState(clock).inLifeLossAnim, true, "Timeout must enter life-loss animation");
  assert.strictEqual(ctrl.getVisualState(clock).isFading, true, "isFading alias must stay true during life-loss anim");
  assert.ok(sfxLog.includes("veggie_life_fade"), "Timeout must play veggie_life_fade SFX");

  // Reform squad after 500ms life-loss anim
  advanceMs(500);
  assert.strictEqual(ctrl.getVisualState(clock).inLifeLossAnim, false, "Squad must reform after animation completes");

  // Timeout 2 (12000ms slow-mo): 2 -> 1
  advanceMs(12000);
  assert.strictEqual(ctrl.getState().lives, 1, "Second timeout must decrement lives to 1");
  advanceMs(500);

  // Timeout 3 (14000ms slow-mo): 1 -> 0 -> lost
  advanceMs(14000);
  assert.strictEqual(ctrl.getState().lives, 0, "Third timeout must decrement lives to 0");
  assert.strictEqual(ctrl.getState().status, "lost", "0 lives must transition state to lost");
  assert.strictEqual(endCalls.length, 0, "Try Again screen waits for life-loss animation completion");

  advanceMs(500);
  assert.strictEqual(endCalls.length, 1, "Try Again callback must fire after final life-loss animation completes");
  assert.strictEqual(endCalls[0].filled, 0);
  assert.strictEqual(endCalls[0].summary.status, "lost");
  assert.ok(endCalls[0].summary.headline.includes("Nice Try"), "Defeat summary must use kid-friendly Try Again copy");
});

test("11. Victory barrage pops matching Zombie Boss shield and celebrates win", () => {
  const sfxLog = [];
  const endCalls = [];
  const { boardEl } = createMockDom();
  const ctrl = VeggieApp.createController({
    engineMod: Engine,
    voiceMod: ArithmeticVoice,
    boardEl: boardEl,
    playSfx: (k) => sfxLog.push(k),
    onRoundWin: (filled, total, sfx, summary) => endCalls.push({ filled, total, sfx, summary }),
    victoryBarrageMs: 600,
    roundBreakDelayMs: 300,
  });

  ctrl.createEngineForSession([], { tier: 1 }, { seed: 1001 });
  ctrl.startRound(1000);

  let ts = 1100;
  let safety = 0;
  while (ctrl.getState().status === "playing" && safety < 25) {
    safety += 1;
    const optGate = ctrl.getState().activeRow.find((g) => g.isOptimal);
    const spoken = ArithmeticVoice.buildArithmeticGrammar([optGate], { includeUnk: false })[0];
    const res = ctrl.onVoiceResult({ text: spoken, timestampMs: ts });
    assert.ok(res && res.matched, "Optimal spoken command must match: " + spoken);
    const prevWave = ctrl.getState().waveIndex;
    const prevBosses = ctrl.getState().bossesDefeated;
    for (
      let i = 0;
      i < 30 &&
      ctrl.getState().status === "playing" &&
      ctrl.getState().waveIndex === prevWave &&
      ctrl.getState().bossesDefeated === prevBosses;
      i++
    ) {
      ts += 100;
      ctrl.handleTick(ts);
    }
    if (ctrl.getState().status === "playing") {
      if (ctrl.getVisualState(ts).victoryBarrage) {
        ts += 650;
        ctrl.handleTick(ts);
      } else {
        ts += 350;
        ctrl.handleTick(ts);
      }
    }
  }

  assert.strictEqual(ctrl.getState().status, "won");
  assert.strictEqual(ctrl.getState().bossesDefeated, 3, "Must defeat 3 bosses to win");
  assert.strictEqual(ctrl.getVisualState(ts).victoryBarrage, true, "Victory must trigger full-squad veggie barrage");
  assert.ok(sfxLog.includes("veggie_victory"), "Victory must play veggie_victory SFX");
  assert.ok(ctrl.getVisualState(ts).projectileCount >= 6, "Victory barrage must spawn multi-veggie volley");

  ctrl.handleTick(ts + 700);
  assert.strictEqual(endCalls.length, 1, "Victory summary callback must fire after barrage");
  assert.strictEqual(endCalls[0].filled, 3);
  assert.strictEqual(endCalls[0].sfx, "veggie_victory");
  assert.strictEqual(endCalls[0].summary.status, "won");
});

test("12. Offline procedural Veggie Squad SFX exist as valid WAVs with permissive attribution", () => {
  const rootDir = path.resolve(__dirname, "..");
  const manifest = JSON.parse(fs.readFileSync(path.join(rootDir, "assets", "manifest.json"), "utf8"));
  const attr = JSON.parse(fs.readFileSync(path.join(rootDir, "assets", "ATTRIBUTION.json"), "utf8"));
  const attrByPath = new Map((attr.assets || []).map((a) => [a.path, a]));
  const expectedKeys = [
    "veggie_launch",
    "veggie_gate_pop",
    "veggie_preview_shimmer",
    "veggie_life_fade",
    "veggie_victory",
  ];

  for (const key of expectedKeys) {
    const entry = manifest.sfx && manifest.sfx[key];
    assert.ok(entry, "assets/manifest.json missing sfx." + key);
    assert.strictEqual(entry.non_verbal, true, "sfx." + key + " must be non_verbal: true");
    const abs = path.join(rootDir, entry.path);
    assert.ok(fs.existsSync(abs), "Missing WAV file on disk: " + entry.path);
    const buf = fs.readFileSync(abs);
    assert.strictEqual(buf.slice(0, 4).toString("ascii"), "RIFF", entry.path + " must have RIFF header");
    assert.strictEqual(buf.slice(8, 12).toString("ascii"), "WAVE", entry.path + " must have WAVE header");
    const attrEntry = attrByPath.get(entry.path);
    assert.ok(attrEntry, "assets/ATTRIBUTION.json missing entry for " + entry.path);
    assert.strictEqual(attrEntry.creation_method, "procedural_pcm_synthesis");
    assert.strictEqual(attrEntry.commercial_terms_verified, true);
  }
});

test("13. Option C Veggie Squad sprites exist with valid headers, attribution, and SW precache coverage", () => {
  const rootDir = path.resolve(__dirname, "..");
  const manifest = JSON.parse(fs.readFileSync(path.join(rootDir, "assets", "manifest.json"), "utf8"));
  const attr = JSON.parse(fs.readFileSync(path.join(rootDir, "assets", "ATTRIBUTION.json"), "utf8"));
  const sw = require(path.join(rootDir, "web-poc", "sw.js"));
  const swUrls = sw.extractManifestAssetUrls(manifest, "../");
  const attrByPath = new Map((attr.assets || []).map((a) => [a.path, a]));
  const expectedSprites = [
    { key: "carrot", file: "carrot.png", mime: "image/png", kind: "png" },
    { key: "broccoli", file: "broccoli.png", mime: "image/png", kind: "png" },
    { key: "tomato", file: "tomato.png", mime: "image/png", kind: "png" },
    { key: "snail", file: "snail.png", mime: "image/png", kind: "png" },
    { key: "bridge", file: "bridge.jpg", mime: "image/jpeg", kind: "jpg" },
  ];

  assert.ok(manifest.veggie_squad && typeof manifest.veggie_squad === "object", "assets/manifest.json missing veggie_squad");

  for (const spec of expectedSprites) {
    const entry = manifest.veggie_squad[spec.key];
    const expectedPath = "assets/visuals/veggie-squad/" + spec.file;
    assert.ok(entry, "assets/manifest.json missing veggie_squad." + spec.key);
    assert.strictEqual(entry.path, expectedPath, "veggie_squad." + spec.key + " path mismatch");
    assert.strictEqual(entry.mime, spec.mime, "veggie_squad." + spec.key + " mime mismatch");

    const abs = path.join(rootDir, entry.path);
    assert.ok(fs.existsSync(abs), "Missing sprite file on disk: " + entry.path);
    const buf = fs.readFileSync(abs);
    assert.ok(buf.length > 1000, "Sprite file unexpectedly small: " + entry.path);
    if (spec.kind === "png") {
      assert.strictEqual(buf[0], 0x89, entry.path + " must have PNG signature");
      assert.strictEqual(buf.slice(1, 4).toString("ascii"), "PNG", entry.path + " must have PNG header");
    } else {
      assert.strictEqual(buf[0], 0xff, entry.path + " must have JPEG SOI byte 0");
      assert.strictEqual(buf[1], 0xd8, entry.path + " must have JPEG SOI byte 1");
      assert.strictEqual(buf[2], 0xff, entry.path + " must have JPEG marker byte 2");
    }

    const attrEntry = attrByPath.get(entry.path);
    assert.ok(attrEntry, "assets/ATTRIBUTION.json missing entry for " + entry.path);
    assert.strictEqual(attrEntry.creation_method, "offline_ai_assisted");
    assert.strictEqual(attrEntry.commercial_terms_verified, true);
    assert.ok(
      swUrls.includes("../" + entry.path),
      "web-poc/sw.js extractManifestAssetUrls must include ../" + entry.path
    );
  }
});

test("14. Pedagogical grouping decomposes factored equal groups (x), circled 10-clusters (+/-), and equal shares (/)", () => {
  // Multiplication: 4 x 3 -> 4 factored equal groups of 3
  const mul1 = VeggieApp.computePedagogicalGrouping(4, { op: "*", operand: 3 });
  assert.strictEqual(mul1.mode, "factored_groups");
  assert.strictEqual(mul1.resultCount, 12);
  assert.strictEqual(mul1.groups.length, 4);
  assert.ok(mul1.groups.every((g) => g.size === 3 && g.circled === false));

  // Multiplication by 10: 10 x 2 -> 2 circled groups of 10
  const mul10 = VeggieApp.computePedagogicalGrouping(10, { op: "*", operand: 2 });
  assert.strictEqual(mul10.mode, "factored_groups");
  assert.strictEqual(mul10.resultCount, 20);
  assert.strictEqual(mul10.tenClusters, 2);
  assert.strictEqual(mul10.groups.length, 2);
  assert.ok(mul10.groups.every((g) => g.size === 10 && g.circled === true));

  // Addition: 4 + 7 = 11 -> 1 circled 10-cluster + 1 lone singleton
  const add1 = VeggieApp.computePedagogicalGrouping(4, { op: "+", operand: 7 });
  assert.strictEqual(add1.mode, "base10_clusters");
  assert.strictEqual(add1.resultCount, 11);
  assert.strictEqual(add1.tenClusters, 1);
  assert.strictEqual(add1.singletons, 1);

  // Subtraction: 25 - 3 = 22 -> 2 circled 10-clusters + 2 singletons
  const sub1 = VeggieApp.computePedagogicalGrouping(25, { op: "-", operand: 3 });
  assert.strictEqual(sub1.mode, "base10_clusters");
  assert.strictEqual(sub1.resultCount, 22);
  assert.strictEqual(sub1.tenClusters, 2);
  assert.strictEqual(sub1.singletons, 2);

  // Division: 12 / 3 = 4 -> resulting equal-share group of 4
  const div1 = VeggieApp.computePedagogicalGrouping(12, { op: "/", operand: 3 });
  assert.strictEqual(div1.mode, "equal_share");
  assert.strictEqual(div1.resultCount, 4);
  assert.strictEqual(div1.groups.length, 1);
  assert.strictEqual(div1.groups[0].size, 4);

  // Performance cap at 100 visual veggies
  const cap = VeggieApp.decomposeBase10(145);
  assert.strictEqual(cap.total, 100);
  assert.strictEqual(cap.tenClusters, 10);
  assert.strictEqual(cap.singletons, 0);
});

test("15. Option C Canvas renderer clips ghostly previews inside lanes, supports sprite fallback & drawImage, and spawns shatter shards", () => {
  // 100% bottom-width bridge geometry
  assert.strictEqual(VeggieApp.bridgeWidthAtY(VeggieApp.CANVAS_HEIGHT), VeggieApp.CANVAS_WIDTH);
  assert.ok(VeggieApp.bridgeWidthAtY(88) < VeggieApp.bridgeWidthAtY(VeggieApp.CANVAS_HEIGHT));

  const mockImg = { naturalWidth: 1280, naturalHeight: 720 };
  const fakeBank = {
    getImage: () => mockImg,
    getLoadedCount: () => 5,
    total: 5,
  };

  const { boardEl, drawCalls } = createMockDom();
  const canvas = boardEl.ownerDocument.createElement("canvas");
  const ctx = canvas.getContext("2d");

  const sampleState = {
    status: "playing",
    squadCount: 14,
    targets: [27],
    activeRow: [
      { op: "+", operand: 9, label: "+ 9" },
      { op: "*", operand: 2, label: "\u00d7 2" },
    ],
    previewRow: [
      { op: "-", operand: 1, label: "- 1" },
      { op: "+", operand: 4, label: "+ 4" },
    ],
  };

  VeggieApp.drawBridgeCanvas(ctx, {
    state: sampleState,
    squadX: 200,
    projectiles: [{ x: 200, y: 340, radius: 6, veggie: "carrot" }],
    shards: [{ x: 180, y: 278, size: 6, color: "#86efac", alpha: 0.9 }],
    spriteBank: fakeBank,
    animTimeMs: 500,
    isFading: false,
    shimmerActive: false,
    victoryBarrage: false,
  });

  const drawImages = drawCalls.filter((c) => c[0] === "drawImage");
  const clips = drawCalls.filter((c) => c[0] === "clip");
  const dashes = drawCalls.filter((c) => c[0] === "setLineDash");
  const texts = drawCalls.filter((c) => c[0] === "fillText").map((c) => c[1]);

  assert.ok(drawImages.length >= 16, "Loaded sprites must render via ctx.drawImage");
  assert.ok(clips.length >= 2, "Ghostly lane previews must clip strictly inside each lane");
  assert.ok(dashes.length >= 1, "Perspective lane dividers must use dashed strokes");
  assert.ok(texts.includes("14"), "Squad badge must display 14");
  assert.ok(texts.includes("10"), "Circled 10-cluster must display 10 rim pip");
  assert.ok(texts.includes("27"), "Snail shield must display target 27");
  assert.strictEqual(texts.includes("23"), false, "Ghostly preview must NOT print computed +9 answer (23)");
  assert.strictEqual(texts.includes("28"), false, "Ghostly preview must NOT print computed x2 answer (28)");

  // Controller voice match spawns Juicy Shatter shards and decays them cleanly
  const ctrl = VeggieApp.createController({
    engineMod: Engine,
    voiceMod: ArithmeticVoice,
    boardEl: boardEl,
  });
  ctrl.createEngineForSession([], { tier: 1 }, { seed: 20261217 });
  ctrl.startRound(1000);
  const optGate = ctrl.getState().activeRow.find((g) => g.isOptimal);
  const spoken = ArithmeticVoice.buildArithmeticGrammar([optGate], { includeUnk: false })[0];
  const matched = ctrl.onVoiceResult({ text: spoken, timestampMs: 1100 });
  assert.ok(matched && matched.matched);
  let clock = 1100;
  for (let i = 0; i < 30 && ctrl.getVisualState(clock).shardCount === 0; i++) {
    clock += 100;
    ctrl.handleTick(clock);
  }
  assert.ok(ctrl.getVisualState(clock).shardCount >= 10, "Gate break must spawn Juicy Shatter shards");
  ctrl.handleTick(clock + 600);
  assert.strictEqual(ctrl.getVisualState(clock + 600).shardCount, 0, "Shatter shards must fade out cleanly");
});

test("16. Issue #177: Tier 1 starts at 12000ms, Tiers 2-4 at 10000ms, computeGateY descends monotonically, and 10-cluster packing is tight", () => {
  assert.strictEqual(Engine.BASELINE_WAVE_MS, 10000);
  assert.strictEqual(Engine.TIER1_BASELINE_WAVE_MS, 12000);
  assert.strictEqual(Engine.MIN_TIER4_WAVE_MS, 8000);
  assert.strictEqual(Engine.MAX_WAVE_MS, 16000);

  assert.strictEqual(Engine.createGameState({ tier: 1, seed: 11 }).waveDurationMs, 12000);
  assert.strictEqual(Engine.createGameState({ tier: 2, seed: 12 }).waveDurationMs, 10000);
  assert.strictEqual(Engine.createGameState({ tier: 3, seed: 13 }).waveDurationMs, 10000);
  assert.strictEqual(Engine.createGameState({ tier: 4, seed: 14 }).waveDurationMs, 10000);

  // Descending gate Y progression
  assert.strictEqual(VeggieApp.GATE_START_Y, 128);
  assert.strictEqual(VeggieApp.GATE_IMPACT_Y, 362);
  assert.strictEqual(VeggieApp.computeGateY(0, 10000), 128);
  assert.strictEqual(VeggieApp.computeGateY(10000, 10000), 362);
  const midY = VeggieApp.computeGateY(5000, 10000);
  assert.ok(midY > 128 && midY < 362, "Gate Y must descend monotonically");

  // Tight 10-cluster packing constants & 5 Option C sprites preserved
  assert.ok(VeggieApp.TEN_CLUSTER_RING_RATIO <= 0.48, "10-cluster ring ratio must be <= 0.48");
  assert.ok(VeggieApp.TEN_CLUSTER_SPRITE_SCALE >= 1.15, "10-cluster sprite scale must be >= 1.15");
  assert.strictEqual(Object.keys(VeggieApp.SPRITE_PATHS).length, 5, "All 5 Option C sprites must remain registered");
});

test("17. Issue #177: Verbalized-only shooting, mid-volley lane switch, 5-HP gate break, and 1500ms post-break delay", () => {
  const { boardEl } = createMockDom();
  const ctrl = VeggieApp.createController({
    engineMod: Engine,
    voiceMod: ArithmeticVoice,
    boardEl: boardEl,
  });

  ctrl.createEngineForSession([], { tier: 2 }, { seed: 20261218 });
  ctrl.startRound(1000);

  // Zero projectiles before verbalization
  let clock = 1000;
  for (let i = 0; i < 6; i++) {
    clock += 100;
    ctrl.handleTick(clock);
  }
  const beforeSpeech = ctrl.getVisualState(clock);
  assert.strictEqual(beforeSpeech.answeredLaneIndex, -1);
  assert.strictEqual(beforeSpeech.projectileCount, 0);
  assert.ok(beforeSpeech.gateY > 128, "Gates must descend while waiting for voice");

  const row = ctrl.getState().activeRow;
  assert.ok(row.length >= 2);
  const phrase0 = ArithmeticVoice.buildArithmeticGrammar([row[0]], { includeUnk: false })[0];
  const phrase1 = ArithmeticVoice.buildArithmeticGrammar([row[1]], { includeUnk: false })[0];

  // Speak lane 0 -> fires projectiles at lane 0
  ctrl.onVoiceResult({ text: phrase0, timestampMs: clock });
  assert.strictEqual(ctrl.getVisualState(clock).answeredLaneIndex, 0);
  clock += 100;
  ctrl.handleTick(clock);
  assert.ok(ctrl.getVisualState(clock).projectileCount >= 1);

  // Mid-volley switch to lane 1 (Option 4A)
  ctrl.onVoiceResult({ text: phrase1, timestampMs: clock });
  assert.strictEqual(ctrl.getVisualState(clock).answeredLaneIndex, 1);

  // Advance until lane 1 gate breaks (5 HP -> 0) and enters 1500ms break delay
  const startWave = ctrl.getState().waveIndex;
  for (let i = 0; i < 30 && ctrl.getState().waveIndex === startWave; i++) {
    clock += 100;
    ctrl.handleTick(clock);
  }
  assert.strictEqual(ctrl.getState().waveIndex, startWave + 1, "5-shot volley must break switched lane gate");
  const duringBreak = ctrl.getVisualState(clock);
  assert.strictEqual(duringBreak.inRoundBreakDelay, true, "Must enter 1500ms post-break delay");
  assert.strictEqual(duringBreak.answeredLaneIndex, -1);

  // Utterances during 1500ms break delay must be rejected
  assert.strictEqual(ctrl.onVoiceResult({ text: phrase0, timestampMs: clock + 500 }), null);

  // After 1500ms delay completes, next wave is ready with fresh 5-HP gates
  clock += 1550;
  ctrl.handleTick(clock);
  const afterBreak = ctrl.getVisualState(clock);
  assert.strictEqual(afterBreak.inRoundBreakDelay, false);
  assert.strictEqual(afterBreak.answeredLaneIndex, -1);
  assert.ok(afterBreak.gateHp.every((hp) => hp === 5), "Next wave gates must reset to 5 HP");
});

test("18. Issue #182: min-3 lanes, min-2-step 1-answer unreachability (4,000 rounds), 3-boss win run, and forgiving missed-boss retry", () => {
  assert.strictEqual(Engine.BOSSES_TO_WIN, 3, "BOSSES_TO_WIN must equal 3");

  // Fuzz 1,000 rounds per tier (4,000 total) for >= 3 lanes and 1-answer unreachability
  for (const tier of [1, 2, 3, 4]) {
    for (let i = 0; i < 1000; i++) {
      const s = Engine.createGameState({ tier: tier, seed: tier * 20000 + i + 1 });
      assert.strictEqual(s.bossesDefeated, 0);
      assert.strictEqual(s.targetBosses, 3);
      assert.ok(s.totalSteps >= 2, `Tier ${tier} seed ${i}: totalSteps must be >= 2`);
      assert.ok(
        Array.isArray(s.activeRow) && s.activeRow.length >= 3,
        `Tier ${tier} seed ${i}: activeRow must have >= 3 lanes`
      );
      assert.strictEqual(
        s.targets.includes(s.startSquad),
        false,
        `Tier ${tier} seed ${i}: startSquad ${s.startSquad} must not already be a target`
      );
      for (const g of s.activeRow) {
        const out = Engine.applyGate(s.squadCount, g);
        assert.strictEqual(
          s.targets.includes(out),
          false,
          `Tier ${tier} seed ${i}: Wave 0 gate ${g.label} (${s.squadCount} -> ${out}) must not reach a target in 1 answer`
        );
      }
    }
  }

  // 3-boss victory progression: Boss 1 and Boss 2 continue playing; Boss 3 wins
  const run = Engine.createGameState({ tier: 1, seed: 18201 });
  let bossesSeen = 0;
  let guard = 0;
  while (run.status === "playing" && guard < 20) {
    guard += 1;
    const optIdx = run.activeRow.findIndex((g) => g.isOptimal);
    assert.ok(optIdx >= 0, "Each wave must have an optimal gate");
    const ev = Engine.selectGate(run, optIdx);
    assert.strictEqual(ev.ok, true);
    if (ev.bossOutcome === "boss_defeated") {
      bossesSeen += 1;
      assert.strictEqual(run.status, "playing", "Defeating Boss " + bossesSeen + " must continue run");
      assert.strictEqual(run.waveIndex, 0, "Next boss must start at wave 0");
      assert.ok(run.activeRow.length >= 3, "Next boss must have >= 3 lanes");
    }
  }
  assert.strictEqual(bossesSeen, 2, "Must pass through 2 intermediate boss defeats before winning");
  assert.strictEqual(run.bossesDefeated, 3);
  assert.strictEqual(run.status, "won");
  assert.strictEqual(run.lives, 3);

  // Forgiving missed-boss rule (Option B): missing final wave costs 1 life and retries same boss until lives === 0
  const retryState = Engine.createGameState({ tier: 1, seed: 18202 });
  let livesBefore = retryState.lives;
  let missedRetries = 0;
  for (let attempt = 0; attempt < 12 && retryState.status === "playing"; attempt++) {
    while (retryState.waveIndex < retryState.totalSteps - 1 && retryState.status === "playing") {
      const optIdx = retryState.activeRow.findIndex((g) => g.isOptimal);
      Engine.selectGate(retryState, optIdx >= 0 ? optIdx : 0);
    }
    const nonTargetIdx = retryState.activeRow.findIndex(
      (g) => !retryState.targets.includes(Engine.applyGate(retryState.squadCount, g))
    );
    assert.ok(nonTargetIdx >= 0, "Final wave must have a non-target distractor gate");
    const missEv = Engine.selectGate(retryState, nonTargetIdx);
    assert.strictEqual(retryState.lives, livesBefore - 1, "Missed boss must deduct exactly 1 life");
    livesBefore = retryState.lives;
    if (retryState.lives > 0) {
      missedRetries += 1;
      assert.strictEqual(missEv.bossOutcome, "boss_missed_retry");
      assert.strictEqual(retryState.status, "playing");
      assert.strictEqual(retryState.bossesDefeated, 0);
      assert.strictEqual(retryState.waveIndex, 0);
    } else {
      assert.strictEqual(missEv.bossOutcome, "run_lost");
      assert.strictEqual(retryState.status, "lost");
    }
  }
  assert.strictEqual(missedRetries, 2, "Player must get 2 retries before losing on 3rd life");
  assert.strictEqual(retryState.status, "lost");
  assert.strictEqual(retryState.lives, 0);

  // HUD boss pill + stars tracking during 3-boss run
  const starCalls = [];
  const { boardEl } = createMockDom();
  const ctrl = VeggieApp.createController({
    engineMod: Engine,
    voiceMod: ArithmeticVoice,
    boardEl: boardEl,
    renderStars: (filled, total) => starCalls.push({ filled, total }),
    victoryBarrageMs: 400,
    roundBreakDelayMs: 200,
  });
  ctrl.createEngineForSession([], { tier: 1 }, { seed: 18203 });
  ctrl.startRound(1000);
  const hud = boardEl.children[0];
  const bossPill = hud.children.find((el) => el.className === "veggie-boss-pill");
  assert.ok(bossPill, "HUD must render .veggie-boss-pill");
  assert.strictEqual(bossPill.textContent, "Boss 1/3");
  assert.deepStrictEqual(starCalls[starCalls.length - 1], { filled: 0, total: 3 });

  // Verbalized-only shooting invariant: zero projectiles while silent
  ctrl.handleTick(1400);
  assert.strictEqual(ctrl.getVisualState(1400).answeredLaneIndex, -1);
  assert.strictEqual(ctrl.getVisualState(1400).projectileCount, 0);
});

if (!process.exitCode) {
  console.log("VEGGIE SQUAD TESTS PASSED (" + passed + "/18)");
}
