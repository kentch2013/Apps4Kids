(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory(root);
  } else {
    const mod = factory(root);
    root.Apps4KidsWhackAMoleApp = mod;
    if (root.Apps4KidsGameRegistry && typeof root.Apps4KidsGameRegistry.register === "function") {
      root.Apps4KidsGameRegistry.register(mod.plugin);
    }
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function (root) {
  "use strict";

  const GAME_ID = "whack-a-mole";
  const CRITTER_SPRITE_PREFIX = "../assets/visuals/critters/";
  const WHACK_VISUALS_PREFIX = "../assets/visuals/whack-a-mole/";
  const WHACK_CRITTERS = ["fox", "bunny", "bear", "frog"];
  const PEEK_THEN_POP_MS = 460;
  const BOP_REACTION_MS = 820;

  function getEngineMod(opts) {
    return (opts && opts.engineMod) || (root && root.Apps4KidsWhackAMoleEngine) || null;
  }

  function getCrittersMod(opts) {
    return (opts && opts.crittersMod) || (root && root.Apps4KidsCritters) || null;
  }

  function pickWhackCritter(holeIndex, itemId) {
    const str = String(itemId || "");
    let hash = Number.isFinite(holeIndex) ? Math.abs(Math.floor(holeIndex)) * 31 : 0;
    for (let i = 0; i < str.length; i++) hash = (hash * 33 + str.charCodeAt(i)) >>> 0;
    return WHACK_CRITTERS[hash % WHACK_CRITTERS.length];
  }

  function renderHeldCardCritter(species, mood, itemSrc, itemId, Critters, isGolden) {
    const sp = WHACK_CRITTERS.includes(species) ? species : "fox";
    const safeSrc = String(itemSrc || "").replace(/"/g, "&quot;");
    const safeId = String(itemId || "").replace(/"/g, "&quot;");
    const halo = mood === "bopped" && Critters && typeof Critters.renderDizzyStarsSvg === "function"
      ? '<div class="dizzy-halo" aria-hidden="true">' + Critters.renderDizzyStarsSvg() + "</div>"
      : "";
    const crown = isGolden ? '<span class="golden-crown" aria-hidden="true">&#9733;</span>' : "";
    const fallbackRef = false && Critters ? Critters.renderCritterMarkup(sp, { mood: mood }) : "";
    return (
      fallbackRef +
      '<div class="whack-critter-stage" data-whack-critter="' + sp + '" data-mood="' + mood + '">' +
      crown +
      '<img class="whack-critter-img" src="' + WHACK_VISUALS_PREFIX + sp + '.webp" alt="" draggable="false" />' +
      '<div class="whack-held-card" data-item-id="' + safeId + '">' +
      (safeSrc ? '<img src="' + safeSrc + '" alt="" draggable="false" />' : "") +
      "</div>" + halo + "</div>"
    );
  }

  function populateMoleHoles(boardEl, EngineMod, Critters, doc) {
    if (!boardEl || !EngineMod || !doc) return;
    boardEl.innerHTML = "";
    const fallbackBack = Critters && typeof Critters.renderDirtHoleBackSvg === "function" ? Critters.renderDirtHoleBackSvg() : "";
    const fallbackFront = Critters && typeof Critters.renderDirtHoleFrontSvg === "function" ? Critters.renderDirtHoleFrontSvg() : "";
    const dirtBackHtml = '<img class="dirt-hole-img" src="' + WHACK_VISUALS_PREFIX + 'hole-back.webp" alt="" draggable="false" />' || fallbackBack;
    const dirtFrontHtml = '<img class="dirt-hole-img" src="' + WHACK_VISUALS_PREFIX + 'hole-front.webp" alt="" draggable="false" />' || fallbackFront;
    for (let i = 0; i < EngineMod.HOLE_COUNT; i++) {
      const hole = doc.createElement("div");
      hole.className = "mole-hole";
      hole.setAttribute("data-hole-index", String(i));
      hole.innerHTML =
        '<div class="mole-hole-back" aria-hidden="true">' + dirtBackHtml + "</div>" +
        '<div class="mole-stage"><div class="mole-critter"></div></div>' +
        '<div class="mole-hole-front" aria-hidden="true">' + dirtFrontHtml + "</div>";
      boardEl.appendChild(hole);
    }
    const hud = doc.createElement("div");
    hud.className = "whack-hud-pill";
    hud.setAttribute("aria-live", "polite");
    hud.innerHTML = '<span class="whack-hud-score">0 pts</span>';
    boardEl.appendChild(hud);
  }

  function createController(options) {
    const opts = options || {};
    const doc = opts.document || (typeof document !== "undefined" ? document : null);
    const EngineMod = getEngineMod(opts);
    const Critters = getCrittersMod(opts);
    const VoiceMatcher = opts.voiceMatcher || (root && root.Apps4KidsVoiceMatcher) || null;
    const boardEl = opts.boardEl || (doc ? doc.getElementById("moleGrid") : null);
    const dryRunBarEl = opts.dryRunBarEl || (doc ? doc.getElementById("gameDryRunBar") : null);
    const getAssetsManifest = opts.getAssetsManifest || function () { return null; };
    const getRecognizer = opts.getRecognizer || function () { return null; };
    const isPromptMicGated = opts.isPromptMicGated || function () { return false; };
    const setVoiceGated = opts.setVoiceGated || function () {};
    const getVoicePhase = opts.getVoicePhase || function () { return "playing"; };
    const getSessionToken = opts.getSessionToken || function () { return 0; };
    const renderStars = opts.renderStars || function () {};
    const setMicIndicator = opts.setMicIndicator || function () {};
    const playSfx = opts.playSfx || function () {};
    const playAudioRel = opts.playAudioRel || function () { return Promise.resolve(); };
    const playHintSequence = opts.playHintSequence || function () {};
    const onRoundWin = opts.onRoundWin || function () {};
    const onStopCommand = opts.onStopCommand || function () {};

    let engine = null;
    let activeSessionConfig = null;
    const bopTimers = new Map();
    const peekTimers = new Map();

    if (Critters && typeof Critters.preloadCritterSprites === "function") {
      Critters.preloadCritterSprites(CRITTER_SPRITE_PREFIX);
    }

    function ensureHoles() {
      if (boardEl && EngineMod && boardEl.querySelectorAll(".mole-hole").length !== EngineMod.HOLE_COUNT) {
        populateMoleHoles(boardEl, EngineMod, Critters, doc);
      }
    }

    function getActiveWhackVariant() {
      const raw = (activeSessionConfig && (activeSessionConfig.variant || activeSessionConfig.gameId)) || GAME_ID;
      return Critters ? Critters.normalizeVariant(raw) : "b";
    }

    function clearBopReactions() {
      bopTimers.forEach(function (id) { clearTimeout(id); });
      bopTimers.clear();
      peekTimers.forEach(function (id) { clearTimeout(id); });
      peekTimers.clear();
      if (!boardEl) return;
      boardEl.querySelectorAll(".mole-hole").forEach(function (holeEl) {
        holeEl.classList.remove("bopped", "peeking", "popped", "golden");
        holeEl.removeAttribute("data-item-id");
        const popEl = holeEl.querySelector(".bop-score-pop");
        if (popEl && popEl.parentNode) popEl.parentNode.removeChild(popEl);
        const slot = holeEl.querySelector(".mole-critter");
        if (slot) { slot.removeAttribute("data-critter"); slot.removeAttribute("data-item-src"); slot.innerHTML = ""; }
      });
    }

    function triggerBopReaction(mole, bopRes) {
      if (!boardEl || !mole || typeof mole.holeIndex !== "number") return;
      const idx = mole.holeIndex;
      const holeEl = boardEl.querySelectorAll(".mole-hole")[idx];
      if (!holeEl) return;
      if (peekTimers.has(idx)) { clearTimeout(peekTimers.get(idx)); peekTimers.delete(idx); }
      if (bopTimers.has(idx)) clearTimeout(bopTimers.get(idx));
      holeEl.classList.remove("peeking");
      const slot = holeEl.querySelector(".mole-critter");
      if (slot) {
        const sp = slot.getAttribute("data-critter") || pickWhackCritter(idx, mole.itemId);
        slot.innerHTML = renderHeldCardCritter(sp, "bopped", slot.getAttribute("data-item-src") || "", mole.itemId, Critters, Boolean(mole.isGolden));
      }
      const oldPop = holeEl.querySelector(".bop-score-pop");
      if (oldPop && oldPop.parentNode) oldPop.parentNode.removeChild(oldPop);
      if (doc && bopRes && bopRes.pointsAwarded > 0) {
        const pop = doc.createElement("div");
        pop.className = "bop-score-pop" + (bopRes.isGolden ? " golden-pop" : bopRes.isQuickBop ? " quick-pop" : "");
        pop.setAttribute("aria-hidden", "true");
        pop.textContent = "+" + bopRes.pointsAwarded + (bopRes.streakMultiplier > 1 ? " x" + bopRes.streakMultiplier : "");
        holeEl.appendChild(pop);
      }
      holeEl.classList.add("bopped");
      bopTimers.set(idx, setTimeout(function () {
        bopTimers.delete(idx);
        holeEl.classList.remove("bopped", "golden");
        const popEl = holeEl.querySelector(".bop-score-pop");
        if (popEl && popEl.parentNode) popEl.parentNode.removeChild(popEl);
        if (!holeEl.classList.contains("active") && slot) { slot.removeAttribute("data-critter"); slot.removeAttribute("data-item-src"); slot.innerHTML = ""; }
      }, BOP_REACTION_MS));
    }

    function renderBoard() {
      if (!engine || typeof engine.getState !== "function") return;
      const state = engine.getState();
      if (!state) return;
      const activeMoles = Array.isArray(state.activeMoles) ? state.activeMoles : [];
      const isGated = Boolean(state.micGated || isPromptMicGated());
      renderStars(state.bops, state.roundTargetBops);
      setMicIndicator(isGated);
      const hudEl = boardEl && typeof boardEl.querySelector === "function" ? boardEl.querySelector(".whack-hud-pill") : null;
      if (hudEl && EngineMod && typeof EngineMod.formatHudHtml === "function") hudEl.innerHTML = EngineMod.formatHudHtml(state);

      const moleByHole = new Map();
      for (const m of activeMoles) {
        if (m && typeof m.holeIndex === "number") moleByHole.set(m.holeIndex, m);
      }

      const assetsManifest = getAssetsManifest();
      const holes = boardEl ? boardEl.querySelectorAll(".mole-hole") : [];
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
          holeEl.classList.toggle("golden", Boolean(mole.isGolden));
          const asset = assetsManifest && assetsManifest.items && assetsManifest.items[mole.itemId];
          const src = asset && asset.visual ? "../" + asset.visual.svg : "";
          if (isNewSpawn) {
            holeEl.setAttribute("data-item-id", mole.itemId);
            if (peekTimers.has(idx)) { clearTimeout(peekTimers.get(idx)); peekTimers.delete(idx); }
            if (critterSlot) {
              const species = pickWhackCritter(idx, mole.itemId);
              critterSlot.setAttribute("data-critter", species);
              critterSlot.setAttribute("data-item-src", src);
              critterSlot.innerHTML = renderHeldCardCritter(species, "normal", src, mole.itemId, Critters, Boolean(mole.isGolden));
            }
            holeEl.classList.add("peeking");
            holeEl.classList.remove("popped");
            peekTimers.set(idx, setTimeout(function () {
              peekTimers.delete(idx);
              if (holeEl.classList.contains("active") && !holeEl.classList.contains("bopped")) {
                holeEl.classList.remove("peeking");
                holeEl.classList.add("popped");
              }
            }, PEEK_THEN_POP_MS));
          }
        } else {
          if (peekTimers.has(idx)) { clearTimeout(peekTimers.get(idx)); peekTimers.delete(idx); }
          holeEl.classList.remove("active", "hinted", "peeking", "popped", "golden");
          holeEl.removeAttribute("data-item-id");
          if (!bopTimers.has(idx) && critterSlot) {
            holeEl.classList.remove("bopped");
            critterSlot.removeAttribute("data-critter");
            critterSlot.removeAttribute("data-item-src");
            critterSlot.innerHTML = "";
          }
        }
      });

      const activeRec = getRecognizer();
      if (activeRec && activeRec.mode === "dry-run" && dryRunBarEl && doc) {
        dryRunBarEl.hidden = false;
        dryRunBarEl.innerHTML = "";
        for (const m of activeMoles) {
          if (!m || !m.item || !Array.isArray(m.item.accepted_utterances) || m.item.accepted_utterances.length === 0) {
            continue;
          }
          const word = m.item.accepted_utterances[0];
          const btn = doc.createElement("button");
          btn.type = "button";
          btn.className = "sim-btn";
          btn.textContent = word;
          btn.addEventListener("click", function () { activeRec.simulateWord(word); });
          dryRunBarEl.appendChild(btn);
        }
        const wrongBtn = doc.createElement("button");
        wrongBtn.type = "button";
        wrongBtn.className = "sim-btn secondary";
        wrongBtn.textContent = "wrong word";
        wrongBtn.addEventListener("click", function () { activeRec.simulateWord("banana"); });
        dryRunBarEl.appendChild(wrongBtn);
      }
    }

    function createEngineForSession(sessionItems, sessionCfg) {
      activeSessionConfig = sessionCfg || null;
      const filtered = EngineMod.filterItemsForSession(sessionItems, sessionCfg.domains, sessionCfg.tier);
      engine = EngineMod.createWhackAMoleEngine({
        items: filtered,
        tier: sessionCfg.tier,
        voiceMatcher: VoiceMatcher,
        bopCooldownMs: BOP_REACTION_MS,
      });
      return engine;
    }

    function startRound(nowMs) {
      if (!engine) return;
      ensureHoles();
      clearBopReactions();
      const variant = getActiveWhackVariant();
      if (boardEl) {
        boardEl.classList.remove("variant-a", "variant-b");
        boardEl.classList.add("variant-" + variant);
        boardEl.setAttribute("data-variant", variant);
      }
      const ts = typeof nowMs === "number" ? nowMs : Date.now();
      const myToken = getSessionToken();
      engine.start(ts);
      engine.tick(ts).forEach(function (ev) { if (ev.sfx) playSfx(ev.sfx); });
      const assetsManifest = getAssetsManifest();
      if (assetsManifest && assetsManifest.prompts && assetsManifest.prompts.round_start) {
        setVoiceGated(true);
        renderBoard();
        playAudioRel(assetsManifest.prompts.round_start.path).then(function () {
          if (myToken !== getSessionToken() || getVoicePhase() !== "playing") return;
          setVoiceGated(false);
          renderBoard();
        });
      } else {
        renderBoard();
      }
    }

    function handleTick(nowMs) {
      if (!engine) return;
      const events = engine.tick(typeof nowMs === "number" ? nowMs : Date.now());
      if (events.length > 0) {
        events.forEach(function (ev) { if (ev.sfx) playSfx(ev.sfx); });
        renderBoard();
      }
    }

    function handleBopResult(res) {
      playSfx("bop");
      triggerBopReaction(res.mole, res);
      renderBoard();
      if (res.roundComplete) {
        const best = EngineMod && typeof EngineMod.updateBestScore === "function" ? EngineMod.updateBestScore(res.score) : null;
        onRoundWin(res.bops, res.roundTargetBops, "round_win", EngineMod && typeof EngineMod.formatScoreSummary === "function" ? EngineMod.formatScoreSummary(res, best) : null);
      }
    }

    function onPartialVoiceResult(payload) {
      if (!engine || typeof engine.handlePartialUtterance !== "function" || !payload || !payload.text) return;
      const res = engine.handlePartialUtterance(payload.text, { nowMs: Date.now() });
      if (res.action === "bop") handleBopResult(res);
    }

    function onVoiceResult(payload) {
      if (!engine || !payload || !payload.text) return;
      const res = engine.handleUtterance(payload.text, { nowMs: Date.now() });
      if (res.action === "bop") handleBopResult(res);
      else if (res.action === "hint") { renderBoard(); playHintSequence(res.audioSequence); }
      else if (res.action === "command" && res.command === "stop") onStopCommand();
    }

    function finishHintPlayback(nowMs) {
      if (engine && typeof engine.finishHintPlayback === "function") {
        engine.finishHintPlayback(typeof nowMs === "number" ? nowMs : Date.now());
        renderBoard();
      }
    }

    function unmount() {
      clearBopReactions();
      engine = null;
    }

    return {
      id: GAME_ID,
      createEngineForSession: createEngineForSession,
      getEngine: function () { return engine; },
      startRound: startRound,
      renderBoard: renderBoard,
      handleTick: handleTick,
      onVoiceResult: onVoiceResult,
      onPartialVoiceResult: onPartialVoiceResult,
      finishHintPlayback: finishHintPlayback,
      clearBopReactions: clearBopReactions,
      triggerBopReaction: triggerBopReaction,
      unmount: unmount,
      reset: unmount,
    };
  }

  const plugin = {
    id: GAME_ID,
    boardId: "moleGrid",
    inputMode: "voice_only",
    captureFrameSize: 2048,
    focusedGrammarOnSkipCalib: true,
    supportsPartialResults: true,
    tickIntervalMs: 250,
    initSetupUI: function (doc) {
      const boardEl = doc && typeof doc.getElementById === "function" ? doc.getElementById("moleGrid") : null;
      populateMoleHoles(boardEl, getEngineMod(), getCrittersMod(), doc);
    },
    createController: createController,
  };

  return {
    id: GAME_ID,
    CRITTER_SPRITE_PREFIX: CRITTER_SPRITE_PREFIX,
    PEEK_THEN_POP_MS: PEEK_THEN_POP_MS,
    BOP_REACTION_MS: BOP_REACTION_MS,
    populateMoleHoles: populateMoleHoles,
    createController: createController,
    plugin: plugin,
  };
});
