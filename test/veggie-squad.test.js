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
  assert.strictEqual(t1.minGates, 2);
  assert.strictEqual(t1.maxGates, 2);
  assert.strictEqual(t1.minSteps, 1);
  assert.strictEqual(t1.maxSteps, 2);
  assert.strictEqual(t1.maxSquad, 20);
  assert.strictEqual(t1.minTargets, 2);
  assert.strictEqual(t1.maxTargets, 2);

  const t2 = Engine.getTierConfig(2);
  assert.deepStrictEqual(t2.ops, ["+", "-", "*", "/"]);
  assert.deepStrictEqual(t2.mulDivFactors, [2]);
  assert.strictEqual(t2.minGates, 2);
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
  assert.strictEqual(s1.waveDurationMs, 8000);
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
  assert.strictEqual(ev.waveDurationMs, 10000, "Detour must extend wave timer by +2000ms");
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
  assert.strictEqual(state.waveDurationMs, 10000);
  assert.strictEqual(state.status, "playing");
  assert.strictEqual(state.waveIndex, 1);

  const t2 = Engine.handleWaveTimeout(state);
  assert.strictEqual(t2.ok, true);
  assert.strictEqual(t2.type, "timeoutLifeLost");
  assert.strictEqual(t2.livesRemaining, 1);
  assert.strictEqual(state.lives, 1);
  assert.strictEqual(state.waveDurationMs, 12000);
  assert.strictEqual(state.status, "playing");
  assert.strictEqual(state.waveIndex, 2);

  const t3 = Engine.handleWaveTimeout(state);
  assert.strictEqual(t3.ok, true);
  assert.strictEqual(t3.type, "timeoutLifeLost");
  assert.strictEqual(t3.livesRemaining, 0);
  assert.strictEqual(state.lives, 0);
  assert.strictEqual(state.waveDurationMs, 14000);
  assert.strictEqual(state.status, "lost");
  assert.deepStrictEqual(state.activeRow, []);
  assert.strictEqual(state.previewRow, null);

  // Subsequent actions after loss are rejected cleanly
  const afterLoss = Engine.handleWaveTimeout(state);
  assert.strictEqual(afterLoss.ok, false);
  assert.strictEqual(afterLoss.reason, "not_playing");
});

test("6. Adaptive timer expands to 14000ms cap, recovers toward 8000ms, and reaches 6500ms floor on Tier 4 streaks", () => {
  // 6a. Cap at 14000ms after repeated timeouts/detours
  const sCap = Engine.createGameState({ tier: 3, seed: 55 });
  sCap.lives = 10;
  sCap.totalSteps = 10;
  for (let i = 0; i < 5; i++) {
    Engine.handleWaveTimeout(sCap);
  }
  assert.strictEqual(sCap.waveDurationMs, 14000, "Adaptive timer must cap at 14000ms");

  // 6b. Recovery toward 8000ms on consecutive optimal picks (Tiers 1-3 stop at 8000ms)
  const sRec = Engine.createGameState({ tier: 3, seed: 88 });
  sRec.waveDurationMs = 12000;
  sRec.totalSteps = 8;
  for (let i = 0; i < 6 && sRec.status === "playing"; i++) {
    const idx = sRec.activeRow.findIndex((g) => g.isOptimal);
    Engine.selectGate(sRec, idx);
  }
  assert.strictEqual(sRec.waveDurationMs, 8000, "Tier 3 recovery must settle at 8000ms baseline");

  // 6c. Tier 4 consecutive optimal streak steps down to 6500ms floor
  const sT4 = Engine.createGameState({ tier: 4, seed: 99 });
  sT4.totalSteps = 7;
  const durations = [];
  for (let i = 0; i < 6 && sT4.status === "playing"; i++) {
    const idx = sT4.activeRow.findIndex((g) => g.isOptimal);
    Engine.selectGate(sT4, idx);
    durations.push(sT4.waveDurationMs);
  }
  assert.ok(durations.every((d) => d >= 6500 && d <= 14000), "All durations must stay in [6500, 14000]");
  assert.strictEqual(durations[durations.length - 1], 6500, "Tier 4 streak must reach 6500ms floor");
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
          state.waveDurationMs >= 6500 && state.waveDurationMs <= 14000,
          ctx + ": waveDurationMs out of bounds (" + state.waveDurationMs + ")"
        );
        step++;
      }

      assert.strictEqual(state.status, "won", ctx + " (mode=" + mode + "): target path was not reachable!");
      assert.ok(state.targets.includes(state.squadCount), ctx + ": final squad not in targets");
    }
  }
});

if (!process.exitCode) {
  console.log("VEGGIE SQUAD ENGINE TESTS PASSED (" + passed + "/7)");
}
