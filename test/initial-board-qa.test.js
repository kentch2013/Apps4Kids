#!/usr/bin/env node
"use strict";

const assert = require("assert");
const fs = require("fs");
const path = require("path");

const ROOT = path.resolve(__dirname, "..");
const WEB_POC_DIR = path.join(ROOT, "web-poc");

const VoiceMatcher = require(path.join(WEB_POC_DIR, "shared", "voice-matcher.js"));
const Critters = require(path.join(WEB_POC_DIR, "shared", "critters.js"));
const WhackEngine = require(path.join(WEB_POC_DIR, "games", "whack-a-mole", "engine.js"));
const SteppingEngine = require(path.join(WEB_POC_DIR, "games", "stepping-stones", "engine.js"));
const SteppingApp = require(path.join(WEB_POC_DIR, "games", "stepping-stones", "app.js"));
const MemoryEngine = require(path.join(WEB_POC_DIR, "games", "memory-match", "engine.js"));
const MemoryApp = require(path.join(WEB_POC_DIR, "games", "memory-match", "app.js"));
const HexEngine = require(path.join(WEB_POC_DIR, "shared", "hex-bubble-engine.js"));
const FactRules = require(path.join(WEB_POC_DIR, "shared", "fact-family-rules.js"));
const BubbleApp = require(path.join(WEB_POC_DIR, "games", "fact-bubble-shooter", "app.js"));
const SnakeEngine = require(path.join(WEB_POC_DIR, "shared", "sequence-snake-engine.js"));
const DirectionalVoice = require(path.join(WEB_POC_DIR, "shared", "directional-voice.js"));
const SnakeApp = require(path.join(WEB_POC_DIR, "games", "sequence-snake", "app.js"));
const ApiKeyStore = require(path.join(WEB_POC_DIR, "shared", "api-key-store.js"));
const RhythmEngine = require(path.join(WEB_POC_DIR, "games", "rhythm-match", "engine.js"));
const RhythmApp = require(path.join(WEB_POC_DIR, "games", "rhythm-match", "app.js"));
const ArithmeticVoice = require(path.join(WEB_POC_DIR, "shared", "arithmetic-voice.js"));
const VeggieEngine = require(path.join(WEB_POC_DIR, "games", "veggie-squad", "engine.js"));
const VeggieApp = require(path.join(WEB_POC_DIR, "games", "veggie-squad", "app.js"));

const ACTIVE_DOMAINS = [
  "02_numbers_quantities",
  "04_shapes_spatial",
  "05_colors_measurement",
];

function loadDomainItems(domainId) {
  const filePath = path.join(ROOT, "preschool-curriculum", "core", `${domainId}.json`);
  const parsed = JSON.parse(fs.readFileSync(filePath, "utf8"));
  return Array.isArray(parsed) ? parsed : parsed.items || [];
}

function loadAssetsManifest() {
  const filePath = path.join(ROOT, "assets", "manifest.json");
  return JSON.parse(fs.readFileSync(filePath, "utf8"));
}

function createMockClassList(el) {
  function getSet() {
    return new Set(String(el.className || "").split(/\s+/).filter(Boolean));
  }
  function commit(set) {
    el.className = Array.from(set).join(" ");
  }
  return {
    add(...names) {
      const s = getSet();
      for (const n of names) if (n) s.add(n);
      commit(s);
    },
    remove(...names) {
      const s = getSet();
      for (const n of names) s.delete(n);
      commit(s);
    },
    toggle(name, force) {
      const s = getSet();
      const on = typeof force === "boolean" ? force : !s.has(name);
      if (on) s.add(name);
      else s.delete(name);
      commit(s);
      return on;
    },
    contains(name) {
      return getSet().has(name);
    },
  };
}

function matchesSimpleSelector(node, selector) {
  const sel = String(selector || "").trim();
  if (!sel) return false;
  if (sel.startsWith(".")) {
    const cls = sel.slice(1);
    return String(node.className || "").split(/\s+/).includes(cls);
  }
  if (sel.startsWith("#")) {
    return node.id === sel.slice(1);
  }
  return String(node.tagName || "").toLowerCase() === sel.toLowerCase();
}

