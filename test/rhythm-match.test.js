#!/usr/bin/env node
"use strict";

const assert = require("assert");
const fs = require("fs");
const http = require("http");
const path = require("path");

const ROOT = path.resolve(__dirname, "..");
const WEB_POC_DIR = path.join(ROOT, "web-poc");

const ApiKeyStore = require(path.join(WEB_POC_DIR, "shared", "api-key-store.js"));
const MicRhythm = require(path.join(WEB_POC_DIR, "shared", "mic-rhythm.js"));
const RhythmEngine = require(path.join(WEB_POC_DIR, "games", "rhythm-match", "engine.js"));
const RhythmApp = require(path.join(WEB_POC_DIR, "games", "rhythm-match", "app.js"));
const LyriaRealtime = require(path.join(WEB_POC_DIR, "shared", "lyria-realtime.js"));
const Critters = require(path.join(WEB_POC_DIR, "shared", "critters.js"));

let passed = 0;
function test(name, fn) {
  fn();
  passed++;
  console.log(`PASS: ${name}`);
}

function createMemoryStorage(initial) {
  const map = new Map(Object.entries(initial || {}));
  return {
    getItem(k) {
      return map.has(k) ? map.get(k) : null;
    },
    setItem(k, v) {
      map.set(k, String(v));
    },
    removeItem(k) {
      map.delete(k);
    },
  };
}

// 1. ApiKeyStore precedence, trimming, clamping, and throw-safety
test("1. ApiKeyStore enforces localStorage > localConfig > empty precedence and clamps mic sensitivity", () => {
  const emptyStore = createMemoryStorage();
  assert.strictEqual(ApiKeyStore.getApiKey(emptyStore, {}), "");
  assert.strictEqual(ApiKeyStore.hasApiKey(emptyStore, {}), false);

  assert.strictEqual(
    ApiKeyStore.getApiKey(emptyStore, { geminiApiKey: "  local-key-123  " }),
    "local-key-123"
  );
  assert.strictEqual(ApiKeyStore.hasApiKey(emptyStore, { geminiApiKey: "local-key-123" }), true);

  ApiKeyStore.setApiKey("  stored-key-456  ", emptyStore);
  assert.strictEqual(
    ApiKeyStore.getApiKey(emptyStore, { geminiApiKey: "local-key-123" }),
    "stored-key-456"
  );

  ApiKeyStore.setApiKey("   ", emptyStore);
  assert.strictEqual(ApiKeyStore.getApiKey(emptyStore, {}), "");
  ApiKeyStore.setApiKey("temp-key", emptyStore);
  ApiKeyStore.clearApiKey(emptyStore);
  assert.strictEqual(ApiKeyStore.getApiKey(emptyStore, {}), "");

  assert.strictEqual(ApiKeyStore.getMicSensitivity(emptyStore), 0.6);
  assert.strictEqual(ApiKeyStore.setMicSensitivity(0.05, emptyStore), 0.2);
  assert.strictEqual(ApiKeyStore.getMicSensitivity(emptyStore), 0.2);
  assert.strictEqual(ApiKeyStore.setMicSensitivity(1.9, emptyStore), 1.0);
  assert.strictEqual(ApiKeyStore.getMicSensitivity(emptyStore), 1.0);
  assert.strictEqual(ApiKeyStore.setMicSensitivity(0.75, emptyStore), 0.75);

  const throwingStore = {
    getItem() { throw new Error("blocked"); },
    setItem() { throw new Error("blocked"); },
    removeItem() { throw new Error("blocked"); },
  };
  assert.strictEqual(ApiKeyStore.getApiKey(throwingStore, { geminiApiKey: "fallback-key" }), "fallback-key");
  assert.strictEqual(ApiKeyStore.getMicSensitivity(throwingStore), 0.6);
  ApiKeyStore.setApiKey("ignored", throwingStore);
  ApiKeyStore.clearApiKey(throwingStore);
  assert.strictEqual(ApiKeyStore.setMicSensitivity(0.8, throwingStore), 0.8);
});

