"use strict";

const assert = require("assert");
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const ROOT = path.resolve(__dirname, "..");
const WEB_POC_DIR = path.join(ROOT, "web-poc");

function runTest(name, fn) {
  return Promise.resolve()
    .then(fn)
    .then(() => {
      console.log("PASS:", name);
    });
}

// ---------------------------------------------------------------------------
// Lightweight DOM Mock supporting selectors, attributes, classes, and clicks
// ---------------------------------------------------------------------------
function createMockElement(tagName, id) {
  const listeners = {};
  const attrs = {};
  const classSet = new Set();
  const el = {
    tagName: String(tagName || "div").toUpperCase(),
    id: id || "",
    type: "",
    value: "",
    hidden: false,
    disabled: false,
    textContent: "",
    title: "",
    style: {},
    dataset: {},
    children: [],
    parentNode: null,
    _innerHTML: "",
    get innerHTML() {
      return el._innerHTML;
    },
    set innerHTML(val) {
      el._innerHTML = String(val == null ? "" : val);
      el.children = [];
      // Parse lightweight <button ...> tags when HTML strings are assigned (e.g. Rhythm Match)
      const btnRe = /<button\b([^>]*)>([\s\S]*?)<\/button>/gi;
      let m;
      while ((m = btnRe.exec(el._innerHTML)) !== null) {
        const attrStr = m[1] || "";
        const label = (m[2] || "").replace(/<[^>]+>/g, "").trim();
        const child = createMockElement("button", "");
        child.textContent = label;
        if (/\bhidden\b/i.test(attrStr)) child.hidden = true;
        const attrRe = /([a-zA-Z0-9_-]+)\s*=\s*"([^"]*)"/g;
        let am;
        while ((am = attrRe.exec(attrStr)) !== null) {
          const k = am[1];
          const v = am[2];
          if (k === "id") child.id = v;
          else if (k === "class") child.className = v;
          else if (k === "type") child.type = v;
          else child.setAttribute(k, v);
        }
        el.appendChild(child);
      }
      // Also parse key Rhythm Match container <div> elements when present
      for (const divId of ["rhythmSettingsDrawer", "rhythmDrawerAudioHelpPanel"]) {
        const divRe = new RegExp('<div\\b([^>]*id="' + divId + '"[^>]*)>', "i");
        const dm = divRe.exec(el._innerHTML);
        if (dm) {
          const divEl = createMockElement("div", divId);
          if (/\bhidden\b/i.test(dm[1])) divEl.hidden = true;
          el.appendChild(divEl);
        }
      }
    },
    get className() {
      return Array.from(classSet).join(" ");
    },
    set className(val) {
      classSet.clear();
      String(val || "")
        .split(/\s+/)
        .filter(Boolean)
        .forEach((c) => classSet.add(c));
    },
    classList: {
      add() {
        for (const c of arguments) if (c) classSet.add(c);
      },
      remove() {
        for (const c of arguments) classSet.delete(c);
      },
      contains(c) {
        return classSet.has(c);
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
    },
    setAttribute(k, v) {
      attrs[k] = String(v);
      if (k === "id") el.id = String(v);
      if (k === "class") el.className = String(v);
      if (k.startsWith("data-")) {
        const camel = k.slice(5).replace(/-([a-z])/g, (_, ch) => ch.toUpperCase());
        el.dataset[camel] = String(v);
      }
    },
    getAttribute(k) {
      if (k === "id") return el.id || null;
      if (k === "class") return el.className || null;
      return Object.prototype.hasOwnProperty.call(attrs, k) ? attrs[k] : null;
    },
    hasAttribute(k) {
      return Object.prototype.hasOwnProperty.call(attrs, k);
    },
    removeAttribute(k) {
      delete attrs[k];
    },
    appendChild(child) {
      if (child) {
        child.parentNode = el;
        el.children.push(child);
      }
      return child;
    },
    addEventListener(type, fn) {
      if (!listeners[type]) listeners[type] = [];
      listeners[type].push(fn);
    },
    removeEventListener(type, fn) {
      if (!listeners[type]) return;
      listeners[type] = listeners[type].filter((f) => f !== fn);
    },
    dispatchEvent(evt) {
      const type = typeof evt === "string" ? evt : evt && evt.type;
      const list = listeners[type] || [];
      for (const fn of list) {
        fn.call(el, typeof evt === "object" ? evt : { type, target: el, currentTarget: el, preventDefault() {} });
      }
      return true;
    },
    click() {
      el.dispatchEvent({ type: "click", target: el, currentTarget: el, preventDefault() {} });
    },
    _listenerCount(type) {
      return (listeners[type] || []).length;
    },
    querySelectorAll(sel) {
      const results = [];
      const visit = (node) => {
        for (const ch of node.children || []) {
          if (matchesSelector(ch, sel)) results.push(ch);
          visit(ch);
        }
      };
      visit(el);
      return results;
    },
    querySelector(sel) {
      return el.querySelectorAll(sel)[0] || null;
    },
  };
  return el;
}

