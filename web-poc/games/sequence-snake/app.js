(function (root, factory) {
  const api = factory(
    root && root.Apps4KidsSequenceSnakeEngine,
    root && root.Apps4KidsDirectionalVoice,
    root && root.Apps4KidsCritters
  );
  if (typeof module === "object" && module.exports) {
    module.exports = api;
  }
  if (root) {
    root.Apps4KidsSequenceSnakeApp = api;
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function (
  globalEngineMod,
  globalVoiceMod,
  globalCrittersMod
) {
  "use strict";

  const id = "sequence-snake";
  const CELL_PX = 30;
  const LOOP_INTERVAL_MS = 80;
  const BOOP_FLASH_MS = 450;
  const HINT_BANNER_MS = 1400;
  const CELEBRATE_SPARKLE_MS = 520;
  const DEFAULT_CRITTER_PREFIX = "../assets/visuals/critters/";
  const CHEERING_CRITTERS = Object.freeze(["frog", "bunny", "panda"]);

  const SEQUENCE_MODE_OPTIONS = Object.freeze([
    Object.freeze({ id: "numbers_1_5", label: "Numbers 1-5" }),
    Object.freeze({ id: "numbers_1_10", label: "Numbers 1-10" }),
    Object.freeze({ id: "words", label: "Words (CAT, DOG, SUN, FROG)" }),
  ]);

  const AVATAR_PALETTES = Object.freeze({
    red: Object.freeze({
      id: "red",
      label: "Red",
      head: "#ef4444",
      body: "#f87171",
      stroke: "#991b1b",
      belly: "#fecaca",
    }),
    orange: Object.freeze({
      id: "orange",
      label: "Orange",
      head: "#f97316",
      body: "#fb923c",
      stroke: "#9a3412",
      belly: "#fed7aa",
    }),
    yellow: Object.freeze({
      id: "yellow",
      label: "Yellow",
      head: "#eab308",
      body: "#facc15",
      stroke: "#854d0e",
      belly: "#fef08a",
    }),
    green: Object.freeze({
      id: "green",
      label: "Green",
      head: "#22c55e",
      body: "#4ade80",
      stroke: "#166534",
      belly: "#bbf7d0",
    }),
    blue: Object.freeze({
      id: "blue",
      label: "Blue",
      head: "#3b82f6",
      body: "#60a5fa",
      stroke: "#1e40af",
      belly: "#bfdbfe",
    }),
    purple: Object.freeze({
      id: "purple",
      label: "Purple",
      head: "#a855f7",
      body: "#c084fc",
      stroke: "#6b21a8",
      belly: "#e9d5ff",
    }),
    rainbow: Object.freeze({
      id: "rainbow",
      label: "Rainbow",
      head: "#ef4444",
      body: "#f97316",
      stroke: "#4c1d95",
      belly: "#fef08a",
      rainbowStops: Object.freeze([
        "#ef4444",
        "#f97316",
        "#eab308",
        "#22c55e",
        "#3b82f6",
        "#a855f7",
      ]),
    }),
  });

  const AVATAR_OPTIONS = Object.freeze([
    AVATAR_PALETTES.red,
    AVATAR_PALETTES.orange,
    AVATAR_PALETTES.yellow,
    AVATAR_PALETTES.green,
    AVATAR_PALETTES.blue,
    AVATAR_PALETTES.purple,
    AVATAR_PALETTES.rainbow,
  ]);

  function escapeXml(val) {
    return String(val == null ? "" : val)
      .replace(/&/g, "&amp;")
      .replace(/"/g, "&quot;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;");
  }

  function getAvatarPalette(avatarId) {
    const key = typeof avatarId === "string" ? avatarId.trim().toLowerCase() : "green";
    return Object.prototype.hasOwnProperty.call(AVATAR_PALETTES, key)
      ? AVATAR_PALETTES[key]
      : AVATAR_PALETTES.green;
  }

  function getSegmentFill(palette, index) {
    if (palette && Array.isArray(palette.rainbowStops) && palette.rainbowStops.length > 0) {
      return palette.rainbowStops[index % palette.rainbowStops.length];
    }
    return index === 0 ? palette.head : palette.body;
  }

  function getMunchVisualState(state, sparkleActive) {
    if (state && state.status === "munching" && state.munch) {
      const biteIndex = Math.max(1, Math.min(3, Number(state.munch.biteIndex) || 1));
      const jawDropPx = biteIndex === 1 ? 6 : biteIndex === 2 ? 9 : 7;
      return {
        active: true,
        foodId: state.munch.foodId || null,
        biteIndex: biteIndex,
        jawDropPx: jawDropPx,
        mouthOpen: true,
        scallopedBites: biteIndex,
        showCrumbs: true,
        happySmile: false,
        sparkles: false,
      };
    }
    return {
      active: false,
      foodId: null,
      biteIndex: 0,
      jawDropPx: 0,
      mouthOpen: false,
      scallopedBites: 0,
      showCrumbs: false,
      happySmile: Boolean(sparkleActive),
      sparkles: Boolean(sparkleActive),
    };
  }

  function renderSunCueSvg() {
    return (
      '<svg class="snake-cue-sun" viewBox="0 0 40 40" aria-hidden="true">' +
      '<g stroke="#f59e0b" stroke-width="3" stroke-linecap="round">' +
      '<line x1="20" y1="3" x2="20" y2="8" />' +
      '<line x1="20" y1="32" x2="20" y2="37" />' +
      '<line x1="3" y1="20" x2="8" y2="20" />' +
      '<line x1="32" y1="20" x2="37" y2="20" />' +
      '<line x1="8" y1="8" x2="11.5" y2="11.5" />' +
      '<line x1="28.5" y1="28.5" x2="32" y2="32" />' +
      '<line x1="32" y1="8" x2="28.5" y2="11.5" />' +
      '<line x1="11.5" y1="28.5" x2="8" y2="32" />' +
      "</g>" +
      '<circle cx="20" cy="20" r="9.5" fill="#fde047" stroke="#d97706" stroke-width="2" />' +
      '<circle cx="17" cy="18.5" r="1.2" fill="#78350f" />' +
      '<circle cx="23" cy="18.5" r="1.2" fill="#78350f" />' +
      '<path d="M16.5 22.5 Q20 25.5 23.5 22.5" fill="none" stroke="#78350f" stroke-width="1.6" stroke-linecap="round" />' +
      "</svg>"
    );
  }

  function buildCapturedAudioSequence(label) {
    const clean = typeof label === "string" ? label.trim() : String(label == null ? "" : label).trim();
    if (/^(?:[1-9]|10)$/.test(clean)) {
      return ["item:num-digit-" + clean];
    }
    return [];
  }

  function buildHintAudioSequence(expectedLabel) {
    const clean =
      typeof expectedLabel === "string"
        ? expectedLabel.trim()
        : String(expectedLabel == null ? "" : expectedLabel).trim();
    if (!clean) return [];
    if (/^(?:[1-9]|10)$/.test(clean)) {
      return ["prompt:try_again_gentle", "item:num-digit-" + clean];
    }
    return ["prompt:try_again_gentle"];
  }

  function getWordCueSpec(wordMeta, crittersMod) {
    if (!wordMeta || typeof wordMeta !== "object") return null;
    if (wordMeta.cueType === "critter" && wordMeta.cueId) {
      const src =
        crittersMod && typeof crittersMod.getCritterSpritePath === "function"
          ? crittersMod.getCritterSpritePath(wordMeta.cueId, "normal", DEFAULT_CRITTER_PREFIX)
          : DEFAULT_CRITTER_PREFIX + wordMeta.cueId + "_normal.webp";
      return {
        kind: "critter",
        id: wordMeta.cueId,
        src: src,
      };
    }
    if (wordMeta.cueType === "svg" && wordMeta.cueId === "sun") {
      return {
        kind: "svg",
        id: "sun",
        svgHtml: renderSunCueSvg(),
      };
    }
    return null;
  }

  function buildRoundSummary(st) {
    const mode = st && st.mode ? st.mode : "numbers_1_5";
    const word = st && st.word ? st.word : null;
    const eaten = Number(st && st.eatenCount) || 0;
    const headline = word ? "You Spelled " + word + "!" : "Yummy Sequence Complete!";
    const detail =
      mode === "words" && word
        ? "Caterpillar munched " + word.split("").join(" \u2192 ") + " in order!"
        : "Caterpillar munched all " + eaten + " tiles in order!";
    return {
      mode: mode,
      headline: headline,
      detail: detail,
      cheeringCritters: CHEERING_CRITTERS.slice(),
    };
  }

  function renderBoardSvg(state, visualOpts) {
    const opts = visualOpts || {};
    const cols = (state && state.cols) || 12;
    const rows = (state && state.rows) || 12;
    const width = cols * CELL_PX;
    const height = rows * CELL_PX;
    const palette = getAvatarPalette(state && state.avatarId);
    const munchVis = getMunchVisualState(state, opts.sparkleActive);
    const boopingFoodId = opts.boopingFoodId || null;

    const parts = [];
    parts.push(
      '<svg class="snake-svg" viewBox="0 0 ' +
        width +
        " " +
        height +
        '" role="img" aria-label="Caterpillar Crawl meadow board" data-avatar="' +
        escapeXml(palette.id) +
        '" data-munch-bite="' +
        munchVis.biteIndex +
        '" data-jaw-drop="' +
        munchVis.jawDropPx +
        '">'
    );

    // Wall-free storybook meadow background with subtle grass tiles
    parts.push(
      '<rect class="snake-meadow-bg" x="0" y="0" width="' +
        width +
        '" height="' +
        height +
        '" rx="18" />'
    );
    for (let r = 0; r < rows; r += 2) {
      for (let c = (r % 4 === 0 ? 0 : 2); c < cols; c += 4) {
        parts.push(
          '<rect class="snake-meadow-patch" x="' +
            c * CELL_PX +
            '" y="' +
            r * CELL_PX +
            '" width="' +
            CELL_PX * 2 +
            '" height="' +
            CELL_PX * 2 +
            '" rx="6" />'
        );
      }
    }
    // Open dashed wrap-around hint (explicitly no wall border)
    parts.push(
      '<rect class="snake-wrap-guide" x="3" y="3" width="' +
        (width - 6) +
        '" height="' +
        (height - 6) +
        '" rx="16" />'
    );

    // 2x2 oversized food tiles
    const foods = (state && Array.isArray(state.foods)) ? state.foods : [];
    for (let i = 0; i < foods.length; i += 1) {
      const tile = foods[i];
      const fx = tile.x * CELL_PX;
      const fy = tile.y * CELL_PX;
      const fw = (tile.width || 2) * CELL_PX;
      const fh = (tile.height || 2) * CELL_PX;
      const isExpected = tile.sequenceIndex === state.expectedIndex;
      const isBooping = boopingFoodId && boopingFoodId === tile.id;
      const isBeingMunched = munchVis.active && munchVis.foodId === tile.id;

      let tileClass = "snake-food-tile";
      if (isExpected) tileClass += " is-expected";
      if (isBooping) tileClass += " snake-food-boop";
      if (isBeingMunched) tileClass += " is-munching";

      parts.push(
        '<g class="' +
          tileClass +
          '" data-food-id="' +
          escapeXml(tile.id) +
          '" data-label="' +
          escapeXml(tile.label) +
          '">'
      );
      parts.push(
        '<rect class="snake-food-card" x="' +
          (fx + 3) +
          '" y="' +
          (fy + 3) +
          '" width="' +
          (fw - 6) +
          '" height="' +
          (fh - 6) +
          '" rx="14" />'
      );
      // Leaf stem accent at top of tile
      parts.push(
        '<ellipse class="snake-food-leaf" cx="' +
          (fx + fw * 0.5) +
          '" cy="' +
          (fy + 6) +
          '" rx="8" ry="3.5" />'
      );
      parts.push(
        '<text class="snake-food-label" x="' +
          (fx + fw * 0.5) +
          '" y="' +
          (fy + fh * 0.5 + 10) +
          '" text-anchor="middle">' +
          escapeXml(tile.label) +
          "</text>"
      );

      // Progressive scalloped bite cutouts (1 -> 2 -> 3) & flying crumbs
      if (isBeingMunched && munchVis.scallopedBites > 0) {
        const biteCenters = [
          { cx: fx + fw - 8, cy: fy + 16, r: 12 },
          { cx: fx + fw - 10, cy: fy + fh - 16, r: 13 },
          { cx: fx + fw * 0.52, cy: fy + fh * 0.5, r: 16 },
        ];
        for (let b = 0; b < munchVis.scallopedBites; b += 1) {
          const bc = biteCenters[b];
          parts.push(
            '<circle class="snake-bite-cutout" data-bite-stage="' +
              (b + 1) +
              '" cx="' +
              bc.cx +
              '" cy="' +
              bc.cy +
              '" r="' +
              bc.r +
              '" />'
          );
        }
        if (munchVis.showCrumbs) {
          const crumbOffsets = [
            { cx: fx + fw + 4, cy: fy + 10, r: 3.2 },
            { cx: fx + fw + 8, cy: fy + 26, r: 2.6 },
            { cx: fx + fw - 2, cy: fy + fh + 3, r: 2.8 },
          ];
          for (let c = 0; c < crumbOffsets.length; c += 1) {
            const cr = crumbOffsets[c];
            parts.push(
              '<circle class="snake-crumb" cx="' +
                cr.cx +
                '" cy="' +
                cr.cy +
                '" r="' +
                cr.r +
                '" />'
            );
          }
        }
      }
      parts.push("</g>");
    }

    // Caterpillar body segments (tail -> neck)
    const snake = (state && Array.isArray(state.snake)) ? state.snake : [];
    for (let i = snake.length - 1; i >= 1; i -= 1) {
      const seg = snake[i];
      const cx = seg.x * CELL_PX + CELL_PX * 0.5;
      const cy = seg.y * CELL_PX + CELL_PX * 0.5;
      const radius = i === snake.length - 1 ? 10.5 : 12.2;
      const fill = getSegmentFill(palette, i);
      parts.push(
        '<g class="snake-segment" data-seg-index="' + i + '">' +
          '<circle cx="' +
          (cx - 5) +
          '" cy="' +
          (cy + radius - 1) +
          '" r="2.8" fill="' +
          palette.stroke +
          '" />' +
          '<circle cx="' +
          (cx + 5) +
          '" cy="' +
          (cy + radius - 1) +
          '" r="2.8" fill="' +
          palette.stroke +
          '" />' +
          '<circle cx="' +
          cx +
          '" cy="' +
          cy +
          '" r="' +
          radius +
          '" fill="' +
          fill +
          '" stroke="' +
          palette.stroke +
          '" stroke-width="2.2" />' +
          '<circle cx="' +
          (cx - 3) +
          '" cy="' +
          (cy - 3) +
          '" r="' +
          (radius * 0.36).toFixed(1) +
          '" fill="' +
          palette.belly +
          '" opacity="0.65" />' +
          "</g>"
      );
    }

    // Caterpillar head with antennae, eyes, and hinged jaw-drop munching mouth
    if (snake.length > 0) {
      const head = snake[0];
      const hx = head.x * CELL_PX + CELL_PX * 0.5;
      const hy = head.y * CELL_PX + CELL_PX * 0.5;
      const headFill = getSegmentFill(palette, 0);

      parts.push(
        '<g class="snake-head' +
          (munchVis.mouthOpen ? " is-munching" : "") +
          (munchVis.happySmile ? " is-happy" : "") +
          '" data-direction="' +
          escapeXml(state.direction || "right") +
          '">'
      );

      // Antennae
      parts.push(
        '<path d="M' +
          (hx - 5) +
          " " +
          (hy - 11) +
          " Q" +
          (hx - 10) +
          " " +
          (hy - 19) +
          " " +
          (hx - 8) +
          " " +
          (hy - 21) +
          '" fill="none" stroke="' +
          palette.stroke +
          '" stroke-width="2" stroke-linecap="round" />' +
          '<circle cx="' +
          (hx - 8) +
          '" cy="' +
          (hy - 21) +
          '" r="2.6" fill="' +
          palette.belly +
          '" stroke="' +
          palette.stroke +
          '" stroke-width="1.5" />' +
          '<path d="M' +
          (hx + 5) +
          " " +
          (hy - 11) +
          " Q" +
          (hx + 10) +
          " " +
          (hy - 19) +
          " " +
          (hx + 8) +
          " " +
          (hy - 21) +
          '" fill="none" stroke="' +
          palette.stroke +
          '" stroke-width="2" stroke-linecap="round" />' +
          '<circle cx="' +
          (hx + 8) +
          '" cy="' +
          (hy - 21) +
          '" r="2.6" fill="' +
          palette.belly +
          '" stroke="' +
          palette.stroke +
          '" stroke-width="1.5" />'
      );

      // Upper cranium
      parts.push(
        '<circle cx="' +
          hx +
          '" cy="' +
          hy +
          '" r="14" fill="' +
          headFill +
          '" stroke="' +
          palette.stroke +
          '" stroke-width="2.4" />'
      );

      // Rosy cheeks
      parts.push(
        '<circle cx="' +
          (hx - 7.5) +
          '" cy="' +
          (hy + 1.5) +
          '" r="2.5" fill="#fda4af" opacity="0.85" />' +
          '<circle cx="' +
          (hx + 7.5) +
          '" cy="' +
          (hy + 1.5) +
          '" r="2.5" fill="#fda4af" opacity="0.85" />'
      );

      // Eyes (happy closed-eye smile vs bright open eyes)
      if (munchVis.happySmile) {
        parts.push(
          '<path class="snake-happy-smile" d="M' +
            (hx - 7.5) +
            " " +
            (hy - 2) +
            " Q" +
            (hx - 4.5) +
            " " +
            (hy - 6) +
            " " +
            (hx - 1.5) +
            " " +
            (hy - 2) +
            '" fill="none" stroke="#1e293b" stroke-width="2.2" stroke-linecap="round" />' +
            '<path class="snake-happy-smile" d="M' +
            (hx + 1.5) +
            " " +
            (hy - 2) +
            " Q" +
            (hx + 4.5) +
            " " +
            (hy - 6) +
            " " +
            (hx + 7.5) +
            " " +
            (hy - 2) +
            '" fill="none" stroke="#1e293b" stroke-width="2.2" stroke-linecap="round" />'
        );
      } else {
        parts.push(
          '<circle cx="' +
            (hx - 4.5) +
            '" cy="' +
            (hy - 3.5) +
            '" r="3.4" fill="#ffffff" stroke="#1e293b" stroke-width="1.2" />' +
            '<circle cx="' +
            (hx - 3.8) +
            '" cy="' +
            (hy - 3.5) +
            '" r="1.6" fill="#0f172a" />' +
            '<circle cx="' +
            (hx + 4.5) +
            '" cy="' +
            (hy - 3.5) +
            '" r="3.4" fill="#ffffff" stroke="#1e293b" stroke-width="1.2" />' +
            '<circle cx="' +
            (hx + 5.2) +
            '" cy="' +
            (hy - 3.5) +
            '" r="1.6" fill="#0f172a" />'
        );
      }

      // Hinged lower jaw dropping visibly downward during 3-bite munching
      if (munchVis.mouthOpen) {
        const drop = munchVis.jawDropPx;
        const mouthY = hy + 5 + drop * 0.45;
        const jawY = hy + 7 + drop;
        parts.push(
          '<ellipse class="snake-mouth-interior" cx="' +
            hx +
            '" cy="' +
            mouthY.toFixed(1) +
            '" rx="7.5" ry="' +
            (4 + drop * 0.55).toFixed(1) +
            '" fill="#450a0a" stroke="' +
            palette.stroke +
            '" stroke-width="1.6" />' +
            '<ellipse class="snake-tongue" cx="' +
            hx +
            '" cy="' +
            (mouthY + 2.2).toFixed(1) +
            '" rx="4.5" ry="2.6" fill="#fb7185" />' +
            '<path class="snake-jaw-lower" data-jaw-drop="' +
            drop +
            '" d="M' +
            (hx - 8.5) +
            " " +
            (hy + 5) +
            " Q" +
            hx +
            " " +
            (jawY + 5).toFixed(1) +
            " " +
            (hx + 8.5) +
            " " +
            (hy + 5) +
            " Q" +
            hx +
            " " +
            (jawY + 1).toFixed(1) +
            " " +
            (hx - 8.5) +
            " " +
            (hy + 5) +
            ' Z" fill="' +
            headFill +
            '" stroke="' +
            palette.stroke +
            '" stroke-width="1.8" />'
        );
      } else {
        parts.push(
          '<path d="M' +
            (hx - 5) +
            " " +
            (hy + 4.5) +
            " Q" +
            hx +
            " " +
            (hy + 9.5) +
            " " +
            (hx + 5) +
            " " +
            (hy + 4.5) +
            '" fill="none" stroke="#1e293b" stroke-width="2" stroke-linecap="round" />'
        );
      }

      // Celebratory sparkles on bite completion
      if (munchVis.sparkles) {
        parts.push(
          '<g class="snake-sparkle" aria-hidden="true">' +
            '<circle cx="' +
            (hx - 16) +
            '" cy="' +
            (hy - 12) +
            '" r="3" fill="#fde047" />' +
            '<circle cx="' +
            (hx + 16) +
            '" cy="' +
            (hy - 10) +
            '" r="3.4" fill="#fbbf24" />' +
            '<circle cx="' +
            (hx + 14) +
            '" cy="' +
            (hy + 12) +
            '" r="2.6" fill="#fef08a" />' +
            "</g>"
        );
      }

      parts.push("</g>");
    }

    parts.push("</svg>");
    return parts.join("");
  }

  function createController(deps) {
    const engineMod = (deps && deps.engineMod) || globalEngineMod;
    const voiceMod = (deps && deps.voiceMod) || globalVoiceMod;
    const crittersMod = (deps && deps.crittersMod) || globalCrittersMod;
    let boardEl = (deps && deps.boardEl) || null;
    const dryRunBarEl = (deps && deps.dryRunBarEl) || null;
    const renderStars = (deps && deps.renderStars) || function () {};
    const playSfx = (deps && deps.playSfx) || function () {};
    const playPromptSequence = (deps && deps.playPromptSequence) || function () {};
    const onRoundWin = (deps && deps.onRoundWin) || function () {};
    const onStopCommand = (deps && deps.onStopCommand) || function () {};
    const setIntervalFn = (deps && deps.setIntervalFn) || setInterval;
    const clearIntervalFn = (deps && deps.clearIntervalFn) || clearInterval;
    const setTimeoutFn = (deps && deps.setTimeoutFn) || setTimeout;
    const clearTimeoutFn = (deps && deps.clearTimeoutFn) || clearTimeout;

    let state = null;
    let voiceState = null;
    let adapter = null;
    let sessionOptions = { mode: "numbers_1_5", avatarId: "green", word: null };
    let loopTimer = null;
    let glideAccumMs = 0;
    let boopingFoodId = null;
    let boopTimer = null;
    let hintText = "";
    let hintTimer = null;
    let sparkleActive = false;
    let sparkleTimer = null;

    function clearTimers() {
      if (loopTimer !== null) {
        clearIntervalFn(loopTimer);
        loopTimer = null;
      }
      if (boopTimer !== null) {
        clearTimeoutFn(boopTimer);
        boopTimer = null;
      }
      if (hintTimer !== null) {
        clearTimeoutFn(hintTimer);
        hintTimer = null;
      }
      if (sparkleTimer !== null) {
        clearTimeoutFn(sparkleTimer);
        sparkleTimer = null;
      }
      glideAccumMs = 0;
      boopingFoodId = null;
      hintText = "";
      sparkleActive = false;
    }

    function getActiveGrammar() {
      return voiceMod && typeof voiceMod.getDirectionalGrammar === "function"
        ? voiceMod.getDirectionalGrammar()
        : ["up", "down", "left", "right", "[unk]"];
    }

    function renderSequenceStripHtml() {
      if (!state) return "";
      const items = Array.isArray(state.sequence) ? state.sequence : [];
      const chips = items
        .map(function (label, idx) {
          let cls = "snake-seq-item";
          if (idx < state.expectedIndex) cls += " is-done";
          else if (idx === state.expectedIndex) cls += " is-next";
          return '<span class="' + cls + '">' + escapeXml(label) + "</span>";
        })
        .join("");

      let cueHtml = "";
      if (state.mode === "words" && state.wordMeta) {
        const cueSpec = getWordCueSpec(state.wordMeta, crittersMod);
        const wordLabel = state.word || state.wordMeta.cueId || "";
        if (cueSpec && cueSpec.kind === "critter") {
          cueHtml =
            '<span class="snake-cue-badge" data-word-cue="' +
            escapeXml(wordLabel) +
            '" aria-label="' +
            escapeXml(wordLabel) +
            ' picture cue"><img class="snake-cue-img" src="' +
            escapeXml(cueSpec.src) +
            '" alt="' +
            escapeXml(wordLabel) +
            '" /></span>';
        } else if (cueSpec && cueSpec.kind === "svg") {
          cueHtml =
            '<span class="snake-cue-badge" data-word-cue="' +
            escapeXml(wordLabel) +
            '" aria-label="' +
            escapeXml(wordLabel) +
            ' picture cue">' +
            cueSpec.svgHtml +
            "</span>";
        }
      }

      return (
        '<div class="snake-seq-strip" aria-label="Target sequence">' +
        cueHtml +
        '<div class="snake-seq-items">' +
        chips +
        "</div></div>"
      );
    }

    function renderBoard() {
      if (!boardEl || !state) return;
      // Strictly voice-only gameplay: never display dry-run or touch steering bars
      if (dryRunBarEl) {
        dryRunBarEl.hidden = true;
        dryRunBarEl.innerHTML = "";
      }
      renderStars(state.eatenCount, state.sequence.length);

      const hintHidden = hintText ? "" : " hidden";
      boardEl.innerHTML =
        renderSequenceStripHtml() +
        '<div class="snake-hint-banner"' +
        hintHidden +
        ">" +
        escapeXml(hintText) +
        "</div>" +
        '<div class="snake-stage">' +
        renderBoardSvg(state, {
          boopingFoodId: boopingFoodId,
          sparkleActive: sparkleActive,
        }) +
        "</div>";
    }

    function handleTickResult(res) {
      if (!res) return;
      if (res.wrapped) {
        playSfx("snake_wrap_whoosh");
      }
      if (res.event === "munch_start") {
        playSfx("snake_bite_1");
        renderBoard();
        return;
      }
      if (res.event === "munch_bite") {
        const biteKey = res.biteIndex === 3 ? "snake_bite_3" : "snake_bite_2";
        playSfx(biteKey);
        renderBoard();
        return;
      }
      if (res.event === "munch_complete") {
        playSfx("snake_munch_complete");
        const capturedSeq = buildCapturedAudioSequence(res.ateLabel);
        if (capturedSeq.length > 0) {
          playPromptSequence(capturedSeq);
        }
        sparkleActive = true;
        if (sparkleTimer !== null) clearTimeoutFn(sparkleTimer);
        sparkleTimer = setTimeoutFn(function () {
          sparkleTimer = null;
          sparkleActive = false;
          renderBoard();
        }, CELEBRATE_SPARKLE_MS);
        renderBoard();
        return;
      }
      if (res.event === "wrong_boop") {
        playSfx("snake_wrong_boop");
        const hintSeq = buildHintAudioSequence(res.expectedLabel);
        if (hintSeq.length > 0) {
          playPromptSequence(hintSeq);
        }
        boopingFoodId = res.food ? res.food.id : null;
        hintText = res.expectedLabel ? "Find " + res.expectedLabel + " next!" : "";
        if (boopTimer !== null) clearTimeoutFn(boopTimer);
        boopTimer = setTimeoutFn(function () {
          boopTimer = null;
          boopingFoodId = null;
          renderBoard();
        }, BOOP_FLASH_MS);
        if (hintTimer !== null) clearTimeoutFn(hintTimer);
        hintTimer = setTimeoutFn(function () {
          hintTimer = null;
          hintText = "";
          renderBoard();
        }, HINT_BANNER_MS);
        renderBoard();
        return;
      }
      if (res.event === "round_complete") {
        if (loopTimer !== null) {
          clearIntervalFn(loopTimer);
          loopTimer = null;
        }
        renderBoard();
        onRoundWin(
          state.sequence.length,
          state.sequence.length,
          "snake_round_win",
          buildRoundSummary(state)
        );
        return;
      }
      renderBoard();
    }

    function stepTick(dtMs) {
      if (!state || state.status === "round_complete") return null;
      const stepMs = Number.isFinite(dtMs) && dtMs > 0 ? dtMs : state.tickMs;
      const res = engineMod.tick(state, stepMs);
      handleTickResult(res);
      return res;
    }

    function onLoopInterval() {
      if (!state || state.status === "round_complete") return;
      if (state.status === "munching") {
        glideAccumMs = 0;
        stepTick(LOOP_INTERVAL_MS);
        return;
      }
      glideAccumMs += LOOP_INTERVAL_MS;
      if (glideAccumMs >= state.tickMs) {
        glideAccumMs -= state.tickMs;
        stepTick(state.tickMs);
      }
    }

    function onVoiceResult(payload) {
      if (!state || !payload) return { action: "ignore" };
      const text = typeof payload === "string" ? payload : payload.text || "";
      const clean = String(text || "").trim().toLowerCase();
      if (!clean) return { action: "ignore" };

      if (/\b(stop|quit|exit)\b/.test(clean)) {
        onStopCommand();
        return { action: "command", command: "stop" };
      }

      const nowMs =
        typeof payload === "object" && Number.isFinite(payload.timestampMs)
          ? payload.timestampMs
          : Date.now();
      const parsed = voiceMod.parsePartialDirection(text, voiceState, nowMs);
      if (!parsed.accepted || !parsed.direction) {
        return { action: "ignore", reason: parsed.reason };
      }
      const queued = engineMod.queueDirection(state, parsed.direction);
      return {
        action: queued.accepted ? "turn" : "ignore",
        direction: parsed.direction,
        reason: queued.reason,
      };
    }

    function installTestHook() {
      if (typeof window !== "undefined") {
        window.__apps4kidsSequenceSnakeTestHook = {
          dispatchPartial: function (text, nowMs) {
            return onVoiceResult({
              text: String(text || ""),
              isPartial: true,
              timestampMs: Number.isFinite(nowMs) ? nowMs : Date.now(),
            });
          },
          dispatchVoice: function (text, nowMs) {
            return onVoiceResult({
              text: String(text || ""),
              isPartial: false,
              timestampMs: Number.isFinite(nowMs) ? nowMs : Date.now(),
            });
          },
          stepTick: stepTick,
          getState: function () {
            return state;
          },
          getActiveGrammar: getActiveGrammar,
          getMunchVisualState: function () {
            return getMunchVisualState(state, sparkleActive);
          },
          getRenderSnapshot: function () {
            return state
              ? renderBoardSvg(state, {
                  boopingFoodId: boopingFoodId,
                  sparkleActive: sparkleActive,
                })
              : "";
          },
        };
      }
    }

    function removeTestHook() {
      if (typeof window !== "undefined" && window.__apps4kidsSequenceSnakeTestHook) {
        delete window.__apps4kidsSequenceSnakeTestHook;
      }
    }

    function buildFreshState(opts) {
      return engineMod.createGameState({
        mode: opts.mode || "numbers_1_5",
        avatarId: opts.avatarId || "green",
        word: opts.word || null,
      });
    }

    function mount(container, sessionConfig) {
      clearTimers();
      if (container) {
        boardEl = container;
      }
      const cfg = sessionConfig || {};
      const opts = cfg.snakeOptions || {};
      sessionOptions = {
        mode: opts.mode || "numbers_1_5",
        avatarId: opts.avatarId || "green",
        word: opts.word || null,
      };
      state = buildFreshState(sessionOptions);
      voiceState = voiceMod.createVoiceParserState({ debounceMs: 300 });
      adapter = {
        getGrammar: getActiveGrammar,
        getState: function () {
          return state;
        },
        getMunchVisualState: function () {
          return getMunchVisualState(state, sparkleActive);
        },
      };
      installTestHook();
      return adapter;
    }

    function createEngineForSession(sessionItems, sessionConfig) {
      void sessionItems;
      return mount(boardEl, sessionConfig);
    }

    function startRound() {
      clearTimers();
      if (!state) return;
      renderBoard();
      loopTimer = setIntervalFn(onLoopInterval, LOOP_INTERVAL_MS);
    }

    function advanceRound() {
      clearTimers();
      state = buildFreshState(sessionOptions);
      voiceState = voiceMod.createVoiceParserState({ debounceMs: 300 });
    }

    function unmount() {
      clearTimers();
      removeTestHook();
      state = null;
      voiceState = null;
      adapter = null;
      if (boardEl) {
        boardEl.innerHTML = "";
      }
    }

    return {
      mount: mount,
      createEngineForSession: createEngineForSession,
      getEngine: function () {
        return adapter;
      },
      getState: function () {
        return state;
      },
      getActiveGrammar: getActiveGrammar,
      startRound: startRound,
      advanceRound: advanceRound,
      stepTick: stepTick,
      onVoiceResult: onVoiceResult,
      renderBoard: renderBoard,
      getMunchVisualState: function () {
        return getMunchVisualState(state, sparkleActive);
      },
      unmount: unmount,
      reset: unmount,
    };
  }

  const gRoot = typeof globalThis !== "undefined" ? globalThis : typeof window !== "undefined" ? window : null;

  let selectedSnakeMode = "numbers_1_5";
  let selectedSnakeAvatar = "green";

  function renderSnakeSetupOptions(isSelected, doc) {
    const d = doc || (typeof document !== "undefined" ? document : null);
    if (!d) return;
    const card = d.getElementById("snakeSetupCard");
    if (!card) return;
    card.hidden = !isSelected;
    if (!isSelected) return;

    const modeList = d.getElementById("snakeModeList");
    if (modeList) {
      modeList.innerHTML = "";
      for (const m of SEQUENCE_MODE_OPTIONS) {
        const btn = d.createElement("button");
        btn.type = "button";
        btn.className = "chip" + (selectedSnakeMode === m.id ? " selected" : "");
        btn.textContent = m.label;
        btn.addEventListener("click", function () {
          selectedSnakeMode = m.id;
          renderSnakeSetupOptions(true, d);
        });
        modeList.appendChild(btn);
      }
    }

    const avatarList = d.getElementById("snakeAvatarList");
    if (avatarList) {
      avatarList.innerHTML = "";
      for (const av of AVATAR_OPTIONS) {
        const btn = d.createElement("button");
        btn.type = "button";
        btn.className = "snake-avatar-btn" + (selectedSnakeAvatar === av.id ? " selected" : "");
        btn.setAttribute("data-avatar-id", av.id);
        btn.setAttribute("aria-pressed", selectedSnakeAvatar === av.id ? "true" : "false");
        const swatch = d.createElement("span");
        swatch.className = "snake-avatar-swatch avatar-" + av.id;
        swatch.setAttribute("aria-hidden", "true");
        const txt = d.createElement("span");
        txt.textContent = av.label;
        btn.appendChild(swatch);
        btn.appendChild(txt);
        btn.addEventListener("click", function () {
          selectedSnakeAvatar = av.id;
          renderSnakeSetupOptions(true, d);
        });
        avatarList.appendChild(btn);
      }
    }
  }

  const plugin = {
    id: id,
    boardId: "snakeBoard",
    inputMode: "voice_only",
    captureFrameSize: 2048,
    focusedGrammarOnSkipCalib: true,
    supportsPartialResults: true,
    tickIntervalMs: 0,
    renderSetupOptions: renderSnakeSetupOptions,
    prepareSessionInput: function (sessionItems, sessionCfg) {
      return {
        items: sessionItems,
        config: Object.assign({}, sessionCfg, {
          snakeOptions: {
            mode: selectedSnakeMode,
            avatarId: selectedSnakeAvatar,
          },
        }),
      };
    },
    createController: function (hostContext) {
      return createController({
        engineMod: gRoot && gRoot.Apps4KidsSequenceSnakeEngine,
        voiceMod: gRoot && gRoot.Apps4KidsDirectionalVoice,
        crittersMod: hostContext.crittersMod,
        boardEl: hostContext.boardEl,
        dryRunBarEl: hostContext.dryRunBarEl,
        renderStars: hostContext.renderStars,
        playSfx: hostContext.playSfx,
        playPromptSequence: hostContext.playPromptSequence,
        onRoundWin: hostContext.onRoundWin,
        onStopCommand: hostContext.onStopCommand,
      });
    },
  };

  if (gRoot && gRoot.Apps4KidsGameRegistry && typeof gRoot.Apps4KidsGameRegistry.register === "function") {
    gRoot.Apps4KidsGameRegistry.register(plugin);
  }

  return {
    id: id,
    CELL_PX: CELL_PX,
    LOOP_INTERVAL_MS: LOOP_INTERVAL_MS,
    SEQUENCE_MODE_OPTIONS: SEQUENCE_MODE_OPTIONS,
    AVATAR_PALETTES: AVATAR_PALETTES,
    AVATAR_OPTIONS: AVATAR_OPTIONS,
    getAvatarPalette: getAvatarPalette,
    getMunchVisualState: getMunchVisualState,
    renderSunCueSvg: renderSunCueSvg,
    renderBoardSvg: renderBoardSvg,
    buildCapturedAudioSequence: buildCapturedAudioSequence,
    buildHintAudioSequence: buildHintAudioSequence,
    getWordCueSpec: getWordCueSpec,
    buildRoundSummary: buildRoundSummary,
    createController: createController,
    plugin: plugin,
  };
});
