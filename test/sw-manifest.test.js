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
});

if (!process.exitCode) {
  console.log(`SW MANIFEST TESTS PASSED (${passed}/4)`);
}
