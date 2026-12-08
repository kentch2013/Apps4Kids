(function (root, factory) {
  const api = factory(root);
  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  }
  if (root) {
    root.Apps4KidsLyriaRealtime = api;
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function (root) {
  "use strict";

  const DEFAULT_API_VERSION = "v1alpha";
  const MODEL_ID = "models/lyria-realtime-exp";
  const SAMPLE_RATE = 48000;
  const CHANNELS = 2;
  const DEFAULT_PRE_ROLL_CHUNKS = 2;
  const DEFAULT_DURATION_SEC = 60;

  const KID_FRIENDLY_PROMPTS = [
    "cheerful marimba and soft handclaps, steady clear beat, playful kids music",
    "bouncy acoustic ukulele and woodblock percussion, happy steady rhythm",
    "playful xylophone and snare drum marching beat, upbeat instrumental",
    "warm kalimba and shaker groove, simple steady tempo",
    "happy acoustic guitar and tambourine, steady kid-friendly groove",
    "playful glockenspiel and light drumbeat, cheerful steady tempo",
    "sunny steel drums and clap beat, upbeat island kids music",
    "bouncy upright bass and brushes drums, playful steady jazz groove",
  ];

  function buildWebSocketUrl(apiKey, apiVersion) {
    const cleanKey = String(apiKey || "").trim();
    const version = String(apiVersion || DEFAULT_API_VERSION).trim() || DEFAULT_API_VERSION;
    return (
      "wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage." +
      version +
      ".GenerativeService.BidiGenerateMusic?key=" +
      encodeURIComponent(cleanKey)
    );
  }

  function pickRandomPrompt(rng) {
    const fn = typeof rng === "function" ? rng : Math.random;
    const raw = Number(fn());
    const clamped = Number.isFinite(raw) ? Math.max(0, Math.min(0.999999, raw)) : 0;
    const idx = Math.floor(clamped * KID_FRIENDLY_PROMPTS.length);
    return KID_FRIENDLY_PROMPTS[idx] || KID_FRIENDLY_PROMPTS[0];
  }

  function base64ToBytes(base64Str) {
    const clean = String(base64Str || "").replace(/\s+/g, "");
    if (!clean) return new Uint8Array(0);
    if (typeof Buffer !== "undefined" && typeof Buffer.from === "function") {
      const buf = Buffer.from(clean, "base64");
      return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
    }
    if (typeof atob === "function") {
      const bin = atob(clean);
      const out = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) {
        out[i] = bin.charCodeAt(i);
      }
      return out;
    }
    throw new Error("Base64 decoder unavailable");
  }

  function decodePcm16StereoBase64(base64Str) {
    const bytes = base64ToBytes(base64Str);
    const frameCount = Math.floor(bytes.byteLength / 4);
    const left = new Float32Array(frameCount);
    const right = new Float32Array(frameCount);
    if (frameCount === 0) {
      return { left: left, right: right, frameCount: 0, sampleRate: SAMPLE_RATE };
    }
    const view = new DataView(bytes.buffer, bytes.byteOffset, frameCount * 4);
    for (let i = 0; i < frameCount; i++) {
      const off = i * 4;
      left[i] = view.getInt16(off, true) / 32768.0;
      right[i] = view.getInt16(off + 2, true) / 32768.0;
    }
    return {
      left: left,
      right: right,
      frameCount: frameCount,
      sampleRate: SAMPLE_RATE,
    };
  }

  function mixStereoToMono(left, right) {
    const len = Math.min(left ? left.length : 0, right ? right.length : 0);
    const mono = new Float32Array(len);
    for (let i = 0; i < len; i++) {
      mono[i] = 0.5 * (left[i] + right[i]);
    }
    return mono;
  }

  function estimateInitialPhaseOffsetMs(monoSamples, sampleRate, targetBpm) {
    if (!monoSamples || monoSamples.length === 0) return 0;
    const sr = Number.isFinite(sampleRate) && sampleRate > 0 ? sampleRate : SAMPLE_RATE;
    const bpm = Number.isFinite(targetBpm) && targetBpm > 0 ? targetBpm : 90;
    const beatIntervalMs = 60000 / bpm;
    const hopMs = 10;
    const hopSamples = Math.max(1, Math.round((sr * hopMs) / 1000));
    const frameCount = Math.floor(monoSamples.length / hopSamples);
    if (frameCount <= 0) return 0;

    const energy = new Float32Array(frameCount);
    for (let f = 0; f < frameCount; f++) {
      const start = f * hopSamples;
      let sumSq = 0;
      for (let i = 0; i < hopSamples; i++) {
        const s = monoSamples[start + i];
        sumSq += s * s;
      }
      energy[f] = Math.sqrt(sumSq / hopSamples);
    }

    const numBins = Math.max(1, Math.round(beatIntervalMs / hopMs));
    const binWidthMs = beatIntervalMs / numBins;
    const bins = new Float64Array(numBins);

    for (let f = 0; f < frameCount; f++) {
      const flux = f === 0 ? energy[0] : Math.max(0, energy[f] - energy[f - 1]);
      if (flux <= 0) continue;
      const frameCenterMs = f * hopMs + hopMs * 0.5;
      const modMs = frameCenterMs % beatIntervalMs;
      const binIdx = Math.min(numBins - 1, Math.floor(modMs / binWidthMs));
      bins[binIdx] += flux;
    }

    let bestBin = 0;
    let bestVal = -1;
    for (let b = 0; b < numBins; b++) {
      if (bins[b] > bestVal) {
        bestVal = bins[b];
        bestBin = b;
      }
    }
    if (bestVal <= 0) return 0;
    const centerMs = (bestBin + 0.5) * binWidthMs;
    return centerMs >= beatIntervalMs ? 0 : centerMs;
  }

  function createLyriaSession(opts) {
    const cfg = opts || {};
    const apiKey = String(cfg.apiKey || "").trim();
    const apiVersion = cfg.apiVersion || DEFAULT_API_VERSION;
    const chosenBpm = Number.isFinite(cfg.bpm) && cfg.bpm > 0 ? Math.round(cfg.bpm) : 90;
    const chosenPrompt = typeof cfg.prompt === "string" && cfg.prompt.trim()
      ? cfg.prompt.trim()
      : pickRandomPrompt(cfg.rng);
    const durationSec = Number.isFinite(cfg.durationSec) && cfg.durationSec > 0
      ? cfg.durationSec
      : DEFAULT_DURATION_SEC;
    const preRollChunks = Number.isFinite(cfg.preRollChunks) && cfg.preRollChunks >= 1
      ? Math.floor(cfg.preRollChunks)
      : DEFAULT_PRE_ROLL_CHUNKS;
    const audioCtx = cfg.audioCtx || null;
    const WebSocketCtor = cfg.WebSocketCtor || (root && root.WebSocket) || null;
    const setTimeoutFn = typeof cfg.setTimeoutFn === "function" ? cfg.setTimeoutFn : setTimeout;
    const clearTimeoutFn = typeof cfg.clearTimeoutFn === "function" ? cfg.clearTimeoutFn : clearTimeout;
    const onStateChange = typeof cfg.onStateChange === "function" ? cfg.onStateChange : function () {};
    const onBeatLock = typeof cfg.onBeatLock === "function" ? cfg.onBeatLock : function () {};
    const onError = typeof cfg.onError === "function" ? cfg.onError : function () {};
    const onComplete = typeof cfg.onComplete === "function" ? cfg.onComplete : function () {};

    let ws = null;
    let status = "idle";
    let setupComplete = false;
    let playbackStarted = false;
    let stopped = false;
    let nextStartTime = 0;
    let durationTimer = null;
    const preRollQueue = [];
    const activeSources = [];

    function setState(next, detail) {
      status = next;
      onStateChange(next, detail || {});
    }

    function sendJson(obj) {
      if (!ws || ws.readyState !== 1) return false;
      ws.send(JSON.stringify(obj));
      return true;
    }

    function scheduleDecodedChunk(decoded) {
      if (!audioCtx || !decoded || decoded.frameCount <= 0) return null;
      if (typeof audioCtx.createBuffer !== "function" || typeof audioCtx.createBufferSource !== "function") {
        return null;
      }
      try {
        const buffer = audioCtx.createBuffer(CHANNELS, decoded.frameCount, decoded.sampleRate);
        if (typeof buffer.copyToChannel === "function") {
          buffer.copyToChannel(decoded.left, 0);
          buffer.copyToChannel(decoded.right, 1);
        } else {
          buffer.getChannelData(0).set(decoded.left);
          buffer.getChannelData(1).set(decoded.right);
        }
        const source = audioCtx.createBufferSource();
        source.buffer = buffer;
        source.connect(audioCtx.destination);
        const nowSec = Number.isFinite(audioCtx.currentTime) ? audioCtx.currentTime : 0;
        const startAt = Math.max(nowSec + 0.04, nextStartTime);
        source.start(startAt);
        nextStartTime = startAt + buffer.duration;
        activeSources.push(source);
        source.onended = function () {
          const idx = activeSources.indexOf(source);
          if (idx !== -1) activeSources.splice(idx, 1);
        };
        return startAt;
      } catch (_err) {
        return null;
      }
    }

    function flushPreRollAndPlay() {
      let totalFrames = 0;
      for (let i = 0; i < preRollQueue.length; i++) {
        totalFrames += preRollQueue[i].frameCount;
      }
      const combinedMono = new Float32Array(totalFrames);
      let cursor = 0;
      for (let i = 0; i < preRollQueue.length; i++) {
        const mono = mixStereoToMono(preRollQueue[i].left, preRollQueue[i].right);
        combinedMono.set(mono, cursor);
        cursor += mono.length;
      }
      const phaseOffsetMs = estimateInitialPhaseOffsetMs(combinedMono, SAMPLE_RATE, chosenBpm);
      playbackStarted = true;

      let firstStartSec = audioCtx && Number.isFinite(audioCtx.currentTime) ? audioCtx.currentTime + 0.04 : 0;
      nextStartTime = firstStartSec;
      for (let i = 0; i < preRollQueue.length; i++) {
        const scheduledAt = scheduleDecodedChunk(preRollQueue[i]);
        if (i === 0 && Number.isFinite(scheduledAt)) {
          firstStartSec = scheduledAt;
        }
      }
      preRollQueue.length = 0;

      durationTimer = setTimeoutFn(function () {
        if (stopped) return;
        stop("round_complete");
        onComplete();
      }, Math.round(durationSec * 1000));

      setState("playing", { prompt: chosenPrompt, bpm: chosenBpm, phaseOffsetMs: phaseOffsetMs });
      onBeatLock({
        phaseOffsetMs: phaseOffsetMs,
        audioStartTimeSec: firstStartSec,
        prompt: chosenPrompt,
        bpm: chosenBpm,
      });
    }

    function handleParsedMessage(msg) {
      if (stopped || !msg || typeof msg !== "object") return;

      if (!setupComplete && Object.prototype.hasOwnProperty.call(msg, "setupComplete")) {
        setupComplete = true;
        sendJson({
          clientContent: {
            weightedPrompts: [{ text: chosenPrompt, weight: 1.0 }],
          },
        });
        sendJson({
          musicGenerationConfig: {
            bpm: chosenBpm,
            temperature: 1.0,
          },
        });
        sendJson({ playbackControl: "PLAY" });
        setState("buffering", { prompt: chosenPrompt, bpm: chosenBpm });
        return;
      }

      if (msg.serverContent && Array.isArray(msg.serverContent.audioChunks)) {
        for (let i = 0; i < msg.serverContent.audioChunks.length; i++) {
          const chunk = msg.serverContent.audioChunks[i];
          if (!chunk || typeof chunk.data !== "string" || !chunk.data) continue;
          const decoded = decodePcm16StereoBase64(chunk.data);
          if (decoded.frameCount <= 0) continue;
          if (!playbackStarted) {
            preRollQueue.push(decoded);
            if (preRollQueue.length >= preRollChunks) {
              flushPreRollAndPlay();
            }
          } else {
            scheduleDecodedChunk(decoded);
          }
        }
      }
    }

    function handleRawMessage(raw) {
      if (stopped || raw == null) return;
      if (typeof raw === "string") {
        try {
          handleParsedMessage(JSON.parse(raw));
        } catch (_err) {}
        return;
      }
      if (typeof Blob !== "undefined" && raw instanceof Blob && typeof raw.text === "function") {
        raw.text().then(function (txt) {
          try {
            handleParsedMessage(JSON.parse(txt));
          } catch (_err) {}
        }).catch(function () {});
        return;
      }
      if (typeof TextDecoder !== "undefined" && (raw instanceof ArrayBuffer || ArrayBuffer.isView(raw))) {
        try {
          const txt = new TextDecoder("utf-8").decode(raw);
          handleParsedMessage(JSON.parse(txt));
        } catch (_err) {}
      }
    }

    function failSession(message, err) {
      if (stopped) return;
      stop("error");
      setState("error", { message: message });
      onError(message, err || null);
    }

    function start() {
      if (stopped) return false;
      if (!apiKey) {
        failSession("Gemini API key is required for Lyria RealTime");
        return false;
      }
      if (typeof WebSocketCtor !== "function") {
        failSession("Could not connect to Lyria RealTime — check internet or API key");
        return false;
      }
      setState("connecting", { prompt: chosenPrompt, bpm: chosenBpm });
      try {
        const url = buildWebSocketUrl(apiKey, apiVersion);
        ws = new WebSocketCtor(url);
      } catch (err) {
        failSession("Could not connect to Lyria RealTime — check internet or API key", err);
        return false;
      }

      ws.onopen = function () {
        if (stopped) return;
        sendJson({ setup: { model: MODEL_ID } });
      };

      ws.onmessage = function (event) {
        handleRawMessage(event ? event.data : null);
      };

      ws.onerror = function (err) {
        failSession("Could not connect to Lyria RealTime — check internet or API key", err);
      };

      ws.onclose = function () {
        if (!stopped) {
          failSession("Could not connect to Lyria RealTime — check internet or API key");
        }
      };

      return true;
    }

    function stop(reason) {
      if (stopped) return;
      stopped = true;
      if (durationTimer !== null) {
        clearTimeoutFn(durationTimer);
        durationTimer = null;
      }
      if (ws) {
        const socket = ws;
        ws = null;
        socket.onopen = null;
        socket.onmessage = null;
        socket.onerror = null;
        socket.onclose = null;
        try {
          if (socket.readyState === 1) {
            socket.send(JSON.stringify({ playbackControl: "STOP" }));
          }
        } catch (_err) {}
        try {
          if (typeof socket.close === "function") {
            socket.close(1000, reason || "round_complete");
          }
        } catch (_err) {}
      }
      for (let i = 0; i < activeSources.length; i++) {
        try {
          activeSources[i].stop();
        } catch (_err) {}
        try {
          activeSources[i].disconnect();
        } catch (_err) {}
      }
      activeSources.length = 0;
      preRollQueue.length = 0;
      if (reason !== "error") {
        setState("stopped", { reason: reason || "stopped" });
      }
    }

    function getStatus() {
      return status;
    }

    return {
      start: start,
      stop: stop,
      getStatus: getStatus,
      prompt: chosenPrompt,
      bpm: chosenBpm,
    };
  }

  return {
    DEFAULT_API_VERSION: DEFAULT_API_VERSION,
    MODEL_ID: MODEL_ID,
    SAMPLE_RATE: SAMPLE_RATE,
    CHANNELS: CHANNELS,
    DEFAULT_PRE_ROLL_CHUNKS: DEFAULT_PRE_ROLL_CHUNKS,
    DEFAULT_DURATION_SEC: DEFAULT_DURATION_SEC,
    KID_FRIENDLY_PROMPTS: KID_FRIENDLY_PROMPTS,
    buildWebSocketUrl: buildWebSocketUrl,
    pickRandomPrompt: pickRandomPrompt,
    decodePcm16StereoBase64: decodePcm16StereoBase64,
    mixStereoToMono: mixStereoToMono,
    estimateInitialPhaseOffsetMs: estimateInitialPhaseOffsetMs,
    createLyriaSession: createLyriaSession,
  };
});