// 2. RhythmEngine tier BPM scaling, beat-phase math, and pendulum range
test("2. RhythmEngine scales BPM by tier and computes smooth 4-beat phase & pendulum angle", () => {
  for (const tier of [1, 2, 3, 4]) {
    const [minBpm, maxBpm] = RhythmEngine.TIER_CONFIG[tier].bpmRange;
    const eng = RhythmEngine.createRhythmEngine({ tier, seed: 42 + tier });
    const st = eng.getState();
    assert.ok(
      st.bpm >= minBpm && st.bpm <= maxBpm,
      `Tier ${tier} BPM ${st.bpm} must be in [${minBpm}, ${maxBpm}]`
    );
  }

  const eng = RhythmEngine.createRhythmEngine({ tier: 1, bpm: 60, durationSec: 60 });
  const p0 = eng.getBeatPhase(0);
  assert.strictEqual(p0.beatInBar, 1);
  assert.strictEqual(Math.round(p0.pendulumAngleDeg), 0);

  const pHalf = eng.getBeatPhase(500);
  assert.strictEqual(pHalf.beatInBar, 1);
  assert.ok(Math.abs(pHalf.pendulumAngleDeg - 35) < 0.01, "At 0.5 beat pendulum reaches +35 deg");

  const p15 = eng.getBeatPhase(1500);
  assert.strictEqual(p15.beatInBar, 2);
  assert.ok(Math.abs(p15.pendulumAngleDeg + 35) < 0.01, "At 1.5 beats pendulum reaches -35 deg");

  const p4 = eng.getBeatPhase(4000);
  assert.strictEqual(p4.beatInBar, 1, "Beat 5 wraps back to beatInBar 1");

  eng.setPhaseOffsetMs(250);
  const pOffset = eng.getBeatPhase(250);
  assert.strictEqual(pOffset.shiftedMs, 0);
  assert.strictEqual(pOffset.beatInBar, 1);
});

// 3. RhythmEngine 180ms cooldown deduplication, tier window grading, and 60s completion
test("3. RhythmEngine enforces 180ms cooldown, grades great/good/offbeat, and completes at 60s", () => {
  const eng = RhythmEngine.createRhythmEngine({ tier: 1, bpm: 60, durationSec: 60 });
  eng.start();

  // Great hit (delta = 50ms <= 220ms)
  const r1 = eng.registerClap(1050);
  assert.strictEqual(r1.accepted, true);
  assert.strictEqual(r1.grade, "great");
  assert.strictEqual(r1.hits, 1);
  assert.strictEqual(r1.streak, 1);

  // Cooldown rejection (100ms after previous clap < 180ms)
  const rDup = eng.registerClap(1150);
  assert.strictEqual(rDup.accepted, false);
  assert.strictEqual(rDup.reason, "cooldown");

  // Good hit (delta = 260ms, > 220ms and <= 320ms)
  const r2 = eng.registerClap(2260);
  assert.strictEqual(r2.accepted, true);
  assert.strictEqual(r2.grade, "good");
  assert.strictEqual(r2.hits, 2);
  assert.strictEqual(r2.streak, 2);

  // Offbeat hit (delta = 480ms > 320ms)
  const r3 = eng.registerClap(3480);
  assert.strictEqual(r3.accepted, true);
  assert.strictEqual(r3.grade, "offbeat");
  assert.strictEqual(r3.streak, 0);
  assert.strictEqual(r3.bestStreak, 2);

  // Tick to 59.5s -> still playing; tick to 60s -> complete
  const tMid = eng.tick(59500);
  assert.strictEqual(tMid.status, "playing");
  assert.strictEqual(tMid.completed, false);

  const tEnd = eng.tick(60000);
  assert.strictEqual(tEnd.status, "complete");
  assert.strictEqual(tEnd.completed, true);
});

