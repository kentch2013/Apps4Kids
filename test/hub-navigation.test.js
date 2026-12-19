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

function fakeEl(id) {
  const listeners = new Map(), attrs = new Map(), classes = new Set();
  return {
    id: id || "", hidden: false, disabled: false, textContent: "", _innerHTML: "", children: [], className: "",
    get innerHTML() { return this._innerHTML; },
    set innerHTML(v) { this._innerHTML = String(v || ""); if (!this._innerHTML) this.children = []; },
    classList: {
      toggle(c, f) { if (f === undefined) classes.has(c) ? classes.delete(c) : classes.add(c); else f ? classes.add(c) : classes.delete(c); },
      contains(c) { return classes.has(c); },
    },
    setAttribute(k, v) { attrs.set(k, String(v)); },
    getAttribute(k) { return attrs.has(k) ? attrs.get(k) : null; },
    appendChild(ch) { this.children.push(ch); return ch; },
    addEventListener(t, fn) { if (!listeners.has(t)) listeners.set(t, []); listeners.get(t).push(fn); },
    click() { (listeners.get("click") || []).forEach((fn) => fn()); },
  };
}

function buildHarness(opts) {
  const o = opts || {};
  const ids = [
    ...(o.includeHub !== false ? ["screenHub", "screenMiniApps", "hubGamesCard", "hubMiniAppsCard", "hubGamesCount", "hubMiniAppsCount", "miniAppsHomeBtn", "miniAppList", "miniAppsEmptyState", "setupHomeBtn"] : []),
    "screenSetup", "screenCalib", "screenGame", "screenWin", "swStatus", "appVersionBadge", "setupFlowToggle", "flowSkillBtn", "flowGameBtn", "setupStep2Header", "setupBackBtn", "setupSelectedGameTitle", "setupStepsContainer", "setupDomainsCard", "setupTierCard", "setupGamesCard", "setupDomainsHeading", "setupTierHeading", "setupGamesHeading", "domainList", "soonDomainsDetails", "soonDomainList", "tierList", "gameList", "setupActions", "startSetupBtn", "micCheckBtn", "setupError",
  ];
  const elMap = Object.fromEntries(ids.map((id) => [id, fakeEl(id)]));
  const swMirror = fakeEl("swMirror"), verMirror = fakeEl("verMirror");
  const doc = {
    getElementById: (id) => elMap[id] || null,
    createElement: (tag) => Object.assign(fakeEl(""), { tagName: String(tag || "div").toUpperCase() }),
    querySelectorAll: (s) => s === "[data-sw-status-mirror]" ? [swMirror] : s === "[data-version-badge-mirror]" ? [verMirror] : [],
    addEventListener() {},
  };
  const gamesManifest = JSON.parse(fs.readFileSync(path.join(WEB_POC_DIR, "games.manifest.json"), "utf8"));
  const miniPayload = o.miniAppsPayload || JSON.parse(fs.readFileSync(path.join(WEB_POC_DIR, "miniapps.manifest.json"), "utf8"));
  const fetchFn = async (url) => {
    if (url === "./games.manifest.json") return { ok: true, json: async () => gamesManifest };
    if (url === "../assets/manifest.json") return { ok: true, json: async () => ({ audio: { sfx: {} } }) };
    if (url === "./miniapps.manifest.json") {
      if (o.failMiniAppsFetch) throw new Error("Simulated error");
      return { ok: true, json: async () => miniPayload };
    }
    return { ok: true, json: async () => ({ items: [] }) };
  };
  const host = ShellHost.createHost({
    document: doc,
    window: { location: { search: o.search || "" }, addEventListener() {} },
    fetchFn,
    registry: RegistryMod.createRegistry(),
    launcher: Launcher,
    offlineCacheMod: { registerServiceWorker({ swStatusEl }) { if (swStatusEl) swStatusEl.textContent = "Offline Ready"; } },
  });
  return { host, elMap, swMirror, verMirror };
}

