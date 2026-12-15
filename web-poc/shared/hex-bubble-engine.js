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

  function getLaunchableSlots(state) {
    if (!state || !Array.isArray(state.grid)) {
      return [];
    }
    const p = Number(state.rowParityOffset) || 0;
    const originRow = Number.isInteger(state.maxRows) ? state.maxRows : state.dangerRow;
    const origin = getLauncherOrigin(originRow);
    const occupied = [];
    for (let r = 0; r < state.grid.length; r += 1) {
      const row = state.grid[r];
      if (!Array.isArray(row)) continue;
      for (let c = 0; c < row.length; c += 1) {
        if (row[c] !== null) {
          const center = cellCenter(r, c, p);
          occupied.push({ row: r, col: c, x: center.x, y: center.y });
        }
      }
    }

    const collDistSq = COLLISION_DIST * COLLISION_DIST;
    const slots = [];
    for (let r = 0; r < state.grid.length; r += 1) {
      const row = state.grid[r];
      if (!Array.isArray(row)) continue;
      for (let c = 0; c < row.length; c += 1) {
        if (row[c] !== null) continue;
        let anchored = r === 0;
        if (!anchored) {
          const nbs = getNeighbors(state.grid, r, c, p);
          for (let i = 0; i < nbs.length; i += 1) {
            if (state.grid[nbs[i].row][nbs[i].col] !== null) {
              anchored = true;
              break;
            }
          }
        }
        if (!anchored) continue;

        const center = cellCenter(r, c, p);
        if (
          center.x < BUBBLE_RADIUS - 1e-9 ||
          center.x > BOARD_WIDTH - BUBBLE_RADIUS + 1e-9
        ) {
          continue;
        }
        const dx = center.x - origin.x;
        const dy = center.y - origin.y;
        if (dy >= -1e-6) continue;
        const dist = Math.hypot(dx, dy);
        if (dist < 1e-6) continue;
        const ux = dx / dist;
        const uy = dy / dist;

        let blocked = false;
        for (let i = 0; i < occupied.length; i += 1) {
          const occ = occupied[i];
          const vx = occ.x - origin.x;
          const vy = occ.y - origin.y;
          const proj = vx * ux + vy * uy;
          const t = Math.max(0, Math.min(dist, proj));
          const cx = origin.x + ux * t;
          const cy = origin.y + uy * t;
          const ox = cx - occ.x;
          const oy = cy - occ.y;
          if (ox * ox + oy * oy <= collDistSq) {
            blocked = true;
            break;
          }
        }
        if (blocked) continue;

        const angleRad = Math.atan2(dx, -dy);
        const angleDeg = Number(((angleRad * 180) / Math.PI).toFixed(2));
        slots.push({
          row: r,
          col: c,
          center,
          angleRad,
          angleDeg,
          dist,
          hitType: r === 0 ? "ceiling" : "bubble",
        });
      }
    }

    slots.sort((a, b) => {
      const diff = a.angleRad - b.angleRad;
      if (Math.abs(diff) > 1e-9) return diff;
      if (Math.abs(a.dist - b.dist) > 1e-9) return a.dist - b.dist;
      if (a.row !== b.row) return a.row - b.row;
      return a.col - b.col;
    });

    return slots;
  }

  function findClosestSlotIndex(slots, targetAngleRad) {
    if (!Array.isArray(slots) || slots.length === 0) return 0;
    const target = Number.isFinite(targetAngleRad) ? targetAngleRad : 0;
    let bestIdx = 0;
    let bestDiff = Infinity;
    for (let i = 0; i < slots.length; i += 1) {
      const diff = Math.abs(slots[i].angleRad - target);
      if (diff < bestDiff - 1e-9) {
        bestDiff = diff;
        bestIdx = i;
      }
    }
    return bestIdx;
  }

  function clampAimIndex(aimIndex, state, slotsOverride) {
    const slots = Array.isArray(slotsOverride)
      ? slotsOverride
      : state && Array.isArray(state.grid)
      ? getLaunchableSlots(state)
      : null;

    if (slots !== null) {
      if (slots.length === 0) return 0;
      const n = Math.round(Number(aimIndex));
      if (!Number.isFinite(n)) return findClosestSlotIndex(slots, 0);
      return Math.max(0, Math.min(slots.length - 1, n));
    }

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
    if (state && Array.isArray(state.grid)) {
      const slots = getLaunchableSlots(state);
      if (slots.length > 0) {
        const idx = clampAimIndex(aimIndex, state, slots);
        return {
          x: slots[idx].center.x,
          y: slots[idx].center.y,
        };
      }
    }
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
    const originRow = Number.isInteger(state.maxRows) ? state.maxRows : state.dangerRow;
    const origin = getLauncherOrigin(originRow);
    const slots = getLaunchableSlots(state);

    if (slots.length === 0) {
      const fallbackTarget = { x: origin.x, y: BUBBLE_RADIUS };
      return {
        aimIndex: 0,
        origin,
        target: fallbackTarget,
        direction: { ux: 0, uy: -1 },
        points: [{ x: origin.x, y: origin.y }, fallbackTarget],
        hitPoint: fallbackTarget,
        hitType: "blocked",
        landingCell: null,
        landingCenter: null,
      };
    }

    const aimIndex = clampAimIndex(
      aimIndexOverride !== undefined ? aimIndexOverride : state.aimIndex,
      state,
      slots
    );
    const slot = slots[aimIndex];
    const target = { x: slot.center.x, y: slot.center.y };
    const dxTotal = target.x - origin.x;
    const dyTotal = target.y - origin.y;
    const len = Math.hypot(dxTotal, dyTotal) || 1;
    const ux = dxTotal / len;
    const uy = dyTotal / len;

    const points = [{ x: origin.x, y: origin.y }];
    const waypointStride = RAY_STEP * 6;
    for (let d = waypointStride; d < len; d += waypointStride) {
      points.push({ x: origin.x + ux * d, y: origin.y + uy * d });
    }
    points.push({ x: target.x, y: target.y });

    return {
      aimIndex,
      origin,
      target,
      direction: { ux, uy },
      points,
      hitPoint: { x: target.x, y: target.y },
      hitType: slot.hitType,
      landingCell: { row: slot.row, col: slot.col },
      landingCenter: { x: slot.center.x, y: slot.center.y },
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

    const state = {
      mode,
      maxRows,
      dangerRow,
      endlessRowInterval,
      rowParityOffset,
      grid,
      aimIndex: 0,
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

    const initialSlots = getLaunchableSlots(state);
    state.aimIndex =
      opts.aimIndex !== undefined
        ? clampAimIndex(opts.aimIndex, state, initialSlots)
        : initialSlots.length > 0
        ? findClosestSlotIndex(initialSlots, 0)
        : 3;

    return state;
  }

  function stepAim(state, direction) {
    const slots = getLaunchableSlots(state);
    const prev = clampAimIndex(state.aimIndex, state, slots);
    let next = prev;
    if (direction === "left") {
      next = clampAimIndex(prev - 1, state, slots);
    } else if (direction === "right") {
      next = clampAimIndex(prev + 1, state, slots);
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
    const prevAngleRad = Math.atan2(
      trajectory.direction.ux,
      -trajectory.direction.uy
    );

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

    const nextSlots = getLaunchableSlots(state);
    state.aimIndex =
      nextSlots.length > 0 ? findClosestSlotIndex(nextSlots, prevAngleRad) : 0;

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
    getLaunchableSlots,
    findClosestSlotIndex,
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
