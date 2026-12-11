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

  let selectedTempoMode = "surprise";
  let selectedGrooveId = "sunny-marimba";
  let selectedMicDeviceId = "";
  let availableMicDevices = [];
  let previewSequencer = null;
  let previewPlaying = false;
  let previewLocalAudioCtx = null;
  let previewDoc = null;
  let previewSessionToken = 0;
  const wiredPreviewButtons = typeof WeakSet === "function" ? new WeakSet() : null;

  function escapeAttr(val) {
    return String(val == null ? "" : val)
      .replace(/&/g, "&amp;")
      .replace(/"/g, "&quot;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;");
  }

  function resolveTierInfo(bpm, sequencerMod) {
    if (sequencerMod && typeof sequencerMod.getTempoTierForBpm === "function") {
      return sequencerMod.getTempoTierForBpm(bpm);
    }
    if (bpm <= 82) return { id: "slow", label: "Slow", critter: "Turtle", bpm: 75 };
    if (bpm >= 102) return { id: "fast", label: "Fast", critter: "Fox", bpm: 110 };
    return { id: "steady", label: "Steady", critter: "Bunny", bpm: 90 };
  }

  function getAvailableGrooves(sequencerMod) {
    if (sequencerMod && typeof sequencerMod.listGrooves === "function") {
      return sequencerMod.listGrooves();
    }
    return [{ id: "sunny-marimba", name: "Sunny Marimba", defaultBpm: 90, stepsPerBar: 8 }];
  }

  function findGrooveMeta(grooveId, sequencerMod) {
    const grooves = getAvailableGrooves(sequencerMod);
    for (let i = 0; i < grooves.length; i++) {
      if (grooves[i].id === grooveId) return grooves[i];
    }
    return grooves[0];
  }

  function syncPreviewButtonUi(doc) {
    const d = doc || previewDoc || (typeof document !== "undefined" ? document : null);
    if (!d || typeof d.getElementById !== "function") return;
    const btn = d.getElementById("rhythmPreviewBtn");
    const statusEl = d.getElementById("rhythmPreviewStatus");
    if (btn) {
      btn.textContent = previewPlaying ? "Stop Preview" : "Preview Groove";
      if (typeof btn.setAttribute === "function") {
        btn.setAttribute("aria-pressed", previewPlaying ? "true" : "false");
      }
      if (btn.classList && typeof btn.classList.toggle === "function") {
        btn.classList.toggle("is-playing", previewPlaying);
      }
    }
    if (statusEl) {
      if (previewPlaying) {
        const meta = findGrooveMeta(selectedGrooveId, root && root.Apps4KidsRhythmSequencer);
        statusEl.textContent = "Playing " + meta.name + " (mic off)";
      } else {
        statusEl.textContent = "Mic off · tap to test audio";
      }
    }
  }

  function stopPreviewGroove(doc) {
    previewSessionToken += 1;
    previewPlaying = false;
    if (previewSequencer && typeof previewSequencer.stop === "function") {
      try {
        previewSequencer.stop();
      } catch (_err) {}
    }
    previewSequencer = null;
    if (previewLocalAudioCtx) {
      try {
        if (typeof previewLocalAudioCtx.close === "function") {
          previewLocalAudioCtx.close();
        }
      } catch (_err) {}
      previewLocalAudioCtx = null;
    }
    syncPreviewButtonUi(doc || previewDoc);
  }

  function startPreviewGroove(opts) {
    const cfg = opts || {};
    const d = cfg.doc || previewDoc || (typeof document !== "undefined" ? document : null);
    if (d) previewDoc = d;
    const seqMod = cfg.sequencerMod || (root && root.Apps4KidsRhythmSequencer);
    if (!seqMod || typeof seqMod.createSequencer !== "function") {
      stopPreviewGroove(d);
      return false;
    }
    if (typeof cfg.grooveId === "string" && cfg.grooveId) {
      selectedGrooveId = cfg.grooveId;
    }

    previewSessionToken += 1;
    const myPreviewToken = previewSessionToken;

    if (previewSequencer && typeof previewSequencer.stop === "function") {
      try {
        previewSequencer.stop();
      } catch (_err) {}
      previewSequencer = null;
    }

    let ctx = cfg.audioCtx || previewLocalAudioCtx || null;
    if (!ctx) {
      const AudioCtxCtor = root && (root.AudioContext || root.webkitAudioContext);
      if (AudioCtxCtor) {
        try {
          previewLocalAudioCtx = new AudioCtxCtor();
          ctx = previewLocalAudioCtx;
        } catch (_err) {
          ctx = null;
        }
      }
    }
    if (!ctx) {
      stopPreviewGroove(d);
      return false;
    }
    if (ctx.state === "suspended" && typeof ctx.resume === "function") {
      try {
        const p = ctx.resume();
        if (p && typeof p.catch === "function") p.catch(function () {});
      } catch (_err) {}
    }

    const grooveMeta = findGrooveMeta(selectedGrooveId, seqMod);
    const dest = cfg.destination || ctx.destination || null;

    function launchPreviewWithBank(loadedBank) {
      if (!previewPlaying || myPreviewToken !== previewSessionToken) return false;
      const seqInstance = seqMod.createSequencer(loadedBank ? { sampleBank: loadedBank } : {});
      previewSequencer = seqInstance;
      if (loadedBank && typeof seqInstance.setSampleBank === "function") {
        seqInstance.setSampleBank(loadedBank);
      }
      const ok = seqInstance.start({
        audioCtx: ctx,
        destination: dest,
        grooveId: selectedGrooveId,
        bpm: grooveMeta.defaultBpm || 90,
        tempoMode: "steady",
      });
      previewPlaying = Boolean(ok);
      syncPreviewButtonUi(d);
      return previewPlaying;
    }

    previewPlaying = true;
    syncPreviewButtonUi(d);

    if (typeof seqMod.loadSampleBank === "function") {
      try {
        const loadPromise = seqMod.loadSampleBank(ctx);
        if (loadPromise && typeof loadPromise.then === "function") {
          loadPromise
            .then(function (res) {
              launchPreviewWithBank(res && res.sampleBank ? res.sampleBank : null);
            })
            .catch(function () {
              launchPreviewWithBank(null);
            });
          return true;
        }
        return launchPreviewWithBank(loadPromise && loadPromise.sampleBank ? loadPromise.sampleBank : null);
      } catch (_err) {
        return launchPreviewWithBank(null);
      }
    }

    return launchPreviewWithBank(null);
  }

  function isPreviewPlaying() {
    return previewPlaying;
  }

  function createController(deps) {
    const cfg = deps || {};
    const engineMod = cfg.engineMod || (root && root.Apps4KidsRhythmEngine);
    const sequencerMod = cfg.sequencerMod || (root && root.Apps4KidsRhythmSequencer);
    const apiKeyStoreMod = cfg.apiKeyStoreMod || (root && root.Apps4KidsApiKeyStore);
    const micRhythmMod = cfg.micRhythmMod || (root && root.Apps4KidsMicRhythm);
    const crittersMod = cfg.crittersMod || (root && root.Apps4KidsCritters);
    const renderStars = typeof cfg.renderStars === "function" ? cfg.renderStars : function () {};
    const onRoundWin = typeof cfg.onRoundWin === "function" ? cfg.onRoundWin : function () {};
    const getAudioContext = typeof cfg.getAudioContext === "function" ? cfg.getAudioContext : function () { return null; };
    const getAudioDestination = typeof cfg.getAudioDestination === "function" ? cfg.getAudioDestination : function () { return null; };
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
    let sequencer = null;
    let lastSessionCfg = null;
    let roundStartMs = 0;
    let rafId = null;
    let micListener = null;
    let bopTimer = null;
    let isCritterBopped = false;
    let isBeatOneActive = true;
    let activeBeatInBar = 1;
    let activeTempoMode = selectedTempoMode;
    let activeGrooveId = selectedGrooveId;
    let feedbackText = "Clap!";
    let feedbackTone = "neutral";
    let settingsOpen = false;
    let winNotified = false;
    let localAudioCtx = null;
    let bannerText = "";
    let bannerTone = "info";
    let roundSessionToken = 0;
    let metronomeEnabled = false;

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

    function createEngineForSession(_items, sessionCfg) {
      stopPreviewGroove();
      lastSessionCfg = sessionCfg || {};
      const opts = lastSessionCfg.rhythmOptions || {};
      activeTempoMode = opts.tempoMode === "steady" || opts.tempoMode === "surprise"
        ? opts.tempoMode
        : selectedTempoMode;
      activeGrooveId = typeof opts.grooveId === "string" && opts.grooveId
        ? opts.grooveId
        : selectedGrooveId;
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
      roundSessionToken += 1;
      if (rafId !== null && cancelRafFn) {
        cancelRafFn(rafId);
      }
      rafId = null;
      if (bopTimer !== null) {
        clearTimeoutFn(bopTimer);
        bopTimer = null;
      }
      if (sequencer && typeof sequencer.stop === "function") {
        sequencer.stop();
      }
      sequencer = null;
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
    }

    function buildBoardHtml(state) {
      const phase = engine ? engine.getBeatPhase(state.elapsedMs) : { beatInBar: 1, pendulumAngleDeg: 0 };
      const shownBeat = sequencer ? activeBeatInBar : phase.beatInBar;
      const beatOneNow = sequencer ? isBeatOneActive : shownBeat === 1;
      const angle = Math.round(phase.pendulumAngleDeg * 10) / 10;
      const critterSrc = getCritterUrl(isCritterBopped ? "bopped" : "normal");
      const progressPct = state.durationMs > 0
        ? Math.min(100, Math.round((state.elapsedMs / state.durationMs) * 100))
        : 0;
      const secsLeft = Math.max(0, Math.ceil((state.durationMs - state.elapsedMs) / 1000));
      const sens = apiKeyStoreMod ? apiKeyStoreMod.getMicSensitivity() : 0.6;
      const sensPct = Math.round(sens * 100);
      const tierInfo = resolveTierInfo(state.bpm, sequencerMod);
      const grooves = getAvailableGrooves(sequencerMod);

      const beatDotsHtml = [1, 2, 3, 4].map(function (beatNum) {
        const isActive = shownBeat === beatNum;
        const beatOneClass = beatNum === 1 && beatOneNow ? " is-beat-one" : "";
        return (
          '<span class="rhythm-beat-dot' + (isActive ? " is-active" : "") + beatOneClass + '" data-beat="' + beatNum + '">' +
          beatNum +
          "</span>"
        );
      }).join("");

      const grooveButtonsHtml = grooves.map(function (g) {
        const isSelected = g.id === activeGrooveId;
        const selectedClass = isSelected ? " selected" : "";
        return (
          '<button type="button" class="chip rhythm-groove-btn' + selectedClass + '" data-groove-id="' + escapeAttr(g.id) + '" aria-pressed="' + (isSelected ? "true" : "false") + '">' +
          escapeAttr(g.name) +
          "</button>"
        );
      }).join("");

      const micOptionsHtml =
        '<option value=""' + (selectedMicDeviceId === "" ? " selected" : "") + ">Auto (Prefer Built-in / USB)</option>" +
        availableMicDevices.map(function (dev) {
          const isChosen = dev.deviceId === selectedMicDeviceId;
          const btSuffix = dev.isBluetooth ? " (Bluetooth)" : "";
          return (
            '<option value="' + escapeAttr(dev.deviceId) + '"' + (isChosen ? " selected" : "") + ">" +
            escapeAttr(dev.label + btSuffix) +
            "</option>"
          );
        }).join("");

      const critterClasses =
        "rhythm-critter-img" +
        (isCritterBopped ? " is-bopped" : "") +
        (beatOneNow ? " is-hop" : "");
      const clapCueClasses = "rhythm-clap-cue" + (beatOneNow ? " is-active is-clap-cue" : "");
      const drawerHiddenAttr = settingsOpen ? "" : " hidden";
      const bannerHiddenAttr = bannerText ? "" : " hidden";

      return (
        '<div class="rhythm-stage-shell">' +
          '<div class="rhythm-top-bar">' +
            '<span id="rhythmBpmBadge" class="rhythm-bpm-badge tier-' + escapeAttr(tierInfo.id) + '" data-tempo-tier="' + escapeAttr(tierInfo.id) + '">' +
              escapeAttr(tierInfo.label) + " &middot; " + state.bpm + " BPM" +
            "</span>" +
            '<span id="rhythmFeedbackBadge" class="rhythm-feedback-badge tone-' + escapeAttr(feedbackTone) + '">' + escapeAttr(feedbackText) + "</span>" +
            '<button id="rhythmSettingsBtn" type="button" class="rhythm-settings-btn" aria-label="Rhythm Match Settings" aria-expanded="' + (settingsOpen ? "true" : "false") + '">Settings</button>' +
          "</div>" +
          '<div id="rhythmStatusBanner" class="rhythm-status-banner is-' + escapeAttr(bannerTone) + '" role="status"' + bannerHiddenAttr + ">" +
            '<span id="rhythmStatusText" class="rhythm-status-text">' + escapeAttr(bannerText) + "</span>" +
          "</div>" +
          '<div class="rhythm-timer-wrap">' +
            '<progress id="rhythmTimerBar" class="rhythm-timer-bar" max="100" value="' + progressPct + '"></progress>' +
            '<span id="rhythmTimeLeft" class="rhythm-time-left">' + secsLeft + "s</span>" +
          "</div>" +
          '<div id="rhythmSettingsDrawer" class="rhythm-settings-drawer"' + drawerHiddenAttr + ">" +
            '<div class="rhythm-drawer-row">' +
              '<span class="rhythm-drawer-label">Tempo Mode</span>' +
              '<div class="rhythm-mode-row">' +
                '<button type="button" class="chip rhythm-mode-btn' + (activeTempoMode === "surprise" ? " selected" : "") + '" data-tempo-mode="surprise" aria-pressed="' + (activeTempoMode === "surprise" ? "true" : "false") + '">Surprise Speed</button>' +
                '<button type="button" class="chip rhythm-mode-btn' + (activeTempoMode === "steady" ? " selected" : "") + '" data-tempo-mode="steady" aria-pressed="' + (activeTempoMode === "steady" ? "true" : "false") + '">Steady</button>' +
              "</div>" +
            "</div>" +
            '<div class="rhythm-drawer-row">' +
              '<span class="rhythm-drawer-label">Groove</span>' +
              '<div class="rhythm-chip-row">' + grooveButtonsHtml + "</div>" +
            "</div>" +
            '<div class="rhythm-drawer-row">' +
              '<label class="rhythm-drawer-label" for="rhythmDrawerMicSelect">Microphone</label>' +
              '<select id="rhythmDrawerMicSelect" class="rhythm-select-input" aria-label="Rhythm Match Microphone">' +
                micOptionsHtml +
              "</select>" +
            "</div>" +
            '<div class="rhythm-drawer-row">' +
              '<span class="rhythm-drawer-label">Extra Sounds</span>' +
              '<button type="button" id="rhythmDrawerMetronomeToggle" class="chip rhythm-metronome-toggle' + (metronomeEnabled ? " selected" : "") + '" aria-pressed="' + (metronomeEnabled ? "true" : "false") + '">' + (metronomeEnabled ? "Metronome Clicks: On" : "Metronome Clicks: Off") + "</button>" +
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
              '<span id="rhythmClapCue" class="' + clapCueClasses + '">' + (beatOneNow ? "CLAP!" : "Beat " + shownBeat) + "</span>" +
              '<img id="rhythmCritterImg" class="' + critterClasses + '" src="' + escapeAttr(critterSrc) + '" alt="Rhythm Match bunny mascot" />' +
            "</div>" +
          "</div>" +
          '<div class="rhythm-beat-dots" aria-label="Beat count 1 to 4">' +
            beatDotsHtml +
          "</div>" +
        "</div>"
      );
    }

    function syncDrawerMicSelect() {
      if (!boardEl || typeof boardEl.querySelector !== "function") return;
      const micSelect = boardEl.querySelector("#rhythmDrawerMicSelect");
      if (!micSelect) return;
      micSelect.innerHTML =
        '<option value=""' + (selectedMicDeviceId === "" ? " selected" : "") + ">Auto (Prefer Built-in / USB)</option>" +
        availableMicDevices.map(function (dev) {
          const isChosen = dev.deviceId === selectedMicDeviceId;
          const btSuffix = dev.isBluetooth ? " (Bluetooth)" : "";
          return (
            '<option value="' + escapeAttr(dev.deviceId) + '"' + (isChosen ? " selected" : "") + ">" +
            escapeAttr(dev.label + btSuffix) +
            "</option>"
          );
        }).join("");
      micSelect.value = selectedMicDeviceId;
    }

    function refreshMicDevices() {
      if (!micRhythmMod || typeof micRhythmMod.listAudioInputDevices !== "function") return;
      try {
        const listPromise = micRhythmMod.listAudioInputDevices();
        if (listPromise && typeof listPromise.then === "function") {
          listPromise
            .then(function (list) {
              if (Array.isArray(list)) {
                availableMicDevices = list;
                syncDrawerMicSelect();
              }
            })
            .catch(function () {});
        }
      } catch (_err) {}
    }

    function wireDrawerEvents() {
      if (!boardEl || typeof boardEl.querySelector !== "function") return;
      const settingsBtn = boardEl.querySelector("#rhythmSettingsBtn");
      const drawer = boardEl.querySelector("#rhythmSettingsDrawer");
      const sensInput = boardEl.querySelector("#rhythmDrawerSensitivity");
      const sensVal = boardEl.querySelector("#rhythmDrawerSensVal");
      const micSelect = boardEl.querySelector("#rhythmDrawerMicSelect");
      const metronomeToggle = boardEl.querySelector("#rhythmDrawerMetronomeToggle");

      if (settingsBtn && drawer) {
        settingsBtn.addEventListener("click", function () {
          settingsOpen = !settingsOpen;
          drawer.hidden = !settingsOpen;
          settingsBtn.setAttribute("aria-expanded", settingsOpen ? "true" : "false");
          if (settingsOpen) {
            refreshMicDevices();
          }
        });
      }
      if (micSelect) {
        micSelect.addEventListener("change", function () {
          selectedMicDeviceId = typeof micSelect.value === "string" ? micSelect.value : "";
          if (micListener && typeof micListener.stop === "function") {
            micListener.stop();
            micListener = null;
          }
          if (engine && engine.getState().status === "playing") {
            startMicDetector();
          }
        });
      }
      if (typeof boardEl.querySelectorAll === "function") {
        const modeBtns = boardEl.querySelectorAll(".rhythm-mode-btn");
        for (let i = 0; i < modeBtns.length; i++) {
          modeBtns[i].addEventListener("click", function () {
            const nextMode = this.getAttribute("data-tempo-mode");
            if (nextMode === "steady" || nextMode === "surprise") {
              activeTempoMode = nextMode;
              selectedTempoMode = nextMode;
              startRound(nowFn());
            }
          });
        }
        const grooveBtns = boardEl.querySelectorAll(".rhythm-groove-btn");
        for (let i = 0; i < grooveBtns.length; i++) {
          grooveBtns[i].addEventListener("click", function () {
            const nextGroove = this.getAttribute("data-groove-id");
            if (nextGroove) {
              activeGrooveId = nextGroove;
              selectedGrooveId = nextGroove;
              startRound(nowFn());
            }
          });
        }
      }
      if (metronomeToggle) {
        metronomeToggle.addEventListener("click", function () {
          metronomeEnabled = !metronomeEnabled;
          metronomeToggle.setAttribute("aria-pressed", metronomeEnabled ? "true" : "false");
          if (metronomeToggle.classList && typeof metronomeToggle.classList.toggle === "function") {
            metronomeToggle.classList.toggle("selected", metronomeEnabled);
          }
          metronomeToggle.textContent = metronomeEnabled ? "Metronome Clicks: On" : "Metronome Clicks: Off";
          if (sequencer && typeof sequencer.setMetronomeEnabled === "function") {
            sequencer.setMetronomeEnabled(metronomeEnabled);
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
      const shownBeat = sequencer ? activeBeatInBar : phase.beatInBar;
      const beatOneNow = sequencer ? isBeatOneActive : shownBeat === 1;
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
        const isActive = beatAttr === shownBeat;
        const isBeatOne = beatAttr === 1 && beatOneNow;
        if (dot.classList) {
          dot.classList.toggle("is-active", isActive);
          dot.classList.toggle("is-beat-one", isBeatOne);
        } else {
          dot.className = "rhythm-beat-dot" + (isActive ? " is-active" : "") + (isBeatOne ? " is-beat-one" : "");
        }
      }

      const clapCue = boardEl.querySelector("#rhythmClapCue");
      if (clapCue) {
        clapCue.textContent = beatOneNow ? "CLAP!" : "Beat " + shownBeat;
        clapCue.className = "rhythm-clap-cue" + (beatOneNow ? " is-active is-clap-cue" : "");
      }

      const critterImg = boardEl.querySelector("#rhythmCritterImg");
      if (critterImg) {
        const nextSrc = getCritterUrl(isCritterBopped ? "bopped" : "normal");
        if (critterImg.getAttribute && critterImg.getAttribute("src") !== nextSrc) {
          critterImg.setAttribute("src", nextSrc);
        }
        if (critterImg.classList) {
          critterImg.classList.toggle("is-bopped", isCritterBopped);
          critterImg.classList.toggle("is-hop", beatOneNow);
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
        const tierInfo = resolveTierInfo(state.bpm, sequencerMod);
        bpmBadge.textContent = tierInfo.label + " \u00b7 " + state.bpm + " BPM";
        bpmBadge.className = "rhythm-bpm-badge tier-" + tierInfo.id;
        if (typeof bpmBadge.setAttribute === "function") {
          bpmBadge.setAttribute("data-tempo-tier", tierInfo.id);
        }
      }

      const fbBadge = boardEl.querySelector("#rhythmFeedbackBadge");
      if (fbBadge) {
        fbBadge.textContent = feedbackText;
        fbBadge.className = "rhythm-feedback-badge tone-" + feedbackTone;
      }

      const statusBanner = boardEl.querySelector("#rhythmStatusBanner");
      const statusTextEl = boardEl.querySelector("#rhythmStatusText");
      if (statusBanner) {
        statusBanner.hidden = !bannerText;
        statusBanner.className = "rhythm-status-banner is-" + bannerTone;
      }
      if (statusTextEl) {
        statusTextEl.textContent = bannerText;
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
      if (!sequencer) {
        activeBeatInBar = tickRes.phase.beatInBar;
        isBeatOneActive = tickRes.phase.beatInBar === 1;
      }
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
        const micStartOpts = selectedMicDeviceId
          ? { deviceId: selectedMicDeviceId, preferNonBluetooth: true }
          : { preferNonBluetooth: true };
        Promise.resolve(micListener.start(micStartOpts))
          .then(function () {
            refreshMicDevices();
          })
          .catch(function () {});
      }
    }

    function startRound(startTimeMs) {
      stopPreviewGroove();
      stopTimersAndMic();
      if (!engine) {
        createEngineForSession([], lastSessionCfg || { tier: 1 });
      }
      winNotified = false;
      isCritterBopped = false;
      isBeatOneActive = true;
      activeBeatInBar = 1;
      settingsOpen = false;
      roundStartMs = Number.isFinite(startTimeMs) ? startTimeMs : nowFn();
      feedbackText = "Clap!";
      feedbackTone = "neutral";
      bannerText = activeTempoMode === "surprise"
        ? "Surprise Speed active — listen for tempo changes!"
        : "";
      bannerTone = "info";

      engine.start();

      if (boardEl) {
        boardEl.innerHTML = buildBoardHtml(engine.getState());
        wireDrawerEvents();
      }
      renderStars(0, 5);

      const ctx = ensureAudioContext();
      const dest = getAudioDestination() || (ctx && ctx.destination) || null;
      const myRoundToken = roundSessionToken;
      if (sequencerMod && typeof sequencerMod.createSequencer === "function") {
        const st = engine.getState();

        function launchSequencerWithBank(loadedBank) {
          if (myRoundToken !== roundSessionToken || !engine || engine.getState().status !== "playing") {
            return;
          }
          const activeSeq = sequencerMod.createSequencer(loadedBank ? { sampleBank: loadedBank } : {});
          sequencer = activeSeq;
          if (loadedBank && typeof activeSeq.setSampleBank === "function") {
            activeSeq.setSampleBank(loadedBank);
          }
          activeSeq.start({
            audioCtx: ctx,
            destination: dest,
            grooveId: activeGrooveId,
            bpm: st.bpm,
            tempoMode: activeTempoMode,
            metronomeEnabled: metronomeEnabled,
            onBeat: function (info) {
              if (!engine) return;
              activeBeatInBar = info.beatInBar;
              isBeatOneActive = Boolean(info.isBeatOne);
              renderBoard();
            },
            onTempoChange: function (evt) {
              if (!engine) return;
              const elapsedMs = Math.max(0, nowFn() - roundStartMs);
              if (typeof engine.setBpm === "function") {
                engine.setBpm(evt.toBpm, elapsedMs);
              }
              const arrow = evt.direction === "up" ? "Faster!" : "Slower!";
              bannerText = arrow + " " + evt.label + " (" + evt.toBpm + " BPM)";
              bannerTone = "info";
              renderBoard();
            },
          });
        }

        if (ctx && typeof sequencerMod.loadSampleBank === "function") {
          try {
            const loadPromise = sequencerMod.loadSampleBank(ctx);
            if (loadPromise && typeof loadPromise.then === "function") {
              loadPromise
                .then(function (res) {
                  launchSequencerWithBank(res && res.sampleBank ? res.sampleBank : null);
                })
                .catch(function () {
                  launchSequencerWithBank(null);
                });
            } else {
              launchSequencerWithBank(loadPromise && loadPromise.sampleBank ? loadPromise.sampleBank : null);
            }
          } catch (_err) {
            launchSequencerWithBank(null);
          }
        } else {
          launchSequencerWithBank(null);
        }
      }

      startMicDetector();

      if (rafFn) {
        rafId = rafFn(animationLoop);
      }
      return engine.getState();
    }

    function mount(containerEl, sessionCfg) {
      stopPreviewGroove();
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
      isBeatOneActive = true;
      activeBeatInBar = 1;
      settingsOpen = false;
      feedbackText = "Clap!";
      feedbackTone = "neutral";
      bannerText = "";
      bannerTone = "info";
    }

    function unmount() {
      stopPreviewGroove();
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
    previewDoc = d;
    const card = d.getElementById("rhythmSetupCard");
    if (!card) return;
    card.hidden = !isSelected;
    if (!isSelected) {
      stopPreviewGroove(d);
      return;
    }

    const modeList = d.getElementById("rhythmTempoModeList");
    if (modeList) {
      const modes = [
        { id: "surprise", label: "Surprise Speed" },
        { id: "steady", label: "Steady" },
      ];
      modeList.innerHTML = modes.map(function (m) {
        const isChosen = selectedTempoMode === m.id;
        return (
          '<button type="button" class="chip' + (isChosen ? " selected" : "") + '" data-rhythm-mode="' + m.id + '" aria-pressed="' + (isChosen ? "true" : "false") + '">' +
          m.label +
          "</button>"
        );
      }).join("");
      if (typeof modeList.querySelectorAll === "function") {
        const btns = modeList.querySelectorAll("[data-rhythm-mode]");
        for (let i = 0; i < btns.length; i++) {
          btns[i].addEventListener("click", function () {
            selectedTempoMode = this.getAttribute("data-rhythm-mode") || "surprise";
            renderRhythmSetupOptions(true, d);
          });
        }
      }
    }

    const grooveList = d.getElementById("rhythmGrooveList");
    if (grooveList) {
      const grooves = getAvailableGrooves(root && root.Apps4KidsRhythmSequencer);
      grooveList.innerHTML = grooves.map(function (g) {
        const isChosen = selectedGrooveId === g.id;
        return (
          '<button type="button" class="chip' + (isChosen ? " selected" : "") + '" data-rhythm-groove="' + escapeAttr(g.id) + '" aria-pressed="' + (isChosen ? "true" : "false") + '">' +
          escapeAttr(g.name) +
          "</button>"
        );
      }).join("");
      if (typeof grooveList.querySelectorAll === "function") {
        const btns = grooveList.querySelectorAll("[data-rhythm-groove]");
        for (let i = 0; i < btns.length; i++) {
          btns[i].addEventListener("click", function () {
            selectedGrooveId = this.getAttribute("data-rhythm-groove") || "sunny-marimba";
            if (previewPlaying) {
              startPreviewGroove({ doc: d, grooveId: selectedGrooveId });
            }
            renderRhythmSetupOptions(true, d);
          });
        }
      }
    }

    const apiKeyStore = root && root.Apps4KidsApiKeyStore;
    const sensInput = d.getElementById("rhythmSensitivityInput");
    const sensValue = d.getElementById("rhythmSensitivityValue");
    if (sensInput && apiKeyStore) {
      const sens = apiKeyStore.getMicSensitivity();
      sensInput.value = String(sens);
      if (sensValue) {
        sensValue.textContent = Math.round(sens * 100) + "%";
      }
    }
    syncPreviewButtonUi(d);
  }

  function initRhythmSetupUI(doc) {
    const d = doc || (typeof document !== "undefined" ? document : null);
    const apiKeyStore = root && root.Apps4KidsApiKeyStore;
    if (!d) return;
    previewDoc = d;
    const sensInput = d.getElementById("rhythmSensitivityInput");
    const sensValue = d.getElementById("rhythmSensitivityValue");
    if (sensInput && apiKeyStore) {
      sensInput.addEventListener("input", function () {
        const clamped = apiKeyStore.setMicSensitivity(parseFloat(sensInput.value));
        if (sensValue) {
          sensValue.textContent = Math.round(clamped * 100) + "%";
        }
      });
    }
    const previewBtn = d.getElementById("rhythmPreviewBtn");
    if (previewBtn && (!wiredPreviewButtons || !wiredPreviewButtons.has(previewBtn))) {
      if (wiredPreviewButtons) wiredPreviewButtons.add(previewBtn);
      previewBtn.addEventListener("click", function () {
        if (previewPlaying) {
          stopPreviewGroove(d);
        } else {
          startPreviewGroove({ doc: d });
        }
      });
    }
    syncPreviewButtonUi(d);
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
        sequencerMod: root && root.Apps4KidsRhythmSequencer,
        apiKeyStoreMod: root && root.Apps4KidsApiKeyStore,
        micRhythmMod: root && root.Apps4KidsMicRhythm,
        crittersMod: hostContext.crittersMod,
        boardEl: hostContext.boardEl,
        getAudioContext: hostContext.getAudioContext,
        getAudioDestination: hostContext.getAudioDestination,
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
    startPreviewGroove: startPreviewGroove,
    stopPreviewGroove: stopPreviewGroove,
    isPreviewPlaying: isPreviewPlaying,
    renderRhythmSetupOptions: renderRhythmSetupOptions,
    initRhythmSetupUI: initRhythmSetupUI,
    plugin: plugin,
  };
});
