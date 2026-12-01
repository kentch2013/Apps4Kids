#!/usr/bin/env node
"use strict";

const assert = require("assert");
const fs = require("fs");
const path = require("path");

const ROOT = path.resolve(__dirname, "..");
const ENGINE_PATH = path.join(ROOT, "web-poc", "games", "stepping-stones", "engine.js");
const MATCHER_PATH = path.join(ROOT, "web-poc", "shared", "voice-matcher.js");

const engineMod = require(ENGINE_PATH);
const voiceMatcher = require(MATCHER_PATH);

const {
  SUPPORTED_DOMAINS,
  TIER_CONFIG,
  createSeededRng,
  normalizeUtteranceSet,
  isConfusablePair,
  filterItemsForSession,
  createSteppingStonesEngine,
} = engineMod;

function loadDomainItems(domainId) {
  const filePath = path.join(ROOT, "preschool-curriculum", "core", `${domainId}.json`);
  const parsed = JSON.parse(fs.readFileSync(filePath, "utf8"));
  return Array.isArray(parsed) ? parsed : parsed.items || [];
}

// 1. Exports & Tier Config Scaling
assert.ok(Array.isArray(SUPPORTED_DOMAINS), "SUPPORTED_DOMAINS should be an array");
assert.ok(SUPPORTED_DOMAINS.includes("02_numbers_quantities"));
assert.ok(SUPPORTED_DOMAINS.includes("04_shapes_spatial"));
assert.ok(SUPPORTED_DOMAINS.includes("05_colors_measurement"));

assert.strictEqual(typeof TIER_CONFIG, "object");
assert.strictEqual(typeof createSeededRng, "function");
assert.strictEqual(typeof normalizeUtteranceSet, "function");
assert.strictEqual(typeof isConfusablePair, "function");
assert.strictEqual(typeof filterItemsForSession, "function");
assert.strictEqual(typeof createSteppingStonesEngine, "function");

const t1 = TIER_CONFIG[1];
const t2 = TIER_CONFIG[2];
const t3 = TIER_CONFIG[3];
const t4 = TIER_CONFIG[4];
assert.ok(t1 && t2 && t3 && t4, "TIER_CONFIG must define tiers 1..4");
assert.strictEqual(t1.rows, 4);
assert.strictEqual(t2.rows, 4);
assert.strictEqual(t3.rows, 5);
assert.strictEqual(t4.rows, 5);
assert.strictEqual(t1.stonesPerRow, 2);
assert.strictEqual(t2.stonesPerRow, 3);
assert.strictEqual(t3.stonesPerRow, 3);
assert.strictEqual(t4.stonesPerRow, 3);
assert.ok(t1.idleHintMs > t2.idleHintMs && t2.idleHintMs > t3.idleHintMs && t3.idleHintMs > t4.idleHintMs);
for (const tier of [1, 2, 3, 4]) {
  assert.strictEqual(TIER_CONFIG[tier].maxRetriesBeforeHint, 2);
}

// 2. Deterministic Seeded RNG & Reproducible Trail Generation
const rngA = createSeededRng(42);
const rngB = createSeededRng(42);
for (let i = 0; i < 10; i++) {
  const a = rngA();
  const b = rngB();
  assert.strictEqual(a, b, "Numeric seeded RNG must be deterministic");
  assert.ok(a >= 0 && a < 1, "RNG output must be in [0, 1)");
}

const strRngA = createSeededRng("trail-seed");
const strRngB = createSeededRng("trail-seed");
for (let i = 0; i < 10; i++) {
  assert.strictEqual(strRngA(), strRngB(), "String seeded RNG must be deterministic");
}

const numbersItems = loadDomainItems("02_numbers_quantities");
const shapesItems = loadDomainItems("04_shapes_spatial");
const colorsItems = loadDomainItems("05_colors_measurement");
const allDomainItems = [...numbersItems, ...shapesItems, ...colorsItems];

const eng1 = createSteppingStonesEngine({ items: allDomainItems, tier: 2, voiceMatcher, seed: 12345 });
const eng2 = createSteppingStonesEngine({ items: allDomainItems, tier: 2, voiceMatcher, seed: 12345 });
const eng3 = createSteppingStonesEngine({ items: allDomainItems, tier: 2, voiceMatcher, seed: 99999 });

const st1 = eng1.start(1000);
const st2 = eng2.start(1000);
const st3 = eng3.start(1000);

const sig1 = st1.trail.map((r) => r.stones.map((s) => `${s.itemId}:${s.kind}`).join(",")).join("|");
const sig2 = st2.trail.map((r) => r.stones.map((s) => `${s.itemId}:${s.kind}`).join(",")).join("|");
const sig3 = st3.trail.map((r) => r.stones.map((s) => `${s.itemId}:${s.kind}`).join(",")).join("|");
assert.strictEqual(sig1, sig2, "Same seed must produce identical trail");
assert.notStrictEqual(sig1, sig3, "Different seeds should produce different trails");

// 3. Real Curriculum Anti-Confusion & Multi-Domain Coverage (All 3 Domains x Tiers 1-4)
const domainMap = {
  "02_numbers_quantities": numbersItems,
  "04_shapes_spatial": shapesItems,
  "05_colors_measurement": colorsItems,
};

