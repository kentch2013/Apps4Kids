"use strict";

const assert = require("assert");
const fs = require("fs");
const path = require("path");

const ROOT = path.resolve(__dirname, "..");
const WEB_POC_DIR = path.join(ROOT, "web-poc");

const SCOPED_STYLESHEETS = [
  "./core/shell.css",
  "./games/whack-a-mole/styles.css",
  "./games/stepping-stones/styles.css",
  "./games/memory-match/styles.css",
  "./games/fact-bubble-shooter/styles.css",
  "./games/sequence-snake/styles.css",
  "./games/rhythm-match/styles.css",
];

let passed = 0;

function runTest(name, fn) {
  try {
    fn();
    passed += 1;
    console.log(`PASS: ${name}`);
  } catch (err) {
    console.error(`FAIL: ${name}`);
    console.error(err && err.stack ? err.stack : err);
    process.exitCode = 1;
  }
}

runTest("1. Legacy web-poc/styles.css monolith is removed and all 7 scoped stylesheets exist with zero external URLs", () => {
  assert.strictEqual(
    fs.existsSync(path.join(WEB_POC_DIR, "styles.css")),
    false,
    "Legacy monolith web-poc/styles.css must be deleted after Phase 4 split"
  );

  let totalLines = 0;
  for (const rel of SCOPED_STYLESHEETS) {
    const abs = path.join(WEB_POC_DIR, rel.slice(2));
    assert.ok(fs.existsSync(abs), `Missing scoped stylesheet: web-poc/${rel.slice(2)}`);
    const css = fs.readFileSync(abs, "utf8");
    assert.ok(css.trim().length > 100, `Scoped stylesheet web-poc/${rel.slice(2)} must be non-empty`);
    assert.strictEqual(
      /https?:\/\/[^\s"'`<>)]+/i.test(css),
      false,
      `Scoped stylesheet web-poc/${rel.slice(2)} must contain zero external URLs`
    );
    assert.strictEqual(
      /@import\b/i.test(css),
      false,
      `Scoped stylesheet web-poc/${rel.slice(2)} must not use @import waterfall rules`
    );
    totalLines += css.split(/\r?\n/).length;
  }
  assert.ok(totalLines >= 1850, `Combined scoped stylesheets must preserve full CSS coverage (found ${totalLines} lines)`);
});

runTest("2. web-poc/index.html links core/shell.css first followed by all 6 game stylesheets with zero ./styles.css links", () => {
  const html = fs.readFileSync(path.join(WEB_POC_DIR, "index.html"), "utf8");
  assert.strictEqual(
    html.includes('href="./styles.css"'),
    false,
    "web-poc/index.html must remove legacy ./styles.css link"
  );

  let prevIdx = -1;
  for (const rel of SCOPED_STYLESHEETS) {
    const tag = `<link rel="stylesheet" href="${rel}" />`;
    const idx = html.indexOf(tag);
    assert.ok(idx !== -1, `web-poc/index.html must include ${tag}`);
    assert.ok(idx > prevIdx, `web-poc/index.html must load ${rel} in canonical cascade order`);
    prevIdx = idx;
  }
});

runTest("3. web-poc/sw.js and core/shell/offline-cache.js precache all 7 scoped stylesheets in SW v32 lockstep", () => {
  const swMod = require(path.join(WEB_POC_DIR, "sw.js"));
  const versionMod = require(path.join(WEB_POC_DIR, "core", "version.js"));
  const offlineCacheMod = require(path.join(WEB_POC_DIR, "core", "shell", "offline-cache.js"));

  assert.strictEqual(versionMod.SW_CACHE_NAME, swMod.CACHE_NAME, "core/version.js must match sw.js CACHE_NAME");
  assert.strictEqual(swMod.PRECACHE_ASSETS.includes("./styles.css"), false, "sw.js must not precache removed ./styles.css");
  assert.strictEqual(
    offlineCacheMod.REQUIRED_SHELL_URLS.includes("./styles.css"),
    false,
    "offline-cache.js must not require removed ./styles.css"
  );

  for (const rel of SCOPED_STYLESHEETS) {
    assert.ok(swMod.PRECACHE_ASSETS.includes(rel), `sw.js PRECACHE_ASSETS must include ${rel}`);
    assert.ok(
      offlineCacheMod.REQUIRED_SHELL_URLS.includes(rel),
      `offline-cache.js REQUIRED_SHELL_URLS must include ${rel}`
    );
  }
});

runTest("4. Scoped stylesheet ownership boundaries (shell vs. per-game selectors)", () => {
  const shellCss = fs.readFileSync(path.join(WEB_POC_DIR, "core", "shell.css"), "utf8");
  assert.ok(/\[hidden\][^{]*\{[^}]*display\s*:\s*none\s*!important\s*;/s.test(shellCss), "core/shell.css must enforce [hidden]");
  assert.ok(shellCss.includes(".app-shell"), "core/shell.css must define .app-shell");
  assert.ok(shellCss.includes(".critter-figure"), "core/shell.css must define shared .critter-figure");
  assert.ok(shellCss.includes(".win-summary"), "core/shell.css must define .win-summary");
  assert.strictEqual(shellCss.includes(".mole-grid"), false, "core/shell.css must not contain Whack-a-Mole .mole-grid");
  assert.strictEqual(shellCss.includes(".trail-board"), false, "core/shell.css must not contain Stepping Stones .trail-board");
  assert.strictEqual(shellCss.includes(".bubble-board"), false, "core/shell.css must not contain Fact Bubbles .bubble-board");
  assert.strictEqual(shellCss.includes(".snake-board"), false, "core/shell.css must not contain Sequence Snake .snake-board");
  assert.strictEqual(shellCss.includes(".rhythm-board"), false, "core/shell.css must not contain Rhythm Match .rhythm-board");

  const expectedByGame = [
    ["whack-a-mole", [".mole-grid", ".critter-paw-layer", "@keyframes bopSquish"]],
    ["stepping-stones", [".trail-board:not([hidden])", ".trail-stone", ".trail-mascot"]],
    ["memory-match", [".memory-setup-card", ".memory-grid", ".memory-card-inner"]],
    ["fact-bubble-shooter", [".bubble-board", ".bubble-circle", ".bubble-cannon-barrel"]],
    ["sequence-snake", [".snake-setup-card[hidden]", ".snake-board", ".snake-avatar-btn"]],
    ["rhythm-match", [".rhythm-setup-card[hidden]", ".rhythm-board", ".rhythm-stage-svg", ".rhythm-beat-dot"]],
  ];
  for (const [gameId, selectors] of expectedByGame) {
    const gameCss = fs.readFileSync(path.join(WEB_POC_DIR, "games", gameId, "styles.css"), "utf8");
    for (const sel of selectors) {
      assert.ok(gameCss.includes(sel), `web-poc/games/${gameId}/styles.css must define ${sel}`);
    }
  }
});

if (!process.exitCode) {
  console.log(`ALL STYLES SPLIT TESTS PASSED (${passed}/4)`);
}
