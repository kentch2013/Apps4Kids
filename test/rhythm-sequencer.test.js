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

  const customMarimbaC4 = { custom: true, length: 128 };
  const seq = Sequencer.createSequencer({
    sampleBank: { marimbaC4: customMarimbaC4 },
    setIntervalFn: () => 1,
    clearIntervalFn: () => {},
  });
  seq.start({ audioCtx: ctx, grooveId: "sunny-marimba", bpm: 90, tempoMode: "steady" });
  const usedCustom = ctx._scheduledSources.some((s) => s.buffer === customMarimbaC4);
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

// 8. Beat-1 & full-groove headroom limiting (<= 1.0 peak, 0 clipped samples, audible signal)
test("8. Sequencer headroom scaling keeps all 6 grooves (including Beat-1 5-voice stack) <= 1.0 peak with 0 clipped samples", () => {
  assert.strictEqual(typeof Sequencer.computeStepGainScale, "function", "Must export computeStepGainScale");
  assert.ok(
    Number.isFinite(Sequencer.MASTER_GAIN) && Sequencer.MASTER_GAIN > 0 && Sequencer.MASTER_GAIN <= 1,
    "Must export valid MASTER_GAIN in (0, 1]"
  );

  const ctx = createMockAudioContext();
  const bank = Sequencer.createProceduralSampleBank(ctx);

  for (const groove of Sequencer.GROOVES) {
    let groovePeak = 0;
    for (let stepIdx = 0; stepIdx < groove.steps.length; stepIdx++) {
      const insts = groove.steps[stepIdx];
      if (!insts || insts.length === 0) continue;
      let maxLen = 0;
      for (const key of insts) {
        if (bank[key]) maxLen = Math.max(maxLen, bank[key].length);
      }
      const mix = new Float32Array(maxLen);
      const stepScale = Sequencer.computeStepGainScale(insts.length);
      const totalScale = stepScale * Sequencer.MASTER_GAIN;
      for (const key of insts) {
        const ch = bank[key].getChannelData(0);
        for (let i = 0; i < ch.length; i++) {
          mix[i] += ch[i] * totalScale;
        }
      }
      let peak = 0;
      let clipped = 0;
      for (let i = 0; i < mix.length; i++) {
        const a = Math.abs(mix[i]);
        if (a > peak) peak = a;
        if (a > 1.0) clipped++;
      }
      assert.strictEqual(clipped, 0, `${groove.id} step ${stepIdx} must have 0 clipped samples (peak=${peak.toFixed(4)})`);
      assert.ok(peak <= 1.0, `${groove.id} step ${stepIdx} peak ${peak.toFixed(4)} must be <= 1.0`);
      if (peak > groovePeak) groovePeak = peak;
    }
    assert.ok(groovePeak >= 0.15, `${groove.id} must remain clearly audible (peak=${groovePeak.toFixed(4)})`);
  }
});

// 9. Scheduler lag / suspend-resume re-anchoring prevents burst of stale past-due steps
test("9. tickScheduler re-anchors nextStepTimeSec cleanly after suspend/resume or clock lag without stale bursts", () => {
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

  const initialBeats = beats.length;
  assert.ok(initialBeats >= 1, "Initial start should schedule Beat 1");

  // Simulate OS/tab lag or suspend jump of +3.0 seconds
  ctx.currentTime = 3.0;
  seq.tickScheduler();

  const addedBeats = beats.length - initialBeats;
  assert.ok(
    addedBeats <= 2,
    `Clock lag jump of +3.0s must re-anchor instead of bursting stale beats (got ${addedBeats} beats)`
  );
  const latestBeat = beats[beats.length - 1];
  assert.ok(
    latestBeat.scheduledTimeSec >= 3.0,
    `Re-anchored beat time ${latestBeat.scheduledTimeSec} must be >= currentTime (3.0)`
  );
  for (let i = 1; i < beats.length; i++) {
    assert.ok(
      beats[i].scheduledTimeSec > beats[i - 1].scheduledTimeSec,
      "Beat scheduledTimeSec must stay strictly monotonic across lag re-anchor"
    );
  }
  seq.stop();
});

