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

// 8. Multi-Game Launcher, Stepping-Stones UI Controller, HTML/CSS & Offline SW Wiring (Issue #42)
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
  assert.deepStrictEqual(
    trailGame.supported_domains.slice().sort(),
    ["02_numbers_quantities", "04_shapes_spatial", "05_colors_measurement"]
  );
  assert.deepStrictEqual(trailGame.supported_tiers, [1, 2, 3, 4]);

  const sessionCfg = launcher.buildSessionConfig(manifest, {
    gameId: "stepping-stones",
    domains: ["02_numbers_quantities", "04_shapes_spatial"],
    tier: 2,
  });
  assert.strictEqual(sessionCfg.gameId, "stepping-stones");
  assert.strictEqual(sessionCfg.tier, 2);
  assert.deepStrictEqual(sessionCfg.domains, ["02_numbers_quantities", "04_shapes_spatial"]);

  const appMod = require(APP_PATH);
  assert.strictEqual(typeof appMod.createController, "function", "stepping-stones/app.js must export createController");
  assert.strictEqual(typeof appMod.computeMaxStars, "function", "stepping-stones/app.js must export computeMaxStars");

  const sfxPlayed = [];
  const hintsPlayed = [];
  let winInfo = null;
  let stopCalled = false;
  let gated = false;

  const ctrl = appMod.createController({
    engineMod,
    voiceMatcher,
    boardEl: null,
    dryRunBarEl: null,
    getAssetsManifest: () => ({ items: {} }),
    getRecognizer: () => null,
    isPromptMicGated: () => gated,
    renderStars: () => {},
    setMicIndicator: () => {},
    playSfx: (k) => sfxPlayed.push(k),
    playHintSequence: (seq) => hintsPlayed.push(seq),
    onRoundWin: (stars, maxStars) => {
      winInfo = { stars, maxStars };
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
  assert.ok(createdEngine, "createEngineForSession must return an engine instance");
  ctrl.startRound(1000);

  // Prompt mic-gating blocks utterance forwarding
  gated = true;
  const gatedOut = ctrl.handleUtterance("one", 1100);
  assert.strictEqual(gatedOut.action, "ignored_mic_gated");
  gated = false;

  // Muddy splash triggers duck_down without advancing row
  const row0 = ctrl.getEngine().getCurrentRow();
  const muddy = row0.stones.find((s) => s.kind === "muddy");
  assert.ok(muddy, "Tier 2 row 0 must include a muddy stone");
  const splashOut = ctrl.handleUtterance(muddy.item.accepted_utterances[0], 1200);
  assert.strictEqual(splashOut.action, "splash");
  assert.ok(sfxPlayed.includes("duck_down"), "Muddy splash must play duck_down SFX");

  // Complete all rows to trigger onRoundWin
  let now = 1500;
  while (ctrl.getEngine().getState().status === "playing") {
    const r = ctrl.getEngine().getCurrentRow();
    const target = r.stones.find((s) => s.kind !== "muddy");
    ctrl.handleUtterance(target.item.accepted_utterances[0], now);
    now += 500;
  }
  assert.ok(sfxPlayed.includes("bop"), "Safe/bonus step must play bop SFX");
  assert.ok(winInfo && winInfo.stars >= 4 && winInfo.maxStars >= winInfo.stars, "Round completion must invoke onRoundWin with stars");

  // Idle tick hint + stop command
  ctrl.startRound(10000);
  const idleEvs = ctrl.handleTick(10000 + TIER_CONFIG[2].idleHintMs);
  assert.strictEqual(idleEvs.length, 1);
  assert.strictEqual(hintsPlayed.length, 1);
  ctrl.finishHintPlayback(10000 + TIER_CONFIG[2].idleHintMs + 1000);
  ctrl.handleUtterance("stop", 30000);
  assert.strictEqual(stopCalled, true, "Stop voice command must invoke onStopCommand");

  // Static HTML, CSS, and app.js offline/wiring invariants
  const html = fs.readFileSync(path.join(WEB_POC_DIR, "index.html"), "utf8");
  assert.ok(html.includes('id="trailBoard"'), "web-poc/index.html must include #trailBoard");
  assert.ok(html.includes("./games/stepping-stones/engine.js"), "web-poc/index.html must load stepping-stones/engine.js");
  assert.ok(html.includes("./games/stepping-stones/app.js"), "web-poc/index.html must load stepping-stones/app.js");

  const css = fs.readFileSync(path.join(WEB_POC_DIR, "styles.css"), "utf8");
  assert.ok(css.includes(".trail-board"), "web-poc/styles.css must define .trail-board styles");
  assert.ok(css.includes(".trail-row"), "web-poc/styles.css must define .trail-row styles");
  assert.ok(css.includes(".trail-stone"), "web-poc/styles.css must define .trail-stone styles");

  const appSrc = fs.readFileSync(APP_PATH, "utf8");
  assert.strictEqual(/https?:\/\//i.test(appSrc), false, "stepping-stones/app.js must contain zero external URLs");
  assert.ok(
    appSrc.includes("filterItemsForSession(") && appSrc.includes("domains"),
    "stepping-stones/app.js must pass explicit sessionConfig.domains to filterItemsForSession()"
  );
}

// 9. Stepping Stones Polish & Cleanup Regressions (Issue #51)
{
  const allActiveItems = SUPPORTED_DOMAINS.flatMap((d) => loadDomainItems(d));
  const explicitAll = filterItemsForSession(allActiveItems, SUPPORTED_DOMAINS, 1);
  const defaultUndefined = filterItemsForSession(allActiveItems, undefined, 1);
  const defaultEmpty = filterItemsForSession(allActiveItems, [], 1);

  assert.ok(defaultUndefined.length > 0, "filterItemsForSession(items, undefined, 1) must return non-empty items");
  assert.ok(defaultEmpty.length > 0, "filterItemsForSession(items, [], 1) must return non-empty items");
  assert.strictEqual(
    defaultUndefined.length,
    explicitAll.length,
    "Omitted domains must match explicit SUPPORTED_DOMAINS pool"
  );
  assert.strictEqual(
    defaultEmpty.length,
    explicitAll.length,
    "Empty domains array must match explicit SUPPORTED_DOMAINS pool"
  );

  const normalizeKey = (d) => String(d || "").trim().toLowerCase().replace(/^\d+_/, "");
  for (const label of ["undefined", "empty"]) {
    const pool = label === "undefined" ? defaultUndefined : defaultEmpty;
    const foundDomains = new Set(pool.map((it) => normalizeKey(it.domain || it.domain_id)));
    for (const expectedDomain of SUPPORTED_DOMAINS) {
      assert.ok(
        foundDomains.has(normalizeKey(expectedDomain)),
        `filterItemsForSession (${label} domains) must include normalized items for ${expectedDomain}`
      );
    }
  }

  const appSrc = fs.readFileSync(path.join(ROOT, "web-poc", "games", "stepping-stones", "app.js"), "utf8");
  assert.ok(
    appSrc.includes('state.status === "round_complete"'),
    'stepping-stones/app.js renderBoard() must check state.status === "round_complete"'
  );
  assert.strictEqual(
    appSrc.includes('state.status === "won"'),
    false,
    'stepping-stones/app.js must not check state.status === "won"'
  );
}

// 11. Issue #62 — Canonical concept-equivalence prevents duplicate forms in the same row
{
  assert.strictEqual(
    typeof engineMod.getCanonicalConceptKey,
    "function",
    "stepping-stones/engine.js must export getCanonicalConceptKey"
  );

  const num4Digit = {
    id: "num-digit-4",
    domain: "02_numbers_quantities",
    tier: 1,
    label: "4",
    display_token: "4",
    accepted_utterances: ["4"],
    confusable_with: [],
  };
  const num4Dots = {
    id: "qty-dots-4",
    domain: "02_numbers_quantities",
    tier: 1,
    label: "4 dots",
    accepted_utterances: ["four dots"],
    confusable_with: [],
  };
  const num4Fingers = {
    id: "qty-fingers-4",
    domain: "02_numbers_quantities",
    tier: 1,
    label: "Four fingers",
    accepted_utterances: ["four fingers"],
    confusable_with: [],
  };
  const num3Digit = {
    id: "num-digit-3",
    domain: "02_numbers_quantities",
    tier: 1,
    label: "3",
    display_token: "3",
    accepted_utterances: ["3", "three"],
    confusable_with: [],
  };

  assert.strictEqual(engineMod.getCanonicalConceptKey(num4Digit), "num:4");
  assert.strictEqual(engineMod.getCanonicalConceptKey(num4Dots), "num:4");
  assert.strictEqual(engineMod.getCanonicalConceptKey(num4Fingers), "num:4");
  assert.strictEqual(engineMod.isConfusablePair(num4Digit, num4Dots), true);
  assert.strictEqual(engineMod.isConfusablePair(num4Dots, num4Fingers), true);
  assert.strictEqual(engineMod.isConfusablePair(num4Digit, num3Digit), false);

  const trailEng = engineMod.createSteppingStonesEngine({
    items: [num4Digit, num4Dots, num4Fingers, num3Digit],
    tier: 1,
    voiceMatcher,
    seed: 123,
  });
  const state = trailEng.start(0);
  for (const row of state.trail) {
    const keys = row.stones.map((s) => engineMod.getCanonicalConceptKey(s.item));
    const uniqueKeys = new Set(keys);
    assert.strictEqual(
      uniqueKeys.size,
      keys.length,
      `Stepping Stones row ${row.rowIndex} must not contain duplicate concepts: ${keys.join(", ")}`
    );
  }
}

console.log("STEPPING STONES ENGINE & UI WIRING TESTS PASSED | domains=3 tiers=1..4");