// 4. MicRhythm createOnsetDetector rejects steady noise, catches sharp clap/stomp spikes, respects cooldown
test("4. MicRhythm createOnsetDetector rejects steady background noise and triggers on sharp spikes", () => {
  const det = MicRhythm.createOnsetDetector({ sensitivity: 0.6, cooldownMs: 180, minRms: 0.04 });
  assert.strictEqual(Math.round(MicRhythm.computeThresholdMultiplier(0.2) * 10) / 10, 4.2);
  assert.strictEqual(Math.round(MicRhythm.computeThresholdMultiplier(1.0) * 10) / 10, 1.8);

  // Feed 20 frames of steady background noise (0.05) -> 0 triggers
  for (let i = 0; i < 20; i++) {
    const res = det.processFrame({ timestampMs: i * 50, highEnergy: 0.05, lowEnergy: 0.04 });
    assert.strictEqual(res.triggered, false, `Steady noise frame ${i} must not trigger`);
  }

  // Sharp clap spike -> triggers
  const spike = det.processFrame({ timestampMs: 1200, highEnergy: 0.42, lowEnergy: 0.06 });
  assert.strictEqual(spike.triggered, true);
  assert.strictEqual(spike.band, "clap");

  // Echo within 180ms -> suppressed by cooldown
  const echo = det.processFrame({ timestampMs: 1280, highEnergy: 0.38, lowEnergy: 0.05 });
  assert.strictEqual(echo.triggered, false);

  // Stomp spike after cooldown -> triggers with band "stomp"
  const stomp = det.processFrame({ timestampMs: 1500, highEnergy: 0.05, lowEnergy: 0.45 });
  assert.strictEqual(stomp.triggered, true);
  assert.strictEqual(stomp.band, "stomp");
});

// 5. RhythmApp controller contract, DOM rendering, zero inline styles, and zero external URLs
test("5. RhythmApp mounts SVG metronome, 4 beat dots, critter sprite, and enforces zero inline styles/external URLs", () => {
  const newFiles = [
    "web-poc/shared/api-key-store.js",
    "web-poc/shared/mic-rhythm.js",
    "web-poc/shared/lyria-realtime.js",
    "web-poc/games/rhythm-match/engine.js",
    "web-poc/games/rhythm-match/app.js",
    "web-poc/config.local.example.js",
  ];
  for (const rel of newFiles) {
    const src = fs.readFileSync(path.join(ROOT, rel), "utf8");
    assert.ok(!/https?:\/\//i.test(src), `${rel} must contain zero external URLs`);
    assert.ok(!/ style\s*=\s*["'`]/i.test(src), `${rel} must contain zero inline style= attributes`);
  }

  const boardEl = { innerHTML: "" };
  let winPayload = null;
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
    onRoundWin: (stars, total, sfx, summary) => {
      winPayload = { stars, total, sfx, summary };
    },
  });

  ctrl.createEngineForSession([], { tier: 1, rhythmOptions: { bpm: 80, durationSec: 60, seed: 7 } });
  ctrl.startRound(1000);

  assert.ok(boardEl.innerHTML.includes('id="rhythmStageSvg"'), "Must render #rhythmStageSvg");
  assert.ok(boardEl.innerHTML.includes('id="rhythmPendulum"'), "Must render #rhythmPendulum");
  assert.ok(boardEl.innerHTML.includes('id="rhythmTimerBar"'), "Must render #rhythmTimerBar");
  assert.ok(boardEl.innerHTML.includes('id="rhythmSettingsBtn"'), "Must render #rhythmSettingsBtn");
  assert.ok(boardEl.innerHTML.includes("bunny_normal.webp"), "Must render shared bunny critter sprite");

  const dotMatches = boardEl.innerHTML.match(/class="rhythm-beat-dot(?:\s|")/g) || [];
  assert.strictEqual(dotMatches.length, 4, "Must render exactly 4 .rhythm-beat-dot elements");

  ctrl.handleClap(1750);
  assert.strictEqual(ctrl.getState().hits, 1);

  ctrl.handleTick(61000);
  assert.ok(winPayload && winPayload.summary && winPayload.summary.headline === "Great Rhythm!");
  ctrl.unmount();
  assert.strictEqual(ctrl.getState(), null);
});

