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
  assert.ok(board.innerHTML.includes("CLAP!"), "Beat 1 must display CLAP! visual cue in default Clap mode");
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

// 13. Issue #125: startRound() isolates MicRhythm capture AudioContext, wires muted zero-gain sink, prefers non-Bluetooth mic, and updates .selected + aria-pressed on chips
async function testIssue125MicIsolationAndChipSelection() {
  // 13a. Non-Bluetooth mic auto-selection prefers built-in/USB over Bluetooth HFP
  assert.strictEqual(
    typeof MicRhythm.selectPreferredMicDevice,
    "function",
    "MicRhythm must export selectPreferredMicDevice"
  );
  assert.strictEqual(
    typeof MicRhythm.isBluetoothAudioDevice,
    "function",
    "MicRhythm must export isBluetoothAudioDevice"
  );
  assert.strictEqual(
    typeof MicRhythm.listAudioInputDevices,
    "function",
    "MicRhythm must export listAudioInputDevices"
  );

  const sampleDevices = [
    { kind: "audioinput", deviceId: "default", label: "Default - AirPods Hands-Free AG Audio" },
    { kind: "audioinput", deviceId: "bt-hfp-1", label: "Headset (AirPods Pro Hands-Free)" },
    { kind: "audioinput", deviceId: "usb-mic-1", label: "Microphone Array (Realtek High Definition Audio)" },
    { kind: "audiooutput", deviceId: "spk-1", label: "Speakers (Realtek)" },
  ];
  const picked = MicRhythm.selectPreferredMicDevice(sampleDevices);
  assert.ok(picked, "selectPreferredMicDevice must pick a non-Bluetooth mic when available");
  assert.strictEqual(
    picked.deviceId,
    "usb-mic-1",
    "selectPreferredMicDevice must prefer built-in/array/USB mic over Bluetooth Hands-Free headset"
  );
  assert.strictEqual(
    MicRhythm.isBluetoothAudioDevice(sampleDevices[1]),
    true,
    "isBluetoothAudioDevice must flag Hands-Free headset device"
  );
  assert.strictEqual(
    MicRhythm.isBluetoothAudioDevice(sampleDevices[2]),
    false,
    "isBluetoothAudioDevice must not flag built-in Microphone Array"
  );

  // 13b. MicRhythm creates its own AudioContext with a muted zero-gain sink and selects non-Bluetooth deviceId
  let createdMicContexts = 0;
  let capturedGUMConstraints = null;
  let muteSinkGainValue = null;
  let analyserConnectedToSink = false;
  let sinkConnectedToDest = false;
  let sinkDisconnected = false;
  let micCtxClosed = false;

  const fakeStream = { getTracks() { return [{ stop() {} }]; } };
  const fakeDest = { id: "mic-ctx-dest" };
  const prevNav = globalThis.navigator;
  const prevAudioCtx = globalThis.AudioContext;
  try {
    Object.defineProperty(globalThis, "navigator", {
      configurable: true,
      value: {
        mediaDevices: {
          async enumerateDevices() {
            return sampleDevices;
          },
          async getUserMedia(constraints) {
            capturedGUMConstraints = constraints;
            return fakeStream;
          },
        },
      },
    });
    globalThis.AudioContext = function () {
      createdMicContexts++;
      const sinkNode = {
        gain: {
          _val: 1,
          get value() { return this._val; },
          set value(v) { this._val = v; muteSinkGainValue = v; },
        },
        connect(target) {
          if (target === fakeDest) sinkConnectedToDest = true;
        },
        disconnect() {
          sinkDisconnected = true;
        },
      };
      return {
        state: "running",
        sampleRate: 48000,
        destination: fakeDest,
        createMediaStreamSource() {
          return { connect() {}, disconnect() {} };
        },
        createAnalyser() {
          return {
            fftSize: 512,
            frequencyBinCount: 256,
            smoothingTimeConstant: 0.2,
            connect(target) {
              if (target === sinkNode) analyserConnectedToSink = true;
            },
            disconnect() {},
            getByteFrequencyData() {},
          };
        },
        createGain() {
          return sinkNode;
        },
        close() {
          micCtxClosed = true;
        },
      };
    };

    const listener = MicRhythm.createMicRhythmListener({ sensitivity: 0.6 });
    const startRes = await listener.start({ preferNonBluetooth: true });
    assert.strictEqual(startRes.started, true, "MicRhythm must start with dedicated capture AudioContext");
    assert.strictEqual(createdMicContexts, 1, "MicRhythm must create its own dedicated AudioContext");
    assert.strictEqual(muteSinkGainValue, 0, "Muted capture sink must set gain.value === 0");
    assert.strictEqual(analyserConnectedToSink, true, "analyserNode must connect to muted zero-gain sink");
    assert.strictEqual(sinkConnectedToDest, true, "muted zero-gain sink must connect to capture AudioContext destination");
    assert.deepStrictEqual(
      capturedGUMConstraints.audio.deviceId,
      { ideal: "usb-mic-1" },
      "getUserMedia must prefer non-Bluetooth audioinput deviceId"
    );

    listener.stop();
    assert.strictEqual(sinkDisconnected, true, "stop() must disconnect muted zero-gain sink");
    assert.strictEqual(micCtxClosed, true, "stop() must close owned capture AudioContext");
  } finally {
    Object.defineProperty(globalThis, "navigator", { configurable: true, value: prevNav });
    globalThis.AudioContext = prevAudioCtx;
  }

  // 13c. startRound() does NOT pass the shared playback AudioContext into micListener.start()
  let micStartArg = "NOT_CALLED";
  const sharedPlaybackCtx = {
    currentTime: 0,
    state: "running",
    destination: { id: "shared-playback-dest" },
    resume() { return Promise.resolve(); },
    close() {},
  };
  const fakeSeqMod = {
    listGrooves: RhythmSequencer.listGrooves,
    getGroove: RhythmSequencer.getGroove,
    getTempoTierForBpm: RhythmSequencer.getTempoTierForBpm,
    createSequencer() {
      return { start() { return true; }, stop() {} };
    },
  };
  const fakeMicMod = {
    createMicRhythmListener() {
      return {
        start(opts) {
          micStartArg = opts;
          return Promise.resolve({ started: true });
        },
        stop() {},
        setSensitivity() {},
      };
    },
    async listAudioInputDevices() {
      return [];
    },
  };
  const board = { innerHTML: "" };
  const ctrl = RhythmApp.createController({
    engineMod: RhythmEngine,
    sequencerMod: fakeSeqMod,
    apiKeyStoreMod: ApiKeyStore,
    micRhythmMod: fakeMicMod,
    crittersMod: Critters,
    boardEl: board,
    getAudioContext: () => sharedPlaybackCtx,
    getAudioDestination: () => sharedPlaybackCtx.destination,
    requestAnimationFrameFn: () => 1,
    cancelAnimationFrameFn: () => {},
    setTimeoutFn: () => 1,
    clearTimeoutFn: () => {},
  });
  ctrl.createEngineForSession([], { tier: 1, rhythmOptions: { bpm: 90, durationSec: 60, inputMode: "mic" } });
  ctrl.startRound(1000);
  assert.notStrictEqual(micStartArg, "NOT_CALLED", "startRound() must call micListener.start() when inputMode is mic");
  assert.strictEqual(
    micStartArg && micStartArg.audioCtx,
    undefined,
    "startRound() must NOT pass shared playback AudioContext into micListener.start()"
  );
  assert.ok(
    board.innerHTML.includes('id="rhythmDrawerMicSelect"'),
    "Rhythm Match settings drawer must include #rhythmDrawerMicSelect Microphone selector"
  );
  assert.ok(
    board.innerHTML.includes('class="chip rhythm-mode-btn selected"') &&
      board.innerHTML.includes('aria-pressed="true"'),
    "Rhythm Match settings drawer Tempo Mode chips must apply .selected and aria-pressed"
  );
  ctrl.unmount();

  // 13d. #rhythmSetupCard Tempo Mode and Groove chips apply .selected and aria-pressed="true" on click
  function makeInteractiveContainer(id) {
    let html = "";
    let btns = [];
    const attrs = {};
    return {
      id,
      hidden: false,
      get innerHTML() { return html; },
      set innerHTML(val) {
        html = String(val);
        btns = [];
        const re = /<button([^>]*)>([\s\S]*?)<\/button>/g;
        let m;
        while ((m = re.exec(html)) !== null) {
          const attrStr = m[1];
          const bAttrs = {};
          const aRe = /([a-zA-Z0-9_-]+)="([^"]*)"/g;
          let am;
          while ((am = aRe.exec(attrStr)) !== null) {
            bAttrs[am[1]] = am[2];
          }
          const listeners = {};
          btns.push({
            getAttribute(k) { return bAttrs[k] || null; },
            addEventListener(ev, fn) {
              listeners[ev] = listeners[ev] || [];
              listeners[ev].push(fn);
            },
            click() {
              (listeners.click || []).forEach((fn) => fn.call(this));
            },
          });
        }
      },
      querySelectorAll() { return btns; },
      setAttribute(k, v) { attrs[k] = String(v); },
      getAttribute(k) { return attrs[k] || null; },
      classList: { toggle() {}, contains() { return false; } },
    };
  }

  const setupEls = {
    rhythmSetupCard: makeInteractiveContainer("rhythmSetupCard"),
    rhythmTempoModeList: makeInteractiveContainer("rhythmTempoModeList"),
    rhythmGrooveList: makeInteractiveContainer("rhythmGrooveList"),
    rhythmPreviewBtn: makeInteractiveContainer("rhythmPreviewBtn"),
    rhythmPreviewStatus: makeInteractiveContainer("rhythmPreviewStatus"),
    rhythmSensitivityInput: makeInteractiveContainer("rhythmSensitivityInput"),
    rhythmSensitivityValue: makeInteractiveContainer("rhythmSensitivityValue"),
  };
  const setupDoc = { getElementById: (id) => setupEls[id] || null };

  RhythmApp.renderRhythmSetupOptions(true, setupDoc);
  const modeBtnsBefore = setupEls.rhythmTempoModeList.querySelectorAll("[data-rhythm-mode]");
  const steadyBtn = modeBtnsBefore.find((b) => b.getAttribute("data-rhythm-mode") === "steady");
  assert.ok(steadyBtn, "Steady Tempo Mode chip must render on #rhythmSetupCard");
  steadyBtn.click();
  assert.ok(
    setupEls.rhythmTempoModeList.innerHTML.includes('class="chip selected" data-rhythm-mode="steady" aria-pressed="true"'),
    "Clicking Steady chip must apply .selected and aria-pressed='true'"
  );

  const grooveBtnsBefore = setupEls.rhythmGrooveList.querySelectorAll("[data-rhythm-groove]");
  const secondGroove = grooveBtnsBefore.find((b) => b.getAttribute("data-rhythm-groove") === "bouncy-bunny") || grooveBtnsBefore[0];
  assert.ok(secondGroove, "Groove chip must render on #rhythmSetupCard");
  const targetGrooveId = secondGroove.getAttribute("data-rhythm-groove");
  secondGroove.click();
  assert.ok(
    setupEls.rhythmGrooveList.innerHTML.includes(`class="chip selected" data-rhythm-groove="${targetGrooveId}" aria-pressed="true"`),
    "Clicking Groove chip must apply .selected and aria-pressed='true'"
  );

  passed++;
  console.log("PASS: 13. Issue #125 mic AudioContext isolation, muted sink, non-Bluetooth auto-selection, and .selected/aria-pressed chips");
}

