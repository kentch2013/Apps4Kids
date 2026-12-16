"use strict";

const assert = require("assert");
const fs = require("fs");
const path = require("path");

const ArithmeticVoice = require(path.resolve(__dirname, "../web-poc/shared/arithmetic-voice.js"));
const VeggieEngine = require(path.resolve(__dirname, "../web-poc/games/veggie-squad/engine.js"));

let passed = 0;

function test(name, fn) {
  try {
    fn();
    passed += 1;
    console.log("PASS: " + name);
  } catch (err) {
    console.error("FAIL: " + name);
    console.error(err && err.stack ? err.stack : err);
    process.exitCode = 1;
  }
}

test("1. buildArithmeticGrammar scopes tightly to activeGates with all 4 operations and [unk]", () => {
  const activeGates = [
    { op: "+", operand: 8 },
    { op: "-", operand: 5 },
    { op: "*", operand: 3 },
    { op: "/", operand: 4 },
  ];
  const grammar = ArithmeticVoice.buildArithmeticGrammar(activeGates);

  assert.deepStrictEqual(grammar, [
    "plus eight",
    "add eight",
    "minus five",
    "subtract five",
    "take away five",
    "times three",
    "multiply by three",
    "multiplied by three",
    "divided by four",
    "divide by four",
    "divide four",
    "[unk]",
  ]);

  // Verify no out-of-row operands leak into grammar
  assert.strictEqual(grammar.some((p) => p.includes("seven")), false);
  assert.strictEqual(grammar.some((p) => p.includes("two")), false);

  // Empty or invalid gates still return safe [unk] grammar
  assert.deepStrictEqual(ArithmeticVoice.buildArithmeticGrammar([]), ["[unk]"]);
  assert.deepStrictEqual(ArithmeticVoice.buildArithmeticGrammar(null, { includeUnk: false }), []);
});

test("2. matchArithmeticUtterance handles all 4 operations and every kid-friendly synonym", () => {
  const gates = [
    { op: "+", operand: 8 },
    { op: "-", operand: 6 },
    { op: "*", operand: 7 },
    { op: "/", operand: 3 },
  ];

  const cases = [
    { text: "plus eight", idx: 0, op: "+", operand: 8, phrase: "plus eight" },
    { text: "add eight", idx: 0, op: "+", operand: 8, phrase: "add eight" },
    { text: "minus six", idx: 1, op: "-", operand: 6, phrase: "minus six" },
    { text: "subtract six", idx: 1, op: "-", operand: 6, phrase: "subtract six" },
    { text: "take away six", idx: 1, op: "-", operand: 6, phrase: "take away six" },
    { text: "times seven", idx: 2, op: "*", operand: 7, phrase: "times seven" },
    { text: "multiply by seven", idx: 2, op: "*", operand: 7, phrase: "multiply by seven" },
    { text: "multiplied by seven", idx: 2, op: "*", operand: 7, phrase: "multiplied by seven" },
    { text: "divided by three", idx: 3, op: "/", operand: 3, phrase: "divided by three" },
    { text: "divide by three", idx: 3, op: "/", operand: 3, phrase: "divide by three" },
    { text: "divide three", idx: 3, op: "/", operand: 3, phrase: "divide three" },
  ];

  for (const tc of cases) {
    const res = ArithmeticVoice.matchArithmeticUtterance(tc.text, gates);
    assert.ok(res, "Expected match for: " + tc.text);
    assert.strictEqual(res.gateIndex, tc.idx, "gateIndex mismatch for: " + tc.text);
    assert.strictEqual(res.operator, tc.op, "operator mismatch for: " + tc.text);
    assert.strictEqual(res.operand, tc.operand, "operand mismatch for: " + tc.text);
    assert.strictEqual(res.matchedPhrase, tc.phrase, "matchedPhrase mismatch for: " + tc.text);
    assert.strictEqual(res.transcript, tc.text, "transcript mismatch for: " + tc.text);
  }
});

test("3. Vosk homophones (won, to, too, for, ate) normalize accurately", () => {
  const gates = [
    { op: "+", operand: 1 },
    { op: "*", operand: 2 },
    { op: "/", operand: 4 },
    { op: "-", operand: 8 },
  ];

  assert.strictEqual(ArithmeticVoice.matchArithmeticUtterance("add won", gates).gateIndex, 0);
  assert.strictEqual(ArithmeticVoice.matchArithmeticUtterance("times to", gates).gateIndex, 1);
  assert.strictEqual(ArithmeticVoice.matchArithmeticUtterance("times too", gates).gateIndex, 1);
  assert.strictEqual(ArithmeticVoice.matchArithmeticUtterance("divide by for", gates).gateIndex, 2);
  assert.strictEqual(ArithmeticVoice.matchArithmeticUtterance("divided by fore", gates).gateIndex, 2);
  assert.strictEqual(ArithmeticVoice.matchArithmeticUtterance("minus ate", gates).gateIndex, 3);
  assert.strictEqual(ArithmeticVoice.matchArithmeticUtterance("take away ate", gates).gateIndex, 3);
});

