#!/usr/bin/env node
"use strict";

const fs = require("fs");
const path = require("path");

const ROOT = path.resolve(__dirname, "..");
const calibration = require(path.join(ROOT, "web-poc", "spike-voice", "calibration.js"));
const resampler = require(path.join(ROOT, "web-poc", "spike-voice", "resampler.js"));
const voiceMatcher = require(path.join(ROOT, "web-poc", "shared", "voice-matcher.js"));
const coordinateGrid = require(path.join(ROOT, "web-poc", "shared", "coordinate-grid.js"));
const memoryMatchEngine = require(path.join(ROOT, "web-poc", "games", "memory-match", "engine.js"));
const hexBubbleEngine = require(path.join(ROOT, "web-poc", "shared", "hex-bubble-engine.js"));
const factFamilyRules = require(path.join(ROOT, "web-poc", "shared", "fact-family-rules.js"));
const factBubbleApp = require(path.join(ROOT, "web-poc", "games", "fact-bubble-shooter", "app.js"));
const sequenceSnakeEngine = require(path.join(ROOT, "web-poc", "shared", "sequence-snake-engine.js"));
const directionalVoice = require(path.join(ROOT, "web-poc", "shared", "directional-voice.js"));
const sequenceSnakeApp = require(path.join(ROOT, "web-poc", "games", "sequence-snake", "app.js"));
const crittersMod = require(path.join(ROOT, "web-poc", "shared", "critters.js"));

const VALID_CATEGORIES = new Set([
  "clean_hit",
  "soft_voice",
  "synonym",
  "wrong_word",
  "ambient_noise",
]);

const DEFAULT_THRESHOLDS = Object.freeze({
  minTruePositiveRatePct: 90,
  maxFalsePositiveRatePct: 5,
  maxP95LatencyMs: 250,
});

function parseWavPcm16(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 44) {
    throw new Error("WAV file is shorter than 44 bytes");
  }
  if (buffer.toString("ascii", 0, 4) !== "RIFF" || buffer.toString("ascii", 8, 12) !== "WAVE") {
    throw new Error("Invalid RIFF/WAVE header");
  }
  let offset = 12;
  let fmt = null;
  let dataBuf = null;
  while (offset + 8 <= buffer.length) {
    const id = buffer.toString("ascii", offset, offset + 4);
    const size = buffer.readUInt32LE(offset + 4);
    const start = offset + 8;
    const end = Math.min(buffer.length, start + size);
    if (id === "fmt " && size >= 16) {
      fmt = {
        audioFormat: buffer.readUInt16LE(start),
        numChannels: buffer.readUInt16LE(start + 2),
        sampleRate: buffer.readUInt32LE(start + 4),
        bitsPerSample: buffer.readUInt16LE(start + 14),
      };
    } else if (id === "data") {
      dataBuf = buffer.subarray(start, end);
    }
    offset = start + size + (size % 2);
  }
  if (!fmt || !dataBuf) {
    throw new Error("Missing fmt or data chunk in WAV");
  }
  if (fmt.audioFormat !== 1 || fmt.bitsPerSample !== 16) {
    throw new Error(`Expected 16-bit PCM WAV (got format=${fmt.audioFormat}, bits=${fmt.bitsPerSample})`);
  }
  if (fmt.numChannels !== 1) {
    throw new Error(`Expected mono WAV (got channels=${fmt.numChannels})`);
  }
  const sampleCount = Math.floor(dataBuf.length / 2);
  const samples = new Float32Array(sampleCount);
  for (let i = 0; i < sampleCount; i++) {
    samples[i] = dataBuf.readInt16LE(i * 2) / 32768;
  }
  return {
    sampleRate: fmt.sampleRate,
    numChannels: fmt.numChannels,
    bitsPerSample: fmt.bitsPerSample,
    samples,
  };
}

function loadVerticalSliceItems(rootDir) {
  const base = rootDir || ROOT;
  const files = [
    path.join(base, "preschool-curriculum", "core", "02_numbers_quantities.json"),
    path.join(base, "preschool-curriculum", "core", "05_colors_measurement.json"),
  ];
  const items = [];
  for (const f of files) {
    const data = JSON.parse(fs.readFileSync(f, "utf8"));
    if (Array.isArray(data.items)) {
      for (const item of data.items) items.push(item);
    }
  }
  return items;
}

