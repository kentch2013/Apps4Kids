(function (root, factory) {
  const api = factory();
  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  }
  if (root) {
    root.Apps4KidsCoordinateGrid = api;
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  const ALPHABET_CHUNKS = Object.freeze([
    Object.freeze({ id: "A-E", letters: Object.freeze(["A", "B", "C", "D", "E"]) }),
    Object.freeze({ id: "F-J", letters: Object.freeze(["F", "G", "H", "I", "J"]) }),
    Object.freeze({ id: "K-O", letters: Object.freeze(["K", "L", "M", "N", "O"]) }),
    Object.freeze({ id: "P-T", letters: Object.freeze(["P", "Q", "R", "S", "T"]) }),
    Object.freeze({ id: "V-Z", letters: Object.freeze(["V", "W", "X", "Y", "Z"]) }),
  ]);

  const ALPHABET_CHUNK_MAP = Object.freeze({
    "A-E": ALPHABET_CHUNKS[0].letters,
    "F-J": ALPHABET_CHUNKS[1].letters,
    "K-O": ALPHABET_CHUNKS[2].letters,
    "P-T": ALPHABET_CHUNKS[3].letters,
    "V-Z": ALPHABET_CHUNKS[4].letters,
    "U-Y": Object.freeze(["U", "V", "W", "X", "Y"]),
  });

  const E_SET_LETTERS = Object.freeze(["B", "C", "D", "E"]);

  const GRID_PRESETS = Object.freeze({
    "5x2": Object.freeze({
      id: "5x2",
      label: "Easy (5x2)",
      cols: 5,
      rows: 2,
      totalCards: 10,
      pairCount: 5,
    }),
    "5x4": Object.freeze({
      id: "5x4",
      label: "Challenge (5x4)",
      cols: 5,
      rows: 4,
      totalCards: 20,
      pairCount: 10,
    }),
  });

  const LETTER_PHONETIC_ALIASES = Object.freeze({
    A: Object.freeze(["a", "ay", "eh", "hey"]),
    B: Object.freeze(["b", "bee", "be", "bea", "beat"]),
    C: Object.freeze(["c", "see", "sea", "si", "cee"]),
    D: Object.freeze(["d", "dee", "de", "tea"]),
    E: Object.freeze(["e", "ee", "he", "ea"]),
    F: Object.freeze(["f", "ef", "eff"]),
    G: Object.freeze(["g", "gee", "ji"]),
    H: Object.freeze(["h", "aitch", "each"]),
    I: Object.freeze(["i", "eye", "aye"]),
    J: Object.freeze(["j", "jay", "jaye"]),
    K: Object.freeze(["k", "kay", "ok", "okay"]),
    L: Object.freeze(["l", "el", "ell"]),
    M: Object.freeze(["m", "em"]),
    N: Object.freeze(["n", "en"]),
    O: Object.freeze(["o", "oh", "owe"]),
    P: Object.freeze(["p", "pee", "pea"]),
    Q: Object.freeze(["q", "cue", "queue", "kew"]),
    R: Object.freeze(["r", "are", "ar"]),
    S: Object.freeze(["s", "es", "ess"]),
    T: Object.freeze(["t", "tee", "tea"]),
    U: Object.freeze(["u", "you", "yew", "ewe"]),
    V: Object.freeze(["v", "vee", "we"]),
    W: Object.freeze(["w", "double u", "double you"]),
    X: Object.freeze(["x", "ex", "ecks"]),
    Y: Object.freeze(["y", "why", "wye"]),
    Z: Object.freeze(["z", "zee", "zed"]),
  });

  const ROW_NUMBER_ALIASES = Object.freeze({
    1: Object.freeze(["1", "one", "won", "wan"]),
    2: Object.freeze(["2", "two", "to", "too", "tu"]),
    3: Object.freeze(["3", "three", "tree", "fwee", "thwee"]),
    4: Object.freeze(["4", "four", "for", "fore", "fow"]),
  });

  const FILLER_WORDS = new Set([
    "um",
    "uh",
    "the",
    "card",
    "flip",
    "pick",
    "open",
    "please",
  ]);

  const CONTROL_REPEAT = new Set(["repeat", "again"]);
  const CONTROL_STOP = new Set(["stop", "pause"]);

  function getChunkByIdOrIndex(chunkIdOrIndex) {
    if (typeof chunkIdOrIndex === "number" && Number.isFinite(chunkIdOrIndex)) {
      const idx =
        ((Math.trunc(chunkIdOrIndex) % ALPHABET_CHUNKS.length) +
          ALPHABET_CHUNKS.length) %
        ALPHABET_CHUNKS.length;
      return {
        id: ALPHABET_CHUNKS[idx].id,
        letters: ALPHABET_CHUNKS[idx].letters,
        chunkIndex: idx,
      };
    }

    if (typeof chunkIdOrIndex === "string") {
      const upper = chunkIdOrIndex.trim().toUpperCase();
      if (Object.prototype.hasOwnProperty.call(ALPHABET_CHUNK_MAP, upper)) {
        const idx = ALPHABET_CHUNKS.findIndex((c) => c.id === upper);
        return {
          id: upper,
          letters: ALPHABET_CHUNK_MAP[upper],
          chunkIndex: idx >= 0 ? idx : 0,
        };
      }
    }

    return {
      id: ALPHABET_CHUNKS[0].id,
      letters: ALPHABET_CHUNKS[0].letters,
      chunkIndex: 0,
    };
  }

  function getNextChunkId(currentChunkId) {
    const upper = String(currentChunkId || "A-E").trim().toUpperCase();
    if (upper === "U-Y") {
      return "V-Z";
    }
    const idx = ALPHABET_CHUNKS.findIndex((c) => c.id === upper);
    if (idx === -1) {
      return ALPHABET_CHUNKS[0].id;
    }
    return ALPHABET_CHUNKS[(idx + 1) % ALPHABET_CHUNKS.length].id;
  }

  function buildGridCoordinates({ preset = "5x2", chunkId, chunkIndex } = {}) {
    const presetConfig = GRID_PRESETS[preset] || GRID_PRESETS["5x2"];
    const chunk = getChunkByIdOrIndex(chunkId !== undefined ? chunkId : chunkIndex);
    const columns = chunk.letters.slice(0, presetConfig.cols);
    const rows = [];
    for (let r = 1; r <= presetConfig.rows; r++) {
      rows.push(r);
    }

    const coordinates = [];
    for (const row of rows) {
      for (const col of columns) {
        coordinates.push({
          id: `${col}${row}`,
          col,
          row,
        });
      }
    }

    return {
      preset: presetConfig.id,
      chunkId: chunk.id,
      chunkIndex: chunk.chunkIndex,
      columns,
      rows,
      coordinates,
    };
  }

  function buildActiveGrammar(activeCells) {
    const cells = Array.isArray(activeCells) ? activeCells : [];
    const coordSet = new Set();
    const colSet = new Set();
    const rowSet = new Set();

    for (const cell of cells) {
      if (!cell || !cell.id) continue;
      coordSet.add(cell.id);
      if (cell.col) colSet.add(cell.col);
      if (cell.row !== undefined && cell.row !== null) rowSet.add(Number(cell.row));
    }

    const coordinates = Array.from(coordSet);
    const columns = Array.from(colSet);
    const rows = Array.from(rowSet).sort((a, b) => a - b);

    const phraseSet = new Set(["repeat", "stop"]);
    for (const coord of coordinates) {
      phraseSet.add(coord.toLowerCase());
    }
    for (const col of columns) {
      const aliases = LETTER_PHONETIC_ALIASES[col] || [col.toLowerCase()];
      for (const a of aliases) {
        phraseSet.add(a);
      }
    }
    for (const row of rows) {
      const aliases = ROW_NUMBER_ALIASES[row] || [String(row)];
      for (const a of aliases) {
        phraseSet.add(a);
      }
    }

    return {
      coordinates,
      columns,
      rows,
      phrases: Array.from(phraseSet),
    };
  }

  function normalizeTranscriptTokens(transcript) {
    const cleaned = String(transcript || "")
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, " ")
      .replace(/\s+/g, " ")
      .trim();
    if (!cleaned) return [];

    const rawTokens = cleaned.split(" ");
    const tokens = [];
    for (const tok of rawTokens) {
      if (FILLER_WORDS.has(tok)) continue;
      // Split combined alphanumeric tokens like "a2" or "2a"
      const alphaNum = tok.match(/^([a-z]+)(\d+)$/);
      if (alphaNum) {
        tokens.push(alphaNum[1], alphaNum[2]);
        continue;
      }
      const numAlpha = tok.match(/^(\d+)([a-z]+)$/);
      if (numAlpha) {
        tokens.push(numAlpha[1], numAlpha[2]);
        continue;
      }
      tokens.push(tok);
    }
    return tokens;
  }

  function matchColumnToken(token, activeColumns) {
    for (const col of activeColumns) {
      const aliases = LETTER_PHONETIC_ALIASES[col] || [col.toLowerCase()];
      if (aliases.includes(token)) {
        return col;
      }
    }
    return null;
  }

  function matchRowToken(token, activeRows) {
    for (const row of activeRows) {
      const aliases = ROW_NUMBER_ALIASES[row] || [String(row)];
      if (aliases.includes(token)) {
        return row;
      }
    }
    return null;
  }

  function parseTokens(tokens, activeColumns, activeRows) {
    let col = null;
    let row = null;
    for (const tok of tokens) {
      if (col === null) {
        const matchedCol = matchColumnToken(tok, activeColumns);
        if (matchedCol !== null) {
          col = matchedCol;
          continue;
        }
      }
      if (row === null) {
        const matchedRow = matchRowToken(tok, activeRows);
        if (matchedRow !== null) {
          row = matchedRow;
          continue;
        }
      }
    }
    return { col, row };
  }

  function parseCoordinateUtterance(input, context = {}) {
    const transcript =
      typeof input === "string" ? input : input && input.transcript ? input.transcript : "";
    const confidence =
      typeof input === "object" && input !== null && typeof input.confidence === "number"
        ? input.confidence
        : 1.0;
    const alternatives =
      typeof input === "object" && input !== null && Array.isArray(input.alternatives)
        ? input.alternatives
        : [];

    const activeCells = Array.isArray(context.activeCells) ? context.activeCells : [];
    const activeCellIds = new Set(activeCells.map((c) => c.id));
    const activeColumns = Array.isArray(context.columns)
      ? context.columns
      : Array.from(new Set(activeCells.map((c) => c.col)));
    const activeRows = Array.isArray(context.rows)
      ? context.rows
      : Array.from(new Set(activeCells.map((c) => Number(c.row))));

    const lowConfidenceThreshold =
      typeof context.lowConfidenceThreshold === "number"
        ? context.lowConfidenceThreshold
        : 0.65;
    const tieMargin =
      typeof context.tieMargin === "number" ? context.tieMargin : 0.12;

    const tokens = normalizeTranscriptTokens(transcript);
    if (tokens.length === 0) {
      return { type: "no_match", confidence };
    }

    for (const tok of tokens) {
      if (CONTROL_REPEAT.has(tok)) {
        return { type: "control", command: "repeat", confidence };
      }
      if (CONTROL_STOP.has(tok)) {
        return { type: "control", command: "stop", confidence };
      }
    }

    const parsed = parseTokens(tokens, activeColumns, activeRows);
    let { col, row } = parsed;

    // E-set parity & tie detection when a row is known and col is in E-set
    if (col !== null && row !== null && E_SET_LETTERS.includes(col)) {
      const activeESetOnRow = activeCells
        .filter((c) => Number(c.row) === row && E_SET_LETTERS.includes(c.col))
        .map((c) => c.id);

      // Row-number parity: if strictly 1 active E-set cell remains on that row, resolve unambiguously
      if (activeESetOnRow.length === 1) {
        const soleId = activeESetOnRow[0];
        return {
          type: "coordinate",
          cardId: soleId,
          col: soleId[0],
          row,
          combined: true,
          confidence,
        };
      }

      if (activeESetOnRow.length >= 2) {
        const altMatches = [];
        for (const alt of alternatives) {
          const altTokens = normalizeTranscriptTokens(alt && alt.text ? alt.text : "");
          const altParsed = parseTokens(altTokens, activeColumns, activeRows);
          if (altParsed.col && altParsed.row === row && E_SET_LETTERS.includes(altParsed.col)) {
            const altId = `${altParsed.col}${row}`;
            if (activeCellIds.has(altId)) {
              const altConf = typeof alt.confidence === "number" ? alt.confidence : confidence;
              if (Math.abs(confidence - altConf) <= tieMargin) {
                altMatches.push(altId);
              }
            }
          }
        }

        const primaryId = `${col}${row}`;
        const hasTieAlt = altMatches.some((id) => id !== primaryId);

        if (hasTieAlt || confidence < lowConfidenceThreshold) {
          const candidates = [];
          if (activeCellIds.has(primaryId)) {
            candidates.push(primaryId);
          }
          for (const id of activeESetOnRow) {
            if (!candidates.includes(id)) {
              candidates.push(id);
            }
          }
          return {
            type: "ambiguous",
            reason: "e_set_tie",
            row,
            candidates,
            confidence,
          };
        }
      }
    }

    if (col !== null && row !== null) {
      const cardId = `${col}${row}`;
      if (!activeCellIds.has(cardId)) {
        return { type: "ignored", reason: "cell_unavailable", cardId, confidence };
      }
      return {
        type: "coordinate",
        cardId,
        col,
        row,
        combined: true,
        confidence,
      };
    }

    if (col !== null) {
      if (context.highlightedRow !== null && context.highlightedRow !== undefined) {
        const targetRow = Number(context.highlightedRow);
        if (E_SET_LETTERS.includes(col)) {
          const activeESetOnRow = activeCells
            .filter((c) => Number(c.row) === targetRow && E_SET_LETTERS.includes(c.col))
            .map((c) => c.id);

          if (activeESetOnRow.length === 1) {
            const soleId = activeESetOnRow[0];
            return {
              type: "coordinate",
              cardId: soleId,
              col: soleId[0],
              row: targetRow,
              combined: false,
              confidence,
            };
          }

          if (activeESetOnRow.length >= 2) {
            const altMatches = [];
            for (const alt of alternatives) {
              const altTokens = normalizeTranscriptTokens(alt && alt.text ? alt.text : "");
              const altParsed = parseTokens(altTokens, activeColumns, activeRows);
              if (altParsed.col && E_SET_LETTERS.includes(altParsed.col)) {
                const altId = `${altParsed.col}${targetRow}`;
                if (activeCellIds.has(altId)) {
                  const altConf = typeof alt.confidence === "number" ? alt.confidence : confidence;
                  if (Math.abs(confidence - altConf) <= tieMargin) {
                    altMatches.push(altId);
                  }
                }
              }
            }

            const primaryId = `${col}${targetRow}`;
            const hasTieAlt = altMatches.some((id) => id !== primaryId);

            if (hasTieAlt || confidence < lowConfidenceThreshold) {
              const candidates = [];
              if (activeCellIds.has(primaryId)) {
                candidates.push(primaryId);
              }
              for (const id of activeESetOnRow) {
                if (!candidates.includes(id)) {
                  candidates.push(id);
                }
              }
              return {
                type: "ambiguous",
                reason: "e_set_tie",
                row: targetRow,
                candidates,
                confidence,
              };
            }
          }
        }

        const cardId = `${col}${targetRow}`;
        if (!activeCellIds.has(cardId)) {
          return { type: "ignored", reason: "cell_unavailable", cardId, confidence };
        }
        return {
          type: "coordinate",
          cardId,
          col,
          row: targetRow,
          combined: false,
          confidence,
        };
      }
      return {
        type: "column",
        col,
        confidence,
      };
    }

    if (row !== null) {
      if (context.highlightedColumn !== null && context.highlightedColumn !== undefined) {
        const cardId = `${context.highlightedColumn}${row}`;
        if (!activeCellIds.has(cardId)) {
          return { type: "ignored", reason: "cell_unavailable", cardId, confidence };
        }
        return {
          type: "coordinate",
          cardId,
          col: context.highlightedColumn,
          row,
          combined: false,
          confidence,
        };
      }
      return {
        type: "row",
        row,
        confidence,
      };
    }

    return { type: "no_match", confidence };
  }

  return {
    ALPHABET_CHUNKS,
    ALPHABET_CHUNK_MAP,
    E_SET_LETTERS,
    GRID_PRESETS,
    LETTER_PHONETIC_ALIASES,
    ROW_NUMBER_ALIASES,
    getChunkByIdOrIndex,
    getNextChunkId,
    buildGridCoordinates,
    buildActiveGrammar,
    parseCoordinateUtterance,
  };
});
