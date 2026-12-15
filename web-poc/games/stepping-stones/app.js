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

  function getLaneForStone(stoneIndex, totalStones) {
    const count = Number(totalStones) || 1;
    const idx = Number(stoneIndex) || 0;
    if (count <= 1) return "center";
    if (count === 2) {
      return idx <= 0 ? "left" : "right";
    }
    if (idx <= 0) return "left";
    if (idx >= count - 1) return "right";
    return "center";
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
    const setTimeoutFn =
      typeof deps.setTimeoutFn === "function"
        ? deps.setTimeoutFn
        : typeof setTimeout === "function"
          ? setTimeout
          : null;
    const clearTimeoutFn =
      typeof deps.clearTimeoutFn === "function"
        ? deps.clearTimeoutFn
        : typeof clearTimeout === "function"
          ? clearTimeout
          : null;
    const hopDurationMs =
      typeof deps.hopDurationMs === "number"
        ? Math.max(0, deps.hopDurationMs)
        : boardEl
          ? 540
          : 0;
    const splashDurationMs =
      typeof deps.splashDurationMs === "number"
        ? Math.max(0, deps.splashDurationMs)
        : boardEl
          ? 420
          : 0;

    let engine = null;
    let mascotAnim = "idle";
    let frogMood = "normal";
    let frogPerch = "bank";
    let frogLane = "center";
    let frogCols = 3;
    let perchedItemId = null;
    let pendingHop = null;
    let justPoppedRowIndex = -1;
    let hopTimerId = null;
    let splashTimerId = null;

    function clearAnimTimers() {
      if (hopTimerId !== null && clearTimeoutFn) {
        clearTimeoutFn(hopTimerId);
      }
      hopTimerId = null;
      if (splashTimerId !== null && clearTimeoutFn) {
        clearTimeoutFn(splashTimerId);
      }
      splashTimerId = null;
    }

    function resetVisualState() {
      clearAnimTimers();
      mascotAnim = "idle";
      frogMood = "normal";
      frogPerch = "bank";
      frogLane = "center";
      frogCols = 3;
      perchedItemId = null;
      pendingHop = null;
      justPoppedRowIndex = -1;
    }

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
      resetVisualState();
      return engine;
    }

    function getEngine() {
      return engine;
    }

    function getVisualState() {
      return {
        mascotAnim: mascotAnim,
        frogMood: frogMood,
        frogPerch: frogPerch,
        frogLane: frogLane,
        frogCols: frogCols,
        perchedItemId: perchedItemId,
        isHopping: Boolean(pendingHop),
        justPoppedRowIndex: justPoppedRowIndex,
      };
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

    function createFrogActor(spriteSrc, opts) {
      const actor = document.createElement("div");
      const hopping = Boolean(opts && opts.isHopping);
      const hopKind = opts && opts.isFinalHop ? "hop-to-far-bank" : "hop-to-stone";
      let cls = "trail-frog-actor";
      if (hopping) {
        cls += " is-hopping " + hopKind;
      }
      cls += " mood-" + mascotAnim;
      actor.className = cls;
      actor.setAttribute("data-mood", frogMood);
      actor.setAttribute("data-lane", (opts && opts.lane) || "center");
      actor.setAttribute("data-cols", String((opts && opts.cols) || 3));
      if (hopping) {
        actor.setAttribute("data-from-lane", opts.fromLane || "center");
        actor.setAttribute("data-to-lane", opts.toLane || "center");
      }

      const mascotImg = document.createElement("img");
      mascotImg.className = "trail-mascot mood-" + mascotAnim;
      mascotImg.src = spriteSrc;
      mascotImg.alt = "";
      mascotImg.draggable = false;
      actor.appendChild(mascotImg);
      return actor;
    }

    function renderBoard() {
      if (!engine) return;
      const state = engine.getState();
      const isHopping = Boolean(pendingHop);
      const isGated = Boolean(state.micGated || isPromptMicGated() || isHopping);
      renderStars(state.stars, computeMaxStars(state));
      setMicIndicator(isGated);

      if (boardEl) {
        const assetsManifest = getAssetsManifest() || { items: {} };
        const itemsMap = assetsManifest.items || {};
        boardEl.innerHTML = "";

        const totalSteps = state.trail.length || 1;
        const completedSteps = isHopping
          ? pendingHop.displayRow.rowIndex
          : state.status === "round_complete"
            ? totalSteps
            : state.currentRowIndex;
        const effectivePerch =
          state.status === "round_complete" && !isHopping ? "far-bank" : frogPerch;
        const effectiveLane = effectivePerch === "far-bank" ? "center" : frogLane;
        const phase = isHopping
          ? "hopping"
          : state.status === "round_complete"
            ? "round_complete"
            : frogMood === "bopped"
              ? "splashing"
              : "ready";

        const padPhase = state.padPhase || "steady";
        const streakCount = Number(state.streak) || 0;
        const fireflyCount = Number(state.fireflies) || 0;
        const safetyLogActive = Boolean(state.safetyLogActive);
        const dryFeetCrossing = Boolean(state.dryFeetCrossing);

        boardEl.setAttribute("data-phase", phase);
        boardEl.setAttribute("data-frog-perch", effectivePerch);
        boardEl.setAttribute("data-frog-lane", effectiveLane);
        boardEl.setAttribute("data-completed-steps", String(completedSteps));
        boardEl.setAttribute("data-total-steps", String(totalSteps));
        boardEl.setAttribute("data-pad-phase", padPhase);
        boardEl.setAttribute("data-streak", String(streakCount));
        boardEl.setAttribute("data-fireflies", String(fireflyCount));
        boardEl.setAttribute("data-safety-log", safetyLogActive ? "true" : "false");
        boardEl.setAttribute("data-dry-feet", dryFeetCrossing ? "true" : "false");

        const spriteSrc =
          crittersMod && typeof crittersMod.getCritterSpritePath === "function"
            ? crittersMod.getCritterSpritePath(mascotSpecies, frogMood)
            : "../assets/visuals/critters/" +
              mascotSpecies +
              "_" +
              (frogMood === "bopped" ? "bopped" : "normal") +
              ".webp";

        // 1. Far sunny bank with compact river-crossing progress bar + starry destination pad
        const farBankEl = document.createElement("div");
        farBankEl.className =
          "trail-far-bank" + (effectivePerch === "far-bank" ? " reached" : "");
        farBankEl.setAttribute("data-far-bank", "true");

        const progressEl = document.createElement("div");
        progressEl.className = "trail-progress";
        progressEl.setAttribute("aria-label", "River crossing progress");

        const dotsWrap = document.createElement("div");
        dotsWrap.className = "trail-progress-dots";
        for (let idx = 0; idx < totalSteps; idx++) {
          const dot = document.createElement("span");
          let dotCls = "trail-dot upcoming";
          if (idx < completedSteps || (state.status === "round_complete" && !isHopping)) {
            dotCls = "trail-dot done";
          } else if (idx === completedSteps) {
            dotCls = "trail-dot current";
          }
          dot.className = dotCls;
          dotsWrap.appendChild(dot);
        }
        progressEl.appendChild(dotsWrap);

        const fireflyHud = document.createElement("span");
        fireflyHud.className =
          "trail-firefly-hud" + (streakCount >= 2 ? " has-streak" : "");
        fireflyHud.setAttribute("aria-label", "Firefly streak");
        fireflyHud.setAttribute("data-fireflies", String(fireflyCount));
        fireflyHud.setAttribute("data-streak", String(streakCount));

        const fireflyDot = document.createElement("span");
        fireflyDot.className = "trail-firefly-dot";
        fireflyDot.setAttribute("aria-hidden", "true");
        fireflyHud.appendChild(fireflyDot);

        const fireflyNum = document.createElement("span");
        fireflyNum.className = "trail-firefly-count";
        fireflyNum.textContent = String(fireflyCount);
        fireflyHud.appendChild(fireflyNum);
        progressEl.appendChild(fireflyHud);

        const goalPill = document.createElement("span");
        goalPill.className = "trail-goal-star";
        goalPill.setAttribute("aria-hidden", "true");
        goalPill.textContent = "\u2605";
        progressEl.appendChild(goalPill);
        farBankEl.appendChild(progressEl);

        const farGoalEl = document.createElement("div");
        farGoalEl.className =
          "trail-far-goal" +
          (effectivePerch === "far-bank" ? " reached" : "") +
          (effectivePerch === "far-bank" && dryFeetCrossing ? " dry-feet" : "");
        farGoalEl.setAttribute("data-far-goal", "true");

        const farCrown = document.createElement("span");
        farCrown.className = "trail-far-crown";
        farCrown.setAttribute("aria-hidden", "true");
        farCrown.textContent = "\u2605";
        farGoalEl.appendChild(farCrown);

        if (effectivePerch === "far-bank") {
          farGoalEl.appendChild(
            createFrogActor(spriteSrc, {
              lane: "center",
              cols: 3,
              isHopping: false,
            })
          );
          if (dryFeetCrossing) {
            const dryBadge = document.createElement("span");
            dryBadge.className = "trail-dry-feet-badge";
            dryBadge.textContent = "Dry-Feet Crossing!";
            farGoalEl.appendChild(dryBadge);
          }
        }
        farBankEl.appendChild(farGoalEl);
        boardEl.appendChild(farBankEl);

        // 2. River stage: upcoming lily-pad horizon, active choice stones, and frog perch wake
        const stageEl = document.createElement("div");
        stageEl.className = "trail-river-stage";

        const shimmerEl = document.createElement("div");
        shimmerEl.className = "trail-water-shimmer";
        shimmerEl.setAttribute("aria-hidden", "true");
        stageEl.appendChild(shimmerEl);

        const activeRow = isHopping
          ? pendingHop.displayRow
          : state.currentRow ||
            (state.trail.length > 0 ? state.trail[state.trail.length - 1] : null);

        const remainingAhead =
          state.status === "round_complete" && !isHopping
            ? 0
            : Math.max(0, totalSteps - completedSteps - 1);
        const upcomingEl = document.createElement("div");
        upcomingEl.className =
          "trail-upcoming-zone" + (remainingAhead === 0 ? " is-empty" : "");
        upcomingEl.setAttribute("data-upcoming-rows", String(remainingAhead));
        upcomingEl.setAttribute("aria-hidden", "true");
        const previewCount = Math.min(remainingAhead, 3);
        for (let p = 0; p < previewCount; p++) {
          const miniPad = document.createElement("span");
          miniPad.className = "trail-upcoming-pad";
          upcomingEl.appendChild(miniPad);
        }
        stageEl.appendChild(upcomingEl);

        if (activeRow) {
          const stoneCount = activeRow.stones.length;
          const rowEl = document.createElement("div");
          const colsClass = stoneCount >= 3 ? "cols-3" : "cols-2";
          const rowStatus =
            state.status === "round_complete" && !isHopping ? "completed" : "active";
          const popInClass =
            !isHopping && rowStatus === "active" && justPoppedRowIndex === activeRow.rowIndex
              ? " pop-in"
              : "";
          rowEl.className = "trail-row " + colsClass + " " + rowStatus + popInClass;
          rowEl.setAttribute("data-row-index", String(activeRow.rowIndex));

          for (const stone of activeRow.stones) {
            const lane = getLaneForStone(stone.stoneIndex, stoneCount);
            const stoneEl = document.createElement("div");
            let cls = "trail-stone lane-" + lane;
            if (stone.stepped) cls += " stepped";
            if (stone.splashed) cls += " splashed";
            if (stone.hinted) cls += " hinted";
            if (isHopping && pendingHop.targetItemId === stone.itemId) {
              cls += " hop-target";
            }
            stoneEl.className = cls;
            stoneEl.setAttribute("data-item-id", stone.itemId);
            stoneEl.setAttribute("data-stone-index", String(stone.stoneIndex));
            stoneEl.setAttribute("data-lane", lane);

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

        // Frog perch pad inside river (steps 1..N-1) + stepped-pad wake trail
        const perchZone = document.createElement("div");
        const hasRiverPerch = effectivePerch === "stone";
        perchZone.className = "trail-perch-zone" + (hasRiverPerch ? " has-perch" : "");
        perchZone.setAttribute("data-perch-active", hasRiverPerch ? "true" : "false");

        if (hasRiverPerch) {
          const perchTrack = document.createElement("div");
          perchTrack.className =
            "trail-perch-track " + (frogCols >= 3 ? "cols-3" : "cols-2");

          const perchPad = document.createElement("div");
          let perchPadCls = "trail-perch-pad lane-" + frogLane;
          if (!isHopping && padPhase === "wobble") {
            perchPadCls += " is-wobbling";
          }
          if (safetyLogActive) {
            perchPadCls += " on-safety-log";
          }
          perchPad.className = perchPadCls;
          perchPad.setAttribute("data-perch-lane", frogLane);
          perchPad.setAttribute("data-pad-phase", padPhase);
          if (!isHopping && padPhase === "wobble") {
            const bubblesEl = document.createElement("div");
            bubblesEl.className = "trail-wobble-bubbles";
            bubblesEl.setAttribute("aria-hidden", "true");
            for (let b = 0; b < 3; b++) {
              const bubble = document.createElement("span");
              bubble.className = "trail-wobble-bubble";
              bubblesEl.appendChild(bubble);
            }
            perchPad.appendChild(bubblesEl);
          }
          if (perchedItemId) {
            perchPad.setAttribute("data-perch-item-id", perchedItemId);
            const perchedAsset = itemsMap[perchedItemId];
            if (perchedAsset && perchedAsset.visual && perchedAsset.visual.svg) {
              const badgeImg = document.createElement("img");
              badgeImg.className = "trail-perch-item";
              badgeImg.src = "../" + perchedAsset.visual.svg.replace(/^\.?\//, "");
              badgeImg.alt = "";
              badgeImg.draggable = false;
              perchPad.appendChild(badgeImg);
            }
          }

          perchPad.appendChild(
            createFrogActor(spriteSrc, {
              lane: frogLane,
              cols: isHopping ? pendingHop.toCols : frogCols,
              isHopping: isHopping,
              isFinalHop: isHopping && pendingHop.isFinalHop,
              fromLane: isHopping ? pendingHop.fromLane : frogLane,
              toLane: isHopping ? pendingHop.toLane : frogLane,
            })
          );
          perchTrack.appendChild(perchPad);
          perchZone.appendChild(perchTrack);
        }

        if (completedSteps > 0) {
          const wakeEl = document.createElement("div");
          wakeEl.className = "trail-wake-dots";
          wakeEl.setAttribute("aria-hidden", "true");
          const wakeCount = Math.min(completedSteps, 4);
          for (let w = 0; w < wakeCount; w++) {
            const wakeDot = document.createElement("span");
            wakeDot.className = "trail-wake-dot";
            wakeEl.appendChild(wakeDot);
          }
          perchZone.appendChild(wakeEl);
        }

        stageEl.appendChild(perchZone);
        boardEl.appendChild(stageEl);

        // 3. Near grassy bank (starting perch at step 0, departure footprints afterwards)
        const nearBankEl = document.createElement("div");
        nearBankEl.className =
          "trail-near-bank trail-mascot-dock" +
          (effectivePerch === "bank" ? " has-frog" : " departed");
        nearBankEl.setAttribute("data-near-bank", "true");

        if (effectivePerch === "bank") {
          nearBankEl.appendChild(
            createFrogActor(spriteSrc, {
              lane: "center",
              cols: isHopping ? pendingHop.toCols : frogCols,
              isHopping: isHopping,
              isFinalHop: isHopping && pendingHop.isFinalHop,
              fromLane: isHopping ? pendingHop.fromLane : "center",
              toLane: isHopping ? pendingHop.toLane : "center",
            })
          );
        } else {
          const footprints = document.createElement("div");
          footprints.className = "trail-bank-footprints";
          footprints.setAttribute("aria-hidden", "true");
          for (let f = 0; f < 2; f++) {
            const printDot = document.createElement("span");
            printDot.className = "trail-footprint";
            footprints.appendChild(printDot);
          }
          nearBankEl.appendChild(footprints);
        }
        boardEl.appendChild(nearBankEl);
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
      resetVisualState();
      const state = engine.start(nowMs);
      justPoppedRowIndex = 0;
      renderBoard();
      if (state && state.currentRule) {
        playRuleClue(state.currentRule);
      }
    }

    function handleUtterance(text, nowMs) {
      if (!engine || isPromptMicGated()) {
        return { action: "ignored_mic_gated" };
      }
      if (pendingHop) {
        return { action: "ignored_hop_animating" };
      }
      const res = engine.handleUtterance(text, { nowMs: nowMs });
      if (res.action === "step") {
        clearAnimTimers();
        frogMood = "normal";
        const stateAfter = engine.getState();
        const prevRow =
          stateAfter && Array.isArray(stateAfter.trail)
            ? stateAfter.trail[res.rowIndex] || null
            : null;
        const stoneCount =
          prevRow && Array.isArray(prevRow.stones) ? prevRow.stones.length : 3;
        const targetLane = getLaneForStone(
          res.stone ? res.stone.stoneIndex : 0,
          stoneCount
        );
        playSfx(res.sfx || "river_hop");
        if (res.bonusSfx) {
          playSfx(res.bonusSfx);
        }

        const completeHop = function () {
          hopTimerId = null;
          pendingHop = null;
          frogLane = targetLane;
          frogCols = stoneCount;
          perchedItemId = res.stone ? res.stone.itemId : null;
          if (res.roundComplete) {
            frogPerch = "far-bank";
            mascotAnim = "celebrate";
            justPoppedRowIndex = -1;
            renderBoard();
            const roundSummary = res.dryFeetCrossing
              ? {
                  headline: "Dry-Feet Crossing!",
                  detail:
                    "Fireflies: " +
                    String(res.fireflies || 0) +
                    " · Best Streak: " +
                    String(res.bestStreak || 0),
                  cheeringCritters: [mascotSpecies],
                }
              : res.fireflies > 0
                ? {
                    headline: "River Crossed!",
                    detail:
                      "Fireflies: " +
                      String(res.fireflies || 0) +
                      " · Best Streak: " +
                      String(res.bestStreak || 0),
                    cheeringCritters: [mascotSpecies],
                  }
                : undefined;
            onRoundWin(
              res.stars,
              computeMaxStars(engine.getState()),
              res.winSfx || "river_cheer",
              roundSummary
            );
          } else {
            frogPerch = "stone";
            mascotAnim = "idle";
            justPoppedRowIndex = res.nextRowIndex;
            renderBoard();
            if (res.nextRule) {
              playRuleClue(res.nextRule);
            }
          }
        };

        if (hopDurationMs > 0 && prevRow && setTimeoutFn) {
          pendingHop = {
            fromLane: frogPerch === "bank" ? "center" : frogLane,
            toLane: targetLane,
            toCols: stoneCount,
            isFinalHop: Boolean(res.roundComplete),
            displayRow: prevRow,
            targetStoneIndex: res.stone ? res.stone.stoneIndex : 0,
            targetItemId: res.stone ? res.stone.itemId : "",
            res: res,
            nextRowIndex: res.nextRowIndex,
          };
          mascotAnim = "hop";
          justPoppedRowIndex = -1;
          renderBoard();
          hopTimerId = setTimeoutFn(completeHop, hopDurationMs);
        } else {
          completeHop();
        }
      } else if (res.action === "splash") {
        if (splashTimerId !== null && clearTimeoutFn) {
          clearTimeoutFn(splashTimerId);
          splashTimerId = null;
        }
        mascotAnim = "wiggle";
        frogMood = "bopped";
        justPoppedRowIndex = -1;
        playSfx(res.sfx || "river_splash");
        renderBoard();
        if (splashDurationMs > 0 && setTimeoutFn) {
          splashTimerId = setTimeoutFn(function () {
            splashTimerId = null;
            if (!pendingHop && engine) {
              mascotAnim = "idle";
              frogMood = "normal";
              renderBoard();
            }
          }, splashDurationMs);
        }
        if (Array.isArray(res.audioSequence) && res.audioSequence.length > 0) {
          playPromptSequence(res.audioSequence);
        }
      } else if (res.action === "hint") {
        clearAnimTimers();
        mascotAnim = "idle";
        frogMood = "normal";
        justPoppedRowIndex = -1;
        renderBoard();
        playHintSequence(res.audioSequence);
      } else if (res.action === "command" && res.command === "stop") {
        clearAnimTimers();
        onStopCommand();
      } else if (res.action === "command" && res.command === "repeat") {
        if (splashTimerId !== null && clearTimeoutFn) {
          clearTimeoutFn(splashTimerId);
          splashTimerId = null;
        }
        mascotAnim = "idle";
        frogMood = "normal";
        justPoppedRowIndex = -1;
        renderBoard();
        if (Array.isArray(res.audioSequence) && res.audioSequence.length > 0) {
          playPromptSequence(res.audioSequence);
        }
      }
      return res;
    }

    function triggerSplashReaction() {
      if (splashTimerId !== null && clearTimeoutFn) {
        clearTimeoutFn(splashTimerId);
        splashTimerId = null;
      }
      mascotAnim = "wiggle";
      frogMood = "bopped";
      if (splashDurationMs > 0 && setTimeoutFn) {
        splashTimerId = setTimeoutFn(function () {
          splashTimerId = null;
          if (!pendingHop && engine) {
            mascotAnim = "idle";
            frogMood = "normal";
            renderBoard();
          }
        }, splashDurationMs);
      }
    }

    function syncFrogPerchToRow(nextRowIndex) {
      if (!engine || nextRowIndex <= 0) {
        frogPerch = "bank";
        frogLane = "center";
        perchedItemId = null;
        return;
      }
      const st = engine.getState();
      const prevEntry =
        st && Array.isArray(st.pathHistory) && st.pathHistory.length >= nextRowIndex
          ? st.pathHistory[nextRowIndex - 1]
          : null;
      const prevRow =
        st && Array.isArray(st.trail) ? st.trail[nextRowIndex - 1] || null : null;
      const cols =
        prevRow && Array.isArray(prevRow.stones) ? prevRow.stones.length : frogCols;
      frogPerch = "stone";
      frogCols = cols;
      frogLane = prevEntry ? getLaneForStone(prevEntry.stoneIndex, cols) : "center";
      perchedItemId = prevEntry ? prevEntry.itemId : null;
    }

    function handleTick(nowMs) {
      if (!engine || pendingHop) return [];
      const events = engine.tick(nowMs, { paused: Boolean(isPromptMicGated()) });
      if (events.length > 0) {
        justPoppedRowIndex = -1;
        for (const ev of events) {
          if (ev.type === "pad_sink") {
            if (ev.consequence === "step_back") {
              syncFrogPerchToRow(ev.nextRowIndex);
            }
            triggerSplashReaction();
          }
        }
        renderBoard();
        for (const ev of events) {
          if (ev.type === "hint" && ev.audioSequence) {
            playHintSequence(ev.audioSequence);
          } else if (ev.type === "pad_sink") {
            if (ev.sfx) playSfx(ev.sfx);
            if (
              ev.consequence === "safety_log" &&
              Array.isArray(ev.audioSequence) &&
              ev.audioSequence.length > 0
            ) {
              playHintSequence(ev.audioSequence);
            } else if (
              ev.consequence === "step_back" &&
              Array.isArray(ev.audioSequence) &&
              ev.audioSequence.length > 0
            ) {
              playPromptSequence(ev.audioSequence);
            }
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
      resetVisualState();
      engine = null;
      if (boardEl) {
        boardEl.innerHTML = "";
      }
    }

    return {
      createEngineForSession: createEngineForSession,
      getEngine: getEngine,
      getVisualState: getVisualState,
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
    getLaneForStone: getLaneForStone,
    createController: createController,
    plugin: plugin,
  };
});
