(function (root, factory) {
  const api = factory();
  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  }
  if (root) {
    root.Apps4KidsArithmeticVoice = api;
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  const CANONICAL_OPS = Object.freeze(["+", "-", "*", "/"]);

  const OPERATOR_ALIASES = Object.freeze({
    "+": "+",
    "-": "-",
    "*": "*",
    "\u00d7": "*",
    x: "*",
    "/": "/",
    "\u00f7": "/",
  });

  // Canonical Vosk grammar phrases emitted per operation (tight, high-accuracy set)
  const GRAMMAR_SYNONYMS = Object.freeze({
    "+": Object.freeze(["plus", "add"]),
    "-": Object.freeze(["minus", "subtract", "take away"]),
    "*": Object.freeze(["times", "multiply by", "multiplied by"]),
    "/": Object.freeze(["divided by", "divide by", "divide"]),
  });

  // Spoken operator patterns for transcript parsing (ordered longest-first within matching)
  const OPERATOR_PATTERNS = Object.freeze([
    Object.freeze({ op: "*", tokens: Object.freeze(["multiplied", "by"]), phrase: "multiplied by" }),
    Object.freeze({ op: "*", tokens: Object.freeze(["multiply", "by"]), phrase: "multiply by" }),
    Object.freeze({ op: "/", tokens: Object.freeze(["divided", "by"]), phrase: "divided by" }),
    Object.freeze({ op: "/", tokens: Object.freeze(["divide", "by"]), phrase: "divide by" }),
    Object.freeze({ op: "-", tokens: Object.freeze(["take", "away"]), phrase: "take away" }),
    Object.freeze({ op: "+", tokens: Object.freeze(["plus"]), phrase: "plus" }),
    Object.freeze({ op: "+", tokens: Object.freeze(["add"]), phrase: "add" }),
    Object.freeze({ op: "-", tokens: Object.freeze(["minus"]), phrase: "minus" }),
    Object.freeze({ op: "-", tokens: Object.freeze(["subtract"]), phrase: "subtract" }),
    Object.freeze({ op: "*", tokens: Object.freeze(["times"]), phrase: "times" }),
    Object.freeze({ op: "*", tokens: Object.freeze(["time"]), phrase: "times" }),
    Object.freeze({ op: "*", tokens: Object.freeze(["multiply"]), phrase: "multiply by" }),
    Object.freeze({ op: "/", tokens: Object.freeze(["divided"]), phrase: "divided by" }),
    Object.freeze({ op: "/", tokens: Object.freeze(["divide"]), phrase: "divide" }),
  ]);

  const ONES_WORDS = Object.freeze([
    "zero",
    "one",
    "two",
    "three",
    "four",
    "five",
    "six",
    "seven",
    "eight",
    "nine",
    "ten",
    "eleven",
    "twelve",
    "thirteen",
    "fourteen",
    "fifteen",
    "sixteen",
    "seventeen",
    "eighteen",
    "nineteen",
  ]);

  const TENS_WORDS = Object.freeze({
    20: "twenty",
    30: "thirty",
    40: "forty",
    50: "fifty",
    60: "sixty",
    70: "seventy",
    80: "eighty",
    90: "ninety",
  });

  // Single-token number & Vosk homophone map (0..19)
  const UNIT_AND_TEEN_MAP = Object.freeze({
    zero: 0,
    one: 1,
    won: 1,
    wan: 1,
    two: 2,
    to: 2,
    too: 2,
    tu: 2,
    three: 3,
    tree: 3,
    free: 3,
    thwee: 3,
    fwee: 3,
    four: 4,
    for: 4,
    fore: 4,
    fow: 4,
    five: 5,
    fibe: 5,
    fife: 5,
    six: 6,
    sicks: 6,
    siks: 6,
    seven: 7,
    seben: 7,
    sevin: 7,
    eight: 8,
    ate: 8,
    ait: 8,
    nine: 9,
    nein: 9,
    nyne: 9,
    ten: 10,
    tin: 10,
    tewen: 10,
    eleven: 11,
    twelve: 12,
    twelbe: 12,
    thirteen: 13,
    fourteen: 14,
    forteen: 14,
    fifteen: 15,
    sixteen: 16,
    seventeen: 17,
    eighteen: 18,
    nineteen: 19,
  });

  const TENS_MAP = Object.freeze({
    twenty: 20,
    thirty: 30,
    forty: 40,
    fourty: 40,
    fifty: 50,
    sixty: 60,
    seventy: 70,
    eighty: 80,
    ninety: 90,
  });

  // Filler tokens that may appear between operator and operand or around commands
  // NOTE: Never include "to" or "for" here because they are Vosk homophones for 2 and 4.
  const FILLER_TOKENS = new Set([
    "[unk]",
    "unk",
    "um",
    "uh",
    "uhh",
    "umm",
    "the",
    "a",
    "an",
    "please",
    "hey",
  ]);

  function normalizeOperator(rawOp) {
    if (typeof rawOp !== "string") return null;
    const trimmed = rawOp.trim().toLowerCase();
    if (!trimmed) return null;
    return Object.prototype.hasOwnProperty.call(OPERATOR_ALIASES, trimmed)
      ? OPERATOR_ALIASES[trimmed]
      : null;
  }

  function extractGateSpec(gate) {
    if (!gate || typeof gate !== "object") return null;
    const op = normalizeOperator(gate.op !== undefined ? gate.op : gate.operator);
    const operand = Number(gate.operand);
    if (!op || !Number.isInteger(operand) || operand < 1 || operand > 100) {
      return null;
    }
    return { op, operand };
  }

  function numberToWords(num) {
    const n = Number(num);
    if (!Number.isInteger(n) || n < 0 || n > 100) return null;
    if (n < 20) return ONES_WORDS[n];
    if (n === 100) return "one hundred";
    const tens = Math.floor(n / 10) * 10;
    const ones = n % 10;
    const tensWord = TENS_WORDS[tens];
    return ones === 0 ? tensWord : tensWord + " " + ONES_WORDS[ones];
  }

  function buildArithmeticGrammar(activeGates, options) {
    const opts = options && typeof options === "object" ? options : {};
    const includeUnk = opts.includeUnk !== false;
    const phrases = [];
    const seen = new Set();

    if (Array.isArray(activeGates)) {
      for (let i = 0; i < activeGates.length; i += 1) {
        const spec = extractGateSpec(activeGates[i]);
        if (!spec) continue;
        const wordNum = numberToWords(spec.operand);
        if (!wordNum) continue;
        const synonyms = GRAMMAR_SYNONYMS[spec.op] || [];
        for (let s = 0; s < synonyms.length; s += 1) {
          const phrase = synonyms[s] + " " + wordNum;
          if (!seen.has(phrase)) {
            seen.add(phrase);
            phrases.push(phrase);
          }
        }
      }
    }

    if (includeUnk && !seen.has("[unk]")) {
      phrases.push("[unk]");
    }
    return phrases;
  }

  function tokenizeTranscript(rawTranscript) {
    if (typeof rawTranscript !== "string") return [];
    const cleaned = rawTranscript
      .toLowerCase()
      .replace(/\[unk\]/g, " ")
      .replace(/-/g, " ")
      .replace(/[^a-z0-9\s]+/g, " ")
      .replace(/\s+/g, " ")
      .trim();
    if (!cleaned) return [];
    return cleaned.split(" ").filter((t) => t && !FILLER_TOKENS.has(t));
  }

  function parseNumberAt(tokens, startIdx) {
    if (!Array.isArray(tokens) || startIdx < 0 || startIdx >= tokens.length) {
      return null;
    }
    const first = tokens[startIdx];

    // Direct digit string ("8", "15", "100")
    if (/^\d+$/.test(first)) {
      const val = parseInt(first, 10);
      if (Number.isInteger(val) && val >= 0 && val <= 100) {
        return { value: val, consumed: 1 };
      }
      return null;
    }

    // "hundred" or "one hundred"
    if (first === "hundred") {
      return { value: 100, consumed: 1 };
    }
    if (
      (first === "one" || first === "won" || first === "wan") &&
      startIdx + 1 < tokens.length &&
      tokens[startIdx + 1] === "hundred"
    ) {
      return { value: 100, consumed: 2 };
    }

    // Tens or compound tens + ones ("twenty", "twenty four", "thirty ate")
    if (Object.prototype.hasOwnProperty.call(TENS_MAP, first)) {
      const tensVal = TENS_MAP[first];
      if (startIdx + 1 < tokens.length) {
        const next = tokens[startIdx + 1];
        if (Object.prototype.hasOwnProperty.call(UNIT_AND_TEEN_MAP, next)) {
          const unitVal = UNIT_AND_TEEN_MAP[next];
          if (unitVal >= 1 && unitVal <= 9) {
            return { value: tensVal + unitVal, consumed: 2 };
          }
        }
      }
      return { value: tensVal, consumed: 1 };
    }

    // Single units & teens including Vosk homophones ("won", "to", "too", "for", "ate", "fifteen")
    if (Object.prototype.hasOwnProperty.call(UNIT_AND_TEEN_MAP, first)) {
      return { value: UNIT_AND_TEEN_MAP[first], consumed: 1 };
    }

    return null;
  }

  function parseSpokenNumber(rawText) {
    const tokens = tokenizeTranscript(rawText);
    if (tokens.length === 0) return null;
    const parsed = parseNumberAt(tokens, 0);
    if (!parsed || parsed.consumed !== tokens.length) return null;
    return parsed.value;
  }

  function matchOperatorAt(tokens, startIdx) {
    for (let p = 0; p < OPERATOR_PATTERNS.length; p += 1) {
      const pat = OPERATOR_PATTERNS[p];
      const len = pat.tokens.length;
      if (startIdx + len > tokens.length) continue;
      let ok = true;
      for (let k = 0; k < len; k += 1) {
        if (tokens[startIdx + k] !== pat.tokens[k]) {
          ok = false;
          break;
        }
      }
      if (ok) {
        return { op: pat.op, phrase: pat.phrase, consumed: len };
      }
    }
    return null;
  }

  function parseArithmeticCommands(transcript) {
    const tokens = tokenizeTranscript(transcript);
    const commands = [];
    let i = 0;
    while (i < tokens.length) {
      const opMatch = matchOperatorAt(tokens, i);
      if (opMatch) {
        const numStart = i + opMatch.consumed;
        const numMatch = parseNumberAt(tokens, numStart);
        if (numMatch && numMatch.value >= 1 && numMatch.value <= 100) {
          const wordNum = numberToWords(numMatch.value);
          commands.push({
            operator: opMatch.op,
            operand: numMatch.value,
            matchedPhrase: opMatch.phrase + " " + wordNum,
          });
          i = numStart + numMatch.consumed;
          continue;
        }
      }
      i += 1;
    }
    return commands;
  }

  function matchArithmeticUtterance(transcript, activeGates) {
    if (typeof transcript !== "string" || !transcript.trim()) return null;
    if (!Array.isArray(activeGates) || activeGates.length === 0) return null;

    const commands = parseArithmeticCommands(transcript);
    if (commands.length === 0) return null;

    // Prefer the newest (rightmost) parsed command that matches an active gate
    for (let c = commands.length - 1; c >= 0; c -= 1) {
      const cmd = commands[c];
      for (let g = 0; g < activeGates.length; g += 1) {
        const spec = extractGateSpec(activeGates[g]);
        if (!spec) continue;
        if (spec.op === cmd.operator && spec.operand === cmd.operand) {
          return {
            gateIndex: g,
            operator: spec.op,
            operand: spec.operand,
            matchedPhrase: cmd.matchedPhrase,
            transcript: transcript,
          };
        }
      }
    }

    return null;
  }

  return {
    CANONICAL_OPS,
    GRAMMAR_SYNONYMS,
    UNIT_AND_TEEN_MAP,
    TENS_MAP,
    normalizeOperator,
    numberToWords,
    buildArithmeticGrammar,
    parseSpokenNumber,
    parseArithmeticCommands,
    matchArithmeticUtterance,
  };
});
