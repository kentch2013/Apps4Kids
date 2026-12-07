(function (root, factory) {
  const api = factory();
  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  }
  if (root) {
    root.Apps4KidsFactFamilyRules = api;
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  const TESTING_MAX_CAP = 11;
  const DEFAULT_MIN_NUMBER = 1;
  const DEFAULT_MAX_NUMBER = 10;
  const DEFAULT_COMPLETER_WEIGHT = 0.78;
  const ENDGAME_BUBBLE_THRESHOLD = 4;

  const RANGE_PRESETS = Object.freeze([
    Object.freeze({ id: "1-5", label: "1–5", minNumber: 1, maxNumber: 5 }),
    Object.freeze({ id: "1-8", label: "1–8", minNumber: 1, maxNumber: 8 }),
    Object.freeze({ id: "1-10", label: "1–10", minNumber: 1, maxNumber: 10 }),
    Object.freeze({ id: "1-11", label: "1–11", minNumber: 1, maxNumber: 11 }),
  ]);

  function normalizeRange(options) {
    if (typeof options === "string") {
      const preset = RANGE_PRESETS.find((p) => p.id === options);
      if (preset) {
        return { minNumber: preset.minNumber, maxNumber: preset.maxNumber };
      }
    }
    const opts = options && typeof options === "object" ? options : {};
    if (typeof opts.preset === "string") {
      const preset = RANGE_PRESETS.find((p) => p.id === opts.preset);
      if (preset) {
        return { minNumber: preset.minNumber, maxNumber: preset.maxNumber };
      }
    }
    const rawMin = Number.isInteger(opts.minNumber)
      ? opts.minNumber
      : DEFAULT_MIN_NUMBER;
    const minNumber = Math.max(1, rawMin);
    const rawMax = Number.isInteger(opts.maxNumber)
      ? opts.maxNumber
      : DEFAULT_MAX_NUMBER;
    const maxNumber = Math.max(minNumber + 1, rawMax);
    return { minNumber, maxNumber };
  }

  function readCellValue(cell) {
    if (cell === null || cell === undefined) return null;
    const val = typeof cell === "object" ? cell.value : cell;
    return Number.isInteger(val) && val > 0 ? val : null;
  }

  function defaultGetNeighbors(grid, row, col, parityOffset) {
    const p = Number(parityOffset) || 0;
    const offset = (((row + p) % 2) + 2) % 2 === 1;
    const deltas = offset
      ? [
          [0, -1],
          [0, 1],
          [-1, 0],
          [-1, 1],
          [1, 0],
          [1, 1],
        ]
      : [
          [0, -1],
          [0, 1],
          [-1, -1],
          [-1, 0],
          [1, -1],
          [1, 0],
        ];
    const out = [];
    for (let i = 0; i < deltas.length; i += 1) {
      const nr = row + deltas[i][0];
      const nc = col + deltas[i][1];
      if (nr >= 0 && nr < grid.length && nc >= 0 && nc < grid[nr].length) {
        out.push({ row: nr, col: nc });
      }
    }
    return out;
  }

  function cellKey(row, col) {
    return `${row},${col}`;
  }

  function areCellsNeighbors(grid, a, b, parityOffset, getNeighborsFn) {
    const neighbors = getNeighborsFn(grid, a.row, a.col, parityOffset);
    for (let i = 0; i < neighbors.length; i += 1) {
      if (neighbors[i].row === b.row && neighbors[i].col === b.col) {
        return true;
      }
    }
    return false;
  }

  function evaluateOrderedTriple(grid, triple, parityOffset, getNeighborsFn) {
    const [c0, c1, c2] = triple;
    const e01 = areCellsNeighbors(grid, c0, c1, parityOffset, getNeighborsFn);
    const e12 = areCellsNeighbors(grid, c1, c2, parityOffset, getNeighborsFn);
    const e02 = areCellsNeighbors(grid, c0, c2, parityOffset, getNeighborsFn);

    // Must be a connected 3-node subgraph
    const edgeCount = (e01 ? 1 : 0) + (e12 ? 1 : 0) + (e02 ? 1 : 0);
    if (edgeCount < 2) return null;

    const adj = [
      [false, e01, e02],
      [e01, false, e12],
      [e02, e12, false],
    ];

    // Try each cell index as the sum C; the remaining two are parts A and B
    const sumCandidates = [
      { sumIdx: 0, partAIdx: 1, partBIdx: 2 },
      { sumIdx: 1, partAIdx: 0, partBIdx: 2 },
      { sumIdx: 2, partAIdx: 0, partBIdx: 1 },
    ];

    for (let i = 0; i < sumCandidates.length; i += 1) {
      const { sumIdx, partAIdx, partBIdx } = sumCandidates[i];
      const partA = triple[partAIdx];
      const partB = triple[partBIdx];
      const sumC = triple[sumIdx];

      if (partA.value + partB.value !== sumC.value) continue;

      // Strict ordered fact-sentence rule:
      // 1) Parts A and B MUST directly touch each other (rejects split-parts like 4-10-6).
      // 2) At least one part MUST touch the sum C.
      const partsTouch = adj[partAIdx][partBIdx];
      const sumTouchesPart = adj[partAIdx][sumIdx] || adj[partBIdx][sumIdx];
      if (!partsTouch || !sumTouchesPart) continue;

      const low = Math.min(partA.value, partB.value);
      const high = Math.max(partA.value, partB.value);
      return {
        cells: [partA, partB, sumC],
        parts: [low, high],
        sum: sumC.value,
        equation: `${low} + ${high} = ${sumC.value}`,
        shape: edgeCount === 3 ? "triangle" : "chain",
      };
    }
    return null;
  }

  function findFactSentenceMatches(grid, placedCell, options) {
    const opts = options || {};
    const parityOffset = Number(opts.parityOffset) || 0;
    const getNeighborsFn =
      typeof opts.getNeighbors === "function"
        ? opts.getNeighbors
        : defaultGetNeighbors;

    if (
      !Array.isArray(grid) ||
      !placedCell ||
      !Number.isInteger(placedCell.row) ||
      !Number.isInteger(placedCell.col)
    ) {
      return { matchedCells: [], groups: [] };
    }

    const pRow = placedCell.row;
    const pCol = placedCell.col;
    if (pRow < 0 || pRow >= grid.length || pCol < 0 || pCol >= grid[pRow].length) {
      return { matchedCells: [], groups: [] };
    }

    const pVal = readCellValue(grid[pRow][pCol]);
    if (pVal === null) {
      return { matchedCells: [], groups: [] };
    }

    const pNode = { row: pRow, col: pCol, value: pVal };
    const pKey = cellKey(pRow, pCol);

    const occupiedNeighbors = [];
    const rawNbs = getNeighborsFn(grid, pRow, pCol, parityOffset);
    for (let i = 0; i < rawNbs.length; i += 1) {
      const nb = rawNbs[i];
      const val = readCellValue(grid[nb.row][nb.col]);
      if (val !== null) {
        occupiedNeighbors.push({ row: nb.row, col: nb.col, value: val });
      }
    }

    const seenTriples = new Set();
    const candidateTriples = [];

    function addTriple(a, b, c) {
      const keys = [
        cellKey(a.row, a.col),
        cellKey(b.row, b.col),
        cellKey(c.row, c.col),
      ].sort();
      if (keys[0] === keys[1] || keys[1] === keys[2]) return;
      const sig = keys.join("|");
      if (seenTriples.has(sig)) return;
      seenTriples.add(sig);
      candidateTriples.push([a, b, c]);
    }

    // Case 1: P is connected to two occupied neighbors A and B (A - P - B or triangle)
    for (let i = 0; i < occupiedNeighbors.length; i += 1) {
      for (let j = i + 1; j < occupiedNeighbors.length; j += 1) {
        addTriple(pNode, occupiedNeighbors[i], occupiedNeighbors[j]);
      }
    }

    // Case 2: P -> A -> B (where B is an occupied neighbor of A, B != P)
    for (let i = 0; i < occupiedNeighbors.length; i += 1) {
      const a = occupiedNeighbors[i];
      const aNbs = getNeighborsFn(grid, a.row, a.col, parityOffset);
      for (let j = 0; j < aNbs.length; j += 1) {
        const nb = aNbs[j];
        if (cellKey(nb.row, nb.col) === pKey) continue;
        const val = readCellValue(grid[nb.row][nb.col]);
        if (val !== null) {
          addTriple(pNode, a, { row: nb.row, col: nb.col, value: val });
        }
      }
    }

    const groups = [];
    const matchedMap = new Map();

    for (let i = 0; i < candidateTriples.length; i += 1) {
      const match = evaluateOrderedTriple(
        grid,
        candidateTriples[i],
        parityOffset,
        getNeighborsFn
      );
      if (match) {
        groups.push(match);
        for (let k = 0; k < match.cells.length; k += 1) {
          const cell = match.cells[k];
          matchedMap.set(cellKey(cell.row, cell.col), cell);
        }
      }
    }

    return {
      matchedCells: Array.from(matchedMap.values()),
      groups,
    };
  }

  function findExposedCompleterValues(grid, options) {
    const opts = options || {};
    const { minNumber, maxNumber } = normalizeRange(opts);
    const parityOffset = Number(opts.parityOffset) || 0;
    const getNeighborsFn =
      typeof opts.getNeighbors === "function"
        ? opts.getNeighbors
        : defaultGetNeighbors;

    const completers = [];
    const seenPairs = new Set();

    function hasEmptyNeighbor(r, c) {
      const nbs = getNeighborsFn(grid, r, c, parityOffset);
      for (let i = 0; i < nbs.length; i += 1) {
        if (readCellValue(grid[nbs[i].row][nbs[i].col]) === null) {
          return true;
        }
      }
      return false;
    }

    for (let r = 0; r < grid.length; r += 1) {
      for (let c = 0; c < grid[r].length; c += 1) {
        const valA = readCellValue(grid[r][c]);
        if (valA === null) continue;
        const aExposed = hasEmptyNeighbor(r, c);
        const nbs = getNeighborsFn(grid, r, c, parityOffset);

        for (let i = 0; i < nbs.length; i += 1) {
          const nb = nbs[i];
          const valB = readCellValue(grid[nb.row][nb.col]);
          if (valB === null) continue;

          const pairSig = [cellKey(r, c), cellKey(nb.row, nb.col)].sort().join("|");
          if (seenPairs.has(pairSig)) continue;
          seenPairs.add(pairSig);

          const bExposed = hasEmptyNeighbor(nb.row, nb.col);
          if (!aExposed && !bExposed) continue;

          // Sum completion: valA + valB = z (valid when landing next to A or B)
          const sum = valA + valB;
          if (sum >= minNumber && sum <= maxNumber) {
            completers.push(sum);
          }

          // Missing-part completion:
          // If valA > valB, z = valA - valB must land touching B (so z-B-A has parts z,B touching)
          if (valA > valB && bExposed) {
            const diff = valA - valB;
            if (diff >= minNumber && diff <= maxNumber) {
              completers.push(diff);
            }
          }
          // If valB > valA, z = valB - valA must land touching A (so z-A-B has parts z,A touching)
          if (valB > valA && aExposed) {
            const diff = valB - valA;
            if (diff >= minNumber && diff <= maxNumber) {
              completers.push(diff);
            }
          }
        }
      }
    }

    return completers;
  }

  function pickNextBubbleValue(grid, options) {
    const opts = options || {};
    const { minNumber, maxNumber } = normalizeRange(opts);
    const rng = typeof opts.rng === "function" ? opts.rng : Math.random;
    const mode = opts.mode === "endless" ? "endless" : "clear";
    const completerWeight =
      typeof opts.completerWeight === "number"
        ? Math.max(0, Math.min(1, opts.completerWeight))
        : DEFAULT_COMPLETER_WEIGHT;

    let occupiedCount = 0;
    let lastOccupiedVal = null;
    for (let r = 0; r < grid.length; r += 1) {
      for (let c = 0; c < grid[r].length; c += 1) {
        const v = readCellValue(grid[r][c]);
        if (v !== null) {
          occupiedCount += 1;
          lastOccupiedVal = v;
        }
      }
    }

    const completers = findExposedCompleterValues(grid, opts);
    const effectiveWeight =
      mode === "clear" && occupiedCount <= ENDGAME_BUBBLE_THRESHOLD
        ? 1.0
        : completerWeight;

    if (completers.length > 0 && rng() < effectiveWeight) {
      const idx = Math.floor(rng() * completers.length) % completers.length;
      return completers[idx];
    }

    // Single bubble left on board: pick a partner that keeps a completable fact within [min, max]
    if (occupiedCount === 1 && lastOccupiedVal !== null) {
      const partners = [];
      for (let v = minNumber; v <= maxNumber; v += 1) {
        if (
          lastOccupiedVal + v <= maxNumber ||
          Math.abs(lastOccupiedVal - v) >= minNumber
        ) {
          partners.push(v);
        }
      }
      if (partners.length > 0) {
        const idx = Math.floor(rng() * partners.length) % partners.length;
        return partners[idx];
      }
    }

    const span = maxNumber - minNumber + 1;
    return minNumber + (Math.floor(rng() * span) % span);
  }

  function generateInitialBoard(options) {
    const opts = options || {};
    const { minNumber, maxNumber } = normalizeRange(opts);
    const rows = Number.isInteger(opts.rows) ? Math.max(1, opts.rows) : 3;
    const maxRows = Number.isInteger(opts.maxRows) ? opts.maxRows : 10;
    const parityOffset = opts.rowParityOffset === 1 ? 1 : 0;
    const rng = typeof opts.rng === "function" ? opts.rng : Math.random;

    const grid = [];
    for (let r = 0; r < maxRows; r += 1) {
      const cols = (((r + parityOffset) % 2) + 2) % 2 === 1 ? 6 : 7;
      grid.push(new Array(cols).fill(null));
    }

    const span = maxNumber - minNumber + 1;
    for (let r = 0; r < Math.min(rows, maxRows); r += 1) {
      for (let c = 0; c < grid[r].length; c += 1) {
        // Pick a value that does not accidentally pre-form a completed fact sentence
        let chosen = minNumber + (Math.floor(rng() * span) % span);
        for (let attempt = 0; attempt < 8; attempt += 1) {
          const cand = minNumber + (Math.floor(rng() * span) % span);
          grid[r][c] = { value: cand };
          const check = findFactSentenceMatches(
            grid,
            { row: r, col: c },
            { parityOffset }
          );
          if (check.groups.length === 0) {
            chosen = cand;
            break;
          }
        }
        grid[r][c] = { value: chosen };
      }
    }

    return grid;
  }

  function generateEndlessRow(cols, options) {
    const opts = options || {};
    const { minNumber, maxNumber } = normalizeRange(opts);
    const rng = typeof opts.rng === "function" ? opts.rng : Math.random;
    const span = maxNumber - minNumber + 1;
    const row = [];
    for (let c = 0; c < cols; c += 1) {
      row.push({ value: minNumber + (Math.floor(rng() * span) % span) });
    }
    return row;
  }

  return {
    TESTING_MAX_CAP,
    DEFAULT_MIN_NUMBER,
    DEFAULT_MAX_NUMBER,
    DEFAULT_COMPLETER_WEIGHT,
    ENDGAME_BUBBLE_THRESHOLD,
    RANGE_PRESETS,
    normalizeRange,
    findFactSentenceMatches,
    findExposedCompleterValues,
    pickNextBubbleValue,
    generateInitialBoard,
    generateEndlessRow,
  };
});
