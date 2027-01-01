#!/usr/bin/env node
"use strict";

const assert = require("assert");
const fs = require("fs");
const path = require("path");

const ROOT = path.resolve(__dirname, "..");
const WEB_POC_DIR = path.join(ROOT, "web-poc");
const launcher = require(path.join(WEB_POC_DIR, "launcher.js"));
const engineMod = require(path.join(WEB_POC_DIR, "games", "whack-a-mole", "engine.js"));
const voiceMatcher = require(path.join(WEB_POC_DIR, "shared", "voice-matcher.js"));

// 1. Exports contract
assert.strictEqual(typeof launcher.getEligibleGames, "function");
assert.strictEqual(typeof launcher.getEligibleSkills, "function");
assert.strictEqual(typeof launcher.buildSessionConfig, "function");
assert.strictEqual(typeof engineMod.createWhackAMoleEngine, "function");
assert.strictEqual(typeof engineMod.isConfusablePair, "function");
assert.strictEqual(typeof engineMod.filterItemsForSession, "function");
assert.ok(engineMod.TIER_CONFIG && engineMod.TIER_CONFIG[1] && engineMod.TIER_CONFIG[4]);

// 2. Two-way manifest-driven launcher flows (Skill -> Games & Game -> Skills)
{
  const manifestPath = path.join(WEB_POC_DIR, "games.manifest.json");
  assert.ok(fs.existsSync(manifestPath), "Missing web-poc/games.manifest.json");
  const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
  assert.strictEqual(manifest.schema_version, 1);

  // Path A: Skill -> Games
  const gamesForNumbers = launcher.getEligibleGames(manifest, ["02_numbers_quantities"], 1);
  assert.strictEqual(gamesForNumbers.length, 7, "Active Numbers domain must return all 7 active game entries including Veggie Squad");
  assert.deepStrictEqual(
    gamesForNumbers.map((g) => g.id).sort(),
    ["fact-bubble-shooter", "memory-match", "rhythm-match", "sequence-snake", "stepping-stones", "veggie-squad", "whack-a-mole"]
  );

  const gamesForBoth = launcher.getEligibleGames(
    manifest,
    ["02_numbers_quantities", "05_colors_measurement"],
    2
  );
  assert.strictEqual(gamesForBoth.length, 7, "Numbers + Colors must return all 7 active game entries");

  const gamesForInactive = launcher.getEligibleGames(manifest, ["01_letters"], 1);
  assert.strictEqual(gamesForInactive.length, 0, "Inactive domains must return no eligible games");

  const gamesForShapes = launcher.getEligibleGames(manifest, ["04_shapes_spatial"], 1);
  assert.strictEqual(gamesForShapes.length, 7, "Active 04_shapes_spatial domain must return all 7 active game entries");
  assert.deepStrictEqual(
    gamesForShapes.map((g) => g.id).sort(),
    ["fact-bubble-shooter", "memory-match", "rhythm-match", "sequence-snake", "stepping-stones", "veggie-squad", "whack-a-mole"]
  );

  // Path B: Game -> Skills
  const skills = launcher.getEligibleSkills(manifest, "whack-a-mole");
  assert.deepStrictEqual(
    skills.domains.map((d) => d.id).sort(),
    ["02_numbers_quantities", "04_shapes_spatial", "05_colors_measurement"]
  );
  assert.deepStrictEqual(skills.tiers, [1, 2, 3, 4]);

  const trailSkills = launcher.getEligibleSkills(manifest, "stepping-stones");
  assert.ok(trailSkills.game && trailSkills.game.id === "stepping-stones");
  assert.deepStrictEqual(
    trailSkills.domains.map((d) => d.id).sort(),
    ["02_numbers_quantities", "04_shapes_spatial", "05_colors_measurement"]
  );
  assert.deepStrictEqual(trailSkills.tiers, [1, 2, 3, 4]);

  // Session config validation
  const cfg = launcher.buildSessionConfig(manifest, {
    gameId: "whack-a-mole",
    domains: ["02_numbers_quantities", "05_colors_measurement"],
    tier: 1,
  });
  assert.strictEqual(cfg.gameId, "whack-a-mole");
  assert.strictEqual(cfg.tier, 1);
  assert.strictEqual(cfg.domains.length, 2);
}

// 3. Difficulty tier timer & concurrency scaling
{
  const t1 = engineMod.TIER_CONFIG[1];
  const t2 = engineMod.TIER_CONFIG[2];
  const t3 = engineMod.TIER_CONFIG[3];
  const t4 = engineMod.TIER_CONFIG[4];
  assert.ok(t1.dwellMs > t2.dwellMs, "Tier 1 dwell time must be more lenient than Tier 2");
  assert.ok(t2.dwellMs > t3.dwellMs, "Tier 2 dwell time must be more lenient than Tier 3");
  assert.ok(t3.dwellMs > t4.dwellMs, "Tier 3 dwell time must be more lenient than Tier 4");
  assert.ok(t1.maxSimultaneousMoles <= t3.maxSimultaneousMoles, "Concurrency scales with tier");
  assert.strictEqual(t1.maxRetriesBeforeHint, 2, "Default retries before gentle hint must be 2");
}

// 4. Anti-confusion spawner: explicit confusable_with AND dynamic utterance-overlap exclusion
{
  const itemA = {
    id: "num-digit-1",
    tier: 1,
    accepted_utterances: ["one", "1"],
    confusable_with: ["num-digit-7"],
  };
  const itemB = {
    id: "num-digit-7",
    tier: 1,
    accepted_utterances: ["seven", "7"],
    confusable_with: [],
  };
  const itemOrd1 = {
    id: "num-ordinal-1st",
    tier: 3,
    accepted_utterances: ["first", "one"],
    confusable_with: [],
  };
  const itemColorRed = {
    id: "color-red",
    tier: 1,
    accepted_utterances: ["red"],
    confusable_with: [],
  };

  assert.strictEqual(
    engineMod.isConfusablePair(itemA, itemB),
    true,
    "Symmetric confusable_with must block co-spawning"
  );
  assert.strictEqual(
    engineMod.isConfusablePair(itemB, itemA),
    true,
    "Reverse confusable_with lookup must also block co-spawning"
  );
  assert.strictEqual(
    engineMod.isConfusablePair(itemA, itemOrd1),
    true,
    "Dynamic utterance overlap ('one') must block co-spawning even without confusable_with"
  );
  assert.strictEqual(
    engineMod.isConfusablePair(itemA, itemColorRed),
    false,
    "Non-confusable items with disjoint utterances must be allowed together"
  );

  // Engine with ONLY two mutually confusable items must never spawn both simultaneously
  const confusableEngine = engineMod.createWhackAMoleEngine({
    items: [itemA, itemOrd1],
    tier: 1,
    voiceMatcher,
    rng: () => 0,
  });
  confusableEngine.start(1000);
  confusableEngine.tick(1000);
  confusableEngine.tick(5000);
  assert.strictEqual(
    confusableEngine.getState().activeMoles.length,
    1,
    "Spawner must not co-spawn utterance-overlapping items"
  );
}

// 5. Multi-mole matching in ANY order + non-verbal bop SFX
{
  const pool = [
    { id: "color-red", tier: 1, accepted_utterances: ["red"], confusable_with: [] },
    { id: "num-digit-3", tier: 1, accepted_utterances: ["three", "tree"], confusable_with: [] },
    { id: "color-blue", tier: 1, accepted_utterances: ["blue"], confusable_with: [] },
  ];
  const eng = engineMod.createWhackAMoleEngine({
    items: pool,
    tier: 1,
    voiceMatcher,
    roundTargetBops: 4,
    rng: () => 0,
  });
  eng.start(0);
  eng.tick(0);
  eng.tick(2500);
  const active = eng.getState().activeMoles;
  assert.strictEqual(active.length, 2, "Tier 1 should spawn up to 2 simultaneous moles");

  // Name the SECOND spawned mole first (any-order bopping)
  const secondMole = active[1];
  const firstMole = active[0];
  const res1 = eng.handleUtterance(secondMole.item.accepted_utterances[0], { nowMs: 2600 });
  assert.strictEqual(res1.action, "bop");
  assert.strictEqual(res1.mole.itemId, secondMole.itemId);
  assert.strictEqual(res1.sfx, "bop", "Instant bop must trigger non-verbal 'bop' SFX");
  assert.strictEqual(eng.getState().bops, 1);

  // First mole must still be active and boppable next
  const stillThere = eng.getState().activeMoles.find((m) => m.itemId === firstMole.itemId);
  assert.ok(stillThere, "Other active mole must remain active after bopping a different mole");
  const res2 = eng.handleUtterance(firstMole.item.accepted_utterances[0], { nowMs: 2800 });
  assert.strictEqual(res2.action, "bop");
  assert.strictEqual(res2.mole.itemId, firstMole.itemId);
  assert.strictEqual(eng.getState().bops, 2);
}

// 6. 2-Retry -> Gentle Hint state machine + Mic-Gated self-bop protection
{
  const pool = [
    { id: "color-yellow", tier: 1, accepted_utterances: ["yellow"], confusable_with: [] },
    { id: "num-digit-5", tier: 1, accepted_utterances: ["five"], confusable_with: [] },
  ];
  const eng = engineMod.createWhackAMoleEngine({
    items: pool,
    tier: 1,
    voiceMatcher,
    rng: () => 0,
  });
  eng.start(1000);
  eng.tick(1000);
  eng.tick(3500);

  const oldest = eng.getState().activeMoles[0];
  const origDeadline = oldest.expiresAtMs;

  // Retry 1
  const r1 = eng.handleUtterance("banana", { nowMs: 4000 });
  assert.strictEqual(r1.action, "retry");
  assert.strictEqual(eng.getState().unrecognizedCount, 1);
  assert.strictEqual(eng.getState().micGated, false);

  // Retry 2 -> triggers gentle hint for oldest active mole & gates mic
  const r2 = eng.handleUtterance("elephant", { nowMs: 4500 });
  assert.strictEqual(r2.action, "hint");
  assert.strictEqual(r2.mole.itemId, oldest.itemId, "Hint must target oldest active mole");
  assert.deepStrictEqual(r2.audioSequence, ["prompt:hint_try_saying", `item:${oldest.itemId}`]);
  assert.strictEqual(eng.getState().micGated, true, "Mic must be gated during hint playback");
  assert.strictEqual(eng.getState().unrecognizedCount, 0);
  assert.ok(
    eng.getState().activeMoles[0].expiresAtMs > origDeadline,
    "Hint must grant grace time on oldest mole"
  );

  // Speaker echo while mic is gated must NOT trigger self-bop
  const echo = eng.handleUtterance(oldest.item.accepted_utterances[0], { nowMs: 4700 });
  assert.strictEqual(echo.action, "ignored_mic_gated");
  assert.strictEqual(eng.getState().bops, 0);

  // Finish hint playback -> mic ungated -> child's real voice now bops the mole
  eng.finishHintPlayback(5500);
  assert.strictEqual(eng.getState().micGated, false);
  const hit = eng.handleUtterance(oldest.item.accepted_utterances[0], { nowMs: 5800 });
  assert.strictEqual(hit.action, "bop");
  assert.strictEqual(hit.mole.itemId, oldest.itemId);
}

// 7. Gentle expiry ducks down & re-queues later with zero fail state
{
  const pool = [
    { id: "color-green", tier: 1, accepted_utterances: ["green"], confusable_with: [] },
    { id: "color-orange", tier: 1, accepted_utterances: ["orange"], confusable_with: [] },
  ];
  const eng = engineMod.createWhackAMoleEngine({
    items: pool,
    tier: 1,
    voiceMatcher,
    rng: () => 0,
  });
  eng.start(0);
  eng.tick(0);
  const firstId = eng.getState().activeMoles[0].itemId;
  const dwell = engineMod.TIER_CONFIG[1].dwellMs;

  const events = eng.tick(dwell + 500);
  const ducked = events.find((e) => e.type === "duck_down" && e.itemId === firstId);
  assert.ok(ducked, "Expired mole must emit gentle duck_down event");
  assert.strictEqual(eng.getState().status, "playing", "Expiry must never cause a game-over fail state");
  assert.ok(
    eng.getState().requeueIds.includes(firstId) ||
      eng.getState().activeMoles.some((m) => m.itemId === firstId),
    "Expired mole must be re-queued for later practice"
  );
}

