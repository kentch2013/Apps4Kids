"use strict";

const assert = require("assert");
const fs = require("fs");
const path = require("path");

const ROOT = path.resolve(__dirname, "..");
const WEB_POC_DIR = path.join(ROOT, "web-poc");

function runTest(name, fn) {
  return Promise.resolve()
    .then(fn)
    .then(() => {
      console.log("PASS:", name);
    });
}

function createMockAudioContext(options) {
  const opts = options || {};
  const createdBuffers = [];
  const addedModules = [];
  const disconnectedNodes = [];
  const scriptProcessorCalls = [];

  const ctx = {
    sampleRate: opts.sampleRate || 48000,
    state: opts.initialState || "running",
    destination: { kind: "destination" },
    closeCount: 0,
    resumeCount: 0,
    createdBuffers,
    addedModules,
    disconnectedNodes,
    scriptProcessorCalls,
    async resume() {
      this.resumeCount += 1;
      this.state = "running";
    },
    async close() {
      this.closeCount += 1;
      this.state = "closed";
    },
    createGain() {
      return {
        gain: { value: 1 },
        connect() {},
        disconnect() {
          disconnectedNodes.push("gain");
        },
      };
    },
    createMediaStreamSource(stream) {
      return {
        stream,
        connect() {},
        disconnect() {
          disconnectedNodes.push("source");
        },
      };
    },
    createAnalyser() {
      return {
        fftSize: 512,
        smoothingTimeConstant: 0.2,
        frequencyBinCount: 256,
        getByteFrequencyData() {},
        connect() {},
        disconnect() {
          disconnectedNodes.push("analyser");
        },
      };
    },
    createBuffer(channels, length, sampleRate) {
      const data = new Float32Array(length);
      const buf = {
        channels,
        length,
        sampleRate,
        copyCount: 0,
        copyToChannel(src) {
          this.copyCount += 1;
          data.set(src.subarray(0, length));
        },
        getData() {
          return data;
        },
      };
      createdBuffers.push(buf);
      return buf;
    },
    createScriptProcessor(frameSize, inCh, outCh) {
      scriptProcessorCalls.push({ frameSize, inCh, outCh });
      const node = {
        onaudioprocess: null,
        connect() {},
        disconnect() {
          disconnectedNodes.push("script-processor");
        },
      };
      ctx.lastScriptProcessor = node;
      return node;
    },
  };

  if (opts.withWorklet !== false) {
    ctx.audioWorklet = {
      async addModule(url) {
        addedModules.push(url);
        if (opts.failWorkletAddModule) {
          throw new Error("Simulated worklet load failure");
        }
      },
    };
  }

  return ctx;
}

