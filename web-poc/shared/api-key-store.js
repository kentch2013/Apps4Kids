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
  const DEFAULT_MIC_SENSITIVITY = 0.6;
  const MIN_MIC_SENSITIVITY = 0.2;
  const MAX_MIC_SENSITIVITY = 1.0;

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

  return {
    STORAGE_KEY: STORAGE_KEY,
    SENSITIVITY_KEY: SENSITIVITY_KEY,
    DEFAULT_MIC_SENSITIVITY: DEFAULT_MIC_SENSITIVITY,
    MIN_MIC_SENSITIVITY: MIN_MIC_SENSITIVITY,
    MAX_MIC_SENSITIVITY: MAX_MIC_SENSITIVITY,
    getApiKey: getApiKey,
    setApiKey: setApiKey,
    clearApiKey: clearApiKey,
    hasApiKey: hasApiKey,
    getMicSensitivity: getMicSensitivity,
    setMicSensitivity: setMicSensitivity,
  };
});