// 8. Real vertical-slice integration (Numbers & Colors curriculum + assets/manifest.json)
{
  const numbersCore = JSON.parse(
    fs.readFileSync(path.join(ROOT, "preschool-curriculum", "core", "02_numbers_quantities.json"), "utf8")
  );
  const shapesCore = JSON.parse(
    fs.readFileSync(path.join(ROOT, "preschool-curriculum", "core", "04_shapes_spatial.json"), "utf8")
  );
  const colorsCore = JSON.parse(
    fs.readFileSync(path.join(ROOT, "preschool-curriculum", "core", "05_colors_measurement.json"), "utf8")
  );
  const assetManifest = JSON.parse(
    fs.readFileSync(path.join(ROOT, "assets", "manifest.json"), "utf8")
  );

  const combined = [
    ...numbersCore.items.map((it) => Object.assign({}, it, { domain: "02_numbers_quantities" })),
    ...shapesCore.items.map((it) => Object.assign({}, it, { domain: "04_shapes_spatial" })),
    ...colorsCore.items.map((it) => Object.assign({}, it, { domain: "05_colors_measurement" })),
  ];
  const tier1Items = engineMod.filterItemsForSession(
    combined,
    ["02_numbers_quantities", "04_shapes_spatial", "05_colors_measurement"],
    1
  );
  assert.ok(tier1Items.length >= 15, "Expected at least 15 Tier 1 Numbers, Shapes & Colors items");

  const shapesTier1 = engineMod.filterItemsForSession(combined, ["04_shapes_spatial"], 1);
  assert.ok(shapesTier1.length >= 5, "Expected at least 5 Tier 1 04_shapes_spatial items");
  const shapesEng = engineMod.createWhackAMoleEngine({
    items: shapesTier1,
    tier: 1,
    voiceMatcher,
    roundTargetBops: 1,
    rng: () => 0.1,
  });
  shapesEng.start(0);
  shapesEng.tick(0);
  const shapeMole = shapesEng.getState().activeMoles[0];
  assert.ok(shapeMole, "Expected an active 04_shapes_spatial mole");
  const shapeOut = shapesEng.handleUtterance(shapeMole.item.accepted_utterances[0], { nowMs: 200 });
  assert.strictEqual(shapeOut.action, "bop");

  const eng = engineMod.createWhackAMoleEngine({
    items: tier1Items,
    tier: 1,
    voiceMatcher,
    roundTargetBops: 5,
    rng: () => 0.1,
  });
  let now = 0;
  eng.start(now);
  for (let step = 0; step < 5; step++) {
    eng.tick(now);
    const mole = eng.getState().activeMoles[0];
    assert.ok(mole, "Expected an active mole");
    const assetEntry = assetManifest.items[mole.itemId];
    assert.ok(assetEntry && assetEntry.audio && assetEntry.visual && assetEntry.visual.svg, `Missing asset manifest entry for ${mole.itemId}`);
    const out = eng.handleUtterance(mole.item.accepted_utterances[0], { nowMs: now + 200 });
    assert.strictEqual(out.action, "bop");
    if (step === 4) {
      assert.strictEqual(out.roundComplete, true);
      assert.strictEqual(out.winSfx, "round_win");
    }
    now += 2000;
  }
  assert.strictEqual(eng.getState().status, "round_complete");
}