async function main() {
  const VoiceControllerMod = require(path.join(WEB_POC_DIR, "core", "voice", "voice-controller.js"));
  const CalMod = require(path.join(WEB_POC_DIR, "spike-voice", "calibration.js"));
  const ResamplerMod = require(path.join(WEB_POC_DIR, "spike-voice", "resampler.js"));
  const MicRhythmMod = require(path.join(WEB_POC_DIR, "shared", "mic-rhythm.js"));

  // 1. UMD export, zero external URLs, zero inline styles
  await runTest("1. core/voice/voice-controller.js exports UMD API with zero external URLs and zero inline styles", () => {
    assert.strictEqual(typeof VoiceControllerMod.createVoiceController, "function");
    const src = fs.readFileSync(path.join(WEB_POC_DIR, "core", "voice", "voice-controller.js"), "utf8");
    assert.strictEqual(/https?:\/\//i.test(src), false, "voice-controller.js must contain zero external URLs");
    assert.strictEqual(/<style\b/i.test(src), false, "voice-controller.js must contain zero <style> tags");
    assert.strictEqual(/\bstyle\s*=/i.test(src), false, "voice-controller.js must contain zero inline style= attributes");
  });

  // 2. AudioWorkletNode attachment with configurable frameSize (2048 vs 4096) & reusableBuf16 reuse
  await runTest("2. attachCapture() uses AudioWorkletNode with configurable frameSize and reuses reusableBuf16 across frames", async () => {
    const workletInstances = [];
    class MockAudioWorkletNode {
      constructor(ctx, name, options) {
        this.ctx = ctx;
        this.name = name;
        this.options = options;
        this.port = { onmessage: null };
        this.disconnected = false;
        workletInstances.push(this);
      }
      connect() {}
      disconnect() {
        this.disconnected = true;
      }
    }

    const acceptedBuffers = [];
    let terminated = 0;
    const mockVoskAdapter = {
      async createOfflineRecognizer(cfg) {
        return {
          mode: "vosk-wasm",
          grammar: cfg.grammar,
          acceptWaveform(buf) {
            acceptedBuffers.push(buf);
          },
          terminate() {
            terminated += 1;
          },
        };
      },
    };

    const mockTracks = [{ stopped: false, stop() { this.stopped = true; } }];
    const mockStream = {
      getTracks() {
        return mockTracks;
      },
    };

    const voice = VoiceControllerMod.createVoiceController({
      calMod: CalMod,
      resamplerMod: ResamplerMod,
      voskAdapterMod: mockVoskAdapter,
      AudioWorkletNodeCtor: MockAudioWorkletNode,
      getUserMediaFn: async () => mockStream,
    });

    const stream = await voice.unlockMic();
    assert.strictEqual(stream, mockStream);
    assert.strictEqual(voice.getMediaStream(), mockStream);

    await voice.initRecognizer(["up", "down", "left", "right"]);
    voice.setPhase("playing");

    const ctx = createMockAudioContext({ sampleRate: 48000 });
    const res2048 = await voice.attachCapture(ctx, stream, 2048);
    assert.strictEqual(res2048.mode, "worklet");
    assert.strictEqual(res2048.frameSize, 2048);
    assert.strictEqual(workletInstances.length, 1);
    assert.strictEqual(workletInstances[0].name, "apps4kids-pcm-capture");
    assert.strictEqual(workletInstances[0].options.processorOptions.frameSize, 2048);

    // Feed two identical-length frames -> must allocate only ONE reusableBuf16
    const frameA = new Float32Array(2048).fill(0.1);
    const frameB = new Float32Array(2048).fill(0.2);
    workletInstances[0].port.onmessage({ data: frameA });
    workletInstances[0].port.onmessage({ data: frameB });
    assert.strictEqual(acceptedBuffers.length, 2);
    assert.strictEqual(acceptedBuffers[0], acceptedBuffers[1], "reusableBuf16 must be reused across same-length frames");
    assert.strictEqual(ctx.createdBuffers.length, 1, "Only 1 16kHz AudioBuffer should be allocated");

    // Gating mutes waveform forwarding
    voice.setGated(true);
    assert.strictEqual(voice.isGated(), true);
    workletInstances[0].port.onmessage({ data: frameA });
    assert.strictEqual(acceptedBuffers.length, 2, "Gated voice controller must not forward frames to recognizer");
    voice.setGated(false);
    workletInstances[0].port.onmessage({ data: frameB });
    assert.strictEqual(acceptedBuffers.length, 3);

    // Re-attach with default 4096 frameSize
    const res4096 = await voice.attachCapture(ctx, stream, 4096);
    assert.strictEqual(res4096.mode, "worklet");
    assert.strictEqual(res4096.frameSize, 4096);
    assert.strictEqual(workletInstances[0].disconnected, true);

    // Clean teardown stops tracks, disconnects nodes, terminates recognizer
    voice.teardown();
    assert.strictEqual(mockTracks[0].stopped, true, "teardown() must stop MediaStream tracks");
    assert.strictEqual(voice.getMediaStream(), null);
    assert.strictEqual(voice.getRecognizer(), null);
    assert.strictEqual(terminated, 1, "teardown() must terminate recognizer");
    assert.strictEqual(workletInstances[1].disconnected, true);
  });

  // 3. ScriptProcessorNode fallback when AudioWorklet fails
  await runTest("3. attachCapture() falls back cleanly to ScriptProcessorNode when AudioWorklet fails", async () => {
    const ctx = createMockAudioContext({ failWorkletAddModule: true });
    const voice = VoiceControllerMod.createVoiceController({
      calMod: CalMod,
      resamplerMod: ResamplerMod,
      AudioWorkletNodeCtor: function DummyWorklet() {},
    });
    const fakeStream = { getTracks: () => [] };
    const res = await voice.attachCapture(ctx, fakeStream, 4096);
    assert.strictEqual(res.mode, "script-processor");
    assert.strictEqual(res.frameSize, 4096);
    assert.strictEqual(ctx.scriptProcessorCalls.length, 1);
    assert.strictEqual(ctx.scriptProcessorCalls[0].frameSize, 4096);
    voice.teardown();
    assert.ok(ctx.disconnectedNodes.includes("script-processor"));
  });

  // 4. Calibration Stage A -> Stage B transition
  await runTest("4. startStageA() transitions to stageB after STAGE_A_DURATION_MS and emits onStageAComplete", () => {
    let fakeNow = 1000;
    let stageACompleted = null;
    const meterReadings = [];
    const voice = VoiceControllerMod.createVoiceController({
      calMod: CalMod,
      resamplerMod: ResamplerMod,
      nowFn: () => fakeNow,
      onMeterLevel: (pct) => meterReadings.push(pct),
      onStageAComplete: (res, session) => {
        stageACompleted = { res, session };
      },
    });

    voice.startStageA();
    assert.strictEqual(voice.getPhase(), "stageA");
    voice.processAudioFrame(new Float32Array(256).fill(0.01));
    assert.strictEqual(voice.getPhase(), "stageA");
    assert.strictEqual(meterReadings.length, 1);

    fakeNow += CalMod.STAGE_A_DURATION_MS + 10;
    voice.processAudioFrame(new Float32Array(256).fill(0.01));
    assert.strictEqual(voice.getPhase(), "stageB");
    assert.ok(stageACompleted && stageACompleted.session);
    assert.strictEqual(voice.getStageBSession(), stageACompleted.session);
  });

  // 5. MicRhythm reuses shared AudioContext & MediaStream without closing/stopping caller-owned resources
  await runTest("5. MicRhythm start({ audioCtx, mediaStream }) reuses shared context/stream and preserves them on stop()", async () => {
    const sharedCtx = createMockAudioContext({ initialState: "suspended" });
    let trackStopped = false;
    const sharedStream = {
      getTracks() {
        return [{ stop() { trackStopped = true; } }];
      },
    };

    const listener = MicRhythmMod.createMicRhythmListener({
      sensitivity: 0.6,
      onClap: () => {},
      onError: () => {},
    });

    const startRes = await listener.start({
      audioCtx: sharedCtx,
      mediaStream: sharedStream,
    });
    assert.strictEqual(startRes.started, true);
    assert.strictEqual(sharedCtx.resumeCount, 1, "Suspended shared AudioContext must be resumed");
    assert.strictEqual(listener.isActive(), true);

    listener.stop();
    assert.strictEqual(listener.isActive(), false);
    assert.strictEqual(sharedCtx.closeCount, 0, "stop() must NOT close caller-owned shared AudioContext");
    assert.strictEqual(trackStopped, false, "stop() must NOT stop caller-owned shared MediaStream tracks");
    assert.ok(sharedCtx.disconnectedNodes.includes("source"));
    assert.ok(sharedCtx.disconnectedNodes.includes("analyser"));
  });

  // 6. forceDryRun short-circuits Vosk loading and exposes dry-run simulateWord / simulatePartial
  await runTest("6. initRecognizer({ forceDryRun: true }) short-circuits Vosk adapter and routes simulateWord/simulatePartial", async () => {
    let voskCreateCalls = 0;
    const statuses = [];
    const finals = [];
    const partials = [];
    const voice = VoiceControllerMod.createVoiceController({
      calMod: CalMod,
      resamplerMod: ResamplerMod,
      nowFn: () => 4321,
      voskAdapterMod: {
        async createOfflineRecognizer() {
          voskCreateCalls += 1;
          throw new Error("Should not load Vosk WASM when forceDryRun is true");
        },
      },
    });

    const rec = await voice.initRecognizer(["three", "left"], {
      forceDryRun: true,
      fallbackReason: "NotAllowedError",
      onResult: (payload) => finals.push(payload),
      onPartialResult: (payload) => partials.push(payload),
      onStatus: (msg) => statuses.push(msg),
    });

    assert.strictEqual(voskCreateCalls, 0, "forceDryRun must skip voskAdapterMod.createOfflineRecognizer");
    assert.strictEqual(rec.mode, "dry-run");
    assert.strictEqual(rec.loadTimeMs, 0);
    assert.strictEqual(rec.modelBytes, 0);
    assert.strictEqual(rec.fallbackReason, "NotAllowedError");
    assert.strictEqual(voice.getRecognizer(), rec);
    assert.ok(statuses.length >= 1, "forceDryRun should emit a status message");

    rec.simulateWord("three");
    rec.simulatePartial("left");
    assert.deepStrictEqual(finals, [{ text: "three", timestampMs: 4321 }]);
    assert.deepStrictEqual(partials, [{ text: "left", isPartial: true, timestampMs: 4321 }]);

    // Fallback when onPartialResult is omitted routes simulatePartial to onResult
    const fallbackFinals = [];
    const recNoPartial = await voice.initRecognizer(["red"], {
      forceDryRun: true,
      onResult: (payload) => fallbackFinals.push(payload),
    });
    assert.strictEqual(recNoPartial.fallbackReason, "Microphone permission denied or unavailable");
    recNoPartial.simulatePartial("red");
    assert.deepStrictEqual(fallbackFinals, [{ text: "red", isPartial: true, timestampMs: 4321 }]);
  });

  // 7. iOS navigator.audioSession transitions + per-AudioContext audioWorklet.addModule() deduplication
  await runTest("7. unlockMic/teardown toggle iOS navigator.audioSession safely and attachCapture() deduplicates audioWorklet.addModule()", async () => {
    const sessionHistory = [];
    const mockNav = {
      audioSession: {
        _type: "auto",
        get type() {
          return this._type;
        },
        set type(val) {
          this._type = val;
          sessionHistory.push(val);
        },
      },
    };

    class MockWorkletNode {
      constructor(ctx, name, options) {
        this.ctx = ctx;
        this.name = name;
        this.options = options;
        this.port = { onmessage: null };
      }
      connect() {}
      disconnect() {}
    }

    const mockStream = { getTracks: () => [{ stop() {} }] };
    const voice = VoiceControllerMod.createVoiceController({
      calMod: CalMod,
      resamplerMod: ResamplerMod,
      navigatorObj: mockNav,
      AudioWorkletNodeCtor: MockWorkletNode,
      getUserMediaFn: async () => mockStream,
    });

    await voice.unlockMic();
    assert.deepStrictEqual(sessionHistory, ["play-and-record"], "unlockMic() must set navigator.audioSession.type = 'play-and-record'");

    const ctx = createMockAudioContext({ sampleRate: 48000 });
    await voice.attachCapture(ctx, mockStream, 2048);
    await voice.attachCapture(ctx, mockStream, 4096);
    assert.strictEqual(
      ctx.addedModules.length,
      1,
      "audioWorklet.addModule() must be called only once per AudioContext"
    );

    voice.teardown();
    assert.deepStrictEqual(
      sessionHistory,
      ["play-and-record", "playback", "auto"],
      "teardown() must reset navigator.audioSession.type to 'playback' then 'auto'"
    );

    // Throw-safe when navigator.audioSession setter throws
    const throwingNav = {
      audioSession: {
        set type(_val) {
          throw new Error("Simulated audioSession read-only error");
        },
      },
    };
    const voiceSafe = VoiceControllerMod.createVoiceController({
      navigatorObj: throwingNav,
      getUserMediaFn: async () => mockStream,
    });
    await voiceSafe.unlockMic();
    voiceSafe.teardown();
  });

  // 8. RMS VAD gating suppresses sub-threshold ambient noise and releases after hangover frames
  await runTest("8. processAudioFrame() gates sub-threshold ambient frames via vadThreshold with hangover decay", async () => {
    const acceptedBuffers = [];
    const mockVoskAdapter = {
      async createOfflineRecognizer(cfg) {
        return {
          mode: "vosk-wasm",
          grammar: cfg.grammar,
          acceptWaveform(buf) {
            acceptedBuffers.push(buf);
          },
          terminate() {},
        };
      },
    };
    const voice = VoiceControllerMod.createVoiceController({
      calMod: CalMod,
      resamplerMod: ResamplerMod,
      voskAdapterMod: mockVoskAdapter,
    });
    await voice.initRecognizer(["left", "right", "shoot"]);
    voice.setPhase("playing");
    const ctx = createMockAudioContext({ sampleRate: 48000 });

    // Ambient noise below default vadThreshold (0.02) must NOT be forwarded
    const quietFrame = new Float32Array(2048).fill(0.005);
    voice.processAudioFrame(quietFrame, ctx);
    voice.processAudioFrame(quietFrame, ctx);
    assert.strictEqual(acceptedBuffers.length, 0, "Sub-threshold ambient noise frames must be suppressed before speech");

    // Speech frame above vadThreshold IS forwarded
    const speechFrame = new Float32Array(2048).fill(0.08);
    voice.processAudioFrame(speechFrame, ctx);
    assert.strictEqual(acceptedBuffers.length, 1, "Speech frame above vadThreshold must be forwarded");

    // Hangover window forwards 6 trailing quiet frames for clean endpointing, then mutes again
    for (let i = 0; i < 6; i += 1) {
      voice.processAudioFrame(quietFrame, ctx);
    }
    assert.strictEqual(acceptedBuffers.length, 7, "Hangover window must forward 6 trailing frames for Vosk endpointing");

    voice.processAudioFrame(quietFrame, ctx);
    assert.strictEqual(acceptedBuffers.length, 7, "Quiet frames after hangover expiry must be suppressed");

    voice.teardown();
  });

  console.log("ALL 8 VOICE CONTROLLER TESTS PASSED.");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
