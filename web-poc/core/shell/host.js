(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory(root);
  } else {
    root.Apps4KidsShellHost = factory(root);
    if (typeof document !== "undefined" && document.getElementById("screenSetup")) {
      root.Apps4KidsShellHost.boot();
    }
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function (root) {
  "use strict";

  const CRITTER_SPRITE_PREFIX = "../assets/visuals/critters/";
  const SFX_VOLUME_STORAGE_KEY = "apps4kids.sfxVolume";

  function createHost(options) {
    const opts = options || {};
    const doc = opts.document || (typeof document !== "undefined" ? document : null);
    const win = opts.window || (typeof window !== "undefined" ? window : null);
    const nav = opts.navigator || (typeof navigator !== "undefined" ? navigator : null);
    const VersionMod = opts.versionMod || (root && root.Apps4KidsVersion) || null;
    const AudioEngineMod = opts.audioEngineMod || (root && root.Apps4KidsAudioEngine) || null;
    const VoiceControllerMod =
      opts.voiceControllerMod || (root && root.Apps4KidsVoiceController) || null;
    const OfflineCacheMod = opts.offlineCacheMod || (root && root.Apps4KidsOfflineCache) || null;
    const Registry = opts.registry || (root && root.Apps4KidsGameRegistry) || null;
    const Launcher = opts.launcher || (root && root.Apps4KidsLauncher) || null;
    const Critters = opts.critters || (root && root.Apps4KidsCritters) || null;
    const VoiceMatcher = opts.voiceMatcher || (root && root.Apps4KidsVoiceMatcher) || null;
    const Cal = opts.calMod || (root && root.Apps4KidsCalibration) || null;
    const Resampler = opts.resamplerMod || (root && root.Apps4KidsResampler) || null;
    const VoskAdapter = opts.voskAdapterMod || (root && root.Apps4KidsVoskAdapter) || null;
    const ApiKeyStore = opts.apiKeyStoreMod || (root && root.Apps4KidsApiKeyStore) || null;
    const fetchFn = opts.fetchFn || (typeof fetch === "function" ? fetch.bind(root) : null);

    const APP_VERSION = (VersionMod && VersionMod.APP_VERSION) || "0.1.0";
    const SW_CACHE_NAME = (VersionMod && VersionMod.SW_CACHE_NAME) || "apps4kids-webpoc-v56";

    function formatVersionBadge(appVersion, cacheName) {
      if (VersionMod && typeof VersionMod.formatVersionBadge === "function") {
        return VersionMod.formatVersionBadge(appVersion, cacheName);
      }
      const match = String(cacheName || "").match(/-(v\d+)$/);
      const swTag = match ? match[1] : String(cacheName || "sw");
      return "v" + appVersion + " \u00b7 SW " + swTag;
    }

    function byId(id) {
      return doc && typeof doc.getElementById === "function" ? doc.getElementById(id) : null;
    }

    const screens = {
      hub: byId("screenHub"),
      miniapps: byId("screenMiniApps"),
      setup: byId("screenSetup"),
      calib: byId("screenCalib"),
      game: byId("screenGame"),
      win: byId("screenWin"),
    };

    const els = {
      swStatus: byId("swStatus"),
      appVersionBadge: byId("appVersionBadge"),
      hubGamesCard: byId("hubGamesCard"),
      hubMiniAppsCard: byId("hubMiniAppsCard"),
      hubGamesCount: byId("hubGamesCount"),
      hubMiniAppsCount: byId("hubMiniAppsCount"),
      miniAppsHomeBtn: byId("miniAppsHomeBtn"),
      miniAppList: byId("miniAppList"),
      miniAppsEmptyState: byId("miniAppsEmptyState"),
      setupHomeBtn: byId("setupHomeBtn"),
      setupFlowToggle: byId("setupFlowToggle"),
      flowSkillBtn: byId("flowSkillBtn"),
      flowGameBtn: byId("flowGameBtn"),
      setupStep2Header: byId("setupStep2Header"),
      setupBackBtn: byId("setupBackBtn"),
      setupSelectedGameTitle: byId("setupSelectedGameTitle"),
      setupStepsContainer: byId("setupStepsContainer"),
      setupDomainsCard: byId("setupDomainsCard"),
      setupTierCard: byId("setupTierCard"),
      setupGamesCard: byId("setupGamesCard"),
      setupDomainsHeading: byId("setupDomainsHeading"),
      setupTierHeading: byId("setupTierHeading"),
      setupGamesHeading: byId("setupGamesHeading"),
      domainList: byId("domainList"),
      soonDomainsDetails: byId("soonDomainsDetails"),
      soonDomainList: byId("soonDomainList"),
      tierList: byId("tierList"),
      gameList: byId("gameList"),
      setupActions: byId("setupActions"),
      startSetupBtn: byId("startSetupBtn"),
      micCheckBtn: byId("micCheckBtn"),
      setupError: byId("setupError"),

      calibStartBtn: byId("calibStartBtn"),
      calibSkipBtn: byId("calibSkipBtn"),
      calibBackBtn: byId("calibBackBtn"),
      calibPrompt: byId("calibPrompt"),
      calibError: byId("calibError"),
      calibMeter: byId("calibMeter"),
      calibDryRunBar: byId("calibDryRunBar"),

      starBar: byId("starBar"),
      sfxVolumeControl: byId("sfxVolumeControl"),
      sfxVolumeBtn: byId("sfxVolumeBtn"),
      sfxVolumeBadge: byId("sfxVolumeBadge"),
      sfxVolumePopover: byId("sfxVolumePopover"),
      sfxMuteBtn: byId("sfxMuteBtn"),
      sfxVolumeSlider: byId("sfxVolumeSlider"),
      sfxVolumeValue: byId("sfxVolumeValue"),
      micIndicator: byId("micIndicator"),
      parentExitBtn: byId("parentExitBtn"),
      gameDryRunBar: byId("gameDryRunBar"),

      winStars: byId("winStars"),
      winSummary: byId("winSummary"),
      playAgainBtn: byId("playAgainBtn"),
      changeSkillBtn: byId("changeSkillBtn"),
    };

    let gamesManifest = null;
    let miniAppsManifest = { schema_version: 1, miniapps: [] };
    let assetsManifest = null;
    let curriculumByDomain = {};
    let activeScreenName = screens.hub ? "hub" : "setup";

    let launcherFlow = "skill_to_game";
    let setupStep = 1;
    let selectedDomains = ["02_numbers_quantities", "05_colors_measurement"];
    let selectedTier = 1;
    let selectedGameId = "";

    let activeSessionConfig = null;
    let activePlugin = null;
    let activeController = null;
    const controllerCache = new Map();
    let engine = null;
    let tickTimer = null;
    let audioCtx = null;
    let sessionToken = 0;
    let wakeLockSentinel = null;
    let wakeLockWanted = false;
    let pausedByVisibility = false;
    let preHideGated = false;
    let virtualClockOffsetMs = 0;

    function getNowMs() {
      return Date.now() + virtualClockOffsetMs;
    }

    const audioEngine = AudioEngineMod ? AudioEngineMod.createAudioEngine() : null;

    let currentSfxVolume = 1.0;
    let lastNonZeroVolume = 0.8;

    function clampSfxVolume(level) {
      const num = Number(level);
      if (!Number.isFinite(num)) return 1.0;
      return Math.max(0, Math.min(1, num));
    }

    function getStorage() {
      try {
        if (win && win.localStorage) return win.localStorage;
        if (typeof localStorage !== "undefined") return localStorage;
      } catch (_err) {}
      return null;
    }

    function readSavedSfxVolume() {
      try {
        const storage = getStorage();
        if (!storage || typeof storage.getItem !== "function") return 1.0;
        const raw = storage.getItem(SFX_VOLUME_STORAGE_KEY);
        if (raw === null || raw === undefined || String(raw).trim() === "") return 1.0;
        const parsed = Number(raw);
        if (!Number.isFinite(parsed)) return 1.0;
        return Math.max(0, Math.min(1, parsed));
      } catch (_err) {
        return 1.0;
      }
    }

    function saveSfxVolume(vol) {
      try {
        const storage = getStorage();
        if (storage && typeof storage.setItem === "function") {
          storage.setItem(SFX_VOLUME_STORAGE_KEY, String(vol));
        }
      } catch (_err) {}
    }

    function syncSfxVolumeUI() {
      const pct = Math.round(currentSfxVolume * 100);
      const isMuted = pct === 0;
      const isLow = !isMuted && pct <= 50;
      if (els.sfxVolumeSlider) {
        els.sfxVolumeSlider.value = String(pct);
      }
      if (els.sfxVolumeValue) {
        els.sfxVolumeValue.textContent = pct + "%";
      }
      if (els.sfxVolumeBadge) {
        els.sfxVolumeBadge.textContent = isMuted ? "Off" : pct + "%";
      }
      if (els.sfxVolumeBtn && els.sfxVolumeBtn.classList) {
        els.sfxVolumeBtn.classList.toggle("is-muted", isMuted);
        els.sfxVolumeBtn.classList.toggle("is-low", isLow);
      }
      if (els.sfxMuteBtn) {
        els.sfxMuteBtn.textContent = isMuted ? "Unmute" : "Mute";
        if (typeof els.sfxMuteBtn.setAttribute === "function") {
          els.sfxMuteBtn.setAttribute("aria-pressed", isMuted ? "true" : "false");
        }
        if (els.sfxMuteBtn.classList) {
          els.sfxMuteBtn.classList.toggle("is-muted", isMuted);
        }
      }
    }

    function applySfxVolume(level, persist) {
      currentSfxVolume = clampSfxVolume(level);
      if (currentSfxVolume > 0) {
        lastNonZeroVolume = currentSfxVolume;
      }
      if (audioEngine && typeof audioEngine.setMasterVolume === "function") {
        audioEngine.setMasterVolume(currentSfxVolume);
      }
      if (persist) {
        saveSfxVolume(currentSfxVolume);
      }
      syncSfxVolumeUI();
    }

    function closeSfxVolumePopover() {
      if (els.sfxVolumePopover) {
        els.sfxVolumePopover.hidden = true;
      }
      if (els.sfxVolumeBtn && typeof els.sfxVolumeBtn.setAttribute === "function") {
        els.sfxVolumeBtn.setAttribute("aria-expanded", "false");
      }
    }

    function toggleSfxVolumePopover() {
      if (!els.sfxVolumePopover) return;
      const willOpen = Boolean(els.sfxVolumePopover.hidden);
      els.sfxVolumePopover.hidden = !willOpen;
      if (els.sfxVolumeBtn && typeof els.sfxVolumeBtn.setAttribute === "function") {
        els.sfxVolumeBtn.setAttribute("aria-expanded", willOpen ? "true" : "false");
      }
    }

    function toggleSfxMute() {
      if (currentSfxVolume === 0) {
        applySfxVolume(lastNonZeroVolume > 0 ? lastNonZeroVolume : 0.8, true);
      } else {
        applySfxVolume(0, true);
      }
    }

    (function initSfxVolume() {
      const saved = readSavedSfxVolume();
      lastNonZeroVolume = saved > 0 ? saved : 0.8;
      applySfxVolume(saved, false);
      closeSfxVolumePopover();
    })();
    const voiceController = VoiceControllerMod
      ? VoiceControllerMod.createVoiceController({
          calMod: Cal,
          resamplerMod: Resampler,
          voskAdapterMod: VoskAdapter,
          onMeterLevel: function (pct) {
            if (els.calibMeter) {
              els.calibMeter.style.width = pct + "%";
            }
          },
          onStageAComplete: function (_res, stageB) {
            if (els.calibPrompt && stageB) {
              els.calibPrompt.textContent = 'Say "' + stageB.currentWord() + '"';
            }
          },
          shouldFeedRecognizer: function () {
            return (
              !engine ||
              !(typeof engine.getState === "function" && engine.getState() && engine.getState().micGated)
            );
          },
        })
      : null;

    function showScreen(name) {
      const target = screens[name] ? name : "setup";
      activeScreenName = target;
      if (target !== "game") {
        closeSfxVolumePopover();
      }
      Object.keys(screens).forEach(function (key) {
        if (screens[key]) {
          screens[key].hidden = key !== target;
        }
      });
    }

    function resolveInitialScreen() {
      if (!screens.hub) {
        return "setup";
      }
      const search =
        win && win.location && typeof win.location.search === "string"
          ? win.location.search
          : "";
      if (search && typeof URLSearchParams === "function") {
        const params = new URLSearchParams(search);
        const view = String(params.get("view") || "").trim().toLowerCase();
        if (view === "games" || view === "setup") {
          return "setup";
        }
        if (view === "miniapps" && screens.miniapps) {
          return "miniapps";
        }
      }
      return "hub";
    }

    function renderHub() {
      if (els.hubGamesCount) {
        const gameCount =
          gamesManifest && Array.isArray(gamesManifest.games)
            ? gamesManifest.games.length
            : 0;
        els.hubGamesCount.textContent =
          gameCount === 1 ? "1 Game" : gameCount + " Games";
      }
      if (els.hubMiniAppsCount) {
        const list =
          miniAppsManifest && Array.isArray(miniAppsManifest.miniapps)
            ? miniAppsManifest.miniapps
            : [];
        const activeCount = list.filter(function (item) {
          return item && item.status !== "coming_soon";
        }).length;
        els.hubMiniAppsCount.textContent =
          activeCount === 0
            ? "Coming Soon"
            : activeCount === 1
              ? "1 Tool"
              : activeCount + " Tools";
      }
    }

    function renderMiniApps() {
      if (!els.miniAppList) return;
      const list =
        miniAppsManifest && Array.isArray(miniAppsManifest.miniapps)
          ? miniAppsManifest.miniapps
          : [];
      els.miniAppList.innerHTML = "";
      els.miniAppList.hidden = list.length === 0;
      if (els.miniAppsEmptyState) {
        els.miniAppsEmptyState.hidden = list.length > 0;
      }
      if (!doc || typeof doc.createElement !== "function") return;
      list.forEach(function (item) {
        if (!item || typeof item.id !== "string") return;
        const btn = doc.createElement("button");
        btn.type = "button";
        btn.className = "miniapp-card";
        btn.setAttribute("data-miniapp-id", item.id);
        if (item.status === "coming_soon") {
          btn.disabled = true;
        }
        const titleEl = doc.createElement("span");
        titleEl.className = "miniapp-card-title";
        titleEl.textContent = item.name || item.id;
        btn.appendChild(titleEl);
        if (item.tagline) {
          const descEl = doc.createElement("span");
          descEl.className = "miniapp-card-desc";
          descEl.textContent = item.tagline;
          btn.appendChild(descEl);
        }
        els.miniAppList.appendChild(btn);
      });
    }

    function renderStars(container, filled, total) {
      if (!container || !doc) return;
      container.innerHTML = "";
      for (let i = 0; i < total; i++) {
        const span = doc.createElement("span");
        span.className = "star" + (i < filled ? " earned" : "");
        span.textContent = "\u2605";
        container.appendChild(span);
      }
    }

    function setMicIndicator(isGated) {
      if (!els.micIndicator) return;
      els.micIndicator.className = "mic-pill " + (isGated ? "gated" : "listening");
      els.micIndicator.setAttribute(
        "aria-label",
        isGated ? "Playing hint" : "Listening for child voice"
      );
    }

    async function predecodeSfxBuffers() {
      return audioEngine ? audioEngine.predecodeSfx(assetsManifest) : undefined;
    }

    function playAudioRel(relPath) {
      return audioEngine ? audioEngine.playAudioRel(relPath) : Promise.resolve();
    }

    function playSfx(key) {
      return audioEngine ? audioEngine.playSfx(key, assetsManifest) : undefined;
    }

    async function requestWakeLock() {
      if (!wakeLockWanted) return null;
      if (doc && doc.visibilityState === "hidden") return null;
      if (!nav || !nav.wakeLock || typeof nav.wakeLock.request !== "function") return null;
      if (wakeLockSentinel && !wakeLockSentinel.released) return wakeLockSentinel;
      try {
        const sentinel = await nav.wakeLock.request("screen");
        if (!wakeLockWanted) {
          if (sentinel && typeof sentinel.release === "function") {
            const p = sentinel.release();
            if (p && typeof p.catch === "function") p.catch(function () {});
          }
          return null;
        }
        wakeLockSentinel = sentinel;
        if (sentinel && typeof sentinel.addEventListener === "function") {
          sentinel.addEventListener("release", function () {
            if (wakeLockSentinel === sentinel) {
              wakeLockSentinel = null;
            }
          });
        }
        return sentinel;
      } catch (_wakeErr) {
        return null;
      }
    }

    function releaseWakeLock() {
      wakeLockWanted = false;
      if (wakeLockSentinel) {
        const sentinel = wakeLockSentinel;
        wakeLockSentinel = null;
        try {
          if (typeof sentinel.release === "function") {
            const p = sentinel.release();
            if (p && typeof p.catch === "function") p.catch(function () {});
          }
        } catch (_wakeErr) {}
      }
    }

    function handleVisibilityChange() {
      if (!doc) return;
      if (doc.visibilityState === "hidden") {
        const hasActiveSession = Boolean(
          activePlugin || (voiceController && voiceController.getPhase() !== "idle")
        );
        if (hasActiveSession) {
          pausedByVisibility = true;
          if (voiceController) {
            preHideGated = voiceController.isGated();
            voiceController.setGated(true);
          }
          if (audioEngine) {
            if (typeof audioEngine.stopPlayback === "function") {
              audioEngine.stopPlayback();
            }
            if (typeof audioEngine.suspendContext === "function") {
              const p = audioEngine.suspendContext();
              if (p && typeof p.catch === "function") p.catch(function () {});
            } else {
              const ctx = typeof audioEngine.getContext === "function" ? audioEngine.getContext() : null;
              if (ctx && ctx.state === "running" && typeof ctx.suspend === "function") {
                try {
                  const sp = ctx.suspend();
                  if (sp && typeof sp.catch === "function") sp.catch(function () {});
                } catch (_suspendErr) {}
              }
            }
          }
        }
      } else if (doc.visibilityState === "visible") {
        if (pausedByVisibility) {
          pausedByVisibility = false;
          if (voiceController && voiceController.getPhase() === "playing") {
            voiceController.setGated(preHideGated);
          }
          if (audioEngine && typeof audioEngine.ensureContext === "function") {
            const rp = audioEngine.ensureContext();
            if (rp && typeof rp.catch === "function") rp.catch(function () {});
          }
        }
        if (wakeLockWanted) {
          requestWakeLock();
        }
      }
    }

    function handlePageHide() {
      teardownSession();
    }

    function renderBoard() {
      if (activeController && typeof activeController.renderBoard === "function") {
        activeController.renderBoard();
      }
    }

    async function playPromptSequence(audioSequence) {
      if (!audioEngine || !voiceController) return;
      const myToken = sessionToken;
      await audioEngine.playSequence(audioSequence, assetsManifest, {
        isCancelled: function () {
          return myToken !== sessionToken || voiceController.getPhase() !== "playing";
        },
        onGateChange: function (gated) {
          voiceController.setGated(gated);
          renderBoard();
        },
      });
    }

    async function playHintSequence(audioSequence) {
      if (!audioEngine || !voiceController) return;
      const myToken = sessionToken;
      const completed = await audioEngine.playSequence(audioSequence, assetsManifest, {
        isCancelled: function () {
          return myToken !== sessionToken || voiceController.getPhase() !== "playing";
        },
      });
      if (!completed || myToken !== sessionToken || voiceController.getPhase() !== "playing") return;
      if (activeController && typeof activeController.finishHintPlayback === "function") {
        activeController.finishHintPlayback(getNowMs());
      } else if (engine && typeof engine.finishHintPlayback === "function") {
        engine.finishHintPlayback(getNowMs());
        renderBoard();
      }
    }

    function buildHostContext(plugin) {
      const boardEl = plugin && plugin.boardId ? byId(plugin.boardId) : null;
      return {
        document: doc,
        boardEl: boardEl,
        dryRunBarEl: els.gameDryRunBar,
        crittersMod: Critters,
        voiceMatcher: VoiceMatcher,
        getAssetsManifest: function () {
          return assetsManifest;
        },
        getAudioContext: function () {
          return (audioEngine && audioEngine.getContext()) || audioCtx;
        },
        getAudioDestination: function () {
          return (audioEngine && audioEngine.getMasterGain()) || (audioCtx && audioCtx.destination) || null;
        },
        getRecognizer: function () {
          return voiceController ? voiceController.getRecognizer() : null;
        },
        isPromptMicGated: function () {
          return voiceController ? voiceController.isGated() : false;
        },
        setVoiceGated: function (gated) {
          if (voiceController) {
            voiceController.setGated(gated);
          }
        },
        getVoicePhase: function () {
          return voiceController ? voiceController.getPhase() : "idle";
        },
        getSessionToken: function () {
          return sessionToken;
        },
        renderStars: function (filled, total) {
          renderStars(els.starBar, filled, total);
        },
        setMicIndicator: setMicIndicator,
        playSfx: playSfx,
        playAudioRel: playAudioRel,
        playPromptSequence: playPromptSequence,
        playHintSequence: playHintSequence,
        onRoundWin: function (starsEarned, maxStars, winSfx, roundSummary) {
          finishRoundWin(starsEarned, maxStars, winSfx, roundSummary);
        },
        onStopCommand: function () {
          teardownSession();
          setupStep = 1;
          renderSetup();
          showScreen("setup");
        },
      };
    }

    function resolveController(plugin) {
      if (!plugin) return null;
      if (controllerCache.has(plugin.id)) {
        return controllerCache.get(plugin.id);
      }
      const ctrl = plugin.createController(buildHostContext(plugin));
      if (ctrl) {
        controllerCache.set(plugin.id, ctrl);
      }
      return ctrl;
    }

    function hideAllGameBoards(exceptGameId) {
      if (!Registry) return;
      Registry.list().forEach(function (plugin) {
        if (!plugin || !plugin.boardId) return;
        const boardEl = byId(plugin.boardId);
        if (boardEl) {
          boardEl.hidden = plugin.id !== exceptGameId;
        }
      });
    }

    function renderPluginSetupOptions() {
      if (!Registry) return;
      const isStep2 = setupStep === 2;
      Registry.list().forEach(function (plugin) {
        if (plugin && typeof plugin.renderSetupOptions === "function") {
          plugin.renderSetupOptions(isStep2 && selectedGameId === plugin.id, doc);
        }
      });
    }

    function setSetupStep(step) {
      setupStep = step === 2 ? 2 : 1;
      renderSetup();
    }

    function renderSetup() {
      if (!gamesManifest || !Launcher || !doc) return;
      const isSkillFlow = launcherFlow === "skill_to_game";
      const isStep2 = setupStep === 2;
      if (screens.setup && typeof screens.setup.setAttribute === "function") {
        screens.setup.setAttribute("data-setup-step", String(setupStep));
        screens.setup.setAttribute("data-setup-flow", launcherFlow);
      }
      if (els.setupFlowToggle) {
        els.setupFlowToggle.hidden = isStep2;
      }
      if (els.setupStep2Header) {
        els.setupStep2Header.hidden = !isStep2;
      }
      if (els.flowSkillBtn) {
        els.flowSkillBtn.classList.toggle("active", isSkillFlow);
        els.flowSkillBtn.setAttribute("aria-selected", String(isSkillFlow));
      }
      if (els.flowGameBtn) {
        els.flowGameBtn.classList.toggle("active", !isSkillFlow);
        els.flowGameBtn.setAttribute("aria-selected", String(!isSkillFlow));
      }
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
        els.setupGamesHeading.textContent = isSkillFlow ? "2. Pick Game" : "1. Pick Game";
      }
      if (els.setupError) {
        els.setupError.textContent = "";
      }

      if (els.domainList) els.domainList.innerHTML = "";
      if (els.soonDomainList) els.soonDomainList.innerHTML = "";

      const eligibleSkills =
        launcherFlow === "game_to_skill" && selectedGameId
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
        const btn = doc.createElement("button");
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
        } else if (els.domainList) {
          els.domainList.appendChild(btn);
        }
      }
      if (els.soonDomainsDetails) {
        els.soonDomainsDetails.hidden = soonCount === 0;
      }

      if (els.tierList) {
        els.tierList.innerHTML = "";
        const tiers = eligibleSkills ? eligibleSkills.tiers : [1, 2, 3, 4];
        for (const t of tiers) {
          const btn = doc.createElement("button");
          btn.type = "button";
          btn.className = "chip" + (selectedTier === t ? " selected" : "");
          btn.textContent = "Tier " + t;
          btn.addEventListener("click", function () {
            selectedTier = t;
            renderSetup();
          });
          els.tierList.appendChild(btn);
        }
      }

      if (els.gameList) els.gameList.innerHTML = "";
      const gamesToShow =
        launcherFlow === "skill_to_game"
          ? Launcher.getEligibleGames(gamesManifest, selectedDomains, selectedTier)
          : gamesManifest.games;

      if (gamesToShow.length === 0) {
        if (els.gameList) {
          const empty = doc.createElement("p");
          empty.className = "muted";
          empty.textContent = "No games match this skill selection yet.";
          els.gameList.appendChild(empty);
        }
        if (els.setupGamesCard) els.setupGamesCard.hidden = false;
        if (els.setupDomainsCard) els.setupDomainsCard.hidden = !isSkillFlow;
        if (els.setupTierCard) els.setupTierCard.hidden = true;
        if (els.setupActions) els.setupActions.hidden = true;
        renderPluginSetupOptions();
        if (els.startSetupBtn) els.startSetupBtn.disabled = true;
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
        const card = doc.createElement("button");
        card.type = "button";
        card.className = "game-card" + (selectedGameId === game.id ? " selected" : "");
        if (typeof card.setAttribute === "function") {
          card.setAttribute("data-game-id", game.id);
        }
        card.innerHTML = "<strong>" + game.name + "</strong><span>" + game.tagline + "</span>";
        card.addEventListener("click", function () {
          selectedGameId = game.id;
          setupStep = 2;
          renderSetup();
        });
        if (els.gameList) els.gameList.appendChild(card);
      }

      const selectedGameMeta = gamesToShow.find(function (g) {
        return g.id === selectedGameId;
      });
      if (els.setupSelectedGameTitle) {
        els.setupSelectedGameTitle.textContent = selectedGameMeta ? selectedGameMeta.name : "";
      }

      const selectedPlugin = Registry ? Registry.get(selectedGameId) : null;
      const hasCustomSetupCard = Boolean(
        selectedPlugin && typeof selectedPlugin.renderSetupOptions === "function"
      );

      if (els.setupGamesCard) {
        els.setupGamesCard.hidden = isStep2;
      }
      if (els.setupDomainsCard) {
        els.setupDomainsCard.hidden = isStep2 ? isSkillFlow || hasCustomSetupCard : !isSkillFlow;
      }
      if (els.setupTierCard) {
        els.setupTierCard.hidden = !isStep2 || (!isSkillFlow && hasCustomSetupCard);
      }
      if (els.setupActions) {
        els.setupActions.hidden = !isStep2;
      }

      renderPluginSetupOptions();
      if (els.startSetupBtn) els.startSetupBtn.disabled = false;
      if (els.micCheckBtn) els.micCheckBtn.disabled = false;
    }

    function handleRecognizedPayload(payload) {
      const text = payload && payload.text ? payload.text : "";
      if (!text || !voiceController) return;

      const stageBSess = voiceController.getStageBSession();
      if (voiceController.getPhase() === "stageB" && stageBSess) {
        const expected = stageBSess.currentWord();
        const norm = VoiceMatcher.normalizeTranscript(text);
        const matched = norm.filteredTokens.includes(expected);
        const step = stageBSess.recordAttempt(matched ? expected : norm.cleaned, 120);
        if (step.complete) {
          beginGameplay();
        } else if (els.calibPrompt) {
          els.calibPrompt.textContent = 'Say "' + stageBSess.currentWord() + '"';
        }
        return;
      }

      if (voiceController.getPhase() === "playing" && activeController) {
        if (voiceController.isGated()) return;
        if (typeof activeController.onVoiceResult === "function") {
          activeController.onVoiceResult(payload);
        }
      }
    }

    function handlePartialRecognizedPayload(payload) {
      if (
        !voiceController ||
        voiceController.getPhase() !== "playing" ||
        voiceController.isGated() ||
        !activePlugin ||
        !activeController ||
        !activePlugin.supportsPartialResults
      ) {
        return;
      }
      if (typeof activeController.onPartialVoiceResult === "function") {
        activeController.onPartialVoiceResult(payload);
      } else if (typeof activeController.onVoiceResult === "function") {
        activeController.onVoiceResult(payload);
      }
    }

    function beginGameplay() {
      if (!activePlugin || !activeController) return;
      if (voiceController) {
        voiceController.setPhase("playing");
        voiceController.setGated(false);
      }
      wakeLockWanted = true;
      requestWakeLock();
      hideAllGameBoards(activePlugin.id);
      showScreen("game");
      if (typeof activeController.startRound === "function") {
        activeController.startRound(getNowMs());
      }

      if (tickTimer) {
        clearInterval(tickTimer);
        tickTimer = null;
      }
      const intervalMs =
        typeof activePlugin.tickIntervalMs === "number" ? activePlugin.tickIntervalMs : 0;
      if (intervalMs > 0 && typeof activeController.handleTick === "function") {
        tickTimer = setInterval(function () {
          if (!activeController || (voiceController && voiceController.getPhase() !== "playing")) {
            return;
          }
          activeController.handleTick(getNowMs());
        }, intervalMs);
      }
    }

    function renderWinSummary(summary) {
      if (!els.winSummary || !doc) return;
      els.winSummary.innerHTML = "";
      if (!summary || !summary.headline) {
        els.winSummary.hidden = true;
        return;
      }
      const title = doc.createElement("h2");
      title.className = "win-summary-title";
      title.textContent = summary.headline;
      els.winSummary.appendChild(title);

      if (summary.detail) {
        const detail = doc.createElement("p");
        detail.className = "win-summary-detail";
        detail.textContent = summary.detail;
        els.winSummary.appendChild(detail);
      }

      if (Array.isArray(summary.cheeringCritters) && summary.cheeringCritters.length > 0) {
        const row = doc.createElement("div");
        row.className = "win-critter-row";
        for (let i = 0; i < summary.cheeringCritters.length; i += 1) {
          const sp = summary.cheeringCritters[i];
          const img = doc.createElement("img");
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
      closeSfxVolumePopover();
      releaseWakeLock();
      if (tickTimer) {
        clearInterval(tickTimer);
        tickTimer = null;
      }
      if (voiceController) {
        voiceController.setPhase("idle");
        voiceController.setGated(false);
      }
      if (audioEngine) {
        audioEngine.stopPlayback();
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
      closeSfxVolumePopover();
      sessionToken += 1;
      pausedByVisibility = false;
      virtualClockOffsetMs = 0;
      releaseWakeLock();
      if (tickTimer) {
        clearInterval(tickTimer);
        tickTimer = null;
      }
      if (voiceController) {
        voiceController.teardown();
      }
      if (audioEngine) {
        audioEngine.close();
      }
      audioCtx = null;
      if (els.calibStartBtn) els.calibStartBtn.disabled = false;
      if (els.calibSkipBtn) els.calibSkipBtn.disabled = false;
      if (els.startSetupBtn) els.startSetupBtn.disabled = false;
      if (els.micCheckBtn) els.micCheckBtn.disabled = false;
      if (els.calibError) {
        els.calibError.textContent = "";
        els.calibError.hidden = true;
      }
      controllerCache.forEach(function (ctrl) {
        if (ctrl && typeof ctrl.unmount === "function") {
          ctrl.unmount();
        } else if (ctrl && typeof ctrl.reset === "function") {
          ctrl.reset();
        }
      });
      hideAllGameBoards(null);
      activeController = null;
      activePlugin = null;
      engine = null;
      if (els.calibDryRunBar) els.calibDryRunBar.hidden = true;
      if (els.gameDryRunBar) els.gameDryRunBar.hidden = true;
    }

    async function attachAudioCapture(stream) {
      const captureFrameSize =
        activePlugin && typeof activePlugin.captureFrameSize === "number"
          ? activePlugin.captureFrameSize
          : 4096;
      return voiceController.attachCapture(audioCtx, stream, captureFrameSize);
    }

    async function initializeSessionAndAudio(initOptions) {
      const skipCalibration = Boolean(initOptions && initOptions.skipCalibration);
      sessionToken += 1;
      const myToken = sessionToken;

      if (!skipCalibration) {
        if (els.calibStartBtn) els.calibStartBtn.disabled = true;
        if (els.calibError) {
          els.calibError.textContent = "";
          els.calibError.hidden = true;
        }
        if (els.calibPrompt) {
          els.calibPrompt.textContent = "Unlocking microphone...";
        }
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

      const plugin = Registry ? Registry.get(sessionCfg.gameId) : null;
      if (!plugin) {
        throw new Error("Game plugin not registered: " + sessionCfg.gameId);
      }
      activePlugin = plugin;
      activeController = resolveController(plugin);
      const prepared =
        typeof plugin.prepareSessionInput === "function"
          ? plugin.prepareSessionInput(sessionItems, sessionCfg, curriculumByDomain)
          : { items: sessionItems, config: sessionCfg };
      engine = activeController.createEngineForSession(prepared.items, prepared.config);

      // Bypass Vosk STT & host getUserMedia for mic_rhythm plugins so the rhythm clap detector owns the mic cleanly.
      if (plugin.inputMode === "mic_rhythm") {
        try {
          audioCtx = await audioEngine.ensureContext();
          if (myToken !== sessionToken) {
            audioEngine.close();
            audioCtx = null;
            return;
          }
          await predecodeSfxBuffers();
        } catch (_err) {
          audioEngine.close();
          audioCtx = null;
        }
        if (myToken !== sessionToken) return;
        beginGameplay();
        return;
      }

      const baseGrammar = engine && typeof engine.getGrammar === "function" ? engine.getGrammar() : [];
      const grammar =
        Boolean(plugin.focusedGrammarOnSkipCalib) && skipCalibration
          ? baseGrammar
          : Array.from(new Set(baseGrammar.concat(Cal ? Cal.STAGE_B_WORDS : [])));

      try {
        audioCtx = await audioEngine.ensureContext();
        if (myToken !== sessionToken) {
          audioEngine.close();
          audioCtx = null;
          return;
        }
        await predecodeSfxBuffers();
        if (myToken !== sessionToken) {
          audioEngine.close();
          audioCtx = null;
          return;
        }
      } catch (_audioErr) {
        audioEngine.close();
        audioCtx = null;
      }

      if (myToken !== sessionToken) return;

      let localStream = null;
      let micFallbackReason = "";
      try {
        localStream = await voiceController.unlockMic();
        if (myToken !== sessionToken) {
          voiceController.teardown();
          audioEngine.close();
          audioCtx = null;
          return;
        }
      } catch (micErr) {
        if (localStream && typeof localStream.getTracks === "function") {
          localStream.getTracks().forEach(function (t) {
            t.stop();
          });
        }
        voiceController.setMediaStream(null);
        micFallbackReason =
          micErr && micErr.message
            ? micErr.message
            : "Microphone permission denied or unavailable";
      }

      if (myToken !== sessionToken) return;

      const forceDryRun = !voiceController.getMediaStream();
      const createdRecognizer = await voiceController.initRecognizer(grammar, {
        forceDryRun: forceDryRun,
        fallbackReason: forceDryRun ? micFallbackReason : undefined,
        onResult: handleRecognizedPayload,
        onPartialResult: handlePartialRecognizedPayload,
        onStatus: function () {},
      });

      if (myToken !== sessionToken) {
        voiceController.teardown();
        audioEngine.close();
        audioCtx = null;
        return;
      }

      const activeStream = voiceController.getMediaStream();
      if (skipCalibration) {
        if (audioCtx && activeStream) {
          await attachAudioCapture(activeStream);
          if (myToken !== sessionToken) {
            voiceController.disconnectCapture();
            return;
          }
        }
        beginGameplay();
        return;
      }

      if (createdRecognizer.fallbackReason && els.calibError) {
        els.calibError.textContent =
          "Offline voice engine unavailable (" +
          createdRecognizer.fallbackReason +
          "). Dry-run mode enabled below.";
        els.calibError.hidden = false;
      }

      if (createdRecognizer.mode === "dry-run" && els.calibDryRunBar) {
        els.calibDryRunBar.hidden = false;
      }

      if (audioCtx && activeStream) {
        voiceController.startStageA();
        if (els.calibPrompt) {
          els.calibPrompt.textContent = "Quiet room check (2 seconds)...";
        }
        await attachAudioCapture(activeStream);
        if (myToken !== sessionToken) {
          voiceController.disconnectCapture();
          return;
        }
      } else {
        const stageB = voiceController.startStageB();
        if (els.calibPrompt) {
          els.calibPrompt.textContent = 'Dry-run mode: tap "' + stageB.currentWord() + '" below';
        }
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
        if (els.setupError) {
          els.setupError.textContent = err && err.message ? err.message : "Unable to start game.";
        }
        if (els.startSetupBtn) els.startSetupBtn.disabled = false;
        if (els.micCheckBtn) els.micCheckBtn.disabled = false;
        if (els.calibSkipBtn) els.calibSkipBtn.disabled = false;
      }
    }

    function bindEvents() {
      if (els.hubGamesCard) {
        els.hubGamesCard.addEventListener("click", function () {
          setupStep = 1;
          renderSetup();
          showScreen("setup");
        });
      }
      if (els.hubMiniAppsCard) {
        els.hubMiniAppsCard.addEventListener("click", function () {
          renderMiniApps();
          showScreen("miniapps");
        });
      }
      if (els.setupHomeBtn) {
        els.setupHomeBtn.addEventListener("click", function () {
          setupStep = 1;
          renderHub();
          showScreen("hub");
        });
      }
      if (els.miniAppsHomeBtn) {
        els.miniAppsHomeBtn.addEventListener("click", function () {
          renderHub();
          showScreen("hub");
        });
      }
      if (els.flowSkillBtn) {
        els.flowSkillBtn.addEventListener("click", function () {
          launcherFlow = "skill_to_game";
          setupStep = 1;
          renderSetup();
        });
      }
      if (els.flowGameBtn) {
        els.flowGameBtn.addEventListener("click", function () {
          launcherFlow = "game_to_skill";
          setupStep = 1;
          renderSetup();
        });
      }
      if (els.setupBackBtn) {
        els.setupBackBtn.addEventListener("click", function () {
          setupStep = 1;
          renderSetup();
        });
      }
      if (els.startSetupBtn) {
        els.startSetupBtn.addEventListener("click", function () {
          if (els.setupError) els.setupError.textContent = "";
          try {
            activeSessionConfig = Launcher.buildSessionConfig(gamesManifest, {
              gameId: selectedGameId,
              domains: selectedDomains,
              tier: selectedTier,
            });
            startDirectPlay();
          } catch (err) {
            if (els.setupError) els.setupError.textContent = err.message;
          }
        });
      }
      if (els.micCheckBtn) {
        els.micCheckBtn.addEventListener("click", function () {
          if (els.setupError) els.setupError.textContent = "";
          try {
            activeSessionConfig = Launcher.buildSessionConfig(gamesManifest, {
              gameId: selectedGameId,
              domains: selectedDomains,
              tier: selectedTier,
            });
            showScreen("calib");
          } catch (err) {
            if (els.setupError) els.setupError.textContent = err.message;
          }
        });
      }
      if (els.calibStartBtn) {
        els.calibStartBtn.addEventListener("click", startCalibration);
      }
      if (els.calibSkipBtn) {
        els.calibSkipBtn.addEventListener("click", function () {
          const phase = voiceController ? voiceController.getPhase() : "idle";
          if (
            engine &&
            voiceController &&
            voiceController.getRecognizer() &&
            (phase === "stageA" || phase === "stageB")
          ) {
            beginGameplay();
            return;
          }
          startDirectPlay();
        });
      }
      if (els.calibBackBtn) {
        els.calibBackBtn.addEventListener("click", function () {
          teardownSession();
          setupStep = 2;
          renderSetup();
          showScreen("setup");
        });
      }
      if (els.sfxVolumeBtn) {
        els.sfxVolumeBtn.addEventListener("click", function (ev) {
          if (ev && typeof ev.stopPropagation === "function") {
            ev.stopPropagation();
          }
          toggleSfxVolumePopover();
        });
      }
      if (els.sfxMuteBtn) {
        els.sfxMuteBtn.addEventListener("click", function () {
          toggleSfxMute();
        });
      }
      if (els.sfxVolumeSlider) {
        const handleSliderInput = function () {
          const val = Number(els.sfxVolumeSlider.value);
          applySfxVolume(val / 100, true);
        };
        els.sfxVolumeSlider.addEventListener("input", handleSliderInput);
        els.sfxVolumeSlider.addEventListener("change", handleSliderInput);
      }
      if (els.parentExitBtn) {
        els.parentExitBtn.addEventListener("click", function () {
          teardownSession();
          setupStep = 1;
          renderSetup();
          showScreen("setup");
        });
      }
      if (els.playAgainBtn) {
        els.playAgainBtn.addEventListener("click", function () {
          if (activeController && typeof activeController.advanceRound === "function") {
            activeController.advanceRound();
          }
          beginGameplay();
        });
      }
      if (els.changeSkillBtn) {
        els.changeSkillBtn.addEventListener("click", function () {
          teardownSession();
          setupStep = 1;
          renderSetup();
          showScreen("setup");
        });
      }
      if (doc && typeof doc.querySelectorAll === "function") {
        doc.querySelectorAll("[data-calib-word]").forEach(function (btn) {
          btn.addEventListener("click", function () {
            const activeRec = voiceController ? voiceController.getRecognizer() : null;
            if (activeRec) {
              activeRec.simulateWord(btn.getAttribute("data-calib-word"));
            }
          });
        });
      }
      if (Registry) {
        Registry.list().forEach(function (plugin) {
          if (plugin && typeof plugin.initSetupUI === "function") {
            plugin.initSetupUI(doc);
          }
        });
      }
      if (doc && typeof doc.addEventListener === "function") {
        doc.addEventListener("visibilitychange", handleVisibilityChange);
        doc.addEventListener("click", function (ev) {
          if (!els.sfxVolumePopover || els.sfxVolumePopover.hidden) return;
          const target = ev && ev.target;
          if (
            els.sfxVolumeControl &&
            typeof els.sfxVolumeControl.contains === "function" &&
            target &&
            els.sfxVolumeControl.contains(target)
          ) {
            return;
          }
          closeSfxVolumePopover();
        });
        doc.addEventListener("keydown", function (ev) {
          if (ev && ev.key === "Escape" && els.sfxVolumePopover && !els.sfxVolumePopover.hidden) {
            closeSfxVolumePopover();
          }
        });
      }
      if (win && typeof win.addEventListener === "function") {
        win.addEventListener("pagehide", handlePageHide);
      }
    }

    async function init() {
      const badgeText = formatVersionBadge(APP_VERSION, SW_CACHE_NAME);
      if (els.appVersionBadge) {
        els.appVersionBadge.textContent = badgeText;
      }
      if (doc && typeof doc.querySelectorAll === "function") {
        doc.querySelectorAll("[data-version-badge-mirror]").forEach(function (el) {
          el.textContent = badgeText;
        });
      }
      const swStatusTarget = els.swStatus
        ? {
            get textContent() {
              return els.swStatus.textContent;
            },
            set textContent(val) {
              els.swStatus.textContent = val;
              if (doc && typeof doc.querySelectorAll === "function") {
                doc.querySelectorAll("[data-sw-status-mirror]").forEach(function (el) {
                  el.textContent = val;
                });
              }
            },
          }
        : null;
      if (OfflineCacheMod && typeof OfflineCacheMod.registerServiceWorker === "function") {
        OfflineCacheMod.registerServiceWorker({
          swStatusEl: swStatusTarget,
          cacheName: SW_CACHE_NAME,
        });
      }
      if (Critters && typeof Critters.preloadCritterSprites === "function") {
        Critters.preloadCritterSprites(CRITTER_SPRITE_PREFIX);
      }

      bindEvents();

      const [gamesRes, assetsRes, miniAppsRes] = await Promise.all([
        fetchFn("./games.manifest.json"),
        fetchFn("../assets/manifest.json"),
        Promise.resolve()
          .then(function () {
            return fetchFn("./miniapps.manifest.json");
          })
          .catch(function () {
            return null;
          }),
      ]);
      gamesManifest = await gamesRes.json();
      assetsManifest = await assetsRes.json();
      if (miniAppsRes && typeof miniAppsRes.json === "function" && miniAppsRes.ok !== false) {
        try {
          const parsedMiniApps = await miniAppsRes.json();
          if (parsedMiniApps && Array.isArray(parsedMiniApps.miniapps)) {
            miniAppsManifest = parsedMiniApps;
          }
        } catch (_err) {
          miniAppsManifest = { schema_version: 1, miniapps: [] };
        }
      }

      const activeDomains = gamesManifest.domains.filter(function (d) {
        return d.active;
      });
      await Promise.all(
        activeDomains.map(async function (dom) {
          const res = await fetchFn("../" + dom.curriculum_file);
          const data = await res.json();
          curriculumByDomain[dom.id] = data.items || [];
        })
      );

      renderHub();
      renderMiniApps();
      renderSetup();
      showScreen(resolveInitialScreen());

      if (
        ApiKeyStore &&
        typeof ApiKeyStore.consumeRhythmRescueRelaunch === "function" &&
        ApiKeyStore.consumeRhythmRescueRelaunch()
      ) {
        launcherFlow = "game_to_skill";
        selectedGameId = "rhythm-match";
        setupStep = 2;
        renderSetup();
        try {
          activeSessionConfig = Launcher.buildSessionConfig(gamesManifest, {
            gameId: selectedGameId,
            domains: selectedDomains,
            tier: selectedTier,
          });
          await startDirectPlay();
        } catch (_err) {
          showScreen("setup");
        }
      }
    }

    const qaHook = {
      injectVoice: function (text, opts) {
        const ts = getNowMs();
        const payload = { text: String(text || ""), timestampMs: ts };
        if (!activeController) {
          return { ok: false, reason: "no_active_controller", timestampMs: ts };
        }
        if (opts && opts.partial) {
          handlePartialRecognizedPayload(payload);
        } else {
          handleRecognizedPayload(payload);
        }
        return { ok: true, timestampMs: ts };
      },
      advanceTime: function (ms) {
        const delta = Math.max(0, Number(ms) || 0);
        const stepSize = 500;
        let remaining = delta;
        let steps = 0;
        while (remaining > 0) {
          const chunk = Math.min(stepSize, remaining);
          virtualClockOffsetMs += chunk;
          remaining -= chunk;
          steps += 1;
          if (activeController && typeof activeController.handleTick === "function") {
            activeController.handleTick(getNowMs());
          }
        }
        return { ok: true, nowMs: getNowMs(), steps: steps };
      },
      getGameState: function () {
        const nowMs = getNowMs();
        return {
          gameId: activePlugin ? activePlugin.id : null,
          phase: voiceController ? voiceController.getPhase() : "idle",
          setupStep: setupStep,
          nowMs: nowMs,
          state:
            activeController && typeof activeController.getState === "function"
              ? activeController.getState()
              : null,
          visual:
            activeController && typeof activeController.getVisualState === "function"
              ? activeController.getVisualState(nowMs)
              : null,
        };
      },
      resetClock: function () {
        virtualClockOffsetMs = 0;
        return { ok: true, nowMs: getNowMs() };
      },
    };

    if (win) {
      win.__APPS4KIDS_QA__ = qaHook;
    }

    return {
      init: init,
      showScreen: showScreen,
      renderHub: renderHub,
      renderMiniApps: renderMiniApps,
      renderSetup: renderSetup,
      getActiveScreen: function () {
        return activeScreenName;
      },
      setSetupStep: setSetupStep,
      getSetupStep: function () {
        return setupStep;
      },
      renderBoard: renderBoard,
      beginGameplay: beginGameplay,
      finishRoundWin: finishRoundWin,
      teardownSession: teardownSession,
      startCalibration: startCalibration,
      startDirectPlay: startDirectPlay,
      initializeSessionAndAudio: initializeSessionAndAudio,
      handleRecognizedPayload: handleRecognizedPayload,
      handlePartialRecognizedPayload: handlePartialRecognizedPayload,
      getActivePlugin: function () {
        return activePlugin;
      },
      getActiveController: function () {
        return activeController;
      },
      setSelectedGameId: function (id) {
        selectedGameId = id;
      },
      qa: qaHook,
    };
  }

  let defaultHost = null;

  function boot() {
    defaultHost = createHost();
    defaultHost.init().catch(function (err) {
      const setupError = typeof document !== "undefined" ? document.getElementById("setupError") : null;
      if (setupError) {
        setupError.textContent = "Failed to load offline assets: " + err.message;
      }
    });
    return defaultHost;
  }

  return {
    createHost: createHost,
    boot: boot,
    getHost: function () {
      return defaultHost;
    },
  };
});
