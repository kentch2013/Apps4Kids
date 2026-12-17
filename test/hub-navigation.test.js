#!/usr/bin/env node
"use strict";

const assert = require("assert");
const fs = require("fs");
const path = require("path");

const ROOT = path.resolve(__dirname, "..");
const WEB_POC_DIR = path.join(ROOT, "web-poc");
const ShellHost = require(path.join(WEB_POC_DIR, "core", "shell", "host.js"));
const RegistryMod = require(path.join(WEB_POC_DIR, "core", "shell", "registry.js"));
const Launcher = require(path.join(WEB_POC_DIR, "launcher.js"));

let passed = 0;

async function runTest(name, fn) {
  try {
    await fn();
    passed += 1;
    console.log("PASS: " + name);
  } catch (err) {
    console.error("FAIL: " + name);
    console.error(err && err.stack ? err.stack : err);
    process.exitCode = 1;
  }
}

function createFakeElement(id) {
  const listeners = new Map();
  const attrs = new Map();
  const classes = new Set();
  return {
    id: id || "",
    hidden: false,
    disabled: false,
    textContent: "",
    _innerHTML: "",
    get innerHTML() {
      return this._innerHTML;
    },
    set innerHTML(val) {
      this._innerHTML = String(val || "");
      if (this._innerHTML === "") {
        this.children = [];
      }
    },
    children: [],
    className: "",
    classList: {
      toggle(cls, force) {
        if (force === undefined) {
          if (classes.has(cls)) classes.delete(cls);
          else classes.add(cls);
        } else if (force) {
          classes.add(cls);
        } else {
          classes.delete(cls);
        }
      },
      contains(cls) {
        return classes.has(cls);
      },
    },
    setAttribute(k, v) {
      attrs.set(k, String(v));
    },
    getAttribute(k) {
      return attrs.has(k) ? attrs.get(k) : null;
    },
    appendChild(child) {
      this.children.push(child);
      return child;
    },
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(fn);
    },
    click() {
      const fns = listeners.get("click") || [];
      fns.forEach((fn) => fn());
    },
  };
}

function buildMockHarness(opts) {
  const options = opts || {};
  const includeHub = options.includeHub !== false;
  const ids = [
    ...(includeHub
      ? [
          "screenHub",
          "screenMiniApps",
          "hubGamesCard",
          "hubMiniAppsCard",
          "hubGamesCount",
          "hubMiniAppsCount",
          "miniAppsHomeBtn",
          "miniAppList",
          "miniAppsEmptyState",
          "setupHomeBtn",
        ]
      : []),
    "screenSetup",
    "screenCalib",
    "screenGame",
    "screenWin",
    "swStatus",
    "appVersionBadge",
    "setupFlowToggle",
    "flowSkillBtn",
    "flowGameBtn",
    "setupStep2Header",
    "setupBackBtn",
    "setupSelectedGameTitle",
    "setupStepsContainer",
    "setupDomainsCard",
    "setupTierCard",
    "setupGamesCard",
    "setupDomainsHeading",
    "setupTierHeading",
    "setupGamesHeading",
    "domainList",
    "soonDomainsDetails",
    "soonDomainList",
    "tierList",
    "gameList",
    "setupActions",
    "startSetupBtn",
    "micCheckBtn",
    "setupError",
  ];
  const elMap = {};
  ids.forEach((id) => {
    elMap[id] = createFakeElement(id);
  });
  const swMirror = createFakeElement("swMirror");
  const verMirror = createFakeElement("verMirror");

  const doc = {
    getElementById(id) {
      return elMap[id] || null;
    },
    createElement(tag) {
      const el = createFakeElement("");
      el.tagName = String(tag || "div").toUpperCase();
      return el;
    },
    querySelectorAll(sel) {
      if (sel === "[data-sw-status-mirror]") return [swMirror];
      if (sel === "[data-version-badge-mirror]") return [verMirror];
      return [];
    },
    addEventListener() {},
  };

  const gamesManifest = JSON.parse(
    fs.readFileSync(path.join(WEB_POC_DIR, "games.manifest.json"), "utf8")
  );
  const miniAppsPayload =
    options.miniAppsPayload ||
    JSON.parse(fs.readFileSync(path.join(WEB_POC_DIR, "miniapps.manifest.json"), "utf8"));

  const fetchFn = async (url) => {
    if (url === "./games.manifest.json") {
      return { ok: true, json: async () => gamesManifest };
    }
    if (url === "../assets/manifest.json") {
      return { ok: true, json: async () => ({ audio: { sfx: {} } }) };
    }
    if (url === "./miniapps.manifest.json") {
      if (options.failMiniAppsFetch) {
        throw new Error("Simulated fetch error");
      }
      return { ok: true, json: async () => miniAppsPayload };
    }
    return { ok: true, json: async () => ({ items: [] }) };
  };

  const win = {
    location: { search: options.search || "" },
    addEventListener() {},
  };

  const host = ShellHost.createHost({
    document: doc,
    window: win,
    fetchFn: fetchFn,
    registry: RegistryMod.createRegistry(),
    launcher: Launcher,
    offlineCacheMod: {
      registerServiceWorker({ swStatusEl }) {
        if (swStatusEl) swStatusEl.textContent = "Offline Ready";
      },
    },
  });

  return { host, elMap, swMirror, verMirror };
}

