#!/usr/bin/env node
"use strict";

const assert = require("assert");
const fs = require("fs");
const path = require("path");

const ROOT = path.resolve(__dirname, "..");
const ENGINE_PATH = path.join(ROOT, "web-poc", "games", "stepping-stones", "engine.js");
const MATCHER_PATH = path.join(ROOT, "web-poc", "shared", "voice-matcher.js");
const SHARED_CRITTERS_PATH = path.join(ROOT, "web-poc", "shared", "critters.js");

const engineMod = require(ENGINE_PATH);
const voiceMatcher = require(MATCHER_PATH);
const sharedCritters = require(SHARED_CRITTERS_PATH);

const {
  SUPPORTED_DOMAINS,
  TIER_CONFIG,
  createSeededRng,
  getCanonicalConceptKey,
  normalizeUtteranceSet,
  isConfusablePair,
  filterItemsForSession,
  buildRowRule,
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
assert.strictEqual(typeof getCanonicalConceptKey, "function");
assert.strictEqual(typeof normalizeUtteranceSet, "function");
assert.strictEqual(typeof isConfusablePair, "function");
assert.strictEqual(typeof filterItemsForSession, "function");
assert.strictEqual(typeof buildRowRule, "function", "engine.js must export buildRowRule");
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

// 2. Deterministic Seeded RNG & Reproducible Rule-Driven Trail Generation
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

const sig1 = st1.trail.map((r) => `${r.rule.ruleId}:${r.targetItemId}[${r.stones.map((s) => `${s.itemId}:${s.kind}`).join(",")}]`).join("|");
const sig2 = st2.trail.map((r) => `${r.rule.ruleId}:${r.targetItemId}[${r.stones.map((s) => `${s.itemId}:${s.kind}`).join(",")}]`).join("|");
const sig3 = st3.trail.map((r) => `${r.rule.ruleId}:${r.targetItemId}[${r.stones.map((s) => `${s.itemId}:${s.kind}`).join(",")}]`).join("|");
assert.strictEqual(sig1, sig2, "Same seed must produce identical rule-driven trail");
assert.notStrictEqual(sig1, sig3, "Different seeds should produce different trails");

// 3. Real Curriculum Anti-Confusion, Single-Target Rule Invariant & Multi-Domain Coverage (All 3 Domains x Tiers 1-4)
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

    let conceptualRuleCount = 0;
    for (const row of state.trail) {
      assert.strictEqual(row.stones.length, TIER_CONFIG[tier].stonesPerRow, `Row must have ${TIER_CONFIG[tier].stonesPerRow} stones`);
      assert.ok(row.rule && typeof row.rule.ruleId === "string" && row.rule.ruleId.length > 0, "Every row must have a rule");
      assert.ok(Array.isArray(row.rule.audioSequence) && row.rule.audioSequence.length >= 1, "Every rule must provide audioSequence");
      assert.ok(typeof row.rule.clueText === "string" && row.rule.clueText.length > 0, "Every rule must provide clueText");
      if (row.rule.ruleId !== "direct_hop") conceptualRuleCount += 1;

      const correctStones = row.stones.filter((s) => s.isTarget === true && s.kind === "correct");
      const wrongStones = row.stones.filter((s) => s.isTarget === false && s.kind === "wrong");
      assert.strictEqual(correctStones.length, 1, `Row ${row.rowIndex} (${domain} T${tier}) must have exactly 1 correct stone`);
      assert.strictEqual(wrongStones.length, row.stones.length - 1, "All other stones in row must be wrong");
      assert.strictEqual(correctStones[0].itemId, row.targetItemId);
      assert.strictEqual(correctStones[0].itemId, row.rule.targetItemId);

      // Zero legacy badge-hunting kinds
      for (const s of row.stones) {
        assert.notStrictEqual(s.kind, "bonus", "Legacy bonus stone kind must be removed");
        assert.notStrictEqual(s.kind, "muddy", "Legacy muddy stone kind must be removed");
      }

      for (let i = 0; i < row.stones.length; i++) {
        for (let j = i + 1; j < row.stones.length; j++) {
          assert.strictEqual(
            isConfusablePair(row.stones[i].item, row.stones[j].item),
            false,
            "Row stones must not be confusable"
          );
        }
      }
    }
    assert.ok(conceptualRuleCount >= 1, `Trail for ${domain} tier ${tier} must generate conceptual rules`);

    const grammar = engine.getGrammar();
    assert.ok(Array.isArray(grammar));
    assert.strictEqual(grammar[grammar.length - 1], "[unk]");
    assert.ok(grammar.includes("stop"));
    assert.ok(grammar.includes("repeat"));
  }
}

// 4. Domain-Specific Rule Generation Precision (Numbers bigger/smaller/after, Shapes attributes, Colors associations)
{
  const num2 = { id: "num-digit-2", domain: "02_numbers_quantities", tier: 1, label: "2", display_token: "2", spoken_text: "two", accepted_utterances: ["2", "two"], confusable_with: [] };
  const num5 = { id: "num-digit-5", domain: "02_numbers_quantities", tier: 1, label: "5", display_token: "5", spoken_text: "five", accepted_utterances: ["5", "five"], confusable_with: [] };
  const num8 = { id: "num-digit-8", domain: "02_numbers_quantities", tier: 1, label: "8", display_token: "8", spoken_text: "eight", accepted_utterances: ["8", "eight"], confusable_with: [] };
  const numRule = buildRowRule(
    [{ itemId: num2.id, item: num2 }, { itemId: num5.id, item: num5 }, { itemId: num8.id, item: num8 }],
    { tier: 2, rng: createSeededRng(11), sessionItems: [num2, num5, num8] }
  );
  assert.ok(
    ["num_bigger", "num_biggest", "num_smaller", "num_smallest"].includes(numRule.ruleId) ||
      numRule.ruleId.startsWith("num_fact_"),
    `Expected numeric comparison or fact rule, got ${numRule.ruleId}`
  );
  if (numRule.ruleId === "num_bigger" || numRule.ruleId === "num_biggest") {
    assert.strictEqual(numRule.targetItemId, "num-digit-8");
    assert.deepStrictEqual(numRule.audioSequence, ["prompt:" + numRule.promptKey]);
  } else if (numRule.ruleId === "num_smaller" || numRule.ruleId === "num_smallest") {
    assert.strictEqual(numRule.targetItemId, "num-digit-2");
    assert.deepStrictEqual(numRule.audioSequence, ["prompt:" + numRule.promptKey]);
  } else {
    assert.ok(["num-digit-2", "num-digit-5", "num-digit-8"].includes(numRule.targetItemId));
    assert.deepStrictEqual(numRule.audioSequence, ["prompt:" + numRule.promptKey]);
  }

  // Anti-ambiguity guard for shapes: circle + oval must NOT emit trail_shape_round
  const circle = { id: "shape-2d-circle", domain: "04_shapes_spatial", tier: 1, label: "Circle", spoken_text: "circle", accepted_utterances: ["circle"], confusable_with: [] };
  const oval = { id: "shape-2d-oval", domain: "04_shapes_spatial", tier: 2, label: "Oval", spoken_text: "oval", accepted_utterances: ["oval"], confusable_with: [] };
  const triangle = { id: "shape-2d-triangle", domain: "04_shapes_spatial", tier: 1, label: "Triangle", spoken_text: "triangle", accepted_utterances: ["triangle"], confusable_with: [] };
  const ambigRule = buildRowRule(
    [{ itemId: circle.id, item: circle }, { itemId: oval.id, item: oval }],
    { tier: 2, rng: createSeededRng(1), sessionItems: [circle, oval] }
  );
  assert.notStrictEqual(ambigRule.promptKey, "trail_shape_round", "Must not use 'round shape' clue when both circle and oval are in the row");

  const clearShapeRule = buildRowRule(
    [{ itemId: circle.id, item: circle }, { itemId: triangle.id, item: triangle }],
    { tier: 1, rng: createSeededRng(2), sessionItems: [circle, triangle] }
  );
  assert.ok(
    clearShapeRule.promptKey.startsWith("trail_shape_"),
    `Expected unambiguous shape clue variant, got ${clearShapeRule.promptKey}`
  );

  const yellow = { id: "color-yellow", domain: "05_colors_measurement", tier: 1, label: "Yellow", spoken_text: "yellow", accepted_utterances: ["yellow"], confusable_with: [] };
  const green = { id: "color-green", domain: "05_colors_measurement", tier: 1, label: "Green", spoken_text: "green", accepted_utterances: ["green"], confusable_with: [] };
  const colorRule = buildRowRule(
    [{ itemId: yellow.id, item: yellow }, { itemId: green.id, item: green }],
    { tier: 1, rng: createSeededRng(3), sessionItems: [yellow, green] }
  );
  assert.ok(
    colorRule.promptKey.startsWith("trail_color_yellow") || colorRule.promptKey.startsWith("trail_color_green"),
    `Expected color association clue variant, got ${colorRule.promptKey}`
  );
}