// 6. Manifest, HTML, dynamic SW precache lockstep (excluding config.local.js), offline fallback, and host teardown
test("6. Manifest, index.html, sw.js (dynamic SW without config.local.js + offline fallback), and host Vosk bypass/teardown are wired", () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(WEB_POC_DIR, "games.manifest.json"), "utf8"));
  const rhythmGame = manifest.games.find((g) => g.id === "rhythm-match");
  assert.ok(rhythmGame, "games.manifest.json must register rhythm-match");
  assert.strictEqual(rhythmGame.entry, "./games/rhythm-match/app.js");
  assert.strictEqual(rhythmGame.input_mode, "mic_rhythm");

  const swMod = require(path.join(WEB_POC_DIR, "sw.js"));
  const versionMod = require(path.join(WEB_POC_DIR, "core", "version.js"));
  const expectedSwTag = versionMod.getSwTag(swMod.CACHE_NAME);

  const html = fs.readFileSync(path.join(WEB_POC_DIR, "index.html"), "utf8");
  assert.ok(html.includes('id="rhythmSetupCard"'), "index.html must include #rhythmSetupCard");
  assert.ok(html.includes('id="rhythmBoard"'), "index.html must include #rhythmBoard");
  assert.ok(html.includes(`SW ${expectedSwTag}`), `index.html #appVersionBadge must reflect SW ${expectedSwTag}`);
  assert.ok(
    html.includes("wss://generativelanguage.googleapis.com"),
    "index.html CSP connect-src must permit wss://generativelanguage.googleapis.com"
  );
  const idxLocal = html.indexOf("./config.local.js");
  const idxStore = html.indexOf("./shared/api-key-store.js");
  const idxMic = html.indexOf("./shared/mic-rhythm.js");
  const idxLyria = html.indexOf("./shared/lyria-realtime.js");
  const idxEng = html.indexOf("./games/rhythm-match/engine.js");
  const idxApp = html.indexOf("./games/rhythm-match/app.js");
  const idxHost = html.indexOf("./core/shell/host.js");
  assert.ok(
    idxLocal > 0 && idxStore > idxLocal && idxMic > idxStore && idxLyria > idxMic && idxEng > idxLyria && idxApp > idxEng && idxHost > idxApp,
    "index.html must load config.local.js -> api-key-store.js -> mic-rhythm.js -> lyria-realtime.js -> rhythm-match/engine.js -> rhythm-match/app.js -> core/shell/host.js"
  );

  assert.strictEqual(versionMod.SW_CACHE_NAME, swMod.CACHE_NAME);
  for (const asset of [
    "./shared/api-key-store.js",
    "./shared/mic-rhythm.js",
    "./shared/lyria-realtime.js",
    "./games/rhythm-match/engine.js",
    "./games/rhythm-match/app.js",
    "./games/rhythm-match/styles.css",
  ]) {
    assert.ok(swMod.PRECACHE_ASSETS.includes(asset), `sw.js must precache ${asset}`);
  }
  const rhythmCss = fs.readFileSync(path.join(WEB_POC_DIR, "games", "rhythm-match", "styles.css"), "utf8");
  assert.ok(rhythmCss.includes(".rhythm-board"), "rhythm-match/styles.css must define .rhythm-board");
  assert.ok(rhythmCss.includes(".rhythm-status-banner[hidden]"), "rhythm-match/styles.css must guard .rhythm-status-banner[hidden]");
  assert.strictEqual(
    swMod.PRECACHE_ASSETS.includes("./config.local.js"),
    false,
    "sw.js must NOT precache ./config.local.js"
  );
  assert.strictEqual(swMod.isLocalConfigPath("/web-poc/config.local.js"), true);
  assert.strictEqual(swMod.isLocalConfigPath("/web-poc/index.html"), false);
  const offlineCfgRes = swMod.createOfflineConfigLocalResponse();
  assert.strictEqual(offlineCfgRes.status, 200, "Offline config.local.js fallback must return HTTP 200");
  const contentType = offlineCfgRes.headers && typeof offlineCfgRes.headers.get === "function"
    ? offlineCfgRes.headers.get("Content-Type")
    : offlineCfgRes.headers["Content-Type"];
  assert.ok(String(contentType || "").includes("application/javascript"), "Offline config.local.js fallback must be application/javascript");

  const swSrc = fs.readFileSync(path.join(WEB_POC_DIR, "sw.js"), "utf8");
  assert.ok(swSrc.includes("createOfflineConfigLocalResponse()"), "sw.js fetch handler must return createOfflineConfigLocalResponse() on offline config.local.js failure");

  const hostSrc = fs.readFileSync(path.join(WEB_POC_DIR, "core", "shell", "host.js"), "utf8");
  const offlineCacheMod = require(path.join(WEB_POC_DIR, "core", "shell", "offline-cache.js"));
  const rhythmPluginSrc = fs.readFileSync(path.join(WEB_POC_DIR, "games", "rhythm-match", "app.js"), "utf8");
  assert.ok(hostSrc.includes("Apps4KidsVersion"), "core/shell/host.js must consume Apps4KidsVersion");
  assert.ok(offlineCacheMod.REQUIRED_SHELL_URLS.includes("./shared/lyria-realtime.js"), "core/shell/offline-cache.js must include ./shared/lyria-realtime.js in REQUIRED_SHELL_URLS");
  assert.ok(hostSrc.includes('plugin.inputMode === "mic_rhythm"') && rhythmPluginSrc.includes('inputMode: "mic_rhythm"'), "core/shell/host.js must route and bypass Vosk for mic_rhythm plugins");
  assert.ok(hostSrc.includes("hideAllGameBoards(null)"), "core/shell/host.js teardownSession must hide all game boards including #rhythmBoard");
});

