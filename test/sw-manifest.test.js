#!/usr/bin/env node
"use strict";

const assert = require("assert");
const fs = require("fs");
const path = require("path");
const { execFileSync } = require("child_process");

const ROOT = path.resolve(__dirname, "..");
const WEB_POC_DIR = path.join(ROOT, "web-poc");
const GENERATOR_PATH = path.join(ROOT, "scripts", "generate-sw-manifest.js");
const MANIFEST_PATH = path.join(WEB_POC_DIR, "precache-manifest.js");

let passed = 0;
function runTest(name, fn) {
  try {
    fn();
    passed++;
    console.log(`PASS: ${name}`);
  } catch (err) {
    console.error(`FAIL: ${name}`);
    console.error(err && err.stack ? err.stack : err);
    process.exitCode = 1;
  }
}

runTest("1. scripts/generate-sw-manifest.js --check passes with zero drift vs. disk", () => {
  assert.ok(fs.existsSync(GENERATOR_PATH), "scripts/generate-sw-manifest.js must exist");
  assert.ok(fs.existsSync(MANIFEST_PATH), "web-poc/precache-manifest.js must exist");
  const gen = require(GENERATOR_PATH);
  const res = gen.generateSwManifest({ rootDir: ROOT, check: true });
  assert.strictEqual(res.ok, true, res.reason);

  const out = execFileSync(process.execPath, [GENERATOR_PATH, "--check"], {
    cwd: ROOT,
    encoding: "utf8",
  });
  assert.ok(out.includes("SW PRECACHE MANIFEST VERIFIED"), "CLI --check must print verification banner");
});