// 5. Correct Hop, Wrong-Stone Splash + Gentle Retry, & Monotonic Round Completion
const roundEngine = createSteppingStonesEngine({ items: allDomainItems, tier: 2, voiceMatcher, seed: 12345 });
roundEngine.start(1000);

const r0 = roundEngine.getCurrentRow();
const r0Wrong = r0.stones.find((s) => !s.isTarget);
const r0Correct = r0.stones.find((s) => s.isTarget);
assert.ok(r0Wrong && r0Correct, "Row 0 must have both wrong and correct stones");

// Wrong stone -> playful river_splash + clue replay, stays on row 0
const splashRes = roundEngine.handleUtterance(r0Wrong.item.accepted_utterances[0], { nowMs: 1200 });
assert.strictEqual(splashRes.action, "splash");
assert.strictEqual(splashRes.sfx, "river_splash");
assert.strictEqual(splashRes.splashCount, 1);
assert.strictEqual(splashRes.stone.isTarget, false);
assert.strictEqual(splashRes.stone.splashed, true);
assert.ok(Array.isArray(splashRes.audioSequence) && splashRes.audioSequence[0] === "prompt:try_again_gentle", "Splash must return gentle retry + clue replay");
assert.strictEqual(roundEngine.getState().status, "playing");
assert.strictEqual(roundEngine.getState().currentRowIndex, 0);
assert.strictEqual(roundEngine.getState().stars, 0);

// Correct stone -> river_hop, +1 star, advances row
const res0 = roundEngine.handleUtterance(r0Correct.item.accepted_utterances[0], { nowMs: 1500 });
assert.strictEqual(res0.action, "step");
assert.strictEqual(res0.sfx, "river_hop");
assert.strictEqual(res0.starsAwarded, 1);
assert.strictEqual(res0.stars, 1);
assert.strictEqual(res0.roundComplete, false);
assert.ok(res0.nextRule && Array.isArray(res0.nextRule.audioSequence), "Step must return nextRow rule for immediate spoken prompt");
assert.strictEqual(roundEngine.getState().currentRowIndex, 1);

// Complete remaining rows
let tNow = 2000;
let finalRes = null;
while (roundEngine.getState().status === "playing") {
  const row = roundEngine.getCurrentRow();
  const target = row.stones.find((s) => s.isTarget);
  finalRes = roundEngine.handleUtterance(target.item.accepted_utterances[0], { nowMs: tNow });
  tNow += 500;
}
assert.strictEqual(finalRes.action, "step");
assert.strictEqual(finalRes.roundComplete, true);
assert.strictEqual(finalRes.winSfx, "river_cheer");
assert.strictEqual(roundEngine.getState().status, "round_complete");
assert.strictEqual(roundEngine.getState().stars, 4);
assert.strictEqual(roundEngine.getCurrentRow(), null);
assert.strictEqual(roundEngine.getState().pathHistory.length, 4);

const afterRes = roundEngine.handleUtterance(r0Correct.item.accepted_utterances[0], { nowMs: tNow + 500 });
assert.deepStrictEqual(afterRes, { action: "ignored_not_playing", status: "round_complete" });

// 6. Anti-Frustration Spoken Hints ALWAYS Target the Valid Answer Stone & Mic Gating
const hintEngine = createSteppingStonesEngine({ items: allDomainItems, tier: 2, voiceMatcher, seed: 22222 });
hintEngine.start(1000);
const idleHintMs = TIER_CONFIG[2].idleHintMs;

assert.deepStrictEqual(hintEngine.tick(1000 + idleHintMs - 1), []);
const idleEvents = hintEngine.tick(1000 + idleHintMs);
assert.strictEqual(idleEvents.length, 1);
assert.strictEqual(idleEvents[0].type, "hint");
assert.strictEqual(idleEvents[0].trigger, "idle");
assert.strictEqual(idleEvents[0].stone.isTarget, true, "Idle hint MUST target the active rule's valid answer stone");
assert.strictEqual(idleEvents[0].stone.itemId, hintEngine.getCurrentRow().targetItemId);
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
assert.strictEqual(retry2.stone.isTarget, true, "Retry hint MUST target the active rule's valid answer stone");
assert.strictEqual(retry2.audioSequence[0], "prompt:hint_try_saying");
assert.strictEqual(hintEngine.getState().micGated, true);

// 7. Control Commands ("repeat" returns active clue audioSequence, "stop") & Zero-DOM Static Guards
const cmdEngine = createSteppingStonesEngine({ items: allDomainItems, tier: 2, voiceMatcher, seed: 33333 });
cmdEngine.start(1000);
const activeRule = cmdEngine.getCurrentRow().rule;
const repeatRes = cmdEngine.handleUtterance("repeat", { nowMs: 5000 });
assert.strictEqual(repeatRes.action, "command");
assert.strictEqual(repeatRes.command, "repeat");
assert.deepStrictEqual(repeatRes.audioSequence, activeRule.audioSequence, '"repeat" command must return active clue audioSequence');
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