(async () => {
  await runTest("1. Default load lands on #screenHub with Games/Mini-Apps counts and SW/version mirrors synced", async () => {
    const { host, elMap, swMirror, verMirror } = buildMockHarness();
    await host.init();

    assert.strictEqual(host.getActiveScreen(), "hub");
    assert.strictEqual(elMap.screenHub.hidden, false, "#screenHub must be visible on initial load");
    assert.strictEqual(elMap.screenSetup.hidden, true, "#screenSetup must be hidden on initial load");
    assert.strictEqual(elMap.screenMiniApps.hidden, true, "#screenMiniApps must be hidden on initial load");
    assert.strictEqual(elMap.hubGamesCount.textContent, "7 Games");
    assert.strictEqual(elMap.hubMiniAppsCount.textContent, "Coming Soon");
    assert.ok(elMap.appVersionBadge.textContent.includes("SW v56"));
    assert.strictEqual(verMirror.textContent, elMap.appVersionBadge.textContent);
    assert.strictEqual(swMirror.textContent, "Offline Ready");
  });

  await runTest("2. Clicking #hubGamesCard enters #screenSetup and #setupHomeBtn returns to #screenHub", async () => {
    const { host, elMap } = buildMockHarness();
    await host.init();

    elMap.hubGamesCard.click();
    assert.strictEqual(host.getActiveScreen(), "setup");
    assert.strictEqual(elMap.screenHub.hidden, true);
    assert.strictEqual(elMap.screenSetup.hidden, false);
    assert.strictEqual(host.getSetupStep(), 1);

    host.setSetupStep(2);
    assert.strictEqual(host.getSetupStep(), 2);

    elMap.setupHomeBtn.click();
    assert.strictEqual(host.getActiveScreen(), "hub");
    assert.strictEqual(host.getSetupStep(), 1, "Returning Home must reset setupStep to 1");
    assert.strictEqual(elMap.screenHub.hidden, false);
    assert.strictEqual(elMap.screenSetup.hidden, true);
  });

  await runTest("3. Clicking #hubMiniAppsCard enters #screenMiniApps (empty state and populated manifest) and returns Home", async () => {
    const emptyHarness = buildMockHarness();
    await emptyHarness.host.init();
    emptyHarness.elMap.hubMiniAppsCard.click();
    assert.strictEqual(emptyHarness.host.getActiveScreen(), "miniapps");
    assert.strictEqual(emptyHarness.elMap.screenMiniApps.hidden, false);
    assert.strictEqual(emptyHarness.elMap.miniAppsEmptyState.hidden, false);
    assert.strictEqual(emptyHarness.elMap.miniAppList.children.length, 0);

    emptyHarness.elMap.miniAppsHomeBtn.click();
    assert.strictEqual(emptyHarness.host.getActiveScreen(), "hub");
    assert.strictEqual(emptyHarness.elMap.screenHub.hidden, false);

    const populatedHarness = buildMockHarness({
      miniAppsPayload: {
        schema_version: 1,
        miniapps: [
          {
            id: "visual-timer",
            name: "Visual Timer",
            tagline: "Color countdown clock for study sessions.",
            status: "active",
          },
        ],
      },
    });
    await populatedHarness.host.init();
    assert.strictEqual(populatedHarness.elMap.hubMiniAppsCount.textContent, "1 Tool");
    populatedHarness.elMap.hubMiniAppsCard.click();
    assert.strictEqual(populatedHarness.elMap.miniAppsEmptyState.hidden, true);
    assert.strictEqual(populatedHarness.elMap.miniAppList.children.length, 1);
    assert.strictEqual(
      populatedHarness.elMap.miniAppList.children[0].getAttribute("data-miniapp-id"),
      "visual-timer"
    );
  });

  await runTest("4. Query param deep-links (?view=games, ?view=miniapps) and legacy mock-DOM fallback work cleanly", async () => {
    const gamesDeep = buildMockHarness({ search: "?view=games" });
    await gamesDeep.host.init();
    assert.strictEqual(gamesDeep.host.getActiveScreen(), "setup");
    assert.strictEqual(gamesDeep.elMap.screenSetup.hidden, false);

    const miniDeep = buildMockHarness({ search: "?view=miniapps" });
    await miniDeep.host.init();
    assert.strictEqual(miniDeep.host.getActiveScreen(), "miniapps");
    assert.strictEqual(miniDeep.elMap.screenMiniApps.hidden, false);

    const legacyDom = buildMockHarness({ includeHub: false, failMiniAppsFetch: true });
    await legacyDom.host.init();
    assert.strictEqual(legacyDom.host.getActiveScreen(), "setup");
    assert.strictEqual(legacyDom.elMap.screenSetup.hidden, false);
  });

  await runTest("5. HTML & CSS hygiene: #screenHub, #screenMiniApps, zero inline style=, and no duplicate #swStatus IDs", async () => {
    const html = fs.readFileSync(path.join(WEB_POC_DIR, "index.html"), "utf8");
    const css = fs.readFileSync(path.join(WEB_POC_DIR, "core", "shell.css"), "utf8");

    assert.strictEqual(/\bstyle\s*=/i.test(html), false, "index.html must contain zero inline style= attributes");
    assert.strictEqual((html.match(/id="swStatus"/g) || []).length, 1, "index.html must have exactly one id=\"swStatus\"");
    assert.strictEqual(
      (html.match(/id="appVersionBadge"/g) || []).length,
      1,
      "index.html must have exactly one id=\"appVersionBadge\""
    );
    assert.ok(html.includes('id="screenHub"'));
    assert.ok(html.includes('id="screenMiniApps"'));
    assert.ok(html.includes('id="setupHomeBtn"'));
    assert.ok(html.includes('id="miniAppsHomeBtn"'));
    assert.ok(css.includes("#screenHub:not([hidden])"));
    assert.ok(css.includes("#screenMiniApps:not([hidden])"));
    assert.ok(css.includes("#screenSetup:not([hidden])"));
  });

  if (process.exitCode && process.exitCode !== 0) {
    process.exit(process.exitCode);
  }
  console.log(`\nALL ${passed} HUB NAVIGATION TESTS PASSED.`);
})();