function percentile(sortedValues, p) {
  if (!sortedValues || sortedValues.length === 0) return 0;
  const idx = Math.min(
    sortedValues.length - 1,
    Math.max(0, Math.ceil((p / 100) * sortedValues.length) - 1)
  );
  return sortedValues[idx];
}

function evaluateFixtures(options) {
  const opts = options || {};
  const rootDir = opts.rootDir || ROOT;
  const manifestPath =
    opts.manifestPath || path.join(rootDir, "eval", "voice-fixtures", "fixtures.json");
  const thresholds = Object.assign({}, DEFAULT_THRESHOLDS, opts.thresholds || {});

  const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
  if (!manifest || !Array.isArray(manifest.fixtures) || manifest.fixtures.length === 0) {
    throw new Error("fixtures.json must contain a non-empty fixtures array");
  }

  const items = loadVerticalSliceItems(rootDir);
  const matcher = voiceMatcher.createCurriculumMatcher(items);

  const results = [];
  const failures = [];
  const latenciesMs = [];
  const byCategory = {};

  let positiveTotal = 0;
  let truePositives = 0;
  let negativeTotal = 0;
  let falsePositives = 0;

  for (const fx of manifest.fixtures) {
    if (!VALID_CATEGORIES.has(fx.category)) {
      throw new Error(`Invalid fixture category "${fx.category}" in fixture "${fx.id}"`);
    }
    if (!Array.isArray(fx.active_mole_ids) || fx.active_mole_ids.length === 0) {
      throw new Error(`Fixture "${fx.id}" must declare non-empty active_mole_ids`);
    }
    if (!byCategory[fx.category]) {
      byCategory[fx.category] = { total: 0, passed: 0, failed: 0 };
    }
    byCategory[fx.category].total++;

    const wavFullPath = path.join(rootDir, fx.wav_path);
    if (!fs.existsSync(wavFullPath)) {
      throw new Error(`Missing WAV fixture file: ${fx.wav_path}`);
    }

    const t0 = process.hrtime.bigint();
    const parsed = parseWavPcm16(fs.readFileSync(wavFullPath));
    const pcm16k =
      parsed.sampleRate === 16000
        ? parsed.samples
        : resampler.downsampleFloat32(parsed.samples, parsed.sampleRate, 16000);

    const vad = voiceMatcher.evaluateVadGate(pcm16k, 16000, calibration, {
      noiseFloorRms: typeof fx.noise_floor_rms === "number" ? fx.noise_floor_rms : 0.008,
    });

    let matchResult;
    if (!vad.speechDetected) {
      matchResult = {
        matched: false,
        matchedId: null,
        matchedUtterance: null,
        matchType: null,
        command: null,
        ambiguous: false,
        candidateIds: [],
        confidence: fx.simulated_confidence,
        reason: "vad_rejected",
      };
    } else {
      matchResult = matcher.matchActiveMoles(fx.simulated_transcript, fx.active_mole_ids, {
        confidence: typeof fx.simulated_confidence === "number" ? fx.simulated_confidence : 1.0,
      });
    }

    const elapsedMs = Number(process.hrtime.bigint() - t0) / 1e6;
    latenciesMs.push(elapsedMs);

    const actualId = matchResult.matched ? matchResult.matchedId : null;
    const expectedId = fx.expected_match_id === undefined ? null : fx.expected_match_id;
    const passed = actualId === expectedId;

    if (expectedId !== null) {
      positiveTotal++;
      if (passed) truePositives++;
    } else {
      negativeTotal++;
      if (actualId !== null) falsePositives++;
    }

    if (passed) {
      byCategory[fx.category].passed++;
    } else {
      byCategory[fx.category].failed++;
      failures.push({
        id: fx.id,
        category: fx.category,
        expected_match_id: expectedId,
        actual_match_id: actualId,
        reason: matchResult.reason,
        vad_speech_detected: vad.speechDetected,
        max_frame_rms: Number(vad.maxFrameRms.toFixed(5)),
        vad_threshold_rms: Number(vad.vadThresholdRms.toFixed(5)),
      });
    }

    results.push({
      id: fx.id,
      category: fx.category,
      expected_match_id: expectedId,
      actual_match_id: actualId,
      passed,
      match_type: matchResult.matchType,
      reason: matchResult.reason,
      vad_speech_detected: vad.speechDetected,
      latency_ms: Number(elapsedMs.toFixed(3)),
    });
  }

  const sortedLatencies = latenciesMs.slice().sort((a, b) => a - b);
  const avgLatencyMs =
    latenciesMs.length > 0
      ? latenciesMs.reduce((acc, v) => acc + v, 0) / latenciesMs.length
      : 0;
  const p95LatencyMs = percentile(sortedLatencies, 95);

  const truePositiveRatePct = positiveTotal > 0 ? (truePositives / positiveTotal) * 100 : 100;
  const falsePositiveRatePct = negativeTotal > 0 ? (falsePositives / negativeTotal) * 100 : 0;

  const passed =
    failures.length === 0 &&
    truePositiveRatePct >= thresholds.minTruePositiveRatePct &&
    falsePositiveRatePct <= thresholds.maxFalsePositiveRatePct &&
    p95LatencyMs <= thresholds.maxP95LatencyMs;

  return {
    passed,
    totalFixtures: results.length,
    positiveTotal,
    truePositives,
    truePositiveRatePct: Number(truePositiveRatePct.toFixed(2)),
    negativeTotal,
    falsePositives,
    falsePositiveRatePct: Number(falsePositiveRatePct.toFixed(2)),
    avgLatencyMs: Number(avgLatencyMs.toFixed(3)),
    p95LatencyMs: Number(p95LatencyMs.toFixed(3)),
    byCategory,
    failures,
    results,
  };
}

