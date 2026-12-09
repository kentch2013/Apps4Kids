(function (root, factory) {
  const api = factory(
    root && root.Apps4KidsMemoryMatchEngine,
    root && root.Apps4KidsCritters
  );
  if (typeof module === "object" && module.exports) {
    module.exports = api;
  } else if (root) {
    root.Apps4KidsMemoryMatchApp = api;
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function (globalEngineMod, globalCrittersMod) {
  "use strict";

  const id = "memory-match";
  const HIGHLIGHT_FLIP_DELAY_MS = 300;

  function formatDisambiguatePrompt(candidates) {
    const list = Array.isArray(candidates) ? candidates.filter(Boolean) : [];
    if (list.length === 0) return "";
    if (list.length === 1) return list[0] + "?";
    if (list.length === 2) return list[0] + " or " + list[1] + "?";
    return list.slice(0, -1).join(", ") + ", or " + list[list.length - 1] + "?";
  }

  function createController(deps) {
    const engineMod = (deps && deps.engineMod) || globalEngineMod;
    const crittersMod = (deps && deps.crittersMod) || globalCrittersMod;
    let boardEl = (deps && deps.boardEl) || null;
    const dryRunBarEl = (deps && deps.dryRunBarEl) || null;
    const getAssetsManifest = (deps && deps.getAssetsManifest) || function () { return null; };
    const getRecognizer = (deps && deps.getRecognizer) || function () { return null; };
    const renderStars = (deps && deps.renderStars) || function () {};
    const playSfx = (deps && deps.playSfx) || function () {};
    const playPromptSequence = (deps && deps.playPromptSequence) || function () {};
    const onRoundWin = (deps && deps.onRoundWin) || function () {};
    const onStopCommand = (deps && deps.onStopCommand) || function () {};
    const setTimeoutFn = (deps && deps.setTimeoutFn) || setTimeout;
    const clearTimeoutFn = (deps && deps.clearTimeoutFn) || clearTimeout;

    let state = null;
    let adapter = null;
    let renderedStateRef = null;
    let disambiguateCandidates = [];
    let disambiguatePromptText = "";
    let pendingFlipTimer = null;
    let mismatchTimer = null;

    function clearDisambiguation() {
      disambiguateCandidates = [];
      disambiguatePromptText = "";
    }

    function announceCardItem(card) {
      if (!card || !card.itemId) return;
      const manifest = getAssetsManifest();
      if (manifest && manifest.items && manifest.items[card.itemId] && manifest.items[card.itemId].audio) {
        playPromptSequence(["item:" + card.itemId]);
      }
    }

    function findCardById(cardId) {
      if (!state || !Array.isArray(state.cards) || !cardId) return null;
      return state.cards.find(function (c) { return c.id === cardId; }) || null;
    }

    function clearTimers() {
      if (pendingFlipTimer !== null) {
        clearTimeoutFn(pendingFlipTimer);
        pendingFlipTimer = null;
      }
      if (mismatchTimer !== null) {
        clearTimeoutFn(mismatchTimer);
        mismatchTimer = null;
      }
    }

    function normalizeAssetRelPath(raw) {
      const str = String(raw || "");
      if (!str) return "";
      if (str.startsWith("../")) return str;
      return "../" + str.replace(/^\.?\//, "");
    }

    function resolveImagePath(card) {
      if (!card) return "";
      if (card.imagePath) {
        return normalizeAssetRelPath(card.imagePath);
      }
      const manifest = getAssetsManifest();
      if (manifest && manifest.items && card.itemId && manifest.items[card.itemId]) {
        const visual = manifest.items[card.itemId].visual;
        if (visual && visual.svg) {
          return normalizeAssetRelPath(visual.svg);
        }
      }
      if (card.deckType === "critters" && crittersMod && typeof crittersMod.getCritterSpritePath === "function") {
        const sp = crittersMod.getCritterSpritePath(card.species || card.label, "normal");
        if (sp) return normalizeAssetRelPath(sp);
      }
      return "";
    }

    function processFlipOutcome(outcome) {
      if (!outcome || !state) return outcome;
      clearDisambiguation();
      if (outcome.action === "flipped_first") {
        playSfx("mem_card_flip");
        announceCardItem(outcome.card || findCardById(outcome.cardId));
        renderBoard();
      } else if (outcome.action === "pair_matched") {
        playSfx("mem_pair_match");
        const matchedCard = Array.isArray(outcome.matchedIds) ? findCardById(outcome.matchedIds[1] || outcome.matchedIds[0]) : null;
        announceCardItem(matchedCard);
        renderBoard();
        renderStars(state.matchesFound, state.totalPairs);
      } else if (outcome.action === "pair_mismatch") {
        playSfx("mem_mismatch");
        const secondCard = Array.isArray(outcome.flippedIds) ? findCardById(outcome.flippedIds[1]) : null;
        announceCardItem(secondCard);
        renderBoard();
        mismatchTimer = setTimeoutFn(function () {
          mismatchTimer = null;
          if (!state) return;
          engineMod.resolveMismatchHold(state);
          renderBoard();
        }, state.mismatchHoldMs || 1800);
      } else if (outcome.action === "round_complete") {
        playSfx("mem_pair_match");
        renderBoard();
        renderStars(state.matchesFound, state.totalPairs);
        onRoundWin(state.matchesFound, state.totalPairs, "mem_round_win");
      }
      return outcome;
    }

    function handleCardTap(cardId) {
      if (!state || state.mismatchHoldActive || pendingFlipTimer !== null) {
        return { action: "ignored" };
      }
      clearDisambiguation();
      const outcome = engineMod.flipCardById(state, cardId);
      return processFlipOutcome(outcome);
    }

    function onVoiceResult(result) {
      if (!state) return { action: "ignored" };
      const normalized = typeof result === "string"
        ? { transcript: result, text: result, confidence: 1 }
        : Object.assign({}, result || {}, {
            transcript: (result && (result.transcript || result.text)) || "",
          });
      const res = engineMod.handleVoiceUtterance(state, normalized);
      if (!res) return { action: "ignored" };

      if (res.action === "control" && res.command === "stop") {
        clearDisambiguation();
        onStopCommand();
        return res;
      }
      if (res.action === "ambiguous") {
        disambiguateCandidates = Array.isArray(res.candidates) ? res.candidates.slice() : [];
        disambiguatePromptText = formatDisambiguatePrompt(disambiguateCandidates);
        renderBoard();
        return Object.assign({}, res, { promptText: disambiguatePromptText });
      }
      if (res.action === "highlight_column") {
        clearDisambiguation();
        playSfx("mem_col_lock");
        renderBoard();
        return res;
      }
      if (res.action === "highlight_row") {
        clearDisambiguation();
        playSfx("mem_row_lock");
        renderBoard();
        return res;
      }
      if (res.action === "highlight_and_pending_flip") {
        clearDisambiguation();
        const isColStep = !res.combined && Array.isArray(res.transitionSteps) && res.transitionSteps[0] === "highlight_column";
        playSfx(isColStep ? "mem_col_lock" : "mem_row_lock");
        renderBoard();
        if (pendingFlipTimer !== null) {
          clearTimeoutFn(pendingFlipTimer);
        }
        pendingFlipTimer = setTimeoutFn(function () {
          pendingFlipTimer = null;
          if (!state) return;
          const outcome = engineMod.resolvePendingFlip(state);
          processFlipOutcome(outcome);
        }, HIGHLIGHT_FLIP_DELAY_MS);
        return res;
      }
      if (res.action === "flipped_first" || res.action === "pair_matched" || res.action === "pair_mismatch" || res.action === "round_complete") {
        return processFlipOutcome(res);
      }
      return res;
    }

    function renderDryRunBar() {
      if (!dryRunBarEl) return;
      const rec = getRecognizer();
      if (!rec || rec.mode !== "dry-run" || !state) {
        dryRunBarEl.hidden = true;
        dryRunBarEl.innerHTML = "";
        return;
      }
      dryRunBarEl.hidden = false;
      dryRunBarEl.innerHTML = "";

      const cols = state.columns || [];
      const rows = state.rows || [];
      const tokens = [];
      for (const c of cols) tokens.push(c);
      for (const r of rows) tokens.push(String(r));
      if (cols.length > 0 && rows.length > 0) {
        tokens.push(cols[0] + String(rows[0]));
      }
      for (const tok of tokens) {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "sim-btn";
        btn.textContent = tok;
        btn.addEventListener("click", function () {
          onVoiceResult({ text: tok, confidence: 0.99 });
        });
        dryRunBarEl.appendChild(btn);
      }
    }

    function buildBoardDom() {
      boardEl.innerHTML = "";

      const headerBar = document.createElement("div");
      headerBar.className = "memory-header-bar";
      const chunkPill = document.createElement("span");
      chunkPill.className = "memory-chunk-pill";
      chunkPill.textContent = state.chunkId || "A-E";
      const matchCounter = document.createElement("span");
      matchCounter.className = "memory-match-counter";
      headerBar.appendChild(chunkPill);
      headerBar.appendChild(matchCounter);
      boardEl.appendChild(headerBar);

      const disambiguateBanner = document.createElement("div");
      disambiguateBanner.className = "memory-disambiguate-banner";
      disambiguateBanner.setAttribute("role", "status");
      disambiguateBanner.setAttribute("aria-live", "polite");
      disambiguateBanner.hidden = true;
      boardEl.appendChild(disambiguateBanner);

      const colHeaders = document.createElement("div");
      colHeaders.className = "memory-col-headers";
      for (const col of (state.columns || [])) {
        const span = document.createElement("span");
        span.className = "memory-col-header";
        span.setAttribute("data-col", col);
        span.textContent = col;
        colHeaders.appendChild(span);
      }
      boardEl.appendChild(colHeaders);

      const grid = document.createElement("div");
      grid.className = "memory-grid preset-" + (state.preset || "5x2");

      for (const card of (state.cards || [])) {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "memory-card";
        btn.setAttribute("data-card-id", card.id);
        btn.setAttribute("data-col", card.col);
        btn.setAttribute("data-row", String(card.row));
        btn.setAttribute("aria-label", "Card " + card.id);
        btn.addEventListener("click", function () {
          handleCardTap(card.id);
        });

        const inner = document.createElement("div");
        inner.className = "memory-card-inner";

        const front = document.createElement("div");
        front.className = "memory-card-face memory-card-front";
        const coordLabel = document.createElement("span");
        coordLabel.className = "memory-coord-label";
        coordLabel.textContent = card.id;
        front.appendChild(coordLabel);

        const back = document.createElement("div");
        back.className = "memory-card-face memory-card-back";
        const imgSrc = resolveImagePath(card);
        if (imgSrc) {
          const img = document.createElement("img");
          img.className = "memory-card-img";
          img.src = imgSrc;
          img.alt = card.label || card.conceptKey || card.id;
          back.appendChild(img);
        } else {
          const fallback = document.createElement("span");
          fallback.className = "memory-card-fallback-label";
          fallback.textContent = card.label || card.conceptKey || card.id;
          back.appendChild(fallback);
        }

        inner.appendChild(front);
        inner.appendChild(back);
        btn.appendChild(inner);
        grid.appendChild(btn);
      }

      boardEl.appendChild(grid);
      renderedStateRef = state;
    }

    function renderBoard() {
      if (!boardEl || !state) return;
      if (renderedStateRef !== state || !boardEl.querySelector(".memory-grid")) {
        buildBoardDom();
      }

      const matchCounter = boardEl.querySelector(".memory-match-counter");
      if (matchCounter) {
        matchCounter.textContent = String(state.matchesFound) + " / " + String(state.totalPairs) + " Pairs";
      }

      const disambiguateBanner = boardEl.querySelector(".memory-disambiguate-banner");
      if (disambiguateBanner) {
        const hasDisambiguate = disambiguateCandidates.length > 0 && Boolean(disambiguatePromptText);
        disambiguateBanner.hidden = !hasDisambiguate;
        disambiguateBanner.textContent = hasDisambiguate ? disambiguatePromptText : "";
      }

      const headerEls = boardEl.querySelectorAll(".memory-col-header");
      for (const hEl of headerEls) {
        const col = hEl.getAttribute("data-col");
        hEl.classList.toggle("is-col-highlighted", state.highlightedColumn === col);
      }

      const cardById = new Map();
      for (const c of (state.cards || [])) {
        cardById.set(c.id, c);
      }
      const cardEls = boardEl.querySelectorAll(".memory-card");
      for (const btn of cardEls) {
        const cardId = btn.getAttribute("data-card-id");
        const card = cardById.get(cardId);
        if (!card) continue;

        const isFlipped = card.status === "face_up" || card.status === "matched";
        const isMatched = card.status === "matched";
        const isFaceDown = card.status === "face_down";

        btn.classList.toggle("is-flipped", isFlipped);
        btn.classList.toggle("is-matched", isMatched);
        btn.classList.toggle("is-col-highlighted", isFaceDown && state.highlightedColumn === card.col);
        btn.classList.toggle("is-row-highlighted", isFaceDown && state.highlightedRow === card.row);
        btn.classList.toggle("is-intersection", isFaceDown && state.pendingFlipId === card.id);
        btn.classList.toggle("is-disambiguate", isFaceDown && disambiguateCandidates.includes(card.id));

        const back = btn.querySelector(".memory-card-back");
        if (back && isMatched && !back.querySelector(".memory-match-badge")) {
          const badge = document.createElement("span");
          badge.className = "memory-match-badge";
          badge.setAttribute("aria-hidden", "true");
          badge.innerHTML = "&#9733;";
          back.appendChild(badge);
        }
      }

      renderDryRunBar();
    }

    function mount(container, sessionConfig) {
      if (container) {
        boardEl = container;
      }
      clearTimers();
      const cfg = sessionConfig || {};
      const memOpts = cfg.memoryOptions || {};
      state = engineMod.createGameState({
        preset: memOpts.preset || "5x2",
        deckType: memOpts.deckType || "colors",
        chunkId: memOpts.chunkId || "A-E",
        autoAdvanceChunk: Boolean(memOpts.autoAdvanceChunk),
        curriculumItems: cfg.curriculumItems || [],
      });
      adapter = {
        getState: function () { return state; },
        getGrammar: function () { return getActiveGrammar(); },
      };
      return adapter;
    }

    function createEngineForSession(sessionItems, sessionConfig) {
      return mount(boardEl, Object.assign({}, sessionConfig, { curriculumItems: sessionItems }));
    }

    function getEngine() {
      return adapter;
    }

    function getActiveGrammar() {
      if (!state) return [];
      const g = engineMod.buildActiveGrammar(state);
      if (Array.isArray(g)) return g.map(function (t) { return String(t).toLowerCase(); });
      const tokens = [].concat(
        (g && g.coordinates) || [],
        (g && g.columns) || [],
        (g && g.rows) || [],
        (g && g.phrases) || []
      );
      return Array.from(new Set(tokens.map(function (t) { return String(t).toLowerCase(); })));
    }

    function startRound() {
      clearTimers();
      clearDisambiguation();
      if (!state) return;
      renderBoard();
      renderStars(0, state.totalPairs);
    }

    function advanceRound() {
      clearTimers();
      clearDisambiguation();
      if (!state) return;
      state = engineMod.advanceToNextRound(state);
    }

    function getDisambiguateCandidates() {
      return disambiguateCandidates.slice();
    }

    function unmount() {
      clearTimers();
      clearDisambiguation();
      state = null;
      adapter = null;
      renderedStateRef = null;
      if (boardEl) {
        boardEl.innerHTML = "";
      }
    }

    return {
      mount: mount,
      createEngineForSession: createEngineForSession,
      getEngine: getEngine,
      getActiveGrammar: getActiveGrammar,
      getDisambiguateCandidates: getDisambiguateCandidates,
      startRound: startRound,
      advanceRound: advanceRound,
      onVoiceResult: onVoiceResult,
      handleCardTap: handleCardTap,
      renderBoard: renderBoard,
      unmount: unmount,
      reset: unmount,
    };
  }

  const gRoot = typeof globalThis !== "undefined" ? globalThis : typeof window !== "undefined" ? window : null;

  let selectedMemoryPreset = "5x2";
  let selectedMemoryDeck = "colors";
  let selectedMemoryChunk = "auto";

  function renderMemorySetupOptions(isSelected, doc) {
    const d = doc || (typeof document !== "undefined" ? document : null);
    if (!d) return;
    const card = d.getElementById("memorySetupCard");
    if (!card) return;
    card.hidden = !isSelected;
    if (!isSelected) return;

    const presetList = d.getElementById("memoryPresetList");
    if (presetList) {
      presetList.innerHTML = "";
      const presets = [
        { id: "5x2", label: "5x2 Easy (5 pairs)" },
        { id: "5x4", label: "5x4 Challenge (10 pairs)" },
      ];
      for (const p of presets) {
        const btn = d.createElement("button");
        btn.type = "button";
        btn.className = "chip" + (selectedMemoryPreset === p.id ? " selected" : "");
        btn.textContent = p.label;
        btn.addEventListener("click", function () {
          selectedMemoryPreset = p.id;
          renderMemorySetupOptions(true, d);
        });
        presetList.appendChild(btn);
      }
    }

    const deckList = d.getElementById("memoryDeckList");
    if (deckList) {
      deckList.innerHTML = "";
      const decks = [
        { id: "colors", label: "Colors" },
        { id: "shapes", label: "Shapes" },
        { id: "critters", label: "Storybook Critters" },
      ];
      for (const dk of decks) {
        const btn = d.createElement("button");
        btn.type = "button";
        btn.className = "chip" + (selectedMemoryDeck === dk.id ? " selected" : "");
        btn.textContent = dk.label;
        btn.addEventListener("click", function () {
          selectedMemoryDeck = dk.id;
          renderMemorySetupOptions(true, d);
        });
        deckList.appendChild(btn);
      }
    }

    const chunkList = d.getElementById("memoryChunkList");
    if (chunkList) {
      chunkList.innerHTML = "";
      const chunks = [
        { id: "auto", label: "Auto-cycle A-Z" },
        { id: "A-E", label: "A-E" },
        { id: "F-J", label: "F-J" },
        { id: "K-O", label: "K-O" },
        { id: "P-T", label: "P-T" },
        { id: "V-Z", label: "V-Z" },
      ];
      for (const c of chunks) {
        const btn = d.createElement("button");
        btn.type = "button";
        btn.className = "chip" + (selectedMemoryChunk === c.id ? " selected" : "");
        btn.textContent = c.label;
        btn.addEventListener("click", function () {
          selectedMemoryChunk = c.id;
          renderMemorySetupOptions(true, d);
        });
        chunkList.appendChild(btn);
      }
    }
  }

  const plugin = {
    id: id,
    boardId: "memoryBoard",
    inputMode: "voice_only",
    captureFrameSize: 4096,
    focusedGrammarOnSkipCalib: false,
    supportsPartialResults: false,
    tickIntervalMs: 0,
    renderSetupOptions: renderMemorySetupOptions,
    prepareSessionInput: function (_sessionItems, sessionCfg, curriculumByDomain) {
      const allDeckItems = []
        .concat((curriculumByDomain && curriculumByDomain["05_colors_measurement"]) || [])
        .concat((curriculumByDomain && curriculumByDomain["04_shapes_spatial"]) || []);
      return {
        items: allDeckItems,
        config: Object.assign({}, sessionCfg, {
          memoryOptions: {
            preset: selectedMemoryPreset,
            deckType: selectedMemoryDeck,
            chunkId: selectedMemoryChunk === "auto" ? "A-E" : selectedMemoryChunk,
            autoAdvanceChunk: selectedMemoryChunk === "auto",
          },
        }),
      };
    },
    createController: function (hostContext) {
      return createController({
        engineMod: gRoot && gRoot.Apps4KidsMemoryMatchEngine,
        crittersMod: hostContext.crittersMod,
        boardEl: hostContext.boardEl,
        dryRunBarEl: hostContext.dryRunBarEl,
        getAssetsManifest: hostContext.getAssetsManifest,
        getRecognizer: hostContext.getRecognizer,
        isPromptMicGated: hostContext.isPromptMicGated,
        renderStars: hostContext.renderStars,
        setMicIndicator: hostContext.setMicIndicator,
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
    HIGHLIGHT_FLIP_DELAY_MS: HIGHLIGHT_FLIP_DELAY_MS,
    formatDisambiguatePrompt: formatDisambiguatePrompt,
    createController: createController,
    plugin: plugin,
  };
});