function matchesSelector(el, sel) {
  const s = sel.trim();
  if (!s) return false;
  if (s.includes(",")) {
    return s.split(",").some((part) => matchesSelector(el, part));
  }
  if (s.startsWith("#")) return el.id === s.slice(1);
  if (s.startsWith(".")) {
    const classes = s.slice(1).split(".");
    return classes.every((c) => el.classList.contains(c));
  }
  const attrMatch = s.match(/^([a-z0-9_-]*)?\[([a-zA-Z0-9_-]+)(?:="([^"]*)")?\]$/i);
  if (attrMatch) {
    const tag = attrMatch[1];
    const attrName = attrMatch[2];
    const attrVal = attrMatch[3];
    if (tag && el.tagName !== tag.toUpperCase()) return false;
    const actual = el.getAttribute(attrName);
    if (actual === null) return false;
    return attrVal === undefined ? true : actual === attrVal;
  }
  const tagClass = s.match(/^([a-z0-9]+)\.([a-zA-Z0-9_.-]+)$/i);
  if (tagClass) {
    return (
      el.tagName === tagClass[1].toUpperCase() &&
      tagClass[2].split(".").every((c) => el.classList.contains(c))
    );
  }
  return el.tagName === s.toUpperCase();
}

function createMockDocument(ids) {
  const map = new Map();
  const body = createMockElement("body", "");
  const docObj = {
    body,
    _map: map,
    getElementById(id) {
      if (map.has(id)) return map.get(id);
      return body.querySelector("#" + id);
    },
    createElement(tag) {
      const el = createMockElement(tag, "");
      el.ownerDocument = docObj;
      return el;
    },
    createElementNS(ns, tag) {
      const el = createMockElement(tag, "");
      el.ownerDocument = docObj;
      return el;
    },
    querySelectorAll(sel) {
      return body.querySelectorAll(sel);
    },
    querySelector(sel) {
      return body.querySelector(sel);
    },
  };
  body.ownerDocument = docObj;
  for (const id of ids) {
    const el = createMockElement("div", id);
    el.ownerDocument = docObj;
    map.set(id, el);
    body.appendChild(el);
  }
  return docObj;
}

// ---------------------------------------------------------------------------
// Test 1: Static HTML <button> Wiring Audit
// ---------------------------------------------------------------------------
async function testStaticHtmlButtonsWired() {
  const mainHtml = fs.readFileSync(path.join(WEB_POC_DIR, "index.html"), "utf8");
  const spikeHtml = fs.readFileSync(path.join(WEB_POC_DIR, "spike-voice", "index.html"), "utf8");
  const hostSrc = fs.readFileSync(path.join(WEB_POC_DIR, "core", "shell", "host.js"), "utf8");
  const rhythmSrc = fs.readFileSync(path.join(WEB_POC_DIR, "games", "rhythm-match", "app.js"), "utf8");
  const spikeSrc = fs.readFileSync(path.join(WEB_POC_DIR, "spike-voice", "app.js"), "utf8");

  const extractButtons = (html) => {
    const out = [];
    const re = /<button\b([^>]*)>/gi;
    let m;
    while ((m = re.exec(html)) !== null) {
      const attrs = m[1];
      const idMatch = attrs.match(/\bid="([^"]+)"/i);
      const calibMatch = attrs.match(/\bdata-calib-word="([^"]+)"/i);
      const simMatch = attrs.match(/\bdata-sim-word="([^"]+)"/i);
      out.push({
        raw: m[0],
        id: idMatch ? idMatch[1] : null,
        calibWord: calibMatch ? calibMatch[1] : null,
        simWord: simMatch ? simMatch[1] : null,
      });
    }
    return out;
  };

  const mainButtons = extractButtons(mainHtml);
  assert.ok(mainButtons.length >= 14, `Expected >=14 static <button> elements in web-poc/index.html, found ${mainButtons.length}`);

  const combinedMainJs = hostSrc + "\n" + rhythmSrc;
  for (const btn of mainButtons) {
    if (btn.id) {
      assert.ok(
        combinedMainJs.includes(`"${btn.id}"`) || combinedMainJs.includes(`'${btn.id}'`),
        `Static button #${btn.id} in web-poc/index.html is not referenced in host.js or rhythm-match/app.js`
      );
      const wiredRe = new RegExp(`(${btn.id}|previewBtn)[\\s\\S]{0,200}addEventListener\\(["']click["']`);
      assert.ok(
        wiredRe.test(combinedMainJs),
        `Static button #${btn.id} in web-poc/index.html lacks a click listener`
      );
    } else if (btn.calibWord) {
      assert.ok(
        /querySelectorAll\(["']\[data-calib-word\]["']\)[\s\S]{0,160}addEventListener\(["']click["']/.test(hostSrc),
        `Static calibration button [data-calib-word="${btn.calibWord}"] lacks delegated/loop click wiring in host.js`
      );
    } else {
      assert.fail(`Unmapped static <button> in web-poc/index.html: ${btn.raw}`);
    }
  }

  const spikeButtons = extractButtons(spikeHtml);
  assert.ok(spikeButtons.length >= 8, `Expected >=8 static <button> elements in spike-voice/index.html, found ${spikeButtons.length}`);

  for (const btn of spikeButtons) {
    if (btn.id) {
      const wiredRe = new RegExp(`els\\.${btn.id}\\.addEventListener\\(["']click["']`);
      assert.ok(
        wiredRe.test(spikeSrc),
        `Static button #${btn.id} in spike-voice/index.html lacks click listener in spike-voice/app.js`
      );
    } else if (btn.simWord) {
      assert.ok(
        /querySelectorAll\(["']\[data-sim-word\]["']\)[\s\S]{0,160}addEventListener\(["']click["']/.test(spikeSrc),
        `Static simulator button [data-sim-word="${btn.simWord}"] lacks click wiring in spike-voice/app.js`
      );
    } else {
      assert.fail(`Unmapped static <button> in spike-voice/index.html: ${btn.raw}`);
    }
  }
}

// ---------------------------------------------------------------------------
// Test 2: Shell Setup, Mic Check (#screenCalib), Play & Win Buttons
// ---------------------------------------------------------------------------
async function testShellSetupCalibAndWinButtons() {
  const HostMod = require(path.join(WEB_POC_DIR, "core", "shell", "host.js"));
  const RegistryMod = require(path.join(WEB_POC_DIR, "core", "shell", "registry.js"));
  const LauncherMod = require(path.join(WEB_POC_DIR, "launcher.js"));

  const ids = [
    "screenSetup", "screenCalib", "screenGame", "screenWin",
    "swStatus", "appVersionBadge", "setupFlowToggle", "flowSkillBtn", "flowGameBtn",
    "setupStep2Header", "setupBackBtn", "setupSelectedGameTitle",
    "setupStepsContainer", "setupDomainsCard", "setupTierCard", "setupGamesCard",
    "setupDomainsHeading", "setupTierHeading", "setupGamesHeading",
    "domainList", "soonDomainsDetails", "soonDomainList", "tierList", "gameList",
    "setupError", "setupActions", "startSetupBtn", "micCheckBtn",
    "calibPrompt", "calibError", "calibMeter", "calibStartBtn", "calibSkipBtn", "calibBackBtn", "calibDryRunBar",
    "starBar", "micIndicator", "parentExitBtn", "gameDryRunBar",
    "moleGrid", "trailBoard", "memoryBoard", "bubbleBoard", "snakeBoard", "rhythmBoard",
    "winStars", "winSummary", "playAgainBtn", "changeSkillBtn",
  ];
  const doc = createMockDocument(ids);
  doc.getElementById("screenCalib").hidden = true;
  doc.getElementById("screenGame").hidden = true;
  doc.getElementById("screenWin").hidden = true;
  doc.getElementById("calibDryRunBar").hidden = true;

  // Add the 3 static calibration simulator buttons
  for (const word of ["red", "two", "blue"]) {
    const b = createMockElement("button", "");
    b.className = "sim-btn";
    b.setAttribute("data-calib-word", word);
    b.textContent = word;
    doc.getElementById("calibDryRunBar").appendChild(b);
  }

  const simulatedWords = [];
  let startRoundCalls = 0;
  let unmountCalls = 0;

  const registry = RegistryMod.createRegistry();
  const makeStubPlugin = (gameId, boardId) => ({
    id: gameId,
    boardId,
    inputMode: "voice_only",
    captureFrameSize: 4096,
    createController() {
      return {
        createEngineForSession() {},
        startRound() { startRoundCalls++; },
        renderBoard() {},
        onVoiceResult() {},
        getActiveGrammar() { return ["red", "blue"]; },
        unmount() { unmountCalls++; },
      };
    },
  });

  const gamesManifest = JSON.parse(fs.readFileSync(path.join(WEB_POC_DIR, "games.manifest.json"), "utf8"));
  for (const g of gamesManifest.games) {
    registry.register(makeStubPlugin(g.id, "moleGrid"));
  }

  const fakeAssetsManifest = {
    domains: {
      "02_numbers_quantities": {
        items: [{ id: "num-1", prompt_text: "one", audio_path: "a.wav", visual_path: "a.svg", tier: 1, voice_keywords: ["one"] }],
      },
      "04_shapes_spatial": {
        items: [{ id: "shape-circle", prompt_text: "circle", audio_path: "b.wav", visual_path: "b.svg", tier: 1, voice_keywords: ["circle"] }],
      },
      "05_colors_measurement": {
        items: [{ id: "color-red", prompt_text: "red", audio_path: "c.wav", visual_path: "c.svg", tier: 1, voice_keywords: ["red"], accepted_utterances: ["red"] }],
      },
    },
    prompts: {},
    sfx: {},
  };

  const fakeFetch = async (url) => {
    const data = String(url).includes("games.manifest") ? gamesManifest : fakeAssetsManifest;
    return { ok: true, status: 200, json: async () => data };
  };

  const fakeCtx = { state: "running", resume: async () => {}, close: async () => {}, destination: {} };
  const fakeAudioEngine = {
    ensureContext() { return fakeCtx; },
    getContext() { return fakeCtx; },
    getMasterGain() { return fakeCtx.destination; },
    predecodeSfx() { return Promise.resolve(); },
    playSfx() {},
    playAudioRel() { return Promise.resolve(); },
    playSequence() { return Promise.resolve(); },
    stopPlayback() {},
    close() { return Promise.resolve(); },
  };

  let activeRec = null;
  let vcPhase = "idle";
  let vcGated = false;
  const fakeVoiceController = {
    unlockMic: async () => ({ stream: null, fallbackReason: "denied" }),
    getMediaStream: () => null,
    setMediaStream() {},
    getRecognizer: () => activeRec,
    getPhase: () => vcPhase,
    setPhase(p) { vcPhase = p; },
    isGated: () => vcGated,
    setGated(g) { vcGated = !!g; },
    getStageBSession: () => null,
    attachCapture() {},
    disconnectCapture() {},
    startStageA() {},
    startStageB() { return { currentWord: () => "red", isComplete: () => false, check: () => ({ matched: false }) }; },
    initRecognizer: async (opts) => {
      activeRec = {
        mode: "dry-run",
        setGrammar() {},
        stop() {},
        simulateWord(w) {
          simulatedWords.push(w);
          if (opts && opts.onResult) opts.onResult({ text: w, isFinal: true });
        },
      };
      return { recognizer: activeRec, mode: "dry-run" };
    },
    teardown() { activeRec = null; },
  };

  const host = HostMod.createHost({
    document: doc,
    win: { location: { href: "http://127.0.0.1:8444/web-poc/index.html" }, setInterval, clearInterval, setTimeout, clearTimeout },
    nav: { mediaDevices: null },
    fetchFn: fakeFetch,
    registry,
    launcher: LauncherMod,
    audioEngineMod: { createAudioEngine: () => fakeAudioEngine },
    voiceControllerMod: { createVoiceController: () => fakeVoiceController },
    offlineCacheMod: { registerOfflineCache: () => {} },
    calMod: {
      createCalibrationState: () => ({ stage: 1, passed: false }),
      feedAmbientSample: () => ({ done: false, rms: 0.01 }),
      feedSpeechCheck: () => ({ passed: false }),
    },
  });

  await host.init();

  // Flow toggle buttons
  const flowSkillBtn = doc.getElementById("flowSkillBtn");
  const flowGameBtn = doc.getElementById("flowGameBtn");
  flowGameBtn.click();
  assert.strictEqual(flowGameBtn.getAttribute("aria-selected"), "true", "#flowGameBtn click must activate game flow");
  assert.strictEqual(flowSkillBtn.getAttribute("aria-selected"), "false");
  flowSkillBtn.click();
  assert.strictEqual(flowSkillBtn.getAttribute("aria-selected"), "true", "#flowSkillBtn click must activate skill flow");

  // Domain chips
  const domainChips = doc.getElementById("domainList").querySelectorAll("button.chip");
  assert.ok(domainChips.length >= 3, "Expected >=3 domain chips");
  const firstDomainSelectedBefore = domainChips[0].classList.contains("selected");
  domainChips[0].click();
  const domainChipsAfter = doc.getElementById("domainList").querySelectorAll("button.chip");
  assert.notStrictEqual(domainChipsAfter[0].classList.contains("selected"), firstDomainSelectedBefore, "#domainList button.chip click must toggle selection");
  domainChipsAfter[0].click(); // restore

  // Tier chips
  const tierChips = doc.getElementById("tierList").querySelectorAll("button.chip");
  assert.ok(tierChips.length >= 2, "Expected >=2 tier chips");
  tierChips[1].click();
  const tierChipsAfter = doc.getElementById("tierList").querySelectorAll("button.chip");
  assert.strictEqual(tierChipsAfter[1].classList.contains("selected"), true, "#tierList button.chip click must select tier");

  // Initial load starts on Step 1
  const screenSetup = doc.getElementById("screenSetup");
  assert.strictEqual(screenSetup.getAttribute("data-setup-step"), "1", "Setup must start on Step 1");
  assert.strictEqual(doc.getElementById("setupStep2Header").hidden, true, "#setupStep2Header must be hidden on Step 1");
  assert.strictEqual(doc.getElementById("setupActions").hidden, true, "#setupActions must be hidden on Step 1");
  assert.strictEqual(doc.getElementById("setupTierCard").hidden, true, "#setupTierCard must be hidden on Step 1");

  // Game cards auto-advance to Step 2
  const gameCards = doc.getElementById("gameList").querySelectorAll("button.game-card");
  assert.ok(gameCards.length >= 2, "Expected >=2 game cards");
  gameCards[1].click();
  const gameCardsAfter = doc.getElementById("gameList").querySelectorAll("button.game-card");
  assert.strictEqual(gameCardsAfter[1].classList.contains("selected"), true, "#gameList button.game-card click must select game");
  assert.strictEqual(screenSetup.getAttribute("data-setup-step"), "2", "Clicking .game-card must auto-advance to Step 2");
  assert.strictEqual(doc.getElementById("setupStep2Header").hidden, false, "#setupStep2Header must be visible on Step 2");
  assert.strictEqual(doc.getElementById("setupActions").hidden, false, "#setupActions must be visible on Step 2");
  assert.strictEqual(doc.getElementById("setupTierCard").hidden, false, "#setupTierCard must be visible on Step 2");
  assert.ok(doc.getElementById("setupSelectedGameTitle").textContent.length > 0, "#setupSelectedGameTitle must show selected game name");

  // #setupBackBtn returns to Step 1, then re-enter Step 2
  doc.getElementById("setupBackBtn").click();
  assert.strictEqual(screenSetup.getAttribute("data-setup-step"), "1", "#setupBackBtn must return to Step 1");
  doc.getElementById("gameList").querySelectorAll("button.game-card")[1].click();
  assert.strictEqual(screenSetup.getAttribute("data-setup-step"), "2", "Re-selecting .game-card must advance back to Step 2");

  // Mic Check flow: #micCheckBtn -> #calibStartBtn -> [data-calib-word] -> #calibBackBtn (returns to Step 2)
  doc.getElementById("micCheckBtn").click();
  await new Promise((r) => setTimeout(r, 15));
  assert.strictEqual(doc.getElementById("screenCalib").hidden, false, "#micCheckBtn must open #screenCalib");

  doc.getElementById("calibStartBtn").click();
  await new Promise((r) => setTimeout(r, 20));
  const calibWordBtns = doc.getElementById("calibDryRunBar").querySelectorAll("[data-calib-word]");
  assert.strictEqual(calibWordBtns.length, 3, "Expected 3 [data-calib-word] buttons");
  for (const wb of calibWordBtns) wb.click();
  assert.deepStrictEqual(simulatedWords, ["red", "two", "blue"], "Clicking [data-calib-word] buttons must call simulateWord for red, two, blue");

  doc.getElementById("calibBackBtn").click();
  assert.strictEqual(doc.getElementById("screenSetup").hidden, false, "#calibBackBtn must return to #screenSetup");
  assert.strictEqual(screenSetup.getAttribute("data-setup-step"), "2", "#calibBackBtn must return to Step 2");

  // #micCheckBtn -> #calibSkipBtn -> #parentExitBtn (returns to Step 1)
  doc.getElementById("micCheckBtn").click();
  await new Promise((r) => setTimeout(r, 15));
  const roundsBeforeSkip = startRoundCalls;
  doc.getElementById("calibSkipBtn").click();
  await new Promise((r) => setTimeout(r, 20));
  assert.strictEqual(doc.getElementById("screenGame").hidden, false, "#calibSkipBtn must transition to #screenGame");
  assert.ok(startRoundCalls > roundsBeforeSkip, "#calibSkipBtn must start a round");

  const unmountsBeforeExit = unmountCalls;
  doc.getElementById("parentExitBtn").click();
  assert.strictEqual(doc.getElementById("screenSetup").hidden, false, "#parentExitBtn must return to #screenSetup");
  assert.strictEqual(screenSetup.getAttribute("data-setup-step"), "1", "#parentExitBtn must return to Step 1");
  assert.ok(unmountCalls > unmountsBeforeExit, "#parentExitBtn must teardown active game");

  // Advance to Step 2, then #startSetupBtn direct play
  doc.getElementById("gameList").querySelectorAll("button.game-card")[0].click();
  assert.strictEqual(screenSetup.getAttribute("data-setup-step"), "2");
  const roundsBeforeDirect = startRoundCalls;
  doc.getElementById("startSetupBtn").click();
  await new Promise((r) => setTimeout(r, 20));
  assert.strictEqual(doc.getElementById("screenGame").hidden, false, "#startSetupBtn must enter #screenGame");
  assert.ok(startRoundCalls > roundsBeforeDirect, "#startSetupBtn must start a round");

  // Win screen buttons: #playAgainBtn & #changeSkillBtn (returns to Step 1)
  const roundsBeforePlayAgain = startRoundCalls;
  doc.getElementById("playAgainBtn").click();
  await new Promise((r) => setTimeout(r, 20));
  assert.ok(startRoundCalls > roundsBeforePlayAgain, "#playAgainBtn must start a new round");

  doc.getElementById("changeSkillBtn").click();
  assert.strictEqual(doc.getElementById("screenSetup").hidden, false, "#changeSkillBtn must return to #screenSetup");
  assert.strictEqual(screenSetup.getAttribute("data-setup-step"), "1", "#changeSkillBtn must return to Step 1");
}

// ---------------------------------------------------------------------------
// Test 3: Memory Match Setup & In-Game Buttons
// ---------------------------------------------------------------------------
async function testMemoryMatchButtons() {
  global.Apps4KidsConceptKey = require(path.join(WEB_POC_DIR, "shared", "concept-key.js"));
  global.Apps4KidsCoordinateGrid = require(path.join(WEB_POC_DIR, "shared", "coordinate-grid.js"));
  const MemoryEngine = require(path.join(WEB_POC_DIR, "games", "memory-match", "engine.js"));
  const MemoryApp = require(path.join(WEB_POC_DIR, "games", "memory-match", "app.js"));
  const Critters = require(path.join(WEB_POC_DIR, "shared", "critters.js"));

  const doc = createMockDocument([
    "memorySetupCard", "memoryPresetList", "memoryDeckList", "memoryChunkList",
    "memoryBoard", "gameDryRunBar",
  ]);

  MemoryApp.plugin.renderSetupOptions(true, doc);
  const presetBtns = doc.getElementById("memoryPresetList").querySelectorAll(".chip");
  const deckBtns = doc.getElementById("memoryDeckList").querySelectorAll(".chip");
  const chunkBtns = doc.getElementById("memoryChunkList").querySelectorAll(".chip");
  assert.ok(presetBtns.length >= 2, "Expected >=2 #memoryPresetList .chip buttons");
  assert.ok(deckBtns.length >= 2, "Expected >=2 #memoryDeckList .chip buttons");
  assert.ok(chunkBtns.length >= 2, "Expected >=2 #memoryChunkList .chip buttons");

  presetBtns[1].click();
  deckBtns[1].click();
  chunkBtns[1].click();

  const sfxPlayed = [];
  const fakeRec = { mode: "dry-run", simulateWord() {} };
  const ctrl = MemoryApp.createController({
    playSfx: (name) => sfxPlayed.push(name),
    engineMod: MemoryEngine,
    crittersMod: Critters,
    boardEl: doc.getElementById("memoryBoard"),
    dryRunBarEl: doc.getElementById("gameDryRunBar"),
    getRecognizer: () => fakeRec,
    setTimeoutFn: (fn) => { fn(); return 1; },
    clearTimeoutFn: () => {},
  });

  const prevDoc = global.document;
  global.document = doc;
  try {
    ctrl.createEngineForSession([], { memoryOptions: { preset: "2x2", deckType: "animals" } });
    ctrl.startRound(1000);
    ctrl.renderBoard();

    const cards = doc.getElementById("memoryBoard").querySelectorAll(".memory-card");
    assert.ok(cards.length >= 4, "Expected >=4 #memoryBoard .memory-card buttons");
    cards[0].click();
    const eng = ctrl.getEngine();
    const st = eng && typeof eng.getState === "function" ? eng.getState() : eng;
    const flippedCount = (st && Array.isArray(st.cards) ? st.cards.filter((c) => c.faceUp || c.flipped || c.status === "flipped" || c.state === "face_up").length : 0) || (cards[0].classList.contains("is-flipped") || cards[0].classList.contains("flipped") || cards[0].classList.contains("is-highlighted") ? 1 : 0);
    assert.ok(flippedCount >= 1, "Clicking .memory-card must flip card in engine/DOM state");

    const simBtns = doc.getElementById("gameDryRunBar").querySelectorAll(".sim-btn");
    assert.ok(simBtns.length >= 1, "Expected >=1 #gameDryRunBar .sim-btn in Memory Match");
    assert.ok(simBtns[0]._listenerCount("click") >= 1, "Memory Match .sim-btn must have a click listener");
    simBtns[1].click();
    assert.ok(sfxPlayed.includes("mem_col_lock"), "Clicking Memory Match column .sim-btn must highlight column and play mem_col_lock");
    ctrl.reset();
  } finally {
    global.document = prevDoc;
  }
}

// ---------------------------------------------------------------------------
// Test 4: Fact Bubbles Setup & In-Game Buttons
// ---------------------------------------------------------------------------
async function testFactBubblesButtons() {
  const HexEngine = require(path.join(WEB_POC_DIR, "shared", "hex-bubble-engine.js"));
  const RulesMod = require(path.join(WEB_POC_DIR, "shared", "fact-family-rules.js"));
  const Critters = require(path.join(WEB_POC_DIR, "shared", "critters.js"));
  const BubbleApp = require(path.join(WEB_POC_DIR, "games", "fact-bubble-shooter", "app.js"));

  const doc = createMockDocument(["bubbleSetupCard", "bubbleModeList", "bubbleRangeList", "bubbleBoard", "gameDryRunBar"]);
  BubbleApp.plugin.renderSetupOptions(true, doc);

  const modeBtns = doc.getElementById("bubbleModeList").querySelectorAll(".chip");
  const rangeBtns = doc.getElementById("bubbleRangeList").querySelectorAll(".chip");
  assert.ok(modeBtns.length >= 2, "Expected >=2 #bubbleModeList .chip buttons");
  assert.ok(rangeBtns.length >= 2, "Expected >=2 #bubbleRangeList .chip buttons");
  modeBtns[1].click();
  rangeBtns[1].click();

  const simCalls = [];
  const fakeRec = { mode: "dry-run", simulateWord(w) { simCalls.push(w); } };
  const ctrl = BubbleApp.createController({
    hexEngine: HexEngine,
    rulesMod: RulesMod,
    crittersMod: Critters,
    boardEl: doc.getElementById("bubbleBoard"),
    dryRunBarEl: doc.getElementById("gameDryRunBar"),
    getRecognizer: () => fakeRec,
    setTimeoutFn: () => 1,
    clearTimeoutFn: () => {},
  });

  const prevDoc = global.document;
  global.document = doc;
  try {
    ctrl.createEngineForSession([], { tier: 1 });
    ctrl.startRound(1000);
    const simBtns = doc.getElementById("gameDryRunBar").querySelectorAll(".sim-btn");
    assert.ok(simBtns.length >= 3, "Expected >=3 #gameDryRunBar .sim-btn buttons in Fact Bubbles");
    for (const b of simBtns) b.click();
    assert.strictEqual(simCalls.length, simBtns.length, "Every Fact Bubbles .sim-btn click must invoke simulateWord");
    ctrl.unmount();
  } finally {
    global.document = prevDoc;
  }
}

// ---------------------------------------------------------------------------
// Test 5: Sequence Snake Setup Buttons
// ---------------------------------------------------------------------------
async function testSequenceSnakeButtons() {
  const SnakeApp = require(path.join(WEB_POC_DIR, "games", "sequence-snake", "app.js"));
  const doc = createMockDocument(["snakeSetupCard", "snakeModeList", "snakeAvatarList"]);
  SnakeApp.plugin.renderSetupOptions(true, doc);

  const modeBtns = doc.getElementById("snakeModeList").querySelectorAll(".chip");
  const avatarBtns = doc.getElementById("snakeAvatarList").querySelectorAll(".snake-avatar-btn");
  assert.ok(modeBtns.length >= 2, "Expected >=2 #snakeModeList .chip buttons");
  assert.ok(avatarBtns.length >= 2, "Expected >=2 #snakeAvatarList .snake-avatar-btn buttons");

  modeBtns[1].click();
  avatarBtns[1].click();

  const modeBtnsAfter = doc.getElementById("snakeModeList").querySelectorAll(".chip");
  const avatarBtnsAfter = doc.getElementById("snakeAvatarList").querySelectorAll(".snake-avatar-btn");
  assert.strictEqual(modeBtnsAfter[1].classList.contains("selected"), true, "#snakeModeList .chip click must update selection");
  assert.strictEqual(avatarBtnsAfter[1].classList.contains("selected"), true, "#snakeAvatarList .snake-avatar-btn click must update selection");
}

// ---------------------------------------------------------------------------
// Test 6: Rhythm Match Setup & In-Game Buttons (SW v46 full coverage)
// ---------------------------------------------------------------------------
async function testRhythmMatchButtons() {
  const RhythmEngine = require(path.join(WEB_POC_DIR, "games", "rhythm-match", "engine.js"));
  const RhythmSequencer = require(path.join(WEB_POC_DIR, "games", "rhythm-match", "sequencer.js"));
  const ApiKeyStore = require(path.join(WEB_POC_DIR, "shared", "api-key-store.js"));
  const Critters = require(path.join(WEB_POC_DIR, "shared", "critters.js"));
  const RhythmApp = require(path.join(WEB_POC_DIR, "games", "rhythm-match", "app.js"));

  const doc = createMockDocument([
    "rhythmSetupCard", "rhythmInputModeList", "rhythmTempoModeList", "rhythmGrooveList",
    "rhythmPreviewBtn", "rhythmPreviewStatus", "rhythmSensitivityInput", "rhythmSensitivityValue",
    "rhythmBoard",
  ]);
  const prevDoc = global.document;
  global.document = doc;
  try {
    global.Apps4KidsRhythmSequencer = RhythmSequencer;
    global.Apps4KidsApiKeyStore = ApiKeyStore;
    RhythmApp.initRhythmSetupUI(doc);
    RhythmApp.renderRhythmSetupOptions(true, doc);

    // Setup input-mode chips (#133/#137): Clap (Mic On) first, Tap / Spacebar second
    const inputBtns = doc.getElementById("rhythmInputModeList").querySelectorAll("[data-rhythm-input]");
    assert.ok(inputBtns.length >= 2, "Expected >=2 #rhythmInputModeList [data-rhythm-input] buttons");
    assert.strictEqual(inputBtns[0].getAttribute("data-rhythm-input"), "mic", "Clap (Mic On) must render first");
    inputBtns[1].click();
    const inputBtnsAfterTap = doc.getElementById("rhythmInputModeList").querySelectorAll("[data-rhythm-input]");
    assert.strictEqual(inputBtnsAfterTap[1].classList.contains("selected"), true, "[data-rhythm-input='tap'] click must select tap mode");
    inputBtnsAfterTap[0].click(); // restore mic-first default
    const inputBtnsAfterMic = doc.getElementById("rhythmInputModeList").querySelectorAll("[data-rhythm-input]");
    assert.strictEqual(inputBtnsAfterMic[0].classList.contains("selected"), true, "[data-rhythm-input='mic'] click must restore mic mode");

    // Setup tempo-mode & groove chips
    const modeBtns = doc.getElementById("rhythmTempoModeList").querySelectorAll("[data-rhythm-mode]");
    const grooveBtns = doc.getElementById("rhythmGrooveList").querySelectorAll("[data-rhythm-groove]");
    assert.ok(modeBtns.length >= 2, "Expected >=2 #rhythmTempoModeList [data-rhythm-mode] buttons");
    assert.ok(grooveBtns.length >= 2, "Expected >=2 #rhythmGrooveList [data-rhythm-groove] buttons");

    modeBtns[1].click();
    grooveBtns[1].click();
    const modeBtnsAfter = doc.getElementById("rhythmTempoModeList").querySelectorAll("[data-rhythm-mode]");
    const grooveBtnsAfter = doc.getElementById("rhythmGrooveList").querySelectorAll("[data-rhythm-groove]");
    assert.strictEqual(modeBtnsAfter[1].classList.contains("selected"), true, "[data-rhythm-mode] click must select tempo mode");
    assert.strictEqual(grooveBtnsAfter[1].classList.contains("selected"), true, "[data-rhythm-groove] click must select groove");

    // Preview button
    const previewBtn = doc.getElementById("rhythmPreviewBtn");
    assert.ok(previewBtn._listenerCount("click") >= 1, "#rhythmPreviewBtn must have a click listener");
    previewBtn.click();
    RhythmApp.stopPreviewGroove(doc);

    // In-game board & Settings drawer buttons (including #130-#140 controls)
    let rescueReloadCalls = 0;
    let fakeNow = 1000;
    const boardEl = doc.getElementById("rhythmBoard");
    const ctrl = RhythmApp.createController({
      engineMod: RhythmEngine,
      sequencerMod: RhythmSequencer,
      apiKeyStoreMod: ApiKeyStore,
      micRhythmMod: null,
      crittersMod: Critters,
      boardEl,
      nowFn: () => fakeNow,
      reloadPage: () => { rescueReloadCalls++; },
      getAudioContext: () => null,
      requestAnimationFrameFn: () => 1,
      cancelAnimationFrameFn: () => {},
      setTimeoutFn: () => 1,
      clearTimeoutFn: () => {},
    });
    ctrl.createEngineForSession([], { tier: 1 });
    ctrl.renderBoard();

    // #rhythmTapBtn (wired with pointerdown + click in #140)
    const tapBtn = boardEl.querySelector("#rhythmTapBtn");
    assert.ok(tapBtn, "Expected #rhythmTapBtn on Rhythm Match board");
    assert.ok(tapBtn._listenerCount("pointerdown") >= 1, "#rhythmTapBtn must have a pointerdown listener");
    assert.ok(tapBtn._listenerCount("click") >= 1, "#rhythmTapBtn must have a click listener");
    tapBtn.dispatchEvent({ type: "pointerdown", button: 0, target: tapBtn, currentTarget: tapBtn, preventDefault() {} });
    fakeNow += 500;
    tapBtn.click();

    // #rhythmSettingsBtn opens #rhythmSettingsDrawer
    const settingsBtn = boardEl.querySelector("#rhythmSettingsBtn");
    const drawer = boardEl.querySelector("#rhythmSettingsDrawer");
    assert.ok(settingsBtn, "Expected #rhythmSettingsBtn on Rhythm Match board");
    assert.ok(drawer, "Expected #rhythmSettingsDrawer on Rhythm Match board");
    const hiddenBefore = drawer.hidden;
    settingsBtn.click();
    assert.notStrictEqual(drawer.hidden, hiddenBefore, "#rhythmSettingsBtn click must toggle #rhythmSettingsDrawer");

    // #rhythmDrawerAudioHelpToggle toggles #rhythmDrawerAudioHelpPanel (#139)
    const helpToggle = boardEl.querySelector("#rhythmDrawerAudioHelpToggle");
    const helpPanel = boardEl.querySelector("#rhythmDrawerAudioHelpPanel");
    assert.ok(helpToggle, "Expected #rhythmDrawerAudioHelpToggle inside Rhythm Settings drawer");
    assert.ok(helpPanel, "Expected #rhythmDrawerAudioHelpPanel inside Rhythm Settings drawer");
    assert.strictEqual(helpPanel.hidden, true, "#rhythmDrawerAudioHelpPanel must default to collapsed");
    helpToggle.click();
    assert.strictEqual(helpPanel.hidden, false, "#rhythmDrawerAudioHelpToggle click must expand #rhythmDrawerAudioHelpPanel");
    assert.strictEqual(helpToggle.getAttribute("aria-expanded"), "true");
    helpToggle.click();
    assert.strictEqual(helpPanel.hidden, true, "#rhythmDrawerAudioHelpToggle second click must collapse #rhythmDrawerAudioHelpPanel");

    // #rhythmDrawerMetronomeToggle (#130)
    const metToggle = boardEl.querySelector("#rhythmDrawerMetronomeToggle");
    assert.ok(metToggle, "Expected #rhythmDrawerMetronomeToggle inside Rhythm Settings drawer");
    const metPressedBefore = metToggle.getAttribute("aria-pressed");
    metToggle.click();
    const metToggleAfter = boardEl.querySelector("#rhythmDrawerMetronomeToggle");
    assert.notStrictEqual(metToggleAfter.getAttribute("aria-pressed"), metPressedBefore, "#rhythmDrawerMetronomeToggle click must toggle aria-pressed");

    // .rhythm-mode-btn & .rhythm-groove-btn inside drawer
    const inGameModeBtns = boardEl.querySelectorAll(".rhythm-mode-btn");
    const inGameGrooveBtns = boardEl.querySelectorAll(".rhythm-groove-btn");
    assert.ok(inGameModeBtns.length >= 2, "Expected >=2 .rhythm-mode-btn buttons");
    assert.ok(inGameGrooveBtns.length >= 2, "Expected >=2 .rhythm-groove-btn buttons");
    inGameModeBtns[0].click();
    inGameGrooveBtns[0].click();

    // #rhythmDrawerInputToggle switches live between mic and tap without reloading (#133/#135)
    const inputToggle = boardEl.querySelector("#rhythmDrawerInputToggle");
    assert.ok(inputToggle, "Expected #rhythmDrawerInputToggle inside Rhythm Settings drawer");
    const inputPressedBefore = inputToggle.getAttribute("aria-pressed");
    inputToggle.click();
    const inputToggleAfter = boardEl.querySelector("#rhythmDrawerInputToggle");
    assert.notStrictEqual(inputToggleAfter.getAttribute("aria-pressed"), inputPressedBefore, "#rhythmDrawerInputToggle click must toggle input mode");
    assert.strictEqual(rescueReloadCalls, 0, "#rhythmDrawerInputToggle must not trigger rescue reloadPage()");
    inputToggleAfter.click(); // switch back to mic mode so #rhythmAudioRescueBtn is active

    // #rhythmAudioRescueBtn switches to tap and triggers reloadPage() (#133/#135)
    const rescueBtn = boardEl.querySelector("#rhythmAudioRescueBtn");
    assert.ok(rescueBtn, "Expected #rhythmAudioRescueBtn on Rhythm Match board");
    assert.ok(rescueBtn._listenerCount("click") >= 1, "#rhythmAudioRescueBtn must have a click listener");
    rescueBtn.click();
    assert.strictEqual(rescueReloadCalls, 1, "#rhythmAudioRescueBtn click must invoke reloadPage() once");

    ctrl.unmount();
  } finally {
    global.document = prevDoc;
  }
}

// ---------------------------------------------------------------------------
// Test 7: Whack-a-Mole & Stepping Stones Dry-Run Buttons
// ---------------------------------------------------------------------------
async function testWhackAndSteppingDryRunButtons() {
  const WhackEngine = require(path.join(WEB_POC_DIR, "games", "whack-a-mole", "engine.js"));
  const WhackApp = require(path.join(WEB_POC_DIR, "games", "whack-a-mole", "app.js"));
  const StepEngine = require(path.join(WEB_POC_DIR, "games", "stepping-stones", "engine.js"));
  const StepApp = require(path.join(WEB_POC_DIR, "games", "stepping-stones", "app.js"));
  const Critters = require(path.join(WEB_POC_DIR, "shared", "critters.js"));
  const VoiceMatcher = require(path.join(WEB_POC_DIR, "shared", "voice-matcher.js"));

  const doc = createMockDocument(["moleGrid", "trailBoard", "gameDryRunBar"]);
  const prevDoc = global.document;
  global.document = doc;
  try {
    // Whack-a-Mole
    const whackSim = [];
    const whackCtrl = WhackApp.createController({
      doc,
      engineMod: WhackEngine,
      crittersMod: Critters,
      voiceMatcher: VoiceMatcher,
      boardEl: doc.getElementById("moleGrid"),
      dryRunBarEl: doc.getElementById("gameDryRunBar"),
      getRecognizer: () => ({ mode: "dry-run", simulateWord(w) { whackSim.push(w); } }),
      setTimeoutFn: () => 1,
      clearTimeoutFn: () => {},
    });
    const sampleItems = [
      { id: "color-red", domain: "05_colors_measurement", prompt_text: "red", tier: 1, voice_keywords: ["red"], accepted_utterances: ["red"], visual_path: "r.svg", audio_path: "r.wav" },
      { id: "color-blue", domain: "05_colors_measurement", prompt_text: "blue", tier: 1, voice_keywords: ["blue"], accepted_utterances: ["blue"], visual_path: "b.svg", audio_path: "b.wav" },
    ];
    whackCtrl.createEngineForSession(sampleItems, { domains: ["05_colors_measurement"], tier: 1 });
    whackCtrl.startRound(1000);
    whackCtrl.renderBoard();

    const whackBtns = doc.getElementById("gameDryRunBar").querySelectorAll(".sim-btn");
    const whackSecondary = doc.getElementById("gameDryRunBar").querySelectorAll(".sim-btn.secondary");
    assert.ok(whackBtns.length >= 2, "Expected >=2 #gameDryRunBar .sim-btn buttons in Whack-a-Mole");
    assert.ok(whackSecondary.length >= 1, "Expected .sim-btn.secondary ('wrong word') in Whack-a-Mole");
    for (const b of whackBtns) b.click();
    assert.ok(whackSim.includes("banana"), "Clicking Whack-a-Mole 'wrong word' button must simulate 'banana'");
    whackCtrl.unmount();

    // Stepping Stones
    const stepSim = [];
    const stepCtrl = StepApp.createController({
      engineMod: StepEngine,
      crittersMod: Critters,
      voiceMatcher: VoiceMatcher,
      boardEl: doc.getElementById("trailBoard"),
      dryRunBarEl: doc.getElementById("gameDryRunBar"),
      getRecognizer: () => ({ mode: "dry-run", simulateWord(w) { stepSim.push(w); } }),
    });
    stepCtrl.createEngineForSession(sampleItems, { domains: ["05_colors_measurement"], tier: 1 });
    stepCtrl.startRound(1000);
    stepCtrl.renderBoard();

    const stepBtns = doc.getElementById("gameDryRunBar").querySelectorAll(".sim-btn");
    const stepSecondary = doc.getElementById("gameDryRunBar").querySelectorAll(".sim-btn.secondary");
    assert.ok(stepBtns.length >= 3, "Expected >=3 #gameDryRunBar .sim-btn buttons in Stepping Stones");
    assert.ok(stepSecondary.length >= 2, "Expected 2 .sim-btn.secondary buttons ('repeat', 'wrong word') in Stepping Stones");
    for (const b of stepBtns) b.click();
    assert.ok(stepSim.includes("repeat"), "Clicking Stepping Stones 'repeat' button must simulate 'repeat'");
    assert.ok(stepSim.includes("banana"), "Clicking Stepping Stones 'wrong word' button must simulate 'banana'");
    stepCtrl.reset();
  } finally {
    global.document = prevDoc;
  }
}

// ---------------------------------------------------------------------------
// Test 8: Voice Spike (/web-poc/spike-voice/app.js) Runtime Button Clicks
// ---------------------------------------------------------------------------
async function testVoiceSpikeButtons() {
  const spikeSrc = fs.readFileSync(path.join(WEB_POC_DIR, "spike-voice", "app.js"), "utf8");
  const ids = [
    "swStatus", "statusBadge", "stagePrompt", "rmsMeter",
    "startBtn", "stopBtn", "exportBtn", "dryRunBar",
    "vadThresholdVal", "loadTimeVal", "modelSizeVal", "stabilityVal", "latencyVal", "fpVal", "logBox",
  ];
  const doc = createMockDocument(ids);
  doc.getElementById("stopBtn").disabled = true;
  doc.getElementById("dryRunBar").hidden = true;
  for (const w of ["red", "two", "blue", "seven", "stop"]) {
    const b = createMockElement("button", "");
    b.setAttribute("data-sim-word", w);
    b.textContent = w;
    doc.getElementById("dryRunBar").appendChild(b);
  }

  let anchorClicked = false;
  const origCreate = doc.createElement.bind(doc);
  doc.createElement = (tag) => {
    const el = origCreate(tag);
    if (String(tag).toLowerCase() === "a") {
      el.click = () => { anchorClicked = true; };
    }
    return el;
  };

  const sandbox = {
    window: { location: { href: "http://127.0.0.1:8444/web-poc/spike-voice/index.html" } },
    document: doc,
    navigator: {},
    URL: { createObjectURL: () => "blob:mock", revokeObjectURL: () => {} },
    Blob: function MockBlob(parts) { this.parts = parts; },
    performance: { now: () => 100 },
    console,
    setTimeout,
    clearTimeout,
    setInterval: () => 1,
    clearInterval: () => {},
    Apps4KidsCalibration: {
      createCalibrationState: () => ({ stage: 1, passed: false }),
      feedAmbientSample: () => ({ done: false, rms: 0.01 }),
      feedSpeechCheck: () => ({ passed: false }),
    },
    Apps4KidsVocabMatcher: {
      matchUtterance: (w) => ({ matched: true, canonical: w }),
    },
    Apps4KidsVoskAdapter: {
      createRecognizer: async () => ({
        mode: "dry-run",
        simulateWord() {},
        stop() {},
      }),
    },
  };
  sandbox.globalThis = sandbox;
  vm.runInNewContext(spikeSrc, sandbox, { filename: "spike-voice/app.js" });

  assert.ok(doc.getElementById("startBtn")._listenerCount("click") >= 1, "#startBtn must have click listener");
  assert.ok(doc.getElementById("stopBtn")._listenerCount("click") >= 1, "#stopBtn must have click listener");
  assert.ok(doc.getElementById("exportBtn")._listenerCount("click") >= 1, "#exportBtn must have click listener");

  // Click export, stop, and all [data-sim-word] buttons with zero thrown errors
  doc.getElementById("exportBtn").click();
  assert.ok(doc.getElementById("logBox").textContent.includes("Benchmark JSON exported:"), "#exportBtn click must export benchmark JSON to #logBox");
  doc.getElementById("stopBtn").click();
  for (const b of doc.getElementById("dryRunBar").querySelectorAll("[data-sim-word]")) {
    b.click();
  }
}

async function main() {
  await runTest("1. Static HTML <button> wiring audit (web-poc/index.html + spike-voice/index.html)", testStaticHtmlButtonsWired);
  await runTest("2. Shell Setup, Mic Check (#screenCalib), Play & Win button clicks", testShellSetupCalibAndWinButtons);
  await runTest("3. Memory Match setup chips, .memory-card taps, and dry-run .sim-btn", testMemoryMatchButtons);
  await runTest("4. Fact Bubbles setup chips and dry-run .sim-btn", testFactBubblesButtons);
  await runTest("5. Sequence Snake setup chips and .snake-avatar-btn", testSequenceSnakeButtons);
  await runTest("6. Rhythm Match setup input/tempo/groove chips, #rhythmPreviewBtn, #rhythmTapBtn, #rhythmAudioRescueBtn, and Settings drawer toggles", testRhythmMatchButtons);
  await runTest("7. Whack-a-Mole & Stepping Stones dry-run .sim-btn + .sim-btn.secondary", testWhackAndSteppingDryRunButtons);
  await runTest("8. Voice Spike (#startBtn, #stopBtn, #exportBtn, [data-sim-word]) button clicks", testVoiceSpikeButtons);
  console.log("ALL 8 BUTTON-MAPPING TESTS PASSED.");
}

main().catch((err) => {
  console.error("BUTTON-MAPPING TEST FAILED:", err);
  process.exit(1);
});
