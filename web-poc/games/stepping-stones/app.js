(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory();
  } else {
    root.Apps4KidsSteppingStonesApp = factory();
  }
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  function computeMaxStars(state) {
    if (!state) return 1;
    if (Array.isArray(state.trail) && state.trail.length > 0) {
      return state.trail.length;
    }
    return Math.max(Number(state.totalRows) || 1, 1);
  }

  function createController(deps) {
    const engineMod = deps.engineMod;
    const voiceMatcher = deps.voiceMatcher;
    const crittersMod =
      deps.crittersMod ||
      (typeof globalThis !== "undefined" &&
        (globalThis.Apps4KidsSharedCritters || globalThis.Apps4KidsCritters)) ||
      null;
    const mascotSpecies = deps.mascotSpecies || "frog";
    const boardEl = deps.boardEl || null;
    const dryRunBarEl = deps.dryRunBarEl || null;
    const getAssetsManifest = deps.getAssetsManifest || (() => ({ items: {} }));
    const getRecognizer = deps.getRecognizer || (() => null);
    const isPromptMicGated = deps.isPromptMicGated || (() => false);
    const renderStars = deps.renderStars || (() => {});
    const setMicIndicator = deps.setMicIndicator || (() => {});
    const playSfx = deps.playSfx || (() => {});
    const playPromptSequence = deps.playPromptSequence || (() => {});
    const playHintSequence = deps.playHintSequence || (() => {});
    const onRoundWin = deps.onRoundWin || (() => {});
    const onStopCommand = deps.onStopCommand || (() => {});

    let engine = null;
    let mascotAnim = "idle";

    function createEngineForSession(sessionItems, sessionConfig, extraOpts) {
      const domains = Array.isArray(sessionConfig && sessionConfig.domains)
        ? sessionConfig.domains
        : [];
      const tier = sessionConfig && sessionConfig.tier ? sessionConfig.tier : 1;
      const filtered = engineMod.filterItemsForSession(
        sessionItems,
        domains,
        tier
      );
      engine = engineMod.createSteppingStonesEngine({
        items: filtered,
        tier: tier,
        voiceMatcher: voiceMatcher,
        seed: extraOpts && extraOpts.seed,
      });
      mascotAnim = "idle";
      return engine;
    }

    function getEngine() {
      return engine;
    }

    function renderDryRunBar(state) {
      if (!dryRunBarEl) return;
      const recognizer = getRecognizer();
      if (!recognizer || recognizer.mode !== "dry-run" || !state.currentRow) {
        dryRunBarEl.hidden = true;
        dryRunBarEl.innerHTML = "";
        return;
      }
      dryRunBarEl.hidden = false;
      dryRunBarEl.innerHTML = "";
      for (const stone of state.currentRow.stones) {
        const word =
          stone.item &&
          Array.isArray(stone.item.accepted_utterances) &&
          stone.item.accepted_utterances[0];
        if (!word) continue;
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "sim-btn";
        btn.textContent = word;
        btn.addEventListener("click", function () {
          recognizer.simulateWord(word);
        });
        dryRunBarEl.appendChild(btn);
      }
      const repeatBtn = document.createElement("button");
      repeatBtn.type = "button";
      repeatBtn.className = "sim-btn secondary";
      repeatBtn.textContent = "repeat";
      repeatBtn.addEventListener("click", function () {
        recognizer.simulateWord("repeat");
      });
      dryRunBarEl.appendChild(repeatBtn);

      const wrongBtn = document.createElement("button");
      wrongBtn.type = "button";
      wrongBtn.className = "sim-btn secondary";
      wrongBtn.textContent = "wrong word";
      wrongBtn.addEventListener("click", function () {
        recognizer.simulateWord("banana");
      });
      dryRunBarEl.appendChild(wrongBtn);
    }

    function renderBoard() {
      if (!engine) return;
      const state = engine.getState();
      const isGated = Boolean(state.micGated || isPromptMicGated());
      renderStars(state.stars, computeMaxStars(state));
      setMicIndicator(isGated);

      if (boardEl) {
        const assetsManifest = getAssetsManifest() || { items: {} };
        const itemsMap = assetsManifest.items || {};
        boardEl.innerHTML = "";

        // 1. Compact river-crossing progress bar (far bank goal + stepping-stone dots)
        const progressEl = document.createElement("div");
        progressEl.className = "trail-progress";
        progressEl.setAttribute("aria-label", "River crossing progress");

        const dotsWrap = document.createElement("div");
        dotsWrap.className = "trail-progress-dots";
        const totalSteps = state.trail.length || 1;
        for (let idx = 0; idx < totalSteps; idx++) {
          const dot = document.createElement("span");
          let dotCls = "trail-dot upcoming";
          if (idx < state.currentRowIndex || state.status === "round_complete") {
            dotCls = "trail-dot done";
          } else if (idx === state.currentRowIndex) {
            dotCls = "trail-dot current";
          }
          dot.className = dotCls;
          dotsWrap.appendChild(dot);
        }
        progressEl.appendChild(dotsWrap);

        const goalPill = document.createElement("span");
        goalPill.className = "trail-goal-star";
        goalPill.setAttribute("aria-hidden", "true");
        goalPill.textContent = "\u2605";
        progressEl.appendChild(goalPill);
        boardEl.appendChild(progressEl);

        // 2. Spotlight ONLY the active row (2-3 large, clear stones)
        const stageEl = document.createElement("div");
        stageEl.className = "trail-river-stage";

        const activeRow =
          state.currentRow ||
          (state.trail.length > 0 ? state.trail[state.trail.length - 1] : null);

        if (activeRow) {
          const rowEl = document.createElement("div");
          const colsClass = activeRow.stones.length >= 3 ? "cols-3" : "cols-2";
          const rowStatus = state.status === "round_complete" ? "completed" : "active";
          rowEl.className = "trail-row " + colsClass + " " + rowStatus;

          for (const stone of activeRow.stones) {
            const stoneEl = document.createElement("div");
            let cls = "trail-stone";
            if (stone.stepped) cls += " stepped";
            if (stone.splashed) cls += " splashed";
            if (stone.hinted) cls += " hinted";
            stoneEl.className = cls;
            stoneEl.setAttribute("data-item-id", stone.itemId);
            stoneEl.setAttribute("data-stone-index", String(stone.stoneIndex));

            const ripple = document.createElement("span");
            ripple.className = "trail-stone-ripple";
            ripple.setAttribute("aria-hidden", "true");
            stoneEl.appendChild(ripple);

            const asset = itemsMap[stone.itemId];
            if (asset && asset.visual && asset.visual.svg) {
              const img = document.createElement("img");
              img.src = "../" + asset.visual.svg.replace(/^\.?\//, "");
              img.alt = "";
              img.draggable = false;
              stoneEl.appendChild(img);
            }

            rowEl.appendChild(stoneEl);
          }
          stageEl.appendChild(rowEl);
        }
        boardEl.appendChild(stageEl);

        // 3. Shared illustrated storybook critter mascot on the near bank
        const mascotDock = document.createElement("div");
        mascotDock.className = "trail-mascot-dock";
        const mascotImg = document.createElement("img");
        const spriteSrc =
          crittersMod && typeof crittersMod.getCritterSpritePath === "function"
            ? crittersMod.getCritterSpritePath(mascotSpecies, "normal")
            : "../assets/visuals/critters/" + mascotSpecies + "_normal.webp";
        mascotImg.className = "trail-mascot mood-" + mascotAnim;
        mascotImg.src = spriteSrc;
        mascotImg.alt = "";
        mascotImg.draggable = false;
        mascotDock.appendChild(mascotImg);
        boardEl.appendChild(mascotDock);
      }

      renderDryRunBar(state);
    }

    function playRuleClue(rule) {
      if (rule && Array.isArray(rule.audioSequence) && rule.audioSequence.length > 0) {
        playPromptSequence(rule.audioSequence);
      }
    }

    function startRound(nowMs) {
      if (!engine) return;
      mascotAnim = "idle";
      const state = engine.start(nowMs);
      renderBoard();
      if (state && state.currentRule) {
        playRuleClue(state.currentRule);
      }
    }

    function handleUtterance(text, nowMs) {
      if (!engine || isPromptMicGated()) {
        return { action: "ignored_mic_gated" };
      }
      const res = engine.handleUtterance(text, { nowMs: nowMs });
      if (res.action === "step") {
        mascotAnim = "hop";
        playSfx(res.sfx || "river_hop");
        renderBoard();
        if (res.roundComplete) {
          onRoundWin(res.stars, computeMaxStars(engine.getState()), res.winSfx || "river_cheer");
        } else if (res.nextRule) {
          playRuleClue(res.nextRule);
        }
      } else if (res.action === "splash") {
        mascotAnim = "wiggle";
        playSfx(res.sfx || "river_splash");
        renderBoard();
        if (Array.isArray(res.audioSequence) && res.audioSequence.length > 0) {
          playPromptSequence(res.audioSequence);
        }
      } else if (res.action === "hint") {
        mascotAnim = "idle";
        renderBoard();
        playHintSequence(res.audioSequence);
      } else if (res.action === "command" && res.command === "stop") {
        onStopCommand();
      } else if (res.action === "command" && res.command === "repeat") {
        mascotAnim = "idle";
        renderBoard();
        if (Array.isArray(res.audioSequence) && res.audioSequence.length > 0) {
          playPromptSequence(res.audioSequence);
        }
      }
      return res;
    }

    function handleTick(nowMs) {
      if (!engine) return [];
      const events = engine.tick(nowMs);
      if (events.length > 0) {
        renderBoard();
        for (const ev of events) {
          if (ev.type === "hint" && ev.audioSequence) {
            playHintSequence(ev.audioSequence);
          } else if (ev.sfx) {
            playSfx(ev.sfx);
          }
        }
      }
      return events;
    }

    function finishHintPlayback(nowMs) {
      if (!engine) return;
      engine.finishHintPlayback(nowMs);
      renderBoard();
    }

    function reset() {
      engine = null;
      mascotAnim = "idle";
      if (boardEl) {
        boardEl.innerHTML = "";
      }
    }

    return {
      createEngineForSession: createEngineForSession,
      getEngine: getEngine,
      startRound: startRound,
      renderBoard: renderBoard,
      handleUtterance: handleUtterance,
      handleTick: handleTick,
      finishHintPlayback: finishHintPlayback,
      reset: reset,
    };
  }

  const gRoot = typeof globalThis !== "undefined" ? globalThis : typeof window !== "undefined" ? window : null;

  const plugin = {
    id: "stepping-stones",
    boardId: "trailBoard",
    inputMode: "voice_only",
    captureFrameSize: 4096,
    focusedGrammarOnSkipCalib: false,
    supportsPartialResults: false,
    tickIntervalMs: 250,
    createController: function (hostContext) {
      const ctrl = createController({
        engineMod: gRoot && gRoot.Apps4KidsSteppingStonesEngine,
        voiceMatcher: hostContext.voiceMatcher,
        crittersMod: hostContext.crittersMod,
        boardEl: hostContext.boardEl,
        dryRunBarEl: hostContext.dryRunBarEl,
        getAssetsManifest: hostContext.getAssetsManifest,
        getRecognizer: hostContext.getRecognizer,
        isPromptMicGated: hostContext.isPromptMicGated,
        renderStars: hostContext.renderStars,
        setMicIndicator: hostContext.setMicIndicator,
        playSfx: hostContext.playSfx,
        playPromptSequence: hostContext.playPromptSequence,
        playHintSequence: hostContext.playHintSequence,
        onRoundWin: hostContext.onRoundWin,
        onStopCommand: hostContext.onStopCommand,
      });
      return Object.assign({}, ctrl, {
        onVoiceResult: function (payload) {
          const text = payload && payload.text ? payload.text : "";
          if (text) ctrl.handleUtterance(text, Date.now());
        },
        unmount: ctrl.reset,
      });
    },
  };

  if (gRoot && gRoot.Apps4KidsGameRegistry && typeof gRoot.Apps4KidsGameRegistry.register === "function") {
    gRoot.Apps4KidsGameRegistry.register(plugin);
  }

  return {
    computeMaxStars: computeMaxStars,
    createController: createController,
    plugin: plugin,
  };
});
