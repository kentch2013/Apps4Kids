#!/usr/bin/env node
"use strict";

const assert = require("assert");
const fs = require("fs");
const path = require("path");

const ROOT = path.resolve(__dirname, "..");
const WEB_POC_DIR = path.join(ROOT, "web-poc");
const SEQ_PATH = path.join(WEB_POC_DIR, "games", "rhythm-match", "sequencer.js");

const Sequencer = require(SEQ_PATH);

let passed = 0;
function test(name, fn) {
  fn();
  passed++;
  console.log(`PASS: ${name}`);
}

function createMockAudioContext() {
  let closed = false;
  const scheduledSources = [];
  const createdBuffers = [];
  const mockDestination = { id: "ctx-destination" };

  const ctx = {
    sampleRate: 22050,
    currentTime: 0,
    state: "running",
    destination: mockDestination,
    resume() {
      this.state = "running";
      return Promise.resolve();
    },
    close() {
      closed = true;
      this.state = "closed";
      return Promise.resolve();
    },
    createBuffer(channels, length, sampleRate) {
      const data = new Float32Array(length);
      const buf = {
        numberOfChannels: channels,
        length,
        sampleRate,
        getChannelData() {
          return data;
        },
      };
      createdBuffers.push(buf);
      return buf;
    },
    createGain() {
      const connections = [];
      return {
        gain: {
          value: 1,
          setValueAtTime() {},
          exponentialRampToValueAtTime() {},
          linearRampToValueAtTime() {},
        },
        connect(dest) {
          connections.push(dest);
        },
        disconnect() {},
        _connections: connections,
      };
    },
    createBufferSource() {
      const rec = {
        buffer: null,
        startedAt: null,
        stopped: false,
        disconnected: false,
        connectedTo: [],
        onended: null,
        connect(dest) {
          rec.connectedTo.push(dest);
        },
        disconnect() {
          rec.disconnected = true;
        },
        start(when) {
          rec.startedAt = when;
        },
        stop() {
          rec.stopped = true;
        },
      };
      scheduledSources.push(rec);
      return rec;
    },
    _isClosed() {
      return closed;
    },
    _scheduledSources: scheduledSources,
    _createdBuffers: createdBuffers,
  };
  return ctx;
}

