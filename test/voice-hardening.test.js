#!/usr/bin/env node
"use strict";

const assert = require("assert");
const fs = require("fs");
const path = require("path");
const { execFileSync } = require("child_process");

const ROOT = path.resolve(__dirname, "..");
const SPIKE_DIR = path.join(ROOT, "web-poc", "spike-voice");
const WEB_POC_DIR = path.join(ROOT, "web-poc");

// 1. AudioWorklet processor exists and registers apps4kids-pcm-capture
{
  const workletPath = path.join(SPIKE_DIR, "pcm-worklet.js");
  assert.ok(fs.existsSync(workletPath), "Missing web-poc/spike-voice/pcm-worklet.js");
  const workletSrc = fs.readFileSync(workletPath, "utf8");
  assert.ok(workletSrc.includes("AudioWorkletProcessor"), "Worklet must extend AudioWorkletProcessor");
  assert.ok(workletSrc.includes("apps4kids-pcm-capture"), "Worklet must register apps4kids-pcm-capture");
}

// 2. Quiet-window false-positive logic in calibration.js
{
  const cal = require(path.join(SPIKE_DIR, "calibration.js"));
  assert.strictEqual(typeof cal.isQuietWindowFalsePositive, "function");
  assert.strictEqual(cal.isQuietWindowFalsePositive(true, 0, 5000, 2000), false, "Active speech is not a quiet-window FP");
  assert.strictEqual(cal.isQuietWindowFalsePositive(false, 0, 5000, 2000), true, "Pre-speech recognition is a quiet-window FP");
  assert.strictEqual(cal.isQuietWindowFalsePositive(false, 4000, 5500, 2000), false, "Within 2000ms after speech end is not a quiet-window FP");
  assert.strictEqual(cal.isQuietWindowFalsePositive(false, 4000, 6001, 2000), true, "More than 2000ms after speech end while silent is a quiet-window FP");
}

// 3. Local HTTPS CLI arg parsing & exports in both servers
{
  const pocServer = require(path.join(ROOT, "scripts", "serve-web-poc.js"));
  const spikeServer = require(path.join(ROOT, "scripts", "serve-voice-spike.js"));

  for (const mod of [pocServer, spikeServer]) {
    assert.strictEqual(typeof mod.parseServerArgs, "function");
    assert.strictEqual(typeof mod.createServerInstance, "function");
    assert.strictEqual(typeof mod.getLanAddresses, "function");

    const httpCfg = mod.parseServerArgs([], {});
    assert.strictEqual(httpCfg.httpsEnabled, false);

    const tlsCfg = mod.parseServerArgs(["--cert", "a.pem", "--key", "b.pem", "--port", "9443"], {});
    assert.strictEqual(tlsCfg.httpsEnabled, true);
    assert.strictEqual(tlsCfg.certPath, "a.pem");
    assert.strictEqual(tlsCfg.keyPath, "b.pem");
    assert.strictEqual(tlsCfg.port, 9443);

    const defaultHttpsCfg = mod.parseServerArgs(["--https"], {});
    assert.strictEqual(defaultHttpsCfg.httpsEnabled, true);
    assert.ok(defaultHttpsCfg.certPath.endsWith("dev-cert.pem"));
    assert.ok(defaultHttpsCfg.keyPath.endsWith("dev-key.pem"));

    assert.throws(() => mod.parseServerArgs(["--cert", "only-cert.pem"], {}), /requires both/);
  }
}