function createMockElement(tagName, ownerDoc) {
  let _innerHTML = "";
  const el = {
    tagName: String(tagName || "div").toUpperCase(),
    id: "",
    className: "",
    textContent: "",
    hidden: false,
    type: "",
    src: "",
    alt: "",
    draggable: false,
    attributes: {},
    children: [],
    ownerDocument: ownerDoc,
    get innerHTML() {
      return _innerHTML;
    },
    set innerHTML(val) {
      _innerHTML = String(val == null ? "" : val);
      if (_innerHTML === "") {
        this.children = [];
      }
    },
    setAttribute(name, value) {
      this.attributes[name] = String(value);
      if (name === "id") this.id = String(value);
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
    querySelectorAll(selector) {
      const out = [];
      (function walk(node) {
        for (const ch of node.children || []) {
          if (matchesSimpleSelector(ch, selector)) out.push(ch);
          walk(ch);
        }
      })(this);
      return out;
    },
    querySelector(selector) {
      return this.querySelectorAll(selector)[0] || null;
    },
  };
  el.classList = createMockClassList(el);
  return el;
}

function createMockDocument() {
  const doc = {
    createElement(tag) {
      return createMockElement(tag, doc);
    },
  };
  return doc;
}

function collectHtml(node) {
  let out = node.innerHTML || "";
  for (const ch of node.children || []) {
    out += collectHtml(ch);
  }
  return out;
}

function withMockDocument(fn) {
  const prevDoc = global.document;
  const mockDoc = createMockDocument();
  global.document = mockDoc;
  try {
    return fn(mockDoc);
  } finally {
    if (typeof prevDoc === "undefined") {
      delete global.document;
    } else {
      global.document = prevDoc;
    }
  }
}

let passed = 0;
function test(name, fn) {
  fn();
  passed += 1;
  console.log(`PASS: ${name}`);
}

const allActiveItems = ACTIVE_DOMAINS.flatMap((d) => loadDomainItems(d));
const colorItems = loadDomainItems("05_colors_measurement");
const shapeItems = loadDomainItems("04_shapes_spatial");
const assetsManifest = loadAssetsManifest();

// 1. npm test wiring guard
test("1. package.json wires test/initial-board-qa.test.js into npm test", () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, "package.json"), "utf8"));
  assert.ok(
    pkg.scripts && typeof pkg.scripts.test === "string" && pkg.scripts.test.includes("node test/initial-board-qa.test.js"),
    "package.json scripts.test must execute node test/initial-board-qa.test.js"
  );
});

// 2. Game #1: Whack-a-Mole initial holes & immediate active mole spawn across Tiers 1-4
test("2. Whack-a-Mole initializes 7 holes and spawns >= 1 active mole on initial tick across Tiers 1-4", () => {
  assert.strictEqual(WhackEngine.HOLE_COUNT, 7, "Whack-a-Mole HOLE_COUNT must be 7");
  const hostSrc = fs.readFileSync(path.join(WEB_POC_DIR, "games", "whack-a-mole", "app.js"), "utf8");
  assert.ok(
    hostSrc.includes("for (let i = 0; i < EngineMod.HOLE_COUNT; i++)") &&
      hostSrc.includes('hole.className = "mole-hole"'),
    "whack-a-mole/app.js must populate EngineMod.HOLE_COUNT .mole-hole slots on boot"
  );

  for (const tier of [1, 2, 3, 4]) {
    const eng = WhackEngine.createWhackAMoleEngine({
      items: allActiveItems,
      tier,
      voiceMatcher: VoiceMatcher,
      seed: 100 + tier,
    });
    const started = eng.start(0);
    assert.strictEqual(started.status, "playing", `Whack-a-Mole tier ${tier} must enter playing status`);

    const events = eng.tick(0);
    const spawnEvents = events.filter((e) => e.type === "pop_up");
    const st = eng.getState();

    assert.ok(spawnEvents.length >= 1, `Whack-a-Mole tier ${tier} must emit >= 1 initial spawn event`);
    assert.ok(
      Array.isArray(st.activeMoles) && st.activeMoles.length >= 1,
      `Whack-a-Mole tier ${tier} must have >= 1 activeMole on initial board, got ${st.activeMoles && st.activeMoles.length}`
    );
    for (const mole of st.activeMoles) {
      assert.ok(
        Number.isInteger(mole.holeIndex) && mole.holeIndex >= 0 && mole.holeIndex < WhackEngine.HOLE_COUNT,
        `Active mole holeIndex ${mole.holeIndex} out of bounds`
      );
      assert.ok(mole.item && mole.item.id, "Active mole must carry a valid curriculum item");
    }
  }
});