test("4. Multi-word spoken numbers, teens, tens, and digit strings parse cleanly", () => {
  const gates = [
    { op: "+", operand: 15 },
    { op: "-", operand: 12 },
    { op: "+", operand: 20 },
    { op: "-", operand: 24 },
  ];

  assert.strictEqual(ArithmeticVoice.matchArithmeticUtterance("plus fifteen", gates).gateIndex, 0);
  assert.strictEqual(ArithmeticVoice.matchArithmeticUtterance("add 15", gates).gateIndex, 0);
  assert.strictEqual(ArithmeticVoice.matchArithmeticUtterance("take away twelve", gates).gateIndex, 1);
  assert.strictEqual(ArithmeticVoice.matchArithmeticUtterance("minus 12", gates).gateIndex, 1);
  assert.strictEqual(ArithmeticVoice.matchArithmeticUtterance("plus twenty", gates).gateIndex, 2);
  assert.strictEqual(ArithmeticVoice.matchArithmeticUtterance("subtract twenty four", gates).gateIndex, 3);
  assert.strictEqual(ArithmeticVoice.matchArithmeticUtterance("subtract twenty-for", gates).gateIndex, 3);
  assert.strictEqual(ArithmeticVoice.matchArithmeticUtterance("minus 24", gates).gateIndex, 3);

  const grammar = ArithmeticVoice.buildArithmeticGrammar(gates);
  assert.ok(grammar.includes("plus fifteen"));
  assert.ok(grammar.includes("minus twenty four"));
});

test("5. Partial, noisy, self-corrected, and out-of-row transcripts behave safely", () => {
  const gates = [
    { op: "+", operand: 8 },
    { op: "-", operand: 3 },
  ];

  // Noisy / filler-wrapped valid utterances
  const noisy = ArithmeticVoice.matchArithmeticUtterance("[unk] um please plus ate", gates);
  assert.ok(noisy);
  assert.strictEqual(noisy.gateIndex, 0);
  assert.strictEqual(noisy.operand, 8);

  // Self-corrected transcript prefers newest valid active gate
  const corrected = ArithmeticVoice.matchArithmeticUtterance("plus eight minus three", gates);
  assert.ok(corrected);
  assert.strictEqual(corrected.gateIndex, 1);
  assert.strictEqual(corrected.operator, "-");
  assert.strictEqual(corrected.operand, 3);

  // Out-of-row commands, incomplete partials, bare numbers, and [unk] return null
  assert.strictEqual(ArithmeticVoice.matchArithmeticUtterance("plus nine", gates), null);
  assert.strictEqual(ArithmeticVoice.matchArithmeticUtterance("times eight", gates), null);
  assert.strictEqual(ArithmeticVoice.matchArithmeticUtterance("minus", gates), null);
  assert.strictEqual(ArithmeticVoice.matchArithmeticUtterance("divided by", gates), null);
  assert.strictEqual(ArithmeticVoice.matchArithmeticUtterance("eight", gates), null);
  assert.strictEqual(ArithmeticVoice.matchArithmeticUtterance("[unk]", gates), null);
  assert.strictEqual(ArithmeticVoice.matchArithmeticUtterance("", gates), null);
  assert.strictEqual(ArithmeticVoice.matchArithmeticUtterance("plus eight", []), null);
});

test("6. Interoperates end-to-end with Veggie Squad engine activeRow across Tiers 1-4", () => {
  for (let tier = 1; tier <= 4; tier += 1) {
    const state = VeggieEngine.createGameState({ tier: tier, seed: 1000 + tier });
    const grammar = ArithmeticVoice.buildArithmeticGrammar(state.activeRow);
    assert.strictEqual(grammar[grammar.length - 1], "[unk]");

    // Every generated gate in activeRow must round-trip cleanly via its grammar phrases
    for (let i = 0; i < state.activeRow.length; i += 1) {
      const gate = state.activeRow[i];
      const word = ArithmeticVoice.numberToWords(gate.operand);
      const synonyms = ArithmeticVoice.GRAMMAR_SYNONYMS[gate.op];
      for (const syn of synonyms) {
        const phrase = syn + " " + word;
        assert.ok(grammar.includes(phrase), "Missing grammar phrase: " + phrase);
        const match = ArithmeticVoice.matchArithmeticUtterance(phrase, state.activeRow);
        assert.ok(match, "Failed round-trip match for: " + phrase);
        assert.strictEqual(match.gateIndex, i);
        assert.strictEqual(match.operator, gate.op);
        assert.strictEqual(match.operand, gate.operand);
      }
    }
  }
});

test("7. Issue #31 invariant: voice-controller.js continuous Vosk streaming remains intact", () => {
  const vcPath = path.resolve(__dirname, "../web-poc/core/voice/voice-controller.js");
  const vcSource = fs.readFileSync(vcPath, "utf8");
  assert.strictEqual(
    /if\s*\(\s*frameStats\.rms\s*>=\s*vadThreshold\s*\)/.test(vcSource),
    false,
    "voice-controller.js must never gate recognizer.acceptWaveform on frameStats.rms >= vadThreshold (Issue #31)"
  );
  // Ensure arithmetic-voice.js has zero network calls and zero DOM dependencies
  const avPath = path.resolve(__dirname, "../web-poc/shared/arithmetic-voice.js");
  const avSource = fs.readFileSync(avPath, "utf8");
  assert.strictEqual(/\b(fetch|XMLHttpRequest|WebSocket|https?:\/\/)\b/.test(avSource), false);
  assert.strictEqual(/\b(document|window\.location)\b/.test(avSource), false);
});

if (!process.exitCode) {
  console.log("ALL ARITHMETIC VOICE TESTS PASSED (" + passed + " tests).");
}