for (const domain of SUPPORTED_DOMAINS) {
  const domainItems = domainMap[domain];
  for (const tier of [1, 2, 3, 4]) {
    const pool = filterItemsForSession(domainItems, [domain], tier);
    assert.ok(pool.length > 0, `Filtered pool for ${domain} tier ${tier} must be non-empty`);
    const engine = createSteppingStonesEngine({ items: pool, tier, voiceMatcher, seed: 700 + tier });
    const state = engine.start(1000);
    assert.strictEqual(state.trail.length, TIER_CONFIG[tier].rows);

    let hasBonus = false;
    let hasMuddy = false;
    for (const row of state.trail) {
      assert.ok(row.stones.length >= 2 && row.stones.length <= 3, "Row must have 2-3 stones");
      const safeCount = row.stones.filter((s) => s.kind === "safe" || s.kind === "bonus").length;
      assert.ok(safeCount >= 1, "Every row must have at least one safe or bonus stone");
      for (let i = 0; i < row.stones.length; i++) {
        if (row.stones[i].kind === "bonus") hasBonus = true;
        if (row.stones[i].kind === "muddy") hasMuddy = true;
        for (let j = i + 1; j < row.stones.length; j++) {
          assert.strictEqual(
            isConfusablePair(row.stones[i].item, row.stones[j].item),
            false,
            "Row stones must not be confusable"
          );
        }
      }
    }
    assert.ok(hasBonus, `Trail for ${domain} tier ${tier} must include at least one bonus stone`);
    assert.ok(hasMuddy, `Trail for ${domain} tier ${tier} must include at least one muddy stone`);

    const grammar = engine.getGrammar();
    assert.ok(Array.isArray(grammar));
    assert.strictEqual(grammar[grammar.length - 1], "[unk]");
    assert.ok(grammar.includes("stop"));
    assert.ok(grammar.includes("repeat"));
  }
}

// 4. Safe Stone vs. Bonus-Star Agency & Monotonic Round Completion
const roundEngine = createSteppingStonesEngine({ items: allDomainItems, tier: 2, voiceMatcher, seed: 12345 });
roundEngine.start(1000);

const r0 = roundEngine.getCurrentRow();
const r0Safe = r0.stones.find((s) => s.kind === "safe");
assert.ok(r0Safe, "Row 0 should have a safe stone");
const res0 = roundEngine.handleUtterance(r0Safe.item.accepted_utterances[0], { nowMs: 1500 });
assert.strictEqual(res0.action, "step");
assert.strictEqual(res0.sfx, "bop");
assert.strictEqual(res0.bonus, false);
assert.strictEqual(res0.starsAwarded, 1);
assert.strictEqual(res0.stars, 1);
assert.strictEqual(res0.bonusStarsEarned, 0);
assert.strictEqual(res0.roundComplete, false);
assert.strictEqual(roundEngine.getState().currentRowIndex, 1);

const r1 = roundEngine.getCurrentRow();
const r1Bonus = r1.stones.find((s) => s.kind === "bonus");
assert.ok(r1Bonus, "Row 1 should have a bonus stone");
const res1 = roundEngine.handleUtterance(r1Bonus.item.accepted_utterances[0], { nowMs: 2000 });
assert.strictEqual(res1.action, "step");
assert.strictEqual(res1.sfx, "bop");
assert.strictEqual(res1.bonus, true);
assert.strictEqual(res1.starsAwarded, 2);
assert.strictEqual(res1.stars, 3);
assert.strictEqual(res1.bonusStarsEarned, 1);
assert.strictEqual(res1.roundComplete, false);
assert.strictEqual(roundEngine.getState().currentRowIndex, 2);

const r2 = roundEngine.getCurrentRow();
const r2Safe = r2.stones.find((s) => s.kind === "safe");
const res2 = roundEngine.handleUtterance(r2Safe.item.accepted_utterances[0], { nowMs: 2500 });
assert.strictEqual(res2.action, "step");
assert.strictEqual(res2.roundComplete, false);
assert.strictEqual(roundEngine.getState().currentRowIndex, 3);

const r3 = roundEngine.getCurrentRow();
const r3Safe = r3.stones.find((s) => s.kind === "safe");
const res3 = roundEngine.handleUtterance(r3Safe.item.accepted_utterances[0], { nowMs: 3000 });
assert.strictEqual(res3.action, "step");
assert.strictEqual(res3.roundComplete, true);
assert.strictEqual(res3.winSfx, "round_win");
assert.strictEqual(roundEngine.getState().status, "round_complete");
assert.strictEqual(roundEngine.getCurrentRow(), null);
assert.strictEqual(roundEngine.getState().pathHistory.length, 4);

const afterRes = roundEngine.handleUtterance(r3Safe.item.accepted_utterances[0], { nowMs: 3500 });
assert.deepStrictEqual(afterRes, { action: "ignored_not_playing", status: "round_complete" });

