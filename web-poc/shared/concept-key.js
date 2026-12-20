(function (root, factory) {
  const api = factory();
  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  }
  if (root) {
    root.Apps4KidsConceptKey = api;
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  const CONCEPT_WORD_TO_NUMBER = Object.freeze({
    zero: 0,
    one: 1,
    two: 2,
    three: 3,
    four: 4,
    five: 5,
    six: 6,
    seven: 7,
    eight: 8,
    nine: 9,
    ten: 10,
    eleven: 11,
    twelve: 12,
    thirteen: 13,
    fourteen: 14,
    fifteen: 15,
    sixteen: 16,
    seventeen: 17,
    eighteen: 18,
    nineteen: 19,
    twenty: 20,
  });

  const CONCEPT_ORDINAL_TO_NUMBER = Object.freeze({
    first: 1,
    "1st": 1,
    second: 2,
    "2nd": 2,
    third: 3,
    "3rd": 3,
    fourth: 4,
    "4th": 4,
    fifth: 5,
    "5th": 5,
    sixth: 6,
    "6th": 6,
    seventh: 7,
    "7th": 7,
    eighth: 8,
    "8th": 8,
    ninth: 9,
    "9th": 9,
    tenth: 10,
    "10th": 10,
  });

  function normalizeConceptText(raw) {
    return String(raw == null ? "" : raw)
      .toLowerCase()
      .replace(/\b(five|ten|5|10)[\s-]+frames?\b/g, " ")
      .replace(/[^a-z0-9\s-]/g, " ")
      .replace(/\s+/g, " ")
      .trim();
  }

  function extractOrdinalFromText(raw) {
    const norm = normalizeConceptText(raw);
    if (!norm) return null;
    const tokens = norm.split(" ");
    for (const token of tokens) {
      if (Object.prototype.hasOwnProperty.call(CONCEPT_ORDINAL_TO_NUMBER, token)) {
        return CONCEPT_ORDINAL_TO_NUMBER[token];
      }
    }
    return null;
  }

  function extractNumberFromText(raw) {
    const norm = normalizeConceptText(raw);
    if (!norm) return null;

    if (/^\d+$/.test(norm)) {
      return Number(norm);
    }

    const tokens = norm.split(" ");
    for (const token of tokens) {
      if (/^\d+$/.test(token)) {
        return Number(token);
      }
      if (Object.prototype.hasOwnProperty.call(CONCEPT_WORD_TO_NUMBER, token)) {
        return CONCEPT_WORD_TO_NUMBER[token];
      }
    }
    return null;
  }

  function extractTrailingIdNumber(rawId) {
    if (!rawId) return null;
    const idMatch = String(rawId).match(
      /(?:^|[-_])(\d+|zero|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty)$/i
    );
    if (!idMatch) return null;
    return extractNumberFromText(idMatch[1]);
  }

  function extractFromUtterances(utterances, extractor) {
    if (!Array.isArray(utterances)) return null;
    for (const utt of utterances) {
      const val = extractor(utt);
      if (val !== null) return val;
    }
    return null;
  }

  function getCanonicalConceptKey(item) {
    if (!item || typeof item !== "object") {
      return "concept:unknown";
    }

    const ord =
      extractOrdinalFromText(item.spoken_text) ??
      extractFromUtterances(item.accepted_utterances, extractOrdinalFromText) ??
      extractOrdinalFromText(item.display_token) ??
      extractOrdinalFromText(item.id) ??
      extractOrdinalFromText(item.label);
    if (ord !== null) {
      return `ord:${ord}`;
    }

    const numFromDisplay = extractNumberFromText(item.display_token);
    if (numFromDisplay !== null) {
      return `num:${numFromDisplay}`;
    }

    const numFromSpoken = extractNumberFromText(item.spoken_text);
    if (numFromSpoken !== null) {
      return `num:${numFromSpoken}`;
    }

    const numFromUtt = extractFromUtterances(item.accepted_utterances, extractNumberFromText);
    if (numFromUtt !== null) {
      return `num:${numFromUtt}`;
    }

    const numFromId = extractTrailingIdNumber(item.id);
    if (numFromId !== null) {
      return `num:${numFromId}`;
    }

    const numFromLabel = extractNumberFromText(item.label);
    if (numFromLabel !== null) {
      return `num:${numFromLabel}`;
    }

    const spokenNorm = normalizeConceptText(item.spoken_text);
    if (spokenNorm) {
      return `concept:${spokenNorm}`;
    }

    if (Array.isArray(item.accepted_utterances)) {
      for (const utt of item.accepted_utterances) {
        const uttNorm = normalizeConceptText(utt);
        if (uttNorm) return `concept:${uttNorm}`;
      }
    }

    const labelNorm = normalizeConceptText(item.label);
    if (labelNorm) {
      return `concept:${labelNorm}`;
    }

    if (item.id) {
      const stripped = String(item.id)
        .toLowerCase()
        .replace(/^(color|shape-2d|shape-3d|letter)-/, "");
      const idNorm = normalizeConceptText(stripped);
      if (idNorm) {
        return `concept:${idNorm}`;
      }
    }

    return "concept:unknown";
  }

  function areConceptKeysEquivalent(keyA, keyB) {
    if (!keyA || !keyB || keyA === "concept:unknown" || keyB === "concept:unknown") {
      return false;
    }
    if (keyA === keyB) {
      return true;
    }
    const numA = /^(?:num|ord):(\d+)$/.exec(keyA);
    const numB = /^(?:num|ord):(\d+)$/.exec(keyB);
    return Boolean(numA && numB && numA[1] === numB[1]);
  }

  function extractCanonicalNumber(item) {
    const key = getCanonicalConceptKey(item);
    if (key.startsWith("num:") || key.startsWith("ord:")) {
      return Number(key.split(":")[1]);
    }
    return null;
  }

  return {
    CONCEPT_WORD_TO_NUMBER,
    CONCEPT_ORDINAL_TO_NUMBER,
    normalizeConceptText,
    extractOrdinalFromText,
    extractNumberFromText,
    getCanonicalConceptKey,
    areConceptKeysEquivalent,
    extractCanonicalNumber,
  };
});