// 9. Offline-only & CSP/SW hygiene audit for web-poc/
{
  const requiredFiles = [
    "web-poc/index.html",
    "web-poc/core/shell.css",
    "web-poc/games/whack-a-mole/styles.css",
    "web-poc/sw.js",
    "web-poc/manifest.webmanifest",
    "web-poc/games.manifest.json",
    "web-poc/launcher.js",
    "web-poc/games/whack-a-mole/engine.js",
    "web-poc/games/whack-a-mole/app.js",
    "scripts/serve-web-poc.js",
  ];
  for (const rel of requiredFiles) {
    assert.ok(fs.existsSync(path.join(ROOT, rel)), `Missing required PoC file: ${rel}`);
  }

  const html = fs.readFileSync(path.join(WEB_POC_DIR, "index.html"), "utf8");
  assert.ok(html.includes("Content-Security-Policy"), "web-poc/index.html must declare CSP");
  assert.ok(html.includes("connect-src 'self'"), "CSP must lock connect-src to 'self'");

  const runtimeFiles = [
    "index.html",
    "core/shell.css",
    "games/whack-a-mole/styles.css",
    "sw.js",
    "launcher.js",
    "games/whack-a-mole/engine.js",
    "games/whack-a-mole/app.js",
  ];
  for (const rel of runtimeFiles) {
    const text = fs.readFileSync(path.join(WEB_POC_DIR, rel), "utf8");
    const externalUrlMatch = text.match(/https?:\/\/[^\s"'`<>]+/i);
    assert.strictEqual(
      externalUrlMatch,
      null,
      `Disallowed external runtime URL in web-poc/${rel}: ${externalUrlMatch ? externalUrlMatch[0] : ""}`
    );
  }

  const swMod9 = require(path.join(WEB_POC_DIR, "sw.js"));
  for (const asset of [
    "./index.html",
    "./core/shell.css",
    "./games/whack-a-mole/styles.css",
    "./games.manifest.json",
    "./launcher.js",
    "./shared/voice-matcher.js",
    "./games/whack-a-mole/engine.js",
    "./games/whack-a-mole/app.js",
  ]) {
    assert.ok(swMod9.PRECACHE_ASSETS.includes(asset), `Service Worker must precache ${asset}`);
  }
}

// 10. Mobile >=44px touch targets & compact-phone (375x667) collapsible (Soon) skill disclosure
{
  const pocCss = fs.readFileSync(path.join(WEB_POC_DIR, "core", "shell.css"), "utf8");
  const spikeCss = fs.readFileSync(path.join(WEB_POC_DIR, "spike-voice", "styles.css"), "utf8");
  const pocHtml = fs.readFileSync(path.join(WEB_POC_DIR, "index.html"), "utf8");
  const whackApp = fs.readFileSync(path.join(WEB_POC_DIR, "games", "whack-a-mole", "app.js"), "utf8");

  function assertMinHeightAtLeast44(css, selectorPattern, label) {
    const m = css.match(new RegExp(selectorPattern + "\\s*\\{([^}]*)\\}", "s"));
    assert.ok(m, `Missing CSS rule for ${label}`);
    const mh = m[1].match(/min-height\s*:\s*(\d+)px/i);
    const h = m[1].match(/(?:^|[;\s])height\s*:\s*(\d+)px/i);
    const px = mh ? Number(mh[1]) : h ? Number(h[1]) : 0;
    assert.ok(px >= 44, `${label} must enforce height/min-height >= 44px (found ${px}px)`);
  }

  assertMinHeightAtLeast44(pocCss, "\\.toggle-btn", "web-poc .toggle-btn");
  assertMinHeightAtLeast44(pocCss, "\\.chip", "web-poc .chip");
  assertMinHeightAtLeast44(pocCss, "\\.game-card", "web-poc .game-card");
  assertMinHeightAtLeast44(pocCss, "\\.primary-btn", "web-poc .primary-btn");
  assertMinHeightAtLeast44(pocCss, "\\.ghost-btn", "web-poc .ghost-btn");
  assertMinHeightAtLeast44(pocCss, "\\.exit-icon-btn", "web-poc .exit-icon-btn");
  assertMinHeightAtLeast44(pocCss, "\\.sim-btn", "web-poc .sim-btn");
  assertMinHeightAtLeast44(pocCss, "\\.soon-summary", "web-poc .soon-summary");

  const exitRule = pocCss.match(/\.exit-icon-btn\s*\{([^}]*)\}/s);
  assert.ok(exitRule, "Missing .exit-icon-btn rule");
  const exitW = exitRule[1].match(/min-width\s*:\s*(\d+)px/i) || exitRule[1].match(/(?:^|[;\s])width\s*:\s*(\d+)px/i);
  assert.ok(exitW && Number(exitW[1]) >= 44, ".exit-icon-btn must be >= 44px wide");

  assert.ok(
    /\.error-text:empty\s*\{[^}]*display\s*:\s*none\s*;/s.test(pocCss),
    "web-poc/styles.css must collapse empty .error-text to reduce 375x667 scroll burden"
  );

  assertMinHeightAtLeast44(spikeCss, "\\.btn", "spike-voice .btn");
  assertMinHeightAtLeast44(spikeCss, "\\.dry-run\\s+button", "spike-voice .dry-run button");

  // Collapsible <details> for disabled (Soon) skills, collapsed by default (no open attribute)
  assert.ok(
    /<details[^>]*id="soonDomainsDetails"[^>]*>/i.test(pocHtml),
    "web-poc/index.html must include #soonDomainsDetails collapsible disclosure"
  );
  const detailsTag = pocHtml.match(/<details[^>]*id="soonDomainsDetails"[^>]*>/i)[0];
  assert.ok(
    !/\bopen\b/i.test(detailsTag),
    "#soonDomainsDetails must be collapsed by default so active skills and CTA fit above the fold on 375x667"
  );
  assert.ok(
    pocHtml.includes('class="soon-summary"') && pocHtml.includes('id="soonDomainList"'),
    "web-poc/index.html must include .soon-summary and #soonDomainList inside #soonDomainsDetails"
  );
  const hostApp10 = fs.readFileSync(path.join(WEB_POC_DIR, "core", "shell", "host.js"), "utf8");
  assert.ok(
    hostApp10.includes("soonDomainsDetails") && hostApp10.includes("soonDomainList"),
    "core/shell/host.js must route disabled (Soon) domains into #soonDomainList / #soonDomainsDetails"
  );

  for (const [rel, text] of [
    ["web-poc/core/shell.css", pocCss],
    ["web-poc/spike-voice/styles.css", spikeCss],
  ]) {
    const ext = text.match(/https?:\/\/[^\s"'`<>)]+/i);
    assert.strictEqual(ext, null, `Disallowed external runtime URL in ${rel}: ${ext ? ext[0] : ""}`);
  }
}

// 11. Whack-a-Mole continuous Vosk waveform streaming & audio/mic session lifecycle guards (Issue #31)
{
  const hostApp11 = fs.readFileSync(path.join(WEB_POC_DIR, "core", "shell", "host.js"), "utf8");

  // 11a. Continuous waveform forwarding during stageB and playing in core/voice/voice-controller.js (no frameStats.rms >= vadThreshold cutoff; gated on idle and prompt mic-gate)
  const voiceControllerSrc = fs.readFileSync(path.join(WEB_POC_DIR, "core", "voice", "voice-controller.js"), "utf8");
  assert.ok(
    !voiceControllerSrc.includes("frameStats.rms >= vadThreshold"),
    "core/voice/voice-controller.js processAudioFrame must not gate recognizer.acceptWaveform on frameStats.rms >= vadThreshold (cuts off Vosk trailing silence)"
  );
  assert.ok(
    voiceControllerSrc.includes('(voicePhase === "stageB" || voicePhase === "playing")'),
    "core/voice/voice-controller.js processAudioFrame must forward waveforms only during active stageB or playing voicePhase (stopping on idle/#screenWin)"
  );
  assert.ok(
    voiceControllerSrc.includes("!gated") && hostApp11.includes("voiceController.isGated()"),
    "voice-controller.js and core/shell/host.js must gate microphone input while prompt mic-gate is active"
  );

  // 11b. Monotonic sessionToken cancellation guard across startCalibration, playHintSequence, and beginGameplay
  assert.ok(
    hostApp11.includes("let sessionToken = 0;") && hostApp11.includes("sessionToken += 1;"),
    "core/shell/host.js must maintain a monotonic sessionToken incremented on teardownSession and startCalibration"
  );
  assert.ok(
    hostApp11.includes("myToken !== sessionToken"),
    "Async steps in startCalibration, playHintSequence, and beginGameplay must abort when myToken !== sessionToken"
  );

  // 11c. Close leaked audioCtx via audioEngine.close() if getUserMedia or predecodeSfxBuffers rejects during startCalibration
  assert.ok(
    /catch\s*\(_err\)\s*\{[\s\S]*?audioEngine\.close\(\)/m.test(hostApp11),
    "startCalibration catch block must call audioEngine.close() when getUserMedia fails"
  );

  // 11d. core/audio/audio-engine.js resolves any in-flight playAudioRel Promise via activeAudioFinish on stopPlayback()/close()
  const audioEngineSrc = fs.readFileSync(path.join(WEB_POC_DIR, "core", "audio", "audio-engine.js"), "utf8");
  assert.ok(
    audioEngineSrc.includes("let activeAudioFinish = null;") &&
      audioEngineSrc.includes("const finishFn = activeAudioFinish;"),
    "core/audio/audio-engine.js must invoke activeAudioFinish so pending playAudioRel Promises resolve cleanly on Exit/Back"
  );
  assert.ok(
    hostApp11.includes("audioEngine.close();"),
    "teardownSession must delegate audio teardown to audioEngine.close()"
  );
}

// 12. Launcher .flow-toggle ARIA tab roles & .soon-summary disclosure indicator (Issue #33)
{
  const pocHtml = fs.readFileSync(path.join(WEB_POC_DIR, "index.html"), "utf8");
  const pocCss = fs.readFileSync(path.join(WEB_POC_DIR, "core", "shell.css"), "utf8");
  const whackApp = fs.readFileSync(path.join(WEB_POC_DIR, "games", "whack-a-mole", "app.js"), "utf8");

  // 12a. Initial ARIA role="tab" and aria-selected on #flowSkillBtn / #flowGameBtn
  const skillBtnTag = pocHtml.match(/<button[^>]*id="flowSkillBtn"[^>]*>/i);
  const gameBtnTag = pocHtml.match(/<button[^>]*id="flowGameBtn"[^>]*>/i);
  assert.ok(skillBtnTag, "web-poc/index.html must contain #flowSkillBtn");
  assert.ok(gameBtnTag, "web-poc/index.html must contain #flowGameBtn");
  assert.ok(
    /\brole="tab"/i.test(skillBtnTag[0]) && /\baria-selected="true"/i.test(skillBtnTag[0]),
    '#flowSkillBtn must declare role="tab" and aria-selected="true" initially'
  );
  assert.ok(
    /\brole="tab"/i.test(gameBtnTag[0]) && /\baria-selected="false"/i.test(gameBtnTag[0]),
    '#flowGameBtn must declare role="tab" and aria-selected="false" initially'
  );

  // 12b. Dynamic aria-selected updates inside renderSetup()
  const hostApp12 = fs.readFileSync(path.join(WEB_POC_DIR, "core", "shell", "host.js"), "utf8");
  assert.ok(
    hostApp12.includes('els.flowSkillBtn.setAttribute("aria-selected"') &&
      hostApp12.includes('els.flowGameBtn.setAttribute("aria-selected"'),
    'renderSetup() in core/shell/host.js must dynamically update aria-selected on #flowSkillBtn and #flowGameBtn'
  );

  // 12c. Cross-browser .soon-summary disclosure chevron rotating when details[open]
  assert.ok(
    /\.soon-summary::before\s*\{[^}]*content\s*:/s.test(pocCss),
    "web-poc/styles.css must render an explicit .soon-summary::before disclosure indicator"
  );
  assert.ok(
    /\.soon-domains\[open\]\s*>\s*\.soon-summary::before\s*\{[^}]*rotate\(90deg\)/s.test(pocCss),
    "web-poc/styles.css must rotate .soon-summary::before by 90deg when .soon-domains[open]"
  );
  assert.ok(
    /\.soon-summary::-webkit-details-marker\s*\{[^}]*display\s*:\s*none\s*;/s.test(pocCss),
    "web-poc/styles.css must suppress duplicate WebKit/Safari native marker via ::-webkit-details-marker"
  );
}

// 13. Consolidated Whack-a-Mole (Version B Peek-then-Pop) critter hole visuals & unified engine reuse (Issue #56)
{
  const manifest = JSON.parse(fs.readFileSync(path.join(WEB_POC_DIR, "games.manifest.json"), "utf8"));
  const whackGame = manifest.games.find((g) => g.id === "whack-a-mole");
  const legacyGameB = manifest.games.find((g) => g.id === "whack-a-mole-b");
  assert.ok(whackGame, "games.manifest.json must include canonical whack-a-mole entry");
  assert.strictEqual(legacyGameB, undefined, "games.manifest.json must not include duplicate whack-a-mole-b entry");
  assert.strictEqual(whackGame.name, "Whack-a-Mole", "whack-a-mole must be titled Whack-a-Mole");
  assert.strictEqual(whackGame.variant, "b", "whack-a-mole must declare variant: 'b' (Peek-then-Pop)");
  assert.strictEqual(
    manifest.games.some((g) => g.name === "Whack-a-Mole A" || g.name === "Whack-a-Mole B"),
    false,
    "games.manifest.json must contain zero leftover Whack-a-Mole A/B labels"
  );

  const cfg = launcher.buildSessionConfig(manifest, {
    gameId: "whack-a-mole",
    domains: ["02_numbers_quantities"],
    tier: 1,
  });
  assert.strictEqual(cfg.variant, "b", "buildSessionConfig must propagate variant 'b' for whack-a-mole");

  const crittersPath = path.join(WEB_POC_DIR, "games", "whack-a-mole", "critters.js");
  assert.ok(fs.existsSync(crittersPath), "Missing web-poc/games/whack-a-mole/critters.js");
  const crittersSrc = fs.readFileSync(crittersPath, "utf8");
  assert.strictEqual(
    crittersSrc.match(/https?:\/\/[^\s"'`<>]+/i),
    null,
    "critters.js must contain zero external URLs"
  );

  const critters = require(crittersPath);
  assert.ok(Array.isArray(critters.CRITTER_SPECIES) && critters.CRITTER_SPECIES.length >= 3, "Must provide at least 3 critter species");
  assert.strictEqual(critters.normalizeVariant("b"), "b");
  assert.strictEqual(critters.normalizeVariant("whack-a-mole-b"), "b");
  assert.strictEqual(critters.normalizeVariant("whack-a-mole"), "b", "normalizeVariant('whack-a-mole') must default to 'b'");
  assert.strictEqual(critters.normalizeVariant(""), "b", "normalizeVariant('') must default to 'b'");

  // Deterministic mix across holes
  const picked = new Set();
  for (let i = 0; i < 6; i++) {
    picked.add(critters.pickCritterForMole(i, "color-red"));
  }
  assert.ok(picked.size >= 3, "Critter picker must produce a mix of critters across holes");

  for (const species of critters.CRITTER_SPECIES) {
    const normalSvg = critters.renderCritterSvg(species, { mood: "normal" });
    assert.ok(normalSvg.includes("<svg") && normalSvg.includes(`data-critter="${species}"`), `Normal SVG missing data-critter for ${species}`);
    assert.ok(normalSvg.includes('data-mood="normal"'), `Normal SVG missing data-mood="normal" for ${species}`);
    const boppedSvg = critters.renderCritterSvg(species, { mood: "bopped" });
    assert.ok(boppedSvg.includes('data-mood="bopped"'), `Bopped SVG missing data-mood="bopped" for ${species}`);
  }

  const dirtSvg = critters.renderDirtHoleSvg();
  assert.ok(dirtSvg.includes("<svg") && dirtSvg.includes('data-dirt-hole="true"'), "renderDirtHoleSvg must return styled dirt hole SVG");

  const pocHtml = fs.readFileSync(path.join(WEB_POC_DIR, "index.html"), "utf8");
  assert.ok(pocHtml.includes("./games/whack-a-mole/critters.js"), "web-poc/index.html must load critters.js");

  const pocCss = fs.readFileSync(path.join(WEB_POC_DIR, "games", "whack-a-mole", "styles.css"), "utf8");
  assert.strictEqual(pocCss.includes(".mole-grid.variant-a"), false, "web-poc/games/whack-a-mole/styles.css must remove dead .mole-grid.variant-a styling");
  assert.ok(pocCss.includes(".mole-grid.variant-b"), "web-poc/games/whack-a-mole/styles.css must define .mole-grid.variant-b two-beat styling");
  assert.ok(pocCss.includes(".mole-hole.bopped"), "web-poc/games/whack-a-mole/styles.css must define .mole-hole.bopped reaction styling");

  const whackApp = fs.readFileSync(path.join(WEB_POC_DIR, "games", "whack-a-mole", "app.js"), "utf8");
  assert.ok(whackApp.includes("Apps4KidsCritters"), "whack-a-mole/app.js must use shared Apps4KidsCritters helper");
  assert.ok(whackApp.includes("triggerBopReaction"), "whack-a-mole/app.js must trigger playful bop reaction");
  assert.ok(whackApp.includes("variant-"), "whack-a-mole/app.js must apply variant class to #moleGrid");
  assert.strictEqual(whackApp.includes('if (variant === "b")'), false, "whack-a-mole/app.js must remove dead Variant A branching");

  const swMod13 = require(path.join(WEB_POC_DIR, "sw.js"));
  assert.ok(swMod13.PRECACHE_ASSETS.includes("./games/whack-a-mole/critters.js"), "web-poc/sw.js must precache ./games/whack-a-mole/critters.js");
}

// 14. Issue #53 — Shared 10-critter WebP library, belly symbols, Peek-then-Pop Variant B, dizzy bop wobble & orbiting stars
{
  const EXPECTED_SPECIES = [
    "bunny",
    "bear",
    "fox",
    "puppy",
    "kitten",
    "frog",
    "hedgehog",
    "panda",
    "chipmunk",
    "mole",
  ];

  const sharedCrittersPath = path.join(WEB_POC_DIR, "shared", "critters.js");
  assert.ok(fs.existsSync(sharedCrittersPath), "Missing web-poc/shared/critters.js");
  const sharedSrc = fs.readFileSync(sharedCrittersPath, "utf8");
  assert.strictEqual(
    sharedSrc.match(/https?:\/\/[^\s"'`<>]+/i),
    null,
    "web-poc/shared/critters.js must contain zero external URLs"
  );

  const sharedCritters = require(sharedCrittersPath);
  const gameCritters = require(path.join(WEB_POC_DIR, "games", "whack-a-mole", "critters.js"));
  assert.deepStrictEqual(
    sharedCritters.CRITTER_SPECIES,
    EXPECTED_SPECIES,
    "Shared critters library must expose the 10 canonical species"
  );
  assert.deepStrictEqual(
    gameCritters.CRITTER_SPECIES,
    EXPECTED_SPECIES,
    "whack-a-mole/critters.js must re-export the 10 canonical species from shared/critters.js"
  );

  // 14a. All 20 WebP sprites exist on disk with valid RIFF/WEBP header and are registered in assets/manifest.json
  const assetsManifest = JSON.parse(fs.readFileSync(path.join(ROOT, "assets", "manifest.json"), "utf8"));
  assert.ok(assetsManifest.critters && typeof assetsManifest.critters === "object", "assets/manifest.json must declare top-level critters map");
  for (const sp of EXPECTED_SPECIES) {
    assert.ok(assetsManifest.critters[sp], `assets/manifest.json missing critters.${sp}`);
    for (const mood of ["normal", "bopped"]) {
      const rel = `assets/visuals/critters/${sp}_${mood}.webp`;
      assert.strictEqual(
        assetsManifest.critters[sp][mood],
        rel,
        `assets/manifest.json critters.${sp}.${mood} must equal ${rel}`
      );
      const abs = path.join(ROOT, rel);
      assert.ok(fs.existsSync(abs), `Missing critter WebP sprite on disk: ${rel}`);
      const buf = fs.readFileSync(abs);
      assert.ok(buf.length > 1000, `Critter WebP sprite too small: ${rel}`);
      assert.strictEqual(buf.slice(0, 4).toString("ascii"), "RIFF", `${rel} must have RIFF header`);
      assert.strictEqual(buf.slice(8, 12).toString("ascii"), "WEBP", `${rel} must have WEBP signature`);
    }
  }
  assert.strictEqual(
    sharedCritters.getAllCritterSpritePaths("../assets/visuals/critters/").length,
    20,
    "getAllCritterSpritePaths must return all 20 sprite URLs"
  );

  // 14b. Belly-symbol overlay markup and bopped 3-star orbiting dizzy halo
  const normalHtml = sharedCritters.renderCritterMarkup("bunny", {
    mood: "normal",
    itemSvgSrc: "../assets/visuals/02_numbers_quantities/num-2.svg",
    itemId: "num-2",
    spritePrefix: "../assets/visuals/critters/",
  });
  assert.ok(normalHtml.includes('data-critter="bunny"') && normalHtml.includes('data-mood="normal"'), "Normal markup must include data-critter and data-mood");
  assert.ok(normalHtml.includes("../assets/visuals/critters/bunny_normal.webp"), "Normal markup must reference bunny_normal.webp");
  assert.ok(normalHtml.includes("critter-belly-slot") && normalHtml.includes("mole-visual"), "Normal markup must include belly-overlay slot");
  assert.ok(normalHtml.includes("../assets/visuals/02_numbers_quantities/num-2.svg"), "Normal markup must embed curriculum SVG inside belly slot");

  const boppedHtml = sharedCritters.renderCritterMarkup("bunny", {
    mood: "bopped",
    itemSvgSrc: "../assets/visuals/02_numbers_quantities/num-2.svg",
    itemId: "num-2",
    spritePrefix: "../assets/visuals/critters/",
  });
  assert.ok(boppedHtml.includes('data-mood="bopped"') && boppedHtml.includes("bunny_bopped.webp"), "Bopped markup must reference bunny_bopped.webp");
  assert.ok(boppedHtml.includes("dizzy-halo") && boppedHtml.includes("dizzy-stars-svg"), "Bopped markup must render 3-star orbiting dizzy halo");

  // 14c. HTML script order, CSS animations/Peek-then-Pop, app.js preloading & timing, serve-web-poc .webp MIME
  const pocHtml = fs.readFileSync(path.join(WEB_POC_DIR, "index.html"), "utf8");
  const sharedIdx = pocHtml.indexOf("./shared/critters.js");
  const gameCrittersIdx = pocHtml.indexOf("./games/whack-a-mole/critters.js");
  assert.ok(sharedIdx !== -1 && gameCrittersIdx !== -1 && sharedIdx < gameCrittersIdx, "web-poc/index.html must load ./shared/critters.js before ./games/whack-a-mole/critters.js");

  const shellCss14 = fs.readFileSync(path.join(WEB_POC_DIR, "core", "shell.css"), "utf8");
  const whackCss14 = fs.readFileSync(path.join(WEB_POC_DIR, "games", "whack-a-mole", "styles.css"), "utf8");
  assert.ok(shellCss14.includes(".critter-belly-slot"), "web-poc/core/shell.css must define .critter-belly-slot");
  assert.ok(whackCss14.includes(".mole-grid.variant-b .mole-hole.active.peeking"), "web-poc/games/whack-a-mole/styles.css must define Variant B Peek-then-Pop peeking state");
  assert.ok(whackCss14.includes("@keyframes bopSquish"), "web-poc/games/whack-a-mole/styles.css must define @keyframes bopSquish dizzy wobble");
  assert.ok(whackCss14.includes("@keyframes dizzyOrbit"), "web-poc/games/whack-a-mole/styles.css must define @keyframes dizzyOrbit 3-star halo");

  const whackApp = fs.readFileSync(path.join(WEB_POC_DIR, "games", "whack-a-mole", "app.js"), "utf8");
  assert.ok(whackApp.includes("preloadCritterSprites"), "whack-a-mole/app.js must preload critter sprites for zero-flicker swaps");
  assert.ok(whackApp.includes("renderCritterMarkup"), "whack-a-mole/app.js must render illustrated critters via renderCritterMarkup");
  assert.ok(whackApp.includes('"peeking"') && whackApp.includes('"popped"'), "whack-a-mole/app.js must toggle peeking/popped states for Variant B");
  assert.ok(whackApp.includes("820"), "whack-a-mole/app.js must hold bopped dizzy reaction for ~820ms");

  const serveSrc = fs.readFileSync(path.join(ROOT, "scripts", "serve-web-poc.js"), "utf8");
  assert.ok(serveSrc.includes('".webp": "image/webp"'), "scripts/serve-web-poc.js must serve .webp with image/webp MIME type");
}

// 15. Issue #55 & #59 — Responsive enlarged dirt hole, height-constrained sprites (0px paw drift), full-arm polygon paw overlays, v3 sprites & SW v12
{
  const EXPECTED_GEOMETRY = {
    bunny: { bottomPct: 2, heightPct: 35 },
    bear: { bottomPct: 2, heightPct: 39 },
    fox: { bottomPct: 2, heightPct: 38 },
    puppy: { bottomPct: 2, heightPct: 38 },
    kitten: { bottomPct: 2, heightPct: 38 },
    frog: { bottomPct: 1, heightPct: 34 },
    hedgehog: { bottomPct: 1, heightPct: 33 },
    panda: { bottomPct: 2, heightPct: 40 },
    chipmunk: { bottomPct: 1, heightPct: 34 },
    mole: { bottomPct: 2, heightPct: 38 },
  };
  const V3_SPECIES = ["frog", "hedgehog", "chipmunk"];
  const V2_RETAINED_SPECIES = ["panda", "mole"];
  const sharedCritters = require(path.join(WEB_POC_DIR, "shared", "critters.js"));

  // 15a. Belly geometry + zero-asset top-paw overlays with zero inline style=
  for (const [sp, expected] of Object.entries(EXPECTED_GEOMETRY)) {
    const geom = sharedCritters.CRITTER_BELLY_GEOMETRY[sp];
    assert.ok(geom, `CRITTER_BELLY_GEOMETRY missing ${sp}`);
    assert.strictEqual(geom.heightPct, expected.heightPct, `CRITTER_BELLY_GEOMETRY.${sp}.heightPct must be ${expected.heightPct}`);
    assert.strictEqual(geom.bottomPct, expected.bottomPct, `CRITTER_BELLY_GEOMETRY.${sp}.bottomPct must be ${expected.bottomPct}`);

    for (const mood of ["normal", "bopped"]) {
      const html = sharedCritters.renderCritterMarkup(sp, {
        mood,
        itemSvgSrc: "../assets/visuals/02_numbers_quantities/num-2.svg",
        itemId: "num-2",
        spritePrefix: "../assets/visuals/critters/",
      });
      assert.strictEqual(
        /style\s*=/i.test(html),
        false,
        `renderCritterMarkup(${sp}, ${mood}) must contain zero inline style= attributes (strict CSP)`
      );
      assert.ok(
        html.includes("critter-paw-layer critter-paw-left"),
        `renderCritterMarkup(${sp}, ${mood}) must emit .critter-paw-layer.critter-paw-left`
      );
      assert.ok(
        html.includes("critter-paw-layer critter-paw-right"),
        `renderCritterMarkup(${sp}, ${mood}) must emit .critter-paw-layer.critter-paw-right`
      );
      const expectedSprite = `../assets/visuals/critters/${sp}_${mood}.webp`;
      const spriteOccurrences = html.split(expectedSprite).length - 1;
      assert.strictEqual(
        spriteOccurrences,
        3,
        `renderCritterMarkup(${sp}, ${mood}) must reuse ${expectedSprite} across base sprite + 2 paw overlays`
      );
    }
  }

  // 15b. Enlarged responsive 3-layer dirt hole SVGs (viewBox 200x46 + preserveAspectRatio="none")
  assert.strictEqual(typeof sharedCritters.renderDirtHoleSvg, "function", "renderDirtHoleSvg must remain exported");
  assert.strictEqual(typeof sharedCritters.renderDirtHoleBackSvg, "function", "renderDirtHoleBackSvg must remain exported");
  assert.strictEqual(typeof sharedCritters.renderDirtHoleFrontSvg, "function", "renderDirtHoleFrontSvg must remain exported");
  const holeBack = sharedCritters.renderDirtHoleBackSvg();
  const holeFront = sharedCritters.renderDirtHoleFrontSvg();
  assert.ok(
    holeBack.includes('viewBox="0 0 200 46"') && holeBack.includes('preserveAspectRatio="none"') && holeBack.includes('data-dirt-hole-back="true"'),
    "renderDirtHoleBackSvg must emit responsive 200x46 SVG with preserveAspectRatio=\"none\""
  );
  assert.ok(
    holeFront.includes('viewBox="0 0 200 46"') && holeFront.includes('preserveAspectRatio="none"') && holeFront.includes('data-dirt-hole-front="true"'),
    "renderDirtHoleFrontSvg must emit responsive 200x46 SVG with preserveAspectRatio=\"none\""
  );

  // 15c. CSS height-constrained critter box (prevents clipping & ghost elbows), polygon paw overlays & responsive dirt hole
  const shellCss15 = fs.readFileSync(path.join(WEB_POC_DIR, "core", "shell.css"), "utf8");
  const whackCss15 = fs.readFileSync(path.join(WEB_POC_DIR, "games", "whack-a-mole", "styles.css"), "utf8");
  assert.ok(
    /\.critter-figure\s*\{[^}]*height\s*:\s*100%/s.test(shellCss15),
    "web-poc/core/shell.css .critter-figure must set explicit height: 100% so .critter-sprite and .critter-paw-layer share a 1:1 box"
  );
  assert.ok(
    /\.critter-sprite\s*\{[^}]*height\s*:\s*100%/s.test(shellCss15),
    "web-poc/core/shell.css .critter-sprite must set height: 100% so tall critters normalize to uniform height without clipping"
  );
  assert.ok(
    /\.critter-belly-slot\s*\{[^}]*height\s*:\s*38%[^}]*width\s*:\s*auto[^}]*aspect-ratio\s*:\s*1\s*\/\s*1/s.test(shellCss15),
    "web-poc/core/shell.css .critter-belly-slot must use height-based square sizing (height: 38%; width: auto; aspect-ratio: 1 / 1)"
  );
  assert.ok(
    /\.critter-paw-layer\s*\{[^}]*z-index\s*:\s*3/s.test(whackCss15),
    "web-poc/games/whack-a-mole/styles.css must define .critter-paw-layer with z-index: 3"
  );
  for (const sp of Object.keys(EXPECTED_GEOMETRY)) {
    const leftRe = new RegExp(`\\.critter-figure\\[data-critter="${sp}"\\]\\s+\\.critter-paw-left\\s*\\{[^}]*clip-path\\s*:\\s*polygon\\(`, "s");
    const rightRe = new RegExp(`\\.critter-figure\\[data-critter="${sp}"\\]\\s+\\.critter-paw-right\\s*\\{[^}]*clip-path\\s*:\\s*polygon\\(`, "s");
    assert.ok(leftRe.test(whackCss15), `web-poc/games/whack-a-mole/styles.css missing polygon left paw clip-path for ${sp}`);
    assert.ok(rightRe.test(whackCss15), `web-poc/games/whack-a-mole/styles.css missing polygon right paw clip-path for ${sp}`);
  }
  assert.ok(/\.mole-hole-back\s*\{[^}]*height\s*:\s*19%[^}]*z-index\s*:\s*1/s.test(whackCss15), "web-poc/games/whack-a-mole/styles.css .mole-hole-back must use responsive height: 19% and z-index: 1");
  assert.ok(/\.mole-stage\s*\{[^}]*z-index\s*:\s*2/s.test(whackCss15), "web-poc/games/whack-a-mole/styles.css must define .mole-stage with z-index: 2");
  assert.ok(/\.mole-hole-front\s*\{[^}]*height\s*:\s*19%[^}]*z-index\s*:\s*4/s.test(whackCss15), "web-poc/games/whack-a-mole/styles.css .mole-hole-front must use responsive height: 19% and z-index: 4");

  // 15d. app.js 3-layer hole rendering & SW cache lockstep
  const whackApp = fs.readFileSync(path.join(WEB_POC_DIR, "games", "whack-a-mole", "app.js"), "utf8");
  assert.ok(whackApp.includes("renderDirtHoleBackSvg") && whackApp.includes("renderDirtHoleFrontSvg"), "whack-a-mole/app.js must call renderDirtHoleBackSvg and renderDirtHoleFrontSvg");
  assert.ok(whackApp.includes("mole-hole-back") && whackApp.includes("mole-hole-front"), "whack-a-mole/app.js must render .mole-hole-back and .mole-hole-front layers");
  const swMod15 = require(path.join(WEB_POC_DIR, "sw.js"));
  const versionMod15 = require(path.join(WEB_POC_DIR, "core", "version.js"));
  assert.strictEqual(versionMod15.SW_CACHE_NAME, swMod15.CACHE_NAME, "core/version.js SW_CACHE_NAME must match web-poc/sw.js CACHE_NAME");
  const hostApp15 = fs.readFileSync(path.join(WEB_POC_DIR, "core", "shell", "host.js"), "utf8");
  assert.ok(hostApp15.includes("Apps4KidsVersion"), "core/shell/host.js must read SW_CACHE_NAME from Apps4KidsVersion");

  // 15e. v3 refreshed sprites (frog, hedgehog, chipmunk) + v2 retained sprites attribution & no stray README.txt
  assert.strictEqual(
    fs.existsSync(path.join(ROOT, "assets", "visuals", "critters", "README.txt")),
    false,
    "README.txt must not be extracted into assets/visuals/critters/"
  );
  const attribution = JSON.parse(fs.readFileSync(path.join(ROOT, "assets", "ATTRIBUTION.json"), "utf8"));
  for (const sp of V3_SPECIES) {
    for (const mood of ["normal", "bopped"]) {
      const rel = `assets/visuals/critters/${sp}_${mood}.webp`;
      const entry = attribution.assets.find((a) => a.path === rel);
      assert.ok(entry, `assets/ATTRIBUTION.json missing entry for ${rel}`);
      assert.ok(
        String(entry.notes || "").includes("whack-a-mole-critters-v3.zip"),
        `assets/ATTRIBUTION.json notes for ${rel} must reference whack-a-mole-critters-v3.zip`
      );
      const bytes = fs.statSync(path.join(ROOT, rel)).size;
      assert.ok(bytes > 12000, `v3 sprite ${rel} appears invalid/truncated (${bytes} bytes)`);
    }
  }
  for (const sp of V2_RETAINED_SPECIES) {
    for (const mood of ["normal", "bopped"]) {
      const rel = `assets/visuals/critters/${sp}_${mood}.webp`;
      const entry = attribution.assets.find((a) => a.path === rel);
      assert.ok(entry, `assets/ATTRIBUTION.json missing entry for ${rel}`);
      assert.ok(
        String(entry.notes || "").includes("whack-a-mole-critters-v2.zip"),
        `assets/ATTRIBUTION.json notes for ${rel} must reference whack-a-mole-critters-v2.zip`
      );
    }
  }
}

// 16. Issue #62 — Canonical concept-equivalence exclusion & bop-animation cooldown guard
{
  assert.strictEqual(
    typeof engineMod.getCanonicalConceptKey,
    "function",
    "whack-a-mole/engine.js must export getCanonicalConceptKey"
  );

  const num4Digit = {
    id: "num-digit-4",
    tier: 1,
    label: "4",
    display_token: "4",
    accepted_utterances: ["4"],
    confusable_with: [],
  };
  const num4Dots = {
    id: "qty-dots-4",
    tier: 1,
    label: "4 dots",
    accepted_utterances: ["four dots"],
    confusable_with: [],
  };
  const num4Fingers = {
    id: "qty-fingers-4",
    tier: 1,
    label: "Four fingers",
    accepted_utterances: ["four fingers"],
    confusable_with: [],
  };
  const num4Word = {
    id: "num-word-four",
    tier: 1,
    spoken_text: "four",
    accepted_utterances: ["four"],
    confusable_with: [],
  };
  const num4FiveFrame = {
    id: "num-five-frame-4",
    tier: 1,
    label: "4 in a five-frame",
    accepted_utterances: ["four in a five frame"],
    confusable_with: [],
  };
  const num3Digit = {
    id: "num-digit-3",
    tier: 1,
    label: "3",
    display_token: "3",
    accepted_utterances: ["3", "three"],
    confusable_with: [],
  };
  const colorRedA = {
    id: "color-red",
    tier: 1,
    label: "Red",
    spoken_text: "red",
    accepted_utterances: ["red"],
    confusable_with: [],
  };
  const colorRedB = {
    id: "color-swatch-red",
    tier: 1,
    label: "Red swatch",
    spoken_text: "red",
    accepted_utterances: ["crimson"],
    confusable_with: [],
  };
  const colorBlue = {
    id: "color-blue",
    tier: 1,
    label: "Blue",
    spoken_text: "blue",
    accepted_utterances: ["blue"],
    confusable_with: [],
  };

  assert.strictEqual(engineMod.getCanonicalConceptKey(num4Digit), "num:4");
  assert.strictEqual(engineMod.getCanonicalConceptKey(num4Dots), "num:4");
  assert.strictEqual(engineMod.getCanonicalConceptKey(num4Fingers), "num:4");
  assert.strictEqual(engineMod.getCanonicalConceptKey(num4Word), "num:4");
  assert.strictEqual(
    engineMod.getCanonicalConceptKey(num4FiveFrame),
    "num:4",
    "five-frame phrasing must resolve to quantity 4, not 5"
  );
  assert.strictEqual(engineMod.getCanonicalConceptKey(num3Digit), "num:3");

  // Same concept in different visual forms must be mutually exclusive even with disjoint utterances
  assert.strictEqual(engineMod.isConfusablePair(num4Digit, num4Dots), true);
  assert.strictEqual(engineMod.isConfusablePair(num4Digit, num4Fingers), true);
  assert.strictEqual(engineMod.isConfusablePair(num4Dots, num4Word), true);
  assert.strictEqual(engineMod.isConfusablePair(num4Digit, num4FiveFrame), true);
  assert.strictEqual(engineMod.isConfusablePair(colorRedA, colorRedB), true);

  // Distinct concepts in the same distractor group must still be allowed together
  assert.strictEqual(engineMod.isConfusablePair(num4Digit, num3Digit), false);
  assert.strictEqual(engineMod.isConfusablePair(num4Dots, num3Digit), false);
  assert.strictEqual(engineMod.isConfusablePair(colorRedA, colorBlue), false);

  // Spawner with ONLY different visual forms of 4 must never co-spawn two 4s simultaneously
  const onlyFours = engineMod.createWhackAMoleEngine({
    items: [num4Digit, num4Dots, num4Fingers, num4Word],
    tier: 2,
    voiceMatcher,
    rng: () => 0,
  });
  onlyFours.start(0);
  onlyFours.tick(0);
  onlyFours.tick(2000);
  onlyFours.tick(4000);
  assert.strictEqual(
    onlyFours.getState().activeMoles.length,
    1,
    "Whack-a-Mole spawner must never show two forms of 4 simultaneously"
  );

  // Bop-animation cooldown guard: bopping a 4 blocks another 4 during the 820ms dizzy reaction
  const cooldownEng = engineMod.createWhackAMoleEngine({
    items: [num4Digit, num4Dots],
    tier: 1,
    voiceMatcher,
    bopCooldownMs: 820,
    rng: () => 0,
  });
  cooldownEng.start(1000);
  cooldownEng.tick(1000);
  const firstActive = cooldownEng.getState().activeMoles[0];
  assert.ok(firstActive, "Initial mole should spawn at t=1000");
  const bopRes = cooldownEng.handleUtterance(firstActive.item.accepted_utterances[0], {
    nowMs: 1200,
  });
  assert.strictEqual(bopRes.action, "bop");

  // During the 820ms cooldown (t=1450, t=2000 < 2020), another form of 4 must NOT spawn
  const duringEv1 = cooldownEng.tick(1450);
  assert.strictEqual(
    duringEv1.filter((e) => e.type === "pop_up").length,
    0,
    "Must not spawn another 4 while bopped 4 is still animating (t=1450)"
  );
  const duringEv2 = cooldownEng.tick(2000);
  assert.strictEqual(
    duringEv2.filter((e) => e.type === "pop_up").length,
    0,
    "Must not spawn another 4 before bopCooldownMs elapses (t=2000 < 2020)"
  );

  // Once cooldown expires (t=2020), a 4 may spawn again
  const afterEv = cooldownEng.tick(2020);
  assert.strictEqual(
    afterEv.filter((e) => e.type === "pop_up").length,
    1,
    "Should allow spawning 4 again once bopCooldownMs has elapsed"
  );

  // Distinct concept (3) IS allowed to spawn during the 4's bop cooldown
  const mixedCooldownEng = engineMod.createWhackAMoleEngine({
    items: [num4Digit, num3Digit],
    tier: 1,
    voiceMatcher,
    bopCooldownMs: 820,
    rng: () => 0,
  });
  mixedCooldownEng.start(1000);
  mixedCooldownEng.tick(1000);
  const spawnedFirst = mixedCooldownEng.getState().activeMoles[0];
  const bopMixed = mixedCooldownEng.handleUtterance(spawnedFirst.item.accepted_utterances[0], {
    nowMs: 1200,
  });
  assert.strictEqual(bopMixed.action, "bop");
  const mixedEv = mixedCooldownEng.tick(1450);
  const popUps = mixedEv.filter((e) => e.type === "pop_up");
  assert.strictEqual(
    popUps.length,
    1,
    "Distinct concept (3) must still be allowed to spawn during 4's bop cooldown"
  );
  assert.notStrictEqual(
    engineMod.getCanonicalConceptKey(popUps[0].mole.item),
    engineMod.getCanonicalConceptKey(spawnedFirst.item),
    "Spawned replacement during cooldown must be a different concept"
  );

  // Verify app.js passes BOP_REACTION_MS as bopCooldownMs to createWhackAMoleEngine
  const whackAppSrc = fs.readFileSync(
    path.join(WEB_POC_DIR, "games", "whack-a-mole", "app.js"),
    "utf8"
  );
  assert.ok(
    /bopCooldownMs\s*:\s*BOP_REACTION_MS/.test(whackAppSrc),
    "whack-a-mole/app.js must pass bopCooldownMs: BOP_REACTION_MS to createWhackAMoleEngine"
  );
}

// 17. Issue #61 — Direct Play CTA, optional Mic Check, visible version badge & SW v13 lockstep
{
  const pocHtml = fs.readFileSync(path.join(WEB_POC_DIR, "index.html"), "utf8");
  const pocCss = fs.readFileSync(path.join(WEB_POC_DIR, "core", "shell.css"), "utf8");
  const whackAppSrc = fs.readFileSync(
    path.join(WEB_POC_DIR, "games", "whack-a-mole", "app.js"),
    "utf8"
  );
  const pkgJson = JSON.parse(fs.readFileSync(path.join(ROOT, "package.json"), "utf8"));

  // 17a. Primary Play CTA & secondary optional Mic Check button on #screenSetup
  assert.ok(
    /<button[^>]*id="startSetupBtn"[^>]*>\s*Play\s*<\/button>/.test(pocHtml),
    "web-poc/index.html #startSetupBtn must be labeled 'Play'"
  );
  assert.ok(
    /<button[^>]*id="micCheckBtn"[^>]*class="ghost-btn[^"]*"[^>]*>\s*Mic Check \(Optional\)\s*<\/button>/.test(
      pocHtml
    ),
    "web-poc/index.html must include secondary #micCheckBtn ('Mic Check (Optional)') with .ghost-btn class"
  );
  assert.ok(
    pocHtml.includes('class="setup-actions"'),
    "web-poc/index.html must group Play and Mic Check (Optional) inside .setup-actions"
  );
  assert.ok(
    /<button[^>]*id="calibSkipBtn"[^>]*class="ghost-btn[^"]*"[^>]*>\s*Skip Mic Check\s*<\/button>/.test(
      pocHtml
    ),
    "web-poc/index.html #screenCalib must include #calibSkipBtn ('Skip Mic Check')"
  );

  // 17b. Offline-sourced version badge on #screenSetup matching package.json & SW v16
  assert.ok(
    /<span[^>]*id="appVersionBadge"[^>]*class="version-badge"[^>]*>/.test(pocHtml),
    "web-poc/index.html must render #appVersionBadge in #screenSetup header"
  );
  const swMod17 = require(path.join(WEB_POC_DIR, "sw.js"));
  const versionMod17 = require(path.join(WEB_POC_DIR, "core", "version.js"));
  const expectedSwTag17 = versionMod17.getSwTag(swMod17.CACHE_NAME);
  assert.ok(
    pocHtml.includes(`v${pkgJson.version}`) && pocHtml.includes(`SW ${expectedSwTag17}`),
    `web-poc/index.html #appVersionBadge fallback must reflect package.json version and SW ${expectedSwTag17}`
  );
  assert.strictEqual(
    versionMod17.APP_VERSION,
    pkgJson.version,
    `core/version.js must define APP_VERSION = "${pkgJson.version}"`
  );
  assert.strictEqual(
    versionMod17.SW_CACHE_NAME,
    swMod17.CACHE_NAME,
    `core/version.js SW_CACHE_NAME must match web-poc/sw.js CACHE_NAME (${swMod17.CACHE_NAME})`
  );
  const hostAppSrc17 = fs.readFileSync(path.join(WEB_POC_DIR, "core", "shell", "host.js"), "utf8");
  assert.ok(
    hostAppSrc17.includes("Apps4KidsVersion"),
    "core/shell/host.js must consume Apps4KidsVersion"
  );
  assert.ok(
    hostAppSrc17.includes("formatVersionBadge"),
    "core/shell/host.js must derive #appVersionBadge text from APP_VERSION and SW_CACHE_NAME"
  );

  // 17c. Direct Play session initialization bypasses #screenCalib and preserves optional Mic Check
  assert.ok(
    hostAppSrc17.includes("startDirectPlay"),
    "core/shell/host.js must implement startDirectPlay() for direct #screenSetup -> #screenGame launch"
  );
  assert.ok(
    hostAppSrc17.includes("initializeSessionAndAudio"),
    "core/shell/host.js must factor shared initializeSessionAndAudio() for direct Play and Mic Check"
  );
  assert.ok(
    /els\.micCheckBtn\.addEventListener\("click"/.test(hostAppSrc17),
    "core/shell/host.js must wire #micCheckBtn to open optional #screenCalib"
  );
  assert.ok(
    /els\.calibSkipBtn\.addEventListener\("click"/.test(hostAppSrc17),
    "core/shell/host.js must wire #calibSkipBtn to skip Mic Check and start gameplay"
  );

  // 17d. CSS layout & CSP hygiene (zero inline styles, responsive .setup-actions & .version-badge)
  assert.strictEqual(
    /\bstyle\s*=/i.test(pocHtml),
    false,
    "web-poc/index.html must contain zero inline style= attributes"
  );
  assert.ok(
    /\.setup-actions\s*\{[^}]*display\s*:\s*grid/s.test(pocCss),
    "web-poc/styles.css must style .setup-actions as a compact grid row"
  );
  assert.ok(
    /\.version-badge\s*\{/.test(pocCss),
    "web-poc/styles.css must define .version-badge styling"
  );
}

// 18. Issue #87 — renderBoard() plugin dispatch & non-iterable state.activeMoles teardown guards
{
  const whackAppSrc = fs.readFileSync(
    path.join(WEB_POC_DIR, "games", "whack-a-mole", "app.js"),
    "utf8"
  );
  const hostAppSrc18 = fs.readFileSync(
    path.join(WEB_POC_DIR, "core", "shell", "host.js"),
    "utf8"
  );

  // 18a. Static guard checks: never iterate raw state.activeMoles without Array.isArray guard
  assert.strictEqual(
    /for\s*\(\s*(?:const|let|var)\s+\w+\s+of\s+state\.activeMoles\s*\)/.test(whackAppSrc),
    false,
    "whack-a-mole/app.js renderBoard() must not directly iterate raw state.activeMoles without normalizing to an array"
  );
  assert.ok(
    hostAppSrc18.includes('typeof engine.finishHintPlayback === "function"'),
    "core/shell/host.js playHintSequence() must guard engine.finishHintPlayback before calling it"
  );
  assert.ok(
    hostAppSrc18.includes('engine && typeof engine.getState === "function"'),
    "core/shell/host.js finishRoundWin() must guard engine.getState before reading bops/roundTargetBops"
  );

  // 18b. Behavioral execution of WhackAMoleApp renderBoard() across teardown edge states
  const WhackAppMod = require(path.join(WEB_POC_DIR, "games", "whack-a-mole", "app.js"));
  function createMockDomEl() {
    return {
      className: "",
      hidden: false,
      innerHTML: "",
      textContent: "",
      setAttribute() {},
      removeAttribute() {},
      querySelectorAll() {
        return [];
      },
      appendChild() {},
      addEventListener() {},
    };
  }

  const badStates = [null, undefined, {}, { activeMoles: null }, { activeMoles: 42 }, { activeMoles: [null, {}] }];
  for (const badState of badStates) {
    const ctrl = WhackAppMod.createController({
      engineMod: {
        HOLE_COUNT: 7,
        filterItemsForSession: (items) => items,
        createWhackAMoleEngine: () => ({ getState: () => badState }),
      },
      boardEl: createMockDomEl(),
      dryRunBarEl: createMockDomEl(),
      getRecognizer: () => ({ mode: "dry-run", simulateWord() {} }),
      document: { createElement: () => createMockDomEl() },
    });
    ctrl.createEngineForSession([], { domains: [], tier: 1 });
    assert.doesNotThrow(
      () => ctrl.renderBoard(),
      `Whack-a-Mole renderBoard() must safely handle state=${JSON.stringify(badState)}`
    );
  }
}

// 19. Issue #88 — Launcher UX polish: Stepping Stones copy, Game -> Skills step reordering, sticky Play CTA & SW v24
{
  const manifestJson = JSON.parse(
    fs.readFileSync(path.join(WEB_POC_DIR, "games.manifest.json"), "utf8")
  );
  const steppingGame = manifestJson.games.find((g) => g.id === "stepping-stones");
  assert.ok(steppingGame, "web-poc/games.manifest.json must include stepping-stones");
  assert.strictEqual(
    /safe or bonus|muddy splashes/i.test(steppingGame.tagline),
    false,
    "stepping-stones tagline must not reference legacy safe/bonus/muddy mechanics"
  );
  assert.ok(
    /clue/i.test(steppingGame.tagline) && /river/i.test(steppingGame.tagline),
    "stepping-stones tagline must describe the Rule-Driven River Crossing clue mechanic"
  );

  const pocHtml = fs.readFileSync(path.join(WEB_POC_DIR, "index.html"), "utf8");
  assert.ok(
    /id="setupStepsContainer"[^>]*class="setup-steps"/.test(pocHtml),
    "web-poc/index.html must wrap setup step cards in #setupStepsContainer.setup-steps"
  );
  assert.ok(
    pocHtml.includes('id="setupDomainsCard"') &&
      pocHtml.includes('id="setupTierCard"') &&
      pocHtml.includes('id="setupGamesCard"'),
    "web-poc/index.html must declare #setupDomainsCard, #setupTierCard, and #setupGamesCard"
  );
  assert.ok(
    pocHtml.includes('id="setupDomainsHeading"') &&
      pocHtml.includes('id="setupTierHeading"') &&
      pocHtml.includes('id="setupGamesHeading"'),
    "web-poc/index.html must declare step heading IDs for dynamic Game -> Skills renumbering"
  );
  assert.strictEqual(
    /\bstyle\s*=/i.test(pocHtml),
    false,
    "web-poc/index.html must contain zero inline style= attributes"
  );

  const pocCss = fs.readFileSync(path.join(WEB_POC_DIR, "core", "shell.css"), "utf8");
  assert.ok(
    /\.setup-steps\s*\{[^}]*display\s*:\s*flex[^}]*flex-direction\s*:\s*column/s.test(pocCss),
    "web-poc/core/shell.css must lay out .setup-steps as a flex column"
  );
  assert.ok(
    /\.setup-steps\.flow-game-first\s+\.setup-step-games\s*\{[^}]*order\s*:\s*1/s.test(pocCss) &&
      /\.setup-steps\.flow-game-first\s+\.setup-step-domains\s*\{[^}]*order\s*:\s*2/s.test(pocCss) &&
      /\.setup-steps\.flow-game-first\s+\.setup-step-tier\s*\{[^}]*order\s*:\s*3/s.test(pocCss),
    "web-poc/styles.css must reorder .setup-steps.flow-game-first as Games (1) -> Domains (2) -> Tier (3)"
  );
  assert.ok(
    /\.setup-actions\s*\{[^}]*position\s*:\s*sticky[^}]*bottom\s*:\s*0/s.test(pocCss),
    "web-poc/styles.css must pin .setup-actions as a sticky bottom CTA bar"
  );

  const hostAppSrc20 = fs.readFileSync(
    path.join(WEB_POC_DIR, "core", "shell", "host.js"),
    "utf8"
  );
  assert.ok(
    hostAppSrc20.includes('classList.toggle("flow-game-first", !isSkillFlow)'),
    "renderSetup() must toggle .flow-game-first on #setupStepsContainer when Game -> Skills is active"
  );
  assert.ok(
    hostAppSrc20.includes('"1. Pick Game"') &&
      hostAppSrc20.includes('"2. Pick Skill Domains"') &&
      hostAppSrc20.includes('"3. Pick Difficulty Tier"'),
    "renderSetup() must renumber step headings to 1. Pick Game -> 2. Pick Skill Domains -> 3. Pick Difficulty Tier in Game -> Skills mode"
  );
}

// 20. Issue #93 — iOS Safari/WebKit CSP connect-src allows data: & blob: for local Vosk WASM (zero external origins)
{
  const htmlFiles = [
    { rel: "web-poc/index.html", full: path.join(WEB_POC_DIR, "index.html") },
    {
      rel: "web-poc/spike-voice/index.html",
      full: path.join(WEB_POC_DIR, "spike-voice", "index.html"),
    },
  ];
  for (const { rel, full } of htmlFiles) {
    const html = fs.readFileSync(full, "utf8");
    const cspMatch = html.match(
      /http-equiv="Content-Security-Policy"\s+content="([^"]+)"/i
    );
    assert.ok(cspMatch, `${rel} must declare a Content-Security-Policy meta tag`);
    const csp = cspMatch[1];
    const connectMatch = csp.match(/connect-src\s+([^;]+)/i);
    assert.ok(connectMatch, `${rel} CSP must include a connect-src directive`);
    const tokens = connectMatch[1].trim().split(/\s+/);
    assert.ok(
      tokens.includes("'self'") &&
        tokens.includes("data:") &&
        tokens.includes("blob:"),
      `${rel} connect-src must include 'self', data:, and blob: so WebKit/iOS Safari can load embedded Vosk WASM (got: ${connectMatch[1]})`
    );
    const disallowed = tokens.filter((t) => /^https?:|^\*$|^wss?:/i.test(t));
    assert.strictEqual(
      disallowed.length,
      0,
      `${rel} connect-src must never allow unauthorized external origins (disallowed: ${disallowed.join(", ")}; got: ${connectMatch[1]})`
    );
  }
}