const COORDINATE_EVAL_CASES = [
  // A-E: E-set tie detection (combined + alternatives + low confidence)
  {
    id: "coord-ae-eset-tie-alt",
    chunkId: "A-E",
    preset: "5x2",
    steps: [
      {
        input: {
          transcript: "B2",
          confidence: 0.72,
          alternatives: [
            { text: "B2", confidence: 0.72 },
            { text: "D2", confidence: 0.67 },
          ],
        },
        expectAction: "ambiguous",
        expectReason: "e_set_tie",
        expectCandidatesInclude: ["B2", "D2"],
      },
    ],
  },
  {
    id: "coord-ae-eset-tie-lowconf",
    chunkId: "A-E",
    preset: "5x2",
    steps: [
      {
        input: { transcript: "C2", confidence: 0.45 },
        expectAction: "ambiguous",
        expectReason: "e_set_tie",
        expectCandidatesInclude: ["B2", "C2", "D2", "E2"],
      },
    ],
  },
  {
    id: "coord-ae-eset-rowfirst-tie",
    chunkId: "A-E",
    preset: "5x2",
    steps: [
      { input: { transcript: "2", confidence: 0.95 }, expectAction: "highlight_row" },
      {
        input: { transcript: "E", confidence: 0.5 },
        expectAction: "ambiguous",
        expectReason: "e_set_tie",
        expectCandidatesInclude: ["E2", "B2"],
      },
    ],
  },
  {
    id: "coord-ae-eset-row-parity",
    chunkId: "A-E",
    preset: "5x2",
    matchedBefore: ["C2", "D2", "E2"],
    steps: [
      {
        input: { transcript: "B2", confidence: 0.45 },
        expectAction: "highlight_and_pending_flip",
        expectCardId: "B2",
      },
    ],
  },
  // A-E: 2-step "A" -> "2" & homophone aliases (bee/see/dee/ee)
  {
    id: "coord-ae-2step-a2",
    chunkId: "A-E",
    preset: "5x2",
    steps: [
      { input: { transcript: "A", confidence: 0.95 }, expectAction: "highlight_column" },
      { input: { transcript: "2", confidence: 0.95 }, expectAction: "highlight_and_pending_flip", expectCardId: "A2" },
    ],
  },
  {
    id: "coord-ae-homophone-bee",
    chunkId: "A-E",
    preset: "5x2",
    steps: [{ input: { transcript: "bee two", confidence: 0.92 }, expectAction: "highlight_and_pending_flip", expectCardId: "B2" }],
  },
  {
    id: "coord-ae-homophone-see",
    chunkId: "A-E",
    preset: "5x2",
    steps: [{ input: { transcript: "see one", confidence: 0.92 }, expectAction: "highlight_and_pending_flip", expectCardId: "C1" }],
  },
  {
    id: "coord-ae-homophone-dee",
    chunkId: "A-E",
    preset: "5x2",
    steps: [{ input: { transcript: "dee two", confidence: 0.92 }, expectAction: "highlight_and_pending_flip", expectCardId: "D2" }],
  },
  {
    id: "coord-ae-homophone-ee",
    chunkId: "A-E",
    preset: "5x2",
    steps: [{ input: { transcript: "ee one", confidence: 0.92 }, expectAction: "highlight_and_pending_flip", expectCardId: "E1" }],
  },
  // Active-cell pruning after matches
  {
    id: "coord-ae-active-pruning",
    chunkId: "A-E",
    preset: "5x2",
    matchedBefore: ["A1"],
    expectPrunedFromGrammar: ["a1"],
    steps: [{ input: { transcript: "A1", confidence: 0.98 }, expectAction: "ignored", expectReason: "cell_unavailable" }],
  },
  // F-J chunk
  {
    id: "coord-fj-2step",
    chunkId: "F-J",
    preset: "5x2",
    steps: [
      { input: { transcript: "F", confidence: 0.95 }, expectAction: "highlight_column" },
      { input: { transcript: "1", confidence: 0.95 }, expectAction: "highlight_and_pending_flip", expectCardId: "F1" },
    ],
  },
  {
    id: "coord-fj-homophone-jay",
    chunkId: "F-J",
    preset: "5x2",
    steps: [{ input: { transcript: "jay two", confidence: 0.93 }, expectAction: "highlight_and_pending_flip", expectCardId: "J2" }],
  },
  // K-O chunk
  {
    id: "coord-ko-homophone-kay",
    chunkId: "K-O",
    preset: "5x2",
    steps: [{ input: { transcript: "kay two", confidence: 0.94 }, expectAction: "highlight_and_pending_flip", expectCardId: "K2" }],
  },
  // P-T chunk
  {
    id: "coord-pt-homophone-pea",
    chunkId: "P-T",
    preset: "5x2",
    steps: [{ input: { transcript: "pea one", confidence: 0.94 }, expectAction: "highlight_and_pending_flip", expectCardId: "P1" }],
  },
  {
    id: "coord-pt-homophone-tea",
    chunkId: "P-T",
    preset: "5x2",
    steps: [{ input: { transcript: "tea two", confidence: 0.94 }, expectAction: "highlight_and_pending_flip", expectCardId: "T2" }],
  },
  // V-Z chunk
  {
    id: "coord-vz-homophone-vee",
    chunkId: "V-Z",
    preset: "5x2",
    steps: [{ input: { transcript: "vee one", confidence: 0.94 }, expectAction: "highlight_and_pending_flip", expectCardId: "V1" }],
  },
  {
    id: "coord-vz-homophone-zee",
    chunkId: "V-Z",
    preset: "5x2",
    steps: [{ input: { transcript: "zee two", confidence: 0.94 }, expectAction: "highlight_and_pending_flip", expectCardId: "Z2" }],
  },
];