// 10. On-disk acoustic rhythm-kit WAV assets, manifest.rhythm_kit, ATTRIBUTION.json, and SW precache wiring
test("10. Bundled assets/audio/rhythm-kit/*.wav (14 files) are valid, attributed, and precached by SW and OfflineCache", () => {
  const manifestPath = path.join(ROOT, "assets", "manifest.json");
  const attrPath = path.join(ROOT, "assets", "ATTRIBUTION.json");
  const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
  const attr = JSON.parse(fs.readFileSync(attrPath, "utf8"));

  assert.ok(
    manifest.rhythm_kit && typeof manifest.rhythm_kit === "object",
    "assets/manifest.json must declare rhythm_kit"
  );

  const attrPaths = new Set((attr.assets || []).map((a) => a.path));
  let totalBytes = 0;

  for (const key of Sequencer.INSTRUMENT_KEYS) {
    const entry = manifest.rhythm_kit[key];
    assert.ok(entry, `manifest.rhythm_kit must include "${key}"`);
    assert.strictEqual(entry.non_verbal, true, `rhythm_kit.${key} must declare non_verbal: true`);
    assert.strictEqual(entry.path, `assets/audio/rhythm-kit/${key}.wav`, `rhythm_kit.${key} path mismatch`);
    const abs = path.join(ROOT, entry.path);
    assert.ok(fs.existsSync(abs), `Missing bundled rhythm-kit sample: ${entry.path}`);
    const stat = fs.statSync(abs);
    assert.ok(stat.size > 44 && stat.size <= 128 * 1024, `${entry.path} size ${stat.size} must be in (44, 131072]`);
    totalBytes += stat.size;
    const hdr = fs.readFileSync(abs).slice(0, 12);
    assert.strictEqual(hdr.slice(0, 4).toString("ascii"), "RIFF", `${entry.path} must have RIFF header`);
    assert.strictEqual(hdr.slice(8, 12).toString("ascii"), "WAVE", `${entry.path} must have WAVE header`);
    assert.ok(attrPaths.has(entry.path), `assets/ATTRIBUTION.json must include ${entry.path}`);
  }

  assert.ok(totalBytes <= 650 * 1024, `Total rhythm-kit size (${totalBytes} bytes) must stay <= 650 KB`);

  const swMod = require(path.join(WEB_POC_DIR, "sw.js"));
  const offlineCacheMod = require(path.join(WEB_POC_DIR, "core", "shell", "offline-cache.js"));
  const swUrls = swMod.extractManifestAssetUrls(manifest, "../");
  const cacheUrls = offlineCacheMod.collectExpectedAssetUrls(manifest, "http://127.0.0.1:8444/web-poc/index.html");

  for (const key of Sequencer.INSTRUMENT_KEYS) {
    const relUrl = `../assets/audio/rhythm-kit/${key}.wav`;
    const absUrl = `http://127.0.0.1:8444/assets/audio/rhythm-kit/${key}.wav`;
    assert.ok(swUrls.includes(relUrl), `sw.js extractManifestAssetUrls must include ${relUrl}`);
    assert.ok(cacheUrls.includes(absUrl), `offline-cache.js collectExpectedAssetUrls must include ${absUrl}`);
  }
});

