(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory(root);
  } else {
    root.Apps4KidsVoiceController = factory(root);
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function (root) {
  "use strict";

  const DEFAULT_WORKLET_URL = "./spike-voice/pcm-worklet.js";
  const DEFAULT_MODEL_URL = "./spike-voice/vendor/vosk/vosk-model-small-en-us-0.15.tar.gz";
  const DEFAULT_SCRIPT_URL = "./spike-voice/vendor/vosk/vosk.js";
  const DEFAULT_FRAME_SIZE = 4096;
  const VAD_HANGOVER_FRAMES = 6;
  const loadedWorkletModulesByCtx = typeof WeakMap === "function" ? new WeakMap() : null;

  function createVoiceController(options) {
    const opts = options || {};
    const calMod = opts.calMod || (root && root.Apps4KidsCalibration) || null;
    const resamplerMod = opts.resamplerMod || (root && root.Apps4KidsResampler) || null;
    const voskAdapterMod = opts.voskAdapterMod || (root && root.Apps4KidsVoskAdapter) || null;
    const workletUrl = opts.workletUrl || DEFAULT_WORKLET_URL;
    const modelUrl = opts.modelUrl || DEFAULT_MODEL_URL;
    const scriptUrl = opts.scriptUrl || DEFAULT_SCRIPT_URL;
    const nowFn =
      typeof opts.nowFn === "function"
        ? opts.nowFn
        : function () {
            return root && root.performance && typeof root.performance.now === "function"
              ? root.performance.now()
              : Date.now();
          };
    const onMeterLevel = typeof opts.onMeterLevel === "function" ? opts.onMeterLevel : function () {};
    const onStageAComplete =
      typeof opts.onStageAComplete === "function" ? opts.onStageAComplete : function () {};
    const shouldFeedRecognizer =
      typeof opts.shouldFeedRecognizer === "function"
        ? opts.shouldFeedRecognizer
        : function () {
            return true;
          };

    let mediaStream = null;
    let sourceNode = null;
    let captureNode = null;
    let silentGain = null;
    let reusableBuf16 = null;
    let activeAudioCtx = null;
    let recognizer = null;
    let voicePhase = "idle"; // idle | stageA | stageB | playing
    let gated = false;
    let stageAFrames = [];
    let stageAStart = 0;
    let vadThreshold = 0.02;
    let vadHangoverFrames = 0;
    let stageBSession = null;
    let audioSessionActivated = false;

    function getNavigatorObj() {
      return opts.navigatorObj || (root && root.navigator) || null;
    }

    function setAudioSessionPlayAndRecord() {
      try {
        const nav = getNavigatorObj();
        if (nav && nav.audioSession && typeof nav.audioSession === "object") {
          nav.audioSession.type = "play-and-record";
        }
      } catch (_audioSessionErr) {}
    }

    function resetAudioSessionAfterStop() {
      try {
        const nav = getNavigatorObj();
        if (nav && nav.audioSession && typeof nav.audioSession === "object") {
          nav.audioSession.type = "playback";
          nav.audioSession.type = "auto";
        }
      } catch (_audioSessionErr) {}
    }

    function getUserMediaFn() {
      if (typeof opts.getUserMediaFn === "function") {
        return opts.getUserMediaFn;
      }
      const nav = root && root.navigator;
      if (nav && nav.mediaDevices && typeof nav.mediaDevices.getUserMedia === "function") {
        return function (constraints) {
          return nav.mediaDevices.getUserMedia(constraints);
        };
      }
      return null;
    }

    function getAudioWorkletNodeCtor() {
      if (typeof opts.AudioWorkletNodeCtor === "function") {
        return opts.AudioWorkletNodeCtor;
      }
      return root && typeof root.AudioWorkletNode === "function" ? root.AudioWorkletNode : null;
    }

    async function unlockMic(constraints) {
      const gum = getUserMediaFn();
      if (!gum) {
        throw new Error("Microphone unavailable in this environment");
      }
      const micConstraints = constraints || {
        audio: {
          channelCount: 1,
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      };
      setAudioSessionPlayAndRecord();
      audioSessionActivated = true;
      try {
        const localStream = await gum(micConstraints);
        mediaStream = localStream;
        return localStream;
      } catch (err) {
        if (audioSessionActivated) {
          audioSessionActivated = false;
          resetAudioSessionAfterStop();
        }
        throw err;
      }
    }

    function getMediaStream() {
      return mediaStream;
    }

    function setMediaStream(stream) {
      mediaStream = stream || null;
    }

    function getRecognizer() {
      return recognizer;
    }

    function setPhase(nextPhase) {
      voicePhase = nextPhase || "idle";
      return voicePhase;
    }

    function getPhase() {
      return voicePhase;
    }

    function setGated(isGated) {
      gated = Boolean(isGated);
      return gated;
    }

    function isGated() {
      return gated;
    }

    function getVadThreshold() {
      return vadThreshold;
    }

    function getStageBSession() {
      return stageBSession;
    }

    function startStageA() {
      voicePhase = "stageA";
      stageAFrames = [];
      stageAStart = nowFn();
      stageBSession = null;
      return voicePhase;
    }

    function startStageB() {
      stageBSession =
        calMod && typeof calMod.createStageBSession === "function"
          ? calMod.createStageBSession()
          : null;
      voicePhase = "stageB";
      return stageBSession;
    }

    function processAudioFrame(input, audioCtxOverride) {
      if (!input || !input.length) return;
      const ctx = audioCtxOverride || activeAudioCtx;

      let frameStats = null;
      if (calMod && typeof calMod.analyzeFrame === "function") {
        frameStats = calMod.analyzeFrame(input);
        const pct = Math.min(100, Math.round(frameStats.rms * 400));
        onMeterLevel(pct, frameStats);
      }

      if (voicePhase === "stageA" && calMod) {
        stageAFrames.push(new Float32Array(input));
        const stageADuration =
          typeof calMod.STAGE_A_DURATION_MS === "number" ? calMod.STAGE_A_DURATION_MS : 2000;
        if (nowFn() - stageAStart >= stageADuration) {
          const res = calMod.computeStageAResult(stageAFrames);
          vadThreshold = res.vadThresholdRms;
          stageBSession = calMod.createStageBSession();
          voicePhase = "stageB";
          onStageAComplete(res, stageBSession);
        }
        return;
      }

      if (
        (voicePhase === "stageB" || voicePhase === "playing") &&
        !gated &&
        recognizer &&
        recognizer.mode === "vosk-wasm" &&
        ctx &&
        resamplerMod &&
        typeof resamplerMod.downsampleFloat32 === "function" &&
        shouldFeedRecognizer()
      ) {
        let shouldAcceptByVad = true;
        if (frameStats && typeof frameStats.rms === "number") {
          if (frameStats.rms >= vadThreshold) {
            vadHangoverFrames = VAD_HANGOVER_FRAMES;
            shouldAcceptByVad = true;
          } else if (vadHangoverFrames > 0) {
            vadHangoverFrames -= 1;
            shouldAcceptByVad = true;
          } else {
            shouldAcceptByVad = false;
          }
        }
        if (!shouldAcceptByVad) {
          return;
        }
        const downsampled = resamplerMod.downsampleFloat32(input, ctx.sampleRate, 16000);
        if (downsampled && downsampled.length > 0) {
          if (!reusableBuf16 || reusableBuf16.length !== downsampled.length) {
            reusableBuf16 = ctx.createBuffer(1, downsampled.length, 16000);
          }
          reusableBuf16.copyToChannel(downsampled, 0);
          recognizer.acceptWaveform(reusableBuf16);
        }
      }
    }

    function disconnectCapture() {
      if (captureNode) {
        try {
          captureNode.disconnect();
        } catch (_e) {}
        captureNode = null;
      }
      if (sourceNode) {
        try {
          sourceNode.disconnect();
        } catch (_e) {}
        sourceNode = null;
      }
      if (silentGain) {
        try {
          silentGain.disconnect();
        } catch (_e) {}
        silentGain = null;
      }
      vadHangoverFrames = 0;
      reusableBuf16 = null;
      activeAudioCtx = null;
    }

    async function attachCapture(audioCtx, streamOrSource, frameSize) {
      if (!audioCtx || !streamOrSource) {
        return { mode: "none", frameSize: frameSize || DEFAULT_FRAME_SIZE };
      }
      disconnectCapture();
      activeAudioCtx = audioCtx;
      const captureFrameSize =
        typeof frameSize === "number" && frameSize > 0 ? frameSize : DEFAULT_FRAME_SIZE;

      const source =
        typeof streamOrSource.connect === "function" &&
        typeof streamOrSource.getTracks !== "function"
          ? streamOrSource
          : audioCtx.createMediaStreamSource(streamOrSource);
      sourceNode = source;

      silentGain = audioCtx.createGain();
      silentGain.gain.value = 0;

      const WorkletCtor = getAudioWorkletNodeCtor();
      if (
        audioCtx.audioWorklet &&
        typeof audioCtx.audioWorklet.addModule === "function" &&
        WorkletCtor
      ) {
        try {
          let loadedUrls = loadedWorkletModulesByCtx ? loadedWorkletModulesByCtx.get(audioCtx) : null;
          if (!loadedUrls || !loadedUrls.has(workletUrl)) {
            await audioCtx.audioWorklet.addModule(workletUrl);
            if (loadedWorkletModulesByCtx) {
              if (!loadedUrls) {
                loadedUrls = new Set();
                loadedWorkletModulesByCtx.set(audioCtx, loadedUrls);
              }
              loadedUrls.add(workletUrl);
            }
          }
          const workletNode = new WorkletCtor(audioCtx, "apps4kids-pcm-capture", {
            processorOptions: { frameSize: captureFrameSize },
          });
          workletNode.port.onmessage = function (ev) {
            if (ev && ev.data && ev.data.length) {
              processAudioFrame(ev.data, audioCtx);
            }
          };
          source.connect(workletNode);
          workletNode.connect(silentGain);
          silentGain.connect(audioCtx.destination);
          captureNode = workletNode;
          return { mode: "worklet", frameSize: captureFrameSize };
        } catch (_err) {
          // Fall through to legacy ScriptProcessorNode
        }
      }

      const legacyNode = audioCtx.createScriptProcessor(captureFrameSize, 1, 1);
      legacyNode.onaudioprocess = function (event) {
        if (event && event.inputBuffer && typeof event.inputBuffer.getChannelData === "function") {
          processAudioFrame(event.inputBuffer.getChannelData(0), audioCtx);
        }
      };
      source.connect(legacyNode);
      legacyNode.connect(silentGain);
      silentGain.connect(audioCtx.destination);
      captureNode = legacyNode;
      return { mode: "script-processor", frameSize: captureFrameSize };
    }

    async function initRecognizer(grammarWords, callbacks) {
      const cbs = callbacks || {};
      const onResultFn = typeof cbs.onResult === "function" ? cbs.onResult : function () {};
      const hasOnPartial = typeof cbs.onPartialResult === "function";
      const onPartialFn = hasOnPartial ? cbs.onPartialResult : function () {};
      const onStatusFn = typeof cbs.onStatus === "function" ? cbs.onStatus : function () {};

      if (cbs.forceDryRun === true) {
        const reason = cbs.fallbackReason || "Microphone permission denied or unavailable";
        onStatusFn("Microphone unavailable (" + reason + ") — switched to Dry-Run mode.");
        const forcedDryRun = {
          mode: "dry-run",
          loadTimeMs: 0,
          modelBytes: 0,
          fallbackReason: reason,
          acceptWaveform: function () {},
          simulateWord: function (word) {
            onResultFn({ text: word, timestampMs: nowFn() });
          },
          simulatePartial: function (partialText) {
            if (hasOnPartial) {
              onPartialFn({ text: partialText, isPartial: true, timestampMs: nowFn() });
            } else {
              onResultFn({ text: partialText, isPartial: true, timestampMs: nowFn() });
            }
          },
          terminate: function () {},
        };
        recognizer = forcedDryRun;
        return forcedDryRun;
      }

      if (!voskAdapterMod || typeof voskAdapterMod.createOfflineRecognizer !== "function") {
        throw new Error("Apps4KidsVoskAdapter unavailable");
      }
      const created = await voskAdapterMod.createOfflineRecognizer({
        grammar: grammarWords,
        modelUrl: cbs.modelUrl || modelUrl,
        scriptUrl: cbs.scriptUrl || scriptUrl,
        onResult: onResultFn,
        onPartialResult: onPartialFn,
        onStatus: onStatusFn,
      });
      recognizer = created;
      return created;
    }

    function setGrammar(words) {
      if (recognizer && typeof recognizer.setGrammar === "function") {
        return recognizer.setGrammar(words);
      }
      return false;
    }

    function teardown() {
      voicePhase = "idle";
      gated = false;
      vadHangoverFrames = 0;
      stageAFrames = [];
      stageAStart = 0;
      stageBSession = null;
      disconnectCapture();
      if (mediaStream) {
        try {
          mediaStream.getTracks().forEach(function (track) {
            track.stop();
          });
        } catch (_e) {}
        mediaStream = null;
      }
      if (recognizer) {
        try {
          if (typeof recognizer.terminate === "function") {
            recognizer.terminate();
          }
        } catch (_e) {}
        recognizer = null;
      }
      if (audioSessionActivated) {
        audioSessionActivated = false;
        resetAudioSessionAfterStop();
      }
    }

    return {
      unlockMic: unlockMic,
      getMediaStream: getMediaStream,
      setMediaStream: setMediaStream,
      attachCapture: attachCapture,
      disconnectCapture: disconnectCapture,
      processAudioFrame: processAudioFrame,
      initRecognizer: initRecognizer,
      getRecognizer: getRecognizer,
      setGrammar: setGrammar,
      setGated: setGated,
      isGated: isGated,
      setPhase: setPhase,
      getPhase: getPhase,
      startStageA: startStageA,
      startStageB: startStageB,
      getStageBSession: getStageBSession,
      getVadThreshold: getVadThreshold,
      teardown: teardown,
    };
  }

  return {
    DEFAULT_WORKLET_URL: DEFAULT_WORKLET_URL,
    DEFAULT_MODEL_URL: DEFAULT_MODEL_URL,
    DEFAULT_SCRIPT_URL: DEFAULT_SCRIPT_URL,
    DEFAULT_FRAME_SIZE: DEFAULT_FRAME_SIZE,
    createVoiceController: createVoiceController,
  };
});