// 8. Lyria RealTime 4-step single-key JSON WebSocket handshake and clean STOP teardown
test("8. LyriaRealtime sends exact 4-step single-key JSON handshake and clean STOP teardown", () => {
  const sent = [];
  let openedUrl = "";
  let wsInstance = null;
  class MockWebSocket {
    constructor(url) {
      openedUrl = url;
      this.readyState = 0;
      this.closed = false;
      wsInstance = this;
    }
    send(payload) {
      sent.push(JSON.parse(payload));
    }
    close(code, reason) {
      this.closed = true;
      this.closeCode = code;
      this.closeReason = reason;
      this.readyState = 3;
    }
  }

  let beatLockInfo = null;
  const session = LyriaRealtime.createLyriaSession({
    apiKey: "demo-key-99",
    bpm: 92,
    rng: () => 0.2,
    durationSec: 60,
    preRollChunks: 2,
    WebSocketCtor: MockWebSocket,
    setTimeoutFn: () => 42,
    clearTimeoutFn: () => {},
    onBeatLock: (info) => { beatLockInfo = info; },
  });

  assert.strictEqual(session.start(), true);
  assert.strictEqual(
    openedUrl,
    "wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1alpha.GenerativeService.BidiGenerateMusic?key=demo-key-99"
  );
  assert.strictEqual(sent.length, 0, "Must not send messages before ws.onopen");

  wsInstance.readyState = 1;
  wsInstance.onopen();
  assert.strictEqual(sent.length, 1, "Must send setup immediately on ws.onopen");
  assert.deepStrictEqual(Object.keys(sent[0]), ["setup"]);
  assert.strictEqual(sent[0].setup.model, "models/lyria-realtime-exp");

  // Must wait for setupComplete before sending prompts/config/PLAY
  wsInstance.onmessage({ data: JSON.stringify({ setupComplete: {} }) });
  assert.strictEqual(sent.length, 4, "Must send clientContent, musicGenerationConfig, and playbackControl after setupComplete");
  for (const msg of sent) {
    assert.strictEqual(Object.keys(msg).length, 1, "Every client message must have exactly 1 top-level key");
  }
  assert.deepStrictEqual(Object.keys(sent[1]), ["clientContent"]);
  assert.strictEqual(sent[1].clientContent.weightedPrompts[0].weight, 1.0);
  assert.deepStrictEqual(Object.keys(sent[2]), ["musicGenerationConfig"]);
  assert.strictEqual(sent[2].musicGenerationConfig.bpm, 92);
  assert.strictEqual(sent[2].musicGenerationConfig.temperature, 1.0);
  assert.deepStrictEqual(Object.keys(sent[3]), ["playbackControl"]);
  assert.strictEqual(sent[3].playbackControl, "PLAY");

  // Buffer 2 chunks before beat-lock fires
  const pcmBuf = Buffer.alloc(16);
  pcmBuf.writeInt16LE(16384, 0);
  pcmBuf.writeInt16LE(16384, 2);
  const b64 = pcmBuf.toString("base64");
  wsInstance.onmessage({ data: JSON.stringify({ serverContent: { audioChunks: [{ data: b64 }] } }) });
  assert.strictEqual(beatLockInfo, null, "Must buffer 2 chunks before triggering beat-lock");
  wsInstance.onmessage({ data: JSON.stringify({ serverContent: { audioChunks: [{ data: b64 }] } }) });
  assert.ok(beatLockInfo && Number.isFinite(beatLockInfo.phaseOffsetMs), "Must trigger onBeatLock after 2 pre-roll chunks");

  session.stop("round_complete");
  assert.strictEqual(sent.length, 5);
  assert.deepStrictEqual(Object.keys(sent[4]), ["playbackControl"]);
  assert.strictEqual(sent[4].playbackControl, "STOP");
  assert.strictEqual(wsInstance.closed, true);
  assert.strictEqual(wsInstance.closeCode, 1000);
});