function evaluateCoordinateFixtures() {
  const failures = [];
  const coveredChunks = new Set();
  let passedCases = 0;

  for (const tc of COORDINATE_EVAL_CASES) {
    coveredChunks.add(tc.chunkId);
    const state = memoryMatchEngine.createGameState({
      preset: tc.preset || "5x2",
      deckType: "critters",
      chunkId: tc.chunkId,
      autoAdvanceChunk: false,
      rng: () => 0.42,
    });

    if (Array.isArray(tc.matchedBefore)) {
      for (const cid of tc.matchedBefore) {
        const card = state.cards.find((c) => c.id === cid);
        if (card) card.status = "matched";
      }
    }

    let caseOk = true;
    let failReason = null;

    if (Array.isArray(tc.expectPrunedFromGrammar)) {
      const grammar = memoryMatchEngine.buildActiveGrammar(state);
      const coordTokens = (grammar.coordinates || []).map((t) => String(t).toLowerCase());
      for (const tok of tc.expectPrunedFromGrammar) {
        if (coordTokens.includes(tok.toLowerCase())) {
          caseOk = false;
          failReason = `Expected "${tok}" to be pruned from active grammar`;
        }
      }
    }

    for (const step of tc.steps) {
      if (!caseOk) break;
      const res = memoryMatchEngine.handleVoiceUtterance(state, step.input);
      if (step.expectAction && res.action !== step.expectAction) {
        caseOk = false;
        failReason = `Expected action=${step.expectAction}, got ${res.action}`;
        break;
      }
      if (step.expectReason && res.reason !== step.expectReason) {
        caseOk = false;
        failReason = `Expected reason=${step.expectReason}, got ${res.reason}`;
        break;
      }
      if (step.expectCardId && res.cardId !== step.expectCardId) {
        caseOk = false;
        failReason = `Expected cardId=${step.expectCardId}, got ${res.cardId}`;
        break;
      }
      if (Array.isArray(step.expectCandidatesInclude)) {
        const cands = Array.isArray(res.candidates) ? res.candidates : [];
        for (const expectedCand of step.expectCandidatesInclude) {
          if (!cands.includes(expectedCand)) {
            caseOk = false;
            failReason = `Expected candidates to include ${expectedCand}, got [${cands.join(",")}]`;
            break;
          }
        }
      }
    }

    if (caseOk) {
      passedCases++;
    } else {
      failures.push({ id: tc.id, chunkId: tc.chunkId, error: failReason });
    }
  }

  return {
    passed: failures.length === 0,
    totalCases: COORDINATE_EVAL_CASES.length,
    passedCases,
    coveredChunks: Array.from(coveredChunks),
    failures,
  };
}

