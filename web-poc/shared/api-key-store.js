(function (root, factory) {
  const api = factory(root);
  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  }
  if (root) {
    root.Apps4KidsApiKeyStore = api;
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function (root) {
  "use strict";

  const STORAGE_KEY = "apps4kids_gemini_api_key";
  const SENSITIVITY_KEY = "apps4kids_rhythm_mic_sensitivity";
  const INPUT_MODE_KEY = "apps4kids_rhythm_input_mode";
  const MIC_DEVICE_ID_KEY = "apps4kids_rhythm_mic_device_id";
  const GROOVE_ID_KEY = "apps4kids_rhythm_groove_id";
  const TEMPO_MODE_KEY = "apps4kids_rhythm_tempo_mode";
  const RESCUE_RELAUNCH_KEY = "apps4kids_rhythm_rescue_relaunch";
  const DEFAULT_MIC_SENSITIVITY = 0.6;
  const MIN_MIC_SENSITIVITY = 0.2;
  const MAX_MIC_SENSITIVITY = 1.0;
  const DEFAULT_INPUT_MODE = "tap";
  const DEFAULT_TEMPO_MODE = "surprise";

  function resolveStorage(storage) {
    if (storage && typeof storage.getItem === "function") {
      return storage;
    }
    try {
      if (root && root.localStorage && typeof root.localStorage.getItem === "function") {
        return root.localStorage;
      }
    } catch (_err) {
      return null;
    }
    return null;
  }

  function resolveLocalConfig(localConfig) {
    if (localConfig && typeof localConfig === "object") {
      return localConfig;
    }
    try {
      if (root && root.APPS4KIDS_LOCAL_CONFIG && typeof root.APPS4KIDS_LOCAL_CONFIG === "object") {
        return root.APPS4KIDS_LOCAL_CONFIG;
      }
    } catch (_err) {
      return null;
    }
    return null;
  }

  function clampSensitivity(val) {
    const num = Number(val);
    if (!Number.isFinite(num)) {
      return DEFAULT_MIC_SENSITIVITY;
    }
    const clamped = Math.max(MIN_MIC_SENSITIVITY, Math.min(MAX_MIC_SENSITIVITY, num));
    return Math.round(clamped * 100) / 100;
  }

  function getApiKey(storage, localConfig) {
    const store = resolveStorage(storage);
    if (store) {
      try {
        const stored = store.getItem(STORAGE_KEY);
        if (typeof stored === "string" && stored.trim().length > 0) {
          return stored.trim();
        }
      } catch (_err) {
        // Ignore storage read errors in private browsing or restricted contexts.
      }
    }
    const cfg = resolveLocalConfig(localConfig);
    if (cfg && typeof cfg.geminiApiKey === "string" && cfg.geminiApiKey.trim().length > 0) {
      return cfg.geminiApiKey.trim();
    }
    return "";
  }

  function setApiKey(key, storage) {
    const trimmed = typeof key === "string" ? key.trim() : "";
    const store = resolveStorage(storage);
    if (store) {
      try {
        if (trimmed.length === 0) {
          if (typeof store.removeItem === "function") {
            store.removeItem(STORAGE_KEY);
          }
        } else if (typeof store.setItem === "function") {
          store.setItem(STORAGE_KEY, trimmed);
        }
      } catch (_err) {
        // Ignore storage write errors.
      }
    }
    return trimmed;
  }

  function clearApiKey(storage) {
    const store = resolveStorage(storage);
    if (store) {
      try {
        if (typeof store.removeItem === "function") {
          store.removeItem(STORAGE_KEY);
        }
      } catch (_err) {
        // Ignore storage errors.
      }
    }
  }

  function hasApiKey(storage, localConfig) {
    return getApiKey(storage, localConfig).length > 0;
  }

  function getMicSensitivity(storage) {
    const store = resolveStorage(storage);
    if (store) {
      try {
        const raw = store.getItem(SENSITIVITY_KEY);
        if (raw !== null && raw !== undefined && String(raw).trim() !== "") {
          return clampSensitivity(parseFloat(raw));
        }
      } catch (_err) {
        // Ignore storage read errors.
      }
    }
    return DEFAULT_MIC_SENSITIVITY;
  }

  function setMicSensitivity(val, storage) {
    const clamped = clampSensitivity(val);
    const store = resolveStorage(storage);
    if (store) {
      try {
        if (typeof store.setItem === "function") {
          store.setItem(SENSITIVITY_KEY, String(clamped));
        }
      } catch (_err) {
        // Ignore storage write errors.
      }
    }
    return clamped;
  }

  function normalizeInputMode(mode) {
    return mode === "mic" ? "mic" : DEFAULT_INPUT_MODE;
  }

  function getRhythmInputMode(storage) {
    const store = resolveStorage(storage);
    if (store) {
      try {
        const raw = store.getItem(INPUT_MODE_KEY);
        if (raw === "mic" || raw === "tap") {
          return raw;
        }
      } catch (_err) {
        // Ignore storage read errors.
      }
    }
    return DEFAULT_INPUT_MODE;
  }

  function setRhythmInputMode(mode, storage) {
    const normalized = normalizeInputMode(mode);
    const store = resolveStorage(storage);
    if (store) {
      try {
        if (typeof store.setItem === "function") {
          store.setItem(INPUT_MODE_KEY, normalized);
        }
      } catch (_err) {
        // Ignore storage write errors.
      }
    }
    return normalized;
  }

  function getRhythmMicDeviceId(storage) {
    const store = resolveStorage(storage);
    if (store) {
      try {
        const raw = store.getItem(MIC_DEVICE_ID_KEY);
        if (typeof raw === "string" && raw.trim().length > 0) {
          return raw.trim();
        }
      } catch (_err) {
        // Ignore storage read errors.
      }
    }
    return "";
  }

  function setRhythmMicDeviceId(deviceId, storage) {
    const trimmed = typeof deviceId === "string" ? deviceId.trim() : "";
    const store = resolveStorage(storage);
    if (store) {
      try {
        if (trimmed.length === 0) {
          if (typeof store.removeItem === "function") {
            store.removeItem(MIC_DEVICE_ID_KEY);
          }
        } else if (typeof store.setItem === "function") {
          store.setItem(MIC_DEVICE_ID_KEY, trimmed);
        }
      } catch (_err) {
        // Ignore storage write errors.
      }
    }
    return trimmed;
  }

  function getRhythmGrooveId(storage) {
    const store = resolveStorage(storage);
    if (store) {
      try {
        const raw = store.getItem(GROOVE_ID_KEY);
        if (typeof raw === "string" && raw.trim().length > 0) {
          return raw.trim();
        }
      } catch (_err) {
        // Ignore storage read errors.
      }
    }
    return "";
  }

  function setRhythmGrooveId(grooveId, storage) {
    const trimmed = typeof grooveId === "string" ? grooveId.trim() : "";
    const store = resolveStorage(storage);
    if (store) {
      try {
        if (trimmed.length === 0) {
          if (typeof store.removeItem === "function") {
            store.removeItem(GROOVE_ID_KEY);
          }
        } else if (typeof store.setItem === "function") {
          store.setItem(GROOVE_ID_KEY, trimmed);
        }
      } catch (_err) {
        // Ignore storage write errors.
      }
    }
    return trimmed;
  }

  function normalizeTempoMode(mode) {
    return mode === "steady" ? "steady" : DEFAULT_TEMPO_MODE;
  }

  function getRhythmTempoMode(storage) {
    const store = resolveStorage(storage);
    if (store) {
      try {
        const raw = store.getItem(TEMPO_MODE_KEY);
        if (raw === "steady" || raw === "surprise") {
          return raw;
        }
      } catch (_err) {
        // Ignore storage read errors.
      }
    }
    return DEFAULT_TEMPO_MODE;
  }

  function setRhythmTempoMode(mode, storage) {
    const normalized = normalizeTempoMode(mode);
    const store = resolveStorage(storage);
    if (store) {
      try {
        if (typeof store.setItem === "function") {
          store.setItem(TEMPO_MODE_KEY, normalized);
        }
      } catch (_err) {
        // Ignore storage write errors.
      }
    }
    return normalized;
  }

  function resolveSessionStorage(storage) {
    if (storage && typeof storage.getItem === "function") {
      return storage;
    }
    try {
      if (root && root.sessionStorage && typeof root.sessionStorage.getItem === "function") {
        return root.sessionStorage;
      }
    } catch (_err) {
      // Fallback below
    }
    return resolveStorage(storage);
  }

  function setRhythmRescueRelaunch(flag, storage) {
    const enabled = Boolean(flag);
    const store = resolveSessionStorage(storage);
    if (store) {
      try {
        if (enabled) {
          if (typeof store.setItem === "function") {
            store.setItem(RESCUE_RELAUNCH_KEY, "1");
          }
        } else if (typeof store.removeItem === "function") {
          store.removeItem(RESCUE_RELAUNCH_KEY);
        }
      } catch (_err) {
        // Ignore storage write errors.
      }
    }
    return enabled;
  }

  function consumeRhythmRescueRelaunch(storage) {
    const store = resolveSessionStorage(storage);
    if (!store) return false;
    try {
      const raw = store.getItem(RESCUE_RELAUNCH_KEY);
      if (typeof store.removeItem === "function") {
        store.removeItem(RESCUE_RELAUNCH_KEY);
      }
      return raw === "1";
    } catch (_err) {
      return false;
    }
  }

  return {
    STORAGE_KEY: STORAGE_KEY,
    SENSITIVITY_KEY: SENSITIVITY_KEY,
    INPUT_MODE_KEY: INPUT_MODE_KEY,
    MIC_DEVICE_ID_KEY: MIC_DEVICE_ID_KEY,
    GROOVE_ID_KEY: GROOVE_ID_KEY,
    TEMPO_MODE_KEY: TEMPO_MODE_KEY,
    DEFAULT_MIC_SENSITIVITY: DEFAULT_MIC_SENSITIVITY,
    MIN_MIC_SENSITIVITY: MIN_MIC_SENSITIVITY,
    MAX_MIC_SENSITIVITY: MAX_MIC_SENSITIVITY,
    DEFAULT_INPUT_MODE: DEFAULT_INPUT_MODE,
    DEFAULT_TEMPO_MODE: DEFAULT_TEMPO_MODE,
    getApiKey: getApiKey,
    setApiKey: setApiKey,
    clearApiKey: clearApiKey,
    hasApiKey: hasApiKey,
    getMicSensitivity: getMicSensitivity,
    setMicSensitivity: setMicSensitivity,
    getRhythmInputMode: getRhythmInputMode,
    setRhythmInputMode: setRhythmInputMode,
    getRhythmMicDeviceId: getRhythmMicDeviceId,
    setRhythmMicDeviceId: setRhythmMicDeviceId,
    getRhythmGrooveId: getRhythmGrooveId,
    setRhythmGrooveId: setRhythmGrooveId,
    getRhythmTempoMode: getRhythmTempoMode,
    setRhythmTempoMode: setRhythmTempoMode,
    RESCUE_RELAUNCH_KEY: RESCUE_RELAUNCH_KEY,
    setRhythmRescueRelaunch: setRhythmRescueRelaunch,
    consumeRhythmRescueRelaunch: consumeRhythmRescueRelaunch,
  };
});