// 9. decodePcm16StereoBase64 little-endian Int16 -> Float32 vectors
test("9. decodePcm16StereoBase64 accurately decodes little-endian Int16 stereo test vectors", () => {
  const buf = Buffer.alloc(12); // 3 stereo frames
  buf.writeInt16LE(0, 0);      buf.writeInt16LE(32767, 2);
  buf.writeInt16LE(-32768, 4); buf.writeInt16LE(16384, 6);
  buf.writeInt16LE(-16384, 8); buf.writeInt16LE(0, 10);

  const decoded = LyriaRealtime.decodePcm16StereoBase64(buf.toString("base64"));
  assert.strictEqual(decoded.frameCount, 3);
  assert.strictEqual(decoded.sampleRate, 48000);
  assert.strictEqual(decoded.left[0], 0);
  assert.ok(Math.abs(decoded.right[0] - 32767 / 32768) < 1e-6, "32767 must map to ~+0.99997");
  assert.strictEqual(decoded.left[1], -1, "-32768 must map to -1.0");
  assert.strictEqual(decoded.right[1], 0.5, "16384 must map to +0.5");
  assert.strictEqual(decoded.left[2], -0.5, "-16384 must map to -0.5");
  assert.strictEqual(decoded.right[2], 0);
});

// 10. estimateInitialPhaseOffsetMs recovers 230ms shift on 90 BPM impulse train within +/-20ms
test("10. estimateInitialPhaseOffsetMs recovers 230ms phase shift on 90 BPM impulse train within +/-20ms", () => {
  const sr = 48000;
  const bpm = 90;
  const beatIntervalMs = 60000 / bpm;
  const targetShiftMs = 230;
  const mono = new Float32Array(sr * 4);
  for (let tMs = targetShiftMs; tMs < 4000; tMs += beatIntervalMs) {
    const startIdx = Math.round((tMs / 1000) * sr);
    for (let k = 0; k < Math.round(0.015 * sr) && startIdx + k < mono.length; k++) {
      mono[startIdx + k] = 0.9 * Math.exp(-k / 200);
    }
  }
  const estimatedMs = LyriaRealtime.estimateInitialPhaseOffsetMs(mono, sr, bpm);
  assert.ok(
    estimatedMs >= 0 && estimatedMs < beatIntervalMs,
    `Estimated phase offset ${estimatedMs} must be in [0, ${beatIntervalMs})`
  );
  assert.ok(
    Math.abs(estimatedMs - targetShiftMs) <= 20,
    `Expected phase offset within +/-20ms of ${targetShiftMs}ms, got ${estimatedMs.toFixed(2)}ms`
  );
});

