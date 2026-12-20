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

function createMockElement(id) {
  const listeners = {};
  const attrs = {};
  const classSet = new Set();
  return {
    id: id || "",
    hidden: false,
    disabled: false,
    innerHTML: "",
    textContent: "",
    className: "",
    style: {},
    children: [],
    classList: {
      add() {
        for (const c of arguments) classSet.add(c);
      },
      remove() {
        for (const c of arguments) classSet.delete(c);
      },
      toggle(c, force) {
        if (typeof force === "boolean") {
          if (force) classSet.add(c);
          else classSet.delete(c);
          return force;
        }
        if (classSet.has(c)) {
          classSet.delete(c);
          return false;
        }
        classSet.add(c);
        return true;
      },
      contains(c) {
        return classSet.has(c);
      },
    },
    setAttribute(k, v) {
      attrs[k] = String(v);
    },
    getAttribute(k) {
      return Object.prototype.hasOwnProperty.call(attrs, k) ? attrs[k] : null;
    },
    removeAttribute(k) {
      delete attrs[k];
    },
    appendChild(child) {
      this.children.push(child);
      return child;
    },
    querySelectorAll() {
      return [];
    },
    addEventListener(ev, fn) {
      if (!listeners[ev]) listeners[ev] = [];
      listeners[ev].push(fn);
    },
    dispatch(ev) {
      (listeners[ev] || []).forEach((fn) => fn());
    },
  };
}

function createMockDocument(ids) {
  const byId = new Map();
  for (const id of ids) {
    byId.set(id, createMockElement(id));
  }
  return {
    getElementById(id) {
      return byId.has(id) ? byId.get(id) : null;
    },
    createElement(tag) {
      return createMockElement(tag);
    },
    querySelectorAll() {
      return [];
    },
    _elements: byId,
  };
}