// 11. Async loadSampleBank(), per-AudioContext caching, per-key fallback, and live setSampleBank() hot-swap
async function testLoadSampleBankAndHotSwap() {
  assert.strictEqual(typeof Sequencer.getRhythmKitUrls, "function", "Must export getRhythmKitUrls");
  assert.strictEqual(typeof Sequencer.loadSampleBank, "function", "Must export loadSampleBank");

  const urls = Sequencer.getRhythmKitUrls();
  for (const key of Sequencer.INSTRUMENT_KEYS) {
    assert.strictEqual(urls[key], `../assets/audio/rhythm-kit/${key}.wav`);
  }

  const ctx = createMockAudioContext();
  let fetchCalls = 0;
  let decodeCalls = 0;
  ctx.decodeAudioData = async function (arrBuf) {
    decodeCalls++;
    const tag = arrBuf && arrBuf._key ? arrBuf._key : "decoded";
    const buf = ctx.createBuffer(1, 512, 22050);
    buf._decodedKey = tag;
    return buf;
  };

  const mockFetch = async function (url) {
    fetchCalls++;
    const key = path.basename(url, ".wav");
    if (key === "shaker") {
      return { ok: false, status: 404 };
    }
    return {
      ok: true,
      status: 200,
      async arrayBuffer() {
        return { byteLength: 64, _key: key };
      },
    };
  };

  const res1 = await Sequencer.loadSampleBank(ctx, { fetchFn: mockFetch });
  assert.strictEqual(res1.totalCount, Sequencer.INSTRUMENT_KEYS.length);
  assert.strictEqual(res1.loadedCount, Sequencer.INSTRUMENT_KEYS.length - 1, "13/14 samples should decode cleanly");
  assert.strictEqual(res1.fallbackCount, 1, "Failed shaker fetch must gracefully fall back to procedural buffer");
  assert.strictEqual(res1.sampleBank.kick._decodedKey, "kick");
  assert.ok(res1.sampleBank.shaker && !res1.sampleBank.shaker._decodedKey, "shaker must fall back to procedural buffer");
  assert.strictEqual(fetchCalls, Sequencer.INSTRUMENT_KEYS.length);
  assert.strictEqual(decodeCalls, Sequencer.INSTRUMENT_KEYS.length - 1);

  // Second call on same AudioContext must return cached result without re-fetching
  const res2 = await Sequencer.loadSampleBank(ctx, { fetchFn: mockFetch });
  assert.strictEqual(fetchCalls, Sequencer.INSTRUMENT_KEYS.length, "Cached AudioContext must not re-fetch");
  assert.strictEqual(res2.sampleBank.kick, res1.sampleBank.kick);

  // Live hot-swap via seq.setSampleBank()
  const seq = Sequencer.createSequencer({
    setIntervalFn: () => 1,
    clearIntervalFn: () => {},
  });
  assert.strictEqual(typeof seq.setSampleBank, "function", "Sequencer instance must expose setSampleBank()");
  seq.start({
    audioCtx: ctx,
    grooveId: "sunny-marimba",
    bpm: 90,
    tempoMode: "steady",
  });
  const countBefore = ctx._scheduledSources.length;
  seq.setSampleBank(res1.sampleBank);
  ctx.currentTime = 0.4;
  seq.tickScheduler();
  const afterSources = ctx._scheduledSources.slice(countBefore);
  assert.ok(afterSources.length > 0, "Hot-swapped sequencer must continue scheduling steps");
  const usedDecoded = afterSources.some((s) => s.buffer && s.buffer._decodedKey);
  assert.strictEqual(usedDecoded, true, "Subsequent steps after setSampleBank() must use decoded AudioBuffers");
  seq.stop();

  passed++;
  console.log("PASS: 11. loadSampleBank() decodes 14-sample kit with caching, per-key fallback, and setSampleBank() hot-swap");
}