// 11. RhythmApp makes 0 WebSocket calls when no API key is configured, and handles pre-roll + error banner when configured
test("11. RhythmApp makes 0 WebSocket calls without API key, and handles Lyria pre-roll & error banner with API key", () => {
  let wsCalls = 0;
  let lastWs = null;
  class CountingWS {
    constructor(url) {
      wsCalls++;
      this.url = url;
      this.readyState = 0;
      lastWs = this;
    }
    send() {}
    close() { this.readyState = 3; }
  }

  // Case A: No API key -> 0 WebSocket calls & clear Settings prompt
  const noKeyStore = {
    getApiKey: () => "",
    hasApiKey: () => false,
    getMicSensitivity: () => 0.6,
  };
  const boardA = { innerHTML: "" };
  const ctrlA = RhythmApp.createController({
    engineMod: RhythmEngine,
    apiKeyStoreMod: noKeyStore,
    lyriaRealtimeMod: LyriaRealtime,
    micRhythmMod: null,
    crittersMod: Critters,
    boardEl: boardA,
    WebSocketCtor: CountingWS,
    requestAnimationFrameFn: () => 1,
    cancelAnimationFrameFn: () => {},
    setTimeoutFn: () => 1,
    clearTimeoutFn: () => {},
  });
  ctrlA.createEngineForSession([], { tier: 1, rhythmOptions: { bpm: 90, durationSec: 60 } });
  ctrlA.startRound(1000);
  assert.strictEqual(wsCalls, 0, "Unconfigured API key must make 0 WebSocket connections");
  assert.ok(
    boardA.innerHTML.includes("Add your Gemini API Key in Settings to stream live Lyria music"),
    "Unconfigured API key state must show Settings prompt"
  );
  ctrlA.unmount();

  // Case B: Configured API key -> pre-roll "Tuning up the band...", beat-lock, and error resilience
  const withKeyStore = {
    getApiKey: () => "live-key-abc",
    hasApiKey: () => true,
    getMicSensitivity: () => 0.6,
  };
  const boardB = { innerHTML: "" };
  const ctrlB = RhythmApp.createController({
    engineMod: RhythmEngine,
    apiKeyStoreMod: withKeyStore,
    lyriaRealtimeMod: LyriaRealtime,
    micRhythmMod: null,
    crittersMod: Critters,
    boardEl: boardB,
    WebSocketCtor: CountingWS,
    isOnlineFn: () => true,
    requestAnimationFrameFn: () => 1,
    cancelAnimationFrameFn: () => {},
    setTimeoutFn: () => 1,
    clearTimeoutFn: () => {},
  });
  ctrlB.createEngineForSession([], { tier: 1, rhythmOptions: { bpm: 90, durationSec: 60 } });
  ctrlB.startRound(2000);
  assert.strictEqual(wsCalls, 1, "Configured API key must open 1 Lyria WebSocket connection");
  assert.strictEqual(ctrlB.getState().status, "buffering");
  assert.ok(boardB.innerHTML.includes("Tuning up the band..."), "Pre-roll state must show 'Tuning up the band...'");

  // Trigger WebSocket error -> friendly inline banner + Retry button, 0 uncaught exceptions
  lastWs.onerror(new Error("network down"));
  assert.ok(
    boardB.innerHTML.includes("Could not connect to Lyria RealTime"),
    "WebSocket error must surface friendly inline error banner"
  );
  assert.ok(boardB.innerHTML.includes('id="rhythmRetryBtn"'), "Error banner must render Retry button");
  ctrlB.unmount();
});

// 7. serve-web-poc.js serves /web-poc/config.local.js with 200 OK even when gitignored file is absent
async function testServeConfigLocal() {
  const { server } = require(path.join(ROOT, "scripts", "serve-web-poc.js"));
  await new Promise((resolve, reject) => {
    const tmpServer = http.createServer(server.listeners("request")[0]);
    tmpServer.listen(0, "127.0.0.1", () => {
      const port = tmpServer.address().port;
      http.get(`http://127.0.0.1:${port}/web-poc/config.local.js`, (res) => {
        let body = "";
        res.on("data", (chunk) => { body += chunk; });
        res.on("end", () => {
          tmpServer.close(() => {
            try {
              assert.strictEqual(res.statusCode, 200, "GET /web-poc/config.local.js must return 200 OK");
              assert.ok(
                String(res.headers["content-type"] || "").includes("application/javascript"),
                "Content-Type must be application/javascript"
              );
              assert.ok(
                body.includes("APPS4KIDS_LOCAL_CONFIG"),
                "Response body must define window.APPS4KIDS_LOCAL_CONFIG"
              );
              passed++;
              console.log("PASS: 7. serve-web-poc.js serves /web-poc/config.local.js with HTTP 200 fallback");
              resolve();
            } catch (err) {
              reject(err);
            }
          });
        });
      }).on("error", (err) => {
        tmpServer.close(() => reject(err));
      });
    });
  });
}

testServeConfigLocal()
  .then(() => {
    console.log(`ALL ${passed} RHYTHM MATCH TESTS PASSED.`);
  })
  .catch((err) => {
    console.error("FAIL:", err);
    process.exit(1);
  });