// 21. Issue #104 — Strict style-src 'self' CSP & zero inline <style> / style= across first-party web-poc files
{
  const htmlFiles = [
    { rel: "web-poc/index.html", full: path.join(WEB_POC_DIR, "index.html") },
    {
      rel: "web-poc/spike-voice/index.html",
      full: path.join(WEB_POC_DIR, "spike-voice", "index.html"),
    },
  ];
  for (const { rel, full } of htmlFiles) {
    const html = fs.readFileSync(full, "utf8");
    const cspMatch = html.match(
      /http-equiv="Content-Security-Policy"\s+content="([^"]+)"/i
    );
    assert.ok(cspMatch, `${rel} must declare a Content-Security-Policy meta tag`);
    const styleMatch = cspMatch[1].match(/style-src\s+([^;]+)/i);
    assert.ok(styleMatch, `${rel} CSP must include a style-src directive`);
    const styleTokens = styleMatch[1].trim().split(/\s+/);
    assert.deepStrictEqual(
      styleTokens,
      ["'self'"],
      `${rel} style-src must remain strictly 'self' with zero 'unsafe-inline' or external origins (got: ${styleMatch[1]})`
    );
  }

  function collectFirstPartyWebPocFiles(dir, acc) {
    const entries = fs.readdirSync(dir, { withFileTypes: true });
    for (const entry of entries) {
      const fullPath = path.join(dir, entry.name);
      const relPath = path.relative(WEB_POC_DIR, fullPath).replace(/\\/g, "/");
      if (entry.isDirectory()) {
        if (entry.name === "vendor" || entry.name === "node_modules") continue;
        collectFirstPartyWebPocFiles(fullPath, acc);
      } else if (entry.isFile()) {
        if (relPath === "config.local.js") continue;
        if (/\.(html|js)$/i.test(entry.name)) {
          acc.push({ rel: `web-poc/${relPath}`, full: fullPath });
        }
      }
    }
    return acc;
  }

  const firstPartyFiles = collectFirstPartyWebPocFiles(WEB_POC_DIR, []);
  assert.ok(
    firstPartyFiles.length >= 10,
    `Expected at least 10 first-party HTML/JS files under web-poc/, found ${firstPartyFiles.length}`
  );
  for (const { rel, full } of firstPartyFiles) {
    const src = fs.readFileSync(full, "utf8");
    assert.strictEqual(
      /<style\b/i.test(src),
      false,
      `${rel} must contain zero <style> tags under strict style-src 'self'`
    );
    assert.strictEqual(
      /\bstyle\s*=/i.test(src),
      false,
      `${rel} must contain zero inline style= attributes under strict style-src 'self'`
    );
  }
}