// 3. Game #2: Voice Stepping-Stone Trail populated active row & rendered .trail-stone DOM across Tiers 1-4
test("3. Stepping Stones mounts with populated active row stones and renders .trail-stone elements across Tiers 1-4", () => {
  withMockDocument((mockDoc) => {
    for (const tier of [1, 2, 3, 4]) {
      const boardEl = mockDoc.createElement("div");
      const ctrl = SteppingApp.createController({
        engineMod: SteppingEngine,
        voiceMatcher: VoiceMatcher,
        crittersMod: Critters,
        boardEl,
        dryRunBarEl: null,
        getAssetsManifest: () => assetsManifest,
        isPromptMicGated: () => false,
        renderStars: () => {},
        setMicIndicator: () => {},
        playSfx: () => {},
        playPromptSequence: () => {},
        onRoundWin: () => {},
        onStopCommand: () => {},
      });

      ctrl.createEngineForSession(allActiveItems, { domains: ACTIVE_DOMAINS, tier }, { seed: 200 + tier });
      ctrl.startRound(0);

      const st = ctrl.getEngine().getState();
      const expectedStones = tier === 1 ? 2 : 3;
      assert.ok(Array.isArray(st.trail) && st.trail.length >= 4, `Stepping Stones tier ${tier} must generate >= 4 rows`);
      assert.ok(
        st.currentRow && Array.isArray(st.currentRow.stones) && st.currentRow.stones.length === expectedStones,
        `Stepping Stones tier ${tier} active row must have ${expectedStones} stones, got ${st.currentRow && st.currentRow.stones.length}`
      );

      const renderedStones = boardEl.querySelectorAll(".trail-stone");
      assert.strictEqual(
        renderedStones.length,
        expectedStones,
        `Stepping Stones tier ${tier} must render ${expectedStones} .trail-stone elements, got ${renderedStones.length}`
      );
      for (const stoneEl of renderedStones) {
        const lane = stoneEl.getAttribute("data-lane");
        assert.ok(
          lane === "left" || lane === "center" || lane === "right",
          `Stepping Stones tier ${tier} .trail-stone must carry valid data-lane, got ${lane}`
        );
      }
      assert.ok(boardEl.querySelector(".trail-progress"), `Stepping Stones tier ${tier} must render .trail-progress`);
      assert.ok(boardEl.querySelector(".trail-near-bank"), `Stepping Stones tier ${tier} must render .trail-near-bank`);
      assert.ok(boardEl.querySelector(".trail-far-bank"), `Stepping Stones tier ${tier} must render .trail-far-bank`);
      assert.ok(boardEl.querySelector(".trail-far-goal"), `Stepping Stones tier ${tier} must render .trail-far-goal`);
      assert.ok(boardEl.querySelector(".trail-mascot"), `Stepping Stones tier ${tier} must render .trail-mascot`);
      assert.strictEqual(
        boardEl.getAttribute("data-frog-perch"),
        "bank",
        `Stepping Stones tier ${tier} must start with frog perched on near bank`
      );
      assert.strictEqual(
        boardEl.getAttribute("data-completed-steps"),
        "0",
        `Stepping Stones tier ${tier} must start with data-completed-steps=0`
      );

      ctrl.reset();
    }
  });
});

