(function (root, factory) {
  const api = factory();
  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  }
  if (root) {
    root.Apps4KidsDirectionalVoice = api;
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  const DIRECTIONS = Object.freeze(["up", "down", "left", "right"]);
  const DEFAULT_DEBOUNCE_MS = 300;

  const DIRECTION_ALIASES = Object.freeze({
    up: "up",
    upp: "up",
    uhp: "up",
    down: "down",
    doun: "down",
    downe: "down",
    left: "left",
    lef: "left",
    leff: "left",
    laft: "left",
    right: "right",
    rite: "right",
    write: "right",
    wright: "right",
    ryte: "right",
    ryt: "right",
  });

  function getDirectionalGrammar() {
    return ["up", "down", "left", "right", "[unk]"];
  }

  function normalizeDirectionToken(rawToken) {
    if (typeof rawToken !== "string") return null;
    const trimmed = rawToken.trim().toLowerCase();
    if (!trimmed || trimmed === "[unk]" || trimmed === "unk") return null;
    const cleaned = trimmed.replace(/[^a-z]/g, "");
    if (!cleaned || cleaned === "unk") return null;
    return Object.prototype.hasOwnProperty.call(DIRECTION_ALIASES, cleaned)
      ? DIRECTION_ALIASES[cleaned]
      : null;
  }

  function createVoiceParserState(options) {
    const opts = options && typeof options === "object" ? options : {};
    const debounceMs =
      Number.isFinite(opts.debounceMs) && opts.debounceMs >= 0
        ? opts.debounceMs
        : DEFAULT_DEBOUNCE_MS;
    return {
      lastDirection: null,
      lastAcceptedAtMs: -Infinity,
      lastRawPartial: "",
      debounceMs,
    };
  }

  function resetVoiceParserState(state) {
    if (!state || typeof state !== "object") {
      return createVoiceParserState();
    }
    state.lastDirection = null;
    state.lastAcceptedAtMs = -Infinity;
    state.lastRawPartial = "";
    return state;
  }

  function extractNewestDirection(partialText) {
    if (typeof partialText !== "string") {
      return { direction: null, rawToken: null };
    }
    const tokens = partialText.trim().split(/\s+/).filter(Boolean);
    for (let i = tokens.length - 1; i >= 0; i -= 1) {
      const normalized = normalizeDirectionToken(tokens[i]);
      if (normalized) {
        return { direction: normalized, rawToken: tokens[i] };
      }
    }
    return { direction: null, rawToken: null };
  }

  function parsePartialDirection(partialText, state, nowMs) {
    const parserState =
      state && typeof state === "object" ? state : createVoiceParserState();
    const timestampMs = Number.isFinite(nowMs) ? nowMs : 0;
    const debounceMs =
      Number.isFinite(parserState.debounceMs) && parserState.debounceMs >= 0
        ? parserState.debounceMs
        : DEFAULT_DEBOUNCE_MS;

    const text = typeof partialText === "string" ? partialText : "";
    parserState.lastRawPartial = text;

    const extracted = extractNewestDirection(text);
    if (!extracted.direction) {
      return {
        direction: null,
        accepted: false,
        reason: "no_direction",
        rawToken: null,
        state: parserState,
      };
    }

    const dir = extracted.direction;
    const elapsedMs = timestampMs - parserState.lastAcceptedAtMs;
    if (parserState.lastDirection === dir && elapsedMs >= 0 && elapsedMs < debounceMs) {
      return {
        direction: null,
        accepted: false,
        reason: "debounced",
        rawToken: extracted.rawToken,
        state: parserState,
      };
    }

    parserState.lastDirection = dir;
    parserState.lastAcceptedAtMs = timestampMs;

    return {
      direction: dir,
      accepted: true,
      reason: "accepted",
      rawToken: extracted.rawToken,
      state: parserState,
    };
  }

  return {
    DIRECTIONS,
    DEFAULT_DEBOUNCE_MS,
    DIRECTION_ALIASES,
    getDirectionalGrammar,
    normalizeDirectionToken,
    createVoiceParserState,
    resetVoiceParserState,
    extractNewestDirection,
    parsePartialDirection,
  };
});