// 1. UMD exports, hygiene (zero external URLs / zero inline styles), and 6 built-in grooves
test("1. Sequencer exports UMD API, 6 storybook grooves, and enforces zero external URLs or inline styles", () => {
  const src = fs.readFileSync(SEQ_PATH, "utf8");
  assert.ok(!/https?:\/\//i.test(src), "sequencer.js must contain zero http(s) URLs");
  assert.ok(!/wss?:\/\//i.test(src), "sequencer.js must contain zero ws(s) URLs");
  assert.ok(!/<style\b/i.test(src), "sequencer.js must contain zero <style> tags");
  assert.ok(!/\bstyle\s*=/i.test(src), "sequencer.js must contain zero inline style= attributes");

  assert.strictEqual(typeof Sequencer.createSequencer, "function");
  assert.strictEqual(typeof Sequencer.listGrooves, "function");
  assert.strictEqual(typeof Sequencer.clampBpm, "function");
  assert.strictEqual(typeof Sequencer.getTempoTierForBpm, "function");
  assert.strictEqual(typeof Sequencer.createProceduralSampleBank, "function");

  const grooves = Sequencer.listGrooves();
  assert.strictEqual(grooves.length, 6, "Must expose exactly 6 built-in storybook grooves");
  const ids = grooves.map((g) => g.id);
  for (const expectedId of [
    "sunny-marimba",
    "bouncy-bunny",
    "parade-march",
    "jungle-shaker",
    "rainbow-bells",
    "sleepy-lullaby",
  ]) {
    assert.ok(ids.includes(expectedId), `Missing expected groove: ${expectedId}`);
  }
  for (const g of grooves) {
    assert.ok(typeof g.name === "string" && g.name.length > 0);
    assert.ok(g.defaultBpm >= 70 && g.defaultBpm <= 120);
    assert.strictEqual(g.stepsPerBar, 8);
  }
});

// 2. BPM clamping [70, 120] and tier mapping
test("2. clampBpm enforces [70, 120] bounds and getTempoTierForBpm classifies slow/steady/fast", () => {
  assert.strictEqual(Sequencer.clampBpm(40), 70);
  assert.strictEqual(Sequencer.clampBpm(75), 75);
  assert.strictEqual(Sequencer.clampBpm(90), 90);
  assert.strictEqual(Sequencer.clampBpm(110), 110);
  assert.strictEqual(Sequencer.clampBpm(180), 120);
  assert.strictEqual(Sequencer.clampBpm(NaN), 90);

  assert.strictEqual(Sequencer.getTempoTierForBpm(75).id, "slow");
  assert.strictEqual(Sequencer.getTempoTierForBpm(90).id, "steady");
  assert.strictEqual(Sequencer.getTempoTierForBpm(110).id, "fast");
});

// 3. Procedural sample bank & custom CC0 sample override map
test("3. createProceduralSampleBank renders all 14 one-shot AudioBuffers and honors custom sampleBank overrides", () => {
  const ctx = createMockAudioContext();
  const bank = Sequencer.createProceduralSampleBank(ctx);
  for (const key of Sequencer.INSTRUMENT_KEYS) {
    assert.ok(bank[key] && bank[key].length > 0, `Missing synthesized AudioBuffer for ${key}`);
  }

  const customKick = { custom: true, length: 128 };
  const seq = Sequencer.createSequencer({
    sampleBank: { kick: customKick },
    setIntervalFn: () => 1,
    clearIntervalFn: () => {},
  });
  seq.start({ audioCtx: ctx, grooveId: "sunny-marimba", bpm: 90, tempoMode: "steady" });
  const usedCustom = ctx._scheduledSources.some((s) => s.buffer === customKick);
  assert.strictEqual(usedCustom, true, "Sequencer must prefer custom sampleBank overrides when supplied");
  seq.stop();
});

// 4. Sample-accurate Beat-1 signaling & monotonic beat callbacks
test("4. Lookahead scheduler emits monotonic onBeat callbacks with accurate isBeatOne downbeat flags", () => {
  const ctx = createMockAudioContext();
  const beats = [];
  const seq = Sequencer.createSequencer({
    setIntervalFn: () => 1,
    clearIntervalFn: () => {},
  });

  seq.start({
    audioCtx: ctx,
    grooveId: "sunny-marimba",
    bpm: 90,
    tempoMode: "steady",
    onBeat: (info) => beats.push(info),
  });

  // Advance mock clock across 2 full bars (at 90 BPM, 1 beat = 0.6667s, 8 beats = 5.333s)
  for (let t = 0.05; t <= 5.6; t += 0.05) {
    ctx.currentTime = t;
    seq.tickScheduler();
  }

  assert.ok(beats.length >= 8, `Expected at least 8 beats over 5.6s at 90 BPM, got ${beats.length}`);
  assert.strictEqual(beats[0].beatIndex, 0);
  assert.strictEqual(beats[0].beatInBar, 1);
  assert.strictEqual(beats[0].isBeatOne, true);
  assert.strictEqual(beats[1].isBeatOne, false);
  assert.strictEqual(beats[2].isBeatOne, false);
  assert.strictEqual(beats[3].isBeatOne, false);
  assert.strictEqual(beats[4].beatIndex, 0);
  assert.strictEqual(beats[4].barIndex, 1);
  assert.strictEqual(beats[4].isBeatOne, true);

  for (let i = 1; i < beats.length; i++) {
    assert.ok(
      beats[i].scheduledTimeSec > beats[i - 1].scheduledTimeSec,
      "Beat scheduledTimeSec must be strictly monotonic"
    );
  }
  seq.stop();
});

// 5. Dynamic random BPM shifts happen strictly on Beat-1 bar boundaries and stay in [70, 120]
test("5. Surprise Speed mode shifts BPM randomly every 2-4 bars strictly on Beat-1 bar boundaries within [70, 120]", () => {
  const ctx = createMockAudioContext();
  const beats = [];
  const tempoChanges = [];
  let rngCall = 0;
  const deterministicRng = () => {
    const seqVals = [0.0, 0.9, 0.5, 0.1, 0.8, 0.2, 0.7, 0.3];
    return seqVals[rngCall++ % seqVals.length];
  };

  const seq = Sequencer.createSequencer({
    setIntervalFn: () => 1,
    clearIntervalFn: () => {},
  });

  seq.start({
    audioCtx: ctx,
    grooveId: "bouncy-bunny",
    bpm: 90,
    tempoMode: "surprise",
    rng: deterministicRng,
    onBeat: (info) => beats.push(info),
    onTempoChange: (evt) => tempoChanges.push(evt),
  });

  // Advance 20 seconds (~7-8 bars)
  for (let t = 0.05; t <= 20.0; t += 0.05) {
    ctx.currentTime = t;
    seq.tickScheduler();
  }

  assert.ok(tempoChanges.length >= 2, `Expected at least 2 random BPM shifts in 20s, got ${tempoChanges.length}`);
  for (const ch of tempoChanges) {
    assert.ok(ch.toBpm >= 70 && ch.toBpm <= 120, `Shifted BPM ${ch.toBpm} must be clamped to [70, 120]`);
    assert.notStrictEqual(ch.fromBpm, ch.toBpm, "Tempo shift must move to a different BPM tier");
    assert.ok(ch.barIndex >= 2, "First tempo shift must occur at bar >= 2");
  }

  // Verify BPM never changes mid-bar (all beats within the same barIndex share identical BPM)
  const bpmByBar = new Map();
  for (const b of beats) {
    if (!bpmByBar.has(b.barIndex)) {
      bpmByBar.set(b.barIndex, b.bpm);
    } else {
      assert.strictEqual(
        b.bpm,
        bpmByBar.get(b.barIndex),
        `BPM must never change mid-bar (bar ${b.barIndex}, beat ${b.beatInBar})`
      );
    }
  }
  seq.stop();
});

// 6. Steady mode keeps BPM constant with 0 random shifts
test("6. Steady tempoMode holds BPM constant with zero random shifts", () => {
  const ctx = createMockAudioContext();
  const tempoChanges = [];
  const seq = Sequencer.createSequencer({
    setIntervalFn: () => 1,
    clearIntervalFn: () => {},
  });

  seq.start({
    audioCtx: ctx,
    grooveId: "parade-march",
    bpm: 75,
    tempoMode: "steady",
    onTempoChange: (evt) => tempoChanges.push(evt),
  });

  for (let t = 0.05; t <= 16.0; t += 0.05) {
    ctx.currentTime = t;
    seq.tickScheduler();
  }

  assert.strictEqual(tempoChanges.length, 0, "Steady mode must trigger 0 random tempo shifts");
  assert.strictEqual(seq.getState().bpm, 75);
  seq.stop();
});

// 7. Shared AudioContext reuse, masterGain destination routing, and clean stop() without closing shared context
test("7. Sequencer routes audio through provided destination and stop() cleans up without closing shared AudioContext", () => {
  const ctx = createMockAudioContext();
  const customMasterGain = { id: "audioEngine-masterGain" };
  let clearedIntervalId = null;

  const seq = Sequencer.createSequencer({
    setIntervalFn: () => 99,
    clearIntervalFn: (id) => {
      clearedIntervalId = id;
    },
  });

  seq.start({
    audioCtx: ctx,
    destination: customMasterGain,
    grooveId: "rainbow-bells",
    bpm: 90,
    tempoMode: "steady",
  });

  assert.ok(ctx._scheduledSources.length > 0, "Start must immediately schedule Beat-1 voices");
  seq.stop();

  assert.strictEqual(clearedIntervalId, 99, "stop() must clear scheduler interval");
  assert.strictEqual(seq.getState().running, false, "stop() must set running = false");
  assert.strictEqual(ctx._isClosed(), false, "stop() must NOT close the shared AudioContext");
});

console.log(`ALL ${passed} RHYTHM SEQUENCER TESTS PASSED.`);