// 4. Game #3: Memory Match exact initial card count (5x2 = 10, 5x4 = 20) across all 3 decks
test("4. Memory Match mounts and renders exact non-empty card counts for 5x2 (10) and 5x4 (20) across all decks", () => {
  withMockDocument((mockDoc) => {
    const presets = [
      { preset: "5x2", expectedCards: 10 },
      { preset: "5x4", expectedCards: 20 },
    ];
    const decks = [
      { deckType: "colors", items: colorItems },
      { deckType: "shapes", items: shapeItems },
      { deckType: "critters", items: [] },
    ];

    for (const { preset, expectedCards } of presets) {
      for (const { deckType, items } of decks) {
        const boardEl = mockDoc.createElement("div");
        const ctrl = MemoryApp.createController({
          engineMod: MemoryEngine,
          crittersMod: Critters,
          boardEl,
          dryRunBarEl: null,
          getAssetsManifest: () => assetsManifest,
          renderStars: () => {},
          playSfx: () => {},
          playPromptSequence: () => {},
          onRoundWin: () => {},
          onStopCommand: () => {},
          setTimeoutFn: () => 1,
          clearTimeoutFn: () => {},
        });

        ctrl.mount(boardEl, {
          gameId: "memory-match",
          curriculumItems: items,
          memoryOptions: { preset, deckType, chunkId: "A-E", autoAdvanceChunk: false },
        });
        ctrl.startRound();

        const st = ctrl.getEngine().getState();
        assert.strictEqual(
          st.cards.length,
          expectedCards,
          `Memory Match ${preset}/${deckType} state.cards must contain ${expectedCards} cards, got ${st.cards.length}`
        );

        const renderedCards = boardEl.querySelectorAll(".memory-card");
        assert.strictEqual(
          renderedCards.length,
          expectedCards,
          `Memory Match ${preset}/${deckType} must render ${expectedCards} .memory-card buttons, got ${renderedCards.length}`
        );

        const colHeaders = boardEl.querySelectorAll(".memory-col-header");
        assert.strictEqual(
          colHeaders.length,
          5,
          `Memory Match ${preset}/${deckType} must render 5 column headers, got ${colHeaders.length}`
        );

        ctrl.unmount();
      }
    }
  });
});

// 5. Game #4: Fact Bubbles populated ceiling rows (20 bubbles) & bubble-hit trajectory across all modes and presets
test("5. Fact Bubbles mounts with 20 populated ceiling bubbles and bubble-hit trajectory across all modes and presets", () => {
  const modes = ["clear", "endless"];
  const presets = ["1-5", "1-8", "1-10", "1-11"];

  for (const mode of modes) {
    for (const rangePreset of presets) {
      const range = FactRules.normalizeRange({ preset: rangePreset });
      const mockDoc = createMockDocument();
      const boardEl = mockDoc.createElement("div");
      const ctrl = BubbleApp.createController({
        hexEngine: HexEngine,
        rulesMod: FactRules,
        crittersMod: Critters,
        playSfx: () => {},
      });

      ctrl.mount(boardEl, { mode, rangePreset });
      const st = ctrl.getState();
      const count = HexEngine.countBubbles(st.grid);
      assert.strictEqual(
        count,
        20,
        `Fact Bubbles ${mode}/${rangePreset} must populate 20 ceiling bubbles, got ${count}`
      );

      for (let r = 0; r < 3; r += 1) {
        for (let c = 0; c < st.grid[r].length; c += 1) {
          const cell = st.grid[r][c];
          assert.ok(
            cell && Number.isInteger(cell.value) && cell.value >= range.minNumber && cell.value <= range.maxNumber,
            `Fact Bubbles ${mode}/${rangePreset} cell (${r},${c}) out of bounds`
          );
        }
      }

      const traj = HexEngine.computeTrajectory(st);
      assert.strictEqual(
        traj.hitType,
        "bubble",
        `Fact Bubbles ${mode}/${rangePreset} initial trajectory must hit an occupied bubble`
      );
      assert.ok(
        traj.landingCell && traj.landingCell.row >= 3,
        `Fact Bubbles ${mode}/${rangePreset} landing row must be >= 3 (not empty Row 0)`
      );

      const html = collectHtml(boardEl);
      const renderedCells = html.match(/<g class="bubble-cell"/g) || [];
      const renderedLabels = html.match(/<text class="bubble-label"/g) || [];
      assert.strictEqual(
        renderedCells.length,
        20,
        `Fact Bubbles ${mode}/${rangePreset} must render 20 .bubble-cell SVG groups, got ${renderedCells.length}`
      );
      assert.strictEqual(
        renderedLabels.length,
        20,
        `Fact Bubbles ${mode}/${rangePreset} must render 20 .bubble-label SVG texts, got ${renderedLabels.length}`
      );

      ctrl.unmount();
    }
  }
});