// 12. Issue #127: Song-only grooves (zero woodblockHi/woodblockLo/bell clicks) and zero Surprise Speed transition chime overlays
test("12. All 6 grooves exclude woodblockHi/woodblockLo/bell and Surprise Speed shifts emit zero transition chimes", () => {
  const disallowed = new Set(["woodblockHi", "woodblockLo", "bell"]);
  for (const groove of Sequencer.GROOVES) {
    for (let stepIdx = 0; stepIdx < groove.steps.length; stepIdx++) {
      const insts = groove.steps[stepIdx] || [];
      for (const key of insts) {
        assert.strictEqual(
          disallowed.has(key),
          false,
          `Groove "${groove.id}" step ${stepIdx} must not schedule metronome/chime voice "${key}"`
        );
      }
    }
  }

  // Keep INSTRUMENT_KEYS intact (14 keys) for asset/license manifest compatibility
  assert.strictEqual(Sequencer.INSTRUMENT_KEYS.length, 14, "INSTRUMENT_KEYS must retain all 14 keys");

  // Run Surprise Speed through a bar-boundary tempo shift and verify zero extra chime notes at whenSec + 0.06 / +0.12
  const ctx = createMockAudioContext();
  const tempoChanges = [];
  let rngIdx = 0;
  const detRng = () => {
    const vals = [0.0, 0.9, 0.0, 0.1, 0.0, 0.8];
    return vals[rngIdx++ % vals.length];
  };
  const seq = Sequencer.createSequencer({
    setIntervalFn: () => 1,
    clearIntervalFn: () => {},
  });

  const targetGroove = Sequencer.getGroove("sunny-marimba");
  const beatOneVoiceCount = targetGroove.steps[0].length;
  const shiftTimes = [];

  seq.start({
    audioCtx: ctx,
    grooveId: "sunny-marimba",
    bpm: 90,
    tempoMode: "surprise",
    rng: detRng,
    onBeat: (info) => {
      if (info.isBeatOne) {
        shiftTimes.push({ barIndex: info.barIndex, scheduledTimeSec: info.scheduledTimeSec });
      }
    },
    onTempoChange: (evt) => tempoChanges.push(evt),
  });

  for (let t = 0.05; t <= 12.0; t += 0.05) {
    ctx.currentTime = t;
    seq.tickScheduler();
  }
  seq.stop();

  assert.ok(tempoChanges.length >= 1, "Expected at least 1 Surprise Speed tempo shift");
  const firstShiftBar = tempoChanges[0].barIndex;
  const shiftBeat = shiftTimes.find((b) => b.barIndex === firstShiftBar);
  assert.ok(shiftBeat, "Must locate scheduledTimeSec for tempo-shift Beat 1");

  const sourcesAtShift = ctx._scheduledSources.filter(
    (s) => Math.abs(s.startedAt - shiftBeat.scheduledTimeSec) < 0.001
  );
  assert.strictEqual(
    sourcesAtShift.length,
    beatOneVoiceCount,
    `Tempo-shift Beat 1 must schedule only the ${beatOneVoiceCount} groove voices (no extra transition chime at t=0)`
  );

  const chimeSources = ctx._scheduledSources.filter(
    (s) =>
      Math.abs(s.startedAt - (shiftBeat.scheduledTimeSec + 0.06)) < 0.005 ||
      Math.abs(s.startedAt - (shiftBeat.scheduledTimeSec + 0.12)) < 0.005
  );
  assert.strictEqual(
    chimeSources.length,
    0,
    `Surprise Speed tempo shift must schedule 0 transition chime notes (found ${chimeSources.length})`
  );
});