// 21. Issue #183 — Borderless Sunlit Clover meadow, 7-hole 2-3-2 hex-column layout, split dirt-mound WebP sprites, and hand-behind-card kawaii critters
{
  assert.strictEqual(engineMod.HOLE_COUNT, 7, "Issue #183: HOLE_COUNT must be 7");
  const whackCss183 = fs.readFileSync(path.join(WEB_POC_DIR, "games", "whack-a-mole", "styles.css"), "utf8");
  assert.ok(
    whackCss183.includes("grid-template-columns: repeat(3, 1fr)") &&
      whackCss183.includes("grid-template-rows: repeat(6, 1fr)"),
    "Issue #183: .mole-grid must define 3-column x 6-row staggered hex grid"
  );
  for (const [idx, col, row] of [
    [0, 1, "2 / span 2"],
    [1, 1, "4 / span 2"],
    [2, 2, "1 / span 2"],
    [3, 2, "3 / span 2"],
    [4, 2, "5 / span 2"],
    [5, 3, "2 / span 2"],
    [6, 3, "4 / span 2"],
  ]) {
    assert.ok(
      whackCss183.includes(`.mole-hole[data-hole-index="${idx}"] { grid-column: ${col}; grid-row: ${row}; }`),
      `Issue #183: missing 2-3-2 placement rule for hole ${idx}`
    );
  }
  assert.ok(
    /\.mole-hole\s*\{[^}]*border\s*:\s*none[^}]*background\s*:\s*transparent/s.test(whackCss183),
    "Issue #183: .mole-hole must be borderless with transparent background"
  );
  assert.ok(
    whackCss183.includes("meadow-sunlit-clover.webp"),
    "Issue #183: .mole-grid must reference meadow-sunlit-clover.webp"
  );
  assert.ok(
    /\.whack-critter-img\s*\{[^}]*z-index\s*:\s*2/s.test(whackCss183) &&
      /\.whack-held-card\s*\{[^}]*z-index\s*:\s*3/s.test(whackCss183),
    "Issue #183: .whack-held-card (z-index: 3) must sit in front of .whack-critter-img (z-index: 2) so the hand is behind the card"
  );

  const manifest183 = JSON.parse(fs.readFileSync(path.join(ROOT, "assets", "manifest.json"), "utf8"));
  const attr183 = JSON.parse(fs.readFileSync(path.join(ROOT, "assets", "ATTRIBUTION.json"), "utf8"));
  const sw183 = require(path.join(WEB_POC_DIR, "sw.js"));
  const swUrls183 = sw183.extractManifestAssetUrls(manifest183, "../");
  const attrPaths183 = new Set((attr183.assets || []).map((a) => a.path));
  assert.ok(manifest183.whack_a_mole, "assets/manifest.json must include whack_a_mole");
  for (const key of ["meadow", "hole_back", "hole_front", "fox", "bunny", "bear", "frog"]) {
    const entry = manifest183.whack_a_mole[key];
    assert.ok(entry && entry.path, `assets/manifest.json missing whack_a_mole.${key}`);
    assert.ok(fs.existsSync(path.join(ROOT, entry.path)), `Missing WebP sprite on disk: ${entry.path}`);
    assert.ok(attrPaths183.has(entry.path), `assets/ATTRIBUTION.json missing entry for ${entry.path}`);
    assert.ok(swUrls183.includes("../" + entry.path), `web-poc/sw.js must precache ../${entry.path}`);
  }
}