(async () => {
  await runTest("1. Default load lands on #screenHub with counts and SW/version mirrors synced", async () => {
    const { host, elMap, swMirror, verMirror } = buildHarness();
    await host.init();
    assert.strictEqual(host.getActiveScreen(), "hub");
    assert.strictEqual(elMap.screenHub.hidden, false);
    assert.strictEqual(elMap.screenSetup.hidden, true);
    assert.strictEqual(elMap.screenMiniApps.hidden, true);
    assert.strictEqual(elMap.hubGamesCount.textContent, "7 Games");
    assert.strictEqual(elMap.hubMiniAppsCount.textContent, "Coming Soon");
    assert.ok(elMap.appVersionBadge.textContent.includes("SW v56"));
    assert.strictEqual(verMirror.textContent, elMap.appVersionBadge.textContent);
    assert.strictEqual(swMirror.textContent, "Offline Ready");
  });

  await runTest("2. #hubGamesCard enters #screenSetup and #setupHomeBtn returns to #screenHub", async () => {
    const { host, elMap } = buildHarness();
    await host.init();
    elMap.hubGamesCard.click();
    assert.strictEqual(host.getActiveScreen(), "setup");
    assert.strictEqual(elMap.screenSetup.hidden, false);
    host.setSetupStep(2);
    elMap.setupHomeBtn.click();
    assert.strictEqual(host.getActiveScreen(), "hub");
    assert.strictEqual(host.getSetupStep(), 1);
    assert.strictEqual(elMap.screenHub.hidden, false);
  });

  await runTest("3. #hubMiniAppsCard enters #screenMiniApps (empty & populated) and returns Home", async () => {
    const h1 = buildHarness();
    await h1.host.init();
    h1.elMap.hubMiniAppsCard.click();
    assert.strictEqual(h1.host.getActiveScreen(), "miniapps");
    assert.strictEqual(h1.elMap.miniAppList.hidden, true);
    assert.strictEqual(h1.elMap.miniAppsEmptyState.hidden, false);
    h1.elMap.miniAppsHomeBtn.click();
    assert.strictEqual(h1.host.getActiveScreen(), "hub");

    const h2 = buildHarness({ miniAppsPayload: { schema_version: 1, miniapps: [{ id: "visual-timer", name: "Visual Timer", tagline: "Countdown clock", status: "active" }] } });
    await h2.host.init();
    assert.strictEqual(h2.elMap.hubMiniAppsCount.textContent, "1 Tool");
    h2.elMap.miniAppList.hidden = true;
    h2.elMap.hubMiniAppsCard.click();
    assert.strictEqual(h2.elMap.miniAppList.hidden, false);
    assert.strictEqual(h2.elMap.miniAppsEmptyState.hidden, true);
    assert.strictEqual(h2.elMap.miniAppList.children.length, 1);
    assert.strictEqual(h2.elMap.miniAppList.children[0].getAttribute("data-miniapp-id"), "visual-timer");
  });

  await runTest("4. Deep-links (?view=games, ?view=miniapps) and legacy mock-DOM fallback", async () => {
    const g = buildHarness({ search: "?view=games" });
    await g.host.init();
    assert.strictEqual(g.host.getActiveScreen(), "setup");

    const m = buildHarness({ search: "?view=miniapps" });
    await m.host.init();
    assert.strictEqual(m.host.getActiveScreen(), "miniapps");

    const legacy = buildHarness({ includeHub: false, failMiniAppsFetch: true });
    await legacy.host.init();
    assert.strictEqual(legacy.host.getActiveScreen(), "setup");
  });

  await runTest("5. HTML & CSS hygiene: #screenHub, #screenMiniApps, zero inline style=, no duplicate IDs", async () => {
    const html = fs.readFileSync(path.join(WEB_POC_DIR, "index.html"), "utf8");
    const css = fs.readFileSync(path.join(WEB_POC_DIR, "core", "shell.css"), "utf8");
    assert.strictEqual(/\bstyle\s*=/i.test(html), false);
    assert.strictEqual((html.match(/id="swStatus"/g) || []).length, 1);
    assert.strictEqual((html.match(/id="appVersionBadge"/g) || []).length, 1);
    assert.ok(html.includes('id="screenHub"') && html.includes('id="screenMiniApps"'));
    assert.ok(css.includes("#screenHub:not([hidden])") && css.includes("#screenMiniApps:not([hidden])") && css.includes("#screenSetup:not([hidden])"));
  });

  if (process.exitCode && process.exitCode !== 0) process.exit(process.exitCode);
  console.log(`\nALL ${passed} HUB NAVIGATION TESTS PASSED.`);
})();