runTest("2. PRECACHE_ASSETS and REQUIRED_SHELL_URLS are sorted, unique, non-empty, and resolve on disk", () => {
  const manifestMod = require(MANIFEST_PATH);
  const gen = require(GENERATOR_PATH);
  const assets = manifestMod.PRECACHE_ASSETS;
  const requiredShell = manifestMod.REQUIRED_SHELL_URLS;

  assert.ok(Array.isArray(assets) && assets.length >= 45, "PRECACHE_ASSETS must be a non-empty array");
  assert.ok(Array.isArray(requiredShell) && requiredShell.length >= 35, "REQUIRED_SHELL_URLS must be a non-empty array");

  const sortedCopy = [...assets].sort(gen.asciiCompare);
  assert.deepStrictEqual(assets, sortedCopy, "PRECACHE_ASSETS must be lexicographically sorted");
  assert.strictEqual(new Set(assets).size, assets.length, "PRECACHE_ASSETS must contain zero duplicates");

  const sortedShell = [...requiredShell].sort(gen.asciiCompare);
  assert.deepStrictEqual(requiredShell, sortedShell, "REQUIRED_SHELL_URLS must be lexicographically sorted");
  assert.strictEqual(new Set(requiredShell).size, requiredShell.length, "REQUIRED_SHELL_URLS must contain zero duplicates");

  for (const rel of requiredShell) {
    assert.ok(assets.includes(rel), `REQUIRED_SHELL_URLS entry ${rel} must be present in PRECACHE_ASSETS`);
  }

  for (const rel of assets) {
    assert.ok(!/^https?:\/\//i.test(rel), `PRECACHE_ASSETS must not contain external URL: ${rel}`);
    const resolved = path.resolve(WEB_POC_DIR, rel);
    assert.ok(fs.existsSync(resolved), `PRECACHE_ASSETS entry must exist on disk: ${rel} (${resolved})`);
  }
});

runTest("3. Strict exclusions (config.local.js, vendor/, sw.js) and CSP/offline hygiene", () => {
  const manifestMod = require(MANIFEST_PATH);
  const assets = manifestMod.PRECACHE_ASSETS;

  for (const forbidden of [
    "./config.local.js",
    "./config.local.example.js",
    "./sw.js",
    "./spike-voice/sw.js",
  ]) {
    assert.strictEqual(assets.includes(forbidden), false, `PRECACHE_ASSETS must NOT include ${forbidden}`);
  }
  for (const rel of assets) {
    assert.strictEqual(/(^|\/)vendor(\/|$)/i.test(rel), false, `PRECACHE_ASSETS must NOT include vendor/ path: ${rel}`);
    assert.strictEqual(/(^|\/)node_modules(\/|$)/i.test(rel), false, `PRECACHE_ASSETS must NOT include node_modules/ path: ${rel}`);
    assert.strictEqual(rel.endsWith("config.local.js"), false, `PRECACHE_ASSETS must NOT include config.local.js: ${rel}`);
  }

  const rawManifest = fs.readFileSync(MANIFEST_PATH, "utf8");
  assert.strictEqual(/https?:\/\//i.test(rawManifest), false, "precache-manifest.js must contain zero external URLs");
  assert.strictEqual(/<style\b/i.test(rawManifest), false, "precache-manifest.js must contain zero <style> tags");
  assert.strictEqual(/\bstyle\s*=/i.test(rawManifest), false, "precache-manifest.js must contain zero inline style= attributes");
});

runTest("4. web-poc/sw.js, offline-cache.js, core/version.js, and index.html consume precache-manifest.js in lockstep", () => {
  const swMod = require(path.join(WEB_POC_DIR, "sw.js"));
  const versionMod = require(path.join(WEB_POC_DIR, "core", "version.js"));
  const offlineCacheMod = require(path.join(WEB_POC_DIR, "core", "shell", "offline-cache.js"));
  const manifestMod = require(MANIFEST_PATH);

  assert.strictEqual(versionMod.SW_CACHE_NAME, swMod.CACHE_NAME, "core/version.js must match sw.js CACHE_NAME");
  assert.deepStrictEqual(swMod.PRECACHE_ASSETS, manifestMod.PRECACHE_ASSETS, "sw.js PRECACHE_ASSETS must come from precache-manifest.js");
  assert.deepStrictEqual(
    offlineCacheMod.REQUIRED_SHELL_URLS,
    manifestMod.REQUIRED_SHELL_URLS,
    "offline-cache.js REQUIRED_SHELL_URLS must come from precache-manifest.js"
  );

  const swSrc = fs.readFileSync(path.join(WEB_POC_DIR, "sw.js"), "utf8");
  assert.ok(swSrc.includes('importScripts("./precache-manifest.js")'), "sw.js must load ./precache-manifest.js via importScripts");
  assert.strictEqual(swSrc.includes('"./games/whack-a-mole/app.js"'), false, "sw.js must not hardcode manual per-game asset lists");

  const offlineCacheSrc = fs.readFileSync(path.join(WEB_POC_DIR, "core", "shell", "offline-cache.js"), "utf8");
  assert.ok(offlineCacheSrc.includes("Apps4KidsPrecacheManifest"), "offline-cache.js must consume Apps4KidsPrecacheManifest");
  assert.strictEqual(
    offlineCacheSrc.includes('"./games/whack-a-mole/app.js"'),
    false,
    "offline-cache.js must not hardcode manual per-game asset lists"
  );

  const html = fs.readFileSync(path.join(WEB_POC_DIR, "index.html"), "utf8");
  const idxManifest = html.indexOf("./precache-manifest.js");
  const idxCache = html.indexOf("./core/shell/offline-cache.js");
  assert.ok(idxManifest > 0 && idxCache > idxManifest, "index.html must load ./precache-manifest.js before ./core/shell/offline-cache.js");

  const expectedTag = versionMod.getSwTag(swMod.CACHE_NAME);
  assert.ok(html.includes(`SW ${expectedTag}`), `index.html #appVersionBadge must reflect SW ${expectedTag}`);

  for (const veggieAsset of [
    "./shared/arithmetic-voice.js",
    "./games/veggie-squad/engine.js",
    "./games/veggie-squad/app.js",
    "./games/veggie-squad/styles.css",
  ]) {
    assert.ok(swMod.PRECACHE_ASSETS.includes(veggieAsset), `sw.js PRECACHE_ASSETS must include ${veggieAsset}`);
    assert.ok(
      offlineCacheMod.REQUIRED_SHELL_URLS.includes(veggieAsset),
      `offline-cache.js REQUIRED_SHELL_URLS must include ${veggieAsset}`
    );
  }
  assert.ok(html.includes('href="./games/veggie-squad/styles.css"'), "index.html must link ./games/veggie-squad/styles.css");
  assert.ok(html.includes('id="veggieBoard"'), "index.html must include #veggieBoard");
  const idxArith = html.indexOf("./shared/arithmetic-voice.js");
  const idxVeggieEng = html.indexOf("./games/veggie-squad/engine.js");
  const idxVeggieApp = html.indexOf("./games/veggie-squad/app.js");
  const idxHost = html.indexOf("./core/shell/host.js");
  assert.ok(
    idxArith > 0 && idxVeggieEng > idxArith && idxVeggieApp > idxVeggieEng && idxHost > idxVeggieApp,
    "index.html must load arithmetic-voice.js -> veggie-squad/engine.js -> veggie-squad/app.js -> core/shell/host.js"
  );
});

async function runAsyncTest(name, fn) {
  try {
    await fn();
    passed++;
    console.log(`PASS: ${name}`);
  } catch (err) {
    console.error(`FAIL: ${name}`);
    console.error(err && err.stack ? err.stack : err);
    process.exitCode = 1;
  }
}

async function runRangeTests() {
  const http = require("http");
  const swMod = require(path.join(WEB_POC_DIR, "sw.js"));
  const serveMod = require(path.join(ROOT, "scripts", "serve-web-poc.js"));

  await runAsyncTest("5. web-poc/sw.js createRangeResponse() serves 206 Partial Content, 416 on invalid range, and 200 passthrough", async () => {
    assert.strictEqual(typeof swMod.parseByteRange, "function", "sw.js must export parseByteRange");
    assert.strictEqual(typeof swMod.createRangeResponse, "function", "sw.js must export createRangeResponse");

    const sampleBytes = new Uint8Array(Array.from({ length: 24 }, (_, i) => i + 10));
    function makeCachedRes() {
      return {
        status: 200,
        headers: {
          get(name) {
            return String(name).toLowerCase() === "content-type" ? "audio/wav" : null;
          },
        },
        async arrayBuffer() {
          return sampleBytes.buffer.slice(0);
        },
      };
    }

    // 5a. No Range header -> returns original cached response untouched
    const orig = makeCachedRes();
    const passthrough = await swMod.createRangeResponse(orig, null);
    assert.strictEqual(passthrough, orig, "No Range header must return original cached response");

    // 5b. iOS Safari probe: bytes=0-1
    const probeRes = await swMod.createRangeResponse(makeCachedRes(), "bytes=0-1");
    assert.strictEqual(probeRes.status, 206, "bytes=0-1 must return 206 Partial Content");
    const probeContentRange = typeof probeRes.headers.get === "function"
      ? probeRes.headers.get("Content-Range")
      : probeRes.headers["Content-Range"];
    const probeAcceptRanges = typeof probeRes.headers.get === "function"
      ? probeRes.headers.get("Accept-Ranges")
      : probeRes.headers["Accept-Ranges"];
    const probeContentLength = typeof probeRes.headers.get === "function"
      ? probeRes.headers.get("Content-Length")
      : probeRes.headers["Content-Length"];
    assert.strictEqual(probeContentRange, "bytes 0-1/24");
    assert.strictEqual(probeAcceptRanges, "bytes");
    assert.strictEqual(String(probeContentLength), "2");
    const probeBuf = typeof probeRes.arrayBuffer === "function"
      ? new Uint8Array(await probeRes.arrayBuffer())
      : new Uint8Array(probeRes.body);
    assert.deepStrictEqual(Array.from(probeBuf), [10, 11]);

    // 5c. Mid-file slice: bytes=10-19
    const midRes = await swMod.createRangeResponse(makeCachedRes(), "bytes=10-19");
    assert.strictEqual(midRes.status, 206);
    const midContentRange = typeof midRes.headers.get === "function"
      ? midRes.headers.get("Content-Range")
      : midRes.headers["Content-Range"];
    assert.strictEqual(midContentRange, "bytes 10-19/24");
    const midBuf = typeof midRes.arrayBuffer === "function"
      ? new Uint8Array(await midRes.arrayBuffer())
      : new Uint8Array(midRes.body);
    assert.deepStrictEqual(Array.from(midBuf), [20, 21, 22, 23, 24, 25, 26, 27, 28, 29]);

    // 5d. Unsatisfiable range -> 416
    const badRes = await swMod.createRangeResponse(makeCachedRes(), "bytes=100-200");
    assert.strictEqual(badRes.status, 416, "Out-of-bounds Range must return 416");
    const badContentRange = typeof badRes.headers.get === "function"
      ? badRes.headers.get("Content-Range")
      : badRes.headers["Content-Range"];
    assert.strictEqual(badContentRange, "bytes */24");
  });

  await runAsyncTest("6. scripts/serve-web-poc.js serves Accept-Ranges, 206 Partial Content, and 416 for Range requests", async () => {
    assert.strictEqual(typeof serveMod.parseByteRange, "function", "serve-web-poc.js must export parseByteRange");

    const testServer = serveMod.createServerInstance({ httpsEnabled: false });
    await new Promise((resolve) => testServer.listen(0, "127.0.0.1", resolve));
    const port = testServer.address().port;

    function reqRange(rangeHeader) {
      return new Promise((resolve, reject) => {
        const headers = rangeHeader ? { Range: rangeHeader } : {};
        const req = http.request(
          { hostname: "127.0.0.1", port, path: "/web-poc/core/version.js", method: "GET", headers },
          (res) => {
            const chunks = [];
            res.on("data", (c) => chunks.push(c));
            res.on("end", () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks) }));
          }
        );
        req.on("error", reject);
        req.end();
      });
    }

    try {
      const full = await reqRange(null);
      assert.strictEqual(full.status, 200);
      assert.strictEqual(full.headers["accept-ranges"], "bytes");

      const probe = await reqRange("bytes=0-1");
      assert.strictEqual(probe.status, 206);
      assert.strictEqual(probe.headers["accept-ranges"], "bytes");
      assert.strictEqual(probe.headers["content-range"], `bytes 0-1/${full.body.length}`);
      assert.strictEqual(probe.body.length, 2);
      assert.deepStrictEqual(probe.body, full.body.subarray(0, 2));

      const slice = await reqRange("bytes=10-19");
      assert.strictEqual(slice.status, 206);
      assert.strictEqual(slice.headers["content-range"], `bytes 10-19/${full.body.length}`);
      assert.deepStrictEqual(slice.body, full.body.subarray(10, 20));

      const oob = await reqRange("bytes=999999-1000000");
      assert.strictEqual(oob.status, 416);
      assert.strictEqual(oob.headers["content-range"], `bytes */${full.body.length}`);
    } finally {
      await new Promise((resolve) => testServer.close(resolve));
    }
  });

  if (!process.exitCode) {
    console.log(`SW MANIFEST TESTS PASSED (${passed}/6)`);
  }
}

runRangeTests().catch((err) => {
  console.error(err);
  process.exit(1);
});