// 22. Issue #185 — Enlarged critters, dirt holes, and paw-held cards + tightened 2-3-2 meadow clustering
{
  const whackCss185 = fs.readFileSync(path.join(WEB_POC_DIR, "games", "whack-a-mole", "styles.css"), "utf8");
  assert.ok(
    /\.mole-grid\s*\{[^}]*column-gap\s*:\s*0\s*;/s.test(whackCss185),
    "Issue #185: .mole-grid must set column-gap: 0 to tighten horizontal clustering"
  );
  const critterMaxMatch = whackCss185.match(/\.mole-critter\s*\{[^}]*max-width\s*:\s*(\d+)px/s);
  assert.ok(
    critterMaxMatch && Number(critterMaxMatch[1]) >= 220,
    `Issue #185: .mole-critter max-width must be >= 220px (got ${critterMaxMatch ? critterMaxMatch[1] : "none"})`
  );
  assert.ok(
    /\.whack-held-card\s*\{[^}]*width\s*:\s*40%[^}]*height\s*:\s*54%/s.test(whackCss185),
    "Issue #185: .whack-held-card must enlarge to width: 40% and height: 54%"
  );
  assert.ok(
    /\.mole-hole-back\s+\.dirt-hole-img,\s*\.mole-hole-front\s+\.dirt-hole-img\s*\{[^}]*transform\s*:\s*scale\(1\.72\)[^}]*transform-origin\s*:\s*center bottom/s.test(whackCss185),
    "Issue #185: dirt hole sprites must scale up from center bottom while preserving height: 19% on .mole-hole-back/.mole-hole-front"
  );
  assert.ok(
    whackCss185.includes('.mole-hole[data-hole-index="0"] { z-index: 2; transform: translateX(10%); }') &&
      whackCss185.includes('.mole-hole[data-hole-index="5"] { z-index: 2; transform: translateX(-10%); }') &&
      whackCss185.includes('.mole-hole[data-hole-index="4"] { z-index: 5; }') &&
      /\.mole-hole\.hinted\s*\{[^}]*z-index\s*:\s*10/s.test(whackCss185),
    "Issue #185: outer columns must nudge inward with row-based foreground z-index sorting and hinted z-index: 10"
  );
  assert.ok(
    /@media\s*\(min-width:\s*600px\)\s*\{[\s\S]*transform:\s*scale\(1\.88\)/m.test(whackCss185),
    "Issue #185: desktop breakpoint must apply scale(1.88) dirt-hole scaling and tightened cluster padding"
  );
}