const FACT_BUBBLE_EVAL_CASES = [
  {
    id: "fb-left-step",
    category: "left",
    startAimIndex: 3,
    steps: [{ text: "left", expectAction: "aim", expectAimIndex: 2, expectHitEdge: false }],
  },
  {
    id: "fb-left-clamp-edge",
    category: "left",
    startAimIndex: 0,
    steps: [{ text: "left", expectAction: "aim", expectAimIndex: 0, expectHitEdge: true }],
  },
  {
    id: "fb-right-step",
    category: "right",
    startAimIndex: 3,
    steps: [{ text: "right", expectAction: "aim", expectAimIndex: 4, expectHitEdge: false }],
  },
  {
    id: "fb-right-clamp-edge",
    category: "right",
    startAimIndex: 6,
    steps: [{ text: "right", expectAction: "aim", expectAimIndex: 6, expectHitEdge: true }],
  },
  {
    id: "fb-shoot-launch",
    category: "shoot",
    startAimIndex: 3,
    steps: [{ text: "shoot", expectAction: "shoot", expectLocked: true }],
  },
  {
    id: "fb-fire-launch",
    category: "fire",
    startAimIndex: 3,
    steps: [{ text: "fire", expectAction: "shoot", expectLocked: true }],
  },
  {
    id: "fb-trailing-phrase-left-shoot",
    category: "shoot",
    startAimIndex: 3,
    steps: [
      { text: "go left", expectAction: "aim", expectAimIndex: 2 },
      { text: "now shoot", expectAction: "shoot", expectLocked: true },
    ],
  },
  {
    id: "fb-rapid-burst-cooldown",
    category: "cooldown",
    startAimIndex: 3,
    steps: [
      { text: "shoot", expectAction: "shoot", expectLocked: true },
      { text: "fire", expectAction: "ignore", expectReason: "flight_locked" },
      { text: "left", expectAction: "ignore", expectReason: "flight_locked" },
      { text: "right", expectAction: "ignore", expectReason: "flight_locked" },
      { flushCooldown: true, text: "fire", expectAction: "shoot", expectLocked: true },
    ],
  },
  {
    id: "fb-noise-unk-rejected",
    category: "noise",
    startAimIndex: 3,
    steps: [
      { text: "[unk]", expectAction: "ignore" },
      { text: "banana", expectAction: "ignore" },
      { text: "", expectAction: "ignore" },
      { text: "blue four", expectAction: "ignore" },
    ],
  },
  {
    id: "fb-stop-command",
    category: "noise",
    startAimIndex: 3,
    steps: [{ text: "stop", expectAction: "stop" }],
  },
];