// 13. Issue #130: Melody-only default grooves (marimba* only) and opt-in metronome overlay (default OFF)
test("13. All 6 grooves play melody-only marimba voices by default and support opt-in metronome overlay", () => {
  const melodyKeys = new Set([
    "marimbaC4",
    "marimbaD4",
    "marimbaE4",
    "marimbaG4",
    "marimbaA4",
    "marimbaC5",
  ]);
  for (const groove of Sequencer.GROOVES) {
    let totalMelodyNotes = 0;
    for (let stepIdx = 0; stepIdx < groove.steps.length; stepIdx++) {
      const insts = groove.steps[stepIdx] || [];
      for (const key of insts) {
        assert.strictEqual(
          melodyKeys.has(key),
          true,
          `Groove "${groove.id}" step ${stepIdx} must only include melody voice (found "${key}")`
        );
        totalMelodyNotes++;
      }
    }
    assert.ok(totalMelodyNotes >= 4, `Groove "${groove.id}" must retain at least 4 melody notes`);
  }

  // Default metronomeEnabled === false: zero woodblockHi/woodblockLo scheduled
  const ctx = createMockAudioContext();
  const taggedBank = {};
  for (const key of Sequencer.INSTRUMENT_KEYS) {
    taggedBank[key] = { _key: key, length: 128 };
  }
  const seq = Sequencer.createSequencer({
    sampleBank: taggedBank,
    setIntervalFn: () => 1,
    clearIntervalFn: () => {},
  });
  assert.strictEqual(typeof seq.setMetronomeEnabled, "function", "Sequencer must expose setMetronomeEnabled()");
  assert.strictEqual(typeof seq.isMetronomeEnabled, "function", "Sequencer must expose isMetronomeEnabled()");
  assert.strictEqual(seq.isMetronomeEnabled(), false, "Metronome must default to false");

  seq.start({ audioCtx: ctx, grooveId: "sunny-marimba", bpm: 90, tempoMode: "steady" });
  assert.strictEqual(seq.getState().metronomeEnabled, false, "getState().metronomeEnabled must default to false");
  for (let t = 0.05; t <= 2.6; t += 0.05) {
    ctx.currentTime = t;
    seq.tickScheduler();
  }
  const defaultKeys = ctx._scheduledSources.map((s) => s.buffer && s.buffer._key);
  assert.strictEqual(defaultKeys.includes("woodblockHi"), false, "Default playback must schedule 0 woodblockHi");
  assert.strictEqual(defaultKeys.includes("woodblockLo"), false, "Default playback must schedule 0 woodblockLo");
  assert.strictEqual(defaultKeys.includes("kick"), false, "Default playback must schedule 0 kick");
  assert.strictEqual(defaultKeys.includes("shaker"), false, "Default playback must schedule 0 shaker");
  assert.strictEqual(defaultKeys.includes("bassC3"), false, "Default playback must schedule 0 bassC3");
  assert.ok(defaultKeys.some((k) => melodyKeys.has(k)), "Default playback must schedule melody notes");

  // Opt-in setMetronomeEnabled(true) schedules woodblockHi on Beat 1 and woodblockLo on Beats 2-4 without mutating GROOVES
  const beforeCount = ctx._scheduledSources.length;
  const enabledRes = seq.setMetronomeEnabled(true);
  assert.strictEqual(enabledRes, true);
  assert.strictEqual(seq.isMetronomeEnabled(), true);
  assert.strictEqual(seq.getState().metronomeEnabled, true);
  for (let t = 2.65; t <= 6.0; t += 0.05) {
    ctx.currentTime = t;
    seq.tickScheduler();
  }
  const optInKeys = ctx._scheduledSources.slice(beforeCount).map((s) => s.buffer && s.buffer._key);
  assert.strictEqual(optInKeys.includes("woodblockHi"), true, "Opt-in metronome must schedule woodblockHi on Beat 1");
  assert.strictEqual(optInKeys.includes("woodblockLo"), true, "Opt-in metronome must schedule woodblockLo on Beats 2-4");

  // GROOVES must remain immutable (zero woodblocks injected into groove.steps)
  const sunny = Sequencer.getGroove("sunny-marimba");
  for (const step of sunny.steps) {
    assert.strictEqual(step.includes("woodblockHi"), false, "GROOVES must not be mutated by metronome overlay");
    assert.strictEqual(step.includes("woodblockLo"), false, "GROOVES must not be mutated by metronome overlay");
  }

  // Turning metronome back off stops scheduling woodblocks
  const offCount = ctx._scheduledSources.length;
  seq.setMetronomeEnabled(false);
  assert.strictEqual(seq.isMetronomeEnabled(), false);
  for (let t = 6.05; t <= 9.0; t += 0.05) {
    ctx.currentTime = t;
    seq.tickScheduler();
  }
  const afterOffKeys = ctx._scheduledSources.slice(offCount).map((s) => s.buffer && s.buffer._key);
  assert.strictEqual(afterOffKeys.includes("woodblockHi"), false, "Disabling metronome must stop woodblockHi");
  assert.strictEqual(afterOffKeys.includes("woodblockLo"), false, "Disabling metronome must stop woodblockLo");
  seq.stop();
});

testLoadSampleBankAndHotSwap()
  .then(() => {
    console.log(`ALL ${passed} RHYTHM SEQUENCER TESTS PASSED.`);
  })
  .catch((err) => {
    console.error("FAIL:", err);
    process.exit(1);
  });