// 14. Issue #127: Pre-start acoustic kit loading (zero mid-song swap) and post-grant Bluetooth HFP auto-escape
async function testIssue127PreStartKitLoadAndBtAutoEscape() {
  // 14a. startPreviewGroove() and startRound() await loadSampleBank() BEFORE scheduling Beat 1
  const fakeKit = { kick: { _decodedKey: "kick" }, marimbaC4: { _decodedKey: "marimbaC4" } };
  const fakeCtx = {
    currentTime: 0,
    state: "running",
    destination: { id: "dest-127" },
    resume() { return Promise.resolve(); },
    close() {},
  };

  let resolvePreviewLoad = null;
  let previewCreateOpts = null;
  let previewStartCalls = 0;
  let previewSetBankOrder = [];

  const deferredPreviewSeqMod = {
    listGrooves: RhythmSequencer.listGrooves,
    getGroove: RhythmSequencer.getGroove,
    getTempoTierForBpm: RhythmSequencer.getTempoTierForBpm,
    loadSampleBank() {
      return new Promise((resolve) => {
        resolvePreviewLoad = resolve;
      });
    },
    createSequencer(opts) {
      previewCreateOpts = opts;
      return {
        setSampleBank(bank) {
          if (bank === fakeKit) previewSetBankOrder.push("setSampleBank");
        },
        start() {
          previewStartCalls++;
          previewSetBankOrder.push("start");
          return true;
        },
        stop() {},
      };
    },
  };

  const mockDoc = { getElementById: () => null };
  const previewStarted = RhythmApp.startPreviewGroove({
    doc: mockDoc,
    audioCtx: fakeCtx,
    sequencerMod: deferredPreviewSeqMod,
    grooveId: "sunny-marimba",
  });
  assert.strictEqual(previewStarted, true, "startPreviewGroove must return true immediately");
  assert.strictEqual(
    previewStartCalls,
    0,
    "startPreviewGroove must NOT call sequencer.start() before loadSampleBank() resolves"
  );

  resolvePreviewLoad({ sampleBank: fakeKit, loadedCount: 14, fallbackCount: 0, totalCount: 14 });
  await Promise.resolve();
  await Promise.resolve();

  assert.strictEqual(previewStartCalls, 1, "startPreviewGroove must start sequencer once loadSampleBank() resolves");
  assert.strictEqual(
    previewCreateOpts && previewCreateOpts.sampleBank,
    fakeKit,
    "startPreviewGroove must pass loaded acoustic sampleBank into createSequencer()"
  );
  assert.strictEqual(
    previewSetBankOrder.indexOf("setSampleBank") < previewSetBankOrder.indexOf("start"),
    true,
    "Acoustic sampleBank must be installed before Beat 1 start()"
  );
  RhythmApp.stopPreviewGroove(mockDoc);

  // Same pre-start check for startRound()
  let resolveRoundLoad = null;
  let roundCreateOpts = null;
  let roundStartCalls = 0;
  let roundOrder = [];
  const deferredRoundSeqMod = {
    listGrooves: RhythmSequencer.listGrooves,
    getGroove: RhythmSequencer.getGroove,
    getTempoTierForBpm: RhythmSequencer.getTempoTierForBpm,
    loadSampleBank() {
      return new Promise((resolve) => {
        resolveRoundLoad = resolve;
      });
    },
    createSequencer(opts) {
      roundCreateOpts = opts;
      return {
        setSampleBank(bank) {
          if (bank === fakeKit) roundOrder.push("setSampleBank");
        },
        start() {
          roundStartCalls++;
          roundOrder.push("start");
          return true;
        },
        stop() {},
      };
    },
  };

  const ctrl = RhythmApp.createController({
    engineMod: RhythmEngine,
    sequencerMod: deferredRoundSeqMod,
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
  ctrl.startRound(1000);
  assert.strictEqual(
    roundStartCalls,
    0,
    "startRound() must NOT call sequencer.start() before loadSampleBank() resolves"
  );

  resolveRoundLoad({ sampleBank: fakeKit, loadedCount: 14, fallbackCount: 0, totalCount: 14 });
  await Promise.resolve();
  await Promise.resolve();

  assert.strictEqual(roundStartCalls, 1, "startRound() must start sequencer once loadSampleBank() resolves");
  assert.strictEqual(
    roundCreateOpts && roundCreateOpts.sampleBank,
    fakeKit,
    "startRound() must pass loaded acoustic sampleBank into createSequencer()"
  );
  assert.strictEqual(
    roundOrder.indexOf("setSampleBank") < roundOrder.indexOf("start"),
    true,
    "startRound() must install acoustic sampleBank before Beat 1 start()"
  );
  ctrl.unmount();

  // Fallback check: rejected loadSampleBank() still starts sequencer cleanly with procedural bank
  let fallbackStarts = 0;
  const rejectingSeqMod = {
    listGrooves: RhythmSequencer.listGrooves,
    getGroove: RhythmSequencer.getGroove,
    getTempoTierForBpm: RhythmSequencer.getTempoTierForBpm,
    loadSampleBank() {
      return Promise.reject(new Error("offline decode failure"));
    },
    createSequencer() {
      return {
        start() {
          fallbackStarts++;
          return true;
        },
        stop() {},
      };
    },
  };
  const fallbackCtrl = RhythmApp.createController({
    engineMod: RhythmEngine,
    sequencerMod: rejectingSeqMod,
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
  fallbackCtrl.createEngineForSession([], { tier: 1, rhythmOptions: { bpm: 90, durationSec: 60 } });
  fallbackCtrl.startRound(1000);
  await Promise.resolve();
  await Promise.resolve();
  assert.strictEqual(fallbackStarts, 1, "startRound() must fall back to procedural sequencer if loadSampleBank() rejects");
  fallbackCtrl.unmount();

  // 14b. Post-permission Bluetooth HFP auto-escape when enumerateDevices() labels are blank before first grant
  let enumCallCount = 0;
  const gumCalls = [];
  let btTrackStopped = false;
  let localTrackStopped = false;

  const btStream = {
    getAudioTracks() {
      return [{ label: "Headset (AirPods Pro Hands-Free AG Audio)", stop() { btTrackStopped = true; } }];
    },
    getTracks() {
      return [{ label: "Headset (AirPods Pro Hands-Free AG Audio)", stop() { btTrackStopped = true; } }];
    },
  };
  const localStream = {
    getAudioTracks() {
      return [{ label: "Microphone Array (Realtek High Definition Audio)", stop() { localTrackStopped = true; } }];
    },
    getTracks() {
      return [{ label: "Microphone Array (Realtek High Definition Audio)", stop() { localTrackStopped = true; } }];
    },
  };

  const prevNav = globalThis.navigator;
  const prevAudioCtx = globalThis.AudioContext;
  try {
    Object.defineProperty(globalThis, "navigator", {
      configurable: true,
      value: {
        mediaDevices: {
          async enumerateDevices() {
            enumCallCount++;
            if (enumCallCount === 1) {
              // Pre-permission: blank labels
              return [
                { kind: "audioinput", deviceId: "default", label: "" },
                { kind: "audioinput", deviceId: "bt-hfp-1", label: "" },
                { kind: "audioinput", deviceId: "usb-mic-1", label: "" },
              ];
            }
            // Post-permission: real labels populated
            return [
              { kind: "audioinput", deviceId: "default", label: "Default - AirPods Pro Hands-Free AG Audio" },
              { kind: "audioinput", deviceId: "bt-hfp-1", label: "Headset (AirPods Pro Hands-Free AG Audio)" },
              { kind: "audioinput", deviceId: "usb-mic-1", label: "Microphone Array (Realtek High Definition Audio)" },
            ];
          },
          async getUserMedia(constraints) {
            gumCalls.push(constraints);
            if (constraints && constraints.audio && constraints.audio.deviceId && constraints.audio.deviceId.ideal === "usb-mic-1") {
              return localStream;
            }
            return btStream;
          },
        },
      },
    });
    globalThis.AudioContext = function () {
      return {
        state: "running",
        sampleRate: 48000,
        destination: { id: "mic-dest" },
        createMediaStreamSource() { return { connect() {}, disconnect() {} }; },
        createAnalyser() {
          return {
            fftSize: 512,
            frequencyBinCount: 256,
            smoothingTimeConstant: 0.2,
            connect() {},
            disconnect() {},
            getByteFrequencyData() {},
          };
        },
        createGain() {
          return { gain: { value: 1 }, connect() {}, disconnect() {} };
        },
        close() {},
      };
    };

    const listener = MicRhythm.createMicRhythmListener({ sensitivity: 0.6 });
    const res = await listener.start({ preferNonBluetooth: true });
    assert.strictEqual(res.started, true, "Post-grant BT auto-escape must start cleanly");
    assert.strictEqual(btTrackStopped, true, "Initial Bluetooth HFP stream tracks must be stopped during auto-escape");
    assert.strictEqual(gumCalls.length, 2, "Must re-acquire non-Bluetooth mic after detecting Bluetooth HFP track post-grant");
    assert.deepStrictEqual(
      gumCalls[1].audio.deviceId,
      { ideal: "usb-mic-1" },
      "Re-acquired getUserMedia must target non-Bluetooth built-in/USB mic"
    );
    assert.strictEqual(res.deviceId, "usb-mic-1", "start() result must report escaped non-Bluetooth deviceId");

    listener.stop();
    assert.strictEqual(localTrackStopped, true, "stop() must release re-acquired non-Bluetooth stream");

    // Explicit deviceId selection must NOT be overridden by BT auto-escape
    gumCalls.length = 0;
    btTrackStopped = false;
    const explicitListener = MicRhythm.createMicRhythmListener({ sensitivity: 0.6 });
    const explicitRes = await explicitListener.start({ deviceId: "bt-hfp-1", preferNonBluetooth: true });
    assert.strictEqual(explicitRes.started, true);
    assert.strictEqual(gumCalls.length, 1, "Explicitly chosen deviceId must NOT trigger Bluetooth auto-escape");
    assert.strictEqual(btTrackStopped, false, "Explicitly chosen Bluetooth stream must remain active");
    explicitListener.stop();
  } finally {
    Object.defineProperty(globalThis, "navigator", { configurable: true, value: prevNav });
    globalThis.AudioContext = prevAudioCtx;
  }

  passed++;
  console.log("PASS: 14. Issue #127 pre-start acoustic kit loading and post-grant Bluetooth HFP auto-escape");
}

// 15. Issue #130: Opt-in #rhythmDrawerMetronomeToggle defaults to OFF and forwards live state to sequencer
async function testIssue130MetronomeDrawerToggle() {
  const fakeCtx = {
    currentTime: 0,
    state: "running",
    destination: { id: "dest-130" },
    resume() { return Promise.resolve(); },
    close() {},
  };

  let capturedStartOpts = null;
  const setMetronomeCalls = [];
  const mockSeqMod = {
    listGrooves: RhythmSequencer.listGrooves,
    getGroove: RhythmSequencer.getGroove,
    getTempoTierForBpm: RhythmSequencer.getTempoTierForBpm,
    createSequencer() {
      return {
        start(opts) {
          capturedStartOpts = opts;
          return true;
        },
        setMetronomeEnabled(val) {
          setMetronomeCalls.push(Boolean(val));
          return Boolean(val);
        },
        stop() {},
      };
    },
  };

  const listeners = {};
  const toggleBtn = {
    id: "rhythmDrawerMetronomeToggle",
    textContent: "Metronome Clicks: Off",
    attrs: { "aria-pressed": "false" },
    classes: new Set(["chip", "rhythm-metronome-toggle"]),
    setAttribute(k, v) { this.attrs[k] = String(v); },
    getAttribute(k) { return this.attrs[k]; },
    classList: {
      toggle(cls, force) {
        if (force) toggleBtn.classes.add(cls);
        else toggleBtn.classes.delete(cls);
      },
      contains(cls) { return toggleBtn.classes.has(cls); },
    },
    addEventListener(ev, fn) { listeners[ev] = fn; },
    click() { if (listeners.click) listeners.click.call(toggleBtn); },
  };

  const boardEl = {
    innerHTML: "",
    querySelector(sel) {
      if (sel === "#rhythmDrawerMetronomeToggle") return toggleBtn;
      return null;
    },
    querySelectorAll() { return []; },
  };

  const ctrl = RhythmApp.createController({
    engineMod: RhythmEngine,
    sequencerMod: mockSeqMod,
    apiKeyStoreMod: ApiKeyStore,
    micRhythmMod: null,
    crittersMod: Critters,
    boardEl: boardEl,
    getAudioContext: () => fakeCtx,
    getAudioDestination: () => fakeCtx.destination,
    requestAnimationFrameFn: () => 1,
    cancelAnimationFrameFn: () => {},
    setTimeoutFn: () => 1,
    clearTimeoutFn: () => {},
  });

  ctrl.createEngineForSession([], { tier: 1, rhythmOptions: { bpm: 90, durationSec: 60 } });
  ctrl.startRound(1000);

  assert.ok(
    boardEl.innerHTML.includes('id="rhythmDrawerMetronomeToggle"'),
    "Rhythm Match settings drawer must render #rhythmDrawerMetronomeToggle"
  );
  assert.ok(
    boardEl.innerHTML.includes('aria-pressed="false"'),
    "#rhythmDrawerMetronomeToggle must default to aria-pressed=\"false\""
  );
  assert.strictEqual(
    capturedStartOpts && capturedStartOpts.metronomeEnabled,
    false,
    "startRound() must pass metronomeEnabled: false by default"
  );

  // Click toggle -> ON
  toggleBtn.click();
  assert.strictEqual(toggleBtn.getAttribute("aria-pressed"), "true", "Clicking toggle must set aria-pressed=\"true\"");
  assert.strictEqual(toggleBtn.classList.contains("selected"), true, "Clicking toggle ON must apply .selected class");
  assert.ok(/On/i.test(toggleBtn.textContent), "Toggle label must show On state");
  assert.deepStrictEqual(setMetronomeCalls, [true], "Clicking toggle ON must call sequencer.setMetronomeEnabled(true)");

  // Click toggle again -> OFF
  toggleBtn.click();
  assert.strictEqual(toggleBtn.getAttribute("aria-pressed"), "false", "Second click must set aria-pressed=\"false\"");
  assert.strictEqual(toggleBtn.classList.contains("selected"), false, "Clicking toggle OFF must remove .selected class");
  assert.ok(/Off/i.test(toggleBtn.textContent), "Toggle label must show Off state");
  assert.deepStrictEqual(setMetronomeCalls, [true, false], "Second click must call sequencer.setMetronomeEnabled(false)");

  ctrl.unmount();
  passed++;
  console.log("PASS: 15. Issue #130 #rhythmDrawerMetronomeToggle defaults OFF and toggles live sequencer metronome");
}

// 16. Clap-first (Mic On) default, optional Tap/Spacebar scoring, 1-tap audio rescue, drawer toggle, setup chip order, and docs/RHYTHM_AUDIO_SETUP.md
async function testTapFirstPersistenceAndRescue() {
  // 16a. ApiKeyStore persistence, validation, and throw-safety for Rhythm Match preferences (Clap-first default)
  const store = createMemoryStorage();
  assert.strictEqual(ApiKeyStore.getRhythmInputMode(store), "mic", "Default inputMode must be 'mic' (Clap-first)");
  assert.strictEqual(ApiKeyStore.setRhythmInputMode("tap", store), "tap");
  assert.strictEqual(ApiKeyStore.getRhythmInputMode(store), "tap");
  assert.strictEqual(ApiKeyStore.setRhythmInputMode("invalid-mode", store), "mic", "Invalid inputMode must fall back to 'mic'");
  assert.strictEqual(ApiKeyStore.getRhythmInputMode(store), "mic");

  assert.strictEqual(ApiKeyStore.getRhythmMicDeviceId(store), "", "Default micDeviceId must be empty string");
  assert.strictEqual(ApiKeyStore.setRhythmMicDeviceId("  usb-mic-42  ", store), "usb-mic-42");
  assert.strictEqual(ApiKeyStore.getRhythmMicDeviceId(store), "usb-mic-42");
  assert.strictEqual(ApiKeyStore.setRhythmMicDeviceId("   ", store), "");
  assert.strictEqual(ApiKeyStore.getRhythmMicDeviceId(store), "");

  assert.strictEqual(ApiKeyStore.getRhythmGrooveId(store), "", "Default grooveId must be empty string");
  assert.strictEqual(ApiKeyStore.setRhythmGrooveId("  jazzy-walk  ", store), "jazzy-walk");
  assert.strictEqual(ApiKeyStore.getRhythmGrooveId(store), "jazzy-walk");
  assert.strictEqual(ApiKeyStore.setRhythmGrooveId("", store), "");
  assert.strictEqual(ApiKeyStore.getRhythmGrooveId(store), "");

  assert.strictEqual(ApiKeyStore.getRhythmTempoMode(store), "surprise", "Default tempoMode must be 'surprise'");
  assert.strictEqual(ApiKeyStore.setRhythmTempoMode("steady", store), "steady");
  assert.strictEqual(ApiKeyStore.getRhythmTempoMode(store), "steady");
  assert.strictEqual(ApiKeyStore.setRhythmTempoMode("bogus", store), "surprise", "Invalid tempoMode must fall back to 'surprise'");
  assert.strictEqual(ApiKeyStore.getRhythmTempoMode(store), "surprise");

  const throwingStore = {
    getItem() { throw new Error("blocked"); },
    setItem() { throw new Error("blocked"); },
    removeItem() { throw new Error("blocked"); },
  };
  assert.strictEqual(ApiKeyStore.getRhythmInputMode(throwingStore), "mic");
  assert.strictEqual(ApiKeyStore.setRhythmInputMode("tap", throwingStore), "tap");
  assert.strictEqual(ApiKeyStore.getRhythmMicDeviceId(throwingStore), "");
  assert.strictEqual(ApiKeyStore.setRhythmMicDeviceId("dev-1", throwingStore), "dev-1");
  assert.strictEqual(ApiKeyStore.getRhythmGrooveId(throwingStore), "");
  assert.strictEqual(ApiKeyStore.setRhythmGrooveId("sunny-marimba", throwingStore), "sunny-marimba");
  assert.strictEqual(ApiKeyStore.getRhythmTempoMode(throwingStore), "surprise");
  assert.strictEqual(ApiKeyStore.setRhythmTempoMode("steady", throwingStore), "steady");

  // 16b. Default inputMode === 'mic' starts MicRhythm immediately, shows #rhythmAudioRescueBtn, and displays Clap prompt
  let micStarts = 0;
  let micStops = 0;
  let ctxResumeCalls = 0;
  let seqStops = 0;
  let mockNow = 1000;

  const fakeCtx = {
    currentTime: 0,
    state: "suspended",
    destination: { id: "dest-clap-first" },
    resume() {
      ctxResumeCalls++;
      this.state = "running";
      return Promise.resolve();
    },
    close() {},
  };

  const mockSeqMod = {
    listGrooves: RhythmSequencer.listGrooves,
    getGroove: RhythmSequencer.getGroove,
    getTempoTierForBpm: RhythmSequencer.getTempoTierForBpm,
    createSequencer() {
      return {
        start() { return true; },
        setMetronomeEnabled() { return false; },
        stop() { seqStops++; },
      };
    },
  };

  const mockMicMod = {
    createMicRhythmListener() {
      return {
        start() {
          micStarts++;
          return Promise.resolve({ started: true });
        },
        stop() {
          micStops++;
        },
        setSensitivity() {},
      };
    },
    async listAudioInputDevices() { return []; },
  };

  const persistedStore = createMemoryStorage();
  const scopedStoreMod = {
    getMicSensitivity: () => ApiKeyStore.getMicSensitivity(persistedStore),
    setMicSensitivity: (v) => ApiKeyStore.setMicSensitivity(v, persistedStore),
    getRhythmInputMode: () => ApiKeyStore.getRhythmInputMode(persistedStore),
    setRhythmInputMode: (m) => ApiKeyStore.setRhythmInputMode(m, persistedStore),
    getRhythmMicDeviceId: () => ApiKeyStore.getRhythmMicDeviceId(persistedStore),
    setRhythmMicDeviceId: (id) => ApiKeyStore.setRhythmMicDeviceId(id, persistedStore),
    getRhythmGrooveId: () => ApiKeyStore.getRhythmGrooveId(persistedStore),
    setRhythmGrooveId: (id) => ApiKeyStore.setRhythmGrooveId(id, persistedStore),
    getRhythmTempoMode: () => ApiKeyStore.getRhythmTempoMode(persistedStore),
    setRhythmTempoMode: (m) => ApiKeyStore.setRhythmTempoMode(m, persistedStore),
  };

  function makeBtnMock(id, hiddenInit) {
    const listeners = {};
    const classes = new Set(["chip"]);
    const attrs = {};
    return {
      id,
      hidden: Boolean(hiddenInit),
      textContent: "",
      value: "",
      attrs,
      classes,
      setAttribute(k, v) { attrs[k] = String(v); },
      getAttribute(k) { return attrs[k]; },
      classList: {
        toggle(cls, force) {
          if (force) classes.add(cls);
          else classes.delete(cls);
        },
        contains(cls) { return classes.has(cls); },
      },
      addEventListener(ev, fn) { listeners[ev] = fn; },
      click() { if (listeners.click) listeners.click.call(this); },
      change(val) { this.value = val; if (listeners.change) listeners.change.call(this); },
    };
  }

  const tapBtn = makeBtnMock("rhythmTapBtn", false);
  const rescueBtn = makeBtnMock("rhythmAudioRescueBtn", false);
  const drawerInputToggle = makeBtnMock("rhythmDrawerInputToggle", false);
  const micSelect = makeBtnMock("rhythmDrawerMicSelect", false);
  const keyListeners = {};
  const fakeKeyTarget = {
    addEventListener(ev, fn) { keyListeners[ev] = fn; },
    removeEventListener(ev, fn) { if (keyListeners[ev] === fn) delete keyListeners[ev]; },
    dispatchKeydown(ev) { if (keyListeners.keydown) keyListeners.keydown(ev); },
  };

  const boardEl = {
    innerHTML: "",
    querySelector(sel) {
      if (sel === "#rhythmTapBtn") return tapBtn;
      if (sel === "#rhythmAudioRescueBtn") return rescueBtn;
      if (sel === "#rhythmDrawerInputToggle") return drawerInputToggle;
      if (sel === "#rhythmDrawerMicSelect") return micSelect;
      return null;
    },
    querySelectorAll() { return []; },
  };

  const ctrl = RhythmApp.createController({
    engineMod: RhythmEngine,
    sequencerMod: mockSeqMod,
    apiKeyStoreMod: scopedStoreMod,
    micRhythmMod: mockMicMod,
    crittersMod: Critters,
    boardEl,
    keyTarget: fakeKeyTarget,
    nowFn: () => mockNow,
    getAudioContext: () => fakeCtx,
    getAudioDestination: () => fakeCtx.destination,
    requestAnimationFrameFn: () => 1,
    cancelAnimationFrameFn: () => {},
    setTimeoutFn: () => 1,
    clearTimeoutFn: () => {},
  });

  ctrl.createEngineForSession([], { tier: 1, rhythmOptions: { bpm: 80, durationSec: 60 } });
  ctrl.startRound(1000);

  assert.strictEqual(micStarts, 1, "Default Clap mode must start MicRhythm immediately on startRound()");
  assert.ok(boardEl.innerHTML.includes('id="rhythmTapBtn"'), "Board must render #rhythmTapBtn");
  assert.ok(boardEl.innerHTML.includes('id="rhythmDrawerInputToggle"'), "Drawer must render #rhythmDrawerInputToggle");
  assert.ok(
    boardEl.innerHTML.includes('id="rhythmAudioRescueBtn"') && !boardEl.innerHTML.includes('id="rhythmAudioRescueBtn" type="button" class="rhythm-rescue-btn" hidden'),
    "#rhythmAudioRescueBtn must be visible in default Clap (Mic On) mode"
  );
  assert.ok(boardEl.innerHTML.includes("Tap or Clap on Beat 1!"), "Clap mode must show Clap/Tap button prompt text");

  // 16c. Clicking #rhythmAudioRescueBtn immediately stops mic, flips to 'tap', persists 'tap', hides rescue btn, and keeps song running
  const seqStopsBeforeRescue = seqStops;
  fakeCtx.state = "suspended";
  rescueBtn.click();
  assert.ok(micStops >= 1, "Clicking #rhythmAudioRescueBtn must immediately stop MicRhythm");
  assert.strictEqual(ApiKeyStore.getRhythmInputMode(persistedStore), "tap", "Audio rescue must persist 'tap' to storage");
  assert.strictEqual(rescueBtn.hidden, true, "Audio rescue must hide #rhythmAudioRescueBtn");
  assert.strictEqual(drawerInputToggle.getAttribute("aria-pressed"), "false");
  assert.strictEqual(seqStops, seqStopsBeforeRescue, "Audio rescue must keep the active sequencer running without restarting");
  assert.strictEqual(fakeCtx.state, "running", "Audio rescue must resume playback AudioContext if suspended");
  assert.strictEqual(ctrl.getState().status, "playing", "Active round must remain playing after audio rescue");

  // Click #rhythmTapBtn on Beat 1 (t=1000ms -> elapsed 0ms) -> scored!
  tapBtn.click();
  assert.strictEqual(ctrl.getState().hits, 1, "Clicking #rhythmTapBtn on Beat 1 must score a hit");

  // Rapid tap within 100ms (< 180ms cooldown) -> debounced!
  mockNow = 1100;
  tapBtn.click();
  assert.strictEqual(ctrl.getState().hits, 1, "Rapid tap within 180ms cooldown must be debounced");

  // Spacebar press on next beat (t=1750ms, 80 BPM -> 750ms/beat) -> scored!
  mockNow = 1750;
  let prevented = false;
  fakeKeyTarget.dispatchKeydown({
    code: "Space",
    key: " ",
    repeat: false,
    target: { tagName: "BODY" },
    preventDefault() { prevented = true; },
  });
  assert.strictEqual(prevented, true, "Spacebar during active round must call preventDefault()");
  assert.strictEqual(ctrl.getState().hits, 2, "Pressing Spacebar on beat must score a hit");

  // 16d. Persisted 'tap' mode is respected on a fresh session (0 additional micStarts)
  const micStartsBeforePersistedTap = micStarts;
  ctrl.unmount();
  assert.strictEqual(keyListeners.keydown, undefined, "unmount() must detach keydown listener");

  ctrl.createEngineForSession([], { tier: 1, rhythmOptions: { bpm: 80, durationSec: 60 } });
  ctrl.startRound(2000);
  assert.strictEqual(
    micStarts,
    micStartsBeforePersistedTap,
    "Persisted 'tap' mode in storage must trigger ZERO micListener.start() calls on relaunch"
  );
  assert.ok(boardEl.innerHTML.includes("Tap on Beat 1!"), "Persisted Tap mode must show Tap prompt text");

  // #rhythmDrawerInputToggle switches live back to 'mic', persists, shows #rhythmAudioRescueBtn, and starts MicRhythm
  drawerInputToggle.click();
  assert.strictEqual(micStarts, micStartsBeforePersistedTap + 1, "Toggling drawer input back to Clap (Mic On) must start MicRhythm");
  assert.strictEqual(ApiKeyStore.getRhythmInputMode(persistedStore), "mic", "Drawer toggle must persist 'mic' to storage");
  assert.strictEqual(rescueBtn.hidden, false, "#rhythmAudioRescueBtn must become visible in Mic mode");
  assert.strictEqual(drawerInputToggle.getAttribute("aria-pressed"), "true");

  // Preferred mic change persists to storage
  micSelect.change("usb-mic-99");
  assert.strictEqual(ApiKeyStore.getRhythmMicDeviceId(persistedStore), "usb-mic-99", "#rhythmDrawerMicSelect change must persist deviceId");

  ctrl.unmount();

  // 16e. Verify metronomeEnabled is NOT persisted (still resets to false on fresh controller)
  assert.strictEqual(persistedStore.getItem("apps4kids_rhythm_metronome"), null, "metronomeEnabled must not be persisted");

  // 16f. Verify renderRhythmSetupOptions renders 'Clap (Mic On)' first and 'Tap / Spacebar (Optional)' second
  const setupInputListEl = { innerHTML: "", querySelectorAll() { return []; } };
  const setupCardEl = { hidden: true };
  const fakeSetupDoc = {
    getElementById(id) {
      if (id === "rhythmSetupCard") return setupCardEl;
      if (id === "rhythmInputModeList") return setupInputListEl;
      return null;
    },
  };
  RhythmApp.renderRhythmSetupOptions(true, fakeSetupDoc);
  const idxMicChip = setupInputListEl.innerHTML.indexOf("Clap (Mic On)");
  const idxTapChip = setupInputListEl.innerHTML.indexOf("Tap / Spacebar (Optional)");
  assert.ok(idxMicChip >= 0 && idxTapChip > idxMicChip, "Setup chips must render 'Clap (Mic On)' first and 'Tap / Spacebar (Optional)' second");

  // 16g. Verify docs/RHYTHM_AUDIO_SETUP.md exists with Windows Realtek, mobile playtesting, and iOS AVAudioSession sections
  const setupDocPath = path.join(__dirname, "..", "docs", "RHYTHM_AUDIO_SETUP.md");
  assert.ok(fs.existsSync(setupDocPath), "docs/RHYTHM_AUDIO_SETUP.md must exist");
  const setupDocText = fs.readFileSync(setupDocPath, "utf8");
  assert.ok(setupDocText.includes("mmsys.cpl"), "docs/RHYTHM_AUDIO_SETUP.md must document Windows mmsys.cpl fix");
  assert.ok(setupDocText.includes("stage:live"), "docs/RHYTHM_AUDIO_SETUP.md must document mobile playtesting via npm run stage:live");
  assert.ok(setupDocText.includes("AVAudioSession"), "docs/RHYTHM_AUDIO_SETUP.md must document future iOS AVAudioSession contract");

  passed++;
  console.log("PASS: 16. Clap-first default, optional Tap/Spacebar scoring, 1-tap audio rescue, persisted Tap respect, setup chip order, and audio setup docs");
}

// 17. Issue #135: Pending getUserMedia() abort guard, one-shot rescue relaunch flag, reloadPage trigger, and host.js auto-relaunch
async function testIssue135PendingGumAbortAndReloadRescue() {
  // 17a. MicRhythm.stop() called while getUserMedia() is still pending must immediately stop late-resolving tracks
  const prevNavDesc = Object.getOwnPropertyDescriptor(globalThis, "navigator");
  const prevAC = globalThis.AudioContext;
  let resolveDeferredGum = null;
  let trackStoppedCount = 0;
  let audioCtxCreatedCount = 0;
  let onErrorCount = 0;

  try {
    Object.defineProperty(globalThis, "navigator", {
      value: {
        mediaDevices: {
          enumerateDevices: async () => [],
          getUserMedia: () =>
            new Promise((resolve) => {
              resolveDeferredGum = resolve;
            }),
        },
      },
      configurable: true,
      writable: true,
    });
    globalThis.AudioContext = function MockCaptureAudioContext() {
      audioCtxCreatedCount += 1;
      this.state = "running";
      this.sampleRate = 48000;
      this.destination = {};
      this.resume = async () => {};
      this.close = () => {};
      this.createMediaStreamSource = () => ({ connect() {}, disconnect() {} });
      this.createAnalyser = () => ({
        fftSize: 512,
        smoothingTimeConstant: 0.2,
        frequencyBinCount: 256,
        connect() {},
        disconnect() {},
        getByteFrequencyData() {},
      });
      this.createGain = () => ({ gain: { value: 1 }, connect() {}, disconnect() {} });
    };

    const listener = MicRhythm.createMicRhythmListener({
      onError: () => {
        onErrorCount += 1;
      },
    });

    const startPromise = listener.start({ preferNonBluetooth: true });
    // Yield microtasks so start() reaches the pending getUserMedia() await
    await Promise.resolve();
    await Promise.resolve();
    assert.strictEqual(typeof resolveDeferredGum, "function", "getUserMedia() must have been invoked and remain pending");

    // Stop while getUserMedia() is still pending
    listener.stop();

    // Now resolve the deferred getUserMedia() with a live mock track
    resolveDeferredGum({
      getTracks() {
        return [
          {
            label: "Microphone (Realtek(R) Audio)",
            stop() {
              trackStoppedCount += 1;
            },
          },
        ];
      },
      getAudioTracks() {
        return this.getTracks();
      },
    });

    const startRes = await startPromise;
    assert.strictEqual(startRes.started, false, "Aborted pending start() must resolve with started: false");
    assert.strictEqual(startRes.reason, "aborted", "Aborted pending start() must report reason: 'aborted'");
    assert.strictEqual(trackStoppedCount, 1, "Late-resolving MediaStream tracks must be stopped immediately");
    assert.strictEqual(audioCtxCreatedCount, 0, "Aborted start() must not allocate a capture AudioContext");
    assert.strictEqual(onErrorCount, 0, "Aborted start() must not invoke onError");
    assert.strictEqual(listener.isActive(), false, "MicRhythm must remain inactive after pending abort");
  } finally {
    if (prevNavDesc) {
      Object.defineProperty(globalThis, "navigator", prevNavDesc);
    } else {
      delete globalThis.navigator;
    }
    globalThis.AudioContext = prevAC;
  }

  // 17b. ApiKeyStore one-shot rescue relaunch flag (normal + throwing storage)
  assert.strictEqual(
    typeof ApiKeyStore.setRhythmRescueRelaunch,
    "function",
    "ApiKeyStore must export setRhythmRescueRelaunch"
  );
  assert.strictEqual(
    typeof ApiKeyStore.consumeRhythmRescueRelaunch,
    "function",
    "ApiKeyStore must export consumeRhythmRescueRelaunch"
  );
  const memSession = createMemoryStorage();
  assert.strictEqual(ApiKeyStore.consumeRhythmRescueRelaunch(memSession), false, "Default relaunch flag must be false");
  assert.strictEqual(ApiKeyStore.setRhythmRescueRelaunch(true, memSession), true);
  assert.strictEqual(ApiKeyStore.consumeRhythmRescueRelaunch(memSession), true, "First consume must return true");
  assert.strictEqual(ApiKeyStore.consumeRhythmRescueRelaunch(memSession), false, "Second consume must return false (strictly one-shot)");

  const throwingSession = {
    getItem() { throw new Error("blocked"); },
    setItem() { throw new Error("blocked"); },
    removeItem() { throw new Error("blocked"); },
  };
  assert.strictEqual(ApiKeyStore.setRhythmRescueRelaunch(true, throwingSession), true);
  assert.strictEqual(ApiKeyStore.consumeRhythmRescueRelaunch(throwingSession), false);

  // 17c. Clicking #rhythmAudioRescueBtn sets one-shot relaunch flag, persists 'tap', stops mic, and calls reloadPage(); drawer toggle does NOT reload
  const persistedStore = createMemoryStorage();
  const sessionStore = createMemoryStorage();
  const scopedStoreMod = {
    getMicSensitivity: () => ApiKeyStore.getMicSensitivity(persistedStore),
    setMicSensitivity: (v) => ApiKeyStore.setMicSensitivity(v, persistedStore),
    getRhythmInputMode: () => ApiKeyStore.getRhythmInputMode(persistedStore),
    setRhythmInputMode: (m) => ApiKeyStore.setRhythmInputMode(m, persistedStore),
    getRhythmMicDeviceId: () => ApiKeyStore.getRhythmMicDeviceId(persistedStore),
    setRhythmMicDeviceId: (id) => ApiKeyStore.setRhythmMicDeviceId(id, persistedStore),
    getRhythmGrooveId: () => ApiKeyStore.getRhythmGrooveId(persistedStore),
    setRhythmGrooveId: (id) => ApiKeyStore.setRhythmGrooveId(id, persistedStore),
    getRhythmTempoMode: () => ApiKeyStore.getRhythmTempoMode(persistedStore),
    setRhythmTempoMode: (m) => ApiKeyStore.setRhythmTempoMode(m, persistedStore),
    setRhythmRescueRelaunch: (flag) => ApiKeyStore.setRhythmRescueRelaunch(flag, sessionStore),
    consumeRhythmRescueRelaunch: () => ApiKeyStore.consumeRhythmRescueRelaunch(sessionStore),
  };

  let micStops = 0;
  let reloadCalls = 0;
  const mockMicMod = {
    createMicRhythmListener() {
      return {
        start: async () => ({ started: true }),
        stop: () => { micStops += 1; },
        setSensitivity: () => 0.6,
        isActive: () => true,
      };
    },
    listAudioInputDevices: async () => [],
  };
  const mockSeqMod = {
    GROOVES: RhythmSequencer.GROOVES,
    TEMPO_TIERS: RhythmSequencer.TEMPO_TIERS,
    getGrooveList: RhythmSequencer.getGrooveList,
    createSequencer: () => ({ start() {}, stop() {}, setSampleBank() {}, setMetronomeEnabled() {} }),
  };
  const fakeCtx = {
    state: "running",
    destination: {},
    resume() { this.state = "running"; return Promise.resolve(); },
  };
  function makeMockEl(id, hidden) {
    const listeners = {};
    const attrs = {};
    return {
      id,
      hidden: Boolean(hidden),
      textContent: "",
      setAttribute(k, v) { attrs[k] = String(v); },
      getAttribute(k) { return attrs[k]; },
      classList: { toggle() {} },
      addEventListener(ev, fn) { listeners[ev] = fn; },
      click() { if (listeners.click) listeners.click.call(this); },
    };
  }
  const rescueBtn = makeMockEl("rhythmAudioRescueBtn", false);
  const drawerInputToggle = makeMockEl("rhythmDrawerInputToggle", false);
  const tapBtn = makeMockEl("rhythmTapBtn", false);
  const boardEl = {
    innerHTML: "",
    querySelector(sel) {
      if (sel === "#rhythmAudioRescueBtn") return rescueBtn;
      if (sel === "#rhythmDrawerInputToggle") return drawerInputToggle;
      if (sel === "#rhythmTapBtn") return tapBtn;
      return null;
    },
    querySelectorAll() { return []; },
  };

  const ctrl = RhythmApp.createController({
    engineMod: RhythmEngine,
    sequencerMod: mockSeqMod,
    apiKeyStoreMod: scopedStoreMod,
    micRhythmMod: mockMicMod,
    crittersMod: Critters,
    boardEl,
    reloadPage: () => { reloadCalls += 1; },
    getAudioContext: () => fakeCtx,
    getAudioDestination: () => fakeCtx.destination,
    requestAnimationFrameFn: () => 1,
    cancelAnimationFrameFn: () => {},
    setTimeoutFn: () => 1,
    clearTimeoutFn: () => {},
  });

  ctrl.createEngineForSession([], { tier: 1, rhythmOptions: { bpm: 90, durationSec: 60, inputMode: "mic" } });
  ctrl.startRound(1000);

  // Drawer toggle Mic -> Tap (non-rescue) must NOT trigger reloadPage()
  drawerInputToggle.click();
  assert.strictEqual(reloadCalls, 0, "Non-rescue #rhythmDrawerInputToggle must not call reloadPage()");
  // Toggle back to Mic, then trigger 1-tap Audio Rescue
  drawerInputToggle.click();
  rescueBtn.click();
  assert.ok(micStops >= 2, "1-tap rescue must stop MicRhythm");
  assert.strictEqual(ApiKeyStore.getRhythmInputMode(persistedStore), "tap", "1-tap rescue must persist 'tap'");
  assert.strictEqual(reloadCalls, 1, "1-tap #rhythmAudioRescueBtn must invoke reloadPage() once");
  assert.strictEqual(
    ApiKeyStore.consumeRhythmRescueRelaunch(sessionStore),
    true,
    "1-tap #rhythmAudioRescueBtn must arm one-shot rescue relaunch flag"
  );
  ctrl.unmount();

  // 17d. Static contract check: host.js consumes one-shot rescue relaunch flag and auto-relaunches Rhythm Match
  const hostSrc = fs.readFileSync(path.join(__dirname, "..", "web-poc", "core", "shell", "host.js"), "utf8");
  assert.ok(
    hostSrc.includes("consumeRhythmRescueRelaunch") && hostSrc.includes('selectedGameId = "rhythm-match"'),
    "web-poc/core/shell/host.js must consume consumeRhythmRescueRelaunch() and auto-relaunch rhythm-match"
  );

  passed++;
  console.log("PASS: 17. Issue #135 pending getUserMedia() abort guard, one-shot relaunch flag, reloadPage rescue, and host auto-relaunch");
}

// 18. Issue #139: voiceIsolation: false (+ fallback), guarded iOS navigator.audioSession, Settings-drawer Audio Help, and OEM AI NR docs
async function testIssue139CrossDeviceAudioHardeningAndHelp() {
  const prevNavDesc = Object.getOwnPropertyDescriptor(globalThis, "navigator");
  const prevAC = globalThis.AudioContext;

  const fakeStream = { getTracks() { return [{ stop() {} }]; } };
  const fakeCtx = {
    state: "running",
    sampleRate: 48000,
    destination: { id: "dest" },
    createMediaStreamSource() { return { connect() {}, disconnect() {} }; },
    createAnalyser() { return { fftSize: 512, frequencyBinCount: 256, smoothingTimeConstant: 0.2, connect() {}, disconnect() {}, getByteFrequencyData() {} }; },
    createGain() { return { gain: { value: 1 }, connect() {}, disconnect() {} }; },
    close() {},
  };

  try {
    // 18a. MicRhythm.start() requests voiceIsolation: false alongside EC/NS/AGC: false and toggles navigator.audioSession cleanly
    const capturedConstraints = [];
    const sessionTransitions = [];
    let currentSessionType = "auto";
    Object.defineProperty(globalThis, "navigator", {
      configurable: true,
      value: {
        audioSession: {
          get type() { return currentSessionType; },
          set type(val) {
            currentSessionType = val;
            sessionTransitions.push(val);
          },
        },
        mediaDevices: {
          async getUserMedia(constraints) {
            capturedConstraints.push(constraints);
            return fakeStream;
          },
        },
      },
    });
    globalThis.AudioContext = function () { return fakeCtx; };

    const listener1 = MicRhythm.createMicRhythmListener({ sensitivity: 0.6 });
    const res1 = await listener1.start();
    assert.strictEqual(res1.started, true, "MicRhythm.start() must succeed with voiceIsolation: false and audioSession");
    assert.strictEqual(capturedConstraints.length, 1);
    assert.strictEqual(capturedConstraints[0].audio.echoCancellation, false);
    assert.strictEqual(capturedConstraints[0].audio.noiseSuppression, false);
    assert.strictEqual(capturedConstraints[0].audio.autoGainControl, false);
    assert.strictEqual(capturedConstraints[0].audio.voiceIsolation, false, "MicRhythm must request voiceIsolation: false");
    assert.deepStrictEqual(sessionTransitions, ["play-and-record"], "MicRhythm.start() must set navigator.audioSession.type = 'play-and-record'");

    listener1.stop();
    assert.deepStrictEqual(
      sessionTransitions,
      ["play-and-record", "playback", "auto"],
      "MicRhythm.stop() must transition navigator.audioSession.type through 'playback' -> 'auto'"
    );

    // 18b. Graceful fallback when browser rejects voiceIsolation with OverconstrainedError AND throw-safe audioSession setter
    const fallbackCalls = [];
    Object.defineProperty(globalThis, "navigator", {
      configurable: true,
      value: {
        audioSession: {
          get type() { return "auto"; },
          set type(_val) { throw new Error("read-only audioSession mock"); },
        },
        mediaDevices: {
          async getUserMedia(constraints) {
            fallbackCalls.push(constraints);
            if (constraints && constraints.audio && Object.prototype.hasOwnProperty.call(constraints.audio, "voiceIsolation")) {
              const err = new Error("Unsupported constraint voiceIsolation");
              err.name = "OverconstrainedError";
              throw err;
            }
            return fakeStream;
          },
        },
      },
    });

    const listener2 = MicRhythm.createMicRhythmListener({ sensitivity: 0.6 });
    const res2 = await listener2.start();
    assert.strictEqual(res2.started, true, "MicRhythm.start() must fall back cleanly when voiceIsolation throws OverconstrainedError");
    assert.strictEqual(fallbackCalls.length, 2, "Must retry once without voiceIsolation");
    assert.strictEqual(fallbackCalls[1].audio.echoCancellation, false);
    assert.strictEqual(fallbackCalls[1].audio.noiseSuppression, false);
    assert.strictEqual(fallbackCalls[1].audio.autoGainControl, false);
    assert.strictEqual(Object.prototype.hasOwnProperty.call(fallbackCalls[1].audio, "voiceIsolation"), false, "Fallback constraints must omit voiceIsolation");
    listener2.stop();
  } finally {
    if (prevNavDesc) {
      Object.defineProperty(globalThis, "navigator", prevNavDesc);
    } else {
      delete globalThis.navigator;
    }
    globalThis.AudioContext = prevAC;
  }

  // 18c. Settings-drawer Audio Help disclosure renders collapsed by default, toggles cleanly, and has zero inline styles
  function makeHelpMockEl(initialAttrs) {
    const attrs = Object.assign({}, initialAttrs || {});
    const classes = new Set();
    const listeners = {};
    return {
      hidden: Boolean(attrs.hidden),
      textContent: "",
      classList: {
        add(c) { classes.add(c); },
        remove(c) { classes.delete(c); },
        toggle(c, force) {
          if (typeof force === "boolean") {
            if (force) classes.add(c); else classes.delete(c);
            return force;
          }
          if (classes.has(c)) { classes.delete(c); return false; }
          classes.add(c);
          return true;
        },
        contains(c) { return classes.has(c); },
      },
      setAttribute(k, v) { attrs[k] = String(v); },
      getAttribute(k) { return Object.prototype.hasOwnProperty.call(attrs, k) ? attrs[k] : null; },
      addEventListener(ev, fn) { listeners[ev] = fn; },
      click() { if (listeners.click) listeners.click(); },
    };
  }

  const settingsBtn = makeHelpMockEl({ "aria-expanded": "false" });
  const drawerEl = makeHelpMockEl({ hidden: true });
  const audioHelpToggle = makeHelpMockEl({ "aria-expanded": "false" });
  const audioHelpPanel = makeHelpMockEl({ hidden: true });

  const boardEl = {
    innerHTML: "",
    querySelector(sel) {
      if (sel === "#rhythmSettingsBtn") return settingsBtn;
      if (sel === "#rhythmSettingsDrawer") return drawerEl;
      if (sel === "#rhythmDrawerAudioHelpToggle") return audioHelpToggle;
      if (sel === "#rhythmDrawerAudioHelpPanel") return audioHelpPanel;
      return null;
    },
    querySelectorAll() { return []; },
  };

  const mockSeqMod = {
    listGrooves: RhythmSequencer.listGrooves,
    getGroove: RhythmSequencer.getGroove,
    getTempoTierForBpm: RhythmSequencer.getTempoTierForBpm,
    createSequencer() {
      return {
        start() {},
        stop() {},
        setBpm() {},
        setGroove() {},
        setMetronomeEnabled() {},
        setSampleBank() {},
        getCurrentBeatInfo() { return { beatInBar: 1, beatIndex: 0 }; },
      };
    },
  };

  const ctrl = RhythmApp.createController({
    engineMod: RhythmEngine,
    sequencerMod: mockSeqMod,
    apiKeyStoreMod: ApiKeyStore,
    micRhythmMod: null,
    crittersMod: Critters,
    boardEl,
    getAudioContext: () => fakeCtx,
    getAudioDestination: () => fakeCtx.destination,
    requestAnimationFrameFn: () => 1,
    cancelAnimationFrameFn: () => {},
    setTimeoutFn: () => 1,
    clearTimeoutFn: () => {},
  });

  ctrl.createEngineForSession([], { tier: 1, rhythmOptions: { bpm: 90, durationSec: 60, inputMode: "tap" } });
  ctrl.startRound(1000);

  assert.ok(boardEl.innerHTML.includes('id="rhythmDrawerAudioHelpToggle"'), "Settings drawer must render #rhythmDrawerAudioHelpToggle");
  assert.ok(boardEl.innerHTML.includes('id="rhythmDrawerAudioHelpPanel"'), "Settings drawer must render #rhythmDrawerAudioHelpPanel");
  assert.ok(boardEl.innerHTML.includes("No music or claps missed?"), "Audio Help toggle must display parent-friendly prompt");
  assert.ok(boardEl.innerHTML.includes("Acer Purified Voice Console"), "Audio Help panel must mention Acer Purified Voice Console");
  assert.ok(boardEl.innerHTML.includes("Mic Mode"), "Audio Help panel must mention iOS/macOS Control Center Mic Mode");
  assert.ok(boardEl.innerHTML.includes("Tap / Spacebar"), "Audio Help panel must mention Tap / Spacebar backup");
  assert.strictEqual(boardEl.innerHTML.includes("style="), false, "Rhythm Match board HTML must contain zero inline style= attributes");
  assert.strictEqual(audioHelpPanel.hidden, true, "Audio Help panel must start collapsed/hidden");
  assert.strictEqual(audioHelpToggle.getAttribute("aria-expanded"), "false");

  // Open drawer, expand Audio Help, collapse Audio Help, and verify closing drawer resets Audio Help
  settingsBtn.click();
  assert.strictEqual(drawerEl.hidden, false);
  audioHelpToggle.click();
  assert.strictEqual(audioHelpPanel.hidden, false, "Clicking #rhythmDrawerAudioHelpToggle must expand Audio Help panel");
  assert.strictEqual(audioHelpToggle.getAttribute("aria-expanded"), "true");
  settingsBtn.click();
  assert.strictEqual(drawerEl.hidden, true, "Closing settings drawer must hide drawer");
  assert.strictEqual(audioHelpPanel.hidden, true, "Closing settings drawer must collapse Audio Help panel");
  assert.strictEqual(audioHelpToggle.getAttribute("aria-expanded"), "false");
  ctrl.unmount();

  // 18d. Verify docs/RHYTHM_AUDIO_SETUP.md promotes OEM AI Noise Reduction ahead of mmsys.cpl and documents iOS Mic Mode + .measurement
  const setupDocPath = path.join(__dirname, "..", "docs", "RHYTHM_AUDIO_SETUP.md");
  const setupDocText = fs.readFileSync(setupDocPath, "utf8");
  const idxOemAi = setupDocText.indexOf("Acer Purified Voice Console");
  const idxMmsys = setupDocText.indexOf("mmsys.cpl");
  assert.ok(idxOemAi >= 0 && idxMmsys > idxOemAi, "docs/RHYTHM_AUDIO_SETUP.md must promote Acer Purified Voice Console ahead of mmsys.cpl");
  assert.ok(setupDocText.includes("Speaker AI Noise Reduction"), "docs/RHYTHM_AUDIO_SETUP.md must document Speaker AI Noise Reduction");
  assert.ok(setupDocText.includes("Mic Mode"), "docs/RHYTHM_AUDIO_SETUP.md must document iPhone/iPad/macOS Control Center Mic Mode");
  assert.ok(setupDocText.includes("navigator.audioSession"), "docs/RHYTHM_AUDIO_SETUP.md must document navigator.audioSession behavior");
  assert.ok(setupDocText.includes(".measurement"), "docs/RHYTHM_AUDIO_SETUP.md must document .measurement in native iOS AVAudioSession contract");

  passed++;
  console.log("PASS: 18. Issue #139 voiceIsolation: false (+ fallback), guarded iOS audioSession, Settings-drawer Audio Help, and OEM AI NR docs");
}

async function testIssue140InterruptedResumeAndPointerDownTap() {
  let resumeCalls = 0;
  const fakeInterruptedCtx = {
    state: "interrupted",
    currentTime: 0,
    destination: { kind: "dest" },
    resume() {
      resumeCalls += 1;
      this.state = "running";
      return Promise.resolve();
    },
    createGain() {
      return { gain: { value: 1, setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {} }, connect() {}, disconnect() {} };
    },
    createOscillator() {
      return { type: "sine", frequency: { setValueAtTime() {}, exponentialRampToValueAtTime() {} }, connect() {}, start() {}, stop() {} };
    },
    createBufferSource() {
      return { buffer: null, connect() {}, start() {}, stop() {} };
    },
    close() {},
  };

  let mockNow = 1000;
  const tapListeners = {};
  const tapBtn = {
    id: "rhythmTapBtn",
    textContent: "",
    hidden: false,
    addEventListener(type, fn) {
      tapListeners[type] = fn;
    },
    dispatch(type, ev) {
      if (tapListeners[type]) tapListeners[type](ev || {});
    },
  };
  const boardEl = {
    innerHTML: "",
    querySelector(sel) {
      if (sel === "#rhythmTapBtn") return tapBtn;
      return null;
    },
    querySelectorAll() {
      return [];
    },
  };

  const ctrl = RhythmApp.createController({
    boardEl,
    engineMod: RhythmEngine,
    sequencerMod: RhythmSequencer,
    micRhythmMod: {
      createMicRhythmListener: () => ({
        start: async () => ({ started: true }),
        stop() {},
        setSensitivity() {},
        isActive: () => false,
      }),
    },
    apiKeyStoreMod: {
      getRhythmInputMode: () => "tap",
      setRhythmInputMode: (m) => m,
      getMicSensitivity: () => 0.6,
      setMicSensitivity: (v) => v,
      getRhythmTempoMode: () => "steady",
      setRhythmTempoMode: (m) => m,
      getRhythmGrooveId: () => "sunny_march",
      setRhythmGrooveId: (g) => g,
      getRhythmMicDeviceId: () => "",
      setRhythmMicDeviceId: (id) => id,
    },
    getAudioContext: () => fakeInterruptedCtx,
    getAudioDestination: () => fakeInterruptedCtx.destination,
    nowFn: () => mockNow,
    renderStars() {},
    setMicIndicator() {},
    playSfx() {},
    onRoundWin() {},
  });

  ctrl.createEngineForSession([], { gameId: "rhythm-match", tier: 1 });
  ctrl.startRound(mockNow);
  assert.strictEqual(resumeCalls >= 1, true, "startRound() must resume WebKit 'interrupted' AudioContext");
  assert.strictEqual(fakeInterruptedCtx.state, "running");

  assert.strictEqual(typeof tapListeners.pointerdown, "function", "#rhythmTapBtn must bind pointerdown for zero-latency mobile taps");
  // pointerdown on Beat 1 (t=1000ms) scores 1 hit
  tapBtn.dispatch("pointerdown", { button: 0 });
  assert.strictEqual(ctrl.getState().hits, 1, "pointerdown on #rhythmTapBtn must score a hit immediately");

  // Synthetic click 50ms later must be ignored by duplicate-click guard
  mockNow = 1050;
  tapBtn.dispatch("click", {});
  assert.strictEqual(ctrl.getState().hits, 1, "Synthetic click right after pointerdown must not double-trigger");

  // Direct click >400ms later (e.g., keyboard activation on next Beat 1 at t=3400ms) still works
  mockNow = 3400;
  tapBtn.dispatch("click", {});
  assert.strictEqual(ctrl.getState().hits, 2, "Direct click without preceding pointerdown must still score");

  ctrl.unmount();

  passed++;
  console.log("PASS: 19. Issue #140 WebKit 'interrupted' AudioContext resume and #rhythmTapBtn pointerdown + duplicate-click guard");
}

testServeConfigLocal()
  .then(() => testMicRhythmConstraints())
  .then(() => testAcousticKitWiringInApp())
  .then(() => testIssue125MicIsolationAndChipSelection())
  .then(() => testIssue127PreStartKitLoadAndBtAutoEscape())
  .then(() => testIssue130MetronomeDrawerToggle())
  .then(() => testTapFirstPersistenceAndRescue())
  .then(() => testIssue135PendingGumAbortAndReloadRescue())
  .then(() => testIssue139CrossDeviceAudioHardeningAndHelp())
  .then(() => testIssue140InterruptedResumeAndPointerDownTap())
  .then(() => {
    console.log(`ALL ${passed} RHYTHM MATCH TESTS PASSED.`);
  })
  .catch((err) => {
    console.error("FAIL:", err);
    process.exit(1);
  });
