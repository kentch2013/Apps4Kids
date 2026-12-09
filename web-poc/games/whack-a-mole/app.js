(function () {
  "use strict";

  const Launcher = window.Apps4KidsLauncher;
  const EngineMod = window.Apps4KidsWhackAMoleEngine;
  const Critters = window.Apps4KidsCritters;
  const SteppingStonesEngineMod = window.Apps4KidsSteppingStonesEngine;
  const SteppingStonesApp = window.Apps4KidsSteppingStonesApp;
  const MemoryMatchEngineMod = window.Apps4KidsMemoryMatchEngine;
  const MemoryMatchApp = window.Apps4KidsMemoryMatchApp;
  const HexBubbleEngineMod = window.Apps4KidsHexBubbleEngine;
  const FactFamilyRulesMod = window.Apps4KidsFactFamilyRules;
  const FactBubbleApp = window.Apps4KidsFactBubbleApp;
  const SequenceSnakeEngineMod = window.Apps4KidsSequenceSnakeEngine;
  const DirectionalVoiceMod = window.Apps4KidsDirectionalVoice;
  const SequenceSnakeApp = window.Apps4KidsSequenceSnakeApp;
  const ApiKeyStoreMod = window.Apps4KidsApiKeyStore;
  const MicRhythmMod = window.Apps4KidsMicRhythm;
  const LyriaRealtimeMod = window.Apps4KidsLyriaRealtime;
  const RhythmEngineMod = window.Apps4KidsRhythmEngine;
  const RhythmApp = window.Apps4KidsRhythmApp;
  const VoiceMatcher = window.Apps4KidsVoiceMatcher;
  const Cal = window.Apps4KidsCalibration;
  const Resampler = window.Apps4KidsResampler;
  const VoskAdapter = window.Apps4KidsVoskAdapter;

  const screens = {
    setup: document.getElementById("screenSetup"),
    calib: document.getElementById("screenCalib"),
    game: document.getElementById("screenGame"),
    win: document.getElementById("screenWin"),
  };

  const els = {
    swStatus: document.getElementById("swStatus"),
    appVersionBadge: document.getElementById("appVersionBadge"),
    flowSkillBtn: document.getElementById("flowSkillBtn"),
    flowGameBtn: document.getElementById("flowGameBtn"),
    setupStepsContainer: document.getElementById("setupStepsContainer"),
    setupDomainsHeading: document.getElementById("setupDomainsHeading"),
    setupTierHeading: document.getElementById("setupTierHeading"),
    setupGamesHeading: document.getElementById("setupGamesHeading"),
    domainList: document.getElementById("domainList"),
    soonDomainsDetails: document.getElementById("soonDomainsDetails"),
    soonDomainList: document.getElementById("soonDomainList"),
    tierList: document.getElementById("tierList"),
    gameList: document.getElementById("gameList"),
    memorySetupCard: document.getElementById("memorySetupCard"),
    memoryPresetList: document.getElementById("memoryPresetList"),
    memoryDeckList: document.getElementById("memoryDeckList"),
    memoryChunkList: document.getElementById("memoryChunkList"),
    bubbleSetupCard: document.getElementById("bubbleSetupCard"),
    bubbleModeList: document.getElementById("bubbleModeList"),
    bubbleRangeList: document.getElementById("bubbleRangeList"),
    snakeSetupCard: document.getElementById("snakeSetupCard"),
    snakeModeList: document.getElementById("snakeModeList"),
    snakeAvatarList: document.getElementById("snakeAvatarList"),
    rhythmSetupCard: document.getElementById("rhythmSetupCard"),
    rhythmApiKeyInput: document.getElementById("rhythmApiKeyInput"),
    rhythmSaveKeyBtn: document.getElementById("rhythmSaveKeyBtn"),
    rhythmClearKeyBtn: document.getElementById("rhythmClearKeyBtn"),
    rhythmKeyStatus: document.getElementById("rhythmKeyStatus"),
    rhythmSensitivityInput: document.getElementById("rhythmSensitivityInput"),
    rhythmSensitivityValue: document.getElementById("rhythmSensitivityValue"),
    startSetupBtn: document.getElementById("startSetupBtn"),
    micCheckBtn: document.getElementById("micCheckBtn"),
    setupError: document.getElementById("setupError"),

    calibStartBtn: document.getElementById("calibStartBtn"),
    calibSkipBtn: document.getElementById("calibSkipBtn"),
    calibBackBtn: document.getElementById("calibBackBtn"),
    calibPrompt: document.getElementById("calibPrompt"),
    calibError: document.getElementById("calibError"),
    calibMeter: document.getElementById("calibMeter"),
    calibDryRunBar: document.getElementById("calibDryRunBar"),

    starBar: document.getElementById("starBar"),
    micIndicator: document.getElementById("micIndicator"),
    moleGrid: document.getElementById("moleGrid"),
    trailBoard: document.getElementById("trailBoard"),
    memoryBoard: document.getElementById("memoryBoard"),
    bubbleBoard: document.getElementById("bubbleBoard"),
    snakeBoard: document.getElementById("snakeBoard"),
    rhythmBoard: document.getElementById("rhythmBoard"),
    parentExitBtn: document.getElementById("parentExitBtn"),
    gameDryRunBar: document.getElementById("gameDryRunBar"),

    winStars: document.getElementById("winStars"),
    winSummary: document.getElementById("winSummary"),
    playAgainBtn: document.getElementById("playAgainBtn"),
    changeSkillBtn: document.getElementById("changeSkillBtn"),
  };

  let gamesManifest = null;
  let assetsManifest = null;
  let curriculumByDomain = {};

  let launcherFlow = "skill_to_game"; // skill_to_game | game_to_skill
  let selectedDomains = ["02_numbers_quantities", "05_colors_measurement"];
  let selectedTier = 1;
  let selectedGameId = "whack-a-mole";
  let selectedMemoryPreset = "5x2";
  let selectedMemoryDeck = "colors";
  let selectedMemoryChunk = "auto";
  let selectedBubbleMode = "clear";
  let selectedBubbleRange = "1-10";
  let selectedSnakeMode = "numbers_1_5";
  let selectedSnakeAvatar = "green";

  let activeSessionConfig = null;
  let steppingStonesCtrl = null;
  let memoryMatchCtrl = null;
  let factBubbleCtrl = null;
  let sequenceSnakeCtrl = null;
  let rhythmMatchCtrl = null;
  let engine = null;
  let tickTimer = null;
  let bopTimers = new Map();
  let peekTimers = new Map();
  const CRITTER_SPRITE_PREFIX = "../assets/visuals/critters/";
  const PEEK_THEN_POP_MS = 460;
  const BOP_REACTION_MS = 820;
  let audioCtx = null;
  let mediaStream = null;
  let captureNode = null;
  let silentGain = null;
  let reusableBuf16 = null;
  let sfxBuffers = {};
  let recognizer = null;
  let voicePhase = "idle"; // idle | stageA | stageB | playing
  let stageAFrames = [];
  let stageAStart = 0;
  let vadThreshold = 0.02;
  let stageBSession = null;
  let activeAudioEl = null;
  let activeAudioFinish = null;
  let sessionToken = 0;
  let promptMicGated = false;

  function showScreen(name) {
    Object.keys(screens).forEach(function (key) {
      screens[key].hidden = key !== name;
    });
  }

  const APP_VERSION = "0.1.0";
  const SW_CACHE_NAME = "apps4kids-webpoc-v28";

  function formatVersionBadge(appVersion, cacheName) {
    const match = String(cacheName || "").match(/-(v\d+)$/);
    const swTag = match ? match[1] : String(cacheName || "sw");
    return "v" + appVersion + " \u00b7 SW " + swTag;
  }
  const REQUIRED_SHELL_URLS = [
    "./index.html",
    "./styles.css",
    "./launcher.js",
    "./shared/critters.js",
    "./shared/concept-key.js",
    "./shared/coordinate-grid.js",
    "./shared/hex-bubble-engine.js",
    "./shared/fact-family-rules.js",
    "./shared/sequence-snake-engine.js",
    "./shared/directional-voice.js",
    "./shared/api-key-store.js",
    "./shared/mic-rhythm.js",
    "./shared/lyria-realtime.js",
    "./games/whack-a-mole/engine.js",
    "./games/whack-a-mole/critters.js",
    "./games/whack-a-mole/app.js",
    "./games/stepping-stones/engine.js",
    "./games/stepping-stones/app.js",
    "./games/memory-match/engine.js",
    "./games/memory-match/app.js",
    "./games/fact-bubble-shooter/app.js",
    "./games/sequence-snake/app.js",
    "./games/rhythm-match/engine.js",
    "./games/rhythm-match/app.js",
    "./spike-voice/index.html",
  ];
  const OPTIONAL_VOSK_URLS = [
    "./spike-voice/vendor/vosk/vosk.js",
    "./spike-voice/vendor/vosk/vosk-model-small-en-us-0.15.tar.gz",
  ];

  function collectExpectedAssetUrls(manifest) {
    const urls = [];
    const seen = new Set();
    if (!manifest || typeof manifest !== "object") return urls;

    function addRel(rel) {
      if (!rel || typeof rel !== "string") return;
      if (/^https?:\/\//i.test(rel) || rel.startsWith("//")) return;
      const abs = new URL("../" + rel.replace(/^\/+/, ""), window.location.href).href;
      if (!seen.has(abs)) {
        seen.add(abs);
        urls.push(abs);
      }
    }

    if (manifest.sfx && typeof manifest.sfx === "object") {
      Object.keys(manifest.sfx).forEach(function (k) {
        if (manifest.sfx[k] && manifest.sfx[k].path) addRel(manifest.sfx[k].path);
      });
    }
    if (manifest.prompts && typeof manifest.prompts === "object") {
      Object.keys(manifest.prompts).forEach(function (k) {
        if (manifest.prompts[k] && manifest.prompts[k].path) addRel(manifest.prompts[k].path);
      });
    }
    if (manifest.items && typeof manifest.items === "object") {
      Object.keys(manifest.items).forEach(function (id) {
        const entry = manifest.items[id];
        if (!entry) return;
        if (entry.audio) addRel(entry.audio);
        if (entry.visual && entry.visual.svg) addRel(entry.visual.svg);
      });
    }
    if (manifest.critters && typeof manifest.critters === "object") {
      Object.keys(manifest.critters).forEach(function (species) {
        const entry = manifest.critters[species];
        if (!entry) return;
        if (entry.normal) addRel(entry.normal);
        if (entry.bopped) addRel(entry.bopped);
      });
    }
    return urls;
  }

  async function verifyOfflineCacheReady() {
    if (typeof caches === "undefined" || typeof caches.open !== "function") {
      return { shellReady: false, voskCached: false };
    }
    const cache = await caches.open(SW_CACHE_NAME);
    const manifestUrl = new URL("../assets/manifest.json", window.location.href).href;
    const manifestRes = await cache.match(manifestUrl);
    if (!manifestRes) return { shellReady: false, voskCached: false };
    const manifest = await manifestRes.json();
    const expectedUrls = collectExpectedAssetUrls(manifest);
    if (expectedUrls.length === 0) return { shellReady: false, voskCached: false };
    const cachedKeys = await cache.keys();
    const cachedSet = new Set(
      cachedKeys.map(function (req) {
        return req.url;
      })
    );
    const shellValid = REQUIRED_SHELL_URLS.every(function (rel) {
      return cachedSet.has(new URL(rel, window.location.href).href);
    });
    const manifestValid = expectedUrls.every(function (url) {
      return cachedSet.has(url);
    });
    const voskCached = OPTIONAL_VOSK_URLS.every(function (rel) {
      return cachedSet.has(new URL(rel, window.location.href).href);
    });
    return {
      shellReady: shellValid && manifestValid,
      voskCached,
    };
  }

  function registerServiceWorker() {
    if (!("serviceWorker" in navigator)) {
      els.swStatus.textContent = "Offline cache unavailable";
      return;
    }
    els.swStatus.textContent = "Caching offline pack...";

    function refreshOfflineStatus() {
      return verifyOfflineCacheReady().then(function (status) {
        if (!status || !status.shellReady) {
          els.swStatus.textContent = "Caching offline pack...";
        } else if (status.voskCached) {
          els.swStatus.textContent = "Ready for Airplane Mode (Vosk cached)";
        } else {
          els.swStatus.textContent = "Ready for Airplane Mode (dry-run only)";
        }
      });
    }

    navigator.serviceWorker.addEventListener("controllerchange", function () {
      refreshOfflineStatus().catch(function () {});
    });

    navigator.serviceWorker
      .register("./sw.js", { scope: "/" })
      .catch(function () {
        return navigator.serviceWorker.register("./sw.js");
      })
      .then(function () {
        return navigator.serviceWorker.ready;
      })
      .then(refreshOfflineStatus)
      .catch(function () {
        els.swStatus.textContent = "Local session";
      });
  }

  async function predecodeSfxBuffers() {
    sfxBuffers = {};
    if (!audioCtx || typeof audioCtx.decodeAudioData !== "function") return;
    if (!assetsManifest || !assetsManifest.sfx) return;

    const entries = Object.keys(assetsManifest.sfx);
    await Promise.all(
      entries.map(async function (key) {
        const meta = assetsManifest.sfx[key];
        if (!meta || !meta.path) return;
        try {
          const res = await fetch("../" + meta.path);
          if (!res.ok) return;
          const arrayBuf = await res.arrayBuffer();
          const decoded = await audioCtx.decodeAudioData(arrayBuf.slice(0));
          sfxBuffers[key] = decoded;
        } catch (_err) {
          // Graceful fallback to HTMLAudioElement in playSfx
        }
      })
    );
  }

  function playAudioRel(relPath) {
    return new Promise(function (resolve) {
      if (!relPath) {
        resolve();
        return;
      }
      if (activeAudioFinish) {
        const prevFinish = activeAudioFinish;
        activeAudioFinish = null;
        prevFinish();
      }
      const audio = new Audio("../" + relPath);
      activeAudioEl = audio;
      let done = false;
      function finish() {
        if (done) return;
        done = true;
        if (activeAudioEl === audio) {
          activeAudioEl = null;
          activeAudioFinish = null;
        }
        resolve();
      }
      activeAudioFinish = finish;
      audio.addEventListener("ended", finish, { once: true });
      audio.addEventListener("error", finish, { once: true });
      const p = audio.play();
      if (p && typeof p.catch === "function") {
        p.catch(finish);
      }
    });
  }

  function playSfx(key) {
    if (audioCtx && sfxBuffers[key]) {
      try {
        const src = audioCtx.createBufferSource();
        src.buffer = sfxBuffers[key];
        src.connect(audioCtx.destination);
        src.start(0);
        return;
      } catch (_err) {
        // Fallback below
      }
    }
    if (!assetsManifest || !assetsManifest.sfx || !assetsManifest.sfx[key]) return;
    const audio = new Audio("../" + assetsManifest.sfx[key].path);
    const p = audio.play();
    if (p && typeof p.catch === "function") {
      p.catch(function () {});
    }
  }

  async function playPromptSequence(audioSequence) {
    if (!Array.isArray(audioSequence) || audioSequence.length === 0) return;
    const myToken = sessionToken;
    promptMicGated = true;
    renderBoard();
    for (const token of audioSequence) {
      if (myToken !== sessionToken || voicePhase !== "playing") return;
      if (token.startsWith("prompt:")) {
        const key = token.slice("prompt:".length);
        const entry = assetsManifest && assetsManifest.prompts && assetsManifest.prompts[key];
        if (entry) await playAudioRel(entry.path);
      } else if (token.startsWith("item:")) {
        const id = token.slice("item:".length);
        const entry = assetsManifest && assetsManifest.items && assetsManifest.items[id];
        if (entry) await playAudioRel(entry.audio);
      }
    }
    if (myToken !== sessionToken || voicePhase !== "playing") return;
    promptMicGated = false;
    renderBoard();
  }

  async function playHintSequence(audioSequence) {
    const myToken = sessionToken;
    for (const token of audioSequence) {
      if (myToken !== sessionToken || voicePhase !== "playing") return;
      if (token.startsWith("prompt:")) {
        const key = token.slice("prompt:".length);
        const entry = assetsManifest && assetsManifest.prompts && assetsManifest.prompts[key];
        if (entry) await playAudioRel(entry.path);
      } else if (token.startsWith("item:")) {
        const id = token.slice("item:".length);
        const entry = assetsManifest && assetsManifest.items && assetsManifest.items[id];
        if (entry) await playAudioRel(entry.audio);
      }
    }
    if (myToken !== sessionToken || voicePhase !== "playing") return;
    if (engine && typeof engine.finishHintPlayback === "function") {
      engine.finishHintPlayback(Date.now());
      renderBoard();
    }
  }

  function renderSetup() {
    const isSkillFlow = launcherFlow === "skill_to_game";
    els.flowSkillBtn.classList.toggle("active", isSkillFlow);
    els.flowSkillBtn.setAttribute("aria-selected", String(isSkillFlow));
    els.flowGameBtn.classList.toggle("active", !isSkillFlow);
    els.flowGameBtn.setAttribute("aria-selected", String(!isSkillFlow));
    if (els.setupStepsContainer) {
      els.setupStepsContainer.classList.toggle("flow-game-first", !isSkillFlow);
    }
    if (els.setupDomainsHeading) {
      els.setupDomainsHeading.textContent = isSkillFlow
        ? "1. Pick Skill Domains"
        : "2. Pick Skill Domains";
    }
    if (els.setupTierHeading) {
      els.setupTierHeading.textContent = isSkillFlow
        ? "2. Pick Difficulty Tier"
        : "3. Pick Difficulty Tier";
    }
    if (els.setupGamesHeading) {
      els.setupGamesHeading.textContent = isSkillFlow
        ? "3. Pick Game"
        : "1. Pick Game";
    }
    els.setupError.textContent = "";

    els.domainList.innerHTML = "";
    if (els.soonDomainList) {
      els.soonDomainList.innerHTML = "";
    }
    const eligibleSkills =
      launcherFlow === "game_to_skill"
        ? Launcher.getEligibleSkills(gamesManifest, selectedGameId)
        : null;
    const activeSkillIds = eligibleSkills
      ? new Set(
          eligibleSkills.domains.map(function (d) {
            return d.id;
          })
        )
      : null;

    let soonCount = 0;
    for (const dom of gamesManifest.domains) {
      const btn = document.createElement("button");
      btn.type = "button";
      const enabled = dom.active && (!activeSkillIds || activeSkillIds.has(dom.id));
      const isSelected = enabled && selectedDomains.includes(dom.id);
      btn.className = "chip" + (isSelected ? " selected" : "");
      btn.disabled = !enabled;
      btn.textContent = dom.active ? dom.label : dom.label + " (Soon)";
      btn.addEventListener("click", function () {
        if (!enabled) return;
        if (selectedDomains.includes(dom.id)) {
          if (selectedDomains.length > 1) {
            selectedDomains = selectedDomains.filter(function (id) {
              return id !== dom.id;
            });
          }
        } else {
          selectedDomains = selectedDomains.concat(dom.id);
        }
        renderSetup();
      });
      if (!dom.active && els.soonDomainList) {
        els.soonDomainList.appendChild(btn);
        soonCount += 1;
      } else {
        els.domainList.appendChild(btn);
      }
    }
    if (els.soonDomainsDetails) {
      els.soonDomainsDetails.hidden = soonCount === 0;
    }

    els.tierList.innerHTML = "";
    const tiers = eligibleSkills ? eligibleSkills.tiers : [1, 2, 3, 4];
    for (const t of tiers) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "chip" + (selectedTier === t ? " selected" : "");
      btn.textContent = "Tier " + t;
      btn.addEventListener("click", function () {
        selectedTier = t;
        renderSetup();
      });
      els.tierList.appendChild(btn);
    }

    els.gameList.innerHTML = "";
    const gamesToShow =
      launcherFlow === "skill_to_game"
        ? Launcher.getEligibleGames(gamesManifest, selectedDomains, selectedTier)
        : gamesManifest.games;

    if (gamesToShow.length === 0) {
      const empty = document.createElement("p");
      empty.className = "muted";
      empty.textContent = "No games match this skill selection yet.";
      els.gameList.appendChild(empty);
      els.startSetupBtn.disabled = true;
      if (els.micCheckBtn) els.micCheckBtn.disabled = true;
      return;
    }

    if (
      !gamesToShow.some(function (g) {
        return g.id === selectedGameId;
      })
    ) {
      selectedGameId = gamesToShow[0].id;
    }

    for (const game of gamesToShow) {
      const card = document.createElement("button");
      card.type = "button";
      card.className = "game-card" + (selectedGameId === game.id ? " selected" : "");
      card.innerHTML =
        "<strong>" + game.name + "</strong><span>" + game.tagline + "</span>";
      card.addEventListener("click", function () {
        selectedGameId = game.id;
        renderSetup();
      });
      els.gameList.appendChild(card);
    }
    renderMemorySetupOptions();
    renderBubbleSetupOptions();
    renderSnakeSetupOptions();
    renderRhythmSetupOptions();
    els.startSetupBtn.disabled = false;
    if (els.micCheckBtn) els.micCheckBtn.disabled = false;
  }

  function renderMemorySetupOptions() {
    if (!els.memorySetupCard) return;
    const showMemory = selectedGameId === "memory-match";
    els.memorySetupCard.hidden = !showMemory;
    if (!showMemory) return;

    if (els.memoryPresetList) {
      els.memoryPresetList.innerHTML = "";
      const presets = [
        { id: "5x2", label: "5x2 Easy (5 pairs)" },
        { id: "5x4", label: "5x4 Challenge (10 pairs)" },
      ];
      for (const p of presets) {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "chip" + (selectedMemoryPreset === p.id ? " selected" : "");
        btn.textContent = p.label;
        btn.addEventListener("click", function () {
          selectedMemoryPreset = p.id;
          renderMemorySetupOptions();
        });
        els.memoryPresetList.appendChild(btn);
      }
    }

    if (els.memoryDeckList) {
      els.memoryDeckList.innerHTML = "";
      const decks = [
        { id: "colors", label: "Colors" },
        { id: "shapes", label: "Shapes" },
        { id: "critters", label: "Storybook Critters" },
      ];
      for (const d of decks) {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "chip" + (selectedMemoryDeck === d.id ? " selected" : "");
        btn.textContent = d.label;
        btn.addEventListener("click", function () {
          selectedMemoryDeck = d.id;
          renderMemorySetupOptions();
        });
        els.memoryDeckList.appendChild(btn);
      }
    }

    if (els.memoryChunkList) {
      els.memoryChunkList.innerHTML = "";
      const chunks = [
        { id: "auto", label: "Auto-cycle A-Z" },
        { id: "A-E", label: "A-E" },
        { id: "F-J", label: "F-J" },
        { id: "K-O", label: "K-O" },
        { id: "P-T", label: "P-T" },
        { id: "V-Z", label: "V-Z" },
      ];
      for (const c of chunks) {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "chip" + (selectedMemoryChunk === c.id ? " selected" : "");
        btn.textContent = c.label;
        btn.addEventListener("click", function () {
          selectedMemoryChunk = c.id;
          renderMemorySetupOptions();
        });
        els.memoryChunkList.appendChild(btn);
      }
    }
  }

  function renderStars(container, filled, total) {
    container.innerHTML = "";
    for (let i = 0; i < total; i++) {
      const span = document.createElement("span");
      span.className = "star" + (i < filled ? " earned" : "");
      span.textContent = "\u2605";
      container.appendChild(span);
    }
  }

  function isSteppingStonesActive() {
    return selectedGameId === "stepping-stones" && Boolean(steppingStonesCtrl);
  }

  function renderBubbleSetupOptions() {
    if (!els.bubbleSetupCard) return;
    const showBubble = selectedGameId === "fact-bubble-shooter";
    els.bubbleSetupCard.hidden = !showBubble;
    if (!showBubble) return;

    if (els.bubbleModeList) {
      els.bubbleModeList.innerHTML = "";
      const modes = [
        { id: "clear", label: "Clear the Board" },
        { id: "endless", label: "Endless" },
      ];
      for (const m of modes) {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "chip" + (selectedBubbleMode === m.id ? " selected" : "");
        btn.textContent = m.label;
        btn.addEventListener("click", function () {
          selectedBubbleMode = m.id;
          renderBubbleSetupOptions();
        });
        els.bubbleModeList.appendChild(btn);
      }
    }

    if (els.bubbleRangeList) {
      els.bubbleRangeList.innerHTML = "";
      const presets =
        FactFamilyRulesMod && Array.isArray(FactFamilyRulesMod.RANGE_PRESETS)
          ? FactFamilyRulesMod.RANGE_PRESETS
          : [
              { id: "1-5", label: "1–5" },
              { id: "1-8", label: "1–8" },
              { id: "1-10", label: "1–10" },
              { id: "1-11", label: "1–11" },
            ];
      for (const p of presets) {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "chip" + (selectedBubbleRange === p.id ? " selected" : "");
        btn.textContent = p.label;
        btn.addEventListener("click", function () {
          selectedBubbleRange = p.id;
          renderBubbleSetupOptions();
        });
        els.bubbleRangeList.appendChild(btn);
      }
    }
  }

  function isMemoryMatchActive() {
    return selectedGameId === "memory-match" && Boolean(memoryMatchCtrl);
  }

  function isFactBubbleActive() {
    return selectedGameId === "fact-bubble-shooter" && Boolean(factBubbleCtrl);
  }

  function renderSnakeSetupOptions() {
    if (!els.snakeSetupCard) return;
    const showSnake = selectedGameId === "sequence-snake";
    els.snakeSetupCard.hidden = !showSnake;
    if (!showSnake) return;

    if (els.snakeModeList) {
      els.snakeModeList.innerHTML = "";
      const modes =
        SequenceSnakeApp && Array.isArray(SequenceSnakeApp.SEQUENCE_MODE_OPTIONS)
          ? SequenceSnakeApp.SEQUENCE_MODE_OPTIONS
          : [
              { id: "numbers_1_5", label: "Numbers 1-5" },
              { id: "numbers_1_10", label: "Numbers 1-10" },
              { id: "words", label: "Words (CAT, DOG, SUN, FROG)" },
            ];
      for (const m of modes) {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "chip" + (selectedSnakeMode === m.id ? " selected" : "");
        btn.textContent = m.label;
        btn.addEventListener("click", function () {
          selectedSnakeMode = m.id;
          renderSnakeSetupOptions();
        });
        els.snakeModeList.appendChild(btn);
      }
    }

    if (els.snakeAvatarList) {
      els.snakeAvatarList.innerHTML = "";
      const avatars =
        SequenceSnakeApp && Array.isArray(SequenceSnakeApp.AVATAR_OPTIONS)
          ? SequenceSnakeApp.AVATAR_OPTIONS
          : [
              { id: "red", label: "Red" },
              { id: "orange", label: "Orange" },
              { id: "yellow", label: "Yellow" },
              { id: "green", label: "Green" },
              { id: "blue", label: "Blue" },
              { id: "purple", label: "Purple" },
              { id: "rainbow", label: "Rainbow" },
            ];
      for (const av of avatars) {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "snake-avatar-btn" + (selectedSnakeAvatar === av.id ? " selected" : "");
        btn.setAttribute("data-avatar-id", av.id);
        btn.setAttribute("aria-pressed", selectedSnakeAvatar === av.id ? "true" : "false");
        const swatch = document.createElement("span");
        swatch.className = "snake-avatar-swatch avatar-" + av.id;
        swatch.setAttribute("aria-hidden", "true");
        const txt = document.createElement("span");
        txt.textContent = av.label;
        btn.appendChild(swatch);
        btn.appendChild(txt);
        btn.addEventListener("click", function () {
          selectedSnakeAvatar = av.id;
          renderSnakeSetupOptions();
        });
        els.snakeAvatarList.appendChild(btn);
      }
    }
  }

  function renderRhythmSetupOptions() {
    if (!els.rhythmSetupCard) return;
    const showRhythm = selectedGameId === "rhythm-match";
    els.rhythmSetupCard.hidden = !showRhythm;
    if (!showRhythm) return;
    if (els.rhythmKeyStatus && ApiKeyStoreMod) {
      els.rhythmKeyStatus.textContent = ApiKeyStoreMod.hasApiKey()
        ? "API key saved locally (Lyria RealTime live music ready)"
        : "Offline click-track mode (no key saved)";
    }
    if (els.rhythmSensitivityInput && ApiKeyStoreMod) {
      const sens = ApiKeyStoreMod.getMicSensitivity();
      els.rhythmSensitivityInput.value = String(sens);
      if (els.rhythmSensitivityValue) {
        els.rhythmSensitivityValue.textContent = Math.round(sens * 100) + "%";
      }
    }
  }

  function isRhythmMatchActive() {
    return selectedGameId === "rhythm-match" && Boolean(rhythmMatchCtrl);
  }

  function ensureRhythmMatchController() {
    if (rhythmMatchCtrl || !RhythmApp || !RhythmEngineMod) {
      return rhythmMatchCtrl;
    }
    rhythmMatchCtrl = RhythmApp.createController({
      engineMod: RhythmEngineMod,
      apiKeyStoreMod: ApiKeyStoreMod,
      micRhythmMod: MicRhythmMod,
      lyriaRealtimeMod: LyriaRealtimeMod,
      crittersMod: Critters,
      boardEl: els.rhythmBoard,
      getAudioContext: function () {
        return audioCtx;
      },
      renderStars: function (filled, total) {
        renderStars(els.starBar, filled, total);
      },
      onRoundWin: function (starsEarned, maxStars, winSfx, roundSummary) {
        finishRoundWin(starsEarned, maxStars, winSfx, roundSummary);
      },
      onStopCommand: function () {
        teardownSession();
        showScreen("setup");
      },
    });
    return rhythmMatchCtrl;
  }

  function isSequenceSnakeActive() {
    return selectedGameId === "sequence-snake" && Boolean(sequenceSnakeCtrl);
  }

  function ensureSequenceSnakeController() {
    if (
      sequenceSnakeCtrl ||
      !SequenceSnakeApp ||
      !SequenceSnakeEngineMod ||
      !DirectionalVoiceMod
    ) {
      return sequenceSnakeCtrl;
    }
    sequenceSnakeCtrl = SequenceSnakeApp.createController({
      engineMod: SequenceSnakeEngineMod,
      voiceMod: DirectionalVoiceMod,
      crittersMod: Critters,
      boardEl: els.snakeBoard,
      dryRunBarEl: els.gameDryRunBar,
      renderStars: function (filled, total) {
        renderStars(els.starBar, filled, total);
      },
      playSfx: playSfx,
      playPromptSequence: playPromptSequence,
      onRoundWin: function (starsEarned, maxStars, winSfx, roundSummary) {
        finishRoundWin(starsEarned, maxStars, winSfx, roundSummary);
      },
      onStopCommand: function () {
        teardownSession();
        showScreen("setup");
      },
    });
    return sequenceSnakeCtrl;
  }

  function ensureFactBubbleController() {
    if (factBubbleCtrl || !FactBubbleApp || !HexBubbleEngineMod || !FactFamilyRulesMod) {
      return factBubbleCtrl;
    }
    factBubbleCtrl = FactBubbleApp.createController({
      hexEngine: HexBubbleEngineMod,
      rulesMod: FactFamilyRulesMod,
      crittersMod: Critters,
      boardEl: els.bubbleBoard,
      dryRunBarEl: els.gameDryRunBar,
      getRecognizer: function () {
        return recognizer;
      },
      renderStars: function (filled, total) {
        renderStars(els.starBar, filled, total);
      },
      playSfx: playSfx,
      onRoundWin: function (starsEarned, maxStars, winSfx, roundSummary) {
        finishRoundWin(starsEarned, maxStars, winSfx, roundSummary);
      },
      onStopCommand: function () {
        teardownSession();
        showScreen("setup");
      },
    });
    return factBubbleCtrl;
  }

  function ensureMemoryMatchController() {
    if (memoryMatchCtrl || !MemoryMatchApp || !MemoryMatchEngineMod) {
      return memoryMatchCtrl;
    }
    memoryMatchCtrl = MemoryMatchApp.createController({
      engineMod: MemoryMatchEngineMod,
      crittersMod: Critters,
      boardEl: els.memoryBoard,
      dryRunBarEl: els.gameDryRunBar,
      getAssetsManifest: function () {
        return assetsManifest;
      },
      getRecognizer: function () {
        return recognizer;
      },
      isPromptMicGated: function () {
        return promptMicGated;
      },
      renderStars: function (filled, total) {
        renderStars(els.starBar, filled, total);
      },
      setMicIndicator: function (isGated) {
        els.micIndicator.className = "mic-pill " + (isGated ? "gated" : "listening");
        els.micIndicator.setAttribute(
          "aria-label",
          isGated ? "Playing hint" : "Listening for child voice"
        );
      },
      playSfx: playSfx,
      playPromptSequence: playPromptSequence,
      onRoundWin: function (starsEarned, maxStars, winSfx) {
        finishRoundWin(starsEarned, maxStars, winSfx);
      },
      onStopCommand: function () {
        teardownSession();
        showScreen("setup");
      },
    });
    return memoryMatchCtrl;
  }

  function ensureSteppingStonesController() {
    if (steppingStonesCtrl || !SteppingStonesApp || !SteppingStonesEngineMod) {
      return steppingStonesCtrl;
    }
    steppingStonesCtrl = SteppingStonesApp.createController({
      engineMod: SteppingStonesEngineMod,
      voiceMatcher: VoiceMatcher,
      crittersMod: Critters,
      boardEl: els.trailBoard,
      dryRunBarEl: els.gameDryRunBar,
      getAssetsManifest: function () {
        return assetsManifest;
      },
      getRecognizer: function () {
        return recognizer;
      },
      isPromptMicGated: function () {
        return promptMicGated;
      },
      renderStars: function (filled, total) {
        renderStars(els.starBar, filled, total);
      },
      setMicIndicator: function (isGated) {
        els.micIndicator.className = "mic-pill " + (isGated ? "gated" : "listening");
        els.micIndicator.setAttribute(
          "aria-label",
          isGated ? "Playing hint" : "Listening for child voice"
        );
      },
      playSfx: playSfx,
      playPromptSequence: playPromptSequence,
      playHintSequence: playHintSequence,
      onRoundWin: function (starsEarned, maxStars, winSfx) {
        finishRoundWin(starsEarned, maxStars, winSfx);
      },
      onStopCommand: function () {
        teardownSession();
        showScreen("setup");
      },
    });
    return steppingStonesCtrl;
  }

  function renderBoard() {
    if (isSteppingStonesActive()) {
      steppingStonesCtrl.renderBoard();
      return;
    }
    if (isMemoryMatchActive()) {
      memoryMatchCtrl.renderBoard();
      return;
    }
    if (isFactBubbleActive()) {
      factBubbleCtrl.renderBoard();
      return;
    }
    if (isSequenceSnakeActive()) {
      sequenceSnakeCtrl.renderBoard();
      return;
    }
    if (typeof isRhythmMatchActive === "function" && isRhythmMatchActive()) {
      rhythmMatchCtrl.renderBoard();
      return;
    }
    if (!engine || typeof engine.getState !== "function") return;
    const state = engine.getState();
    if (!state) return;
    const activeMoles = Array.isArray(state.activeMoles) ? state.activeMoles : [];
    const isGated = Boolean(state.micGated || promptMicGated);
    renderStars(els.starBar, state.bops, state.roundTargetBops);

    els.micIndicator.className = "mic-pill " + (isGated ? "gated" : "listening");
    els.micIndicator.setAttribute(
      "aria-label",
      isGated ? "Playing hint" : "Listening for child voice"
    );

    const moleByHole = new Map();
    for (const m of activeMoles) {
      if (m && typeof m.holeIndex === "number") {
        moleByHole.set(m.holeIndex, m);
      }
    }

    const holes = els.moleGrid.querySelectorAll(".mole-hole");
    holes.forEach(function (holeEl, idx) {
      const mole = moleByHole.get(idx);
      const critterSlot = holeEl.querySelector(".mole-critter");
      if (mole) {
        if (bopTimers.has(idx)) {
          clearTimeout(bopTimers.get(idx));
          bopTimers.delete(idx);
          holeEl.classList.remove("bopped");
        }
        const isNewSpawn = holeEl.getAttribute("data-item-id") !== mole.itemId;
        holeEl.classList.add("active");
        holeEl.classList.toggle("hinted", Boolean(mole.hinted));
        const asset = assetsManifest && assetsManifest.items && assetsManifest.items[mole.itemId];
        const src = asset && asset.visual ? "../" + asset.visual.svg : "";
        if (isNewSpawn) {
          holeEl.setAttribute("data-item-id", mole.itemId);
          if (peekTimers.has(idx)) {
            clearTimeout(peekTimers.get(idx));
            peekTimers.delete(idx);
          }
          if (critterSlot && Critters) {
            const species = Critters.pickCritterForMole(idx, mole.itemId);
            critterSlot.setAttribute("data-critter", species);
            critterSlot.setAttribute("data-item-src", src);
            critterSlot.innerHTML = Critters.renderCritterMarkup(species, {
              mood: "normal",
              itemSvgSrc: src,
              itemId: mole.itemId,
              spritePrefix: CRITTER_SPRITE_PREFIX,
            });
          }
          holeEl.classList.add("peeking");
          holeEl.classList.remove("popped");
          const pTimer = setTimeout(function () {
            peekTimers.delete(idx);
            if (holeEl.classList.contains("active") && !holeEl.classList.contains("bopped")) {
              holeEl.classList.remove("peeking");
              holeEl.classList.add("popped");
            }
          }, PEEK_THEN_POP_MS);
          peekTimers.set(idx, pTimer);
        }
      } else {
        if (peekTimers.has(idx)) {
          clearTimeout(peekTimers.get(idx));
          peekTimers.delete(idx);
        }
        holeEl.classList.remove("active", "hinted", "peeking", "popped");
        holeEl.removeAttribute("data-item-id");
        if (!bopTimers.has(idx) && critterSlot) {
          holeEl.classList.remove("bopped");
          critterSlot.removeAttribute("data-critter");
          critterSlot.removeAttribute("data-item-src");
          critterSlot.innerHTML = "";
        }
      }
    });

    if (recognizer && recognizer.mode === "dry-run") {
      els.gameDryRunBar.hidden = false;
      els.gameDryRunBar.innerHTML = "";
      for (const m of activeMoles) {
        if (
          !m ||
          !m.item ||
          !Array.isArray(m.item.accepted_utterances) ||
          m.item.accepted_utterances.length === 0
        ) {
          continue;
        }
        const word = m.item.accepted_utterances[0];
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "sim-btn";
        btn.textContent = word;
        btn.addEventListener("click", function () {
          recognizer.simulateWord(word);
        });
        els.gameDryRunBar.appendChild(btn);
      }
      const wrongBtn = document.createElement("button");
      wrongBtn.type = "button";
      wrongBtn.className = "sim-btn secondary";
      wrongBtn.textContent = "wrong word";
      wrongBtn.addEventListener("click", function () {
        recognizer.simulateWord("banana");
      });
      els.gameDryRunBar.appendChild(wrongBtn);
    }
  }

  function handleRecognizedPayload(payload) {
    const text = payload && payload.text ? payload.text : "";
    if (!text) return;

    if (voicePhase === "stageB" && stageBSession) {
      const expected = stageBSession.currentWord();
      const norm = VoiceMatcher.normalizeTranscript(text);
      const matched = norm.filteredTokens.includes(expected);
      const step = stageBSession.recordAttempt(matched ? expected : norm.cleaned, 120);
      if (step.complete) {
        beginGameplay();
      } else {
        els.calibPrompt.textContent = 'Say "' + stageBSession.currentWord() + '"';
      }
      return;
    }

    if (voicePhase === "playing" && engine) {
      if (promptMicGated) return;
      if (isSteppingStonesActive()) {
        steppingStonesCtrl.handleUtterance(text, Date.now());
        return;
      }
      if (isMemoryMatchActive()) {
        memoryMatchCtrl.onVoiceResult(payload);
        return;
      }
      if (isFactBubbleActive()) {
        factBubbleCtrl.onVoiceResult(payload);
        return;
      }
      if (isSequenceSnakeActive()) {
        sequenceSnakeCtrl.onVoiceResult(payload);
        return;
      }
      const res = engine.handleUtterance(text, { nowMs: Date.now() });
      if (res.action === "bop") {
        playSfx("bop");
        triggerBopReaction(res.mole);
        renderBoard();
        if (res.roundComplete) {
          finishRoundWin();
        }
      } else if (res.action === "hint") {
        renderBoard();
        playHintSequence(res.audioSequence);
      } else if (res.action === "command" && res.command === "stop") {
        teardownSession();
        showScreen("setup");
      }
    }
  }

  function handlePartialRecognizedPayload(payload) {
    if (voicePhase !== "playing" || promptMicGated || !engine) return;
    if (isFactBubbleActive()) {
      factBubbleCtrl.onVoiceResult(payload);
      return;
    }
    if (isSequenceSnakeActive()) {
      sequenceSnakeCtrl.onVoiceResult(payload);
    }
  }

  function clearBopReactions() {
    bopTimers.forEach(function (timerId) {
      clearTimeout(timerId);
    });
    bopTimers.clear();
    peekTimers.forEach(function (timerId) {
      clearTimeout(timerId);
    });
    peekTimers.clear();
    els.moleGrid.querySelectorAll(".mole-hole").forEach(function (holeEl) {
      holeEl.classList.remove("bopped", "peeking", "popped");
      holeEl.removeAttribute("data-item-id");
      const critterSlot = holeEl.querySelector(".mole-critter");
      if (critterSlot) {
        critterSlot.removeAttribute("data-critter");
        critterSlot.removeAttribute("data-item-src");
        critterSlot.innerHTML = "";
      }
    });
  }

  function triggerBopReaction(mole) {
    if (!mole || typeof mole.holeIndex !== "number") return;
    const idx = mole.holeIndex;
    const holeEl = els.moleGrid.querySelectorAll(".mole-hole")[idx];
    if (!holeEl) return;
    if (peekTimers.has(idx)) {
      clearTimeout(peekTimers.get(idx));
      peekTimers.delete(idx);
    }
    if (bopTimers.has(idx)) {
      clearTimeout(bopTimers.get(idx));
    }
    holeEl.classList.remove("peeking");
    const critterSlot = holeEl.querySelector(".mole-critter");
    if (critterSlot && Critters) {
      const species =
        critterSlot.getAttribute("data-critter") || Critters.pickCritterForMole(idx, mole.itemId);
      const itemSrc = critterSlot.getAttribute("data-item-src") || "";
      critterSlot.innerHTML = Critters.renderCritterMarkup(species, {
        mood: "bopped",
        itemSvgSrc: itemSrc,
        itemId: mole.itemId,
        spritePrefix: CRITTER_SPRITE_PREFIX,
      });
    }
    holeEl.classList.add("bopped");
    const timerId = setTimeout(function () {
      bopTimers.delete(idx);
      holeEl.classList.remove("bopped");
      if (!holeEl.classList.contains("active") && critterSlot) {
        critterSlot.removeAttribute("data-critter");
        critterSlot.removeAttribute("data-item-src");
        critterSlot.innerHTML = "";
      }
    }, BOP_REACTION_MS);
    bopTimers.set(idx, timerId);
  }

  function getActiveWhackVariant() {
    const raw =
      (activeSessionConfig && (activeSessionConfig.variant || activeSessionConfig.gameId)) ||
      selectedGameId;
    return Critters ? Critters.normalizeVariant(raw) : "b";
  }

  function beginGameplay() {
    const myToken = sessionToken;
    voicePhase = "playing";
    promptMicGated = false;
    clearBopReactions();
    const trailActive = isSteppingStonesActive();
    const memoryActive = isMemoryMatchActive();
    const bubbleActive = isFactBubbleActive();
    const snakeActive = isSequenceSnakeActive();
    const rhythmActive = isRhythmMatchActive();
    els.moleGrid.hidden = trailActive || memoryActive || bubbleActive || snakeActive || rhythmActive;
    const variant = getActiveWhackVariant();
    els.moleGrid.classList.remove("variant-a", "variant-b");
    els.moleGrid.classList.add("variant-" + variant);
    els.moleGrid.setAttribute("data-variant", variant);
    if (els.trailBoard) {
      els.trailBoard.hidden = !trailActive;
    }
    if (els.memoryBoard) {
      els.memoryBoard.hidden = !memoryActive;
    }
    if (els.bubbleBoard) {
      els.bubbleBoard.hidden = !bubbleActive;
    }
    if (els.snakeBoard) {
      els.snakeBoard.hidden = !snakeActive;
    }
    if (els.rhythmBoard) {
      els.rhythmBoard.hidden = !rhythmActive;
    }
    showScreen("game");
    if (trailActive) {
      steppingStonesCtrl.startRound(Date.now());
    } else if (memoryActive) {
      memoryMatchCtrl.startRound();
    } else if (bubbleActive) {
      factBubbleCtrl.startRound();
    } else if (snakeActive) {
      sequenceSnakeCtrl.startRound();
    } else if (rhythmActive) {
      rhythmMatchCtrl.startRound(Date.now());
    } else {
      engine.start(Date.now());
      const initEvents = engine.tick(Date.now());
      initEvents.forEach(function (ev) {
        if (ev.sfx) playSfx(ev.sfx);
      });
      if (assetsManifest && assetsManifest.prompts && assetsManifest.prompts.round_start) {
        promptMicGated = true;
        renderBoard();
        playAudioRel(assetsManifest.prompts.round_start.path).then(function () {
          if (myToken !== sessionToken || voicePhase !== "playing") return;
          promptMicGated = false;
          renderBoard();
        });
      } else {
        renderBoard();
      }
    }

    if (tickTimer) clearInterval(tickTimer);
    tickTimer = setInterval(function () {
      if (!engine || voicePhase !== "playing") return;
      if (isSteppingStonesActive()) {
        steppingStonesCtrl.handleTick(Date.now());
        return;
      }
      if (isRhythmMatchActive()) {
        rhythmMatchCtrl.handleTick(Date.now());
        return;
      }
      if (isMemoryMatchActive() || isFactBubbleActive() || isSequenceSnakeActive()) {
        return;
      }
      const events = engine.tick(Date.now());
      if (events.length > 0) {
        events.forEach(function (ev) {
          if (ev.sfx) playSfx(ev.sfx);
        });
        renderBoard();
      }
    }, 250);
  }

  function renderWinSummary(summary) {
    if (!els.winSummary) return;
    els.winSummary.innerHTML = "";
    if (!summary || !summary.headline) {
      els.winSummary.hidden = true;
      return;
    }
    const title = document.createElement("h2");
    title.className = "win-summary-title";
    title.textContent = summary.headline;
    els.winSummary.appendChild(title);

    if (summary.detail) {
      const detail = document.createElement("p");
      detail.className = "win-summary-detail";
      detail.textContent = summary.detail;
      els.winSummary.appendChild(detail);
    }

    if (Array.isArray(summary.cheeringCritters) && summary.cheeringCritters.length > 0) {
      const row = document.createElement("div");
      row.className = "win-critter-row";
      for (let i = 0; i < summary.cheeringCritters.length; i += 1) {
        const sp = summary.cheeringCritters[i];
        const img = document.createElement("img");
        img.className = "win-critter-img";
        img.alt = sp + " cheering";
        img.src =
          Critters && typeof Critters.getCritterSpritePath === "function"
            ? Critters.getCritterSpritePath(sp, "normal", CRITTER_SPRITE_PREFIX)
            : CRITTER_SPRITE_PREFIX + sp + "_normal.webp";
        row.appendChild(img);
      }
      els.winSummary.appendChild(row);
    }
    els.winSummary.hidden = false;
  }

  function finishRoundWin(customFilled, customTotal, customWinSfx, customSummary) {
    if (tickTimer) {
      clearInterval(tickTimer);
      tickTimer = null;
    }
    voicePhase = "idle";
    promptMicGated = false;
    if (activeAudioEl) {
      activeAudioEl.pause();
      activeAudioEl = null;
    }
    if (activeAudioFinish) {
      const finishFn = activeAudioFinish;
      activeAudioFinish = null;
      finishFn();
    }
    playSfx(customWinSfx || "round_win");
    const st = engine && typeof engine.getState === "function" ? engine.getState() : null;
    const filled = typeof customFilled === "number" ? customFilled : st ? st.bops : 0;
    const total = typeof customTotal === "number" ? customTotal : st ? st.roundTargetBops : 0;
    renderStars(els.winStars, filled, total);
    renderWinSummary(customSummary || null);
    showScreen("win");
  }

  function teardownSession() {
    sessionToken += 1;
    voicePhase = "idle";
    promptMicGated = false;
    clearBopReactions();
    if (tickTimer) {
      clearInterval(tickTimer);
      tickTimer = null;
    }
    if (activeAudioEl) {
      activeAudioEl.pause();
      activeAudioEl = null;
    }
    if (activeAudioFinish) {
      const finishFn = activeAudioFinish;
      activeAudioFinish = null;
      finishFn();
    }
    if (captureNode) {
      captureNode.disconnect();
      captureNode = null;
    }
    if (silentGain) {
      silentGain.disconnect();
      silentGain = null;
    }
    reusableBuf16 = null;
    sfxBuffers = {};
    if (mediaStream) {
      mediaStream.getTracks().forEach(function (t) {
        t.stop();
      });
      mediaStream = null;
    }
    if (audioCtx) {
      audioCtx.close();
      audioCtx = null;
    }
    if (recognizer) {
      recognizer.terminate();
      recognizer = null;
    }
    els.calibStartBtn.disabled = false;
    if (els.calibSkipBtn) els.calibSkipBtn.disabled = false;
    if (els.startSetupBtn) els.startSetupBtn.disabled = false;
    if (els.micCheckBtn) els.micCheckBtn.disabled = false;
    if (els.calibError) {
      els.calibError.textContent = "";
      els.calibError.hidden = true;
    }
    if (steppingStonesCtrl) {
      steppingStonesCtrl.reset();
    }
    if (memoryMatchCtrl) {
      memoryMatchCtrl.unmount();
    }
    if (factBubbleCtrl) {
      factBubbleCtrl.unmount();
    }
    if (sequenceSnakeCtrl) {
      sequenceSnakeCtrl.unmount();
    }
    if (rhythmMatchCtrl) {
      rhythmMatchCtrl.unmount();
    }
    if (els.rhythmBoard) {
      els.rhythmBoard.hidden = true;
    }
    engine = null;
    els.calibDryRunBar.hidden = true;
    els.gameDryRunBar.hidden = true;
  }

  function processAudioFrame(input) {
    const frameStats = Cal.analyzeFrame(input);
    els.calibMeter.style.width = Math.min(100, Math.round(frameStats.rms * 400)) + "%";

    if (voicePhase === "stageA") {
      stageAFrames.push(new Float32Array(input));
      if (performance.now() - stageAStart >= Cal.STAGE_A_DURATION_MS) {
        const res = Cal.computeStageAResult(stageAFrames);
        vadThreshold = res.vadThresholdRms;
        stageBSession = Cal.createStageBSession();
        voicePhase = "stageB";
        els.calibPrompt.textContent = 'Say "' + stageBSession.currentWord() + '"';
      }
      return;
    }

    if (
      (voicePhase === "stageB" || voicePhase === "playing") &&
      !promptMicGated &&
      recognizer &&
      recognizer.mode === "vosk-wasm" &&
      audioCtx &&
      (!engine || !(typeof engine.getState === "function" && engine.getState() && engine.getState().micGated))
    ) {
      const downsampled = Resampler.downsampleFloat32(input, audioCtx.sampleRate, 16000);
      if (downsampled.length > 0) {
        if (!reusableBuf16 || reusableBuf16.length !== downsampled.length) {
          reusableBuf16 = audioCtx.createBuffer(1, downsampled.length, 16000);
        }
        reusableBuf16.copyToChannel(downsampled, 0);
        recognizer.acceptWaveform(reusableBuf16);
      }
    }
  }

  async function attachAudioCapture(source) {
    silentGain = audioCtx.createGain();
    silentGain.gain.value = 0;

    const captureFrameSize = isSequenceSnakeActive() ? 2048 : 4096;
    if (audioCtx.audioWorklet && typeof AudioWorkletNode === "function") {
      try {
        await audioCtx.audioWorklet.addModule("./spike-voice/pcm-worklet.js");
        const workletNode = new AudioWorkletNode(audioCtx, "apps4kids-pcm-capture", {
          processorOptions: { frameSize: captureFrameSize },
        });
        workletNode.port.onmessage = function (ev) {
          if (ev.data && ev.data.length) {
            processAudioFrame(ev.data);
          }
        };
        source.connect(workletNode);
        workletNode.connect(silentGain);
        silentGain.connect(audioCtx.destination);
        captureNode = workletNode;
        return;
      } catch (_err) {
        // Fall through to legacy ScriptProcessorNode
      }
    }

    const legacyNode = audioCtx.createScriptProcessor(captureFrameSize, 1, 1);
    legacyNode.onaudioprocess = function (event) {
      processAudioFrame(event.inputBuffer.getChannelData(0));
    };
    source.connect(legacyNode);
    legacyNode.connect(silentGain);
    silentGain.connect(audioCtx.destination);
    captureNode = legacyNode;
  }

  async function initializeSessionAndAudio(options) {
    const skipCalibration = Boolean(options && options.skipCalibration);
    sessionToken += 1;
    const myToken = sessionToken;

    if (!skipCalibration) {
      els.calibStartBtn.disabled = true;
      if (els.calibError) {
        els.calibError.textContent = "";
        els.calibError.hidden = true;
      }
      els.calibPrompt.textContent = "Unlocking microphone...";
    }

    const sessionCfg =
      activeSessionConfig ||
      Launcher.buildSessionConfig(gamesManifest, {
        gameId: selectedGameId,
        domains: selectedDomains,
        tier: selectedTier,
      });
    const sessionItems = [];
    for (const domId of sessionCfg.domains) {
      const items = curriculumByDomain[domId] || [];
      for (const it of items) {
        sessionItems.push(Object.assign({}, it, { domain: domId }));
      }
    }
    if (sessionCfg.gameId === "stepping-stones" && ensureSteppingStonesController()) {
      engine = steppingStonesCtrl.createEngineForSession(sessionItems, sessionCfg);
    } else if (sessionCfg.gameId === "memory-match" && ensureMemoryMatchController()) {
      const allDeckItems = []
        .concat(curriculumByDomain["05_colors_measurement"] || [])
        .concat(curriculumByDomain["04_shapes_spatial"] || []);
      const memSessionCfg = Object.assign({}, sessionCfg, {
        memoryOptions: {
          preset: selectedMemoryPreset,
          deckType: selectedMemoryDeck,
          chunkId: selectedMemoryChunk === "auto" ? "A-E" : selectedMemoryChunk,
          autoAdvanceChunk: selectedMemoryChunk === "auto",
        },
      });
      engine = memoryMatchCtrl.createEngineForSession(allDeckItems, memSessionCfg);
    } else if (sessionCfg.gameId === "fact-bubble-shooter" && ensureFactBubbleController()) {
      const bubbleSessionCfg = Object.assign({}, sessionCfg, {
        bubbleOptions: {
          mode: selectedBubbleMode,
          rangePreset: selectedBubbleRange,
        },
      });
      engine = factBubbleCtrl.createEngineForSession(sessionItems, bubbleSessionCfg);
    } else if (sessionCfg.gameId === "sequence-snake" && ensureSequenceSnakeController()) {
      const snakeSessionCfg = Object.assign({}, sessionCfg, {
        snakeOptions: {
          mode: selectedSnakeMode,
          avatarId: selectedSnakeAvatar,
        },
      });
      engine = sequenceSnakeCtrl.createEngineForSession(sessionItems, snakeSessionCfg);
    } else if (sessionCfg.gameId === "rhythm-match" && ensureRhythmMatchController()) {
      engine = rhythmMatchCtrl.createEngineForSession(sessionItems, sessionCfg);
    } else {
      const filtered = EngineMod.filterItemsForSession(
        sessionItems,
        sessionCfg.domains,
        sessionCfg.tier
      );
      engine = EngineMod.createWhackAMoleEngine({
        items: filtered,
        tier: sessionCfg.tier,
        voiceMatcher: VoiceMatcher,
        bopCooldownMs: BOP_REACTION_MS,
      });
    }

    // Bypass Vosk STT & host getUserMedia for Rhythm Match so mic clap detector owns the mic cleanly.
    if (sessionCfg.gameId === "rhythm-match") {
      try {
        const AudioContextCtor = window.AudioContext || window.webkitAudioContext;
        if (AudioContextCtor) {
          audioCtx = new AudioContextCtor();
          if (audioCtx.state === "suspended") {
            await audioCtx.resume();
          }
          if (myToken !== sessionToken) return;
          await predecodeSfxBuffers();
        }
      } catch (_err) {
        audioCtx = null;
      }
      if (myToken !== sessionToken) return;
      beginGameplay();
      return;
    }

    const grammar =
      (sessionCfg.gameId === "sequence-snake" || sessionCfg.gameId === "fact-bubble-shooter") && skipCalibration
        ? engine.getGrammar()
        : Array.from(new Set(engine.getGrammar().concat(Cal.STAGE_B_WORDS)));

    let localCtx = null;
    let localStream = null;
    try {
      const AudioContextCtor = window.AudioContext || window.webkitAudioContext;
      localCtx = new AudioContextCtor();
      audioCtx = localCtx;
      if (localCtx.state === "suspended") {
        await localCtx.resume();
      }
      if (myToken !== sessionToken) {
        try {
          localCtx.close();
        } catch (_e) {}
        return;
      }
      await predecodeSfxBuffers();
      if (myToken !== sessionToken) {
        try {
          localCtx.close();
        } catch (_e) {}
        return;
      }
      localStream = await navigator.mediaDevices.getUserMedia({
        audio: {
          channelCount: 1,
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
      if (myToken !== sessionToken) {
        localStream.getTracks().forEach(function (t) {
          t.stop();
        });
        try {
          localCtx.close();
        } catch (_e) {}
        return;
      }
      mediaStream = localStream;
    } catch (_err) {
      if (localStream) {
        localStream.getTracks().forEach(function (t) {
          t.stop();
        });
      }
      if (audioCtx) {
        try {
          audioCtx.close();
        } catch (_closeErr) {}
      }
      audioCtx = null;
      mediaStream = null;
    }

    if (myToken !== sessionToken) return;

    const createdRecognizer = await VoskAdapter.createOfflineRecognizer({
      grammar,
      modelUrl: "./spike-voice/vendor/vosk/vosk-model-small-en-us-0.15.tar.gz",
      scriptUrl: "./spike-voice/vendor/vosk/vosk.js",
      onResult: handleRecognizedPayload,
      onPartialResult: handlePartialRecognizedPayload,
      onStatus: function () {},
    });

    if (myToken !== sessionToken) {
      if (createdRecognizer && typeof createdRecognizer.terminate === "function") {
        createdRecognizer.terminate();
      }
      return;
    }
    recognizer = createdRecognizer;

    if (skipCalibration) {
      if (audioCtx && mediaStream) {
        const source = audioCtx.createMediaStreamSource(mediaStream);
        await attachAudioCapture(source);
        if (myToken !== sessionToken) {
          if (captureNode) {
            captureNode.disconnect();
            captureNode = null;
          }
          return;
        }
      }
      beginGameplay();
      return;
    }

    if (recognizer.fallbackReason && els.calibError) {
      els.calibError.textContent =
        "Offline voice engine unavailable (" +
        recognizer.fallbackReason +
        "). Dry-run mode enabled below.";
      els.calibError.hidden = false;
    }

    if (recognizer.mode === "dry-run") {
      els.calibDryRunBar.hidden = false;
    }

    if (audioCtx && mediaStream) {
      const source = audioCtx.createMediaStreamSource(mediaStream);
      voicePhase = "stageA";
      stageAFrames = [];
      stageAStart = performance.now();
      els.calibPrompt.textContent = "Quiet room check (2 seconds)...";
      await attachAudioCapture(source);
      if (myToken !== sessionToken) {
        if (captureNode) {
          captureNode.disconnect();
          captureNode = null;
        }
        return;
      }
    } else {
      stageBSession = Cal.createStageBSession();
      voicePhase = "stageB";
      els.calibPrompt.textContent = 'Dry-run mode: tap "' + stageBSession.currentWord() + '" below';
    }
  }

  async function startCalibration() {
    return initializeSessionAndAudio({ skipCalibration: false });
  }

  async function startDirectPlay() {
    if (els.startSetupBtn) els.startSetupBtn.disabled = true;
    if (els.micCheckBtn) els.micCheckBtn.disabled = true;
    if (els.calibSkipBtn) els.calibSkipBtn.disabled = true;
    try {
      await initializeSessionAndAudio({ skipCalibration: true });
    } catch (err) {
      els.setupError.textContent = err && err.message ? err.message : "Unable to start game.";
      if (els.startSetupBtn) els.startSetupBtn.disabled = false;
      if (els.micCheckBtn) els.micCheckBtn.disabled = false;
      if (els.calibSkipBtn) els.calibSkipBtn.disabled = false;
    }
  }

  async function init() {
    if (els.appVersionBadge) {
      els.appVersionBadge.textContent = formatVersionBadge(APP_VERSION, SW_CACHE_NAME);
    }
    registerServiceWorker();

    if (Critters && typeof Critters.preloadCritterSprites === "function") {
      Critters.preloadCritterSprites(CRITTER_SPRITE_PREFIX);
    }

    els.moleGrid.innerHTML = "";
    const dirtBackHtml =
      Critters && typeof Critters.renderDirtHoleBackSvg === "function"
        ? Critters.renderDirtHoleBackSvg()
        : "";
    const dirtFrontHtml =
      Critters && typeof Critters.renderDirtHoleFrontSvg === "function"
        ? Critters.renderDirtHoleFrontSvg()
        : Critters
          ? Critters.renderDirtHoleSvg()
          : "";
    for (let i = 0; i < EngineMod.HOLE_COUNT; i++) {
      const hole = document.createElement("div");
      hole.className = "mole-hole";
      hole.setAttribute("data-hole-index", String(i));
      hole.innerHTML =
        '<div class="mole-hole-back" aria-hidden="true">' + dirtBackHtml + "</div>" +
        '<div class="mole-stage"><div class="mole-critter"></div></div>' +
        '<div class="mole-hole-front" aria-hidden="true">' + dirtFrontHtml + "</div>";
      els.moleGrid.appendChild(hole);
    }

    const [gamesRes, assetsRes] = await Promise.all([
      fetch("./games.manifest.json"),
      fetch("../assets/manifest.json"),
    ]);
    gamesManifest = await gamesRes.json();
    assetsManifest = await assetsRes.json();

    const activeDomains = gamesManifest.domains.filter(function (d) {
      return d.active;
    });
    await Promise.all(
      activeDomains.map(async function (dom) {
        const res = await fetch("../" + dom.curriculum_file);
        const data = await res.json();
        curriculumByDomain[dom.id] = data.items || [];
      })
    );

    renderSetup();
    showScreen("setup");
  }

  els.flowSkillBtn.addEventListener("click", function () {
    launcherFlow = "skill_to_game";
    renderSetup();
  });
  els.flowGameBtn.addEventListener("click", function () {
    launcherFlow = "game_to_skill";
    renderSetup();
  });
  if (els.rhythmSaveKeyBtn && els.rhythmApiKeyInput && ApiKeyStoreMod) {
    els.rhythmSaveKeyBtn.addEventListener("click", function () {
      ApiKeyStoreMod.setApiKey(els.rhythmApiKeyInput.value);
      els.rhythmApiKeyInput.value = "";
      renderRhythmSetupOptions();
    });
  }
  if (els.rhythmClearKeyBtn && ApiKeyStoreMod) {
    els.rhythmClearKeyBtn.addEventListener("click", function () {
      ApiKeyStoreMod.clearApiKey();
      if (els.rhythmApiKeyInput) els.rhythmApiKeyInput.value = "";
      renderRhythmSetupOptions();
    });
  }
  if (els.rhythmSensitivityInput && ApiKeyStoreMod) {
    els.rhythmSensitivityInput.addEventListener("input", function () {
      const clamped = ApiKeyStoreMod.setMicSensitivity(parseFloat(els.rhythmSensitivityInput.value));
      if (els.rhythmSensitivityValue) {
        els.rhythmSensitivityValue.textContent = Math.round(clamped * 100) + "%";
      }
    });
  }
  els.startSetupBtn.addEventListener("click", function () {
    els.setupError.textContent = "";
    try {
      activeSessionConfig = Launcher.buildSessionConfig(gamesManifest, {
        gameId: selectedGameId,
        domains: selectedDomains,
        tier: selectedTier,
      });
      startDirectPlay();
    } catch (err) {
      els.setupError.textContent = err.message;
    }
  });
  if (els.micCheckBtn) {
    els.micCheckBtn.addEventListener("click", function () {
      els.setupError.textContent = "";
      try {
        activeSessionConfig = Launcher.buildSessionConfig(gamesManifest, {
          gameId: selectedGameId,
          domains: selectedDomains,
          tier: selectedTier,
        });
        showScreen("calib");
      } catch (err) {
        els.setupError.textContent = err.message;
      }
    });
  }
  els.calibStartBtn.addEventListener("click", startCalibration);
  if (els.calibSkipBtn) {
    els.calibSkipBtn.addEventListener("click", function () {
      if (engine && recognizer && (voicePhase === "stageA" || voicePhase === "stageB")) {
        beginGameplay();
        return;
      }
      startDirectPlay();
    });
  }
  els.calibBackBtn.addEventListener("click", function () {
    teardownSession();
    showScreen("setup");
  });
  els.parentExitBtn.addEventListener("click", function () {
    teardownSession();
    showScreen("setup");
  });
  els.playAgainBtn.addEventListener("click", function () {
    if (isMemoryMatchActive()) {
      memoryMatchCtrl.advanceRound();
    } else if (isFactBubbleActive()) {
      factBubbleCtrl.advanceRound();
    } else if (isSequenceSnakeActive()) {
      sequenceSnakeCtrl.advanceRound();
    } else if (isRhythmMatchActive()) {
      rhythmMatchCtrl.advanceRound();
    }
    beginGameplay();
  });
  els.changeSkillBtn.addEventListener("click", function () {
    teardownSession();
    showScreen("setup");
  });

  document.querySelectorAll("[data-calib-word]").forEach(function (btn) {
    btn.addEventListener("click", function () {
      if (recognizer) {
        recognizer.simulateWord(btn.getAttribute("data-calib-word"));
      }
    });
  });

  init().catch(function (err) {
    els.setupError.textContent = "Failed to load offline assets: " + err.message;
  });
})();