// 8. Multi-Game Launcher, Rule-Driven Controller, Mascot & Immediate Clue Playback Wiring
{
  const WEB_POC_DIR = path.join(ROOT, "web-poc");
  const APP_PATH = path.join(WEB_POC_DIR, "games", "stepping-stones", "app.js");
  assert.ok(fs.existsSync(APP_PATH), "Missing web-poc/games/stepping-stones/app.js");

  const launcher = require(path.join(WEB_POC_DIR, "launcher.js"));
  const manifest = JSON.parse(fs.readFileSync(path.join(WEB_POC_DIR, "games.manifest.json"), "utf8"));
  const trailGame = manifest.games.find((g) => g.id === "stepping-stones");
  assert.ok(trailGame, "games.manifest.json must register stepping-stones");
  assert.strictEqual(trailGame.entry, "./games/stepping-stones/app.js");
  assert.strictEqual(trailGame.input_mode, "voice_only");

  const sessionCfg = launcher.buildSessionConfig(manifest, {
    gameId: "stepping-stones",
    domains: ["02_numbers_quantities", "04_shapes_spatial"],
    tier: 2,
  });

  const appMod = require(APP_PATH);
  assert.strictEqual(typeof appMod.createController, "function");
  assert.strictEqual(typeof appMod.computeMaxStars, "function");

  const sfxPlayed = [];
  const promptsPlayed = [];
  const hintsPlayed = [];
  let winInfo = null;
  let stopCalled = false;
  let gated = false;

  const ctrl = appMod.createController({
    engineMod,
    voiceMatcher,
    crittersMod: sharedCritters,
    boardEl: null,
    dryRunBarEl: null,
    getAssetsManifest: () => ({ items: {} }),
    getRecognizer: () => null,
    isPromptMicGated: () => gated,
    renderStars: () => {},
    setMicIndicator: () => {},
    playSfx: (k) => sfxPlayed.push(k),
    playPromptSequence: (seq) => promptsPlayed.push(seq),
    playHintSequence: (seq) => hintsPlayed.push(seq),
    onRoundWin: (stars, maxStars, winSfx) => {
      winInfo = { stars, maxStars, winSfx };
    },
    onStopCommand: () => {
      stopCalled = true;
    },
  });

  const taggedItems = [
    ...numbersItems.map((it) => Object.assign({}, it, { domain: "02_numbers_quantities" })),
    ...shapesItems.map((it) => Object.assign({}, it, { domain: "04_shapes_spatial" })),
  ];
  const createdEngine = ctrl.createEngineForSession(taggedItems, sessionCfg, { seed: 4242 });
  assert.ok(createdEngine);
  ctrl.startRound(1000);
  assert.strictEqual(promptsPlayed.length, 1, "startRound must immediately play Row 0 spoken clue prompt");

  // Prompt mic-gating blocks utterance forwarding
  gated = true;
  const gatedOut = ctrl.handleUtterance("one", 1100);
  assert.strictEqual(gatedOut.action, "ignored_mic_gated");
  gated = false;

  // Repeat command replays active clue
  ctrl.handleUtterance("repeat", 1150);
  assert.strictEqual(promptsPlayed.length, 2, '"repeat" must replay active clue via playPromptSequence');

  // Wrong stone triggers river_splash and gentle clue replay without advancing row
  const row0 = ctrl.getEngine().getCurrentRow();
  const wrongStone = row0.stones.find((s) => !s.isTarget);
  const splashOut = ctrl.handleUtterance(wrongStone.item.accepted_utterances[0], 1200);
  assert.strictEqual(splashOut.action, "splash");
  assert.ok(sfxPlayed.includes("river_splash"), "Wrong stone must play river_splash SFX");
  assert.strictEqual(promptsPlayed.length, 3, "Wrong stone splash must replay gentle retry + clue");

  // Complete all rows to trigger onRoundWin with river_cheer
  let now = 1500;
  while (ctrl.getEngine().getState().status === "playing") {
    const r = ctrl.getEngine().getCurrentRow();
    const target = r.stones.find((s) => s.isTarget);
    ctrl.handleUtterance(target.item.accepted_utterances[0], now);
    now += 500;
  }
  assert.ok(sfxPlayed.includes("river_hop"), "Correct hop must play river_hop SFX");
  assert.ok(winInfo && winInfo.stars === 4 && winInfo.maxStars === 4, "Round completion must invoke onRoundWin with 1 star per hop");
  assert.strictEqual(winInfo.winSfx, "river_cheer", "Round completion must pass river_cheer winSfx");

  // Idle tick hint + stop command
  ctrl.startRound(10000);
  const idleEvs = ctrl.handleTick(10000 + TIER_CONFIG[2].idleHintMs);
  assert.strictEqual(idleEvs.length, 1);
  assert.strictEqual(hintsPlayed.length, 1);
  ctrl.finishHintPlayback(10000 + TIER_CONFIG[2].idleHintMs + 1000);
  ctrl.handleUtterance("stop", 30000);
  assert.strictEqual(stopCalled, true);

  // Static HTML, CSS, asset manifest & app.js invariants
  const html = fs.readFileSync(path.join(WEB_POC_DIR, "index.html"), "utf8");
  assert.ok(html.includes('id="trailBoard"'));
  assert.ok(html.includes("./games/stepping-stones/engine.js"));
  assert.ok(html.includes("./games/stepping-stones/app.js"));

  const css = fs.readFileSync(path.join(WEB_POC_DIR, "games", "stepping-stones", "styles.css"), "utf8");
  assert.ok(css.includes(".trail-board"));
  assert.ok(css.includes(".trail-progress"), "stepping-stones/styles.css must define compact .trail-progress bar");
  assert.ok(css.includes(".trail-mascot"), "stepping-stones/styles.css must define shared critter .trail-mascot styling");
  assert.ok(css.includes(".trail-row"));
  assert.ok(css.includes(".trail-stone"));

  const appSrc = fs.readFileSync(APP_PATH, "utf8");
  assert.strictEqual(/https?:\/\//i.test(appSrc), false, "stepping-stones/app.js must contain zero external URLs");
  assert.ok(appSrc.includes("filterItemsForSession(") && appSrc.includes("domains"));
  assert.ok(appSrc.includes('state.status === "round_complete"'));
  assert.strictEqual(appSrc.includes('state.status === "won"'), false);
  assert.ok(appSrc.includes("getCritterSpritePath"), "stepping-stones/app.js must reuse shared critters library");
  assert.strictEqual(appSrc.includes("stone-badge"), false, "stepping-stones/app.js must remove cryptic stone-badge overlays");
  assert.strictEqual(/\bstyle\s*=/.test(appSrc), false, "stepping-stones/app.js must not emit inline style= attributes");

  // Verify new offline river SFX & trail prompt clips are registered in assets/manifest.json
  const assetsManifest = JSON.parse(fs.readFileSync(path.join(ROOT, "assets", "manifest.json"), "utf8"));
  for (const sfxKey of ["river_hop", "river_splash", "river_cheer"]) {
    assert.ok(assetsManifest.sfx && assetsManifest.sfx[sfxKey], `assets/manifest.json missing SFX "${sfxKey}"`);
    assert.ok(fs.existsSync(path.join(ROOT, assetsManifest.sfx[sfxKey].path)), `Missing SFX file on disk for "${sfxKey}"`);
  }
  for (const promptKey of [
    "trail_hop_to",
    "trail_num_bigger",
    "trail_num_smaller",
    "trail_num_after",
    "trail_shape_round",
    "trail_shape_3_sides",
    "trail_shape_4_equal_sides",
    "trail_color_yellow",
    "trail_color_green",
    "trail_color_blue",
    "trail_color_red",
  ]) {
    assert.ok(assetsManifest.prompts && assetsManifest.prompts[promptKey], `assets/manifest.json missing prompt "${promptKey}"`);
    assert.ok(fs.existsSync(path.join(ROOT, assetsManifest.prompts[promptKey].path)), `Missing prompt file on disk for "${promptKey}"`);
  }
}

// 9. Stepping Stones Default-Domain Normalization Regression (Issue #51)
{
  const allActiveItems = SUPPORTED_DOMAINS.flatMap((d) => loadDomainItems(d));
  const explicitAll = filterItemsForSession(allActiveItems, SUPPORTED_DOMAINS, 1);
  const defaultUndefined = filterItemsForSession(allActiveItems, undefined, 1);
  const defaultEmpty = filterItemsForSession(allActiveItems, [], 1);

  assert.ok(defaultUndefined.length > 0);
  assert.ok(defaultEmpty.length > 0);
  assert.strictEqual(defaultUndefined.length, explicitAll.length);
  assert.strictEqual(defaultEmpty.length, explicitAll.length);
}

// 11. Issue #62 — Canonical concept-equivalence prevents duplicate forms in the same row
{
  const num4Digit = { id: "num-digit-4", domain: "02_numbers_quantities", tier: 1, label: "4", display_token: "4", accepted_utterances: ["4"], confusable_with: [] };
  const num4Dots = { id: "qty-dots-4", domain: "02_numbers_quantities", tier: 1, label: "4 dots", accepted_utterances: ["four dots"], confusable_with: [] };
  const num4Fingers = { id: "qty-fingers-4", domain: "02_numbers_quantities", tier: 1, label: "Four fingers", accepted_utterances: ["four fingers"], confusable_with: [] };
  const num3Digit = { id: "num-digit-3", domain: "02_numbers_quantities", tier: 1, label: "3", display_token: "3", accepted_utterances: ["3", "three"], confusable_with: [] };

  assert.strictEqual(getCanonicalConceptKey(num4Digit), "num:4");
  assert.strictEqual(getCanonicalConceptKey(num4Dots), "num:4");
  assert.strictEqual(getCanonicalConceptKey(num4Fingers), "num:4");
  assert.strictEqual(isConfusablePair(num4Digit, num4Dots), true);
  assert.strictEqual(isConfusablePair(num4Dots, num4Fingers), true);
  assert.strictEqual(isConfusablePair(num4Digit, num3Digit), false);

  const trailEng = createSteppingStonesEngine({
    items: [num4Digit, num4Dots, num4Fingers, num3Digit],
    tier: 1,
    voiceMatcher,
    seed: 123,
  });
  const state = trailEng.start(0);
  for (const row of state.trail) {
    const keys = row.stones.map((s) => getCanonicalConceptKey(s.item));
    const uniqueKeys = new Set(keys);
    assert.strictEqual(uniqueKeys.size, keys.length, `Stepping Stones row ${row.rowIndex} must not contain duplicate concepts: ${keys.join(", ")}`);
  }
}

// 12. Issue #150 — Animated Frog River-Trail Progression, Hop Gating, Splash Reaction & Strict CSP
{
  const WEB_POC_DIR = path.join(ROOT, "web-poc");
  const APP_PATH = path.join(WEB_POC_DIR, "games", "stepping-stones", "app.js");
  const CSS_PATH = path.join(WEB_POC_DIR, "games", "stepping-stones", "styles.css");
  const appMod = require(APP_PATH);

  assert.strictEqual(typeof appMod.getLaneForStone, "function", "app.js must export getLaneForStone");
  assert.strictEqual(appMod.getLaneForStone(0, 2), "left");
  assert.strictEqual(appMod.getLaneForStone(1, 2), "right");
  assert.strictEqual(appMod.getLaneForStone(0, 3), "left");
  assert.strictEqual(appMod.getLaneForStone(1, 3), "center");
  assert.strictEqual(appMod.getLaneForStone(2, 3), "right");

  function createMockEl(tag) {
    return {
      tagName: String(tag || "div").toUpperCase(),
      className: "",
      textContent: "",
      src: "",
      alt: "",
      draggable: false,
      attributes: {},
      children: [],
      set innerHTML(val) {
        if (val === "") this.children = [];
      },
      get innerHTML() {
        return "";
      },
      setAttribute(k, v) {
        this.attributes[k] = String(v);
      },
      getAttribute(k) {
        return Object.prototype.hasOwnProperty.call(this.attributes, k) ? this.attributes[k] : null;
      },
      appendChild(child) {
        this.children.push(child);
        return child;
      },
      querySelectorAll(sel) {
        const out = [];
        const cls = sel.startsWith(".") ? sel.slice(1) : null;
        (function walk(node) {
          for (const ch of node.children || []) {
            if (cls && String(ch.className || "").split(/\s+/).includes(cls)) out.push(ch);
            walk(ch);
          }
        })(this);
        return out;
      },
      querySelector(sel) {
        return this.querySelectorAll(sel)[0] || null;
      },
    };
  }

  const prevDoc = global.document;
  global.document = { createElement: createMockEl };
  try {
    const boardEl = createMockEl("div");
    const scheduled = [];
    let nextTimerId = 1;
    let micGatedIndicator = false;
    const promptsPlayed = [];
    let winInfo = null;

    const ctrl = appMod.createController({
      engineMod,
      voiceMatcher,
      crittersMod: sharedCritters,
      boardEl,
      dryRunBarEl: null,
      getAssetsManifest: () => ({ items: {} }),
      getRecognizer: () => null,
      isPromptMicGated: () => false,
      renderStars: () => {},
      setMicIndicator: (v) => {
        micGatedIndicator = Boolean(v);
      },
      playSfx: () => {},
      playPromptSequence: (seq) => promptsPlayed.push(seq),
      playHintSequence: () => {},
      onRoundWin: (stars, maxStars, winSfx) => {
        winInfo = { stars, maxStars, winSfx };
      },
      onStopCommand: () => {},
      hopDurationMs: 540,
      splashDurationMs: 420,
      setTimeoutFn: (fn, ms) => {
        const id = nextTimerId++;
        scheduled.push({ id, fn, ms, cleared: false });
        return id;
      },
      clearTimeoutFn: (id) => {
        const found = scheduled.find((t) => t.id === id);
        if (found) found.cleared = true;
      },
    });

    const taggedItems = [
      ...numbersItems.map((it) => Object.assign({}, it, { domain: "02_numbers_quantities" })),
      ...shapesItems.map((it) => Object.assign({}, it, { domain: "04_shapes_spatial" })),
    ];
    ctrl.createEngineForSession(
      taggedItems,
      { domains: ["02_numbers_quantities", "04_shapes_spatial"], tier: 2 },
      { seed: 777 }
    );
    ctrl.startRound(1000);

    // Initial state: frog on near bank, far bank rendered, 3 choice stones with lane metadata
    assert.strictEqual(boardEl.getAttribute("data-phase"), "ready");
    assert.strictEqual(boardEl.getAttribute("data-frog-perch"), "bank");
    assert.strictEqual(boardEl.getAttribute("data-completed-steps"), "0");
    assert.ok(boardEl.querySelector(".trail-near-bank"), "Must render .trail-near-bank");
    assert.ok(boardEl.querySelector(".trail-far-bank"), "Must render .trail-far-bank");
    assert.ok(boardEl.querySelector(".trail-far-goal"), "Must render .trail-far-goal");
    const initStones = boardEl.querySelectorAll(".trail-stone");
    assert.strictEqual(initStones.length, 3);
    assert.deepStrictEqual(
      initStones.map((s) => s.getAttribute("data-lane")),
      ["left", "center", "right"]
    );

    // Wrong stone: triggers bopped frog reaction while keeping frog perched on near bank
    const row0 = ctrl.getEngine().getCurrentRow();
    const wrong0 = row0.stones.find((s) => !s.isTarget);
    const splashRes = ctrl.handleUtterance(wrong0.item.accepted_utterances[0], 1200);
    assert.strictEqual(splashRes.action, "splash");
    assert.strictEqual(boardEl.getAttribute("data-phase"), "splashing");
    assert.strictEqual(boardEl.getAttribute("data-frog-perch"), "bank");
    const boppedImg = boardEl.querySelector(".trail-mascot");
    assert.ok(boppedImg && boppedImg.src.includes("frog_bopped.webp"), "Wrong stone splash must show frog_bopped.webp");
    const splashTimer = scheduled.find((t) => !t.cleared && t.ms === 420);
    assert.ok(splashTimer, "Splash reaction must schedule recovery timer");
    splashTimer.fn();
    assert.strictEqual(boardEl.getAttribute("data-phase"), "ready");
    assert.ok(boardEl.querySelector(".trail-mascot").src.includes("frog_normal.webp"), "Frog must return to frog_normal.webp after splash");

    // Correct hops across all rows: verify mid-hop gating + lane perch + monotonic progress + far-bank celebration
    let now = 2000;
    const totalRows = ctrl.getEngine().getState().trail.length;
    for (let stepIdx = 0; stepIdx < totalRows; stepIdx++) {
      const activeRow = ctrl.getEngine().getCurrentRow();
      const target = activeRow.stones.find((s) => s.isTarget);
      const expectedLane = appMod.getLaneForStone(target.stoneIndex, activeRow.stones.length);

      const stepRes = ctrl.handleUtterance(target.item.accepted_utterances[0], now);
      assert.strictEqual(stepRes.action, "step");
      assert.strictEqual(boardEl.getAttribute("data-phase"), "hopping", "Mid-hop must set data-phase=hopping");
      assert.strictEqual(micGatedIndicator, true, "Mic indicator must be gated during hop animation");
      assert.deepStrictEqual(
        ctrl.handleUtterance(target.item.accepted_utterances[0], now + 50),
        { action: "ignored_hop_animating" },
        "Utterances during hop animation must be ignored"
      );
      assert.deepStrictEqual(ctrl.handleTick(now + 20000), [], "Idle ticks during hop animation must be suppressed");
      const actor = boardEl.querySelector(".trail-frog-actor");
      assert.ok(actor && actor.className.includes("is-hopping"), "Mid-hop must render .trail-frog-actor.is-hopping");
      assert.strictEqual(actor.getAttribute("data-to-lane"), expectedLane, "Frog actor must target chosen stone lane");

      const hopTimer = scheduled.filter((t) => !t.cleared && t.ms === 540).pop();
      assert.ok(hopTimer, "Correct step must schedule hop completion timer");
      hopTimer.fn();

      assert.strictEqual(
        Number(boardEl.getAttribute("data-completed-steps")),
        stepIdx + 1,
        "data-completed-steps must advance monotonically after each hop"
      );

      if (stepIdx < totalRows - 1) {
        assert.strictEqual(boardEl.getAttribute("data-phase"), "ready");
        assert.strictEqual(boardEl.getAttribute("data-frog-perch"), "stone");
        assert.strictEqual(boardEl.getAttribute("data-frog-lane"), expectedLane);
        assert.ok(boardEl.querySelector(".trail-perch-pad"), "Landed stone must become frog perch pad");
        const nextRowEl = boardEl.querySelector(".trail-row");
        assert.ok(nextRowEl && nextRowEl.className.includes("pop-in"), "Next row must animate with pop-in class");
      } else {
        assert.strictEqual(boardEl.getAttribute("data-phase"), "round_complete");
        assert.strictEqual(boardEl.getAttribute("data-frog-perch"), "far-bank");
        assert.ok(boardEl.querySelector(".trail-far-goal").className.includes("reached"), "Far bank goal must be marked reached");
        assert.ok(winInfo && winInfo.stars === totalRows, "onRoundWin must fire after final far-bank hop completes");
      }
      now += 1000;
    }

    ctrl.reset();
  } finally {
    if (typeof prevDoc === "undefined") {
      delete global.document;
    } else {
      global.document = prevDoc;
    }
  }

  // Strict CSP hygiene in both app.js and styles.css
  const appSrc = fs.readFileSync(APP_PATH, "utf8");
  const cssSrc = fs.readFileSync(CSS_PATH, "utf8");
  assert.strictEqual(/\bstyle\s*=/i.test(appSrc), false, "stepping-stones/app.js must contain zero inline style= attributes");
  assert.strictEqual(/<style\b/i.test(appSrc), false, "stepping-stones/app.js must contain zero <style> tags");
  assert.strictEqual(/\bstyle\s*=/i.test(cssSrc), false, "stepping-stones/styles.css must contain zero inline style= attributes");
  assert.strictEqual(/<style\b/i.test(cssSrc), false, "stepping-stones/styles.css must contain zero <style> tags");
}

// 11. Issue #151: Same-Domain Coherence, Multi-Variant Clue Bank, Anti-Repeat & Ambiguity-Free Rules
{
  const {
    COLOR_CLUE_VARIANTS,
    SHAPE_CLUE_VARIANTS,
    classifyStoneCategory,
  } = require(path.join(ROOT, "web-poc", "games", "stepping-stones", "engine.js"));
  const { TRAIL_PROMPT_DEFS } = require(path.join(ROOT, "scripts", "generate-stepping-stones-audio.js"));
  const assetsManifest = JSON.parse(fs.readFileSync(path.join(ROOT, "assets", "manifest.json"), "utf8"));

  // 11a. Every color has >= 3 variants and every core 2D shape has >= 2 variants, all registered in TRAIL_PROMPT_DEFS & manifest.json
  for (const [colorId, variants] of Object.entries(COLOR_CLUE_VARIANTS)) {
    assert.ok(variants.length >= 3, `${colorId} must have >= 3 clue variants, got ${variants.length}`);
    const uniqueKeys = new Set(variants.map((v) => v.promptKey));
    assert.strictEqual(uniqueKeys.size, variants.length, `${colorId} must have distinct promptKey values`);
    for (const v of variants) {
      assert.ok(TRAIL_PROMPT_DEFS[v.promptKey], `Missing TRAIL_PROMPT_DEFS entry for ${v.promptKey}`);
      assert.ok(assetsManifest.prompts && assetsManifest.prompts[v.promptKey], `Missing manifest.json prompt for ${v.promptKey}`);
    }
  }
  const core2dShapes = [
    "shape-2d-circle", "shape-2d-triangle", "shape-2d-square", "shape-2d-rectangle",
    "shape-2d-star", "shape-2d-heart", "shape-2d-oval", "shape-2d-diamond",
    "shape-2d-pentagon", "shape-2d-hexagon", "shape-2d-octagon", "shape-2d-crescent",
  ];
  for (const shapeId of core2dShapes) {
    const variants = SHAPE_CLUE_VARIANTS[shapeId] || [];
    assert.ok(variants.length >= 2, `${shapeId} must have >= 2 clue variants, got ${variants.length}`);
    for (const v of variants) {
      assert.ok(TRAIL_PROMPT_DEFS[v.promptKey], `Missing TRAIL_PROMPT_DEFS entry for ${v.promptKey}`);
      assert.ok(assetsManifest.prompts && assetsManifest.prompts[v.promptKey], `Missing manifest.json prompt for ${v.promptKey}`);
    }
  }
  for (const numKey of ["trail_and", "trail_num_biggest", "trail_num_smallest", "trail_num_before", "trail_num_between"]) {
    assert.ok(TRAIL_PROMPT_DEFS[numKey], `Missing TRAIL_PROMPT_DEFS entry for ${numKey}`);
    assert.ok(assetsManifest.prompts && assetsManifest.prompts[numKey], `Missing manifest.json prompt for ${numKey}`);
  }

  // 11b. Same-domain row coherence + zero ambiguity collisions across Tiers 1..4 and 10 seeds
  const variantsByPromptKey = new Map();
  for (const list of [...Object.values(COLOR_CLUE_VARIANTS), ...Object.values(SHAPE_CLUE_VARIANTS)]) {
    for (const v of list) variantsByPromptKey.set(v.promptKey, v);
  }

  for (const tier of [1, 2, 3, 4]) {
    for (let seed = 101; seed <= 110; seed++) {
      const eng = createSteppingStonesEngine({ items: allDomainItems, tier, voiceMatcher, seed });
      eng.start(1000);
      const trail = eng.getState().trail;
      for (const row of trail) {
        const cats = row.stones.map((s) => classifyStoneCategory(s.item));
        const rule = row.rule;
        if (rule.promptKey.startsWith("trail_color_")) {
          assert.ok(cats.every((c) => c === "color"), `Color clue row must contain only color stones (tier=${tier} seed=${seed} cats=${cats})`);
        } else if (rule.promptKey.startsWith("trail_shape_")) {
          assert.ok(cats.every((c) => c === "shape"), `Shape clue row must contain only shape stones (tier=${tier} seed=${seed} cats=${cats})`);
        } else if (rule.promptKey.startsWith("trail_num_")) {
          assert.ok(cats.every((c) => c === "number"), `Number clue row must contain only number stones (tier=${tier} seed=${seed} cats=${cats})`);
        }
        const vDef = variantsByPromptKey.get(rule.promptKey);
        if (vDef && Array.isArray(vDef.ambiguousWith)) {
          const ambigSet = new Set(vDef.ambiguousWith);
          const hits = row.stones.filter((s) => ambigSet.has(String(s.itemId || "").toLowerCase()));
          assert.strictEqual(hits.length, 1, `Ambiguity collision for ${rule.promptKey} on row ${row.rowIndex}`);
        }
      }
    }
  }

  // 11c. Multi-round variety for color-yellow (draws multiple distinct promptKey values)
  const yellowOnlyPool = [
    { id: "color-yellow", domain: "05_colors_measurement", tier: 1, label: "Yellow", spoken_text: "yellow", accepted_utterances: ["yellow"], confusable_with: [] },
    { id: "color-blue", domain: "05_colors_measurement", tier: 1, label: "Blue", spoken_text: "blue", accepted_utterances: ["blue"], confusable_with: [] },
  ];
  const yellowPromptKeys = new Set();
  const recentSet = new Set();
  const varRng = createSeededRng(42);
  for (let i = 0; i < 16; i++) {
    const r = buildRowRule(
      [{ itemId: yellowOnlyPool[0].id, item: yellowOnlyPool[0] }, { itemId: yellowOnlyPool[1].id, item: yellowOnlyPool[1] }],
      { tier: 1, rng: varRng, sessionItems: yellowOnlyPool, recentClueKeys: recentSet }
    );
    recentSet.add(r.targetItemId + "::" + r.promptKey);
    recentSet.add(r.promptKey);
    if (r.targetItemId === "color-yellow") yellowPromptKeys.add(r.promptKey);
  }
  assert.ok(yellowPromptKeys.size >= 2, `Expected >= 2 distinct promptKeys for color-yellow, got ${Array.from(yellowPromptKeys)}`);

  // 11d. Numeric num_before (Tier 2+) and num_between (Tier 3+)
  const n3 = { id: "num-digit-3", domain: "02_numbers_quantities", tier: 1, label: "3", display_token: "3", spoken_text: "three", accepted_utterances: ["3", "three"], confusable_with: [] };
  const n4 = { id: "num-digit-4", domain: "02_numbers_quantities", tier: 1, label: "4", display_token: "4", spoken_text: "four", accepted_utterances: ["4", "four"], confusable_with: [] };
  const n6 = { id: "num-digit-6", domain: "02_numbers_quantities", tier: 1, label: "6", display_token: "6", spoken_text: "six", accepted_utterances: ["6", "six"], confusable_with: [] };
  const n9 = { id: "num-digit-9", domain: "02_numbers_quantities", tier: 1, label: "9", display_token: "9", spoken_text: "nine", accepted_utterances: ["9", "nine"], confusable_with: [] };
  const seenNumRuleIds = new Set();
  for (let seed = 1; seed <= 40; seed++) {
    const r = buildRowRule(
      [{ itemId: n3.id, item: n3 }, { itemId: n6.id, item: n6 }, { itemId: n9.id, item: n9 }],
      { tier: 3, rng: createSeededRng(seed), sessionItems: [n3, n4, n6, n9] }
    );
    seenNumRuleIds.add(r.ruleId);
    if (r.ruleId === "num_before") {
      assert.strictEqual(r.targetItemId, "num-digit-3");
      assert.deepStrictEqual(r.audioSequence, ["prompt:trail_num_before", "item:num-digit-4"]);
    }
    if (r.ruleId === "num_between") {
      assert.strictEqual(r.targetItemId, "num-digit-6");
      assert.deepStrictEqual(r.audioSequence, ["prompt:trail_num_between", "item:num-digit-3", "prompt:trail_and", "item:num-digit-9"]);
    }
  }
  assert.ok(seenNumRuleIds.has("num_before"), "Expected num_before to be generated on Tier 2+");
  assert.ok(seenNumRuleIds.has("num_between"), "Expected num_between to be generated on Tier 3+");
}

// 13. Issue #152: Wobbling/Sinking Lily Pads, Mic-Gate Timer Pause, Splash Setbacks & Firefly Streaks
{
  const WEB_POC_DIR = path.join(ROOT, "web-poc");
  const APP_PATH = path.join(WEB_POC_DIR, "games", "stepping-stones", "app.js");
  const appMod = require(APP_PATH);

  // 13a. Tier-scaled padWobbleMs and padSinkMs
  for (const tier of [1, 2, 3, 4]) {
    assert.ok(TIER_CONFIG[tier].padWobbleMs > 0, `Tier ${tier} must define padWobbleMs`);
    assert.ok(
      TIER_CONFIG[tier].padSinkMs > TIER_CONFIG[tier].padWobbleMs,
      `Tier ${tier} padSinkMs must exceed padWobbleMs`
    );
  }
  assert.ok(
    TIER_CONFIG[1].padWobbleMs > TIER_CONFIG[2].padWobbleMs &&
      TIER_CONFIG[2].padWobbleMs > TIER_CONFIG[3].padWobbleMs &&
      TIER_CONFIG[3].padWobbleMs > TIER_CONFIG[4].padWobbleMs,
    "padWobbleMs must tighten from Tier 1 to Tier 4"
  );

  // 13b. Tier 1: mic-gate pause, steady -> wobble -> forgiving safety_log sink (no step-back)
  const t1Eng = createSteppingStonesEngine({ items: allDomainItems, tier: 1, voiceMatcher, seed: 1521 });
  t1Eng.start(1000);
  const t1Row0Target = t1Eng.getCurrentRow().stones.find((s) => s.isTarget);
  const t1Hop0 = t1Eng.handleUtterance(t1Row0Target.item.accepted_utterances[0], { nowMs: 1500 });
  assert.strictEqual(t1Hop0.action, "step");
  assert.strictEqual(t1Hop0.streak, 1);
  assert.strictEqual(t1Hop0.fireflies, 1);
  assert.strictEqual(t1Eng.getState().currentRowIndex, 1);

  // Timer must pause completely while paused/micGated === true
  assert.deepStrictEqual(t1Eng.tick(1500 + 25000, { paused: true }), []);
  assert.strictEqual(t1Eng.getState().padPhase, "steady");
  assert.strictEqual(t1Eng.getState().padElapsedMs, 0);

  // Advance to wobble threshold
  const t1WobbleEvs = t1Eng.tick(1500 + 25000 + TIER_CONFIG[1].padWobbleMs);
  assert.strictEqual(t1WobbleEvs.length, 1);
  assert.strictEqual(t1WobbleEvs[0].type, "pad_wobble");
  assert.strictEqual(t1WobbleEvs[0].sfx, "pad_wobble");
  assert.strictEqual(t1Eng.getState().padPhase, "wobble");

  // Advance remaining time to sink -> Tier 1 safety_log rescue on same row
  const t1SinkDelta = TIER_CONFIG[1].padSinkMs - TIER_CONFIG[1].padWobbleMs;
  const t1SinkEvs = t1Eng.tick(1500 + 25000 + TIER_CONFIG[1].padWobbleMs + t1SinkDelta);
  assert.strictEqual(t1SinkEvs.length, 1);
  assert.strictEqual(t1SinkEvs[0].type, "pad_sink");
  assert.strictEqual(t1SinkEvs[0].consequence, "safety_log");
  assert.strictEqual(t1SinkEvs[0].sfx, "river_splash");
  assert.strictEqual(t1Eng.getState().currentRowIndex, 1, "Tier 1 sink must keep frog on same row");
  assert.strictEqual(t1Eng.getState().safetyLogActive, true, "Tier 1 sink must activate safety log");
  assert.strictEqual(t1Eng.getState().streak, 0, "Sink must reset dry-feet streak");
  assert.strictEqual(t1Eng.getState().micGated, true, "Tier 1 safety-log hint must gate mic");

  // 13c. Tier 2: steady -> wobble -> step_back sink + wrong-stone splash penalty & streak reset
  const t2Eng = createSteppingStonesEngine({ items: allDomainItems, tier: 2, voiceMatcher, seed: 1522 });
  t2Eng.start(1000);
  const t2r0 = t2Eng.getCurrentRow().stones.find((s) => s.isTarget);
  t2Eng.handleUtterance(t2r0.item.accepted_utterances[0], { nowMs: 1400 });
  const t2r1 = t2Eng.getCurrentRow().stones.find((s) => s.isTarget);
  const t2Hop1 = t2Eng.handleUtterance(t2r1.item.accepted_utterances[0], { nowMs: 1900 });
  assert.strictEqual(t2Hop1.streak, 2);
  assert.strictEqual(t2Hop1.fireflies, 2);
  assert.strictEqual(t2Hop1.bonusSfx, "firefly_chime");
  assert.strictEqual(t2Eng.getState().currentRowIndex, 2);

  // Wrong stone splash resets streak and nudges padElapsedMs forward
  const t2r2Wrong = t2Eng.getCurrentRow().stones.find((s) => !s.isTarget);
  const t2Splash = t2Eng.handleUtterance(t2r2Wrong.item.accepted_utterances[0], { nowMs: 2200 });
  assert.strictEqual(t2Splash.action, "splash");
  assert.strictEqual(t2Eng.getState().streak, 0);
  assert.ok(t2Eng.getState().padElapsedMs >= TIER_CONFIG[2].padSplashPenaltyMs);

  // Remaining time to sink -> steps currentRowIndex back from 2 to 1
  const t2SinkEvs = t2Eng.tick(2200 + TIER_CONFIG[2].padSinkMs);
  assert.strictEqual(t2SinkEvs.length, 1);
  assert.strictEqual(t2SinkEvs[0].type, "pad_sink");
  assert.strictEqual(t2SinkEvs[0].consequence, "step_back");
  assert.strictEqual(t2SinkEvs[0].fromRowIndex, 2);
  assert.strictEqual(t2SinkEvs[0].nextRowIndex, 1);
  assert.strictEqual(t2Eng.getState().currentRowIndex, 1, "Tier 2 sink must step frog back 1 stone");
  assert.strictEqual(t2Eng.getState().stars, 1, "Tier 2 step-back must decrement stars by 1");
  assert.strictEqual(t2Eng.getState().streak, 0);

  // 13d. Clean Dry-Feet Crossing sets dryFeetCrossing === true and renders badge + firefly HUD
  const cleanEng = createSteppingStonesEngine({ items: allDomainItems, tier: 2, voiceMatcher, seed: 1523 });
  cleanEng.start(1000);
  let tClean = 1400;
  let lastCleanStep = null;
  while (cleanEng.getState().status === "playing") {
    const target = cleanEng.getCurrentRow().stones.find((s) => s.isTarget);
    lastCleanStep = cleanEng.handleUtterance(target.item.accepted_utterances[0], { nowMs: tClean });
    tClean += 500;
  }
  assert.strictEqual(lastCleanStep.dryFeetCrossing, true, "Zero-splash/zero-sink crossing must set dryFeetCrossing");
  assert.strictEqual(cleanEng.getState().fireflies, 4);
  assert.strictEqual(cleanEng.getState().bestStreak, 4);

  // 13e. New offline SFX registered in assets/manifest.json and present on disk
  const assetsManifest = JSON.parse(fs.readFileSync(path.join(ROOT, "assets", "manifest.json"), "utf8"));
  for (const sfxKey of ["pad_wobble", "firefly_chime"]) {
    assert.ok(assetsManifest.sfx && assetsManifest.sfx[sfxKey], `assets/manifest.json missing SFX "${sfxKey}"`);
    assert.ok(fs.existsSync(path.join(ROOT, assetsManifest.sfx[sfxKey].path)), `Missing SFX file on disk for "${sfxKey}"`);
  }

  // 13f. Controller DOM wiring for wobble bubbles, step-back perch sync, and Dry-Feet badge (strict CSP)
  const appSrc = fs.readFileSync(APP_PATH, "utf8");
  assert.strictEqual(/\bstyle\s*=/i.test(appSrc), false, "stepping-stones/app.js must contain zero inline style= attributes");
  assert.ok(appSrc.includes("trail-firefly-hud"), "app.js must render .trail-firefly-hud");
  assert.ok(appSrc.includes("trail-dry-feet-badge"), "app.js must render .trail-dry-feet-badge");
  assert.ok(appSrc.includes("trail-wobble-bubbles"), "app.js must render .trail-wobble-bubbles");
}

// 14. Issue #158: Concise Cloze Prompts, 10 Clues/Color, Expanded Shapes & Basic Number Variety, Hardened Ambiguity Guards
{
  const {
    COLOR_CLUE_VARIANTS,
    SHAPE_CLUE_VARIANTS,
    NUMBER_FACT_CLUES,
  } = require(path.join(ROOT, "web-poc", "games", "stepping-stones", "engine.js"));
  const { TRAIL_PROMPT_DEFS } = require(path.join(ROOT, "scripts", "generate-stepping-stones-audio.js"));
  const assetsManifest = JSON.parse(fs.readFileSync(path.join(ROOT, "assets", "manifest.json"), "utf8"));

  // 14a. Every color has >= 10 concise cloze clues with >= 4 single-color clues and no verbose preambles
  for (const [colorId, variants] of Object.entries(COLOR_CLUE_VARIANTS)) {
    assert.ok(variants.length >= 10, `${colorId} must have >= 10 clue variants, got ${variants.length}`);
    const singleColorCount = variants.filter((v) => Array.isArray(v.ambiguousWith) && v.ambiguousWith.length === 1).length;
    assert.ok(singleColorCount >= 4, `${colorId} must have >= 4 strictly single-color clues, got ${singleColorCount}`);
    for (const v of variants) {
      assert.ok(Array.isArray(v.ambiguousWith) && v.ambiguousWith.includes(colorId), `${v.promptKey} ambiguousWith must include ${colorId}`);
      assert.strictEqual(/hop to the color of/i.test(v.clueText), false, `Verbose color preamble in ${v.promptKey}: ${v.clueText}`);
      assert.ok(v.clueText.split(/\s+/).length <= 4, `Color clue too verbose (${v.clueText}) for ${v.promptKey}`);
      assert.strictEqual(TRAIL_PROMPT_DEFS[v.promptKey], v.clueText, `TRAIL_PROMPT_DEFS text mismatch for ${v.promptKey}`);
      assert.ok(assetsManifest.prompts && assetsManifest.prompts[v.promptKey], `Missing manifest.json prompt for ${v.promptKey}`);
    }
  }

  // 14b. Every shape (including 3D shapes) has >= 3 concise clues with zero "Hop to the shape" or "shape shaped like"
  for (const [shapeId, variants] of Object.entries(SHAPE_CLUE_VARIANTS)) {
    assert.ok(variants.length >= 3, `${shapeId} must have >= 3 clue variants, got ${variants.length}`);
    for (const v of variants) {
      assert.ok(Array.isArray(v.ambiguousWith) && v.ambiguousWith.includes(shapeId), `${v.promptKey} ambiguousWith must include ${shapeId}`);
      assert.strictEqual(/hop to the shape|shape shaped like/i.test(v.clueText), false, `Verbose shape phrasing in ${v.promptKey}: ${v.clueText}`);
      assert.ok(v.clueText.split(/\s+/).length <= 5, `Shape clue too verbose (${v.clueText}) for ${v.promptKey}`);
      assert.strictEqual(TRAIL_PROMPT_DEFS[v.promptKey], v.clueText, `TRAIL_PROMPT_DEFS text mismatch for ${v.promptKey}`);
      assert.ok(assetsManifest.prompts && assetsManifest.prompts[v.promptKey], `Missing manifest.json prompt for ${v.promptKey}`);
    }
  }

  // 14c. Explicit Banana Yellow+Green anti-ambiguity regression test (500 seeds)
  const bananaVariant = COLOR_CLUE_VARIANTS["color-yellow"].find((v) => v.promptKey === "trail_color_yellow_banana");
  assert.ok(bananaVariant, "Missing trail_color_yellow_banana variant");
  assert.ok(bananaVariant.ambiguousWith.includes("color-green"), "Banana clue must mark color-green as ambiguous");
  const yellowStone = { id: "color-yellow", domain: "05_colors_measurement", tier: 1, label: "Yellow", spoken_text: "yellow", accepted_utterances: ["yellow"], confusable_with: [] };
  const greenStone = { id: "color-green", domain: "05_colors_measurement", tier: 1, label: "Green", spoken_text: "green", accepted_utterances: ["green"], confusable_with: [] };
  for (let seed = 1; seed <= 500; seed++) {
    const r = buildRowRule(
      [{ itemId: yellowStone.id, item: yellowStone }, { itemId: greenStone.id, item: greenStone }],
      { tier: 1, rng: createSeededRng(seed), sessionItems: [yellowStone, greenStone] }
    );
    assert.notStrictEqual(r.promptKey, "trail_color_yellow_banana", `Banana clue must never pair yellow + green (seed=${seed})`);
  }

  // 14d. Number facts & Tier 1 variety (beyond num_bigger / num_smaller) + concise number prompts
  for (const [numKey, list] of Object.entries(NUMBER_FACT_CLUES)) {
    for (const f of list) {
      assert.strictEqual(TRAIL_PROMPT_DEFS[f.promptKey], f.clueText, `TRAIL_PROMPT_DEFS text mismatch for ${f.promptKey}`);
      assert.ok(assetsManifest.prompts && assetsManifest.prompts[f.promptKey], `Missing manifest.json prompt for ${f.promptKey}`);
    }
  }
  for (const numPromptKey of ["trail_num_bigger", "trail_num_biggest", "trail_num_smaller", "trail_num_smallest", "trail_num_after", "trail_num_before", "trail_num_between", "trail_num_plus_one", "trail_num_minus_one"]) {
    assert.ok(TRAIL_PROMPT_DEFS[numPromptKey], `Missing TRAIL_PROMPT_DEFS entry for ${numPromptKey}`);
    assert.strictEqual(/hop to the/i.test(TRAIL_PROMPT_DEFS[numPromptKey]), false, `Verbose number prompt for ${numPromptKey}`);
  }
  const n1 = { id: "num-digit-1", domain: "02_numbers_quantities", tier: 1, label: "1", display_token: "1", spoken_text: "one", accepted_utterances: ["1", "one"], confusable_with: [] };
  const n2 = { id: "num-digit-2", domain: "02_numbers_quantities", tier: 1, label: "2", display_token: "2", spoken_text: "two", accepted_utterances: ["2", "two"], confusable_with: [] };
  const n5 = { id: "num-digit-5", domain: "02_numbers_quantities", tier: 1, label: "5", display_token: "5", spoken_text: "five", accepted_utterances: ["5", "five"], confusable_with: [] };
  const tier1RuleIds = new Set();
  for (let seed = 1; seed <= 80; seed++) {
    const r = buildRowRule(
      [{ itemId: n2.id, item: n2 }, { itemId: n5.id, item: n5 }],
      { tier: 1, rng: createSeededRng(seed), sessionItems: [n1, n2, n5] }
    );
    tier1RuleIds.add(r.ruleId);
  }
  assert.ok(tier1RuleIds.has("num_after"), "Expected num_after on Tier 1");
  assert.ok(Array.from(tier1RuleIds).some((id) => id.startsWith("num_fact_")), "Expected real-world number fact clues on Tier 1");
}

// 15. Issue #181: Permanent spoken-clue placeholder regression guard (all 185 trail_*.wav clips) & SW v61 lockstep
{
  const { TRAIL_PROMPT_DEFS } = require(path.join(ROOT, "scripts", "generate-stepping-stones-audio.js"));
  const assetsManifest = JSON.parse(fs.readFileSync(path.join(ROOT, "assets", "manifest.json"), "utf8"));
  const attribution = JSON.parse(fs.readFileSync(path.join(ROOT, "assets", "ATTRIBUTION.json"), "utf8"));
  const attrByPath = new Map((attribution.assets || []).map((entry) => [entry.path, entry]));

  const trailKeys = Object.keys(TRAIL_PROMPT_DEFS).filter((k) => k.startsWith("trail_"));
  assert.ok(trailKeys.length >= 185, `Issue #181: expected >= 185 trail_* prompt keys, got ${trailKeys.length}`);

  for (const key of trailKeys) {
    const relPath = `assets/audio/prompts/${key}.wav`;
    const absPath = path.join(ROOT, "assets", "audio", "prompts", `${key}.wav`);
    assert.ok(fs.existsSync(absPath), `Issue #181: missing trail prompt audio file on disk: ${relPath}`);

    const sizeBytes = fs.statSync(absPath).size;
    assert.ok(
      sizeBytes > 10000,
      `Issue #181: ${relPath} is ${sizeBytes} bytes (<= 10,000 bytes; likely 8,044-byte procedural tone placeholder)`
    );

    const manifestEntry = assetsManifest.prompts && assetsManifest.prompts[key];
    assert.ok(manifestEntry, `Issue #181: missing assets/manifest.json prompts entry for ${key}`);
    assert.ok(
      typeof manifestEntry.duration_ms === "number" && manifestEntry.duration_ms > 300,
      `Issue #181: ${key} has duration_ms=${manifestEntry.duration_ms} (expected > 300 ms in assets/manifest.json)`
    );

    const attrEntry = attrByPath.get(relPath);
    assert.ok(attrEntry, `Issue #181: missing assets/ATTRIBUTION.json entry for ${relPath}`);
    assert.notStrictEqual(
      attrEntry.creation_method,
      "procedural_tone_fallback",
      `Issue #181: ${relPath} must not use creation_method === "procedural_tone_fallback" in assets/ATTRIBUTION.json`
    );
  }

  const versionJs181 = fs.readFileSync(path.join(ROOT, "web-poc", "core", "version.js"), "utf8");
  const swJs181 = fs.readFileSync(path.join(ROOT, "web-poc", "sw.js"), "utf8");
  const indexHtml181 = fs.readFileSync(path.join(ROOT, "web-poc", "index.html"), "utf8");
  const swVerMatch181 = versionJs181.match(/apps4kids-webpoc-v(\d+)/);
  const swVerNum181 = swVerMatch181 ? Number(swVerMatch181[1]) : 0;
  assert.ok(
    swVerNum181 >= 61 &&
      swJs181.includes(`apps4kids-webpoc-v${swVerNum181}`) &&
      (indexHtml181.match(new RegExp(`SW v${swVerNum181}`, "g")) || []).length >= 2,
    "Issue #181: SW cache version must be bumped in lockstep (>= SW v61) across version.js, sw.js, and index.html"
  );
}

console.log("STEPPING STONES RULE-DRIVEN RIVER CROSSING TESTS PASSED | domains=3 tiers=1..4");