// 4. AudioWorkletNode, reusable buffer, SFX pre-decoding, SW precache & zero external runtime URLs
{
  const spikeApp = fs.readFileSync(path.join(SPIKE_DIR, "app.js"), "utf8");
  assert.ok(spikeApp.includes("AudioWorkletNode"), "spike-voice/app.js must use AudioWorkletNode");
  assert.ok(spikeApp.includes("isQuietWindowFalsePositive"), "spike-voice/app.js must use isQuietWindowFalsePositive");
  assert.ok(spikeApp.includes("reusableBuf16"), "spike-voice/app.js must reuse 16 kHz AudioBuffer");

  const voiceControllerSrc = fs.readFileSync(path.join(WEB_POC_DIR, "core", "voice", "voice-controller.js"), "utf8");
  const audioEngineSrc = fs.readFileSync(path.join(WEB_POC_DIR, "core", "audio", "audio-engine.js"), "utf8");
  assert.ok(voiceControllerSrc.includes("AudioWorkletNode"), "core/voice/voice-controller.js must use AudioWorkletNode");
  assert.ok(audioEngineSrc.includes("decodeAudioData"), "core/audio/audio-engine.js must pre-decode SFX into AudioBuffer");
  assert.ok(voiceControllerSrc.includes("reusableBuf16"), "core/voice/voice-controller.js must reuse 16 kHz AudioBuffer");

  const voskAdapter = fs.readFileSync(path.join(SPIKE_DIR, "vosk-adapter.js"), "utf8");
  assert.ok(voskAdapter.includes("tryLoadLocalVoskScript"), "vosk-adapter.js must auto-load local vendor/vosk/vosk.js when staged");

  const spikeSw = fs.readFileSync(path.join(SPIKE_DIR, "sw.js"), "utf8");
  assert.ok(spikeSw.includes("./pcm-worklet.js"), "spike-voice/sw.js must precache pcm-worklet.js");

  const pocSwMod4 = require(path.join(WEB_POC_DIR, "sw.js"));
  assert.ok(pocSwMod4.PRECACHE_ASSETS.includes("./spike-voice/pcm-worklet.js"), "web-poc/sw.js must precache pcm-worklet.js");

  const runtimeFiles = [
    "web-poc/spike-voice/pcm-worklet.js",
    "web-poc/spike-voice/calibration.js",
    "web-poc/spike-voice/vosk-adapter.js",
    "web-poc/spike-voice/app.js",
    "web-poc/spike-voice/sw.js",
    "web-poc/core/voice/voice-controller.js",
    "web-poc/games/whack-a-mole/app.js",
    "web-poc/sw.js",
  ];
  for (const rel of runtimeFiles) {
    const text = fs.readFileSync(path.join(ROOT, rel), "utf8");
    const externalUrlMatch = text.match(/https?:\/\/[^\s"'`<>]+/i);
    assert.strictEqual(
      externalUrlMatch,
      null,
      `Disallowed external runtime URL in ${rel}: ${externalUrlMatch ? externalUrlMatch[0] : ""}`
    );
  }
}

// 5. Dev-only staging helper & .gitignore hygiene
{
  const stageMod = require(path.join(ROOT, "scripts", "stage-live-test.js"));
  assert.ok(Array.isArray(stageMod.VOSK_ASSETS) && stageMod.VOSK_ASSETS.length === 2);
  for (const asset of stageMod.VOSK_ASSETS) {
    assert.strictEqual(asset.license, "Apache-2.0");
    assert.ok(!/zamia/i.test(asset.url), "Must never reference LGPL zamia model");
  }
  const dryOut = execFileSync(process.execPath, [path.join(ROOT, "scripts", "stage-live-test.js"), "--dry-run"], {
    encoding: "utf8",
  });
  assert.ok(dryOut.includes("STAGE LIVE TEST DRY-RUN:"), "Dry-run must print summary offline");

  const gitignore = fs.readFileSync(path.join(ROOT, ".gitignore"), "utf8");
  assert.ok(gitignore.includes("web-poc/spike-voice/vendor/"), ".gitignore must ignore staged Vosk vendor binaries");
  assert.ok(gitignore.includes(".certs/"), ".gitignore must ignore local dev TLS certs");
}

// 6. Vosk blob: Web Worker CSP allowance (strictly offline) & graceful createModel() fallback
(async () => {
  for (const rel of ["web-poc/index.html", "web-poc/spike-voice/index.html"]) {
    const html = fs.readFileSync(path.join(ROOT, rel), "utf8");
    assert.ok(html.includes("default-src 'self'"), `${rel} CSP must lock default-src to 'self'`);
    assert.ok(html.includes("connect-src 'self'"), `${rel} CSP must lock connect-src to 'self'`);
    assert.ok(html.includes("worker-src 'self' blob:"), `${rel} CSP must allow same-origin and blob: workers`);
    assert.ok(
      html.includes("script-src 'self' 'wasm-unsafe-eval' 'unsafe-eval'"),
      `${rel} CSP must include 'unsafe-eval' for local vosk-browser Emscripten blob: worker`
    );
    assert.ok(
      /vosk-browser/i.test(html) && /WKWebView/i.test(html),
      `${rel} must document the temporary web-PoC vosk-browser CSP exception`
    );
    const externalUrlMatch = html.match(/https?:\/\/[^\s"'`<>]+/i);
    assert.strictEqual(
      externalUrlMatch,
      null,
      `Disallowed external runtime URL in ${rel}: ${externalUrlMatch ? externalUrlMatch[0] : ""}`
    );
  }

  const webPocHtml = fs.readFileSync(path.join(WEB_POC_DIR, "index.html"), "utf8");
  assert.ok(
    webPocHtml.includes('id="calibError"') && webPocHtml.includes('role="alert"'),
    "web-poc/index.html must include #calibError alert banner for Mic Check fallback"
  );

  const hostApp = fs.readFileSync(path.join(WEB_POC_DIR, "core", "shell", "host.js"), "utf8");
  assert.ok(
    hostApp.includes("calibError") && hostApp.includes("fallbackReason"),
    "core/shell/host.js must surface recognizer.fallbackReason in #calibError"
  );

  const voskAdapterSrc = fs.readFileSync(path.join(SPIKE_DIR, "vosk-adapter.js"), "utf8");
  assert.ok(
    !voskAdapterSrc.includes('method: "HEAD"'),
    "vosk-adapter.js must not issue a HEAD cache-size probe that triggers net::ERR_ABORTED"
  );

  // Verify createOfflineRecognizer catches Vosk.createModel() rejections and activates dry-run fallback
  delete require.cache[require.resolve(path.join(SPIKE_DIR, "vosk-adapter.js"))];
  const prevVosk = globalThis.Vosk;
  const statuses = [];
  const heard = [];
  try {
    globalThis.Vosk = {
      createModel: async () => {
        throw new EvalError("Simulated CSP EvalError inside blob: worker");
      },
    };
    require(path.join(SPIKE_DIR, "vosk-adapter.js"));
    const adapter = globalThis.Apps4KidsVoskAdapter;
    const rec = await adapter.createOfflineRecognizer({
      grammar: ["red", "two", "blue", "[unk]"],
      onStatus: (msg) => statuses.push(msg),
      onResult: (payload) => heard.push(payload.text),
    });
    assert.strictEqual(rec.mode, "dry-run", "Failed createModel() must fall back to dry-run mode");
    assert.ok(
      typeof rec.fallbackReason === "string" && rec.fallbackReason.includes("Simulated CSP EvalError"),
      "Dry-run fallback must expose fallbackReason"
    );
    assert.ok(
      statuses.some((s) => /Dry-Run/i.test(s) && /Simulated CSP EvalError/.test(s)),
      "onStatus must report the caught createModel() failure and dry-run fallback"
    );
    rec.simulateWord("red");
    assert.deepStrictEqual(heard, ["red"], "Dry-run fallback simulateWord() must emit onResult");
    rec.terminate();
  } finally {
    if (typeof prevVosk === "undefined") {
      delete globalThis.Vosk;
    } else {
      globalThis.Vosk = prevVosk;
    }
  }

  // 7. CSS [hidden] attribute enforcement over dry-run simulator bars (.sim-bar / .dry-run)
  {
    const webPocCss = fs.readFileSync(path.join(WEB_POC_DIR, "core", "shell.css"), "utf8");
    const spikeCss = fs.readFileSync(path.join(SPIKE_DIR, "styles.css"), "utf8");

    assert.ok(
      /\[hidden\][^{]*\{[^}]*display\s*:\s*none\s*!important\s*;/s.test(webPocCss),
      "web-poc/core/shell.css must enforce [hidden] { display: none !important; }"
    );
    assert.ok(
      /\.sim-bar:not\(\[hidden\]\)\s*\{[^}]*display\s*:\s*flex\s*;/s.test(webPocCss),
      "web-poc/core/shell.css must scope .sim-bar flex display with :not([hidden])"
    );
    assert.ok(
      !/(^|\n)\s*\.sim-bar\s*\{/m.test(webPocCss),
      "web-poc/core/shell.css must not define an unscoped .sim-bar rule that overrides [hidden]"
    );

    assert.ok(
      /\[hidden\][^{]*\{[^}]*display\s*:\s*none\s*!important\s*;/s.test(spikeCss),
      "web-poc/spike-voice/styles.css must enforce [hidden] { display: none !important; }"
    );
    assert.ok(
      /\.dry-run:not\(\[hidden\]\)\s*\{[^}]*display\s*:\s*flex\s*;/s.test(spikeCss),
      "web-poc/spike-voice/styles.css must scope .dry-run flex display with :not([hidden])"
    );
    assert.ok(
      !/(^|\n)\s*\.dry-run\s*\{/m.test(spikeCss),
      "web-poc/spike-voice/styles.css must not define an unscoped .dry-run rule that overrides [hidden]"
    );

    for (const [rel, css] of [
      ["web-poc/core/shell.css", webPocCss],
      ["web-poc/spike-voice/styles.css", spikeCss],
    ]) {
      const externalUrlMatch = css.match(/https?:\/\/[^\s"'`<>)]+/i);
      assert.strictEqual(
        externalUrlMatch,
        null,
        `Disallowed external runtime URL in ${rel}: ${externalUrlMatch ? externalUrlMatch[0] : ""}`
      );
    }

    const pocHtml = fs.readFileSync(path.join(WEB_POC_DIR, "index.html"), "utf8");
    assert.ok(
      /<div[^>]*id="calibDryRunBar"[^>]*class="sim-bar"[^>]*\bhidden\b/i.test(pocHtml),
      "web-poc/index.html must keep #calibDryRunBar hidden on initial load"
    );
    assert.ok(
      /<div[^>]*id="gameDryRunBar"[^>]*class="sim-bar"[^>]*\bhidden\b/i.test(pocHtml),
      "web-poc/index.html must keep #gameDryRunBar hidden on initial load"
    );

    const spikeHtml = fs.readFileSync(path.join(SPIKE_DIR, "index.html"), "utf8");
    assert.ok(
      /<div[^>]*id="dryRunBar"[^>]*class="dry-run"[^>]*\bhidden\b/i.test(spikeHtml),
      "web-poc/spike-voice/index.html must keep #dryRunBar hidden on initial load"
    );
  }

  // 8. Manifest-driven SW precaching, CI-safe optional Vosk caching, prefix-scoped cache cleanup & honest Airplane Mode UI
  {
    const pocSwMod = require(path.join(WEB_POC_DIR, "sw.js"));
    const spikeSwMod = require(path.join(SPIKE_DIR, "sw.js"));

    const versionMod = require(path.join(WEB_POC_DIR, "core", "version.js"));
    const EXPECTED_POC_CACHE = pocSwMod.CACHE_NAME;
    assert.strictEqual(pocSwMod.CACHE_PREFIX, "apps4kids-webpoc-");
    assert.ok(/^apps4kids-webpoc-v\d+$/.test(EXPECTED_POC_CACHE), "web-poc/sw.js CACHE_NAME must follow apps4kids-webpoc-v<N>");
    assert.strictEqual(versionMod.SW_CACHE_NAME, EXPECTED_POC_CACHE, "core/version.js SW_CACHE_NAME must match web-poc/sw.js CACHE_NAME");
    assert.ok(
      pocSwMod.PRECACHE_ASSETS.includes("./shared/critters.js"),
      "web-poc/sw.js PRECACHE_ASSETS must include ./shared/critters.js"
    );
    assert.ok(
      pocSwMod.PRECACHE_ASSETS.includes("./shared/concept-key.js"),
      "web-poc/sw.js PRECACHE_ASSETS must include ./shared/concept-key.js"
    );
    assert.ok(
      pocSwMod.PRECACHE_ASSETS.includes("./shared/coordinate-grid.js"),
      "web-poc/sw.js PRECACHE_ASSETS must include ./shared/coordinate-grid.js"
    );
    assert.ok(
      pocSwMod.PRECACHE_ASSETS.includes("./games/whack-a-mole/critters.js"),
      "web-poc/sw.js PRECACHE_ASSETS must include ./games/whack-a-mole/critters.js"
    );
    assert.ok(
      pocSwMod.PRECACHE_ASSETS.includes("../preschool-curriculum/core/04_shapes_spatial.json"),
      "web-poc/sw.js PRECACHE_ASSETS must include ../preschool-curriculum/core/04_shapes_spatial.json"
    );
    assert.ok(
      pocSwMod.PRECACHE_ASSETS.includes("./games/stepping-stones/engine.js"),
      "web-poc/sw.js PRECACHE_ASSETS must include ./games/stepping-stones/engine.js"
    );
    assert.ok(
      pocSwMod.PRECACHE_ASSETS.includes("./games/stepping-stones/app.js"),
      "web-poc/sw.js PRECACHE_ASSETS must include ./games/stepping-stones/app.js"
    );
    assert.ok(
      pocSwMod.PRECACHE_ASSETS.includes("./games/memory-match/engine.js"),
      "web-poc/sw.js PRECACHE_ASSETS must include ./games/memory-match/engine.js"
    );
    assert.ok(
      pocSwMod.PRECACHE_ASSETS.includes("./games/memory-match/app.js"),
      "web-poc/sw.js PRECACHE_ASSETS must include ./games/memory-match/app.js"
    );
    assert.ok(
      pocSwMod.PRECACHE_ASSETS.includes("./shared/hex-bubble-engine.js"),
      "web-poc/sw.js PRECACHE_ASSETS must include ./shared/hex-bubble-engine.js"
    );
    assert.ok(
      pocSwMod.PRECACHE_ASSETS.includes("./shared/fact-family-rules.js"),
      "web-poc/sw.js PRECACHE_ASSETS must include ./shared/fact-family-rules.js"
    );
    assert.ok(
      pocSwMod.PRECACHE_ASSETS.includes("./games/fact-bubble-shooter/app.js"),
      "web-poc/sw.js PRECACHE_ASSETS must include ./games/fact-bubble-shooter/app.js"
    );
    assert.ok(
      pocSwMod.PRECACHE_ASSETS.includes("./shared/sequence-snake-engine.js"),
      "web-poc/sw.js PRECACHE_ASSETS must include ./shared/sequence-snake-engine.js"
    );
    assert.ok(
      pocSwMod.PRECACHE_ASSETS.includes("./shared/directional-voice.js"),
      "web-poc/sw.js PRECACHE_ASSETS must include ./shared/directional-voice.js"
    );
    assert.ok(
      pocSwMod.PRECACHE_ASSETS.includes("./games/sequence-snake/app.js"),
      "web-poc/sw.js PRECACHE_ASSETS must include ./games/sequence-snake/app.js"
    );
    assert.ok(
      pocSwMod.PRECACHE_ASSETS.includes("./shared/api-key-store.js"),
      "web-poc/sw.js PRECACHE_ASSETS must include ./shared/api-key-store.js"
    );
    assert.ok(
      pocSwMod.PRECACHE_ASSETS.includes("./shared/mic-rhythm.js"),
      "web-poc/sw.js PRECACHE_ASSETS must include ./shared/mic-rhythm.js"
    );
    assert.ok(
      pocSwMod.PRECACHE_ASSETS.includes("./games/rhythm-match/engine.js"),
      "web-poc/sw.js PRECACHE_ASSETS must include ./games/rhythm-match/engine.js"
    );
    assert.ok(
      pocSwMod.PRECACHE_ASSETS.includes("./games/rhythm-match/app.js"),
      "web-poc/sw.js PRECACHE_ASSETS must include ./games/rhythm-match/app.js"
    );
    assert.strictEqual(
      pocSwMod.PRECACHE_ASSETS.includes("./config.local.js"),
      false,
      "web-poc/sw.js PRECACHE_ASSETS must NOT include ./config.local.js"
    );
    assert.strictEqual(spikeSwMod.CACHE_PREFIX, "apps4kids-gate0-voice-");
    assert.strictEqual(spikeSwMod.CACHE_NAME, "apps4kids-gate0-voice-v3");
    assert.ok(
      !spikeSwMod.PRECACHE_ASSETS.includes("./"),
      "spike-voice/sw.js must precache ./index.html rather than bare ./ so serve:poc never 404s on directory path"
    );

    const realManifest = JSON.parse(
      fs.readFileSync(path.join(ROOT, "assets", "manifest.json"), "utf8")
    );
    const extracted = pocSwMod.extractManifestAssetUrls(realManifest, "../");
    assert.strictEqual(new Set(extracted).size, extracted.length, "Extracted manifest URLs must be deduplicated");
    assert.ok(
      extracted.every((u) => !/^https?:\/\//i.test(u)),
      "Extracted manifest URLs must never include external HTTP(S) URLs"
    );

    for (const sfxFile of ["bop.wav", "pop_up.wav", "duck_down.wav", "round_win.wav"]) {
      assert.ok(
        extracted.includes(`../assets/audio/sfx/${sfxFile}`),
        `Manifest precache list must include SFX ${sfxFile}`
      );
    }
    const promptUrls = extracted.filter((u) => u.startsWith("../assets/audio/prompts/") && u.endsWith(".wav"));
    const svgUrls = extracted.filter((u) => u.startsWith("../assets/visuals/") && u.endsWith(".svg"));
    const itemWavUrls = extracted.filter((u) => u.startsWith("../assets/audio/items/") && u.endsWith(".wav"));
    assert.ok(promptUrls.length >= 5, `Expected >= 5 prompt WAVs, found ${promptUrls.length}`);
    assert.ok(svgUrls.length >= 130, `Expected >= 130 active domain SVGs, found ${svgUrls.length}`);
    assert.ok(itemWavUrls.length >= 130, `Expected >= 130 active domain item WAVs, found ${itemWavUrls.length}`);
    assert.ok(
      svgUrls.some((u) => u.startsWith("../assets/visuals/04_shapes_spatial/")),
      "Manifest precache list must include 04_shapes_spatial SVGs"
    );
    assert.ok(
      itemWavUrls.some((u) => u.startsWith("../assets/audio/items/04_shapes_spatial/")),
      "Manifest precache list must include 04_shapes_spatial item WAVs"
    );
    const critterWebpUrls = extracted.filter((u) => u.startsWith("../assets/visuals/critters/") && u.endsWith(".webp"));
    assert.strictEqual(
      critterWebpUrls.length,
      20,
      `Manifest precache list must include all 20 critter WebP sprites, found ${critterWebpUrls.length}`
    );

    const filteredExternal = pocSwMod.extractManifestAssetUrls(
      {
        sfx: { bad: { path: "https://evil.example/a.wav" }, good: { path: "assets/audio/sfx/bop.wav" } },
        prompts: {},
        items: {},
      },
      "../"
    );
    assert.deepStrictEqual(
      filteredExternal,
      ["../assets/audio/sfx/bop.wav"],
      "extractManifestAssetUrls must ignore external URLs"
    );

    function createMockCacheStorage(initialKeys) {
      const store = new Map();
      for (const k of initialKeys || []) {
        store.set(k, new Map());
      }
      return {
        store,
        async open(name) {
          if (!store.has(name)) store.set(name, new Map());
          const bucket = store.get(name);
          return {
            async addAll(urls) {
              for (const u of urls) {
                bucket.set(u, { ok: true, status: 200, url: u });
              }
            },
            async put(url, res) {
              bucket.set(url, res);
            },
            async match(url) {
              return bucket.get(url) || undefined;
            },
            async keys() {
              return Array.from(bucket.keys()).map((u) => ({ url: u }));
            },
          };
        },
        async keys() {
          return Array.from(store.keys());
        },
        async delete(name) {
          return store.delete(name);
        },
      };
    }

    function createMockFetch(voskPresent) {
      return async function mockFetch(url) {
        if (url === "../assets/manifest.json") {
          return { ok: true, status: 200, async json() { return realManifest; } };
        }
        if (url.includes("vendor/vosk/")) {
          if (voskPresent) {
            return { ok: true, status: 200, url };
          }
          return { ok: false, status: 404, url };
        }
        return { ok: true, status: 200, url };
      };
    }

    // 8a. web-poc/sw.js CI-safe install (vendor/vosk absent -> 404)
    const ciPocCaches = createMockCacheStorage();
    const ciPocRes = await pocSwMod.precacheAll(ciPocCaches, createMockFetch(false));
    assert.strictEqual(ciPocRes.cacheName, EXPECTED_POC_CACHE);
    assert.strictEqual(ciPocRes.manifestCount, extracted.length);
    assert.strictEqual(ciPocRes.voskCached.length, 0, "Unstaged Vosk files must be skipped gracefully in CI");
    assert.strictEqual(ciPocRes.voskSkipped.length, 2);
    const ciPocBucket = ciPocCaches.store.get(EXPECTED_POC_CACHE);
    assert.ok(ciPocBucket.has("../assets/audio/sfx/bop.wav"), "SFX WAV must be cached");
    assert.ok(ciPocBucket.has("../assets/audio/sfx/mem_col_lock.wav"), "Memory Match col_lock SFX WAV must be cached");
    assert.ok(ciPocBucket.has("../assets/audio/sfx/mem_row_lock.wav"), "Memory Match row_lock SFX WAV must be cached");
    assert.ok(ciPocBucket.has("../assets/audio/sfx/mem_card_flip.wav"), "Memory Match card_flip SFX WAV must be cached");
    assert.ok(ciPocBucket.has("../assets/audio/sfx/mem_pair_match.wav"), "Memory Match pair_match SFX WAV must be cached");
    assert.ok(ciPocBucket.has("../assets/audio/sfx/mem_mismatch.wav"), "Memory Match mismatch SFX WAV must be cached");
    assert.ok(ciPocBucket.has("../assets/audio/sfx/mem_round_win.wav"), "Memory Match round_win SFX WAV must be cached");
    assert.ok(ciPocBucket.has("../assets/audio/sfx/river_hop.wav"), "River hop SFX WAV must be cached");
    assert.ok(ciPocBucket.has("../assets/audio/sfx/river_splash.wav"), "River splash SFX WAV must be cached");
    assert.ok(ciPocBucket.has("../assets/audio/sfx/river_cheer.wav"), "River cheer SFX WAV must be cached");
    assert.ok(ciPocBucket.has("../assets/audio/sfx/bubble_aim_tick.wav"), "Fact Bubbles aim_tick SFX WAV must be cached");
    assert.ok(ciPocBucket.has("../assets/audio/sfx/bubble_edge_bump.wav"), "Fact Bubbles edge_bump SFX WAV must be cached");
    assert.ok(ciPocBucket.has("../assets/audio/sfx/bubble_launch.wav"), "Fact Bubbles launch SFX WAV must be cached");
    assert.ok(ciPocBucket.has("../assets/audio/sfx/bubble_pop_cheer.wav"), "Fact Bubbles pop_cheer SFX WAV must be cached");
    assert.ok(ciPocBucket.has("../assets/audio/sfx/bubble_cascade_drop.wav"), "Fact Bubbles cascade_drop SFX WAV must be cached");
    assert.ok(ciPocBucket.has("../assets/audio/sfx/bubble_board_clear.wav"), "Fact Bubbles board_clear SFX WAV must be cached");
    assert.ok(ciPocBucket.has("../assets/audio/sfx/snake_bite_1.wav"), "Sequence Snake bite_1 SFX WAV must be cached");
    assert.ok(ciPocBucket.has("../assets/audio/sfx/snake_bite_2.wav"), "Sequence Snake bite_2 SFX WAV must be cached");
    assert.ok(ciPocBucket.has("../assets/audio/sfx/snake_bite_3.wav"), "Sequence Snake bite_3 SFX WAV must be cached");
    assert.ok(ciPocBucket.has("../assets/audio/sfx/snake_munch_complete.wav"), "Sequence Snake munch_complete SFX WAV must be cached");
    assert.ok(ciPocBucket.has("../assets/audio/sfx/snake_wrong_boop.wav"), "Sequence Snake wrong_boop SFX WAV must be cached");
    assert.ok(ciPocBucket.has("../assets/audio/sfx/snake_wrap_whoosh.wav"), "Sequence Snake wrap_whoosh SFX WAV must be cached");
    assert.ok(ciPocBucket.has("../assets/audio/sfx/snake_round_win.wav"), "Sequence Snake round_win SFX WAV must be cached");
    assert.ok(ciPocBucket.has("../assets/audio/prompts/trail_num_bigger.wav"), "Trail clue prompt WAV must be cached");
    assert.ok(ciPocBucket.has("./shared/critters.js"), "Shared critters helper must be cached");
    assert.ok(ciPocBucket.has("./shared/concept-key.js"), "Shared concept-key helper must be cached");
    assert.ok(ciPocBucket.has("./shared/coordinate-grid.js"), "Shared coordinate-grid helper must be cached");
    assert.ok(ciPocBucket.has("./games/whack-a-mole/critters.js"), "Whack-a-Mole critters helper must be cached");
    assert.ok(ciPocBucket.has("./games/stepping-stones/engine.js"), "Stepping-stones engine must be cached");
    assert.ok(ciPocBucket.has("./games/stepping-stones/app.js"), "Stepping-stones app must be cached");
    assert.ok(ciPocBucket.has("./games/memory-match/engine.js"), "Memory-match engine must be cached");
    assert.ok(ciPocBucket.has("./games/memory-match/app.js"), "Memory-match app must be cached");
    assert.ok(ciPocBucket.has("./shared/hex-bubble-engine.js"), "Hex bubble engine must be cached");
    assert.ok(ciPocBucket.has("./shared/fact-family-rules.js"), "Fact family rules must be cached");
    assert.ok(ciPocBucket.has("./games/fact-bubble-shooter/app.js"), "Fact bubble shooter app must be cached");
    assert.ok(ciPocBucket.has("./shared/sequence-snake-engine.js"), "Sequence snake engine must be cached");
    assert.ok(ciPocBucket.has("./shared/directional-voice.js"), "Directional voice parser must be cached");
    assert.ok(ciPocBucket.has("./games/sequence-snake/app.js"), "Sequence snake app must be cached");
    assert.ok(ciPocBucket.has("./shared/api-key-store.js"), "API key store must be cached");
    assert.ok(ciPocBucket.has("./shared/mic-rhythm.js"), "Mic rhythm detector must be cached");
    assert.ok(ciPocBucket.has("./games/rhythm-match/engine.js"), "Rhythm match engine must be cached");
    assert.ok(ciPocBucket.has("./games/rhythm-match/app.js"), "Rhythm match app must be cached");
    assert.ok(ciPocBucket.has(svgUrls[0]), "Active item SVG must be cached");
    assert.ok(ciPocBucket.has(itemWavUrls[0]), "Active item WAV must be cached");
    for (const critterUrl of critterWebpUrls) {
      assert.ok(ciPocBucket.has(critterUrl), `Critter sprite must be cached: ${critterUrl}`);
    }

    // 8b. web-poc/sw.js staged live install (vendor/vosk present -> 200)
    const stagedPocCaches = createMockCacheStorage();
    const stagedPocRes = await pocSwMod.precacheAll(stagedPocCaches, createMockFetch(true));
    assert.strictEqual(stagedPocRes.voskCached.length, 2, "Staged Vosk assets must be cached when present");
    assert.strictEqual(stagedPocRes.voskSkipped.length, 0);
    const stagedPocBucket = stagedPocCaches.store.get(EXPECTED_POC_CACHE);
    assert.ok(stagedPocBucket.has("./spike-voice/vendor/vosk/vosk.js"));
    assert.ok(stagedPocBucket.has("./spike-voice/vendor/vosk/vosk-model-small-en-us-0.15.tar.gz"));

    // 8c. web-poc/spike-voice/sw.js CI-safe & staged install
    const ciSpikeCaches = createMockCacheStorage();
    const ciSpikeRes = await spikeSwMod.precacheAll(ciSpikeCaches, createMockFetch(false));
    assert.strictEqual(ciSpikeRes.voskCached.length, 0);
    assert.strictEqual(ciSpikeRes.voskSkipped.length, 2);

    const stagedSpikeCaches = createMockCacheStorage();
    const stagedSpikeRes = await spikeSwMod.precacheAll(stagedSpikeCaches, createMockFetch(true));
    assert.strictEqual(stagedSpikeRes.voskCached.length, 2);
    assert.strictEqual(stagedSpikeRes.voskSkipped.length, 0);
    const stagedSpikeBucket = stagedSpikeCaches.store.get("apps4kids-gate0-voice-v3");
    assert.ok(stagedSpikeBucket.has("./vendor/vosk/vosk.js"));
    assert.ok(stagedSpikeBucket.has("./vendor/vosk/vosk-model-small-en-us-0.15.tar.gz"));

    // 8d. Prefix-scoped stale cache cleanup on activate (never clobber sibling SW cache)
    const sharedCaches = createMockCacheStorage([
      "apps4kids-webpoc-v1",
      "apps4kids-webpoc-v2",
      "apps4kids-webpoc-v3",
      "apps4kids-webpoc-v4",
      "apps4kids-webpoc-v5",
      "apps4kids-webpoc-v6",
      "apps4kids-webpoc-v7",
      "apps4kids-webpoc-v8",
      "apps4kids-webpoc-v9",
      "apps4kids-webpoc-v10",
      "apps4kids-webpoc-v11",
      "apps4kids-webpoc-v12",
      "apps4kids-webpoc-v13",
      "apps4kids-webpoc-v14",
      "apps4kids-webpoc-v15",
      "apps4kids-webpoc-v16",
      "apps4kids-webpoc-v17",
      "apps4kids-webpoc-v18",
      "apps4kids-webpoc-v19",
      "apps4kids-webpoc-v20",
      "apps4kids-webpoc-v21",
      "apps4kids-webpoc-v22",
      EXPECTED_POC_CACHE,
      "apps4kids-gate0-voice-v2",
      "apps4kids-gate0-voice-v3",
    ]);
    const pocDeleted = await pocSwMod.cleanupStaleCaches(sharedCaches);
    assert.deepStrictEqual(
      pocDeleted.sort(),
      ["apps4kids-webpoc-v1", "apps4kids-webpoc-v10", "apps4kids-webpoc-v11", "apps4kids-webpoc-v12", "apps4kids-webpoc-v13", "apps4kids-webpoc-v14", "apps4kids-webpoc-v15", "apps4kids-webpoc-v16", "apps4kids-webpoc-v17", "apps4kids-webpoc-v18", "apps4kids-webpoc-v19", "apps4kids-webpoc-v2", "apps4kids-webpoc-v20", "apps4kids-webpoc-v21", "apps4kids-webpoc-v22", "apps4kids-webpoc-v3", "apps4kids-webpoc-v4", "apps4kids-webpoc-v5", "apps4kids-webpoc-v6", "apps4kids-webpoc-v7", "apps4kids-webpoc-v8", "apps4kids-webpoc-v9"]
    );
    assert.ok(sharedCaches.store.has(EXPECTED_POC_CACHE), "Active web-poc cache must be retained");
    assert.ok(sharedCaches.store.has("apps4kids-gate0-voice-v3"), "Sibling spike-voice cache must not be deleted by web-poc SW");

    const spikeDeleted = await spikeSwMod.cleanupStaleCaches(sharedCaches);
    assert.deepStrictEqual(spikeDeleted, ["apps4kids-gate0-voice-v2"]);
    assert.ok(sharedCaches.store.has("apps4kids-gate0-voice-v3"), "Active spike-voice cache must be retained");
    assert.ok(sharedCaches.store.has(EXPECTED_POC_CACHE), "Sibling web-poc cache must not be deleted by spike-voice SW");

    // 8e. Honest offline-ready status UI in core/shell/offline-cache.js and spike-voice/app.js
    const pocCacheSrc = fs.readFileSync(path.join(WEB_POC_DIR, "core", "shell", "offline-cache.js"), "utf8");
    assert.ok(pocCacheSrc.includes("Caching offline pack..."), "core/shell/offline-cache.js must display warming status");
    assert.ok(pocCacheSrc.includes("Ready for Airplane Mode"), "core/shell/offline-cache.js must display Ready for Airplane Mode once verified");
    assert.ok(pocCacheSrc.includes("serviceWorker.ready"), "core/shell/offline-cache.js must await serviceWorker.ready");
    assert.ok(pocCacheSrc.includes("cachesApi.open"), "core/shell/offline-cache.js must verify Cache Storage before showing ready");
    assert.ok(!pocCacheSrc.includes('"Offline ready"'), "core/shell/offline-cache.js must not show premature 'Offline ready' on register()");

    const spikeAppSrc = fs.readFileSync(path.join(SPIKE_DIR, "app.js"), "utf8");
    assert.ok(spikeAppSrc.includes("Caching offline pack..."), "spike-voice/app.js must display warming status");
    assert.ok(spikeAppSrc.includes("Ready for Airplane Mode"), "spike-voice/app.js must display Ready for Airplane Mode once verified");
    assert.ok(spikeAppSrc.includes("navigator.serviceWorker.ready"), "spike-voice/app.js must await navigator.serviceWorker.ready");
    assert.ok(spikeAppSrc.includes("caches.open"), "spike-voice/app.js must verify Cache Storage before showing ready");
    assert.ok(!spikeAppSrc.includes("Service Worker active (offline ready)"), "spike-voice/app.js must not show premature offline ready on register()");
  }

  // 9. Graceful missing local TLS certificate handling in --https servers (Issue #24)
  {
    const os = require("os");
    const { spawnSync } = require("child_process");
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "apps4kids-tls-test-"));
    try {
      const existingCert = path.join(tmpDir, "existing-cert.pem");
      const existingKey = path.join(tmpDir, "existing-key.pem");
      const missingCert = path.join(tmpDir, "missing-cert.pem");
      const missingKey = path.join(tmpDir, "missing-key.pem");
      fs.writeFileSync(existingCert, "DUMMY CERT");
      fs.writeFileSync(existingKey, "DUMMY KEY");

      const servers = [
        {
          name: "serve-web-poc.js",
          scriptPath: path.join(ROOT, "scripts", "serve-web-poc.js"),
          npmScript: "serve:poc",
        },
        {
          name: "serve-voice-spike.js",
          scriptPath: path.join(ROOT, "scripts", "serve-voice-spike.js"),
          npmScript: "serve:spike",
        },
      ];

      for (const srv of servers) {
        const mod = require(srv.scriptPath);
        assert.strictEqual(
          typeof mod.validateTlsCertFiles,
          "function",
          `${srv.name} must export validateTlsCertFiles`
        );
        assert.strictEqual(
          mod.validateTlsCertFiles(existingCert, existingKey),
          null,
          `${srv.name} validateTlsCertFiles must return null when both files exist`
        );

        // 9a. Programmatic createServerInstance throws TLS_CERT_MISSING without ENOENT
        assert.throws(
          () =>
            mod.createServerInstance({
              httpsEnabled: true,
              certPath: missingCert,
              keyPath: missingKey,
            }),
          (err) =>
            err &&
            err.code === "TLS_CERT_MISSING" &&
            err.message.includes(missingCert) &&
            err.message.includes(missingKey) &&
            err.message.includes("winget install FiloSottile.mkcert") &&
            err.message.includes("mkcert -install") &&
            err.message.includes("npm run stage:live") &&
            !/ENOENT/i.test(err.message),
          `${srv.name} createServerInstance must throw TLS_CERT_MISSING with actionable instructions`
        );

        // 9b. CLI with missing --cert and --key exits cleanly with code 1 and no ENOENT stack trace
        const bothMissing = spawnSync(
          process.execPath,
          [srv.scriptPath, "--cert", missingCert, "--key", missingKey],
          { encoding: "utf8" }
        );
        assert.strictEqual(bothMissing.status, 1, `${srv.name} must exit with code 1 when cert & key are missing`);
        assert.ok(bothMissing.stderr.includes(missingCert), `${srv.name} stderr must name missing cert path`);
        assert.ok(bothMissing.stderr.includes(missingKey), `${srv.name} stderr must name missing key path`);
        assert.ok(
          bothMissing.stderr.includes("winget install FiloSottile.mkcert") &&
            bothMissing.stderr.includes("mkcert -install") &&
            bothMissing.stderr.includes("npm run stage:live"),
          `${srv.name} stderr must include Windows mkcert + stage:live setup instructions`
        );
        assert.ok(
          bothMissing.stderr.includes("--cert <path> --key <path>") &&
            bothMissing.stderr.includes(`npm run ${srv.npmScript}`),
          `${srv.name} stderr must include custom --cert/--key and desktop localhost HTTP fallback`
        );
        assert.ok(
          !/ENOENT/i.test(bothMissing.stderr) && !/at Object\.openSync/i.test(bothMissing.stderr),
          `${srv.name} stderr must not leak an unhandled ENOENT stack trace`
        );

        // 9c. CLI with only key missing reports only the missing key path
        const keyOnlyMissing = spawnSync(
          process.execPath,
          [srv.scriptPath, "--cert", existingCert, "--key", missingKey],
          { encoding: "utf8" }
        );
        assert.strictEqual(keyOnlyMissing.status, 1, `${srv.name} must exit with code 1 when key is missing`);
        assert.ok(keyOnlyMissing.stderr.includes(missingKey), `${srv.name} stderr must name missing key path`);
        assert.ok(!keyOnlyMissing.stderr.includes(existingCert), `${srv.name} stderr must not flag existing cert as missing`);
        assert.ok(!/ENOENT/i.test(keyOnlyMissing.stderr), `${srv.name} stderr must not contain ENOENT`);

        // 9d. CLI with only cert missing reports only the missing cert path
        const certOnlyMissing = spawnSync(
          process.execPath,
          [srv.scriptPath, "--cert", missingCert, "--key", existingKey],
          { encoding: "utf8" }
        );
        assert.strictEqual(certOnlyMissing.status, 1, `${srv.name} must exit with code 1 when cert is missing`);
        assert.ok(certOnlyMissing.stderr.includes(missingCert), `${srv.name} stderr must name missing cert path`);
        assert.ok(!certOnlyMissing.stderr.includes(existingKey), `${srv.name} stderr must not flag existing key as missing`);
        assert.ok(!/ENOENT/i.test(certOnlyMissing.stderr), `${srv.name} stderr must not contain ENOENT`);

        // 9e. Default --https CLI check when .certs/dev-cert.pem or .certs/dev-key.pem is absent
        const defaultCert = path.join(ROOT, ".certs", "dev-cert.pem");
        const defaultKey = path.join(ROOT, ".certs", "dev-key.pem");
        if (!fs.existsSync(defaultCert) || !fs.existsSync(defaultKey)) {
          const defaultMissing = spawnSync(process.execPath, [srv.scriptPath, "--https"], {
            encoding: "utf8",
          });
          assert.strictEqual(defaultMissing.status, 1, `${srv.name} --https must exit with code 1 when .certs/ is missing`);
          assert.ok(
            defaultMissing.stderr.includes("dev-cert.pem") || defaultMissing.stderr.includes("dev-key.pem"),
            `${srv.name} --https stderr must name missing default cert/key path`
          );
          assert.ok(!/ENOENT/i.test(defaultMissing.stderr), `${srv.name} --https must not leak ENOENT stack trace`);
        }
      }
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  }

  // 10. Vosk modelUrl same-origin absolute resolution & worker error hardening (Issue #30)
  {
    delete require.cache[require.resolve(path.join(SPIKE_DIR, "vosk-adapter.js"))];
    const prevVosk = globalThis.Vosk;
    const prevLocation = globalThis.location;
    const prevCaches = globalThis.caches;
    try {
      require(path.join(SPIKE_DIR, "vosk-adapter.js"));
      const adapter = globalThis.Apps4KidsVoskAdapter;
      assert.strictEqual(
        typeof adapter.resolveSameOriginUrl,
        "function",
        "vosk-adapter.js must export resolveSameOriginUrl"
      );

      // 10a. Resolves relative modelUrl against /web-poc/index.html and /web-poc/spike-voice/index.html
      globalThis.location = {
        href: "http://127.0.0.1:8444/web-poc/index.html",
        origin: "http://127.0.0.1:8444",
      };
      assert.strictEqual(
        adapter.resolveSameOriginUrl("./spike-voice/vendor/vosk/vosk-model-small-en-us-0.15.tar.gz"),
        "http://127.0.0.1:8444/web-poc/spike-voice/vendor/vosk/vosk-model-small-en-us-0.15.tar.gz",
        "Must resolve /web-poc/index.html relative modelUrl to full same-origin absolute URL"
      );

      globalThis.location = {
        href: "http://127.0.0.1:8444/web-poc/spike-voice/index.html",
        origin: "http://127.0.0.1:8444",
      };
      assert.strictEqual(
        adapter.resolveSameOriginUrl("./vendor/vosk/vosk-model-small-en-us-0.15.tar.gz"),
        "http://127.0.0.1:8444/web-poc/spike-voice/vendor/vosk/vosk-model-small-en-us-0.15.tar.gz",
        "Must resolve /web-poc/spike-voice/index.html relative modelUrl to full same-origin absolute URL"
      );

      // 10b. Rejects cross-origin and protocol-relative external URLs
      assert.throws(
        () => adapter.resolveSameOriginUrl("https://cdn.example.com/vosk-model.tar.gz"),
        /same-origin|external/i,
        "Must reject cross-origin https:// modelUrl"
      );
      assert.throws(
        () => adapter.resolveSameOriginUrl("//cdn.example.com/vosk-model.tar.gz"),
        /same-origin|external/i,
        "Must reject protocol-relative cross-origin modelUrl"
      );

      // 10c. createOfflineRecognizer passes resolved absolute URL to caches.match() and Vosk.createModel()
      let cacheMatchedUrl = null;
      let createModelUrl = null;
      let errorListenerRegistered = false;
      globalThis.caches = {
        match: async (url) => {
          cacheMatchedUrl = url;
          return { headers: { get: () => "4096" } };
        },
      };
      globalThis.Vosk = {
        createModel: async (url) => {
          createModelUrl = url;
          return {
            on(evt) {
              if (evt === "error") errorListenerRegistered = true;
            },
            KaldiRecognizer: function MockRecognizer() {
              this.on = function () {};
              this.acceptWaveform = function () {
                throw new Error("Simulated late worker crash");
              };
              this.remove = function () {};
            },
            terminate() {},
          };
        },
      };

      const okRec = await adapter.createOfflineRecognizer({
        modelUrl: "./vendor/vosk/vosk-model-small-en-us-0.15.tar.gz",
        grammar: ["red", "[unk]"],
      });
      assert.strictEqual(okRec.mode, "vosk-wasm", "Valid same-origin modelUrl must initialize vosk-wasm");
      assert.strictEqual(
        cacheMatchedUrl,
        "http://127.0.0.1:8444/web-poc/spike-voice/vendor/vosk/vosk-model-small-en-us-0.15.tar.gz",
        "caches.match() must receive resolved absolute same-origin URL"
      );
      assert.strictEqual(
        createModelUrl,
        "http://127.0.0.1:8444/web-poc/spike-voice/vendor/vosk/vosk-model-small-en-us-0.15.tar.gz",
        "Vosk.createModel() must receive resolved absolute same-origin URL"
      );
      assert.strictEqual(okRec.modelBytes, 4096, "modelBytes must be read from resolved caches.match() response");
      assert.strictEqual(errorListenerRegistered, true, "Adapter must attach defensive model error listener when available");
      assert.doesNotThrow(
        () => okRec.acceptWaveform({}),
        "acceptWaveform() must catch late worker errors without throwing uncaught exceptions"
      );
      okRec.terminate();

      // 10d. Cross-origin modelUrl falls back to dry-run without calling Vosk.createModel()
      let externalCreateModelCalled = false;
      globalThis.Vosk = {
        createModel: async () => {
          externalCreateModelCalled = true;
          return {};
        },
      };
      const extRec = await adapter.createOfflineRecognizer({
        modelUrl: "https://cdn.example.com/vosk-model.tar.gz",
        grammar: ["red", "[unk]"],
      });
      assert.strictEqual(extRec.mode, "dry-run", "Cross-origin modelUrl must fall back to dry-run");
      assert.strictEqual(externalCreateModelCalled, false, "Cross-origin modelUrl must never call Vosk.createModel()");
      assert.ok(
        typeof extRec.fallbackReason === "string" && /same-origin|external/i.test(extRec.fallbackReason),
        "Cross-origin fallback must expose same-origin rejection reason"
      );

      // 10e. Malformed/incomplete model object returned by createModel() falls back cleanly to dry-run
      let terminatedMalformed = false;
      globalThis.Vosk = {
        createModel: async () => ({
          terminate() {
            terminatedMalformed = true;
          },
        }),
      };
      const badRec = await adapter.createOfflineRecognizer({
        modelUrl: "./vendor/vosk/vosk-model-small-en-us-0.15.tar.gz",
        grammar: ["red", "[unk]"],
      });
      assert.strictEqual(badRec.mode, "dry-run", "Incomplete model without KaldiRecognizer must fall back to dry-run");
      assert.strictEqual(terminatedMalformed, true, "Incomplete model must be terminated on fallback");
    } finally {
      if (typeof prevVosk === "undefined") delete globalThis.Vosk;
      else globalThis.Vosk = prevVosk;
      if (typeof prevLocation === "undefined") delete globalThis.location;
      else globalThis.location = prevLocation;
      if (typeof prevCaches === "undefined") delete globalThis.caches;
      else globalThis.caches = prevCaches;
    }
  }

  // 11. web-poc/sw.js offline navigate fallback, voice-spike shell precaching & #swStatus Vosk-cached differentiation (Issue #32)
  {
    delete require.cache[require.resolve(path.join(WEB_POC_DIR, "sw.js"))];
    const pocSwMod = require(path.join(WEB_POC_DIR, "sw.js"));

    // 11a. web-poc/sw.js precaches spike-voice shell assets so scope "/" SW can serve /web-poc/spike-voice/* offline
    for (const spikeAsset of [
      "./spike-voice/index.html",
      "./spike-voice/styles.css",
      "./spike-voice/manifest.webmanifest",
      "./spike-voice/vocab-matcher.js",
      "./spike-voice/app.js",
    ]) {
      assert.ok(
        pocSwMod.PRECACHE_ASSETS.includes(spikeAsset),
        `web-poc/sw.js PRECACHE_ASSETS must include ${spikeAsset} for offline /web-poc/spike-voice/ navigation`
      );
    }

    // 11b. resolveNavigateFallbackUrl maps "/", "/web-poc/", and "/web-poc/spike-voice/*" deterministically
    assert.strictEqual(
      typeof pocSwMod.resolveNavigateFallbackUrl,
      "function",
      "web-poc/sw.js must export resolveNavigateFallbackUrl"
    );
    assert.strictEqual(
      pocSwMod.resolveNavigateFallbackUrl("/"),
      "./index.html",
      "Root / navigation must fall back to ./index.html"
    );
    assert.strictEqual(
      pocSwMod.resolveNavigateFallbackUrl("/web-poc"),
      "./index.html",
      "/web-poc navigation must fall back to ./index.html"
    );
    assert.strictEqual(
      pocSwMod.resolveNavigateFallbackUrl("/web-poc/"),
      "./index.html",
      "/web-poc/ directory navigation must fall back to ./index.html"
    );
    assert.strictEqual(
      pocSwMod.resolveNavigateFallbackUrl("/web-poc/index.html"),
      "./index.html",
      "/web-poc/index.html navigation must fall back to ./index.html"
    );
    assert.strictEqual(
      pocSwMod.resolveNavigateFallbackUrl("/web-poc/spike-voice/"),
      "./spike-voice/index.html",
      "/web-poc/spike-voice/ navigation must fall back to ./spike-voice/index.html"
    );
    assert.strictEqual(
      pocSwMod.resolveNavigateFallbackUrl("/web-poc/spike-voice/index.html"),
      "./spike-voice/index.html",
      "/web-poc/spike-voice/index.html navigation must fall back to ./spike-voice/index.html"
    );

    // 11c. web-poc/sw.js fetch listener includes mode === "navigate" fallback
    const pocSwSrc = fs.readFileSync(path.join(WEB_POC_DIR, "sw.js"), "utf8");
    assert.ok(
      pocSwSrc.includes('event.request.mode === "navigate"') && pocSwSrc.includes("resolveNavigateFallbackUrl"),
      "web-poc/sw.js fetch handler must use resolveNavigateFallbackUrl when event.request.mode === 'navigate'"
    );

    // 11d. core/shell/offline-cache.js distinguishes Vosk-cached vs. dry-run-only in #swStatus while keeping SW_CACHE_NAME in lockstep
    const offlineCacheSrc11d = fs.readFileSync(path.join(WEB_POC_DIR, "core", "shell", "offline-cache.js"), "utf8");
    const versionMod11d = require(path.join(WEB_POC_DIR, "core", "version.js"));
    assert.strictEqual(
      versionMod11d.SW_CACHE_NAME,
      pocSwMod.CACHE_NAME,
      "core/version.js SW_CACHE_NAME must stay in lockstep with web-poc/sw.js CACHE_NAME"
    );
    assert.ok(
      offlineCacheSrc11d.includes("Apps4KidsVersion"),
      "core/shell/offline-cache.js must consume Apps4KidsVersion"
    );
    assert.ok(
      offlineCacheSrc11d.includes("Ready for Airplane Mode (Vosk cached)"),
      "core/shell/offline-cache.js must report 'Ready for Airplane Mode (Vosk cached)' when optional Vosk assets are cached"
    );
    assert.ok(
      offlineCacheSrc11d.includes("Ready for Airplane Mode (dry-run only)"),
      "core/shell/offline-cache.js must report 'Ready for Airplane Mode (dry-run only)' when only shell/manifest assets are cached"
    );
    assert.ok(
      offlineCacheSrc11d.includes("OPTIONAL_VOSK_URLS") &&
        offlineCacheSrc11d.includes("./spike-voice/vendor/vosk/vosk-model-small-en-us-0.15.tar.gz"),
      "core/shell/offline-cache.js must check OPTIONAL_VOSK_URLS in Cache Storage"
    );
  }

  // 12. Inline data-URI favicon & CSP img-src alignment to eliminate /favicon.ico HTTP 403 (Issue #37)
  {
    for (const rel of ["web-poc/index.html", "web-poc/spike-voice/index.html"]) {
      const html = fs.readFileSync(path.join(ROOT, rel), "utf8");
      assert.ok(
        /<link\s+[^>]*rel="icon"[^>]*href="data:,"[^>]*>/i.test(html),
        `${rel} must declare <link rel="icon" href="data:," /> to prevent origin-root /favicon.ico 403 requests`
      );
      assert.ok(
        html.includes("img-src 'self' data:;"),
        `${rel} CSP must include img-src 'self' data:; so the inline data-URI favicon never triggers a CSP violation`
      );
      const externalUrlMatch = html.match(/https?:\/\/[^\s"'`<>]+/i);
      assert.strictEqual(
        externalUrlMatch,
        null,
        `Disallowed external runtime URL in ${rel}: ${externalUrlMatch ? externalUrlMatch[0] : ""}`
      );
    }
  }

  // 13. Issue #125: MicRhythm isolated capture context with muted zero-gain sink, non-BT selection, and shell.css .chip.active alias
  {
    const micRhythmSrc = fs.readFileSync(path.join(WEB_POC_DIR, "shared", "mic-rhythm.js"), "utf8");
    const shellCssSrc = fs.readFileSync(path.join(WEB_POC_DIR, "core", "shell.css"), "utf8");
    const rhythmAppSrc = fs.readFileSync(path.join(WEB_POC_DIR, "games", "rhythm-match", "app.js"), "utf8");

    assert.ok(
      micRhythmSrc.includes("selectPreferredMicDevice") && micRhythmSrc.includes("enumerateDevices"),
      "web-poc/shared/mic-rhythm.js must implement selectPreferredMicDevice using enumerateDevices"
    );
    assert.ok(
      micRhythmSrc.includes("muteSinkNode") && micRhythmSrc.includes("gain.value = 0"),
      "web-poc/shared/mic-rhythm.js must wire a muted zero-gain sink (gain.value = 0)"
    );
    assert.ok(
      !rhythmAppSrc.includes("micListener.start(sharedCtx"),
      "web-poc/games/rhythm-match/app.js must NOT pass sharedCtx into micListener.start()"
    );
    assert.ok(
      shellCssSrc.includes(".chip.selected") && shellCssSrc.includes(".chip.active"),
      "web-poc/core/shell.css must style both .chip.selected and .chip.active"
    );
  }

  // 14. Tap-first default, #rhythmInputModeList, #rhythmAudioRescueBtn [hidden] hygiene, and localStorage preference helpers
  {
    const indexHtml = fs.readFileSync(path.join(WEB_POC_DIR, "index.html"), "utf8");
    const rhythmCss = fs.readFileSync(path.join(WEB_POC_DIR, "games", "rhythm-match", "styles.css"), "utf8");
    const rhythmAppSrc = fs.readFileSync(path.join(WEB_POC_DIR, "games", "rhythm-match", "app.js"), "utf8");
    const apiKeyStoreSrc = fs.readFileSync(path.join(WEB_POC_DIR, "shared", "api-key-store.js"), "utf8");

    assert.ok(
      indexHtml.includes('id="rhythmInputModeList"'),
      "web-poc/index.html must include #rhythmInputModeList inside #rhythmSetupCard"
    );
    assert.ok(
      rhythmCss.includes(".rhythm-rescue-btn[hidden]"),
      "web-poc/games/rhythm-match/styles.css must hide .rhythm-rescue-btn[hidden]"
    );
    assert.ok(
      rhythmAppSrc.includes("rhythmTapBtn") &&
        rhythmAppSrc.includes("rhythmAudioRescueBtn") &&
        rhythmAppSrc.includes("rhythmDrawerInputToggle"),
      "web-poc/games/rhythm-match/app.js must wire #rhythmTapBtn, #rhythmAudioRescueBtn, and #rhythmDrawerInputToggle"
    );
    assert.ok(
      apiKeyStoreSrc.includes("getRhythmInputMode") &&
        apiKeyStoreSrc.includes("setRhythmInputMode") &&
        apiKeyStoreSrc.includes("getRhythmMicDeviceId") &&
        apiKeyStoreSrc.includes("getRhythmGrooveId") &&
        apiKeyStoreSrc.includes("getRhythmTempoMode"),
      "web-poc/shared/api-key-store.js must export Rhythm Match localStorage preference helpers"
    );
  }

  console.log(
    "VOICE HARDENING TESTS PASSED | AudioWorkletNode, reusable 16kHz buffer, Web Audio SFX pre-decode, local HTTPS servers, missing-cert guard, quiet-window FP counter, CSP worker policy, createModel() fallback, same-origin Vosk modelUrl resolution, offline SW navigate fallback, CSS [hidden] enforcement, manifest-driven SW precaching, inline favicon / CSP img-src guard, dev staging helper, and Issue #125 mic isolation verified."
  );
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
