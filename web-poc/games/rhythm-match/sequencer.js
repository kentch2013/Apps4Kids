(function (root, factory) {
  const api = factory();
  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  }
  if (root) {
    root.Apps4KidsRhythmSequencer = api;
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  const MIN_BPM = 70;
  const MAX_BPM = 120;
  const DEFAULT_BPM = 90;
  const LOOKAHEAD_MS = 25;
  const SCHEDULE_AHEAD_SEC = 0.12;
  const MASTER_GAIN = 0.85;
  const MAX_LAG_SEC = 0.25;
  const STEPS_PER_BEAT = 2;
  const BEATS_PER_BAR = 4;
  const STEPS_PER_BAR = STEPS_PER_BEAT * BEATS_PER_BAR;
  const RHYTHM_KIT_BASE_PATH = "../assets/audio/rhythm-kit/";
  const decodedBankCache = typeof WeakMap === "function" ? new WeakMap() : null;

  const TEMPO_TIERS = {
    slow: { id: "slow", label: "Slow", critter: "Turtle", bpm: 75 },
    steady: { id: "steady", label: "Steady", critter: "Bunny", bpm: 90 },
    fast: { id: "fast", label: "Fast", critter: "Fox", bpm: 110 },
  };
  const TIER_ORDER = ["slow", "steady", "fast"];

  const INSTRUMENT_KEYS = [
    "kick",
    "woodblockHi",
    "woodblockLo",
    "shaker",
    "bell",
    "marimbaC4",
    "marimbaD4",
    "marimbaE4",
    "marimbaG4",
    "marimbaA4",
    "marimbaC5",
    "bassC3",
    "bassF2",
    "bassG2",
  ];

  const GROOVES = [
    {
      id: "sunny-marimba",
      name: "Sunny Marimba",
      defaultBpm: 90,
      stepsPerBar: STEPS_PER_BAR,
      steps: [
        ["kick", "woodblockHi", "bell", "bassC3", "marimbaC4"],
        ["shaker", "marimbaE4"],
        ["woodblockLo", "marimbaG4"],
        ["shaker"],
        ["kick", "woodblockLo", "bassF2", "marimbaA4"],
        ["shaker", "marimbaG4"],
        ["woodblockLo", "bassG2", "marimbaE4"],
        ["shaker", "marimbaD4"],
      ],
    },
    {
      id: "bouncy-bunny",
      name: "Bouncy Bunny",
      defaultBpm: 90,
      stepsPerBar: STEPS_PER_BAR,
      steps: [
        ["kick", "woodblockHi", "bell", "bassC3", "marimbaG4"],
        ["marimbaA4"],
        ["woodblockLo", "shaker", "marimbaC5"],
        ["marimbaG4"],
        ["kick", "woodblockLo", "bassG2", "marimbaE4"],
        ["shaker", "marimbaG4"],
        ["woodblockLo", "bassF2", "marimbaD4"],
        ["shaker", "marimbaE4"],
      ],
    },
    {
      id: "parade-march",
      name: "Parade March",
      defaultBpm: 90,
      stepsPerBar: STEPS_PER_BAR,
      steps: [
        ["kick", "woodblockHi", "bell", "bassC3", "marimbaC4"],
        ["shaker"],
        ["woodblockLo", "shaker", "marimbaE4"],
        ["shaker"],
        ["kick", "woodblockLo", "bassG2", "marimbaG4"],
        ["shaker"],
        ["woodblockLo", "shaker", "marimbaC5"],
        ["woodblockLo"],
      ],
    },
    {
      id: "jungle-shaker",
      name: "Jungle Shaker",
      defaultBpm: 90,
      stepsPerBar: STEPS_PER_BAR,
      steps: [
        ["kick", "woodblockHi", "bell", "bassC3", "shaker"],
        ["shaker", "marimbaD4"],
        ["woodblockLo", "shaker", "marimbaG4"],
        ["kick", "shaker"],
        ["woodblockLo", "bassF2", "marimbaE4"],
        ["shaker", "marimbaG4"],
        ["kick", "woodblockLo", "bassG2", "shaker"],
        ["shaker", "marimbaA4"],
      ],
    },
    {
      id: "rainbow-bells",
      name: "Rainbow Bells",
      defaultBpm: 90,
      stepsPerBar: STEPS_PER_BAR,
      steps: [
        ["kick", "woodblockHi", "bell", "bassC3", "marimbaC5"],
        ["marimbaA4"],
        ["woodblockLo", "marimbaG4"],
        ["shaker"],
        ["kick", "woodblockLo", "bell", "bassF2", "marimbaE4"],
        ["marimbaG4"],
        ["woodblockLo", "bassG2", "marimbaD4"],
        ["shaker", "marimbaC4"],
      ],
    },
    {
      id: "sleepy-lullaby",
      name: "Sleepy Lullaby",
      defaultBpm: 75,
      stepsPerBar: STEPS_PER_BAR,
      steps: [
        ["kick", "woodblockHi", "bell", "bassC3", "marimbaC4"],
        [],
        ["woodblockLo", "marimbaE4"],
        [],
        ["woodblockLo", "bassF2", "marimbaG4"],
        [],
        ["woodblockLo", "bassG2", "marimbaE4"],
        ["shaker"],
      ],
    },
  ];

  function computeStepGainScale(voiceCount) {
    const n = Number(voiceCount);
    if (!Number.isFinite(n) || n <= 1) return 1;
    return 1 / Math.sqrt(n);
  }

  function clampBpm(bpm) {
    const n = Number(bpm);
    if (!Number.isFinite(n)) return DEFAULT_BPM;
    return Math.max(MIN_BPM, Math.min(MAX_BPM, Math.round(n)));
  }

  function getTempoTierForBpm(bpm) {
    const clamped = clampBpm(bpm);
    if (clamped <= 82) return TEMPO_TIERS.slow;
    if (clamped >= 102) return TEMPO_TIERS.fast;
    return TEMPO_TIERS.steady;
  }

  function listGrooves() {
    return GROOVES.map(function (g) {
      return {
        id: g.id,
        name: g.name,
        defaultBpm: g.defaultBpm,
        stepsPerBar: g.stepsPerBar,
      };
    });
  }

  function getGroove(grooveId) {
    for (let i = 0; i < GROOVES.length; i++) {
      if (GROOVES[i].id === grooveId) return GROOVES[i];
    }
    return GROOVES[0];
  }

  function fillBuffer(audioCtx, durationSec, generatorFn) {
    const sr = (audioCtx && audioCtx.sampleRate) || 22050;
    const len = Math.max(1, Math.floor(sr * durationSec));
    if (!audioCtx || typeof audioCtx.createBuffer !== "function") {
      return { length: len, sampleRate: sr };
    }
    const buf = audioCtx.createBuffer(1, len, sr);
    const ch = buf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      ch[i] = generatorFn(i / sr, i, len, durationSec);
    }
    return buf;
  }

  function createProceduralSampleBank(audioCtx) {
    const bank = {};

    bank.kick = fillBuffer(audioCtx, 0.16, function (t) {
      const freq = 145 * Math.exp(-20 * t) + 46;
      const env = Math.min(1, t / 0.004) * Math.exp(-16 * t);
      return 0.65 * env * Math.sin(2 * Math.PI * freq * t);
    });

    bank.woodblockHi = fillBuffer(audioCtx, 0.085, function (t) {
      const env = Math.min(1, t / 0.002) * Math.exp(-36 * t);
      return 0.55 * env * (Math.sin(2 * Math.PI * 940 * t) + 0.35 * Math.sin(2 * Math.PI * 1410 * t));
    });

    bank.woodblockLo = fillBuffer(audioCtx, 0.085, function (t) {
      const env = Math.min(1, t / 0.002) * Math.exp(-34 * t);
      return 0.42 * env * (Math.sin(2 * Math.PI * 640 * t) + 0.3 * Math.sin(2 * Math.PI * 960 * t));
    });

    let noiseState = 1234567;
    bank.shaker = fillBuffer(audioCtx, 0.05, function (t) {
      noiseState = (noiseState * 1664525 + 1013904223) >>> 0;
      const white = (noiseState / 4294967296) * 2 - 1;
      const env = Math.min(1, t / 0.004) * Math.exp(-55 * t);
      return 0.2 * env * white;
    });

    bank.bell = fillBuffer(audioCtx, 0.28, function (t) {
      const env = Math.min(1, t / 0.003) * Math.exp(-10 * t);
      return 0.35 * env * (Math.sin(2 * Math.PI * 1046.5 * t) + 0.4 * Math.sin(2 * Math.PI * 2093 * t));
    });

    const marimbaNotes = {
      marimbaC4: 261.63,
      marimbaD4: 293.66,
      marimbaE4: 329.63,
      marimbaG4: 392.0,
      marimbaA4: 440.0,
      marimbaC5: 523.25,
    };
    Object.keys(marimbaNotes).forEach(function (key) {
      const f = marimbaNotes[key];
      bank[key] = fillBuffer(audioCtx, 0.22, function (t) {
        const env = Math.min(1, t / 0.003) * Math.exp(-14 * t);
        return 0.38 * env * (Math.sin(2 * Math.PI * f * t) + 0.2 * Math.sin(2 * Math.PI * f * 4 * t) * Math.exp(-28 * t));
      });
    });

    const bassNotes = {
      bassC3: 130.81,
      bassF2: 87.31,
      bassG2: 98.0,
    };
    Object.keys(bassNotes).forEach(function (key) {
      const f = bassNotes[key];
      bank[key] = fillBuffer(audioCtx, 0.26, function (t) {
        const env = Math.min(1, t / 0.006) * Math.exp(-9 * t);
        return 0.36 * env * (Math.sin(2 * Math.PI * f * t) + 0.25 * Math.sin(2 * Math.PI * f * 2 * t));
      });
    });

    return bank;
  }

  function getRhythmKitUrls(basePath) {
    const prefix = typeof basePath === "string" && basePath ? basePath : RHYTHM_KIT_BASE_PATH;
    const urls = {};
    for (let i = 0; i < INSTRUMENT_KEYS.length; i++) {
      const key = INSTRUMENT_KEYS[i];
      urls[key] = prefix + key + ".wav";
    }
    return urls;
  }

  async function loadSampleBank(audioCtx, options) {
    const opts = options || {};
    const basePath = typeof opts.basePath === "string" && opts.basePath ? opts.basePath : RHYTHM_KIT_BASE_PATH;
    const fetchFn =
      typeof opts.fetchFn === "function"
        ? opts.fetchFn
        : typeof fetch === "function"
          ? fetch
          : null;

    if (decodedBankCache && audioCtx && !opts.bypassCache) {
      const byBase = decodedBankCache.get(audioCtx);
      if (byBase && byBase[basePath]) {
        return byBase[basePath];
      }
    }

    const fallbackBank = createProceduralSampleBank(audioCtx);
    const mergedBank = Object.assign({}, fallbackBank);
    const totalCount = INSTRUMENT_KEYS.length;

    if (!audioCtx || typeof audioCtx.decodeAudioData !== "function" || !fetchFn) {
      return {
        sampleBank: mergedBank,
        loadedCount: 0,
        fallbackCount: totalCount,
        totalCount: totalCount,
      };
    }

    const urls = getRhythmKitUrls(basePath);
    let loadedCount = 0;
    let fallbackCount = 0;

    await Promise.all(
      INSTRUMENT_KEYS.map(async function (key) {
        try {
          const res = await fetchFn(urls[key]);
          if (!res || !res.ok || typeof res.arrayBuffer !== "function") {
            fallbackCount++;
            return;
          }
          const arrayBuf = await res.arrayBuffer();
          if (!arrayBuf) {
            fallbackCount++;
            return;
          }
          const decoded = await audioCtx.decodeAudioData(arrayBuf);
          if (decoded) {
            mergedBank[key] = decoded;
            loadedCount++;
          } else {
            fallbackCount++;
          }
        } catch (_err) {
          fallbackCount++;
        }
      })
    );

    const result = {
      sampleBank: mergedBank,
      loadedCount: loadedCount,
      fallbackCount: fallbackCount,
      totalCount: totalCount,
    };

    if (decodedBankCache && audioCtx && loadedCount > 0) {
      let byBase = decodedBankCache.get(audioCtx);
      if (!byBase) {
        byBase = {};
        decodedBankCache.set(audioCtx, byBase);
      }
      byBase[basePath] = result;
    }

    return result;
  }

  function createSequencer(options) {
    const cfg = options || {};
    const setIntervalFn = typeof cfg.setIntervalFn === "function" ? cfg.setIntervalFn : setInterval;
    const clearIntervalFn = typeof cfg.clearIntervalFn === "function" ? cfg.clearIntervalFn : clearInterval;
    const lookaheadMs = Number.isFinite(cfg.lookaheadMs) ? Math.max(10, cfg.lookaheadMs) : LOOKAHEAD_MS;
    const scheduleAheadSec = Number.isFinite(cfg.scheduleAheadSec)
      ? Math.max(0.05, cfg.scheduleAheadSec)
      : SCHEDULE_AHEAD_SEC;
    const customSampleBank = cfg.sampleBank && typeof cfg.sampleBank === "object" ? cfg.sampleBank : null;

    let running = false;
    let timerId = null;
    let audioCtx = null;
    let destination = null;
    let busGain = null;
    let limiterNode = null;
    let sampleBank = null;
    let groove = GROOVES[0];
    let currentBpm = DEFAULT_BPM;
    let pendingBpm = null;
    let tempoMode = "surprise";
    let rngFn = Math.random;
    let onBeatCb = null;
    let onTempoChangeCb = null;
    let nextStepTimeSec = 0;
    let currentStep = 0;
    let barIndex = 0;
    let nextShiftBar = 2;
    let activeSources = [];

    function pickNextShiftOffset() {
      const r = Number(rngFn());
      const norm = Number.isFinite(r) ? Math.max(0, Math.min(0.999999, r)) : 0.5;
      return 2 + Math.floor(norm * 3); // 2, 3, or 4 bars
    }

    function pickDifferentTier(currentTierId) {
      const candidates = TIER_ORDER.filter(function (id) {
        return id !== currentTierId;
      });
      const r = Number(rngFn());
      const norm = Number.isFinite(r) ? Math.max(0, Math.min(0.999999, r)) : 0;
      const pickedId = candidates[Math.floor(norm * candidates.length)] || candidates[0];
      return TEMPO_TIERS[pickedId];
    }

    function playSample(key, whenSec, gainScale) {
      if (!audioCtx || !sampleBank || !sampleBank[key]) return;
      if (typeof audioCtx.createBufferSource !== "function") return;
      try {
        const src = audioCtx.createBufferSource();
        src.buffer = sampleBank[key];
        const target = busGain || destination || audioCtx.destination;
        if (typeof audioCtx.createGain === "function" && Number.isFinite(gainScale) && gainScale !== 1) {
          const g = audioCtx.createGain();
          if (g.gain) g.gain.value = gainScale;
          src.connect(g);
          g.connect(target);
        } else if (target) {
          src.connect(target);
        }
        activeSources.push(src);
        src.onended = function () {
          const idx = activeSources.indexOf(src);
          if (idx !== -1) activeSources.splice(idx, 1);
        };
        src.start(Math.max(0, whenSec));
      } catch (_err) {
        // Ignore scheduling errors in mock/headless audio contexts.
      }
    }

    function scheduleTransitionChime(whenSec, direction) {
      const notes = direction === "up"
        ? ["marimbaC4", "marimbaE4", "marimbaG4"]
        : ["marimbaG4", "marimbaE4", "marimbaC4"];
      for (let i = 0; i < notes.length; i++) {
        playSample(notes[i], whenSec + i * 0.06, 0.45);
      }
    }

    function scheduleStep(stepInBar, barNum, whenSec) {
      if (stepInBar === 0) {
        if (pendingBpm !== null) {
          const fromBpm = currentBpm;
          currentBpm = pendingBpm;
          pendingBpm = null;
          if (fromBpm !== currentBpm && onTempoChangeCb) {
            const tierObj = getTempoTierForBpm(currentBpm);
            onTempoChangeCb({
              fromBpm: fromBpm,
              toBpm: currentBpm,
              tier: tierObj.id,
              label: tierObj.label,
              critter: tierObj.critter,
              barIndex: barNum,
              direction: currentBpm > fromBpm ? "up" : "down",
            });
          }
        } else if (tempoMode === "surprise" && barNum > 0 && barNum >= nextShiftBar) {
          const fromBpm = currentBpm;
          const prevTier = getTempoTierForBpm(fromBpm);
          const nextTier = pickDifferentTier(prevTier.id);
          currentBpm = clampBpm(nextTier.bpm);
          nextShiftBar = barNum + pickNextShiftOffset();
          const direction = currentBpm > fromBpm ? "up" : "down";
          scheduleTransitionChime(whenSec, direction);
          if (onTempoChangeCb) {
            onTempoChangeCb({
              fromBpm: fromBpm,
              toBpm: currentBpm,
              tier: nextTier.id,
              label: nextTier.label,
              critter: nextTier.critter,
              barIndex: barNum,
              direction: direction,
            });
          }
        }
      }

      const instruments = (groove && groove.steps && groove.steps[stepInBar]) || [];
      const stepGain = computeStepGainScale(instruments.length);
      for (let i = 0; i < instruments.length; i++) {
        playSample(instruments[i], whenSec, stepGain);
      }

      if (stepInBar % STEPS_PER_BEAT === 0 && onBeatCb) {
        const beatIndex = Math.floor(stepInBar / STEPS_PER_BEAT);
        const tierObj = getTempoTierForBpm(currentBpm);
        onBeatCb({
          beatIndex: beatIndex,
          beatInBar: beatIndex + 1,
          barIndex: barNum,
          isBeatOne: beatIndex === 0,
          bpm: currentBpm,
          tier: tierObj.id,
          label: tierObj.label,
          scheduledTimeSec: whenSec,
        });
      }
    }

    function tickScheduler() {
      if (!running || !audioCtx || !Number.isFinite(audioCtx.currentTime)) return;
      if (audioCtx.state === "suspended" && typeof audioCtx.resume === "function") {
        try {
          const p = audioCtx.resume();
          if (p && typeof p.catch === "function") p.catch(function () {});
        } catch (_err) {}
      }
      if (audioCtx.state === "suspended") return;
      if (audioCtx.currentTime - nextStepTimeSec > MAX_LAG_SEC) {
        nextStepTimeSec = audioCtx.currentTime + 0.04;
        currentStep = 0;
        barIndex += 1;
      }
      const horizonSec = audioCtx.currentTime + scheduleAheadSec;
      let guard = 0;
      while (nextStepTimeSec <= horizonSec && guard < 64) {
        scheduleStep(currentStep, barIndex, nextStepTimeSec);
        const secPerStep = 60 / currentBpm / STEPS_PER_BEAT;
        nextStepTimeSec += secPerStep;
        currentStep += 1;
        if (currentStep >= STEPS_PER_BAR) {
          currentStep = 0;
          barIndex += 1;
        }
        guard += 1;
      }
    }

    function start(startOpts) {
      stop();
      const opts = startOpts || {};
      audioCtx = opts.audioCtx || null;
      destination = opts.destination || (audioCtx && audioCtx.destination) || null;
      if (audioCtx && typeof audioCtx.createGain === "function") {
        try {
          busGain = audioCtx.createGain();
          if (busGain.gain) busGain.gain.value = MASTER_GAIN;
          if (typeof audioCtx.createDynamicsCompressor === "function") {
            limiterNode = audioCtx.createDynamicsCompressor();
            if (limiterNode.threshold) limiterNode.threshold.value = -2;
            if (limiterNode.knee) limiterNode.knee.value = 6;
            if (limiterNode.ratio) limiterNode.ratio.value = 12;
            if (limiterNode.attack) limiterNode.attack.value = 0.003;
            if (limiterNode.release) limiterNode.release.value = 0.08;
            busGain.connect(limiterNode);
            if (destination) limiterNode.connect(destination);
          } else if (destination) {
            busGain.connect(destination);
          }
        } catch (_err) {
          busGain = null;
          limiterNode = null;
        }
      }
      groove = getGroove(opts.grooveId);
      currentBpm = clampBpm(opts.bpm !== undefined ? opts.bpm : groove.defaultBpm);
      pendingBpm = null;
      tempoMode = opts.tempoMode === "steady" ? "steady" : "surprise";
      rngFn = typeof opts.rng === "function" ? opts.rng : Math.random;
      onBeatCb = typeof opts.onBeat === "function" ? opts.onBeat : null;
      onTempoChangeCb = typeof opts.onTempoChange === "function" ? opts.onTempoChange : null;

      const generated = createProceduralSampleBank(audioCtx);
      sampleBank = customSampleBank ? Object.assign({}, generated, customSampleBank) : generated;

      currentStep = 0;
      barIndex = 0;
      nextShiftBar = pickNextShiftOffset();
      const baseNow = audioCtx && Number.isFinite(audioCtx.currentTime) ? audioCtx.currentTime : 0;
      nextStepTimeSec = baseNow + 0.04;
      running = true;

      tickScheduler();
      timerId = setIntervalFn(tickScheduler, lookaheadMs);
      return true;
    }

    function setBpm(nextBpm) {
      const clamped = clampBpm(nextBpm);
      if (running) {
        pendingBpm = clamped;
      } else {
        currentBpm = clamped;
      }
      return clamped;
    }

    function setSampleBank(nextBank) {
      if (!nextBank || typeof nextBank !== "object") return false;
      sampleBank = sampleBank ? Object.assign({}, sampleBank, nextBank) : Object.assign({}, nextBank);
      return true;
    }

    function stop() {
      running = false;
      if (timerId !== null) {
        clearIntervalFn(timerId);
        timerId = null;
      }
      for (let i = 0; i < activeSources.length; i++) {
        const src = activeSources[i];
        try {
          if (typeof src.stop === "function") src.stop();
        } catch (_err) {}
        try {
          if (typeof src.disconnect === "function") src.disconnect();
        } catch (_err) {}
      }
      activeSources = [];
      if (busGain) {
        try {
          if (typeof busGain.disconnect === "function") busGain.disconnect();
        } catch (_err) {}
        busGain = null;
      }
      if (limiterNode) {
        try {
          if (typeof limiterNode.disconnect === "function") limiterNode.disconnect();
        } catch (_err) {}
        limiterNode = null;
      }
      pendingBpm = null;
      // Intentionally do NOT close the shared audioCtx.
    }

    function getState() {
      const tierObj = getTempoTierForBpm(currentBpm);
      return {
        running: running,
        bpm: currentBpm,
        tier: tierObj.id,
        label: tierObj.label,
        tempoMode: tempoMode,
        grooveId: groove.id,
        grooveName: groove.name,
        barIndex: barIndex,
      };
    }

    return {
      start: start,
      stop: stop,
      setBpm: setBpm,
      setSampleBank: setSampleBank,
      tickScheduler: tickScheduler,
      getState: getState,
      listGrooves: listGrooves,
    };
  }

  return {
    MIN_BPM: MIN_BPM,
    MAX_BPM: MAX_BPM,
    DEFAULT_BPM: DEFAULT_BPM,
    MASTER_GAIN: MASTER_GAIN,
    MAX_LAG_SEC: MAX_LAG_SEC,
    RHYTHM_KIT_BASE_PATH: RHYTHM_KIT_BASE_PATH,
    TEMPO_TIERS: TEMPO_TIERS,
    INSTRUMENT_KEYS: INSTRUMENT_KEYS,
    GROOVES: GROOVES,
    computeStepGainScale: computeStepGainScale,
    clampBpm: clampBpm,
    getTempoTierForBpm: getTempoTierForBpm,
    listGrooves: listGrooves,
    getGroove: getGroove,
    getRhythmKitUrls: getRhythmKitUrls,
    createProceduralSampleBank: createProceduralSampleBank,
    loadSampleBank: loadSampleBank,
    createSequencer: createSequencer,
  };
});