// 5. Muddy/Hazard Stone Gentle Playful Splash & Retry
const splashEngine = createSteppingStonesEngine({ items: allDomainItems, tier: 2, voiceMatcher, seed: 54321 });
splashEngine.start(1000);
const splashRow = splashEngine.getCurrentRow();
const muddyStone = splashRow.stones.find((s) => s.kind === "muddy");
const safeAfterMud = splashRow.stones.find((s) => s.kind === "safe" || s.kind === "bonus");
assert.ok(muddyStone && safeAfterMud);

const splashRes = splashEngine.handleUtterance(muddyStone.item.accepted_utterances[0], { nowMs: 1500 });
assert.strictEqual(splashRes.action, "splash");
assert.strictEqual(splashRes.sfx, "duck_down");
assert.strictEqual(splashRes.splashCount, 1);
assert.strictEqual(splashRes.stone.kind, "muddy");
assert.strictEqual(splashRes.stone.splashed, true);
assert.strictEqual(splashEngine.getState().status, "playing");
assert.strictEqual(splashEngine.getState().currentRowIndex, 0);
assert.strictEqual(splashEngine.getState().stars, 0);

const recoverRes = splashEngine.handleUtterance(safeAfterMud.item.accepted_utterances[0], { nowMs: 2000 });
assert.strictEqual(recoverRes.action, "step");
assert.strictEqual(splashEngine.getState().currentRowIndex, 1);

// 6. Anti-Frustration Spoken Hints (Idle Timeout + Unrecognized Retries) & Mic Gating
const hintEngine = createSteppingStonesEngine({ items: allDomainItems, tier: 2, voiceMatcher, seed: 22222 });
hintEngine.start(1000);
const idleHintMs = TIER_CONFIG[2].idleHintMs;

assert.deepStrictEqual(hintEngine.tick(1000 + idleHintMs - 1), []);
const idleEvents = hintEngine.tick(1000 + idleHintMs);
assert.strictEqual(idleEvents.length, 1);
assert.strictEqual(idleEvents[0].type, "hint");
assert.strictEqual(idleEvents[0].trigger, "idle");
assert.notStrictEqual(idleEvents[0].stone.kind, "muddy");
assert.strictEqual(idleEvents[0].stone.hinted, true);
assert.deepStrictEqual(idleEvents[0].audioSequence, [
  "prompt:hint_try_saying",
  "item:" + idleEvents[0].stone.itemId,
]);
assert.strictEqual(hintEngine.getState().micGated, true);

const gatedRes = hintEngine.handleUtterance(idleEvents[0].stone.item.accepted_utterances[0], {
  nowMs: 1000 + idleHintMs + 100,
});
assert.deepStrictEqual(gatedRes, { action: "ignored_mic_gated" });

hintEngine.finishHintPlayback(1000 + idleHintMs + 2000);
assert.strictEqual(hintEngine.getState().micGated, false);
const postHintStep = hintEngine.handleUtterance(idleEvents[0].stone.item.accepted_utterances[0], {
  nowMs: 1000 + idleHintMs + 2500,
});
assert.strictEqual(postHintStep.action, "step");

const retry1 = hintEngine.handleUtterance("[unk]", { nowMs: 20000 });
assert.strictEqual(retry1.action, "retry");
assert.strictEqual(retry1.unrecognizedCount, 1);
assert.strictEqual(retry1.retriesRemaining, 1);

const retry2 = hintEngine.handleUtterance("[unk]", { nowMs: 21000 });
assert.strictEqual(retry2.action, "hint");
assert.strictEqual(retry2.trigger, "retries");
assert.notStrictEqual(retry2.stone.kind, "muddy");
assert.strictEqual(retry2.audioSequence[0], "prompt:hint_try_saying");
assert.strictEqual(hintEngine.getState().micGated, true);

// 7. Control Commands ("repeat", "stop") & Offline/Zero-DOM Static Guards
const cmdEngine = createSteppingStonesEngine({ items: allDomainItems, tier: 2, voiceMatcher, seed: 33333 });
cmdEngine.start(1000);
const repeatRes = cmdEngine.handleUtterance("repeat", { nowMs: 5000 });
assert.strictEqual(repeatRes.action, "command");
assert.strictEqual(repeatRes.command, "repeat");
assert.strictEqual(cmdEngine.getState().status, "playing");
assert.deepStrictEqual(cmdEngine.tick(5000 + idleHintMs - 100), []);

const stopRes = cmdEngine.handleUtterance("stop", { nowMs: 6000 });
assert.strictEqual(stopRes.action, "command");
assert.strictEqual(stopRes.command, "stop");
assert.strictEqual(cmdEngine.getState().status, "stopped");

assert.throws(() => createSteppingStonesEngine({}));

const engineSrc = fs.readFileSync(ENGINE_PATH, "utf8");
assert.strictEqual(/https?:\/\//i.test(engineSrc), false, "engine.js must contain zero external URLs");
assert.strictEqual(/\bdocument\./.test(engineSrc), false, "engine.js must not reference document.");
assert.strictEqual(/\bwindow\./.test(engineSrc), false, "engine.js must not reference window.");

console.log("STEPPING STONES ENGINE TESTS PASSED | domains=3 tiers=1..4");