// 23. Issue #187 — True 2x visual scale, tighter centered 2D honeycomb cluster, and SW v59 cache bust
{
  const whackCss187 = fs.readFileSync(path.join(WEB_POC_DIR, "games", "whack-a-mole", "styles.css"), "utf8");
  const versionJs187 = fs.readFileSync(path.join(WEB_POC_DIR, "core", "version.js"), "utf8");
  const swJs187 = fs.readFileSync(path.join(WEB_POC_DIR, "sw.js"), "utf8");
  const indexHtml187 = fs.readFileSync(path.join(WEB_POC_DIR, "index.html"), "utf8");

  const swVerMatch187 = versionJs187.match(/apps4kids-webpoc-v(\d+)/);
  const swVerNum187 = swVerMatch187 ? Number(swVerMatch187[1]) : 0;
  assert.ok(
    swVerNum187 >= 59 &&
      swJs187.includes(`apps4kids-webpoc-v${swVerNum187}`) &&
      (indexHtml187.match(new RegExp(`SW v${swVerNum187}`, "g")) || []).length >= 2,
    `Issue #187: SW cache version must remain in lockstep (>= SW v59) across version.js, sw.js, and index.html`
  );
  assert.ok(
    whackCss187.includes("max-width: 244px;") &&
      whackCss187.includes("width: 140%;") &&
      whackCss187.includes("width: 44%;") &&
      whackCss187.includes("height: 58%;"),
    "Issue #187: critters (.mole-critter max-width: 244px), stage (width: 140%), and held cards (44% x 58%) must apply 2x scale overrides"
  );
  assert.ok(
    whackCss187.includes("transform: scale(1.92);") &&
      whackCss187.includes("transform: scale(2.05);"),
    "Issue #187: dirt hole sprites must scale to 1.92 (mobile) and 2.05 (desktop)"
  );
  assert.ok(
    whackCss187.includes("transform: translateY(22%);") &&
      whackCss187.includes("transform: translate(16%, 11%);") &&
      whackCss187.includes("transform: translate(-16%, -11%);") &&
      whackCss187.includes("transform: translateY(-24%);"),
    "Issue #187: all 7 holes must cluster toward center via 2D translate(X, Y) positioning"
  );
}

