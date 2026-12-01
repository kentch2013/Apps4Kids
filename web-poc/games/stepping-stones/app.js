(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory();
  } else {
    root.Apps4KidsSteppingStonesApp = factory();
  }
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  function computeMaxStars(state) {
    if (!state || !Array.isArray(state.trail)) {
      return (state && state.totalRows) || 1;
    }
    let total = 0;
    for (const row of state.trail) {
      const hasBonus =
        Array.isArray(row.stones) && row.stones.some((s) => s.kind === "bonus");
      total += hasBonus ? 2 : 1;
    }
    return Math.max(total, state.totalRows || 1);
  }

  function createController(deps) {
    const engineMod = deps.engineMod;
    const voiceMatcher = deps.voiceMatcher;
    const boardEl = deps.boardEl || null;
    const dryRunBarEl = deps.dryRunBarEl || null;
    const getAssetsManifest = deps.getAssetsManifest || (() => ({ items: {} }));
    const getRecognizer = deps.getRecognizer || (() => null);
    const isPromptMicGated = deps.isPromptMicGated || (() => false);
    const renderStars = deps.renderStars || (() => {});
    const setMicIndicator = deps.setMicIndicator || (() => {});
    const playSfx = deps.playSfx || (() => {});
    const playHintSequence = deps.playHintSequence || (() => {});
    const onRoundWin = deps.onRoundWin || (() => {});
    const onStopCommand = deps.onStopCommand || (() => {});

    let engine = null;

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

        const goalBank = document.createElement("div");
        goalBank.className = "trail-bank goal";
        goalBank.textContent = "\u2605";
        boardEl.appendChild(goalBank);

        const rowsWrap = document.createElement("div");
        rowsWrap.className = "trail-rows";

        for (let rIdx = 0; rIdx < state.trail.length; rIdx++) {
          const row = state.trail[rIdx];
          const rowEl = document.createElement("div");
          const colsClass = row.stones.length >= 3 ? "cols-3" : "cols-2";
          let statusClass = "upcoming";
          if (rIdx < state.currentRowIndex || state.status === "round_complete") {
            statusClass = "completed";
          } else if (rIdx === state.currentRowIndex) {
            statusClass = "active";
          }
          rowEl.className = "trail-row " + colsClass + " " + statusClass;

          for (const stone of row.stones) {
            const stoneEl = document.createElement("div");
            let cls = "trail-stone kind-" + stone.kind;
            if (stone.stepped) cls += " stepped";
            if (stone.splashed) cls += " splashed";
            if (stone.hinted) cls += " hinted";
            stoneEl.className = cls;

            const asset = itemsMap[stone.itemId];
            if (asset && asset.visual && asset.visual.svg) {
              const img = document.createElement("img");
              img.src = "../" + asset.visual.svg.replace(/^\.?\//, "");
              img.alt = "";
              stoneEl.appendChild(img);
            }

            let badgeText = "";
            if (stone.stepped) {
              badgeText = "\u2713";
            } else if (stone.kind === "bonus") {
              badgeText = "\u2605";
            } else if (stone.kind === "muddy") {
              badgeText = "\u2248";
            }
            if (badgeText) {
              const badge = document.createElement("span");
              badge.className = "stone-badge";
              badge.textContent = badgeText;
              stoneEl.appendChild(badge);
            }
            rowEl.appendChild(stoneEl);
          }
          rowsWrap.appendChild(rowEl);
        }
        boardEl.appendChild(rowsWrap);

        const startBank = document.createElement("div");
        startBank.className = "trail-bank start";
        startBank.textContent = "\u25B2";
        boardEl.appendChild(startBank);
      }

      renderDryRunBar(state);
    }

    function startRound(nowMs) {
      if (!engine) return;
      engine.start(nowMs);
      renderBoard();
    }

    function handleUtterance(text, nowMs) {
      if (!engine || isPromptMicGated()) {
        return { action: "ignored_mic_gated" };
      }
      const res = engine.handleUtterance(text, { nowMs: nowMs });
      if (res.action === "step") {
        playSfx(res.sfx || "bop");
        renderBoard();
        if (res.roundComplete) {
          onRoundWin(res.stars, computeMaxStars(engine.getState()));
        }
      } else if (res.action === "splash") {
        playSfx(res.sfx || "duck_down");
        renderBoard();
      } else if (res.action === "hint") {
        renderBoard();
        playHintSequence(res.audioSequence);
      } else if (res.action === "command" && res.command === "stop") {
        onStopCommand();
      } else if (res.action === "command" && res.command === "repeat") {
        renderBoard();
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

  return {
    computeMaxStars: computeMaxStars,
    createController: createController,
  };
});
