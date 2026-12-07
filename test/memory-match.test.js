"use strict";

const assert = require("assert");
const fs = require("fs");
const path = require("path");

const ROOT = path.resolve(__dirname, "..");

function loadJson(relPath) {
  return JSON.parse(fs.readFileSync(path.join(ROOT, relPath), "utf8"));
}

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

const MODULE_PATHS = [
  "web-poc/shared/concept-key.js",
  "web-poc/shared/coordinate-grid.js",
  "web-poc/games/memory-match/engine.js",
];

// 1. Module Existence, Zero-DOM & Offline Policy
test("1. Module existence, zero-DOM, and offline policy", () => {
  for (const rel of MODULE_PATHS) {
    const abs = path.join(ROOT, rel);
    assert.ok(fs.existsSync(abs), `Missing module: ${rel}`);
    const src = fs.readFileSync(abs, "utf8");
    assert.ok(!/https?:\/\//i.test(src), `External URL found in ${rel}`);
    const loaded = require(abs);
    assert.ok(loaded && typeof loaded === "object", `Failed to load ${rel}`);
  }
});

const ConceptKey = require(path.join(ROOT, "web-poc/shared/concept-key.js"));
const CoordinateGrid = require(path.join(ROOT, "web-poc/shared/coordinate-grid.js"));
const Engine = require(path.join(ROOT, "web-poc/games/memory-match/engine.js"));

// 2. Portable Canonical Concept Key
test("2. Portable canonical concept key deduplication", () => {
  const fourVariants = [
    { id: "num-digit-4", display_token: "4", spoken_text: "four", label: "4" },
    { id: "qty-dots-4", display_token: "4", spoken_text: "four dots", label: "4 dots" },
    { id: "qty-fingers-4", spoken_text: "four fingers", label: "4 fingers" },
    { id: "num-word-four", spoken_text: "four", label: "four" },
    { id: "num-five-frame-4", spoken_text: "four", label: "five-frame 4" },
  ];
  for (const item of fourVariants) {
    assert.strictEqual(
      ConceptKey.getCanonicalConceptKey(item),
      "num:4",
      `Expected num:4 for ${item.id}`
    );
  }

  assert.strictEqual(
    ConceptKey.getCanonicalConceptKey({ id: "color-red", spoken_text: "red", label: "Red" }),
    "concept:red"
  );
  assert.strictEqual(
    ConceptKey.getCanonicalConceptKey({ id: "shape-2d-star", spoken_text: "star", label: "Star" }),
    "concept:star"
  );

  assert.notStrictEqual(
    ConceptKey.getCanonicalConceptKey({ id: "num-digit-3", display_token: "3", spoken_text: "three" }),
    ConceptKey.getCanonicalConceptKey({ id: "num-digit-4", display_token: "4", spoken_text: "four" })
  );
  assert.notStrictEqual(
    ConceptKey.getCanonicalConceptKey({ id: "color-red", spoken_text: "red" }),
    ConceptKey.getCanonicalConceptKey({ id: "color-blue", spoken_text: "blue" })
  );
});

// 3. 5-Column Alphabet Chunk Cycling
test("3. 5-column alphabet chunk cycling and grid coordinates", () => {
  const chunkIds = CoordinateGrid.ALPHABET_CHUNKS.map((c) => c.id);
  assert.deepStrictEqual(chunkIds, ["A-E", "F-J", "K-O", "P-T", "V-Z"]);
  for (const chunk of CoordinateGrid.ALPHABET_CHUNKS) {
    assert.strictEqual(chunk.letters.length, 5);
  }
  assert.deepStrictEqual(CoordinateGrid.ALPHABET_CHUNK_MAP["U-Y"], ["U", "V", "W", "X", "Y"]);

  assert.strictEqual(CoordinateGrid.getNextChunkId("A-E"), "F-J");
  assert.strictEqual(CoordinateGrid.getNextChunkId("F-J"), "K-O");
  assert.strictEqual(CoordinateGrid.getNextChunkId("K-O"), "P-T");
  assert.strictEqual(CoordinateGrid.getNextChunkId("P-T"), "V-Z");
  assert.strictEqual(CoordinateGrid.getNextChunkId("V-Z"), "A-E");

  const grid5x2 = CoordinateGrid.buildGridCoordinates({ preset: "5x2", chunkId: "A-E" });
  assert.strictEqual(grid5x2.coordinates.length, 10);
  assert.strictEqual(grid5x2.coordinates[0].id, "A1");
  assert.strictEqual(grid5x2.coordinates[9].id, "E2");

  const grid5x4 = CoordinateGrid.buildGridCoordinates({ preset: "5x4", chunkId: "F-J" });
  assert.strictEqual(grid5x4.coordinates.length, 20);
  assert.strictEqual(grid5x4.coordinates[0].id, "F1");
  assert.strictEqual(grid5x4.coordinates[19].id, "J4");
});

// 4. Board Generation, Even-Pair Invariants & Deck Uniqueness
test("4. Board generation, even-pair invariants, and deck uniqueness", () => {
  const shapesData = loadJson("preschool-curriculum/core/04_shapes_spatial.json");
  const colorsData = loadJson("preschool-curriculum/core/05_colors_measurement.json");
  const curriculumItems = [
    ...(shapesData.items || []),
    ...(colorsData.items || []),
  ];

  const colorsState = Engine.createGameState({
    preset: "5x2",
    deckType: "colors",
    curriculumItems,
  });
  assert.strictEqual(colorsState.cards.length, 10);
  const colorCounts = new Map();
  for (const card of colorsState.cards) {
    colorCounts.set(card.conceptKey, (colorCounts.get(card.conceptKey) || 0) + 1);
  }
  assert.strictEqual(colorCounts.size, 5);
  for (const count of colorCounts.values()) {
    assert.strictEqual(count, 2);
  }

  const shapesState = Engine.createGameState({
    preset: "5x4",
    deckType: "shapes",
    curriculumItems,
  });
  assert.strictEqual(shapesState.cards.length, 20);
  const shapeCounts = new Map();
  for (const card of shapesState.cards) {
    shapeCounts.set(card.conceptKey, (shapeCounts.get(card.conceptKey) || 0) + 1);
  }
  assert.strictEqual(shapeCounts.size, 10);
  for (const count of shapeCounts.values()) {
    assert.strictEqual(count, 2);
  }

  const crittersState = Engine.createGameState({
    preset: "5x4",
    deckType: "critters",
  });
  assert.strictEqual(crittersState.cards.length, 20);
  const critterCounts = new Map();
  for (const card of crittersState.cards) {
    assert.ok(
      /^\.\.\/assets\/visuals\/critters\/[a-z]+_normal\.webp$/.test(card.imagePath),
      `Unexpected critter sprite path: ${card.imagePath}`
    );
    critterCounts.set(card.conceptKey, (critterCounts.get(card.conceptKey) || 0) + 1);
  }
  assert.strictEqual(critterCounts.size, 10);
  for (const count of critterCounts.values()) {
    assert.strictEqual(count, 2);
  }

  // Duplicate-form curriculum items never create two separate pairs
  const dupItems = [
    { id: "color-red", category: "colors", spoken_text: "red", label: "Red" },
    { id: "color-red-dup", category: "colors", spoken_text: "red", label: "Red" },
    { id: "color-blue", category: "colors", spoken_text: "blue", label: "Blue" },
    { id: "color-green", category: "colors", spoken_text: "green", label: "Green" },
    { id: "color-yellow", category: "colors", spoken_text: "yellow", label: "Yellow" },
    { id: "color-purple", category: "colors", spoken_text: "purple", label: "Purple" },
  ];
  const dupPairs = Engine.buildDeckPairs("colors", 5, { curriculumItems: dupItems });
  assert.strictEqual(dupPairs.length, 5);
  assert.strictEqual(new Set(dupPairs.map((p) => p.conceptKey)).size, 5);

  // Chunk auto-advance vs preserve
  let s = Engine.createGameState({ preset: "5x2", deckType: "critters", chunkId: "A-E", autoAdvanceChunk: true });
  s = Engine.advanceToNextRound(s);
  assert.strictEqual(s.chunkId, "F-J");
  s = Engine.advanceToNextRound(s);
  assert.strictEqual(s.chunkId, "K-O");
  s = Engine.advanceToNextRound(s);
  assert.strictEqual(s.chunkId, "P-T");
  s = Engine.advanceToNextRound(s);
  assert.strictEqual(s.chunkId, "V-Z");
  s = Engine.advanceToNextRound(s);
  assert.strictEqual(s.chunkId, "A-E");

  const fixedState = Engine.createGameState({ preset: "5x2", deckType: "critters", chunkId: "K-O", autoAdvanceChunk: false });
  const nextFixed = Engine.advanceToNextRound(fixedState);
  assert.strictEqual(nextFixed.chunkId, "K-O");
});

// 5. 2-Step Column-Then-Row Highlight-Before-Flip State Machine
test("5. 2-step column-then-row highlight-before-flip state machine", () => {
  const state = Engine.createGameState({ preset: "5x2", deckType: "critters", chunkId: "A-E" });

  const r1 = Engine.handleVoiceUtterance(state, { transcript: "A", confidence: 0.92 });
  assert.strictEqual(r1.action, "highlight_column");
  assert.strictEqual(r1.col, "A");
  assert.strictEqual(state.highlightedColumn, "A");
  assert.strictEqual(state.highlightedRow, null);
  assert.strictEqual(state.pendingFlipId, null);
  assert.deepStrictEqual(r1.highlightedCardIds, ["A1", "A2"]);

  const r2 = Engine.handleVoiceUtterance(state, { transcript: "2", confidence: 0.91 });
  assert.strictEqual(r2.action, "highlight_and_pending_flip");
  assert.strictEqual(r2.cardId, "A2");
  assert.strictEqual(state.highlightedRow, 2);
  assert.strictEqual(state.pendingFlipId, "A2");
  assert.ok(Array.isArray(r2.transitionSteps));
  assert.ok(r2.transitionSteps.indexOf("highlight_row") < r2.transitionSteps.indexOf("flip_card"));

  const r3 = Engine.resolvePendingFlip(state);
  assert.strictEqual(r3.action, "flipped_first");
  assert.strictEqual(r3.cardId, "A2");
  assert.deepStrictEqual(state.flippedIds, ["A2"]);
  assert.strictEqual(state.highlightedColumn, null);
  assert.strictEqual(state.highlightedRow, null);
  assert.strictEqual(state.pendingFlipId, null);
});

// 6. Combined Single-Utterance ("A2") & Row-First ("2" then "A") Handling
test("6. Combined single-utterance and row-first handling", () => {
  const s1 = Engine.createGameState({ preset: "5x2", deckType: "critters", chunkId: "A-E" });
  const combined = Engine.handleVoiceUtterance(s1, { transcript: "A2", confidence: 0.95 });
  assert.strictEqual(combined.action, "highlight_and_pending_flip");
  assert.strictEqual(combined.cardId, "A2");
  assert.strictEqual(combined.combined, true);
  assert.deepStrictEqual(combined.transitionSteps, ["highlight_column", "highlight_row", "flip_card"]);

  const s2 = Engine.createGameState({ preset: "5x2", deckType: "critters", chunkId: "A-E" });
  const rowFirst = Engine.handleVoiceUtterance(s2, { transcript: "two", confidence: 0.95 });
  assert.strictEqual(rowFirst.action, "highlight_row");
  assert.strictEqual(rowFirst.row, 2);
  assert.strictEqual(s2.highlightedRow, 2);

  const colSecond = Engine.handleVoiceUtterance(s2, { transcript: "A", confidence: 0.95 });
  assert.strictEqual(colSecond.action, "highlight_and_pending_flip");
  assert.strictEqual(colSecond.cardId, "A2");
});

// 7. Match, Mismatch Hold (1800ms), Ignore Rules & Round Completion
test("7. Match, mismatch hold (1800ms), ignore rules, and round completion", () => {
  const state = Engine.createGameState({ preset: "5x2", deckType: "critters", chunkId: "A-E" });
  const byConcept = new Map();
  for (const card of state.cards) {
    if (!byConcept.has(card.conceptKey)) byConcept.set(card.conceptKey, []);
    byConcept.get(card.conceptKey).push(card.id);
  }
  const pairs = Array.from(byConcept.values());
  const [id1, id2] = pairs[0];
  const [id3] = pairs[1];

  const f1 = Engine.flipCardById(state, id1);
  assert.strictEqual(f1.action, "flipped_first");

  const mismatch = Engine.flipCardById(state, id3);
  assert.strictEqual(mismatch.action, "pair_mismatch");
  assert.strictEqual(state.mismatchHoldActive, true);
  assert.strictEqual(mismatch.holdMs, 1800);

  const ignoredHold = Engine.flipCardById(state, id2);
  assert.strictEqual(ignoredHold.action, "ignored");
  assert.strictEqual(ignoredHold.reason, "mismatch_hold_active");

  const reset = Engine.resolveMismatchHold(state);
  assert.strictEqual(reset.action, "mismatch_reset");
  assert.strictEqual(state.mismatchHoldActive, false);
  assert.strictEqual(state.flippedIds.length, 0);
  assert.strictEqual(state.cards.find((c) => c.id === id1).status, "face_down");
  assert.strictEqual(state.cards.find((c) => c.id === id3).status, "face_down");

  Engine.flipCardById(state, id1);
  const matched = Engine.flipCardById(state, id2);
  assert.strictEqual(matched.action, "pair_matched");
  assert.strictEqual(state.cards.find((c) => c.id === id1).status, "matched");
  assert.strictEqual(state.cards.find((c) => c.id === id2).status, "matched");
  assert.ok(state.matchedIds.includes(id1) && state.matchedIds.includes(id2));

  const ignoredMatched = Engine.flipCardById(state, id1);
  assert.strictEqual(ignoredMatched.action, "ignored");
  assert.strictEqual(ignoredMatched.reason, "cell_unavailable");

  let lastResult = null;
  for (let i = 1; i < pairs.length; i++) {
    Engine.flipCardById(state, pairs[i][0]);
    lastResult = Engine.flipCardById(state, pairs[i][1]);
  }
  assert.strictEqual(lastResult.action, "round_complete");
  assert.strictEqual(state.status, "round_complete");
});

// 8. Active-Cell Grammar Pruning (buildActiveGrammar)
test("8. Active-cell grammar pruning", () => {
  const state = Engine.createGameState({ preset: "5x2", deckType: "critters", chunkId: "A-E" });
  const initialGrammar = Engine.buildActiveGrammar(state);
  assert.strictEqual(initialGrammar.coordinates.length, 10);
  assert.deepStrictEqual(initialGrammar.columns, ["A", "B", "C", "D", "E"]);
  assert.deepStrictEqual(initialGrammar.rows, [1, 2]);

  // Mark A1 and A2 as matched
  state.cards.find((c) => c.id === "A1").status = "matched";
  state.cards.find((c) => c.id === "A2").status = "matched";
  const afterColA = Engine.buildActiveGrammar(state);
  assert.ok(!afterColA.coordinates.includes("A1"));
  assert.ok(!afterColA.coordinates.includes("A2"));
  assert.ok(!afterColA.columns.includes("A"));
  assert.ok(!afterColA.phrases.includes("a1"));

  // Mark remaining Row 1 cards as matched
  for (const id of ["B1", "C1", "D1", "E1"]) {
    state.cards.find((c) => c.id === id).status = "matched";
  }
  const afterRow1 = Engine.buildActiveGrammar(state);
  assert.ok(!afterRow1.rows.includes(1));
  assert.deepStrictEqual(afterRow1.rows, [2]);
});

// 9. 5-Group Phonetic Alias Bucketing & Row-Number Parity
test("9. 5-group phonetic alias bucketing and row-number parity", () => {
  const aeState = Engine.createGameState({ preset: "5x2", deckType: "critters", chunkId: "A-E" });
  assert.strictEqual(Engine.handleVoiceUtterance(aeState, { transcript: "bee 1", confidence: 0.92 }).cardId, "B1");
  assert.strictEqual(Engine.handleVoiceUtterance(aeState, { transcript: "see two", confidence: 0.92 }).cardId, "C2");
  assert.strictEqual(Engine.handleVoiceUtterance(aeState, { transcript: "dee 1", confidence: 0.92 }).cardId, "D1");
  assert.strictEqual(Engine.handleVoiceUtterance(aeState, { transcript: "ee 2", confidence: 0.92 }).cardId, "E2");

  const koState = Engine.createGameState({ preset: "5x2", deckType: "critters", chunkId: "K-O" });
  assert.strictEqual(Engine.handleVoiceUtterance(koState, { transcript: "kay one", confidence: 0.92 }).cardId, "K1");
  assert.strictEqual(Engine.handleVoiceUtterance(koState, { transcript: "el two", confidence: 0.92 }).cardId, "L2");
  assert.strictEqual(Engine.handleVoiceUtterance(koState, { transcript: "oh one", confidence: 0.92 }).cardId, "O1");

  const ptState = Engine.createGameState({ preset: "5x2", deckType: "critters", chunkId: "P-T" });
  assert.strictEqual(Engine.handleVoiceUtterance(ptState, { transcript: "tea two", confidence: 0.92 }).cardId, "T2");
  assert.strictEqual(Engine.handleVoiceUtterance(ptState, { transcript: "cue 1", confidence: 0.92 }).cardId, "Q1");

  // Row-number parity: C2, D2, E2 matched -> B2 is sole remaining E-set cell on Row 2
  for (const id of ["C2", "D2", "E2"]) {
    aeState.cards.find((c) => c.id === id).status = "matched";
  }
  const parityRes = Engine.handleVoiceUtterance(aeState, { transcript: "dee two", confidence: 0.52 });
  assert.strictEqual(parityRes.action, "highlight_and_pending_flip");
  assert.strictEqual(parityRes.cardId, "B2");
});

// 10. E-Set Tie Detection (ambiguous result)
test("10. E-set tie detection returns ambiguous", () => {
  const state = Engine.createGameState({ preset: "5x2", deckType: "critters", chunkId: "A-E" });

  const tieWithAlts = Engine.handleVoiceUtterance(state, {
    transcript: "bee two",
    confidence: 0.52,
    alternatives: [
      { text: "bee two", confidence: 0.52 },
      { text: "dee two", confidence: 0.48 },
    ],
  });
  assert.strictEqual(tieWithAlts.action, "ambiguous");
  assert.strictEqual(tieWithAlts.reason, "e_set_tie");
  assert.strictEqual(tieWithAlts.row, 2);
  assert.ok(tieWithAlts.candidates.includes("B2"));
  assert.ok(tieWithAlts.candidates.includes("D2"));

  const lowConfNoAlts = Engine.handleVoiceUtterance(state, {
    transcript: "see two",
    confidence: 0.50,
  });
  assert.strictEqual(lowConfNoAlts.action, "ambiguous");
  assert.strictEqual(lowConfNoAlts.reason, "e_set_tie");
  assert.strictEqual(lowConfNoAlts.row, 2);
  assert.strictEqual(lowConfNoAlts.candidates[0], "C2");
  assert.ok(lowConfNoAlts.candidates.includes("B2"));
  assert.ok(lowConfNoAlts.candidates.includes("D2"));
  assert.ok(lowConfNoAlts.candidates.includes("E2"));
});
