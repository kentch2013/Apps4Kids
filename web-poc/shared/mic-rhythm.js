(function (root, factory) {
  const api = factory(root);
  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  }
  if (root) {
    root.Apps4KidsMicRhythm = api;
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function (root) {
  "use strict";

  const DEFAULT_SENSITIVITY = 0.6;
  const MIN_SENSITIVITY = 0.2;
  const MAX_SENSITIVITY = 1.0;
  const DEFAULT_COOLDOWN_MS = 180;
  const DEFAULT_MIN_RMS = 0.04;
  const NOISE_FLOOR_ALPHA = 0.08;
  const BLUETOOTH_LABEL_RE = /bluetooth|hands[- ]?free|hfp|headset|airpods|earbuds|buds|bose|sony\s*wh|jabra|beats/i;
  const PREFERRED_LOCAL_MIC_RE = /built[- ]?in|internal|microphone\s*array|array|usb|realtek|macbook|laptop|webcam|studio|yeti|blue/i;

  function isBluetoothAudioDevice(device) {
    if (!device || typeof device.label !== "string") return false;
    return BLUETOOTH_LABEL_RE.test(device.label);
  }

  function isPreferredLocalMic(device) {
    if (!device || typeof device.label !== "string") return false;
    if (isBluetoothAudioDevice(device)) return false;
    return PREFERRED_LOCAL_MIC_RE.test(device.label);
  }

  function selectPreferredMicDevice(devices, preferredDeviceId) {
    if (!Array.isArray(devices) || devices.length === 0) return null;
    const inputs = devices.filter(function (d) {
      return d && d.kind === "audioinput" && typeof d.deviceId === "string" && d.deviceId.length > 0;
    });
    if (inputs.length === 0) return null;

    if (typeof preferredDeviceId === "string" && preferredDeviceId.trim().length > 0) {
      const target = preferredDeviceId.trim();
      for (let i = 0; i < inputs.length; i++) {
        if (inputs[i].deviceId === target) return inputs[i];
      }
    }

    const concrete = inputs.filter(function (d) {
      return d.deviceId !== "default" && d.deviceId !== "communications";
    });
    const candidates = concrete.length > 0 ? concrete : inputs;
    const labeled = candidates.filter(function (d) {
      return typeof d.label === "string" && d.label.trim().length > 0;
    });
    if (labeled.length === 0) return null;

    const nonBt = labeled.filter(function (d) {
      return !isBluetoothAudioDevice(d);
    });
    if (nonBt.length === 0) return null;

    for (let i = 0; i < nonBt.length; i++) {
      if (isPreferredLocalMic(nonBt[i])) return nonBt[i];
    }
    return nonBt[0];
  }

  async function listAudioInputDevices(navObj) {
    const nav = navObj || (root && root.navigator);
    if (!nav || !nav.mediaDevices || typeof nav.mediaDevices.enumerateDevices !== "function") {
      return [];
    }
    try {
      const devices = await nav.mediaDevices.enumerateDevices();
      if (!Array.isArray(devices)) return [];
      const seen = {};
      const out = [];
      for (let i = 0; i < devices.length; i++) {
        const d = devices[i];
        if (!d || d.kind !== "audioinput" || typeof d.deviceId !== "string" || !d.deviceId) continue;
        if (d.deviceId === "default" || d.deviceId === "communications") continue;
        if (seen[d.deviceId]) continue;
        seen[d.deviceId] = true;
        out.push({
          deviceId: d.deviceId,
          label: typeof d.label === "string" && d.label.trim() ? d.label.trim() : "Microphone " + (out.length + 1),
          isBluetooth: isBluetoothAudioDevice(d),
        });
      }
      return out;
    } catch (_err) {
      return [];
    }
  }

  function clampSensitivity(val) {
    const num = Number(val);
    if (!Number.isFinite(num)) return DEFAULT_SENSITIVITY;
    return Math.max(MIN_SENSITIVITY, Math.min(MAX_SENSITIVITY, num));
  }

  function computeThresholdMultiplier(sensitivity) {
    const s = clampSensitivity(sensitivity);
    return 4.2 - (s - 0.2) * 3.0;
  }

  function createOnsetDetector(opts) {
    const cfg = opts || {};
    let sensitivity = clampSensitivity(cfg.sensitivity);
    const cooldownMs = Number.isFinite(cfg.cooldownMs) ? Math.max(0, cfg.cooldownMs) : DEFAULT_COOLDOWN_MS;
    const minRms = Number.isFinite(cfg.minRms) ? Math.max(0, cfg.minRms) : DEFAULT_MIN_RMS;

    let noiseFloor = 0;
    let initialized = false;
    let lastTriggerMs = -Infinity;

    function processFrame(frame) {
      const f = frame || {};
      const timestampMs = Number.isFinite(f.timestampMs) ? f.timestampMs : 0;
      const highEnergy = Math.max(0, Number(f.highEnergy) || 0);
      const lowEnergy = Math.max(0, Number(f.lowEnergy) || 0);
      const weightedLow = lowEnergy * 0.9;
      const energy = Math.max(highEnergy, weightedLow);
      const band = highEnergy >= weightedLow ? "clap" : "stomp";
      const multiplier = computeThresholdMultiplier(sensitivity);

      if (!initialized) {
        noiseFloor = energy;
        initialized = true;
        return {
          triggered: false,
          timestampMs: timestampMs,
          energy: energy,
          band: band,
          noiseFloor: noiseFloor,
          threshold: Math.max(minRms, noiseFloor * multiplier),
        };
      }

      const threshold = Math.max(minRms, noiseFloor * multiplier);
      const cooledDown = timestampMs - lastTriggerMs >= cooldownMs;
      const triggered = energy > threshold && cooledDown;

      if (triggered) {
        lastTriggerMs = timestampMs;
      } else {
        noiseFloor = noiseFloor * (1 - NOISE_FLOOR_ALPHA) + energy * NOISE_FLOOR_ALPHA;
      }

      return {
        triggered: triggered,
        timestampMs: timestampMs,
        energy: energy,
        band: band,
        noiseFloor: noiseFloor,
        threshold: threshold,
      };
    }

    function setSensitivity(val) {
      sensitivity = clampSensitivity(val);
      return sensitivity;
    }

    function reset() {
      noiseFloor = 0;
      initialized = false;
      lastTriggerMs = -Infinity;
    }

    function getState() {
      return {
        sensitivity: sensitivity,
        cooldownMs: cooldownMs,
        minRms: minRms,
        noiseFloor: noiseFloor,
        lastTriggerMs: lastTriggerMs,
      };
    }

    return {
      processFrame: processFrame,
      setSensitivity: setSensitivity,
      reset: reset,
      getState: getState,
    };
  }

  function createMicRhythmListener(opts) {
    const cfg = opts || {};
    const onClap = typeof cfg.onClap === "function" ? cfg.onClap : function () {};
    const onLevel = typeof cfg.onLevel === "function" ? cfg.onLevel : function () {};
    const onError = typeof cfg.onError === "function" ? cfg.onError : function () {};
    const detector = createOnsetDetector({
      sensitivity: cfg.sensitivity,
      cooldownMs: cfg.cooldownMs,
      minRms: cfg.minRms,
    });

    let active = false;
    let sessionToken = 0;
    let audioSessionActivated = false;
    let rafId = null;
    let stream = null;
    let ownsStream = false;
    let audioCtx = null;
    let ownsAudioCtx = false;
    let sourceNode = null;
    let analyserNode = null;
    let muteSinkNode = null;
    let freqData = null;

    function setAudioSessionPlayAndRecord(navObj) {
      try {
        const nav = navObj || (root && root.navigator);
        if (nav && nav.audioSession && typeof nav.audioSession === "object") {
          nav.audioSession.type = "play-and-record";
        }
      } catch (_audioSessionErr) {}
    }

    function resetAudioSessionAfterStop(navObj) {
      try {
        const nav = navObj || (root && root.navigator);
        if (nav && nav.audioSession && typeof nav.audioSession === "object") {
          nav.audioSession.type = "playback";
          nav.audioSession.type = "auto";
        }
      } catch (_audioSessionErr) {}
    }

    function stopMediaStreamTracks(mediaStream) {
      if (!mediaStream) return;
      try {
        const tracks =
          typeof mediaStream.getTracks === "function"
            ? mediaStream.getTracks()
            : typeof mediaStream.getAudioTracks === "function"
              ? mediaStream.getAudioTracks()
              : [];
        tracks.forEach(function (track) {
          if (track && typeof track.stop === "function") {
            track.stop();
          }
        });
      } catch (_stopErr) {}
    }

    function computeBandEnergies(bins, sampleRate, fftSize) {
      const binHz = sampleRate / fftSize;
      let lowSum = 0;
      let lowCount = 0;
      let highSum = 0;
      let highCount = 0;
      for (let i = 1; i < bins.length; i++) {
        const hz = i * binHz;
        const norm = bins[i] / 255;
        if (hz < 250) {
          lowSum += norm * norm;
          lowCount++;
        } else if (hz > 800) {
          highSum += norm * norm;
          highCount++;
        }
      }
      return {
        lowEnergy: lowCount > 0 ? Math.sqrt(lowSum / lowCount) : 0,
        highEnergy: highCount > 0 ? Math.sqrt(highSum / highCount) : 0,
      };
    }

    function loop() {
      if (!active || !analyserNode || !freqData || !audioCtx) return;
      analyserNode.getByteFrequencyData(freqData);
      const bands = computeBandEnergies(freqData, audioCtx.sampleRate || 48000, analyserNode.fftSize || 512);
      const nowMs = root && root.performance && typeof root.performance.now === "function"
        ? root.performance.now()
        : Date.now();
      const res = detector.processFrame({
        timestampMs: nowMs,
        highEnergy: bands.highEnergy,
        lowEnergy: bands.lowEnergy,
      });
      onLevel(res.energy);
      if (res.triggered) {
        onClap(res);
      }
      if (active && root && typeof root.requestAnimationFrame === "function") {
        rafId = root.requestAnimationFrame(loop);
      }
    }

    async function start(startOptions) {
      if (active) return { started: true };
      const myToken = ++sessionToken;
      const sOpts = startOptions || {};
      const externalCtx = sOpts.audioCtx || null;
      const externalStream = sOpts.mediaStream || null;
      const nav = root && root.navigator;
      const AudioCtxCtor = root && (root.AudioContext || root.webkitAudioContext);
      const canAcquireMic =
        Boolean(externalStream) ||
        Boolean(nav && nav.mediaDevices && typeof nav.mediaDevices.getUserMedia === "function");
      const canCreateCtx = Boolean(externalCtx) || Boolean(AudioCtxCtor);
      if (!canAcquireMic || !canCreateCtx) {
        onError(new Error("Microphone unavailable in this environment"));
        return { started: false, reason: "unavailable" };
      }

      let resolvedDeviceId = "";
      let acquiredStream = null;
      let acquiredOwned = false;
      try {
        if (externalStream) {
          acquiredStream = externalStream;
          acquiredOwned = false;
        } else {
          const hasExplicitDeviceId = typeof sOpts.deviceId === "string" && sOpts.deviceId.trim().length > 0;
          if (hasExplicitDeviceId) {
            resolvedDeviceId = sOpts.deviceId.trim();
          } else if (
            sOpts.preferNonBluetooth !== false &&
            nav &&
            nav.mediaDevices &&
            typeof nav.mediaDevices.enumerateDevices === "function"
          ) {
            try {
              const enumerated = await nav.mediaDevices.enumerateDevices();
              if (myToken !== sessionToken) {
                return { started: false, reason: "aborted" };
              }
              const picked = selectPreferredMicDevice(enumerated, "");
              if (picked && picked.deviceId) {
                resolvedDeviceId = picked.deviceId;
              }
            } catch (_enumErr) {}
          }

          if (myToken !== sessionToken) {
            return { started: false, reason: "aborted" };
          }

          setAudioSessionPlayAndRecord(nav);
          audioSessionActivated = true;

          const fallbackAudioConstraints = {
            echoCancellation: false,
            noiseSuppression: false,
            autoGainControl: false,
          };
          const baseAudioConstraints = {
            echoCancellation: false,
            noiseSuppression: false,
            autoGainControl: false,
            voiceIsolation: false,
          };
          const audioConstraints = resolvedDeviceId
            ? Object.assign({}, baseAudioConstraints, { deviceId: { ideal: resolvedDeviceId } })
            : baseAudioConstraints;

          async function acquireWithConstraintFallback(primaryAudio) {
            try {
              return await nav.mediaDevices.getUserMedia({ audio: primaryAudio });
            } catch (gumErr) {
              if (myToken !== sessionToken) {
                throw gumErr;
              }
              const errName = gumErr && gumErr.name ? String(gumErr.name) : "";
              if (resolvedDeviceId && (errName === "OverconstrainedError" || errName === "NotFoundError")) {
                resolvedDeviceId = "";
                try {
                  return await nav.mediaDevices.getUserMedia({ audio: baseAudioConstraints });
                } catch (baseErr) {
                  if (myToken !== sessionToken) {
                    throw baseErr;
                  }
                  const baseErrName = baseErr && baseErr.name ? String(baseErr.name) : "";
                  if (baseErrName === "OverconstrainedError" || baseErrName === "TypeError") {
                    return await nav.mediaDevices.getUserMedia({ audio: fallbackAudioConstraints });
                  }
                  throw baseErr;
                }
              }
              if (errName === "OverconstrainedError" || errName === "TypeError") {
                const retryConstraints = resolvedDeviceId
                  ? Object.assign({}, fallbackAudioConstraints, { deviceId: { ideal: resolvedDeviceId } })
                  : fallbackAudioConstraints;
                return await nav.mediaDevices.getUserMedia({ audio: retryConstraints });
              }
              throw gumErr;
            }
          }

          try {
            acquiredStream = await acquireWithConstraintFallback(audioConstraints);
          } catch (gumErr) {
            if (myToken !== sessionToken) {
              return { started: false, reason: "aborted" };
            }
            throw gumErr;
          }
          acquiredOwned = true;

          if (myToken !== sessionToken) {
            stopMediaStreamTracks(acquiredStream);
            return { started: false, reason: "aborted" };
          }

          if (
            !hasExplicitDeviceId &&
            sOpts.preferNonBluetooth !== false &&
            acquiredStream &&
            nav &&
            nav.mediaDevices &&
            typeof nav.mediaDevices.enumerateDevices === "function"
          ) {
            try {
              const audioTracks =
                typeof acquiredStream.getAudioTracks === "function"
                  ? acquiredStream.getAudioTracks()
                  : typeof acquiredStream.getTracks === "function"
                    ? acquiredStream.getTracks()
                    : [];
              const activeTrack = audioTracks && audioTracks.length > 0 ? audioTracks[0] : null;
              const activeLabel = activeTrack && typeof activeTrack.label === "string" ? activeTrack.label : "";
              if (activeLabel && isBluetoothAudioDevice({ label: activeLabel })) {
                const postGrantDevices = await nav.mediaDevices.enumerateDevices();
                if (myToken !== sessionToken) {
                  stopMediaStreamTracks(acquiredStream);
                  return { started: false, reason: "aborted" };
                }
                const nonBtDevice = selectPreferredMicDevice(postGrantDevices, "");
                if (nonBtDevice && nonBtDevice.deviceId && nonBtDevice.deviceId !== resolvedDeviceId) {
                  stopMediaStreamTracks(acquiredStream);
                  try {
                    acquiredStream = await nav.mediaDevices.getUserMedia({
                      audio: Object.assign({}, baseAudioConstraints, {
                        deviceId: { ideal: nonBtDevice.deviceId },
                      }),
                    });
                    resolvedDeviceId = nonBtDevice.deviceId;
                  } catch (_reopenErr) {
                    if (myToken !== sessionToken) {
                      return { started: false, reason: "aborted" };
                    }
                    resolvedDeviceId = "";
                    acquiredStream = await nav.mediaDevices.getUserMedia({ audio: baseAudioConstraints });
                  }
                  if (myToken !== sessionToken) {
                    stopMediaStreamTracks(acquiredStream);
                    return { started: false, reason: "aborted" };
                  }
                }
              }
            } catch (_escapeErr) {}
          }
        }

        if (myToken !== sessionToken) {
          if (acquiredOwned) stopMediaStreamTracks(acquiredStream);
          return { started: false, reason: "aborted" };
        }

        stream = acquiredStream;
        ownsStream = acquiredOwned;

        if (externalCtx) {
          audioCtx = externalCtx;
          ownsAudioCtx = false;
        } else {
          audioCtx = new AudioCtxCtor();
          ownsAudioCtx = true;
        }
        if (audioCtx.state === "suspended" && typeof audioCtx.resume === "function") {
          await audioCtx.resume();
          if (myToken !== sessionToken) {
            stop();
            return { started: false, reason: "aborted" };
          }
        }
        sourceNode = audioCtx.createMediaStreamSource(stream);
        analyserNode = audioCtx.createAnalyser();
        analyserNode.fftSize = 512;
        analyserNode.smoothingTimeConstant = 0.2;
        sourceNode.connect(analyserNode);
        if (typeof audioCtx.createGain === "function" && audioCtx.destination) {
          muteSinkNode = audioCtx.createGain();
          if (muteSinkNode && muteSinkNode.gain) {
            muteSinkNode.gain.value = 0;
          }
          if (typeof analyserNode.connect === "function") {
            analyserNode.connect(muteSinkNode);
          }
          if (muteSinkNode && typeof muteSinkNode.connect === "function") {
            muteSinkNode.connect(audioCtx.destination);
          }
        }
        freqData = new Uint8Array(analyserNode.frequencyBinCount);
        detector.reset();
        active = true;
        if (root && typeof root.requestAnimationFrame === "function") {
          rafId = root.requestAnimationFrame(loop);
        }
        return { started: true, deviceId: resolvedDeviceId || null, ownsAudioCtx: ownsAudioCtx };
      } catch (err) {
        if (acquiredOwned && acquiredStream) {
          stopMediaStreamTracks(acquiredStream);
        }
        if (myToken !== sessionToken) {
          return { started: false, reason: "aborted" };
        }
        stop();
        onError(err);
        return { started: false, reason: err && err.message ? err.message : "mic_error" };
      }
    }

    function stop() {
      sessionToken += 1;
      active = false;
      if (rafId !== null && root && typeof root.cancelAnimationFrame === "function") {
        root.cancelAnimationFrame(rafId);
      }
      rafId = null;
      if (sourceNode) {
        try {
          sourceNode.disconnect();
        } catch (_e) {}
        sourceNode = null;
      }
      if (muteSinkNode) {
        try {
          muteSinkNode.disconnect();
        } catch (_e) {}
        muteSinkNode = null;
      }
      if (analyserNode) {
        try {
          analyserNode.disconnect();
        } catch (_e) {}
        analyserNode = null;
      }
      if (stream) {
        if (ownsStream) {
          try {
            stream.getTracks().forEach(function (track) {
              track.stop();
            });
          } catch (_e) {}
        }
        stream = null;
        ownsStream = false;
      }
      if (audioCtx) {
        if (ownsAudioCtx) {
          try {
            audioCtx.close();
          } catch (_e) {}
        }
        audioCtx = null;
        ownsAudioCtx = false;
      }
      freqData = null;
      if (audioSessionActivated) {
        audioSessionActivated = false;
        resetAudioSessionAfterStop(root && root.navigator);
      }
    }

    function setSensitivity(val) {
      return detector.setSensitivity(val);
    }

    return {
      start: start,
      stop: stop,
      setSensitivity: setSensitivity,
      isActive: function () {
        return active;
      },
    };
  }

  return {
    DEFAULT_SENSITIVITY: DEFAULT_SENSITIVITY,
    DEFAULT_COOLDOWN_MS: DEFAULT_COOLDOWN_MS,
    DEFAULT_MIN_RMS: DEFAULT_MIN_RMS,
    NOISE_FLOOR_ALPHA: NOISE_FLOOR_ALPHA,
    isBluetoothAudioDevice: isBluetoothAudioDevice,
    isPreferredLocalMic: isPreferredLocalMic,
    selectPreferredMicDevice: selectPreferredMicDevice,
    listAudioInputDevices: listAudioInputDevices,
    computeThresholdMultiplier: computeThresholdMultiplier,
    createOnsetDetector: createOnsetDetector,
    createMicRhythmListener: createMicRhythmListener,
  };
});
