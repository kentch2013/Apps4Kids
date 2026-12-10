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
const RhythmSequencer = require(path.join(WEB_POC_DIR, "games", "rhythm-match", "sequencer.js"));
const RhythmEngine = require(path.join(WEB_POC_DIR, "games", "rhythm-match", "engine.js"));
const RhythmApp = require(path.join(WEB_POC_DIR, "games", "rhythm-match", "app.js"));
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
    "web-poc/games/rhythm-match/sequencer.js",
    "web-poc/games/rhythm-match/engine.js",
    "web-poc/games/rhythm-match/app.js",
    "web-poc/config.local.example.js",
  ];
  for (const rel of newFiles) {
    const src = fs.readFileSync(path.join(ROOT, rel), "utf8");
    assert.ok(!/https?:\/\//i.test(src), `${rel} must contain zero external URLs`);
    assert.ok(!/wss?:\/\//i.test(src), `${rel} must contain zero WebSocket URLs`);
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
  assert.ok(boardEl.innerHTML.includes('id="rhythmClapCue"'), "Must render #rhythmClapCue Beat-1 indicator");
  assert.ok(boardEl.innerHTML.includes("is-beat-one"), "Initial Beat-1 dot must have is-beat-one class");
  assert.ok(boardEl.innerHTML.includes("bunny_normal.webp"), "Must render shared bunny critter sprite");
  assert.ok(!/lyria|gemini api key/i.test(boardEl.innerHTML), "Board HTML must not reference retired Lyria or Gemini API key");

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
  assert.ok(html.includes('id="rhythmPreviewBtn"'), "index.html must include #rhythmPreviewBtn");
  assert.ok(html.includes('id="rhythmBoard"'), "index.html must include #rhythmBoard");
  assert.ok(html.includes(`SW ${expectedSwTag}`), `index.html #appVersionBadge must reflect SW ${expectedSwTag}`);
  assert.strictEqual(
    html.includes("generativelanguage.googleapis.com"),
    false,
    "index.html CSP must NOT include generativelanguage.googleapis.com (100% offline purity)"
  );
  assert.strictEqual(
    html.includes("lyria-realtime.js"),
    false,
    "index.html must NOT load retired lyria-realtime.js"
  );
  assert.strictEqual(
    html.includes("rhythmApiKeyInput"),
    false,
    "index.html must NOT render retired Gemini API key input"
  );
  assert.strictEqual(
    fs.existsSync(path.join(WEB_POC_DIR, "shared", "lyria-realtime.js")),
    false,
    "web-poc/shared/lyria-realtime.js must be removed"
  );
  const idxLocal = html.indexOf("./config.local.js");
  const idxStore = html.indexOf("./shared/api-key-store.js");
  const idxMic = html.indexOf("./shared/mic-rhythm.js");
  const idxSeq = html.indexOf("./games/rhythm-match/sequencer.js");
  const idxEng = html.indexOf("./games/rhythm-match/engine.js");
  const idxApp = html.indexOf("./games/rhythm-match/app.js");
  const idxHost = html.indexOf("./core/shell/host.js");
  assert.ok(
    idxLocal > 0 && idxStore > idxLocal && idxMic > idxStore && idxSeq > idxMic && idxEng > idxSeq && idxApp > idxEng && idxHost > idxApp,
    "index.html must load config.local.js -> api-key-store.js -> mic-rhythm.js -> rhythm-match/sequencer.js -> rhythm-match/engine.js -> rhythm-match/app.js -> core/shell/host.js"
  );

  assert.strictEqual(versionMod.SW_CACHE_NAME, swMod.CACHE_NAME);
  for (const asset of [
    "./shared/api-key-store.js",
    "./shared/mic-rhythm.js",
    "./games/rhythm-match/sequencer.js",
    "./games/rhythm-match/engine.js",
    "./games/rhythm-match/app.js",
    "./games/rhythm-match/styles.css",
  ]) {
    assert.ok(swMod.PRECACHE_ASSETS.includes(asset), `sw.js must precache ${asset}`);
  }
  assert.strictEqual(
    swMod.PRECACHE_ASSETS.includes("./shared/lyria-realtime.js"),
    false,
    "sw.js must NOT precache retired ./shared/lyria-realtime.js"
  );
  const rhythmCss = fs.readFileSync(path.join(WEB_POC_DIR, "games", "rhythm-match", "styles.css"), "utf8");
  assert.ok(rhythmCss.includes(".rhythm-board"), "rhythm-match/styles.css must define .rhythm-board");
  assert.ok(rhythmCss.includes(".rhythm-status-banner[hidden]"), "rhythm-match/styles.css must guard .rhythm-status-banner[hidden]");
  assert.ok(rhythmCss.includes(".rhythm-beat-dot.is-beat-one"), "rhythm-match/styles.css must style .rhythm-beat-dot.is-beat-one");
  assert.ok(rhythmCss.includes(".rhythm-clap-cue"), "rhythm-match/styles.css must style .rhythm-clap-cue");
  assert.ok(rhythmCss.includes(".rhythm-preview-btn"), "rhythm-match/styles.css must style .rhythm-preview-btn");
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
  assert.ok(offlineCacheMod.REQUIRED_SHELL_URLS.includes("./games/rhythm-match/sequencer.js"), "core/shell/offline-cache.js must include ./games/rhythm-match/sequencer.js in REQUIRED_SHELL_URLS");
  assert.strictEqual(offlineCacheMod.REQUIRED_SHELL_URLS.includes("./shared/lyria-realtime.js"), false, "core/shell/offline-cache.js must NOT include retired ./shared/lyria-realtime.js");
  assert.ok(hostSrc.includes('plugin.inputMode === "mic_rhythm"') && rhythmPluginSrc.includes('inputMode: "mic_rhythm"'), "core/shell/host.js must route and bypass Vosk for mic_rhythm plugins");
  assert.ok(hostSrc.includes("hideAllGameBoards(null)"), "core/shell/host.js teardownSession must hide all game boards including #rhythmBoard");
});

// 8. RhythmEngine dynamic setBpm clamps to [70, 120] and preserves phase continuity on mid-round shifts
test("8. RhythmEngine.setBpm clamps to [70, 120] and preserves beat phase across bar-boundary shifts", () => {
  const eng = RhythmEngine.createRhythmEngine({ tier: 1, bpm: 90, durationSec: 60 });
  eng.start();
  // At 90 BPM, 4 beats = 2666.67ms
  const bar1Ms = (60000 / 90) * 4;
  const before = eng.getBeatPhase(bar1Ms);
  assert.strictEqual(before.beatInBar, 1);

  assert.strictEqual(eng.setBpm(150, bar1Ms), 120, "setBpm must clamp high BPM to 120");
  assert.strictEqual(eng.setBpm(50, bar1Ms), 70, "setBpm must clamp low BPM to 70");
  assert.strictEqual(eng.setBpm(110, bar1Ms), 110, "setBpm must accept 110 BPM");

  const after = eng.getBeatPhase(bar1Ms);
  assert.strictEqual(after.beatInBar, 1, "Beat-1 phase must remain continuous right after setBpm");

  // 1 beat later at 110 BPM = +545.45ms -> should be Beat 2
  const nextBeatMs = bar1Ms + 60000 / 110;
  const p2 = eng.getBeatPhase(nextBeatMs);
  assert.strictEqual(p2.beatInBar, 2, "Next beat after 110 BPM shift must land on Beat 2");
});

// 9. RhythmApp integrates offline sequencer, Beat-1 visual cues, dynamic tempo shifts, and shared AudioContext
test("9. RhythmApp runs 100% offline with RhythmSequencer, Beat-1 clap cues, dynamic BPM shifts, and shared AudioContext", () => {
  let sharedClosed = false;
  let seqStartedOpts = null;
  let seqStopped = false;
  const fakeSharedCtx = {
    currentTime: 0,
    state: "running",
    destination: { id: "dest" },
    close() { sharedClosed = true; },
  };
  const fakeMasterGain = { id: "masterGain" };
  const fakeSequencerMod = {
    listGrooves: RhythmSequencer.listGrooves,
    getTempoTierForBpm: RhythmSequencer.getTempoTierForBpm,
    createSequencer() {
      return {
        start(opts) {
          seqStartedOpts = opts;
          if (opts.onBeat) {
            opts.onBeat({ beatIndex: 0, beatInBar: 1, barIndex: 0, isBeatOne: true, bpm: opts.bpm, tier: "steady", scheduledTimeSec: 0.04 });
          }
          return true;
        },
        setBpm() {},
        stop() { seqStopped = true; },
        getState() { return { running: !seqStopped, bpm: 90 }; },
      };
    },
  };

  const board = { innerHTML: "" };
  const ctrl = RhythmApp.createController({
    engineMod: RhythmEngine,
    sequencerMod: fakeSequencerMod,
    apiKeyStoreMod: ApiKeyStore,
    micRhythmMod: null,
    crittersMod: Critters,
    boardEl: board,
    getAudioContext: () => fakeSharedCtx,
    getAudioDestination: () => fakeMasterGain,
    requestAnimationFrameFn: () => 1,
    cancelAnimationFrameFn: () => {},
    setTimeoutFn: () => 1,
    clearTimeoutFn: () => {},
  });

  ctrl.createEngineForSession([], { tier: 1, rhythmOptions: { bpm: 90, tempoMode: "surprise", grooveId: "sunny-marimba", durationSec: 60 } });
  ctrl.startRound(1000);

  assert.ok(seqStartedOpts, "startRound() must start RhythmSequencer");
  assert.strictEqual(seqStartedOpts.audioCtx, fakeSharedCtx, "Sequencer must reuse shared AudioContext");
  assert.strictEqual(seqStartedOpts.destination, fakeMasterGain, "Sequencer must route through shared masterGain");
  assert.strictEqual(seqStartedOpts.tempoMode, "surprise");
  assert.ok(board.innerHTML.includes("is-beat-one"), "Beat 1 must apply is-beat-one class");
  assert.ok(board.innerHTML.includes("is-clap-cue"), "Beat 1 must apply is-clap-cue class");
  assert.ok(board.innerHTML.includes("CLAP!"), "Beat 1 must display CLAP! visual cue");
  assert.ok(board.innerHTML.includes("is-hop"), "Beat 1 must apply is-hop bunny animation class");

  // Simulate bar-boundary tempo shift to Fast (110 BPM)
  seqStartedOpts.onTempoChange({ fromBpm: 90, toBpm: 110, tier: "fast", label: "Fast", barIndex: 2, direction: "up" });
  assert.strictEqual(ctrl.getState().bpm, 110, "onTempoChange must update RhythmEngine BPM to 110");
  ctrl.renderBoard();
  assert.ok(board.innerHTML.includes("110 BPM"), "Tempo badge must reflect updated 110 BPM");
  assert.ok(board.innerHTML.includes("tier-fast"), "Tempo badge must apply tier-fast CSS class");

  ctrl.unmount();
  assert.strictEqual(seqStopped, true, "unmount() must stop sequencer");
  assert.strictEqual(sharedClosed, false, "unmount() must NOT close shared AudioContext");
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

// 10. MicRhythm disables echoCancellation, noiseSuppression, and autoGainControl on getUserMedia
async function testMicRhythmConstraints() {
  let capturedConstraints = null;
  const fakeStream = { getTracks() { return [{ stop() {} }]; } };
  const fakeCtx = {
    state: "running",
    sampleRate: 48000,
    createMediaStreamSource() { return { connect() {}, disconnect() {} }; },
    createAnalyser() { return { fftSize: 512, frequencyBinCount: 256, smoothingTimeConstant: 0.2, disconnect() {}, getByteFrequencyData() {} }; },
    close() {},
  };
  const prevNav = globalThis.navigator;
  const prevAudioCtx = globalThis.AudioContext;
  try {
    Object.defineProperty(globalThis, "navigator", {
      configurable: true,
      value: {
        mediaDevices: {
          async getUserMedia(constraints) {
            capturedConstraints = constraints;
            return fakeStream;
          },
        },
      },
    });
    globalThis.AudioContext = function () { return fakeCtx; };
    const listener = MicRhythm.createMicRhythmListener({ sensitivity: 0.6 });
    const res = await listener.start();
    assert.strictEqual(res.started, true, "MicRhythm listener must start with mock getUserMedia");
    assert.ok(capturedConstraints && capturedConstraints.audio, "getUserMedia must receive audio constraints");
    assert.strictEqual(capturedConstraints.audio.echoCancellation, false, "MicRhythm must disable echoCancellation");
    assert.strictEqual(capturedConstraints.audio.noiseSuppression, false, "MicRhythm must disable noiseSuppression");
    assert.strictEqual(capturedConstraints.audio.autoGainControl, false, "MicRhythm must disable autoGainControl");
    listener.stop();
    passed++;
    console.log("PASS: 10. MicRhythm disables echoCancellation, noiseSuppression, and autoGainControl");
  } finally {
    Object.defineProperty(globalThis, "navigator", { configurable: true, value: prevNav });
    globalThis.AudioContext = prevAudioCtx;
  }
}

// 11. Preview Groove toggle lifecycle on #rhythmSetupCard with zero getUserMedia calls
test("11. Preview Groove plays/stops cleanly on #rhythmSetupCard and auto-stops on game switch or Start Game with 0 getUserMedia calls", () => {
  assert.strictEqual(typeof RhythmApp.startPreviewGroove, "function", "RhythmApp must export startPreviewGroove");
  assert.strictEqual(typeof RhythmApp.stopPreviewGroove, "function", "RhythmApp must export stopPreviewGroove");
  assert.strictEqual(typeof RhythmApp.isPreviewPlaying, "function", "RhythmApp must export isPreviewPlaying");

  let getUserMediaCalls = 0;
  let seqStartCalls = 0;
  let seqStopCalls = 0;
  let lastGrooveId = null;
  let previewCtxClosed = false;

  const fakePreviewCtx = {
    currentTime: 0,
    state: "running",
    destination: { id: "preview-dest" },
    resume() { return Promise.resolve(); },
    close() { previewCtxClosed = true; },
  };
  const fakeSeqMod = {
    listGrooves: RhythmSequencer.listGrooves,
    getGroove: RhythmSequencer.getGroove,
    getTempoTierForBpm: RhythmSequencer.getTempoTierForBpm,
    createSequencer() {
      return {
        start(opts) {
          seqStartCalls++;
          lastGrooveId = opts.grooveId;
          return true;
        },
        stop() {
          seqStopCalls++;
        },
      };
    },
  };

  function makeMockEl(id) {
    const listeners = {};
    const attrs = {};
    const classes = new Set();
    return {
      id,
      hidden: false,
      textContent: "",
      innerHTML: "",
      value: "0.6",
      classList: {
        toggle(c, force) {
          if (force) classes.add(c);
          else classes.delete(c);
        },
        contains(c) { return classes.has(c); },
      },
      setAttribute(k, v) { attrs[k] = String(v); },
      getAttribute(k) { return attrs[k]; },
      addEventListener(ev, fn) {
        listeners[ev] = listeners[ev] || [];
        listeners[ev].push(fn);
      },
      click() {
        (listeners.click || []).forEach((fn) => fn.call(this));
      },
    };
  }

  const els = {
    rhythmSetupCard: makeMockEl("rhythmSetupCard"),
    rhythmTempoModeList: makeMockEl("rhythmTempoModeList"),
    rhythmGrooveList: makeMockEl("rhythmGrooveList"),
    rhythmPreviewBtn: makeMockEl("rhythmPreviewBtn"),
    rhythmPreviewStatus: makeMockEl("rhythmPreviewStatus"),
    rhythmSensitivityInput: makeMockEl("rhythmSensitivityInput"),
    rhythmSensitivityValue: makeMockEl("rhythmSensitivityValue"),
  };
  const mockDoc = { getElementById: (id) => els[id] || null };

  const prevNav = globalThis.navigator;
  try {
    Object.defineProperty(globalThis, "navigator", {
      configurable: true,
      value: {
        mediaDevices: {
          getUserMedia() {
            getUserMediaCalls++;
            return Promise.reject(new Error("Preview must never call getUserMedia"));
          },
        },
      },
    });

    const started = RhythmApp.startPreviewGroove({
      doc: mockDoc,
      audioCtx: fakePreviewCtx,
      sequencerMod: fakeSeqMod,
      grooveId: "bouncy-bunny",
    });
    assert.strictEqual(started, true, "startPreviewGroove must return true");
    assert.strictEqual(RhythmApp.isPreviewPlaying(), true);
    assert.strictEqual(seqStartCalls, 1);
    assert.strictEqual(lastGrooveId, "bouncy-bunny");
    assert.strictEqual(els.rhythmPreviewBtn.getAttribute("aria-pressed"), "true");
    assert.strictEqual(els.rhythmPreviewBtn.classList.contains("is-playing"), true);
    assert.strictEqual(getUserMediaCalls, 0, "Preview Groove must make 0 getUserMedia calls");

    // Switching away from Rhythm Match must auto-stop preview
    RhythmApp.plugin.renderSetupOptions(false, mockDoc);
    assert.strictEqual(RhythmApp.isPreviewPlaying(), false, "Switching games must auto-stop Preview Groove");
    assert.ok(seqStopCalls >= 1);
    assert.strictEqual(els.rhythmPreviewBtn.getAttribute("aria-pressed"), "false");

    // Start preview again, then start a real game session -> must auto-stop preview
    RhythmApp.startPreviewGroove({
      doc: mockDoc,
      audioCtx: fakePreviewCtx,
      sequencerMod: fakeSeqMod,
      grooveId: "parade-march",
    });
    assert.strictEqual(RhythmApp.isPreviewPlaying(), true);

    const ctrl = RhythmApp.createController({
      engineMod: RhythmEngine,
      sequencerMod: fakeSeqMod,
      apiKeyStoreMod: ApiKeyStore,
      micRhythmMod: null,
      crittersMod: Critters,
      boardEl: { innerHTML: "" },
      requestAnimationFrameFn: () => 1,
      cancelAnimationFrameFn: () => {},
      setTimeoutFn: () => 1,
      clearTimeoutFn: () => {},
    });
    ctrl.createEngineForSession([], { tier: 1, rhythmOptions: { bpm: 90, durationSec: 60 } });
    assert.strictEqual(RhythmApp.isPreviewPlaying(), false, "Starting a game session must auto-stop Preview Groove");
    assert.strictEqual(previewCtxClosed, false, "Caller-supplied audioCtx must not be closed by stopPreviewGroove");
    assert.strictEqual(getUserMediaCalls, 0, "Preview Groove lifecycle must make 0 getUserMedia calls");
    ctrl.unmount();
  } finally {
    RhythmApp.stopPreviewGroove(mockDoc);
    Object.defineProperty(globalThis, "navigator", { configurable: true, value: prevNav });
  }
});

// 12. Preview Groove and live startRound() asynchronously load and hot-swap the acoustic sample kit
async function testAcousticKitWiringInApp() {
  let loadCalls = 0;
  let hotSwapCalls = 0;
  const fakeKit = { kick: { _decodedKey: "kick" } };
  const fakeCtx = {
    currentTime: 0,
    state: "running",
    destination: { id: "dest" },
    resume() { return Promise.resolve(); },
    close() {},
  };
  const fakeSeqMod = {
    listGrooves: RhythmSequencer.listGrooves,
    getGroove: RhythmSequencer.getGroove,
    getTempoTierForBpm: RhythmSequencer.getTempoTierForBpm,
    loadSampleBank() {
      loadCalls++;
      return Promise.resolve({
        sampleBank: fakeKit,
        loadedCount: 14,
        fallbackCount: 0,
        totalCount: 14,
      });
    },
    createSequencer() {
      return {
        start() { return true; },
        stop() {},
        setSampleBank(bank) {
          if (bank === fakeKit) hotSwapCalls++;
        },
      };
    },
  };

  const mockDoc = { getElementById: () => null };
  const started = RhythmApp.startPreviewGroove({
    doc: mockDoc,
    audioCtx: fakeCtx,
    sequencerMod: fakeSeqMod,
    grooveId: "sunny-marimba",
  });
  assert.strictEqual(started, true, "startPreviewGroove must start immediately");
  await Promise.resolve();
  await Promise.resolve();
  assert.strictEqual(loadCalls, 1, "startPreviewGroove must invoke sequencerMod.loadSampleBank()");
  assert.strictEqual(hotSwapCalls, 1, "startPreviewGroove must hot-swap decoded kit via setSampleBank()");
  RhythmApp.stopPreviewGroove(mockDoc);

  const ctrl = RhythmApp.createController({
    engineMod: RhythmEngine,
    sequencerMod: fakeSeqMod,
    apiKeyStoreMod: ApiKeyStore,
    micRhythmMod: null,
    crittersMod: Critters,
    boardEl: { innerHTML: "" },
    getAudioContext: () => fakeCtx,
    getAudioDestination: () => fakeCtx.destination,
    requestAnimationFrameFn: () => 1,
    cancelAnimationFrameFn: () => {},
    setTimeoutFn: () => 1,
    clearTimeoutFn: () => {},
  });
  ctrl.createEngineForSession([], { tier: 1, rhythmOptions: { bpm: 90, durationSec: 60 } });
  ctrl.startRound();
  await Promise.resolve();
  await Promise.resolve();
  assert.strictEqual(loadCalls, 2, "startRound must invoke sequencerMod.loadSampleBank()");
  assert.strictEqual(hotSwapCalls, 2, "startRound must hot-swap decoded kit via setSampleBank()");
  ctrl.unmount();

  passed++;
  console.log("PASS: 12. Preview Groove and startRound() load and hot-swap acoustic rhythm-kit samples");
}

testServeConfigLocal()
  .then(() => testMicRhythmConstraints())
  .then(() => testAcousticKitWiringInApp())
  .then(() => {
    console.log(`ALL ${passed} RHYTHM MATCH TESTS PASSED.`);
  })
  .catch((err) => {
    console.error("FAIL:", err);
    process.exit(1);
  });
