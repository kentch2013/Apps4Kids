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

async function main() {
  // 1. core/version.js UMD exports & lockstep with package.json and sw.js
  await runTest("1. core/version.js exports APP_VERSION, SW_CACHE_NAME, and formatVersionBadge in lockstep with sw.js", () => {
    const pkgJson = JSON.parse(fs.readFileSync(path.join(ROOT, "package.json"), "utf8"));
    const swMod = require(path.join(WEB_POC_DIR, "sw.js"));
    const versionMod = require(path.join(WEB_POC_DIR, "core", "version.js"));

    assert.strictEqual(versionMod.APP_VERSION, pkgJson.version);
    assert.strictEqual(versionMod.SW_CACHE_NAME, swMod.CACHE_NAME);
    assert.ok(/^apps4kids-webpoc-v\d+$/.test(versionMod.SW_CACHE_NAME));
    assert.strictEqual(versionMod.getSwTag("apps4kids-webpoc-v29"), "v29");
    assert.strictEqual(versionMod.getSwTag("custom"), "sw");
    assert.strictEqual(
      versionMod.formatVersionBadge("0.1.0", "apps4kids-webpoc-v29"),
      "v0.1.0 \u00b7 SW v29"
    );
  });

  // 2. Zero external URLs and zero inline style tags/attributes in new core modules
  await runTest("2. core/version.js and core/audio/audio-engine.js contain zero external URLs and zero inline styles", () => {
    const files = [
      path.join(WEB_POC_DIR, "core", "version.js"),
      path.join(WEB_POC_DIR, "core", "audio", "audio-engine.js"),
    ];
    for (const filePath of files) {
      const src = fs.readFileSync(filePath, "utf8");
      assert.strictEqual(/https?:\/\//i.test(src), false, `${filePath} must contain zero external URLs`);
      assert.strictEqual(/<style\b/i.test(src), false, `${filePath} must contain zero <style> tags`);
      assert.strictEqual(/\bstyle\s*=/i.test(src), false, `${filePath} must contain zero inline style= attributes`);
    }
  });

  // 3. Single AudioContext reuse, suspended resume(), and masterGain routing
  await runTest("3. ensureContext() reuses a single AudioContext, resumes when suspended, and wires masterGain", async () => {
    const AudioEngineMod = require(path.join(WEB_POC_DIR, "core", "audio", "audio-engine.js"));
    let createdCount = 0;
    let resumeCount = 0;
    let closeCount = 0;
    let gainDisconnectCount = 0;
    const connectedTargets = [];

    class MockAudioContext {
      constructor() {
        createdCount += 1;
        this.state = "suspended";
        this.destination = { kind: "destination" };
      }
      createGain() {
        return {
          gain: { value: 1 },
          connect: (dest) => connectedTargets.push(dest),
          disconnect: () => {
            gainDisconnectCount += 1;
          },
        };
      }
      async resume() {
        resumeCount += 1;
        this.state = "running";
      }
      close() {
        closeCount += 1;
        this.state = "closed";
      }
    }

    const engine = AudioEngineMod.createAudioEngine({
      AudioContextCtor: MockAudioContext,
    });
    assert.strictEqual(engine.getContext(), null);

    const ctx1 = await engine.ensureContext();
    const ctx2 = await engine.ensureContext();
    assert.strictEqual(createdCount, 1, "AudioContext must be created only once");
    assert.strictEqual(ctx1, ctx2, "ensureContext() must return the same AudioContext instance");
    assert.strictEqual(resumeCount, 1, "Suspended AudioContext must be resumed");
    assert.strictEqual(connectedTargets.length, 1);
    assert.strictEqual(connectedTargets[0], ctx1.destination);

    engine.setMasterVolume(0.8);
    assert.strictEqual(engine.getMasterGain().gain.value, 0.8);
    engine.setMusicDucking(true);
    assert.ok(Math.abs(engine.getMasterGain().gain.value - 0.28) < 1e-6);
    engine.setMusicDucking(false);
    assert.strictEqual(engine.getMasterGain().gain.value, 0.8);

    engine.close();
    assert.strictEqual(gainDisconnectCount, 1);
    assert.strictEqual(closeCount, 1);
    assert.strictEqual(engine.getContext(), null);
  });

  // 4. predecodeSfx() decodes into AudioBuffer and playSfx() routes through masterGain with HTMLAudio fallback
  await runTest("4. predecodeSfx() uses decodeAudioData and playSfx() routes through masterGain with HTMLAudio fallback", async () => {
    const AudioEngineMod = require(path.join(WEB_POC_DIR, "core", "audio", "audio-engine.js"));
    const decodedCalls = [];
    const startedBuffers = [];
    const fallbackPlayed = [];
    let masterGainRef = null;

    class MockAudioContext {
      constructor() {
        this.state = "running";
        this.destination = { kind: "destination" };
      }
      createGain() {
        masterGainRef = {
          gain: { value: 1 },
          connect: () => {},
          disconnect: () => {},
        };
        return masterGainRef;
      }
      async decodeAudioData(buf) {
        decodedCalls.push(buf.byteLength);
        return { decodedBytes: buf.byteLength };
      }
      createBufferSource() {
        const src = {
          buffer: null,
          connectedTo: null,
          connect(dest) {
            this.connectedTo = dest;
          },
          start(when) {
            startedBuffers.push({ buffer: this.buffer, connectedTo: this.connectedTo, when });
          },
        };
        return src;
      }
      close() {}
    }

    class MockAudio {
      constructor(url) {
        this.url = url;
      }
      play() {
        fallbackPlayed.push(this.url);
        return Promise.resolve();
      }
      pause() {}
      addEventListener() {}
    }

    const mockFetch = async (url) => {
      if (url.includes("bop.wav")) {
        return { ok: true, arrayBuffer: async () => new Uint8Array([1, 2, 3, 4]).buffer };
      }
      return { ok: false };
    };

    const manifest = {
      sfx: {
        bop: { path: "assets/audio/sfx/bop.wav" },
        fallback_only: { path: "assets/audio/sfx/missing.wav" },
      },
    };

    const engine = AudioEngineMod.createAudioEngine({
      AudioContextCtor: MockAudioContext,
      AudioCtor: MockAudio,
      fetchFn: mockFetch,
    });

    await engine.ensureContext();
    await engine.predecodeSfx(manifest);
    assert.deepStrictEqual(decodedCalls, [4]);

    engine.playSfx("bop", manifest);
    assert.strictEqual(startedBuffers.length, 1);
    assert.strictEqual(startedBuffers[0].connectedTo, masterGainRef);
    assert.strictEqual(startedBuffers[0].when, 0);

    engine.playSfx("fallback_only", manifest);
    assert.deepStrictEqual(fallbackPlayed, ["../assets/audio/sfx/missing.wav"]);
  });

  // 5. playSequence() cancellation via isCancelled hook and clean stopPlayback()/close()
  await runTest("5. playSequence() honors onGateChange and aborts cleanly on cancellation or close()", async () => {
    const AudioEngineMod = require(path.join(WEB_POC_DIR, "core", "audio", "audio-engine.js"));
    const playedUrls = [];
    const gateEvents = [];
    const pendingAudio = [];

    class MockAudio {
      constructor(url) {
        this.url = url;
        this.listeners = {};
        this.paused = false;
      }
      addEventListener(type, fn) {
        this.listeners[type] = fn;
      }
      play() {
        playedUrls.push(this.url);
        pendingAudio.push(this);
        return Promise.resolve();
      }
      pause() {
        this.paused = true;
      }
      triggerEnded() {
        if (this.listeners.ended) this.listeners.ended();
      }
    }

    const manifest = {
      prompts: { hint_try_saying: { path: "assets/audio/prompts/hint.wav" } },
      items: { "num-1": { audio: "assets/audio/items/num-1.wav" } },
    };

    const engine = AudioEngineMod.createAudioEngine({ AudioCtor: MockAudio });
    let cancelled = false;

    const seqPromise = engine.playSequence(
      ["prompt:hint_try_saying", "item:num-1"],
      manifest,
      {
        isCancelled: () => cancelled,
        onGateChange: (gated) => gateEvents.push(gated),
      }
    );

    // Wait a microtask for first clip to start
    await Promise.resolve();
    assert.deepStrictEqual(gateEvents, [true]);
    assert.deepStrictEqual(playedUrls, ["../assets/audio/prompts/hint.wav"]);

    // Cancel mid-sequence and close -> pending playAudioRel Promise must resolve without starting clip 2
    cancelled = true;
    engine.close();
    const completed = await seqPromise;
    assert.strictEqual(completed, false);
    assert.strictEqual(pendingAudio[0].paused, true);
    assert.deepStrictEqual(playedUrls, ["../assets/audio/prompts/hint.wav"]);
  });

  // 6. WebKit "interrupted" AudioContext resume in ensureContext(), non-blocking resume in playSfx(), and suspendContext()
  await runTest("6. ensureContext() and playSfx() resume WebKit 'interrupted' AudioContext and suspendContext() suspends cleanly", async () => {
    const AudioEngineMod = require(path.join(WEB_POC_DIR, "core", "audio", "audio-engine.js"));
    let resumeCount = 0;
    let suspendCount = 0;
    let startedCount = 0;

    class MockInterruptedAudioContext {
      constructor() {
        this.state = "interrupted";
        this.destination = { kind: "destination" };
      }
      createGain() {
        return { gain: { value: 1 }, connect() {}, disconnect() {} };
      }
      async decodeAudioData() {
        return { decoded: true };
      }
      createBufferSource() {
        return {
          buffer: null,
          connect() {},
          start() {
            startedCount += 1;
          },
        };
      }
      async resume() {
        resumeCount += 1;
        this.state = "running";
      }
      async suspend() {
        suspendCount += 1;
        this.state = "suspended";
      }
      close() {}
    }

    const engine = AudioEngineMod.createAudioEngine({
      AudioContextCtor: MockInterruptedAudioContext,
      fetchFn: async () => ({ ok: true, arrayBuffer: async () => new Uint8Array([1, 2, 3, 4]).buffer }),
    });

    const ctx = await engine.ensureContext();
    assert.strictEqual(resumeCount, 1, "ensureContext() must resume when audioCtx.state === 'interrupted'");
    assert.strictEqual(ctx.state, "running");

    const manifest = { sfx: { pop: { path: "assets/audio/sfx/pop.wav" } } };
    await engine.predecodeSfx(manifest);

    // Simulate iOS screen-lock interruption between plays
    ctx.state = "interrupted";
    const played = engine.playSfx("pop", manifest);
    assert.strictEqual(played, true);
    assert.strictEqual(resumeCount, 2, "playSfx() must attempt non-blocking resume when AudioContext is not running");
    assert.strictEqual(startedCount, 1);

    // suspendContext() must suspend a running context without throwing
    assert.strictEqual(typeof engine.suspendContext, "function", "audioEngine must expose suspendContext()");
    ctx.state = "running";
    await engine.suspendContext();
    assert.strictEqual(suspendCount, 1);
    assert.strictEqual(ctx.state, "suspended");
  });

  // 7. getMasterVolume(), clamping, HTMLAudioElement SFX volume scaling, and unattenuated spoken prompts
  await runTest("7. getMasterVolume(), setMasterVolume() clamping, HTMLAudioElement playSfx() scaling, and unattenuated playAudioRel()", async () => {
    const AudioEngineMod = require(path.join(WEB_POC_DIR, "core", "audio", "audio-engine.js"));
    let masterGainRef = null;
    const createdAudios = [];

    class MockAudioContext {
      constructor() {
        this.state = "running";
        this.destination = { kind: "destination" };
      }
      createGain() {
        masterGainRef = {
          gain: { value: 1 },
          connect() {},
          disconnect() {},
        };
        return masterGainRef;
      }
      close() {}
    }

    class MockAudio {
      constructor(url) {
        this.url = url;
        this.volume = 1.0;
        this.playCalled = false;
        this.listeners = {};
        createdAudios.push(this);
      }
      addEventListener(type, fn) {
        this.listeners[type] = fn;
      }
      play() {
        this.playCalled = true;
        if (this.listeners.ended) {
          Promise.resolve().then(() => this.listeners.ended());
        }
        return Promise.resolve();
      }
      pause() {}
    }

    const engine = AudioEngineMod.createAudioEngine({
      AudioContextCtor: MockAudioContext,
      AudioCtor: MockAudio,
    });

    assert.strictEqual(engine.getMasterVolume(), 1.0, "Initial master volume must be 1.0");
    await engine.ensureContext();

    engine.setMasterVolume(0.4);
    assert.strictEqual(engine.getMasterVolume(), 0.4);
    assert.strictEqual(masterGainRef.gain.value, 0.4);

    const manifest = {
      sfx: { pop: { path: "assets/audio/sfx/pop.wav" } },
    };

    const playedAt40 = engine.playSfx("pop", manifest);
    assert.strictEqual(playedAt40, true);
    assert.strictEqual(createdAudios.length, 1);
    assert.strictEqual(createdAudios[0].volume, 0.4, "HTMLAudioElement playSfx() fallback must apply masterVolume");
    assert.strictEqual(createdAudios[0].playCalled, true);

    // Spoken prompt must NOT be attenuated by masterVolume (SFX-only scope)
    await engine.playAudioRel("assets/audio/prompts/round_start.wav");
    assert.strictEqual(createdAudios.length, 2);
    assert.strictEqual(createdAudios[1].volume, 1.0, "playAudioRel() spoken prompts must remain at full volume");

    // Clamping out-of-range values
    engine.setMasterVolume(-0.5);
    assert.strictEqual(engine.getMasterVolume(), 0);
    assert.strictEqual(masterGainRef.gain.value, 0);

    // Muted playSfx() fallback skips playback cleanly while returning true
    const playedMuted = engine.playSfx("pop", manifest);
    assert.strictEqual(playedMuted, true);
    assert.strictEqual(createdAudios.length, 3);
    assert.strictEqual(createdAudios[2].volume, 0);
    assert.strictEqual(createdAudios[2].playCalled, false, "Muted playSfx() fallback must skip audio.play()");

    engine.setMasterVolume(2.5);
    assert.strictEqual(engine.getMasterVolume(), 1.0);
    assert.strictEqual(masterGainRef.gain.value, 1.0);
  });

  console.log("ALL 7 AUDIO ENGINE TESTS PASSED.");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