// 24. Issue #191 — Arcade scoring/streaks/golden critter, instant partial-result voice, strict zero-duplicate concepts, and SW v60 lockstep
{
  const ConceptKey191 = require(path.join(WEB_POC_DIR, "shared", "concept-key.js"));
  const WhackApp191 = require(path.join(WEB_POC_DIR, "games", "whack-a-mole", "app.js"));
  const whackCss191 = fs.readFileSync(path.join(WEB_POC_DIR, "games", "whack-a-mole", "styles.css"), "utf8");
  const versionJs191 = fs.readFileSync(path.join(WEB_POC_DIR, "core", "version.js"), "utf8");
  const swJs191 = fs.readFileSync(path.join(WEB_POC_DIR, "sw.js"), "utf8");
  const indexHtml191 = fs.readFileSync(path.join(WEB_POC_DIR, "index.html"), "utf8");

  // 24a. SW >= v60 lockstep & plugin partial-voice flags
  const swVerMatch191 = versionJs191.match(/apps4kids-webpoc-v(\d+)/);
  const swVerNum191 = swVerMatch191 ? Number(swVerMatch191[1]) : 0;
  assert.ok(
    swVerNum191 >= 60 &&
      swJs191.includes(`apps4kids-webpoc-v${swVerNum191}`) &&
      (indexHtml191.match(new RegExp(`SW v${swVerNum191}`, "g")) || []).length >= 2,
    "Issue #191: SW cache version must remain in lockstep (>= SW v60) across version.js, sw.js, and index.html"
  );
  assert.strictEqual(WhackApp191.plugin.supportsPartialResults, true, "Issue #191: supportsPartialResults must be true");
  assert.strictEqual(WhackApp191.plugin.focusedGrammarOnSkipCalib, true, "Issue #191: focusedGrammarOnSkipCalib must be true");
  assert.strictEqual(WhackApp191.plugin.captureFrameSize, 2048, "Issue #191: captureFrameSize must be 2048");

  // 24b. Strict zero-duplicate concept spawning (all forms of 7 including 10-frame 7 and 7th)
  const sevenForms = [
    { id: "num-digit-7", display_token: "7", spoken_text: "seven", label: "Number 7", accepted_utterances: ["seven", "7"] },
    { id: "qty-tenframe-7", label: "10-frame 7", spoken_text: "seven", accepted_utterances: ["seven", "7"] },
    { id: "qty-tenframe-label-only", label: "10-frame 7", accepted_utterances: ["seven"] },
    { id: "qty-fingers-7", label: "7 fingers", spoken_text: "seven", accepted_utterances: ["seven"] },
    { id: "qty-tally-7", label: "7 tally marks", spoken_text: "seven", accepted_utterances: ["seven"] },
    { id: "qty-domino-7", label: "Domino 5 and 2", spoken_text: "seven", accepted_utterances: ["seven"] },
    { id: "qty-dice-7", label: "Dice 6 and 1", spoken_text: "seven", accepted_utterances: ["seven"] },
    { id: "num-word-seven", label: "seven", spoken_text: "seven", accepted_utterances: ["seven"] },
    { id: "ord-7th", label: "7th", spoken_text: "seventh", accepted_utterances: ["seventh", "7th"] },
  ];
  for (const form of sevenForms) {
    const key = ConceptKey191.getCanonicalConceptKey(form);
    assert.ok(key === "num:7" || key === "ord:7", `Issue #191: ${form.id} must resolve to num:7 or ord:7 (got ${key})`);
  }
  for (let i = 0; i < sevenForms.length; i++) {
    for (let j = i + 1; j < sevenForms.length; j++) {
      assert.strictEqual(
        engineMod.isConfusablePair(sevenForms[i], sevenForms[j]),
        true,
        `Issue #191: ${sevenForms[i].id} and ${sevenForms[j].id} must be confusable`
      );
    }
  }
  const sevenOnlyEng = engineMod.createWhackAMoleEngine({
    items: sevenForms,
    tier: 3,
    voiceMatcher,
    rng: () => 0,
  });
  sevenOnlyEng.start(0);
  sevenOnlyEng.tick(0);
  sevenOnlyEng.tick(2000);
  sevenOnlyEng.tick(4000);
  assert.strictEqual(
    sevenOnlyEng.getState().activeMoles.length,
    1,
    "Issue #191: spawner must never co-spawn two forms of 7 (including 10-frame 7 and 7th)"
  );

  // 24c. Arcade scoring: quick-bop (+150), streak multipliers (x2 at 3+, x3 at 5+), golden 2x, duck-down reset, final-3 ramp, and Best Score storage
  const arcadeItems = [
    { id: "color-red", tier: 1, label: "Red", spoken_text: "red", accepted_utterances: ["red"] },
    { id: "color-blue", tier: 1, label: "Blue", spoken_text: "blue", accepted_utterances: ["blue"] },
    { id: "color-green", tier: 1, label: "Green", spoken_text: "green", accepted_utterances: ["green"] },
    { id: "color-yellow", tier: 1, label: "Yellow", spoken_text: "yellow", accepted_utterances: ["yellow"] },
    { id: "color-orange", tier: 1, label: "Orange", spoken_text: "orange", accepted_utterances: ["orange"] },
    { id: "color-purple", tier: 1, label: "Purple", spoken_text: "purple", accepted_utterances: ["purple"] },
  ];
  const arcadeEng = engineMod.createWhackAMoleEngine({
    items: arcadeItems,
    tier: 1,
    roundTargetBops: 6,
    goldenSpawnChance: 0,
    voiceMatcher,
    rng: () => 0.5,
  });
  arcadeEng.start(1000);
  arcadeEng.tick(1000);
  const m1 = arcadeEng.getState().activeMoles[0];
  // Quick bop (within 40% dwell) at streak 1 -> 150
  const r1 = arcadeEng.handleUtterance(m1.item.spoken_text, { nowMs: 2000 });
  assert.strictEqual(r1.action, "bop");
  assert.strictEqual(r1.isQuickBop, true);
  assert.strictEqual(r1.pointsAwarded, 150);
  assert.strictEqual(r1.streak, 1);

  // Slow bop (after 40% dwell) at streak 2 -> 100
  arcadeEng.tick(3000);
  const m2 = arcadeEng.getState().activeMoles[0];
  const r2 = arcadeEng.handleUtterance(m2.item.spoken_text, { nowMs: 9000 });
  assert.strictEqual(r2.isQuickBop, false);
  assert.strictEqual(r2.pointsAwarded, 100);
  assert.strictEqual(r2.streak, 2);

  // Quick bop at streak 3 -> 150 * 2 = 300
  arcadeEng.tick(10000);
  const m3 = arcadeEng.getState().activeMoles[0];
  const r3 = arcadeEng.handleUtterance(m3.item.spoken_text, { nowMs: 10500 });
  assert.strictEqual(r3.streak, 3);
  assert.strictEqual(r3.streakMultiplier, 2);
  assert.strictEqual(r3.pointsAwarded, 300);
  // Final-3 ramp engages when <= 3 bops remain (6 - 3 = 3)
  assert.strictEqual(arcadeEng.getState().isFinalRamp, true, "Issue #191: final-3 speed ramp must engage when <= 3 bops remain");

  // Guaranteed golden critter spawns when goldenSpawnChance=0 and remaining bops <= 2
  arcadeEng.tick(11000);
  const m4 = arcadeEng.getState().activeMoles[0];
  const r4 = arcadeEng.handleUtterance(m4.item.spoken_text, { nowMs: 11500 });
  assert.strictEqual(r4.streak, 4);
  arcadeEng.tick(12000);
  const m5 = arcadeEng.getState().activeMoles[0];
  assert.strictEqual(m5.isGolden, true, "Issue #191: Golden Critter must be guaranteed at least once per round");
  const r5 = arcadeEng.handleUtterance(m5.item.spoken_text, { nowMs: 12500 });
  assert.strictEqual(r5.streak, 5);
  assert.strictEqual(r5.streakMultiplier, 3);
  assert.strictEqual(r5.isGolden, true);
  assert.strictEqual(r5.pointsAwarded, 150 * 3 * 2, "Issue #191: Golden quick bop at streak 5 must award 900 pts");

  // Streak resets gently on duck-down
  arcadeEng.tick(13000);
  arcadeEng.tick(30000);
  assert.strictEqual(arcadeEng.getState().streak, 0, "Issue #191: streak must reset gently on mole duck-down");

  // Best score persistence helper
  const memStore = { _d: {}, getItem(k) { return this._d[k] || null; }, setItem(k, v) { this._d[k] = String(v); } };
  const b1 = engineMod.updateBestScore(1200, memStore);
  assert.strictEqual(b1.isNewBest, true);
  assert.strictEqual(b1.bestScore, 1200);
  const b2 = engineMod.updateBestScore(900, memStore);
  assert.strictEqual(b2.isNewBest, false);
  assert.strictEqual(b2.bestScore, 1200);
  assert.ok(engineMod.formatScoreSummary({ score: 1200, maxStreak: 5 }, b1).headline.includes("NEW BEST!"));

  // 24d. Instant partial-result voice matching, no stop/retry on partials, and dedupe window on trailing final
  const partialEng = engineMod.createWhackAMoleEngine({
    items: arcadeItems,
    tier: 1,
    voiceMatcher,
    rng: () => 0,
  });
  partialEng.start(1000);
  partialEng.tick(1000);
  const pMole = partialEng.getState().activeMoles[0];
  // Partial "stop" must be ignored
  const pStop = partialEng.handlePartialUtterance("stop", { nowMs: 1100 });
  assert.strictEqual(pStop.action, "ignored_partial_command");
  assert.strictEqual(partialEng.getState().status, "playing");
  // Unrecognized partial must NOT increment retry counter
  const pNoise = partialEng.handlePartialUtterance("banana", { nowMs: 1200 });
  assert.strictEqual(pNoise.action, "ignored_partial");
  assert.strictEqual(partialEng.getState().unrecognizedCount, 0);
  // Matching partial bops immediately
  const pBop = partialEng.handlePartialUtterance(pMole.item.spoken_text, { nowMs: 1300 });
  assert.strictEqual(pBop.action, "bop");
  assert.strictEqual(pBop.isPartial, true);
  assert.strictEqual(partialEng.getState().bops, 1);
  // Trailing final transcript within dedupe window must NOT double-count or increment retry
  const trailingFinal = partialEng.handleUtterance(pMole.item.spoken_text, { nowMs: 1600 });
  assert.strictEqual(trailingFinal.action, "ignored_partial_dedupe");
  assert.strictEqual(partialEng.getState().bops, 1);
  assert.strictEqual(partialEng.getState().unrecognizedCount, 0);

  // 24e. CSS classes for HUD pill, golden critter, and floating +points popup
  assert.ok(
    whackCss191.includes(".whack-hud-pill") &&
      whackCss191.includes(".mole-hole.golden") &&
      whackCss191.includes(".golden-crown") &&
      whackCss191.includes(".bop-score-pop"),
    "Issue #191: styles.css must define .whack-hud-pill, .mole-hole.golden, .golden-crown, and .bop-score-pop"
  );
}

console.log(
  "WHACK-A-MOLE POC TESTS PASSED | Launcher, direct Play + optional Mic Check + version badge, anti-confusion spawner, canonical concept dedupe & bop cooldown, multi-mole voice matching, 2-retry hint + mic-gating, tier scaling, offline CSP/SW v16, >=44px mobile touch targets / compact fold, VAD/session lifecycle guards, ARIA tab / disclosure indicator, consolidated Version B Peek-then-Pop, A1 top-held belly panels, 3-layer pop-out dirt hole, Issue #183 borderless Sunlit Clover 7-hole 2-3-2 meadow, and Issue #191 arcade scoring/partial voice/zero-duplicate concepts verified."
);
