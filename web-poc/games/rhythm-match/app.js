(function (root, factory) {
  const api = factory(root);
  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  }
  if (root) {
    root.Apps4KidsRhythmApp = api;
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function (root) {
  "use strict";

  const GAME_ID = "rhythm-match";
  const DEFAULT_CRITTER_SPECIES = "bunny";
  const CRITTER_SPRITE_PREFIX = "../assets/visuals/critters/";
  const BOP_FLASH_MS = 280;
  const LOOKAHEAD_SEC = 0.14;

  function escapeAttr(val) {
    return String(val == null ? "" : val)
      .replace(/&/g, "&amp;")
      .replace(/"/g, "&quot;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;");
  }

  function createController(deps) {
    const cfg = deps || {};
    const engineMod = cfg.engineMod || (root && root.Apps4KidsRhythmEngine);
    const apiKeyStoreMod = cfg.apiKeyStoreMod || (root && root.Apps4KidsApiKeyStore);
    const micRhythmMod = cfg.micRhythmMod || (root && root.Apps4KidsMicRhythm);
    const lyriaRealtimeMod = cfg.lyriaRealtimeMod || (root && root.Apps4KidsLyriaRealtime);
    const crittersMod = cfg.crittersMod || (root && root.Apps4KidsCritters);
    const isOnlineFn = typeof cfg.isOnlineFn === "function"
      ? cfg.isOnlineFn
      : function () {
          return typeof navigator !== "undefined" && typeof navigator.onLine === "boolean"
            ? navigator.onLine
            : true;
        };
    const renderStars = typeof cfg.renderStars === "function" ? cfg.renderStars : function () {};
    const onRoundWin = typeof cfg.onRoundWin === "function" ? cfg.onRoundWin : function () {};
    const getAudioContext = typeof cfg.getAudioContext === "function" ? cfg.getAudioContext : function () { return null; };
    const setTimeoutFn = typeof cfg.setTimeoutFn === "function" ? cfg.setTimeoutFn : setTimeout;
    const clearTimeoutFn = typeof cfg.clearTimeoutFn === "function" ? cfg.clearTimeoutFn : clearTimeout;
    const nowFn = typeof cfg.nowFn === "function" ? cfg.nowFn : function () { return Date.now(); };
    const rafFn = typeof cfg.requestAnimationFrameFn === "function"
      ? cfg.requestAnimationFrameFn
      : (root && typeof root.requestAnimationFrame === "function" ? root.requestAnimationFrame.bind(root) : null);
    const cancelRafFn = typeof cfg.cancelAnimationFrameFn === "function"
      ? cfg.cancelAnimationFrameFn
      : (root && typeof root.cancelAnimationFrame === "function" ? root.cancelAnimationFrame.bind(root) : null);

    let boardEl = cfg.boardEl || null;
    let engine = null;
    let lastSessionCfg = null;
    let roundStartMs = 0;
    let rafId = null;
    let micListener = null;
    let bopTimer = null;
    let isCritterBopped = false;
    let feedbackText = "Clap!";
    let feedbackTone = "neutral";
    let settingsOpen = false;
    let winNotified = false;
    let nextClickBeat = 0;
    let clickTrackOriginSec = null;
    let localAudioCtx = null;
    let lyriaSession = null;
    let audioMode = "click-track";
    let bannerText = "";
    let bannerTone = "info";
    let showRetryBtn = false;

    function getCritterUrl(mood) {
      if (crittersMod && typeof crittersMod.getCritterSpritePath === "function") {
        return crittersMod.getCritterSpritePath(DEFAULT_CRITTER_SPECIES, mood, CRITTER_SPRITE_PREFIX);
      }
      const m = mood === "bopped" ? "bopped" : "normal";
      return CRITTER_SPRITE_PREFIX + DEFAULT_CRITTER_SPECIES + "_" + m + ".webp";
    }

    function resumeIfSuspended(ctx) {
      if (ctx && ctx.state === "suspended" && typeof ctx.resume === "function") {
        try {
          const p = ctx.resume();
          if (p && typeof p.catch === "function") {
            p.catch(function () {});
          }
        } catch (_err) {}
      }
      return ctx;
    }

    function ensureAudioContext() {
      const sharedCtx = getAudioContext();
      if (sharedCtx) return resumeIfSuspended(sharedCtx);
      if (localAudioCtx) return resumeIfSuspended(localAudioCtx);
      const AudioCtxCtor = root && (root.AudioContext || root.webkitAudioContext);
      if (!AudioCtxCtor) return null;
      try {
        localAudioCtx = new AudioCtxCtor();
        return resumeIfSuspended(localAudioCtx);
      } catch (_err) {
        return null;
      }
    }

    function scheduleWoodblockClick(ctx, whenSec, isDownbeat) {
      if (!ctx || typeof ctx.createOscillator !== "function" || typeof ctx.createGain !== "function") {
        return;
      }
      try {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = "triangle";
        osc.frequency.setValueAtTime(isDownbeat ? 960 : 640, whenSec);
        osc.frequency.exponentialRampToValueAtTime(isDownbeat ? 540 : 380, whenSec + 0.055);
        gain.gain.setValueAtTime(0.001, whenSec);
        gain.gain.linearRampToValueAtTime(isDownbeat ? 0.28 : 0.18, whenSec + 0.005);
        gain.gain.exponentialRampToValueAtTime(0.0008, whenSec + 0.07);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(whenSec);
        osc.stop(whenSec + 0.075);
      } catch (_err) {
        // Ignore Web Audio scheduling errors in mock/headless contexts.
      }
    }

    function pumpClickTrack(state) {
      if (!state || state.status !== "playing" || audioMode === "lyria") return;
      const ctx = ensureAudioContext();
      if (!ctx || !Number.isFinite(ctx.currentTime)) return;
      if (ctx.state === "suspended" && typeof ctx.resume === "function") {
        try {
          ctx.resume();
        } catch (_err) {}
      }
      const beatSec = state.beatIntervalMs / 1000;
      const totalBeats = Math.ceil(state.durationMs / state.beatIntervalMs);
      if (clickTrackOriginSec === null) {
        clickTrackOriginSec = ctx.currentTime + 0.04;
      }
      while (nextClickBeat < totalBeats) {
        const beatTimeSec = clickTrackOriginSec + nextClickBeat * beatSec;
        if (beatTimeSec > ctx.currentTime + LOOKAHEAD_SEC) {
          break;
        }
        if (beatTimeSec >= ctx.currentTime - 0.02) {
          scheduleWoodblockClick(ctx, Math.max(ctx.currentTime, beatTimeSec), nextClickBeat % 4 === 0);
        }
        nextClickBeat += 1;
      }
    }

    function createEngineForSession(_items, sessionCfg) {
      lastSessionCfg = sessionCfg || {};
      const opts = lastSessionCfg.rhythmOptions || {};
      engine = engineMod.createRhythmEngine({
        tier: lastSessionCfg.tier || 1,
        bpm: opts.bpm,
        durationSec: opts.durationSec || 60,
        seed: opts.seed,
      });
      return engine;
    }

    function getEngine() {
      return engine;
    }

    function getState() {
      return engine ? engine.getState() : null;
    }

    function stopTimersAndMic() {
      if (rafId !== null && cancelRafFn) {
        cancelRafFn(rafId);
      }
      rafId = null;
      if (bopTimer !== null) {
        clearTimeoutFn(bopTimer);
        bopTimer = null;
      }
      if (lyriaSession && typeof lyriaSession.stop === "function") {
        lyriaSession.stop("round_stopped");
      }
      lyriaSession = null;
      if (micListener && typeof micListener.stop === "function") {
        micListener.stop();
      }
      micListener = null;
      if (localAudioCtx) {
        try {
          localAudioCtx.close();
        } catch (_err) {}
        localAudioCtx = null;
      }
      clickTrackOriginSec = null;
      nextClickBeat = 0;
    }

    function buildBoardHtml(state) {
      const phase = engine ? engine.getBeatPhase(state.elapsedMs) : { beatInBar: 1, pendulumAngleDeg: 0 };
      const angle = Math.round(phase.pendulumAngleDeg * 10) / 10;
      const critterSrc = getCritterUrl(isCritterBopped ? "bopped" : "normal");
      const progressPct = state.durationMs > 0
        ? Math.min(100, Math.round((state.elapsedMs / state.durationMs) * 100))
        : 0;
      const secsLeft = Math.max(0, Math.ceil((state.durationMs - state.elapsedMs) / 1000));
      const hasKey = apiKeyStoreMod ? apiKeyStoreMod.hasApiKey() : false;
      const sens = apiKeyStoreMod ? apiKeyStoreMod.getMicSensitivity() : 0.6;
      const sensPct = Math.round(sens * 100);

      const beatDotsHtml = [1, 2, 3, 4].map(function (beatNum) {
        const activeClass = phase.beatInBar === beatNum ? " is-active" : "";
        return (
          '<span class="rhythm-beat-dot' + activeClass + '" data-beat="' + beatNum + '">' +
          beatNum +
          "</span>"
        );
      }).join("");

      const drawerHiddenAttr = settingsOpen ? "" : " hidden";
      const bannerHiddenAttr = bannerText ? "" : " hidden";
      const retryHiddenAttr = showRetryBtn ? "" : " hidden";

      return (
        '<div class="rhythm-stage-shell">' +
          '<div class="rhythm-top-bar">' +
            '<span id="rhythmBpmBadge" class="rhythm-bpm-badge">' + state.bpm + " BPM</span>" +
            '<span id="rhythmFeedbackBadge" class="rhythm-feedback-badge tone-' + escapeAttr(feedbackTone) + '">' + escapeAttr(feedbackText) + "</span>" +
            '<button id="rhythmSettingsBtn" type="button" class="rhythm-settings-btn" aria-label="Rhythm Match Settings" aria-expanded="' + (settingsOpen ? "true" : "false") + '">Settings</button>' +
          "</div>" +
          '<div id="rhythmStatusBanner" class="rhythm-status-banner is-' + escapeAttr(bannerTone) + '" role="status"' + bannerHiddenAttr + ">" +
            '<span id="rhythmStatusText" class="rhythm-status-text">' + escapeAttr(bannerText) + "</span>" +
            '<button id="rhythmRetryBtn" type="button" class="chip rhythm-retry-btn"' + retryHiddenAttr + ">Retry</button>" +
          "</div>" +
          '<div class="rhythm-timer-wrap">' +
            '<progress id="rhythmTimerBar" class="rhythm-timer-bar" max="100" value="' + progressPct + '"></progress>' +
            '<span id="rhythmTimeLeft" class="rhythm-time-left">' + secsLeft + "s</span>" +
          "</div>" +
          '<div id="rhythmSettingsDrawer" class="rhythm-settings-drawer"' + drawerHiddenAttr + ">" +
            '<div class="rhythm-drawer-row">' +
              '<label class="rhythm-drawer-label" for="rhythmDrawerApiKey">Gemini API Key</label>' +
              '<div class="rhythm-key-row">' +
                '<input id="rhythmDrawerApiKey" type="password" class="rhythm-text-input" placeholder="Paste Gemini API key" autocomplete="off" />' +
                '<button id="rhythmDrawerSaveKey" type="button" class="chip rhythm-action-btn">Save</button>' +
                '<button id="rhythmDrawerClearKey" type="button" class="chip rhythm-action-btn">Clear</button>' +
              "</div>" +
              '<p id="rhythmDrawerKeyStatus" class="rhythm-key-status">' +
                (hasKey ? "API key saved locally (Lyria RealTime live music ready)" : "Offline click-track mode (no key saved)") +
              "</p>" +
            "</div>" +
            '<div class="rhythm-drawer-row">' +
              '<label class="rhythm-drawer-label" for="rhythmDrawerSensitivity">Mic Sensitivity: <span id="rhythmDrawerSensVal">' + sensPct + "%</span></label>" +
              '<input id="rhythmDrawerSensitivity" type="range" class="rhythm-range-input" min="0.2" max="1.0" step="0.05" value="' + sens + '" />' +
            "</div>" +
          "</div>" +
          '<div class="rhythm-visual-stage">' +
            '<svg id="rhythmStageSvg" class="rhythm-stage-svg" viewBox="0 0 300 220" role="img" aria-label="Swinging rhythm metronome">' +
              '<polygon class="rhythm-metronome-body" points="105,30 195,30 228,196 72,196" />' +
              '<rect class="rhythm-metronome-face" x="118" y="46" width="64" height="128" rx="10" />' +
              '<line class="rhythm-metronome-centerline" x1="150" y1="54" x2="150" y2="174" />' +
              '<g id="rhythmPendulum" class="rhythm-pendulum" transform="rotate(' + angle + ' 150 175)">' +
                '<line class="rhythm-pendulum-arm" x1="150" y1="175" x2="150" y2="40" />' +
                '<polygon class="rhythm-pendulum-weight" points="136,78 164,78 158,104 142,104" />' +
                '<circle class="rhythm-pendulum-bob" cx="150" cy="40" r="10" />' +
              "</g>" +
              '<circle class="rhythm-metronome-pivot" cx="150" cy="175" r="10" />' +
              '<rect class="rhythm-metronome-base" x="62" y="190" width="176" height="18" rx="9" />' +
            "</svg>" +
            '<div class="rhythm-critter-wrap">' +
              '<img id="rhythmCritterImg" class="rhythm-critter-img' + (isCritterBopped ? " is-bopped" : "") + '" src="' + escapeAttr(critterSrc) + '" alt="Rhythm Match bunny mascot" />' +
            "</div>" +
          "</div>" +
          '<div class="rhythm-beat-dots" aria-label="Beat count 1 to 4">' +
            beatDotsHtml +
          "</div>" +
        "</div>"
      );
    }

    function wireDrawerEvents() {
      if (!boardEl || typeof boardEl.querySelector !== "function") return;
      const settingsBtn = boardEl.querySelector("#rhythmSettingsBtn");
      const drawer = boardEl.querySelector("#rhythmSettingsDrawer");
      const keyInput = boardEl.querySelector("#rhythmDrawerApiKey");
      const saveBtn = boardEl.querySelector("#rhythmDrawerSaveKey");
      const clearBtn = boardEl.querySelector("#rhythmDrawerClearKey");
      const keyStatus = boardEl.querySelector("#rhythmDrawerKeyStatus");
      const sensInput = boardEl.querySelector("#rhythmDrawerSensitivity");
      const sensVal = boardEl.querySelector("#rhythmDrawerSensVal");
      const retryBtn = boardEl.querySelector("#rhythmRetryBtn");

      if (retryBtn) {
        retryBtn.addEventListener("click", function () {
          startRound(nowFn());
        });
      }
      if (settingsBtn && drawer) {
        settingsBtn.addEventListener("click", function () {
          settingsOpen = !settingsOpen;
          drawer.hidden = !settingsOpen;
          settingsBtn.setAttribute("aria-expanded", settingsOpen ? "true" : "false");
        });
      }
      if (saveBtn && keyInput && apiKeyStoreMod) {
        saveBtn.addEventListener("click", function () {
          const saved = apiKeyStoreMod.setApiKey(keyInput.value);
          keyInput.value = "";
          if (keyStatus) {
            keyStatus.textContent = saved
              ? "API key saved locally (Lyria RealTime live music ready)"
              : "Offline click-track mode (no key saved)";
          }
        });
      }
      if (clearBtn && apiKeyStoreMod) {
        clearBtn.addEventListener("click", function () {
          apiKeyStoreMod.clearApiKey();
          if (keyInput) keyInput.value = "";
          if (keyStatus) {
            keyStatus.textContent = "Offline click-track mode (no key saved)";
          }
        });
      }
      if (sensInput && apiKeyStoreMod) {
        sensInput.addEventListener("input", function () {
          const clamped = apiKeyStoreMod.setMicSensitivity(parseFloat(sensInput.value));
          if (sensVal) sensVal.textContent = Math.round(clamped * 100) + "%";
          if (micListener && typeof micListener.setSensitivity === "function") {
            micListener.setSensitivity(clamped);
          }
        });
      }
    }

    function renderBoard() {
      if (!boardEl || !engine) return;
      const state = engine.getState();
      renderStars(state.stars, 5);

      const canPatchDom =
        typeof boardEl.querySelector === "function" &&
        Boolean(boardEl.querySelector("#rhythmStageSvg"));

      if (!canPatchDom) {
        boardEl.innerHTML = buildBoardHtml(state);
        wireDrawerEvents();
        return;
      }

      const phase = engine.getBeatPhase(state.elapsedMs);
      const angle = Math.round(phase.pendulumAngleDeg * 10) / 10;
      const pendulum = boardEl.querySelector("#rhythmPendulum");
      if (pendulum && typeof pendulum.setAttribute === "function") {
        pendulum.setAttribute("transform", "rotate(" + angle + " 150 175)");
      }

      const dots = typeof boardEl.querySelectorAll === "function"
        ? boardEl.querySelectorAll(".rhythm-beat-dot")
        : [];
      for (let i = 0; i < dots.length; i++) {
        const dot = dots[i];
        const beatAttr = Number(dot.getAttribute ? dot.getAttribute("data-beat") : i + 1);
        const isActive = beatAttr === phase.beatInBar;
        if (dot.classList) {
          dot.classList.toggle("is-active", isActive);
        } else {
          dot.className = "rhythm-beat-dot" + (isActive ? " is-active" : "");
        }
      }

      const critterImg = boardEl.querySelector("#rhythmCritterImg");
      if (critterImg) {
        const nextSrc = getCritterUrl(isCritterBopped ? "bopped" : "normal");
        if (critterImg.getAttribute && critterImg.getAttribute("src") !== nextSrc) {
          critterImg.setAttribute("src", nextSrc);
        }
        if (critterImg.classList) {
          critterImg.classList.toggle("is-bopped", isCritterBopped);
        }
      }

      const timerBar = boardEl.querySelector("#rhythmTimerBar");
      if (timerBar) {
        const pct = state.durationMs > 0
          ? Math.min(100, Math.round((state.elapsedMs / state.durationMs) * 100))
          : 0;
        timerBar.value = pct;
        if (typeof timerBar.setAttribute === "function") {
          timerBar.setAttribute("value", String(pct));
        }
      }

      const timeLeft = boardEl.querySelector("#rhythmTimeLeft");
      if (timeLeft) {
        timeLeft.textContent = Math.max(0, Math.ceil((state.durationMs - state.elapsedMs) / 1000)) + "s";
      }

      const bpmBadge = boardEl.querySelector("#rhythmBpmBadge");
      if (bpmBadge) {
        bpmBadge.textContent = state.bpm + " BPM";
      }

      const fbBadge = boardEl.querySelector("#rhythmFeedbackBadge");
      if (fbBadge) {
        fbBadge.textContent = feedbackText;
        fbBadge.className = "rhythm-feedback-badge tone-" + feedbackTone;
      }

      const statusBanner = boardEl.querySelector("#rhythmStatusBanner");
      const statusTextEl = boardEl.querySelector("#rhythmStatusText");
      const retryBtn = boardEl.querySelector("#rhythmRetryBtn");
      if (statusBanner) {
        statusBanner.hidden = !bannerText;
        statusBanner.className = "rhythm-status-banner is-" + bannerTone;
      }
      if (statusTextEl) {
        statusTextEl.textContent = bannerText;
      }
      if (retryBtn) {
        retryBtn.hidden = !showRetryBtn;
      }
    }

    function handleClap(clapTimeMs) {
      if (!engine) return null;
      const state = engine.getState();
      if (state.status !== "playing") return null;
      const elapsed = Number.isFinite(clapTimeMs)
        ? Math.max(0, clapTimeMs - roundStartMs)
        : state.elapsedMs;
      const res = engine.registerClap(elapsed);
      if (!res.accepted) return res;

      if (res.grade === "great") {
        feedbackText = "Great!";
        feedbackTone = "great";
      } else if (res.grade === "good") {
        feedbackText = "Nice!";
        feedbackTone = "good";
      } else {
        feedbackText = "Clap!";
        feedbackTone = "neutral";
      }

      isCritterBopped = res.grade === "great" || res.grade === "good";
      if (bopTimer !== null) {
        clearTimeoutFn(bopTimer);
        bopTimer = null;
      }
      if (isCritterBopped) {
        bopTimer = setTimeoutFn(function () {
          isCritterBopped = false;
          bopTimer = null;
          renderBoard();
        }, BOP_FLASH_MS);
      }
      renderBoard();
      return res;
    }

    function handleTick(nowMs) {
      if (!engine) return null;
      const currentMs = Number.isFinite(nowMs) ? nowMs : nowFn();
      const elapsedMs = Math.max(0, currentMs - roundStartMs);
      const tickRes = engine.tick(elapsedMs);
      const state = engine.getState();
      pumpClickTrack(state);
      renderBoard();

      if (tickRes.completed && !winNotified) {
        winNotified = true;
        stopTimersAndMic();
        onRoundWin(Math.max(1, state.stars), 5, "round_win", {
          headline: "Great Rhythm!",
          detail: state.hits + " on-beat claps at " + state.bpm + " BPM (Best streak: " + state.bestStreak + ")",
        });
      }
      return tickRes;
    }

    function animationLoop() {
      if (!engine) return;
      const state = engine.getState();
      if (state.status !== "playing") return;
      handleTick(nowFn());
      if (engine && engine.getState().status === "playing" && rafFn) {
        rafId = rafFn(animationLoop);
      }
    }

    function startMicDetector() {
      if (micRhythmMod && typeof micRhythmMod.createMicRhythmListener === "function") {
        const sens = apiKeyStoreMod ? apiKeyStoreMod.getMicSensitivity() : 0.6;
        micListener = micRhythmMod.createMicRhythmListener({
          sensitivity: sens,
          onClap: function () {
            handleClap(nowFn());
          },
          onError: function () {
            // Gracefully stay in visual/audio mode with zero uncaught errors.
          },
        });
        const sharedCtx = ensureAudioContext();
        Promise.resolve(micListener.start(sharedCtx ? { audioCtx: sharedCtx } : undefined)).catch(function () {});
      }
    }

    function startRound(startTimeMs) {
      stopTimersAndMic();
      if (!engine) {
        createEngineForSession([], lastSessionCfg || { tier: 1 });
      }
      winNotified = false;
      isCritterBopped = false;
      settingsOpen = false;
      roundStartMs = Number.isFinite(startTimeMs) ? startTimeMs : nowFn();

      const apiKey = apiKeyStoreMod ? apiKeyStoreMod.getApiKey() : "";
      const hasKey = apiKeyStoreMod ? apiKeyStoreMod.hasApiKey() : Boolean(apiKey);

      if (hasKey && lyriaRealtimeMod && typeof lyriaRealtimeMod.createLyriaSession === "function") {
        if (!isOnlineFn()) {
          audioMode = "lyria";
          engine.setStatus("idle");
          feedbackText = "Offline";
          feedbackTone = "neutral";
          bannerText = "Could not connect to Lyria RealTime — check internet or API key";
          bannerTone = "error";
          showRetryBtn = true;
          if (boardEl) {
            boardEl.innerHTML = buildBoardHtml(engine.getState());
            wireDrawerEvents();
          }
          renderStars(0, 5);
          return engine.getState();
        }

        audioMode = "lyria";
        engine.setStatus("buffering");
        feedbackText = "Tuning up...";
        feedbackTone = "neutral";
        bannerText = "Tuning up the band...";
        bannerTone = "buffering";
        showRetryBtn = false;

        const ctx = ensureAudioContext();
        if (ctx && ctx.state === "suspended" && typeof ctx.resume === "function") {
          try {
            Promise.resolve(ctx.resume()).catch(function () {});
          } catch (_err) {}
        }

        if (boardEl) {
          boardEl.innerHTML = buildBoardHtml(engine.getState());
          wireDrawerEvents();
        }
        renderStars(0, 5);

        const st = engine.getState();
        lyriaSession = lyriaRealtimeMod.createLyriaSession({
          apiKey: apiKey,
          bpm: st.bpm,
          durationSec: Math.round(st.durationMs / 1000),
          audioCtx: ctx,
          WebSocketCtor: cfg.WebSocketCtor,
          setTimeoutFn: setTimeoutFn,
          clearTimeoutFn: clearTimeoutFn,
          onBeatLock: function (info) {
            if (!engine) return;
            engine.setPhaseOffsetMs(info && Number.isFinite(info.phaseOffsetMs) ? info.phaseOffsetMs : 0);
            roundStartMs = nowFn();
            engine.start();
            feedbackText = "Clap!";
            feedbackTone = "neutral";
            bannerText = "";
            bannerTone = "info";
            showRetryBtn = false;
            renderBoard();
            startMicDetector();
            if (rafFn) {
              rafId = rafFn(animationLoop);
            }
          },
          onError: function (msg) {
            if (micListener && typeof micListener.stop === "function") {
              micListener.stop();
              micListener = null;
            }
            if (engine) {
              engine.setStatus("idle");
            }
            feedbackText = "Offline";
            feedbackTone = "neutral";
            bannerText = msg || "Could not connect to Lyria RealTime — check internet or API key";
            bannerTone = "error";
            showRetryBtn = true;
            if (boardEl && engine) {
              boardEl.innerHTML = buildBoardHtml(engine.getState());
              wireDrawerEvents();
            }
          },
          onComplete: function () {
            if (engine && !winNotified) {
              handleTick(roundStartMs + engine.getState().durationMs);
            }
          },
        });
        lyriaSession.start();
        return engine.getState();
      }

      // Default 100% offline click-track mode (zero WebSocket / external network calls)
      audioMode = "click-track";
      feedbackText = "Clap!";
      feedbackTone = "neutral";
      bannerText = "Add your Gemini API Key in Settings to stream live Lyria music";
      bannerTone = "info";
      showRetryBtn = false;
      engine.start();

      if (boardEl) {
        boardEl.innerHTML = buildBoardHtml(engine.getState());
        wireDrawerEvents();
      }
      renderStars(0, 5);
      pumpClickTrack(engine.getState());
      startMicDetector();

      if (rafFn) {
        rafId = rafFn(animationLoop);
      }
      return engine.getState();
    }

    function mount(containerEl, sessionCfg) {
      if (containerEl) {
        boardEl = containerEl;
      }
      if (sessionCfg || !engine) {
        createEngineForSession([], sessionCfg || lastSessionCfg || { tier: 1 });
      }
      if (boardEl && engine) {
        boardEl.innerHTML = buildBoardHtml(engine.getState());
        wireDrawerEvents();
      }
      return engine ? engine.getState() : null;
    }

    function advanceRound() {
      stopTimersAndMic();
      const prevCfg = lastSessionCfg || { tier: 1 };
      const prevOpts = prevCfg.rhythmOptions || {};
      const nextSeed = (Number(prevOpts.seed) || 1337) + 17;
      createEngineForSession([], Object.assign({}, prevCfg, {
        rhythmOptions: Object.assign({}, prevOpts, { seed: nextSeed, bpm: undefined }),
      }));
    }

    function reset() {
      stopTimersAndMic();
      winNotified = false;
      isCritterBopped = false;
      settingsOpen = false;
      audioMode = "click-track";
      feedbackText = "Clap!";
      feedbackTone = "neutral";
      bannerText = "";
      bannerTone = "info";
      showRetryBtn = false;
    }

    function unmount() {
      reset();
      engine = null;
      if (boardEl) {
        boardEl.innerHTML = "";
      }
    }

    function onVoiceResult() {
      return { handled: false };
    }

    function getActiveGrammar() {
      return [];
    }

    return {
      id: GAME_ID,
      createEngineForSession: createEngineForSession,
      getEngine: getEngine,
      getState: getState,
      mount: mount,
      startRound: startRound,
      renderBoard: renderBoard,
      handleTick: handleTick,
      handleClap: handleClap,
      advanceRound: advanceRound,
      reset: reset,
      unmount: unmount,
      onVoiceResult: onVoiceResult,
      getActiveGrammar: getActiveGrammar,
    };
  }

  function renderRhythmSetupOptions(isSelected, doc) {
    const d = doc || (typeof document !== "undefined" ? document : null);
    if (!d) return;
    const card = d.getElementById("rhythmSetupCard");
    if (!card) return;
    card.hidden = !isSelected;
    if (!isSelected) return;
    const apiKeyStore = root && root.Apps4KidsApiKeyStore;
    const keyStatus = d.getElementById("rhythmKeyStatus");
    if (keyStatus && apiKeyStore) {
      keyStatus.textContent = apiKeyStore.hasApiKey()
        ? "API key saved locally (Lyria RealTime live music ready)"
        : "Offline click-track mode (no key saved)";
    }
    const sensInput = d.getElementById("rhythmSensitivityInput");
    const sensValue = d.getElementById("rhythmSensitivityValue");
    if (sensInput && apiKeyStore) {
      const sens = apiKeyStore.getMicSensitivity();
      sensInput.value = String(sens);
      if (sensValue) {
        sensValue.textContent = Math.round(sens * 100) + "%";
      }
    }
  }

  function initRhythmSetupUI(doc) {
    const d = doc || (typeof document !== "undefined" ? document : null);
    const apiKeyStore = root && root.Apps4KidsApiKeyStore;
    if (!d || !apiKeyStore) return;
    const saveBtn = d.getElementById("rhythmSaveKeyBtn");
    const clearBtn = d.getElementById("rhythmClearKeyBtn");
    const keyInput = d.getElementById("rhythmApiKeyInput");
    const sensInput = d.getElementById("rhythmSensitivityInput");
    const sensValue = d.getElementById("rhythmSensitivityValue");
    if (saveBtn && keyInput) {
      saveBtn.addEventListener("click", function () {
        apiKeyStore.setApiKey(keyInput.value);
        keyInput.value = "";
        renderRhythmSetupOptions(true, d);
      });
    }
    if (clearBtn) {
      clearBtn.addEventListener("click", function () {
        apiKeyStore.clearApiKey();
        if (keyInput) keyInput.value = "";
        renderRhythmSetupOptions(true, d);
      });
    }
    if (sensInput) {
      sensInput.addEventListener("input", function () {
        const clamped = apiKeyStore.setMicSensitivity(parseFloat(sensInput.value));
        if (sensValue) {
          sensValue.textContent = Math.round(clamped * 100) + "%";
        }
      });
    }
  }

  const plugin = {
    id: GAME_ID,
    boardId: "rhythmBoard",
    inputMode: "mic_rhythm",
    captureFrameSize: 4096,
    focusedGrammarOnSkipCalib: false,
    supportsPartialResults: false,
    tickIntervalMs: 250,
    initSetupUI: initRhythmSetupUI,
    renderSetupOptions: renderRhythmSetupOptions,
    createController: function (hostContext) {
      return createController({
        engineMod: root && root.Apps4KidsRhythmEngine,
        apiKeyStoreMod: root && root.Apps4KidsApiKeyStore,
        micRhythmMod: root && root.Apps4KidsMicRhythm,
        lyriaRealtimeMod: root && root.Apps4KidsLyriaRealtime,
        crittersMod: hostContext.crittersMod,
        boardEl: hostContext.boardEl,
        getAudioContext: hostContext.getAudioContext,
        renderStars: hostContext.renderStars,
        onRoundWin: hostContext.onRoundWin,
        onStopCommand: hostContext.onStopCommand,
      });
    },
  };

  if (root && root.Apps4KidsGameRegistry && typeof root.Apps4KidsGameRegistry.register === "function") {
    root.Apps4KidsGameRegistry.register(plugin);
  }

  return {
    id: GAME_ID,
    createController: createController,
    plugin: plugin,
  };
});