// 6. Game #5: Caterpillar Crawl (Sequence Snake) populated food tiles & sequence strip across all modes
test("6. Caterpillar Crawl mounts and renders non-empty food tiles and sequence strip across Numbers and Words modes", () => {
  const scenarios = [
    { label: "numbers_1_5", snakeOptions: { mode: "numbers_1_5", avatarId: "green" }, expectedCount: 5, wordCue: null },
    { label: "numbers_1_10", snakeOptions: { mode: "numbers_1_10", avatarId: "rainbow" }, expectedCount: 10, wordCue: null },
    { label: "words/CAT", snakeOptions: { mode: "words", avatarId: "red", word: "CAT" }, expectedCount: 3, wordCue: "CAT" },
    { label: "words/DOG", snakeOptions: { mode: "words", avatarId: "blue", word: "DOG" }, expectedCount: 3, wordCue: "DOG" },
    { label: "words/SUN", snakeOptions: { mode: "words", avatarId: "yellow", word: "SUN" }, expectedCount: 3, wordCue: "SUN" },
    { label: "words/FROG", snakeOptions: { mode: "words", avatarId: "green", word: "FROG" }, expectedCount: 4, wordCue: "FROG" },
  ];

  for (const sc of scenarios) {
    const boardEl = { innerHTML: "" };
    const ctrl = SnakeApp.createController({
      engineMod: SnakeEngine,
      voiceMod: DirectionalVoice,
      crittersMod: Critters,
      boardEl,
      setIntervalFn: () => 1,
      clearIntervalFn: () => {},
      setTimeoutFn: () => 1,
      clearTimeoutFn: () => {},
    });

    ctrl.mount(boardEl, { snakeOptions: sc.snakeOptions });
    ctrl.startRound();

    const st = ctrl.getState();
    assert.strictEqual(
      st.foods.length,
      sc.expectedCount,
      `Caterpillar Crawl ${sc.label} state.foods must have ${sc.expectedCount} tiles, got ${st.foods.length}`
    );

    const foodMatches = boardEl.innerHTML.match(/class="snake-food-tile(?:\s|")/g) || [];
    assert.strictEqual(
      foodMatches.length,
      sc.expectedCount,
      `Caterpillar Crawl ${sc.label} must render ${sc.expectedCount} .snake-food-tile SVG groups, got ${foodMatches.length}`
    );

    const seqMatches = boardEl.innerHTML.match(/class="snake-seq-item(?:\s|")/g) || [];
    assert.strictEqual(
      seqMatches.length,
      sc.expectedCount,
      `Caterpillar Crawl ${sc.label} must render ${sc.expectedCount} .snake-seq-item strip badges, got ${seqMatches.length}`
    );

    if (sc.wordCue) {
      assert.ok(
        boardEl.innerHTML.includes(`data-word-cue="${sc.wordCue}"`),
        `Caterpillar Crawl ${sc.label} must render data-word-cue="${sc.wordCue}"`
      );
    }

    ctrl.unmount();
  }
});

