(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory(root);
  } else {
    root.Apps4KidsAudioEngine = factory(root);
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function (root) {
  "use strict";

  function clampVolume(level) {
    const num = Number(level);
    if (!Number.isFinite(num)) return 1.0;
    return Math.max(0, Math.min(1, num));
  }

  function createAudioEngine(options) {
    const opts = options || {};
    const fetchFn =
      typeof opts.fetchFn === "function"
        ? opts.fetchFn
        : root && typeof root.fetch === "function"
          ? root.fetch.bind(root)
          : null;
    const AudioCtor =
      typeof opts.AudioCtor === "function"
        ? opts.AudioCtor
        : root && typeof root.Audio === "function"
          ? root.Audio
          : null;
    const AudioContextCtor =
      typeof opts.AudioContextCtor === "function"
        ? opts.AudioContextCtor
        : root && (root.AudioContext || root.webkitAudioContext);
    const basePath = typeof opts.basePath === "string" ? opts.basePath : "../";

    let audioCtx = null;
    let masterGain = null;
    let sfxBuffers = {};
    let activeAudioEl = null;
    let activeAudioFinish = null;
    let masterVolume = 1.0;
    let isDucked = false;

    function applyGain() {
      if (masterGain && masterGain.gain) {
        masterGain.gain.value = isDucked ? masterVolume * 0.35 : masterVolume;
      }
    }

    function isContextResumable(ctx) {
      return Boolean(
        ctx &&
        (ctx.state === "suspended" || ctx.state === "interrupted") &&
        typeof ctx.resume === "function"
      );
    }

    async function ensureContext() {
      if (!audioCtx) {
        if (!AudioContextCtor) return null;
        audioCtx = new AudioContextCtor();
      }
      if (!masterGain && typeof audioCtx.createGain === "function") {
        masterGain = audioCtx.createGain();
        applyGain();
        if (typeof masterGain.connect === "function" && audioCtx.destination) {
          masterGain.connect(audioCtx.destination);
        }
      }
      if (isContextResumable(audioCtx)) {
        try {
          await audioCtx.resume();
        } catch (_resumeErr) {
          // Best-effort resume; iOS Safari may require a fresh user gesture after interruption
        }
      }
      return audioCtx;
    }

    async function suspendContext() {
      if (audioCtx && audioCtx.state === "running" && typeof audioCtx.suspend === "function") {
        try {
          await audioCtx.suspend();
        } catch (_suspendErr) {}
      }
    }

    function getContext() {
      return audioCtx;
    }

    function getMasterGain() {
      return masterGain;
    }

    function getMasterVolume() {
      return masterVolume;
    }

    function setMasterVolume(level) {
      masterVolume = clampVolume(level);
      applyGain();
    }

    function setMusicDucking(ducked) {
      isDucked = Boolean(ducked);
      applyGain();
    }

    async function predecodeSfx(assetsManifest) {
      sfxBuffers = {};
      if (!audioCtx || typeof audioCtx.decodeAudioData !== "function") return;
      if (!assetsManifest || !assetsManifest.sfx || !fetchFn) return;

      const entries = Object.keys(assetsManifest.sfx);
      await Promise.all(
        entries.map(async function (key) {
          const meta = assetsManifest.sfx[key];
          if (!meta || !meta.path) return;
          try {
            const res = await fetchFn(basePath + meta.path);
            if (!res || !res.ok) return;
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
        if (!relPath || !AudioCtor) {
          resolve();
          return;
        }
        if (activeAudioFinish) {
          const prevFinish = activeAudioFinish;
          activeAudioFinish = null;
          prevFinish();
        }
        const audio = new AudioCtor(basePath + relPath);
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
        if (typeof audio.addEventListener === "function") {
          audio.addEventListener("ended", finish, { once: true });
          audio.addEventListener("error", finish, { once: true });
        }
        const p = audio.play();
        if (p && typeof p.catch === "function") {
          p.catch(finish);
        }
      });
    }

    function playSfx(key, assetsManifest) {
      if (audioCtx && sfxBuffers[key]) {
        if (audioCtx.state !== "running" && typeof audioCtx.resume === "function") {
          try {
            const resumePromise = audioCtx.resume();
            if (resumePromise && typeof resumePromise.catch === "function") {
              resumePromise.catch(function () {});
            }
          } catch (_resumeErr) {}
        }
        try {
          const src = audioCtx.createBufferSource();
          src.buffer = sfxBuffers[key];
          src.connect(masterGain || audioCtx.destination);
          src.start(0);
          return true;
        } catch (_err) {
          // Fallback below
        }
      }
      if (!AudioCtor || !assetsManifest || !assetsManifest.sfx || !assetsManifest.sfx[key]) {
        return false;
      }
      const audio = new AudioCtor(basePath + assetsManifest.sfx[key].path);
      audio.volume = masterVolume;
      if (masterVolume === 0) {
        return true;
      }
      const p = audio.play();
      if (p && typeof p.catch === "function") {
        p.catch(function () {});
      }
      return true;
    }

    async function playSequence(audioSequence, assetsManifest, hooks) {
      if (!Array.isArray(audioSequence) || audioSequence.length === 0) return false;
      const cfg = hooks || {};
      const isCancelled = typeof cfg.isCancelled === "function" ? cfg.isCancelled : function () { return false; };
      const onGateChange = typeof cfg.onGateChange === "function" ? cfg.onGateChange : null;

      if (onGateChange) onGateChange(true);
      for (const token of audioSequence) {
        if (isCancelled()) return false;
        if (typeof token !== "string") continue;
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
      if (isCancelled()) return false;
      if (onGateChange) onGateChange(false);
      return true;
    }

    function stopPlayback() {
      if (activeAudioEl) {
        try {
          activeAudioEl.pause();
        } catch (_err) {}
        activeAudioEl = null;
      }
      if (activeAudioFinish) {
        const finishFn = activeAudioFinish;
        activeAudioFinish = null;
        finishFn();
      }
    }

    function close() {
      stopPlayback();
      sfxBuffers = {};
      if (masterGain) {
        try {
          masterGain.disconnect();
        } catch (_err) {}
        masterGain = null;
      }
      if (audioCtx) {
        try {
          audioCtx.close();
        } catch (_err) {}
        audioCtx = null;
      }
    }

    return {
      ensureContext: ensureContext,
      suspendContext: suspendContext,
      getContext: getContext,
      getMasterGain: getMasterGain,
      getMasterVolume: getMasterVolume,
      setMasterVolume: setMasterVolume,
      setMusicDucking: setMusicDucking,
      predecodeSfx: predecodeSfx,
      playSfx: playSfx,
      playAudioRel: playAudioRel,
      playSequence: playSequence,
      stopPlayback: stopPlayback,
      close: close,
    };
  }

  return {
    createAudioEngine: createAudioEngine,
  };
});