function evaluateFactBubbleFixtures() {
  const failures = [];
  const coveredCategories = new Set();
  let passedCases = 0;

  for (const tc of FACT_BUBBLE_EVAL_CASES) {
    coveredCategories.add(tc.category);
    const scheduled = [];
    const ctrl = factBubbleApp.createController({
      hexEngine: hexBubbleEngine,
      rulesMod: factFamilyRules,
      crittersMod: crittersMod,
      playSfx: () => {},
      onRoundWin: () => {},
      onStopCommand: () => {},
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

    ctrl.mount(null, {
      gameId: "fact-bubble-shooter",
      bubbleOptions: { mode: "clear", rangePreset: "1-8" },
    });
    const st = ctrl.getState();
    if (typeof tc.startAimIndex === "number") {
      st.aimIndex = tc.startAimIndex;
    }

    let caseOk = true;
    let failReason = null;

    for (const step of tc.steps) {
      if (!caseOk) break;
      if (step.flushCooldown) {
        const lockTimer = scheduled.find((s) => !s.cleared && s.ms === factBubbleApp.FLIGHT_LOCK_MS);
        if (lockTimer) {
          lockTimer.cleared = true;
          lockTimer.fn();
        }
      }
      const res = ctrl.onVoiceResult({ text: step.text, isFinal: true });
      if (step.expectAction && res.action !== step.expectAction) {
        caseOk = false;
        failReason = `Input "${step.text}": expected action=${step.expectAction}, got ${res.action}`;
        break;
      }
      if (step.expectReason && res.reason !== step.expectReason) {
        caseOk = false;
        failReason = `Input "${step.text}": expected reason=${step.expectReason}, got ${res.reason}`;
        break;
      }
      if (typeof step.expectAimIndex === "number" && res.aimIndex !== step.expectAimIndex) {
        caseOk = false;
        failReason = `Input "${step.text}": expected aimIndex=${step.expectAimIndex}, got ${res.aimIndex}`;
        break;
      }
      if (typeof step.expectHitEdge === "boolean" && Boolean(res.hitEdge) !== step.expectHitEdge) {
        caseOk = false;
        failReason = `Input "${step.text}": expected hitEdge=${step.expectHitEdge}, got ${res.hitEdge}`;
        break;
      }
      if (typeof step.expectLocked === "boolean" && ctrl.isFlightLocked() !== step.expectLocked) {
        caseOk = false;
        failReason = `Input "${step.text}": expected flightLocked=${step.expectLocked}, got ${ctrl.isFlightLocked()}`;
        break;
      }
    }

    ctrl.unmount();

    if (caseOk) {
      passedCases++;
    } else {
      failures.push({ id: tc.id, category: tc.category, error: failReason });
    }
  }

  return {
    passed: failures.length === 0,
    totalCases: FACT_BUBBLE_EVAL_CASES.length,
    passedCases,
    coveredCategories: Array.from(coveredCategories),
    failures,
  };
}

const SEQUENCE_SNAKE_EVAL_CASES = [
  {
    id: "ss-dir-up",
    category: "directions",
    startDirection: "right",
    steps: [{ text: "up", isPartial: true, timestampMs: 1000, expectAction: "turn", expectDirection: "up" }],
  },
  {
    id: "ss-dir-down",
    category: "directions",
    startDirection: "right",
    steps: [{ text: "down", isPartial: true, timestampMs: 1000, expectAction: "turn", expectDirection: "down" }],
  },
  {
    id: "ss-dir-left",
    category: "directions",
    startDirection: "up",
    steps: [{ text: "left", isPartial: true, timestampMs: 1000, expectAction: "turn", expectDirection: "left" }],
  },
  {
    id: "ss-dir-right",
    category: "directions",
    startDirection: "down",
    steps: [{ text: "right", isPartial: true, timestampMs: 1000, expectAction: "turn", expectDirection: "right" }],
  },
  {
    id: "ss-rapid-partial-sequence",
    category: "rapid_sequence",
    startDirection: "right",
    steps: [
      { text: "up", isPartial: true, timestampMs: 1000, expectAction: "turn", expectDirection: "up", stepAfter: true },
      { text: "up left", isPartial: true, timestampMs: 1120, expectAction: "turn", expectDirection: "left", stepAfter: true },
      { text: "up left down", isPartial: true, timestampMs: 1240, expectAction: "turn", expectDirection: "down", stepAfter: true },
      { text: "right", isPartial: true, timestampMs: 1360, expectAction: "turn", expectDirection: "right" },
    ],
  },
  {
    id: "ss-homophone-normalization",
    category: "homophones",
    startDirection: "up",
    steps: [
      { text: "rite", isPartial: true, timestampMs: 1000, expectAction: "turn", expectDirection: "right", stepAfter: true },
      { text: "doun", isPartial: true, timestampMs: 1120, expectAction: "turn", expectDirection: "down", stepAfter: true },
      { text: "lef", isPartial: true, timestampMs: 1240, expectAction: "turn", expectDirection: "left", stepAfter: true },
      { text: "upp", isPartial: true, timestampMs: 1360, expectAction: "turn", expectDirection: "up" },
    ],
  },
  {
    id: "ss-duplicate-partial-debounce",
    category: "debounce",
    startDirection: "up",
    steps: [
      { text: "right", isPartial: true, timestampMs: 1000, expectAction: "turn", expectDirection: "right" },
      { text: "write", isPartial: true, timestampMs: 1180, expectAction: "ignore", expectReason: "debounced" },
      { text: "right left", isPartial: true, timestampMs: 1210, expectAction: "turn", expectDirection: "left" },
      { text: "left", isPartial: true, timestampMs: 1550, expectAction: "turn", expectDirection: "left" },
    ],
  },
  {
    id: "ss-reverse-180-blocked-horizontal",
    category: "reverse_guard",
    startDirection: "right",
    steps: [{ text: "left", isPartial: true, timestampMs: 1000, expectAction: "ignore", expectReason: "reverse_blocked" }],
  },
  {
    id: "ss-reverse-180-blocked-vertical",
    category: "reverse_guard",
    startDirection: "down",
    steps: [{ text: "up", isPartial: true, timestampMs: 1000, expectAction: "ignore", expectReason: "reverse_blocked" }],
  },
  {
    id: "ss-noise-and-stop",
    category: "noise",
    startDirection: "right",
    steps: [
      { text: "[unk]", isPartial: true, timestampMs: 1000, expectAction: "ignore", expectReason: "no_direction" },
      { text: "[unk] [unk]", isPartial: true, timestampMs: 1050, expectAction: "ignore", expectReason: "no_direction" },
      { text: "banana", isPartial: true, timestampMs: 1100, expectAction: "ignore", expectReason: "no_direction" },
      { text: "", isPartial: true, timestampMs: 1150, expectAction: "ignore" },
      { text: "stop", isPartial: false, timestampMs: 1200, expectAction: "command" },
    ],
  },
];

function evaluateSequenceSnakeFixtures() {
  const failures = [];
  const coveredCategories = new Set();
  let passedCases = 0;

  for (const tc of SEQUENCE_SNAKE_EVAL_CASES) {
    coveredCategories.add(tc.category);
    const ctrl = sequenceSnakeApp.createController({
      engineMod: sequenceSnakeEngine,
      voiceMod: directionalVoice,
      crittersMod: crittersMod,
      playSfx: () => {},
      playPromptSequence: () => {},
      onRoundWin: () => {},
      onStopCommand: () => {},
      setIntervalFn: () => 1,
      clearIntervalFn: () => {},
      setTimeoutFn: () => 1,
      clearTimeoutFn: () => {},
    });

    ctrl.mount(null, {
      gameId: "sequence-snake",
      snakeOptions: { mode: "numbers_1_5", avatarId: "green" },
    });
    const st = ctrl.getState();
    st.foods = [];
    st.direction = tc.startDirection || "right";

    let caseOk = true;
    let failReason = null;

    for (const step of tc.steps) {
      if (!caseOk) break;
      const res = ctrl.onVoiceResult({
        text: step.text,
        isPartial: Boolean(step.isPartial),
        timestampMs: step.timestampMs,
      });
      if (step.expectAction && res.action !== step.expectAction) {
        caseOk = false;
        failReason = `Input "${step.text}": expected action=${step.expectAction}, got ${res.action}`;
        break;
      }
      if (step.expectDirection && res.direction !== step.expectDirection) {
        caseOk = false;
        failReason = `Input "${step.text}": expected direction=${step.expectDirection}, got ${res.direction}`;
        break;
      }
      if (step.expectReason && res.reason !== step.expectReason) {
        caseOk = false;
        failReason = `Input "${step.text}": expected reason=${step.expectReason}, got ${res.reason}`;
        break;
      }
      if (step.stepAfter) {
        ctrl.stepTick(480);
      }
    }

    ctrl.unmount();

    if (caseOk) {
      passedCases++;
    } else {
      failures.push({ id: tc.id, category: tc.category, error: failReason });
    }
  }

  return {
    passed: failures.length === 0,
    totalCases: SEQUENCE_SNAKE_EVAL_CASES.length,
    passedCases,
    coveredCategories: Array.from(coveredCategories),
    failures,
  };
}

function main() {
  const jsonMode = process.argv.includes("--json");
  const summary = evaluateFixtures();
  const coordSummary = evaluateCoordinateFixtures();
  const bubbleSummary = evaluateFactBubbleFixtures();
  const snakeSummary = evaluateSequenceSnakeFixtures();
  const allPassed =
    summary.passed && coordSummary.passed && bubbleSummary.passed && snakeSummary.passed;

  if (jsonMode) {
    console.log(
      JSON.stringify(
        {
          ...summary,
          coordinateEval: coordSummary,
          factBubbleEval: bubbleSummary,
          sequenceSnakeEval: snakeSummary,
          passed: allPassed,
        },
        null,
        2
      )
    );
  } else {
    const status = allPassed ? "VOICE EVAL PASSED" : "VOICE EVAL FAILED";
    console.log(
      `${status} | fixtures=${summary.totalFixtures} | TP=${summary.truePositives}/${summary.positiveTotal} (${summary.truePositiveRatePct}%) | FP=${summary.falsePositives}/${summary.negativeTotal} (${summary.falsePositiveRatePct}%) | latency avg=${summary.avgLatencyMs}ms p95=${summary.p95LatencyMs}ms`
    );
    for (const [cat, stats] of Object.entries(summary.byCategory)) {
      console.log(`  - ${cat}: ${stats.passed}/${stats.total} passed`);
    }
    console.log(
      `  - coordinate-grid: ${coordSummary.passedCases}/${coordSummary.totalCases} passed (chunks=${coordSummary.coveredChunks.join(",")})`
    );
    console.log(
      `  - fact-bubble-commands: ${bubbleSummary.passedCases}/${bubbleSummary.totalCases} passed (categories=${bubbleSummary.coveredCategories.join(",")})`
    );
    console.log(
      `  - sequence-snake-directions: ${snakeSummary.passedCases}/${snakeSummary.totalCases} passed (categories=${snakeSummary.coveredCategories.join(",")})`
    );
    if (summary.failures.length > 0) {
      console.error("Per-fixture failures:");
      for (const fail of summary.failures) {
        console.error(
          `  * ${fail.id} [${fail.category}]: expected=${fail.expected_match_id}, actual=${fail.actual_match_id}, reason=${fail.reason}, vad=${fail.vad_speech_detected}`
        );
      }
    }
    if (coordSummary.failures.length > 0) {
      console.error("Coordinate voice-eval failures:");
      for (const fail of coordSummary.failures) {
        console.error(`  * ${fail.id} [${fail.chunkId}]: ${fail.error}`);
      }
    }
    if (bubbleSummary.failures.length > 0) {
      console.error("Fact Bubbles voice-eval failures:");
      for (const fail of bubbleSummary.failures) {
        console.error(`  * ${fail.id} [${fail.category}]: ${fail.error}`);
      }
    }
    if (snakeSummary.failures.length > 0) {
      console.error("Sequence Snake voice-eval failures:");
      for (const fail of snakeSummary.failures) {
        console.error(`  * ${fail.id} [${fail.category}]: ${fail.error}`);
      }
    }
  }

  process.exit(allPassed ? 0 : 1);
}

if (require.main === module) {
  main();
}

module.exports = {
  VALID_CATEGORIES,
  DEFAULT_THRESHOLDS,
  COORDINATE_EVAL_CASES,
  FACT_BUBBLE_EVAL_CASES,
  SEQUENCE_SNAKE_EVAL_CASES,
  parseWavPcm16,
  loadVerticalSliceItems,
  evaluateFixtures,
  evaluateCoordinateFixtures,
  evaluateFactBubbleFixtures,
  evaluateSequenceSnakeFixtures,
};