// 7. Rhythm Match: non-empty SVG metronome, 4 beat dots, and critter sprite on mount/start
test("7. Rhythm Match mounts with #rhythmPendulum, 4 .rhythm-beat-dot elements, and shared critter sprite", () => {
  const boardEl = { innerHTML: "" };
  const ctrl = RhythmApp.createController({
    engineMod: RhythmEngine,
    apiKeyStoreMod: ApiKeyStore,
    micRhythmMod: null,
    crittersMod: Critters,
    boardEl,
    requestAnimationFrameFn: () => 1,
    cancelAnimationFrameFn: () => {},
    setTimeoutFn: () => 1,
    clearTimeoutFn: () => {},
  });

  ctrl.mount(boardEl, { tier: 1, rhythmOptions: { bpm: 84, seed: 11 } });
  ctrl.startRound(1000);

  const st = ctrl.getState();
  assert.strictEqual(st.status, "playing", "Rhythm Match state.status must be playing on startRound()");
  assert.ok(boardEl.innerHTML.includes('id="rhythmPendulum"'), "Rhythm Match must render #rhythmPendulum");
  assert.ok(boardEl.innerHTML.includes('id="rhythmClapCue"'), "Rhythm Match must render #rhythmClapCue");
  assert.ok(boardEl.innerHTML.includes('id="rhythmBpmBadge"'), "Rhythm Match must render #rhythmBpmBadge");
  const beatDots = boardEl.innerHTML.match(/class="rhythm-beat-dot(?:\s|")/g) || [];
  assert.strictEqual(beatDots.length, 4, `Rhythm Match must render 4 .rhythm-beat-dot elements, got ${beatDots.length}`);
  assert.ok(boardEl.innerHTML.includes("bunny_normal.webp"), "Rhythm Match must render shared critter sprite");

  ctrl.unmount();
});

// 8. Veggie Squad: non-empty 2D Canvas, 3 lives, timer bar, heard pill, and zero clickable buttons across Tiers 1-4
test("8. Veggie Squad mounts with 2D Canvas, 3 life icons, timer bar, and zero clickable buttons across Tiers 1-4", () => {
  withMockDocument((mockDoc) => {
    for (const tier of [1, 2, 3, 4]) {
      const boardEl = mockDoc.createElement("div");
      const ctrl = VeggieApp.createController({
        engineMod: VeggieEngine,
        voiceMod: ArithmeticVoice,
        boardEl,
        dryRunBarEl: null,
        renderStars: () => {},
        setMicIndicator: () => {},
        playSfx: () => {},
        onRoundWin: () => {},
        onStopCommand: () => {},
      });

      ctrl.createEngineForSession([], { tier }, { seed: 800 + tier });
      ctrl.startRound(1000);

      const st = ctrl.getState();
      assert.strictEqual(st.status, "playing", `Veggie Squad tier ${tier} must enter playing status`);
      assert.strictEqual(st.lives, 3, `Veggie Squad tier ${tier} must start with 3 lives`);
      assert.ok(Array.isArray(st.activeRow) && st.activeRow.length >= 2, `Veggie Squad tier ${tier} must populate >= 2 active gates`);
      assert.ok(boardEl.querySelector("canvas"), `Veggie Squad tier ${tier} must render a <canvas> element`);
      assert.strictEqual(
        boardEl.querySelectorAll(".veggie-life-icon").length,
        3,
        `Veggie Squad tier ${tier} must render 3 .veggie-life-icon elements`
      );
      assert.ok(boardEl.querySelector(".veggie-timer-bar"), `Veggie Squad tier ${tier} must render .veggie-timer-bar`);
      assert.ok(boardEl.querySelector(".veggie-heard-pill"), `Veggie Squad tier ${tier} must render .veggie-heard-pill`);
      assert.strictEqual(
        boardEl.querySelectorAll("button").length,
        0,
        `Veggie Squad tier ${tier} must render ZERO clickable <button> elements inside #veggieBoard`
      );

      ctrl.unmount();
    }
  });
});

console.log(`ALL ${passed} INITIAL-BOARD QA TESTS PASSED (7/7 games verified non-empty on mount/start).`);
