(function (root, factory) {
  const api = factory();
  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  }
  if (root) {
    root.Apps4KidsHexBubbleEngine = api;
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  const EVEN_ROW_COLS = 7;
  const ODD_ROW_COLS = 6;
  const DEFAULT_MAX_ROWS = 10;
  const DEFAULT_DANGER_ROW = 8;
  const DEFAULT_ENDLESS_ROW_INTERVAL = 5;
  const BUBBLE_DIAMETER = 1.0;
  const BUBBLE_RADIUS = 0.5;
  const ROW_HEIGHT = Math.sqrt(3) / 2;
  const BOARD_WIDTH = EVEN_ROW_COLS * BUBBLE_DIAMETER;
  const COLLISION_DIST = 0.92;
  const RAY_STEP = 0.05;

  function isOffsetRow(row, parityOffset) {
    const p = Number(parityOffset) || 0;
    return ((row + p) % 2 + 2) % 2 === 1;
  }

  function getRowCols(row, parityOffset) {
    return isOffsetRow(row, parityOffset) ? ODD_ROW_COLS : EVEN_ROW_COLS;
  }

  function isValidCell(row, col, maxRows, parityOffset) {
    const rows = Number.isInteger(maxRows) ? maxRows : DEFAULT_MAX_ROWS;
    if (!Number.isInteger(row) || !Number.isInteger(col)) return false;
    if (row < 0 || row >= rows) return false;
    return col >= 0 && col < getRowCols(row, parityOffset);
  }

  function cellCenter(row, col, parityOffset) {
    const offset = isOffsetRow(row, parityOffset);
    return {
      x: col + (offset ? 1.0 : 0.5),
      y: BUBBLE_RADIUS + row * ROW_HEIGHT,
    };
  }

  function createEmptyGrid(maxRows, parityOffset) {
    const rows = Number.isInteger(maxRows) ? maxRows : DEFAULT_MAX_ROWS;
    const p = Number(parityOffset) || 0;
    const grid = [];
    for (let r = 0; r < rows; r += 1) {
      grid.push(new Array(getRowCols(r, p)).fill(null));
    }
    return grid;
  }

  function cloneGrid(grid) {
    return grid.map((row) => row.map((cell) => (cell ? { ...cell } : null)));
  }

  function getNeighbors(grid, row, col, parityOffset) {
    const maxRows = Array.isArray(grid) ? grid.length : DEFAULT_MAX_ROWS;
    const p = Number(parityOffset) || 0;
    const offset = isOffsetRow(row, p);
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
      if (isValidCell(nr, nc, maxRows, p)) {
        out.push({ row: nr, col: nc });
      }
    }
    return out;
  }

  function countOccupied(grid) {
    let count = 0;
    for (let r = 0; r < grid.length; r += 1) {
      for (let c = 0; c < grid[r].length; c += 1) {
        if (grid[r][c] !== null && grid[r][c] !== undefined) {
          count += 1;
        }
      }
    }
    return count;
  }

  function getLauncherOrigin(dangerRow) {
    const dr = Number.isInteger(dangerRow) ? dangerRow : DEFAULT_DANGER_ROW;
    return {
      x: BOARD_WIDTH / 2,
      y: BUBBLE_RADIUS + (dr + 1.2) * ROW_HEIGHT,
    };
  }

  function clampAimIndex(aimIndex) {
    const n = Math.round(Number(aimIndex));
    if (!Number.isFinite(n)) return 3;
    return Math.max(0, Math.min(EVEN_ROW_COLS - 1, n));
  }

  function getBoardFrontierY(state, originY) {
    if (!state || !Array.isArray(state.grid)) {
      return BUBBLE_RADIUS;
    }
    let lowestRow = -1;
    for (let r = 0; r < state.grid.length; r += 1) {
      const row = state.grid[r];
      if (!Array.isArray(row)) continue;
      for (let c = 0; c < row.length; c += 1) {
        if (row[c] !== null) {
          lowestRow = r;
          break;
        }
      }
    }
    if (lowestRow <= 0) {
      return BUBBLE_RADIUS;
    }
    const frontierY = BUBBLE_RADIUS + lowestRow * ROW_HEIGHT;
    const maxY = typeof originY === "number" ? originY - 1.5 : frontierY;
    return Math.min(frontierY, maxY);
  }

  function getAimTarget(aimIndex, state) {
    const idx = clampAimIndex(aimIndex);
    const origin =
      state && Number.isInteger(state.maxRows)
        ? getLauncherOrigin(state.maxRows)
        : getLauncherOrigin(state && state.dangerRow);
    return {
      x: idx + 0.5,
      y: getBoardFrontierY(state, origin.y),
    };
  }

  function findNearestEmptyCell(grid, x, y, parityOffset, preferredCells) {
    const p = Number(parityOffset) || 0;
    let best = null;
    let bestDistSq = Infinity;

    if (Array.isArray(preferredCells) && preferredCells.length > 0) {
      for (let i = 0; i < preferredCells.length; i += 1) {
        const cand = preferredCells[i];
        if (!isValidCell(cand.row, cand.col, grid.length, p)) continue;
        if (grid[cand.row][cand.col] !== null) continue;
        const center = cellCenter(cand.row, cand.col, p);
        const dx = center.x - x;
        const dy = center.y - y;
        const dSq = dx * dx + dy * dy;
        if (dSq < bestDistSq) {
          bestDistSq = dSq;
          best = { row: cand.row, col: cand.col };
        }
      }
      if (best) return best;
    }

    for (let r = 0; r < grid.length; r += 1) {
      for (let c = 0; c < grid[r].length; c += 1) {
        if (grid[r][c] !== null) continue;
        const center = cellCenter(r, c, p);
        const dx = center.x - x;
        const dy = center.y - y;
        const dSq = dx * dx + dy * dy;
        if (dSq < bestDistSq) {
          bestDistSq = dSq;
          best = { row: r, col: c };
        }
      }
    }
    return best;
  }

  function computeTrajectory(state, aimIndexOverride) {
    const aimIndex = clampAimIndex(
      aimIndexOverride !== undefined ? aimIndexOverride : state.aimIndex
    );
    const p = Number(state.rowParityOffset) || 0;
    const originRow = Number.isInteger(state.maxRows) ? state.maxRows : state.dangerRow;
    const origin = getLauncherOrigin(originRow);
    const target = getAimTarget(aimIndex, state);

    const dxTotal = target.x - origin.x;
    const dyTotal = target.y - origin.y;
    const len = Math.hypot(dxTotal, dyTotal) || 1;
    const ux = dxTotal / len;
    const uy = dyTotal / len;

    const occupied = [];
    for (let r = 0; r < state.grid.length; r += 1) {
      for (let c = 0; c < state.grid[r].length; c += 1) {
        if (state.grid[r][c] !== null) {
          const center = cellCenter(r, c, p);
          occupied.push({ row: r, col: c, x: center.x, y: center.y });
        }
      }
    }

    const points = [{ x: origin.x, y: origin.y }];
    let prevX = origin.x;
    let prevY = origin.y;
    let hitType = "ceiling";
    let hitBubble = null;
    let hitX = target.x;
    let hitY = BUBBLE_RADIUS;

    const distToCeiling = uy < 0 ? (BUBBLE_RADIUS - origin.y) / uy : len;
    const maxDist = Math.max(len + 2.0, distToCeiling + 0.5);
    const collDistSq = COLLISION_DIST * COLLISION_DIST;
    let stepCount = 0;

    for (let d = RAY_STEP; d <= maxDist; d += RAY_STEP) {
      const px = origin.x + ux * d;
      const py = origin.y + uy * d;
      stepCount += 1;

      if (px < BUBBLE_RADIUS || px > BOARD_WIDTH - BUBBLE_RADIUS) {
        hitType = "ceiling";
        hitX = Math.max(BUBBLE_RADIUS, Math.min(BOARD_WIDTH - BUBBLE_RADIUS, prevX));
        hitY = prevY;
        points.push({ x: hitX, y: hitY });
        break;
      }

      if (stepCount % 6 === 0) {
        points.push({ x: px, y: py });
      }

      // Check collision with occupied bubbles (straight line, no wall bounces)
      let closestHit = null;
      let closestHitDistSq = collDistSq;
      for (let i = 0; i < occupied.length; i += 1) {
        const occ = occupied[i];
        const odx = px - occ.x;
        const ody = py - occ.y;
        const distSq = odx * odx + ody * ody;
        if (distSq <= closestHitDistSq) {
          closestHitDistSq = distSq;
          closestHit = occ;
        }
      }

      if (closestHit) {
        hitType = "bubble";
        hitBubble = closestHit;
        hitX = prevX;
        hitY = prevY;
        points.push({ x: px, y: py });
        break;
      }

      if (py <= BUBBLE_RADIUS) {
        hitType = "ceiling";
        hitX = px;
        hitY = BUBBLE_RADIUS;
        points.push({ x: px, y: BUBBLE_RADIUS });
        break;
      }

      prevX = px;
      prevY = py;
    }

    let landingCell = null;
    if (hitType === "bubble" && hitBubble) {
      const neighbors = getNeighbors(state.grid, hitBubble.row, hitBubble.col, p);
      landingCell = findNearestEmptyCell(state.grid, hitX, hitY, p, neighbors);
    } else {
      const topRowCells = [];
      for (let c = 0; c < state.grid[0].length; c += 1) {
        topRowCells.push({ row: 0, col: c });
      }
      landingCell = findNearestEmptyCell(state.grid, hitX, hitY, p, topRowCells);
    }

    if (!landingCell) {
      hitType = "blocked";
    }

    return {
      aimIndex,
      origin,
      target,
      direction: { ux, uy },
      points,
      hitPoint: { x: hitX, y: hitY },
      hitType,
      landingCell,
      landingCenter: landingCell
        ? cellCenter(landingCell.row, landingCell.col, p)
        : null,
    };
  }

  function findFloatingBubbles(grid, parityOffset) {
    const p = Number(parityOffset) || 0;
    const visited = new Set();
    const queue = [];

    if (grid.length > 0) {
      for (let c = 0; c < grid[0].length; c += 1) {
        if (grid[0][c] !== null) {
          const key = `0,${c}`;
          visited.add(key);
          queue.push({ row: 0, col: c });
        }
      }
    }

    let head = 0;
    while (head < queue.length) {
      const cur = queue[head];
      head += 1;
      const neighbors = getNeighbors(grid, cur.row, cur.col, p);
      for (let i = 0; i < neighbors.length; i += 1) {
        const nb = neighbors[i];
        if (grid[nb.row][nb.col] === null) continue;
        const key = `${nb.row},${nb.col}`;
        if (!visited.has(key)) {
          visited.add(key);
          queue.push(nb);
        }
      }
    }

    const floating = [];
    for (let r = 0; r < grid.length; r += 1) {
      for (let c = 0; c < grid[r].length; c += 1) {
        if (grid[r][c] !== null && !visited.has(`${r},${c}`)) {
          floating.push({
            row: r,
            col: c,
            value:
              typeof grid[r][c] === "object" ? grid[r][c].value : grid[r][c],
          });
        }
      }
    }
    return floating;
  }

  function hasDangerOverflow(grid, dangerRow) {
    const dr = Number.isInteger(dangerRow) ? dangerRow : DEFAULT_DANGER_ROW;
    for (let r = dr; r < grid.length; r += 1) {
      for (let c = 0; c < grid[r].length; c += 1) {
        if (grid[r][c] !== null) {
          return true;
        }
      }
    }
    return false;
  }

  function insertTopRow(state, rowValues) {
    const nextParity = state.rowParityOffset === 0 ? 1 : 0;
    const topCols = getRowCols(0, nextParity);
    const newTop = new Array(topCols).fill(null);

    if (Array.isArray(rowValues)) {
      for (let c = 0; c < topCols; c += 1) {
        const v = rowValues[c];
        if (v !== null && v !== undefined) {
          newTop[c] = typeof v === "object" ? { ...v } : { value: v };
        }
      }
    }

    let overflowed = false;
    const droppedRow = state.grid[state.grid.length - 1];
    if (droppedRow) {
      for (let c = 0; c < droppedRow.length; c += 1) {
        if (droppedRow[c] !== null) {
          overflowed = true;
          break;
        }
      }
    }

    const nextGrid = [newTop];
    for (let r = 0; r < state.grid.length - 1; r += 1) {
      nextGrid.push(state.grid[r].map((cell) => (cell ? { ...cell } : null)));
    }

    state.grid = nextGrid;
    state.rowParityOffset = nextParity;

    if (overflowed || hasDangerOverflow(state.grid, state.dangerRow)) {
      state.status = "lost";
      overflowed = true;
    }

    return {
      inserted: true,
      rowParityOffset: state.rowParityOffset,
      topCols,
      overflowed,
      status: state.status,
    };
  }

  function createGameState(options) {
    const opts = options || {};
    const mode = opts.mode === "endless" ? "endless" : "clear";
    const maxRows = Number.isInteger(opts.maxRows)
      ? opts.maxRows
      : DEFAULT_MAX_ROWS;
    const dangerRow = Number.isInteger(opts.dangerRow)
      ? opts.dangerRow
      : DEFAULT_DANGER_ROW;
    const endlessRowInterval =
      Number.isInteger(opts.endlessRowInterval) && opts.endlessRowInterval > 0
        ? opts.endlessRowInterval
        : DEFAULT_ENDLESS_ROW_INTERVAL;
    const rowParityOffset = opts.rowParityOffset === 1 ? 1 : 0;

    const sourceGrid = Array.isArray(opts.initialGrid)
      ? opts.initialGrid
      : Array.isArray(opts.grid)
      ? opts.grid
      : null;

    let grid;
    if (sourceGrid) {
      grid = createEmptyGrid(maxRows, rowParityOffset);
      for (let r = 0; r < Math.min(sourceGrid.length, maxRows); r += 1) {
        const srcRow = sourceGrid[r] || [];
        for (let c = 0; c < Math.min(srcRow.length, grid[r].length); c += 1) {
          const v = srcRow[c];
          if (v !== null && v !== undefined) {
            grid[r][c] = typeof v === "object" ? { ...v } : { value: v };
          }
        }
      }
    } else {
      grid = createEmptyGrid(maxRows, rowParityOffset);
    }

    const aimIndex =
      opts.aimIndex !== undefined ? clampAimIndex(opts.aimIndex) : 3;

    return {
      mode,
      maxRows,
      dangerRow,
      endlessRowInterval,
      rowParityOffset,
      grid,
      aimIndex,
      currentBubble:
        opts.currentBubble !== undefined ? opts.currentBubble : null,
      nextBubble: opts.nextBubble !== undefined ? opts.nextBubble : null,
      shotsFired: 0,
      poppedCount: 0,
      droppedCount: 0,
      familiesPopped: 0,
      score: 0,
      status: "playing",
    };
  }

  function stepAim(state, direction) {
    const prev = state.aimIndex;
    let next = prev;
    if (direction === "left") {
      next = clampAimIndex(prev - 1);
    } else if (direction === "right") {
      next = clampAimIndex(prev + 1);
    }
    state.aimIndex = next;
    return {
      aimIndex: next,
      moved: next !== prev,
      hitEdge: next === prev && (direction === "left" || direction === "right"),
    };
  }

  function fireBubble(state, options) {
    const opts = options || {};
    if (state.status !== "playing") {
      return {
        ok: false,
        reason: "game_not_playing",
        status: state.status,
      };
    }

    const bubbleValue =
      opts.bubbleValue !== undefined ? opts.bubbleValue : state.currentBubble;
    if (bubbleValue === null || bubbleValue === undefined) {
      return {
        ok: false,
        reason: "no_bubble_loaded",
        status: state.status,
      };
    }

    const trajectory = computeTrajectory(state);
    if (!trajectory.landingCell) {
      state.status = "lost";
      return {
        ok: false,
        reason: "board_blocked",
        trajectory,
        status: state.status,
      };
    }

    const { row, col } = trajectory.landingCell;
    const placedCell = {
      row,
      col,
      value: typeof bubbleValue === "object" ? bubbleValue.value : bubbleValue,
    };
    state.grid[row][col] =
      typeof bubbleValue === "object" ? { ...bubbleValue } : { value: bubbleValue };
    state.shotsFired += 1;

    let matchedCells = [];
    let matchGroups = [];
    if (typeof opts.matchRule === "function") {
      const ruleResult = opts.matchRule(state.grid, placedCell, {
        parityOffset: state.rowParityOffset,
        getNeighbors,
      });
      if (ruleResult && Array.isArray(ruleResult.matchedCells)) {
        matchedCells = ruleResult.matchedCells;
      }
      if (ruleResult && Array.isArray(ruleResult.groups)) {
        matchGroups = ruleResult.groups;
      }
    }

    for (let i = 0; i < matchedCells.length; i += 1) {
      const cell = matchedCells[i];
      if (isValidCell(cell.row, cell.col, state.maxRows, state.rowParityOffset)) {
        state.grid[cell.row][cell.col] = null;
      }
    }

    let droppedCells = [];
    if (matchedCells.length > 0) {
      droppedCells = findFloatingBubbles(state.grid, state.rowParityOffset);
      for (let i = 0; i < droppedCells.length; i += 1) {
        const dc = droppedCells[i];
        state.grid[dc.row][dc.col] = null;
      }
    }

    const scoreDelta =
      matchedCells.length * 10 + droppedCells.length * 15 + matchGroups.length * 20;
    state.poppedCount += matchedCells.length;
    state.droppedCount += droppedCells.length;
    state.familiesPopped += matchGroups.length;
    state.score += scoreDelta;

    let insertedRow = null;
    if (state.mode === "clear") {
      if (countOccupied(state.grid) === 0) {
        state.status = "won";
      } else if (hasDangerOverflow(state.grid, state.dangerRow)) {
        state.status = "lost";
      }
    } else if (state.mode === "endless") {
      if (state.shotsFired % state.endlessRowInterval === 0) {
        const nextParity = state.rowParityOffset === 0 ? 1 : 0;
        const cols = getRowCols(0, nextParity);
        const rowValues =
          typeof opts.generateTopRow === "function"
            ? opts.generateTopRow(cols, state)
            : new Array(cols).fill(null);
        insertedRow = insertTopRow(state, rowValues);
      } else if (hasDangerOverflow(state.grid, state.dangerRow)) {
        state.status = "lost";
      }
    }

    state.currentBubble = state.nextBubble;
    if (typeof opts.spawnNext === "function") {
      state.nextBubble = opts.spawnNext(state);
    }

    return {
      ok: true,
      trajectory,
      placedCell,
      matchedCells,
      matchGroups,
      droppedCells,
      insertedRow,
      scoreDelta,
      status: state.status,
    };
  }

  return {
    EVEN_ROW_COLS,
    ODD_ROW_COLS,
    DEFAULT_MAX_ROWS,
    DEFAULT_DANGER_ROW,
    DEFAULT_ENDLESS_ROW_INTERVAL,
    BUBBLE_DIAMETER,
    BUBBLE_RADIUS,
    ROW_HEIGHT,
    BOARD_WIDTH,
    isOffsetRow,
    getRowCols,
    isValidCell,
    cellCenter,
    createEmptyGrid,
    cloneGrid,
    getNeighbors,
    countOccupied,
    countBubbles: countOccupied,
    getLauncherOrigin,
    clampAimIndex,
    getAimTarget,
    computeTrajectory,
    findFloatingBubbles,
    hasDangerOverflow,
    insertTopRow,
    createGameState,
    stepAim,
    fireBubble,
  };
});