async function main() {
  // 1. UMD exports, strict CSP/offline hygiene, line-count & zero-coupling invariants
  await runTest("1. Shell UMD exports, zero external URLs/inline styles, whack-a-mole <= 400 lines, and zero hardcoded game factories in host.js", () => {
    const shellFiles = [
      "web-poc/core/shell/registry.js",
      "web-poc/core/shell/offline-cache.js",
      "web-poc/core/shell/host.js",
      "web-poc/games/whack-a-mole/app.js",
    ];
    for (const rel of shellFiles) {
      const full = path.join(ROOT, rel);
      assert.ok(fs.existsSync(full), `Missing expected module: ${rel}`);
      const src = fs.readFileSync(full, "utf8");
      assert.strictEqual(/<style\b/i.test(src), false, `${rel} must contain zero <style> tags`);
      assert.strictEqual(/\bstyle\s*=/i.test(src), false, `${rel} must contain zero inline style= attributes`);
      assert.strictEqual(/https?:\/\/[^\s"'`<>]+/i.test(src), false, `${rel} must contain zero external http/https URLs`);
    }

    const whackLines = fs.readFileSync(path.join(WEB_POC_DIR, "games", "whack-a-mole", "app.js"), "utf8").split(/\r?\n/).length;
    assert.ok(whackLines <= 400, `web-poc/games/whack-a-mole/app.js must be <= 400 lines (got ${whackLines})`);

    const hostSrc = fs.readFileSync(path.join(WEB_POC_DIR, "core", "shell", "host.js"), "utf8");
    assert.strictEqual(/ensure[A-Z]\w*Controller/.test(hostSrc), false, "core/shell/host.js must contain 0 hardcoded ensure*Controller factories");
    for (const legacyFn of [
      "isSteppingStonesActive",
      "isMemoryMatchActive",
      "isFactBubbleActive",
      "isSequenceSnakeActive",
      "isRhythmMatchActive",
    ]) {
      assert.strictEqual(hostSrc.includes(legacyFn), false, `core/shell/host.js must not hardcode ${legacyFn}`);
    }
  });

  // 2. Apps4KidsGameRegistry validation, lookup, listing & unregister
  await runTest("2. Apps4KidsGameRegistry validates plugin contract and supports register/get/has/list/unregister", () => {
    const RegistryMod = require(path.join(WEB_POC_DIR, "core", "shell", "registry.js"));
    const reg = RegistryMod.createRegistry();

    assert.throws(() => reg.register(null), /plugin object/i);
    assert.throws(() => reg.register({ id: "", createController() {} }), /non-empty string/i);
    assert.throws(() => reg.register({ id: "bad-game" }), /createController/i);

    const p1 = { id: "demo-a", createController: () => ({}) };
    const p2 = { id: "demo-b", createController: () => ({}) };
    reg.register(p1);
    reg.register(p2);

    assert.strictEqual(reg.has("demo-a"), true);
    assert.strictEqual(reg.has("missing"), false);
    assert.strictEqual(reg.get("demo-a"), p1);
    assert.strictEqual(reg.get("missing"), null);
    assert.deepStrictEqual(reg.list().map((p) => p.id), ["demo-a", "demo-b"]);

    reg.unregister("demo-a");
    assert.strictEqual(reg.has("demo-a"), false);
    assert.strictEqual(reg.list().length, 1);

    reg.clear();
    assert.strictEqual(reg.list().length, 0);
  });

  // 3. All 7 games expose valid plugin descriptors and register cleanly
  await runTest("3. All 7 playable games export valid Apps4KidsGameRegistry plugins with expected metadata", () => {
    const RegistryMod = require(path.join(WEB_POC_DIR, "core", "shell", "registry.js"));
    const reg = RegistryMod.createRegistry();

    const gameMods = [
      { file: "whack-a-mole", boardId: "moleGrid", frameSize: 2048, inputMode: "voice_only" },
      { file: "stepping-stones", boardId: "trailBoard", frameSize: 4096, inputMode: "voice_only" },
      { file: "memory-match", boardId: "memoryBoard", frameSize: 4096, inputMode: "voice_only" },
      { file: "fact-bubble-shooter", boardId: "bubbleBoard", frameSize: 4096, inputMode: "voice_only" },
      { file: "sequence-snake", boardId: "snakeBoard", frameSize: 2048, inputMode: "voice_only" },
      { file: "rhythm-match", boardId: "rhythmBoard", frameSize: 4096, inputMode: "mic_rhythm" },
      { file: "veggie-squad", boardId: "veggieBoard", frameSize: 4096, inputMode: "voice_only" },
    ];

    for (const spec of gameMods) {
      const mod = require(path.join(WEB_POC_DIR, "games", spec.file, "app.js"));
      assert.ok(mod && mod.plugin, `web-poc/games/${spec.file}/app.js must export .plugin`);
      assert.strictEqual(typeof mod.createController, "function", `web-poc/games/${spec.file}/app.js must preserve createController UMD export`);
      reg.register(mod.plugin);
      const p = reg.get(spec.file);
      assert.ok(p, `Registry must resolve ${spec.file}`);
      assert.strictEqual(p.boardId, spec.boardId, `${spec.file} boardId mismatch`);
      assert.strictEqual(p.captureFrameSize, spec.frameSize, `${spec.file} captureFrameSize mismatch`);
      assert.strictEqual(p.inputMode, spec.inputMode, `${spec.file} inputMode mismatch`);
    }

    assert.strictEqual(reg.list().length, 7, "All 7 games must register cleanly");
    assert.strictEqual(reg.get("whack-a-mole").supportsPartialResults, true);
    assert.strictEqual(reg.get("whack-a-mole").focusedGrammarOnSkipCalib, true);
    assert.strictEqual(reg.get("sequence-snake").supportsPartialResults, true);
    assert.strictEqual(reg.get("sequence-snake").focusedGrammarOnSkipCalib, true);
    assert.strictEqual(reg.get("fact-bubble-shooter").supportsPartialResults, true);
    assert.strictEqual(reg.get("fact-bubble-shooter").focusedGrammarOnSkipCalib, true);
    assert.strictEqual(reg.get("veggie-squad").supportsPartialResults, true);
    assert.strictEqual(reg.get("veggie-squad").focusedGrammarOnSkipCalib, true);
    assert.strictEqual(reg.get("veggie-squad").tickIntervalMs, 50);
  });

  // 4. Dynamic Apps4KidsShellHost dispatch, voice routing & clean unmount/remount transitions
  await runTest("4. Apps4KidsShellHost dynamically dispatches plugins, routes voice/partial payloads, and cleans up on unmount/remount", async () => {
    const RegistryMod = require(path.join(WEB_POC_DIR, "core", "shell", "registry.js"));
    const HostMod = require(path.join(WEB_POC_DIR, "core", "shell", "host.js"));
    const reg = RegistryMod.createRegistry();
    const events = [];

    function makeStubPlugin(id, boardId, extra) {
      return Object.assign(
        {
          id,
          boardId,
          inputMode: "voice_only",
          captureFrameSize: 4096,
          focusedGrammarOnSkipCalib: false,
          supportsPartialResults: false,
          tickIntervalMs: 0,
          createController() {
            return {
              createEngineForSession() {
                events.push(`${id}:createEngine`);
                return { getGrammar: () => ["red", "blue"], getState: () => ({ bops: 1, roundTargetBops: 3 }) };
              },
              startRound() {
                events.push(`${id}:startRound`);
              },
              renderBoard() {
                events.push(`${id}:renderBoard`);
              },
              onVoiceResult(payload) {
                events.push(`${id}:voice:${payload.text}`);
              },
              onPartialVoiceResult(payload) {
                events.push(`${id}:partial:${payload.text}`);
              },
              unmount() {
                events.push(`${id}:unmount`);
              },
            };
          },
        },
        extra
      );
    }

    reg.register(makeStubPlugin("alpha", "alphaBoard", { supportsPartialResults: true, captureFrameSize: 2048 }));
    reg.register(makeStubPlugin("beta", "betaBoard", { inputMode: "mic_rhythm" }));

    const doc = createMockDocument([
      "screenSetup", "screenCalib", "screenGame", "screenWin",
      "alphaBoard", "betaBoard", "starBar", "micIndicator",
      "startSetupBtn", "micCheckBtn", "calibStartBtn", "calibSkipBtn",
      "calibError", "calibDryRunBar", "gameDryRunBar", "winStars", "winSummary",
    ]);

    let voicePhase = "idle";
    let voiceGated = false;
    let attachedFrameSize = null;
    const host = HostMod.createHost({
      document: doc,
      registry: reg,
      launcher: {
        buildSessionConfig: (_m, cfg) => ({ gameId: cfg.gameId, domains: cfg.domains, tier: cfg.tier }),
      },
      audioEngineMod: {
        createAudioEngine: () => ({
          ensureContext: async () => ({ state: "running" }),
          getContext: () => ({ state: "running" }),
          predecodeSfx: async () => {},
          playSfx: () => {},
          playAudioRel: async () => {},
          playSequence: async () => true,
          stopPlayback: () => {},
          close: () => {},
        }),
      },
      voiceControllerMod: {
        createVoiceController: () => ({
          getPhase: () => voicePhase,
          setPhase: (p) => { voicePhase = p; },
          isGated: () => voiceGated,
          setGated: (g) => { voiceGated = g; },
          getStageBSession: () => null,
          getRecognizer: () => ({ mode: "dry-run" }),
          getMediaStream: () => ({ id: "stream-1" }),
          setMediaStream: () => {},
          unlockMic: async () => ({ id: "stream-1", getTracks: () => [] }),
          attachCapture: async (_ctx, _stream, frameSize) => { attachedFrameSize = frameSize; },
          disconnectCapture: () => {},
          initRecognizer: async () => ({ mode: "dry-run" }),
          teardown: () => { voicePhase = "idle"; },
        }),
      },
    });

    host.setSelectedGameId("alpha");
    await host.initializeSessionAndAudio({ skipCalibration: true });
    assert.strictEqual(attachedFrameSize, 2048, "Host must pass plugin.captureFrameSize to voiceController.attachCapture");
    assert.strictEqual(doc.getElementById("alphaBoard").hidden, false);
    assert.strictEqual(doc.getElementById("betaBoard").hidden, true);

    host.handleRecognizedPayload({ text: "red" });
    host.handlePartialRecognizedPayload({ text: "up" });
    host.teardownSession();
    assert.strictEqual(doc.getElementById("alphaBoard").hidden, true);

    host.setSelectedGameId("beta");
    await host.initializeSessionAndAudio({ skipCalibration: true });
    assert.strictEqual(doc.getElementById("betaBoard").hidden, false);
    assert.strictEqual(doc.getElementById("alphaBoard").hidden, true);
    host.teardownSession();

    assert.deepStrictEqual(events, [
      "alpha:createEngine",
      "alpha:startRound",
      "alpha:voice:red",
      "alpha:partial:up",
      "alpha:unmount",
      "beta:createEngine",
      "beta:startRound",
      "alpha:unmount",
      "beta:unmount",
    ]);
  });

  // 5. OfflineCache verification, index.html script load order & SW v31 lockstep
  await runTest("5. Apps4KidsOfflineCache verifies cache state, index.html loads host.js last, and SW v31 stays in lockstep", async () => {
    const VersionMod = require(path.join(WEB_POC_DIR, "core", "version.js"));
    const OfflineCacheMod = require(path.join(WEB_POC_DIR, "core", "shell", "offline-cache.js"));
    const swMod = require(path.join(WEB_POC_DIR, "sw.js"));

    assert.strictEqual(VersionMod.SW_CACHE_NAME, swMod.CACHE_NAME, "core/version.js must match sw.js CACHE_NAME");
    for (const rel of [
      "./core/shell/registry.js",
      "./core/shell/offline-cache.js",
      "./core/shell/host.js",
    ]) {
      assert.ok(swMod.PRECACHE_ASSETS.includes(rel), `sw.js must precache ${rel}`);
      assert.ok(OfflineCacheMod.REQUIRED_SHELL_URLS.includes(rel), `offline-cache.js REQUIRED_SHELL_URLS must include ${rel}`);
    }

    const html = fs.readFileSync(path.join(WEB_POC_DIR, "index.html"), "utf8");
    const idxReg = html.indexOf("./core/shell/registry.js");
    const idxCache = html.indexOf("./core/shell/offline-cache.js");
    const idxWhack = html.indexOf("./games/whack-a-mole/app.js");
    const idxHost = html.indexOf("./core/shell/host.js");
    assert.ok(idxReg > 0 && idxCache > idxReg && idxWhack > idxCache && idxHost > idxWhack, "index.html must load registry.js -> offline-cache.js -> games -> core/shell/host.js last");

    const baseHref = "file:///app/web-poc/index.html";
    const mockManifest = { sfx: { bop: { path: "assets/audio/sfx/bop.wav" } } };
    const baseUrls = new Set(
      OfflineCacheMod.REQUIRED_SHELL_URLS.map((u) => new URL(u, baseHref).href)
    );
    baseUrls.add(new URL("../assets/manifest.json", baseHref).href);
    baseUrls.add(new URL("../assets/audio/sfx/bop.wav", baseHref).href);

    function makeCaches(urlSet) {
      return {
        async open() {
          return {
            async match(url) {
              return urlSet.has(url) ? { async json() { return mockManifest; } } : null;
            },
            async keys() {
              return Array.from(urlSet).map((u) => ({ url: u }));
            },
          };
        },
      };
    }

    const dryRunRes = await OfflineCacheMod.verifyOfflineCacheReady({
      cachesObj: makeCaches(baseUrls),
      baseHref,
      cacheName: VersionMod.SW_CACHE_NAME,
    });
    assert.deepStrictEqual(dryRunRes, { shellReady: true, voskCached: false });

    const voskUrls = new Set(baseUrls);
    for (const v of OfflineCacheMod.OPTIONAL_VOSK_URLS) {
      voskUrls.add(new URL(v, baseHref).href);
    }
    const fullRes = await OfflineCacheMod.verifyOfflineCacheReady({
      cachesObj: makeCaches(voskUrls),
      baseHref,
      cacheName: VersionMod.SW_CACHE_NAME,
    });
    assert.deepStrictEqual(fullRes, { shellReady: true, voskCached: true });
  });

  // 6. Mic-denied fallback forces dry-run mode while preserving AudioContext until teardownSession()
  await runTest("6. Apps4KidsShellHost forces dry-run on unlockMic() rejection, keeps AudioContext alive, and closes on teardown", async () => {
    const RegistryMod = require(path.join(WEB_POC_DIR, "core", "shell", "registry.js"));
    const HostMod = require(path.join(WEB_POC_DIR, "core", "shell", "host.js"));
    const VoiceControllerMod = require(path.join(WEB_POC_DIR, "core", "voice", "voice-controller.js"));
    const reg = RegistryMod.createRegistry();

    let voskCreateCalls = 0;
    let audioCloseCount = 0;
    let activeMediaStream = null;
    const initCalls = [];

    reg.register({
      id: "alpha",
      boardId: "alphaBoard",
      inputMode: "voice_only",
      captureFrameSize: 4096,
      focusedGrammarOnSkipCalib: false,
      supportsPartialResults: true,
      tickIntervalMs: 0,
      createController() {
        return {
          createEngineForSession() {
            return { getGrammar: () => ["red", "blue"], getState: () => ({ bops: 0, roundTargetBops: 3 }) };
          },
          startRound() {},
          renderBoard() {},
          onVoiceResult() {},
          unmount() {},
        };
      },
    });

    const doc = createMockDocument([
      "screenSetup", "screenCalib", "screenGame", "screenWin",
      "alphaBoard", "starBar", "micIndicator",
      "startSetupBtn", "micCheckBtn", "calibStartBtn", "calibSkipBtn",
      "calibError", "calibDryRunBar", "gameDryRunBar", "winStars", "winSummary",
    ]);

    const realVoice = VoiceControllerMod.createVoiceController({
      getUserMediaFn: async () => {
        throw new Error("NotAllowedError: Permission denied");
      },
      voskAdapterMod: {
        async createOfflineRecognizer() {
          voskCreateCalls += 1;
          return { mode: "vosk", acceptWaveform() {}, terminate() {} };
        },
      },
    });

    const origInitRecognizer = realVoice.initRecognizer.bind(realVoice);
    const wrappedVoice = Object.assign({}, realVoice, {
      setMediaStream(s) {
        activeMediaStream = s;
        return realVoice.setMediaStream(s);
      },
      getMediaStream() {
        return activeMediaStream;
      },
      async initRecognizer(grammar, cbs) {
        initCalls.push({ grammar, cbs });
        return origInitRecognizer(grammar, cbs);
      },
    });

    const host = HostMod.createHost({
      document: doc,
      registry: reg,
      launcher: {
        buildSessionConfig: (_m, cfg) => ({ gameId: cfg.gameId, domains: cfg.domains, tier: cfg.tier }),
      },
      audioEngineMod: {
        createAudioEngine: () => ({
          ensureContext: async () => ({ state: "running" }),
          getContext: () => ({ state: "running" }),
          predecodeSfx: async () => {},
          playSfx: () => {},
          playAudioRel: async () => {},
          playSequence: async () => true,
          stopPlayback: () => {},
          close: () => {
            audioCloseCount += 1;
          },
        }),
      },
      voiceControllerMod: {
        createVoiceController: () => wrappedVoice,
      },
    });

    host.setSelectedGameId("alpha");
    await host.initializeSessionAndAudio({ skipCalibration: true });

    assert.strictEqual(audioCloseCount, 0, "Mic-only failure must NOT close audioEngine during session init");
    assert.strictEqual(voskCreateCalls, 0, "Host must force dry-run and skip loading Vosk when mic permission is denied");
    assert.strictEqual(initCalls.length, 1, "Host must call voiceController.initRecognizer once");
    assert.strictEqual(initCalls[0].cbs.forceDryRun, true, "Host must pass forceDryRun: true when getMediaStream() is null");
    assert.strictEqual(
      initCalls[0].cbs.fallbackReason,
      "NotAllowedError: Permission denied",
      "Host must propagate mic rejection message as fallbackReason"
    );
    assert.strictEqual(realVoice.getRecognizer().mode, "dry-run", "Active recognizer must be in dry-run mode");

    host.teardownSession();
    assert.strictEqual(audioCloseCount, 1, "teardownSession() must still close audioEngine cleanly");
  });

  // 7. visibilitychange, pagehide, and guarded Screen Wake Lock lifecycle in host.js
  await runTest("7. host.js wires visibilitychange, pagehide, and guarded navigator.wakeLock during gameplay", async () => {
    const HostMod = require(path.join(WEB_POC_DIR, "core", "shell", "host.js"));
    const RegistryMod = require(path.join(WEB_POC_DIR, "core", "shell", "registry.js"));
    const reg = RegistryMod.createRegistry();
    reg.register({
      id: "wake-alpha",
      name: "Wake Alpha",
      boardId: "moleGrid",
      createController() {
        return {
          createEngineForSession: () => ({ getGrammar: () => ["red"], getState: () => ({ bops: 0, roundTargetBops: 3 }) }),
          startRound() {},
          unmount() {},
        };
      },
    });

    const docListeners = {};
    const winListeners = {};
    const doc = {
      visibilityState: "visible",
      getElementById: () => null,
      querySelectorAll: () => [],
      createElement: () => ({ addEventListener() {}, setAttribute() {} }),
      addEventListener(type, fn) {
        docListeners[type] = fn;
      },
    };
    const win = {
      addEventListener(type, fn) {
        winListeners[type] = fn;
      },
    };

    let wakeRequestCount = 0;
    let wakeReleaseCount = 0;
    const mockNav = {
      wakeLock: {
        async request(type) {
          assert.strictEqual(type, "screen");
          wakeRequestCount += 1;
          return {
            released: false,
            async release() {
              this.released = true;
              wakeReleaseCount += 1;
            },
            addEventListener() {},
          };
        },
      },
    };

    let gatedVal = false;
    let phaseVal = "idle";
    let teardownCount = 0;
    let suspendCount = 0;
    let ensureCount = 0;
    let stopPlaybackCount = 0;

    const host = HostMod.createHost({
      document: doc,
      window: win,
      navigator: mockNav,
      registry: reg,
      launcher: {
        buildSessionConfig: (_m, cfg) => ({ gameId: cfg.gameId, domains: cfg.domains, tier: cfg.tier }),
        getEligibleGames: (m) => m.games || [],
      },
      fetchFn: async (url) => {
        if (url.includes("games.manifest.json")) {
          return { json: async () => ({ domains: [], games: [{ id: "wake-alpha", name: "Wake Alpha", tagline: "Test" }] }) };
        }
        return { json: async () => ({}) };
      },
      audioEngineMod: {
        createAudioEngine: () => ({
          ensureContext: async () => {
            ensureCount += 1;
            return { state: "running" };
          },
          suspendContext: async () => {
            suspendCount += 1;
          },
          getContext: () => ({ state: "running" }),
          predecodeSfx: async () => {},
          playSfx: () => {},
          playAudioRel: async () => {},
          playSequence: async () => true,
          stopPlayback: () => {
            stopPlaybackCount += 1;
          },
          close: () => {},
        }),
      },
      voiceControllerMod: {
        createVoiceController: () => ({
          unlockMic: async () => null,
          getMediaStream: () => null,
          setMediaStream() {},
          initRecognizer: async () => ({ mode: "dry-run" }),
          getRecognizer: () => ({ mode: "dry-run" }),
          setPhase(p) {
            phaseVal = p;
          },
          getPhase: () => phaseVal,
          setGated(g) {
            gatedVal = Boolean(g);
          },
          isGated: () => gatedVal,
          teardown() {
            teardownCount += 1;
            phaseVal = "idle";
          },
        }),
      },
    });

    await host.init();
    assert.strictEqual(typeof docListeners.visibilitychange, "function", "host.js must bind document visibilitychange");
    assert.strictEqual(typeof winListeners.pagehide, "function", "host.js must bind window pagehide");

    host.setSelectedGameId("wake-alpha");
    await host.initializeSessionAndAudio({ skipCalibration: true });
    await Promise.resolve();
    assert.strictEqual(wakeRequestCount, 1, "beginGameplay() must request screen wakeLock");

    // Background tab -> gates mic, stops playback, suspends audio
    doc.visibilityState = "hidden";
    docListeners.visibilitychange();
    assert.strictEqual(gatedVal, true, "visibilitychange(hidden) must gate voice capture");
    assert.strictEqual(stopPlaybackCount, 1, "visibilitychange(hidden) must stop active audio playback");
    assert.strictEqual(suspendCount, 1, "visibilitychange(hidden) must suspend AudioContext");

    // Foreground return -> restores mic gate, resumes AudioContext, re-acquires wakeLock if needed
    doc.visibilityState = "visible";
    const ensureBefore = ensureCount;
    docListeners.visibilitychange();
    await Promise.resolve();
    assert.strictEqual(gatedVal, false, "visibilitychange(visible) must restore mic gate");
    assert.strictEqual(ensureCount, ensureBefore + 1, "visibilitychange(visible) must resume AudioContext");

    // Round win releases wakeLock
    host.finishRoundWin(3, 3);
    assert.strictEqual(wakeReleaseCount, 1, "finishRoundWin() must release screen wakeLock");

    // pagehide triggers full teardownSession()
    winListeners.pagehide();
    assert.strictEqual(teardownCount, 1, "pagehide must invoke teardownSession()");
  });

  // 8. 2-step setup wizard transitions across Game -> Skills and Skill -> Games flows
  await runTest("8. host.js 2-step setup wizard enforces Step 1/Step 2 visibility for both flows and specialized plugins", async () => {
    const Registry = require(path.join(WEB_POC_DIR, "core", "shell", "registry.js"));
    const HostMod = require(path.join(WEB_POC_DIR, "core", "shell", "host.js"));
    const LauncherMod = require(path.join(WEB_POC_DIR, "launcher.js"));
    const reg = Registry.createRegistry();
    let customRendered = [];
    const makeGamePlugin = (id, withCustomSetup) => {
      const p = {
        id,
        name: id,
        boardId: "moleGrid",
        createController: () => ({
          createEngineForSession: () => ({ getGrammar: () => [] }),
          startRound: () => {},
          renderBoard: () => {},
          onVoiceResult: () => {},
          unmount: () => {},
        }),
      };
      if (withCustomSetup) {
        p.renderSetupOptions = (isSelected) => {
          customRendered.push({ id, isSelected });
        };
      }
      return p;
    };
    reg.register(makeGamePlugin("whack-a-mole", false));
    reg.register(makeGamePlugin("rhythm-match", true));

    const makeEl = (id) => {
      const attrs = {};
      const listeners = {};
      const classes = new Set();
      return {
        id,
        hidden: false,
        disabled: false,
        textContent: "",
        innerHTML: "",
        children: [],
        style: {},
        classList: {
          add: (c) => classes.add(c),
          remove: (c) => classes.delete(c),
          toggle: (c, force) => (force ? classes.add(c) : classes.delete(c)),
          contains: (c) => classes.has(c),
        },
        setAttribute: (k, v) => { attrs[k] = String(v); },
        getAttribute: (k) => (k in attrs ? attrs[k] : null),
        addEventListener: (ev, fn) => { listeners[ev] = listeners[ev] || []; listeners[ev].push(fn); },
        click: () => { (listeners.click || []).forEach((fn) => fn()); },
        appendChild(child) { this.children.push(child); return child; },
      };
    };

    const elMap = {};
    [
      "screenSetup", "screenCalib", "screenGame", "screenWin",
      "setupFlowToggle", "flowSkillBtn", "flowGameBtn",
      "setupStep2Header", "setupBackBtn", "setupSelectedGameTitle",
      "setupStepsContainer", "setupDomainsCard", "setupTierCard", "setupGamesCard",
      "setupDomainsHeading", "setupTierHeading", "setupGamesHeading",
      "domainList", "soonDomainsDetails", "soonDomainList", "tierList", "gameList",
      "setupActions", "startSetupBtn", "micCheckBtn", "setupError", "calibBackBtn",
    ].forEach((id) => { elMap[id] = makeEl(id); });

    const doc = {
      getElementById: (id) => elMap[id] || null,
      createElement: () => makeEl(""),
      querySelectorAll: () => [],
      addEventListener: () => {},
    };
    const manifest = {
      domains: [
        { id: "02_numbers_quantities", label: "Numbers", active: true, curriculum_file: "n.json" },
        { id: "05_colors_measurement", label: "Colors", active: true, curriculum_file: "c.json" },
      ],
      games: [
        { id: "whack-a-mole", name: "Whack-a-Mole", tagline: "Tap", supported_domains: ["02_numbers_quantities", "05_colors_measurement"], supported_tiers: [1, 2] },
        { id: "rhythm-match", name: "Rhythm Match", tagline: "Clap", supported_domains: ["02_numbers_quantities", "05_colors_measurement"], supported_tiers: [1, 2] },
      ],
    };
    const host = HostMod.createHost({
      document: doc,
      window: { addEventListener: () => {} },
      registry: reg,
      launcher: LauncherMod,
      fetchFn: async (url) => ({
        json: async () => (String(url).includes("games.manifest") ? manifest : { items: [] }),
      }),
    });

    await host.init();
    assert.strictEqual(host.getSetupStep(), 1);
    assert.strictEqual(elMap.screenSetup.getAttribute("data-setup-step"), "1");
    assert.strictEqual(elMap.setupDomainsCard.hidden, false, "Skill->Game Step 1 shows #setupDomainsCard");
    assert.strictEqual(elMap.setupTierCard.hidden, true, "Skill->Game Step 1 hides #setupTierCard");

    // Skill -> Game: tap specialized game -> Step 2 keeps #setupTierCard visible and renders custom setup card
    customRendered = [];
    elMap.gameList.children[1].click();
    assert.strictEqual(host.getSetupStep(), 2);
    assert.strictEqual(elMap.setupDomainsCard.hidden, true, "Skill->Game Step 2 hides #setupDomainsCard");
    assert.strictEqual(elMap.setupTierCard.hidden, false, "Skill->Game Step 2 keeps #setupTierCard visible");
    assert.strictEqual(customRendered.some((r) => r.id === "rhythm-match" && r.isSelected === true), true);

    // Back -> Step 1 hides custom setup card (stops rhythm preview)
    customRendered = [];
    elMap.setupBackBtn.click();
    assert.strictEqual(host.getSetupStep(), 1);
    assert.strictEqual(customRendered.some((r) => r.id === "rhythm-match" && r.isSelected === false), true);

    // Switch to Game -> Skills: Step 1 hides #setupDomainsCard
    elMap.flowGameBtn.click();
    assert.strictEqual(elMap.setupDomainsCard.hidden, true, "Game->Skill Step 1 hides #setupDomainsCard");

    // Game -> Skills + curriculum game (Whack-a-Mole): Step 2 shows #setupDomainsCard and #setupTierCard
    elMap.gameList.children[0].click();
    assert.strictEqual(elMap.setupDomainsCard.hidden, false, "Game->Skill Step 2 shows #setupDomainsCard for curriculum game");
    assert.strictEqual(elMap.setupTierCard.hidden, false, "Game->Skill Step 2 shows #setupTierCard for curriculum game");

    // Game -> Skills + specialized game (Rhythm Match): Step 2 hides #setupDomainsCard and #setupTierCard
    elMap.setupBackBtn.click();
    elMap.gameList.children[1].click();
    assert.strictEqual(elMap.setupDomainsCard.hidden, true, "Game->Skill Step 2 hides #setupDomainsCard for specialized game");
    assert.strictEqual(elMap.setupTierCard.hidden, true, "Game->Skill Step 2 hides #setupTierCard for specialized game");
  });

  // 9. Non-visual headless QA hook (host.qa / window.__APPS4KIDS_QA__)
  await runTest("9. host.js exposes non-visual headless QA hook for deterministic voice injection and wave-timer stepping", async () => {
    const RegistryMod = require(path.join(WEB_POC_DIR, "core", "shell", "registry.js"));
    const HostMod = require(path.join(WEB_POC_DIR, "core", "shell", "host.js"));
    const VeggieApp = require(path.join(WEB_POC_DIR, "games", "veggie-squad", "app.js"));
    const reg = RegistryMod.createRegistry();
    reg.register(VeggieApp.plugin);

    const doc = createMockDocument([
      "screenSetup", "screenCalib", "screenGame", "screenWin",
      "veggieBoard", "starBar", "micIndicator",
      "startSetupBtn", "micCheckBtn", "calibStartBtn", "calibSkipBtn",
      "calibError", "calibDryRunBar", "gameDryRunBar", "winStars", "winSummary",
    ]);
    const win = { addEventListener: () => {} };

    let voicePhase = "idle";
    let voiceGated = false;
    const host = HostMod.createHost({
      document: doc,
      window: win,
      registry: reg,
      launcher: {
        buildSessionConfig: (_m, cfg) => ({ gameId: cfg.gameId, domains: cfg.domains, tier: 3 }),
      },
      audioEngineMod: {
        createAudioEngine: () => ({
          ensureContext: async () => ({ state: "running" }),
          getContext: () => ({ state: "running" }),
          predecodeSfx: async () => {},
          playSfx: () => {},
          playAudioRel: async () => {},
          playSequence: async () => true,
          stopPlayback: () => {},
          close: () => {},
        }),
      },
      voiceControllerMod: {
        createVoiceController: () => ({
          getPhase: () => voicePhase,
          setPhase: (p) => { voicePhase = p; },
          isGated: () => voiceGated,
          setGated: (g) => { voiceGated = g; },
          getStageBSession: () => null,
          getRecognizer: () => ({ mode: "dry-run" }),
          getMediaStream: () => null,
          setMediaStream: () => {},
          unlockMic: async () => null,
          attachCapture: async () => {},
          disconnectCapture: () => {},
          initRecognizer: async () => ({ mode: "dry-run" }),
          teardown: () => { voicePhase = "idle"; },
        }),
      },
    });

    assert.strictEqual(win.__APPS4KIDS_QA__, host.qa, "window.__APPS4KIDS_QA__ must reference host.qa");
    host.setSelectedGameId("veggie-squad");
    await host.initializeSessionAndAudio({ skipCalibration: true });

    const before = host.qa.getGameState();
    assert.strictEqual(before.gameId, "veggie-squad");
    assert.strictEqual(before.phase, "playing");
    assert.strictEqual(before.state.lives, 3);
    assert.ok(before.state.totalSteps >= 3, "Tier 3 round must have >= 3 waves");
    const waveBefore = before.state.waveIndex;

    // Advance 10000ms monotonically -> triggers timeout, decrements lives 3 -> 2, and engages slow-mo
    const stepRes = host.qa.advanceTime(10000);
    assert.strictEqual(stepRes.ok, true);
    assert.ok(stepRes.steps >= 20, "10000ms advanceTime must step in <=500ms chunks");
    const afterTimeout = host.qa.getGameState();
    assert.strictEqual(afterTimeout.state.lives, 2, "advanceTime(10000) must trigger wave timeout life loss");
    assert.strictEqual(afterTimeout.state.waveIndex, waveBefore + 1);
    assert.strictEqual(afterTimeout.visual.isSlowMo, true, "Timeout must engage adaptive slow-mo");

    // Clear 1300ms life-loss animation, then inject deterministic arithmetic voice transcript for activeRow[0]
    host.qa.advanceTime(1400);
    const activeGate = host.qa.getGameState().state.activeRow[0];
    const ArithmeticVoice = require(path.join(WEB_POC_DIR, "shared", "arithmetic-voice.js"));
    const phrase = ArithmeticVoice.buildArithmeticGrammar([activeGate], { includeUnk: false })[0];
    const injectRes = host.qa.injectVoice(phrase);
    assert.strictEqual(injectRes.ok, true);
    for (let i = 0; i < 30 && host.qa.getGameState().state.waveIndex < waveBefore + 2; i++) {
      host.qa.advanceTime(100);
    }
    assert.strictEqual(
      host.qa.getGameState().state.waveIndex,
      waveBefore + 2,
      "qa.injectVoice() must advance wave via deterministic arithmetic voice command"
    );

    host.qa.resetClock();
    host.teardownSession();
  });

  // 10. Shared game HUD SFX volume control markup, popover toggle, slider, mute/unmute, and localStorage persistence
  await runTest("10. Shared HUD SFX volume control updates audioEngine, toggles mute/popover, and persists in localStorage", async () => {
    const html = fs.readFileSync(path.join(WEB_POC_DIR, "index.html"), "utf8");
    const css = fs.readFileSync(path.join(WEB_POC_DIR, "core", "shell.css"), "utf8");

    const hudRightMatch = html.match(/<div class="hud-right">([\s\S]*?)<\/div>\s*<\/header>/);
    assert.ok(hudRightMatch, "web-poc/index.html must contain #screenGame .game-hud .hud-right");
    const hudRightHtml = hudRightMatch[1];
    assert.ok(hudRightHtml.includes('id="sfxVolumeBtn"'), ".hud-right must contain #sfxVolumeBtn");
    assert.ok(hudRightHtml.includes('id="sfxVolumePopover"'), ".hud-right must contain #sfxVolumePopover");
    assert.ok(hudRightHtml.includes('id="sfxVolumeSlider"'), ".hud-right must contain #sfxVolumeSlider");
    assert.ok(hudRightHtml.includes('id="sfxMuteBtn"'), ".hud-right must contain #sfxMuteBtn");
    assert.ok(
      hudRightHtml.indexOf('id="sfxVolumeBtn"') < hudRightHtml.indexOf('id="micIndicator"'),
      "#sfxVolumeBtn must appear before #micIndicator in .hud-right"
    );
    assert.strictEqual(/\bstyle\s*=/i.test(hudRightHtml), false, "HUD volume markup must have zero inline style= attributes");
    assert.ok(css.includes(".volume-control"), "core/shell.css must define .volume-control");
    assert.ok(css.includes(".volume-icon-btn"), "core/shell.css must define .volume-icon-btn");
    assert.ok(css.includes(".volume-popover[hidden]"), "core/shell.css must hide .volume-popover[hidden]");

    const AudioEngineMod = require(path.join(WEB_POC_DIR, "core", "audio", "audio-engine.js"));
    const HostMod = require(path.join(WEB_POC_DIR, "core", "shell", "host.js"));

    const storageData = {};
    const mockStorage = {
      getItem: (k) => (Object.prototype.hasOwnProperty.call(storageData, k) ? storageData[k] : null),
      setItem: (k, v) => { storageData[k] = String(v); },
    };

    const makeVolEnv = () => {
      const docListeners = {};
      const ids = [
        "screenHub", "screenMiniApps", "screenSetup", "screenCalib", "screenGame", "screenWin",
        "sfxVolumeControl", "sfxVolumeBtn", "sfxVolumeBadge", "sfxVolumePopover",
        "sfxMuteBtn", "sfxVolumeSlider", "sfxVolumeValue", "parentExitBtn",
      ];
      const doc = createMockDocument(ids);
      doc._elements.get("sfxVolumePopover").hidden = true;
      doc._elements.get("sfxVolumeSlider").value = "100";
      doc._elements.get("sfxVolumeControl").contains = (node) =>
        node === doc._elements.get("sfxVolumeControl") ||
        node === doc._elements.get("sfxVolumeBtn") ||
        node === doc._elements.get("sfxVolumePopover");
      doc.addEventListener = (ev, fn) => {
        if (!docListeners[ev]) docListeners[ev] = [];
        docListeners[ev].push(fn);
      };
      doc.dispatch = (ev, payload) => {
        (docListeners[ev] || []).forEach((fn) => fn(payload));
      };
      let createdEngine = null;
      const wrappedAudioMod = {
        createAudioEngine: (o) => {
          createdEngine = AudioEngineMod.createAudioEngine(o);
          return createdEngine;
        },
      };
      const host = HostMod.createHost({
        document: doc,
        window: { addEventListener: () => {}, localStorage: mockStorage },
        audioEngineMod: wrappedAudioMod,
        fetchFn: async () => ({ json: async () => ({ domains: [], games: [], items: [] }) }),
      });
      return { doc, host, getEngine: () => createdEngine };
    };

    const env1 = makeVolEnv();
    await env1.host.init();
    const els1 = env1.doc._elements;

    assert.strictEqual(env1.getEngine().getMasterVolume(), 1.0);
    assert.strictEqual(els1.get("sfxVolumeBadge").textContent, "100%");
    assert.strictEqual(els1.get("sfxVolumePopover").hidden, true);

    // Open popover
    els1.get("sfxVolumeBtn").dispatch("click");
    assert.strictEqual(els1.get("sfxVolumePopover").hidden, false);
    assert.strictEqual(els1.get("sfxVolumeBtn").getAttribute("aria-expanded"), "true");

    // Slider input -> 40%
    els1.get("sfxVolumeSlider").value = "40";
    els1.get("sfxVolumeSlider").dispatch("input");
    assert.strictEqual(env1.getEngine().getMasterVolume(), 0.4);
    assert.strictEqual(els1.get("sfxVolumeValue").textContent, "40%");
    assert.strictEqual(els1.get("sfxVolumeBadge").textContent, "40%");
    assert.strictEqual(els1.get("sfxVolumeBtn").classList.contains("is-low"), true);
    assert.strictEqual(storageData["apps4kids.sfxVolume"], "0.4");

    // Mute -> 0, then Unmute -> restores 0.4 (lastNonZeroVolume)
    els1.get("sfxMuteBtn").dispatch("click");
    assert.strictEqual(env1.getEngine().getMasterVolume(), 0);
    assert.strictEqual(els1.get("sfxVolumeBadge").textContent, "Off");
    assert.strictEqual(els1.get("sfxVolumeBtn").classList.contains("is-muted"), true);
    assert.strictEqual(els1.get("sfxMuteBtn").getAttribute("aria-pressed"), "true");

    els1.get("sfxMuteBtn").dispatch("click");
    assert.strictEqual(env1.getEngine().getMasterVolume(), 0.4);
    assert.strictEqual(els1.get("sfxVolumeBadge").textContent, "40%");
    assert.strictEqual(els1.get("sfxVolumeBtn").classList.contains("is-muted"), false);
    assert.strictEqual(els1.get("sfxMuteBtn").getAttribute("aria-pressed"), "false");

    // Escape closes popover
    env1.doc.dispatch("keydown", { key: "Escape" });
    assert.strictEqual(els1.get("sfxVolumePopover").hidden, true);
    assert.strictEqual(els1.get("sfxVolumeBtn").getAttribute("aria-expanded"), "false");

    // Outside click closes popover
    els1.get("sfxVolumeBtn").dispatch("click");
    assert.strictEqual(els1.get("sfxVolumePopover").hidden, false);
    env1.doc.dispatch("click", { target: els1.get("screenGame") });
    assert.strictEqual(els1.get("sfxVolumePopover").hidden, true);

    // Teardown closes popover
    els1.get("sfxVolumeBtn").dispatch("click");
    assert.strictEqual(els1.get("sfxVolumePopover").hidden, false);
    env1.host.teardownSession();
    assert.strictEqual(els1.get("sfxVolumePopover").hidden, true);
    assert.strictEqual(els1.get("sfxVolumeBtn").getAttribute("aria-expanded"), "false");

    // Second host instance restores persisted 0.4 from localStorage
    const env2 = makeVolEnv();
    assert.strictEqual(env2.getEngine().getMasterVolume(), 0.4, "Saved SFX volume must persist across host reloads");
    assert.strictEqual(env2.doc._elements.get("sfxVolumeSlider").value, "40");
    assert.strictEqual(env2.doc._elements.get("sfxVolumeBadge").textContent, "40%");
  });

  console.log("ALL 10 SHELL REGISTRY TESTS PASSED.");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
