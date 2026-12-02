(function (root, factory) {
  const api = factory();
  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  }
  if (root) {
    root.Apps4KidsSharedCritters = api;
    root.Apps4KidsCritters = api;
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  const CRITTER_SPECIES = [
    "bunny",
    "bear",
    "fox",
    "puppy",
    "kitten",
    "frog",
    "hedgehog",
    "panda",
    "chipmunk",
    "mole",
  ];

  const CRITTER_BELLY_GEOMETRY = {
    bunny: { bottomPct: 2, heightPct: 35 },
    bear: { bottomPct: 2, heightPct: 39 },
    fox: { bottomPct: 2, heightPct: 38 },
    puppy: { bottomPct: 2, heightPct: 38 },
    kitten: { bottomPct: 2, heightPct: 38 },
    frog: { bottomPct: 1, heightPct: 34 },
    hedgehog: { bottomPct: 1, heightPct: 33 },
    panda: { bottomPct: 2, heightPct: 40 },
    chipmunk: { bottomPct: 1, heightPct: 34 },
    mole: { bottomPct: 2, heightPct: 38 },
  };

  const preloadedSprites = new Map();

  function escapeAttr(val) {
    return String(val == null ? "" : val)
      .replace(/&/g, "&amp;")
      .replace(/"/g, "&quot;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;");
  }

  function normalizeVariant(variantOrGameId) {
    void variantOrGameId;
    return "b";
  }

  function normalizeSpecies(species) {
    const raw = String(species || "").trim().toLowerCase();
    return CRITTER_SPECIES.includes(raw) ? raw : "mole";
  }

  function pickCritterForMole(holeIndex, itemId) {
    const str = String(itemId || "");
    let hash = Number.isFinite(holeIndex) ? Math.abs(Math.floor(holeIndex)) * 31 : 0;
    for (let i = 0; i < str.length; i++) {
      hash = (hash * 33 + str.charCodeAt(i)) >>> 0;
    }
    return CRITTER_SPECIES[hash % CRITTER_SPECIES.length];
  }

  function getCritterSpritePath(species, mood, prefix) {
    const sp = normalizeSpecies(species);
    const m = mood === "bopped" ? "bopped" : "normal";
    const base = typeof prefix === "string" && prefix.length > 0 ? prefix : "../assets/visuals/critters/";
    const normalizedBase = base.endsWith("/") ? base : base + "/";
    return normalizedBase + sp + "_" + m + ".webp";
  }

  function getAllCritterSpritePaths(prefix) {
    const urls = [];
    for (let i = 0; i < CRITTER_SPECIES.length; i++) {
      const sp = CRITTER_SPECIES[i];
      urls.push(getCritterSpritePath(sp, "normal", prefix));
      urls.push(getCritterSpritePath(sp, "bopped", prefix));
    }
    return urls;
  }

  function preloadCritterSprites(prefix) {
    if (typeof Image === "undefined") return [];
    const urls = getAllCritterSpritePaths(prefix);
    const loaded = [];
    for (let i = 0; i < urls.length; i++) {
      const url = urls[i];
      if (!preloadedSprites.has(url)) {
        const img = new Image();
        img.src = url;
        preloadedSprites.set(url, img);
      }
      loaded.push(preloadedSprites.get(url));
    }
    return loaded;
  }

  function renderDizzyStarsSvg() {
    return (
      '<svg viewBox="0 0 120 44" class="dizzy-stars-svg" data-dizzy-stars="true" aria-hidden="true">' +
      '<polygon points="22,6 25,14 34,14 27,19 29,28 22,23 15,28 17,19 10,14 19,14" fill="#fbbf24" stroke="#b45309" stroke-width="1.5"/>' +
      '<polygon points="60,2 63,11 72,11 65,16 67,25 60,20 53,25 55,16 48,11 57,11" fill="#fde047" stroke="#b45309" stroke-width="1.5"/>' +
      '<polygon points="98,6 101,14 110,14 103,19 105,28 98,23 91,28 93,19 86,14 95,14" fill="#fbbf24" stroke="#b45309" stroke-width="1.5"/>' +
      "</svg>"
    );
  }

  function renderCritterMarkup(species, options) {
    const opts = options || {};
    const sp = normalizeSpecies(species);
    const mood = opts.mood === "bopped" ? "bopped" : "normal";
    const spriteUrl = getCritterSpritePath(sp, mood, opts.spritePrefix);
    const itemIdAttr = escapeAttr(opts.itemId || "");
    const itemSrc = opts.itemSvgSrc ? escapeAttr(opts.itemSvgSrc) : "";
    const itemImg = itemSrc
      ? '<img src="' + itemSrc + '" alt="" draggable="false" />'
      : "";
    const halo =
      mood === "bopped"
        ? '<div class="dizzy-halo" aria-hidden="true">' + renderDizzyStarsSvg() + "</div>"
        : "";

    const safeSpriteUrl = escapeAttr(spriteUrl);
    return (
      '<div class="critter-figure" data-critter="' +
      escapeAttr(sp) +
      '" data-mood="' +
      escapeAttr(mood) +
      '">' +
      '<img class="critter-sprite" src="' +
      safeSpriteUrl +
      '" alt="" draggable="false" />' +
      '<div class="critter-belly-slot" data-belly-slot="true">' +
      '<div class="mole-visual" data-item-id="' +
      itemIdAttr +
      '">' +
      itemImg +
      "</div>" +
      "</div>" +
      '<img class="critter-paw-layer critter-paw-left" src="' +
      safeSpriteUrl +
      '" alt="" aria-hidden="true" draggable="false" />' +
      '<img class="critter-paw-layer critter-paw-right" src="' +
      safeSpriteUrl +
      '" alt="" aria-hidden="true" draggable="false" />' +
      halo +
      "</div>"
    );
  }

  function renderCritterSvg(species, options) {
    const opts = options || {};
    const sp = normalizeSpecies(species);
    const mood = opts.mood === "bopped" ? "bopped" : "normal";
    const eyes =
      mood === "bopped"
        ? '<text x="36" y="48" font-size="12" font-weight="bold" fill="#1e293b">X</text>' +
          '<text x="58" y="48" font-size="12" font-weight="bold" fill="#1e293b">X</text>'
        : '<circle cx="40" cy="44" r="4" fill="#1e293b"/><circle cx="60" cy="44" r="4" fill="#1e293b"/>';

    return (
      '<svg viewBox="0 0 100 100" class="critter-svg" data-critter="' +
      escapeAttr(sp) +
      '" data-mood="' +
      escapeAttr(mood) +
      '" aria-hidden="true">' +
      '<ellipse cx="50" cy="60" rx="34" ry="32" fill="#d97706" stroke="#78350f" stroke-width="3"/>' +
      '<ellipse cx="50" cy="72" rx="22" ry="18" fill="#fef3c7"/>' +
      eyes +
      '<ellipse cx="50" cy="54" rx="5" ry="3.5" fill="#78350f"/>' +
      "</svg>"
    );
  }

  function renderDirtHoleSvg() {
    return (
      '<svg viewBox="0 0 160 46" class="dirt-hole-svg" data-dirt-hole="true" aria-hidden="true">' +
      '<ellipse cx="80" cy="28" rx="74" ry="14" fill="#5c3a21"/>' +
      '<ellipse cx="80" cy="25" rx="64" ry="10" fill="#3b2313"/>' +
      '<path d="M18,28 Q26,14 34,28 M126,28 Q134,14 142,28" fill="none" stroke="#4d7c0f" stroke-width="3" stroke-linecap="round"/>' +
      "</svg>"
    );
  }

  function renderDirtHoleBackSvg() {
    return (
      '<svg viewBox="0 0 200 46" preserveAspectRatio="none" class="dirt-hole-back-svg" data-dirt-hole-back="true" aria-hidden="true">' +
      '<ellipse cx="100" cy="26" rx="96" ry="16" fill="#5c3a21"/>' +
      '<ellipse cx="100" cy="25" rx="84" ry="12" fill="#2c180c"/>' +
      "</svg>"
    );
  }

  function renderDirtHoleFrontSvg() {
    return (
      '<svg viewBox="0 0 200 46" preserveAspectRatio="none" class="dirt-hole-front-svg" data-dirt-hole-front="true" aria-hidden="true">' +
      '<path d="M4,26 A96,16 0 0,0 196,26 L196,46 L4,46 Z" fill="#6b4423"/>' +
      '<path d="M16,25 A84,12 0 0,0 184,25" fill="none" stroke="#855834" stroke-width="3" stroke-linecap="round"/>' +
      '<path d="M14,33 Q22,19 30,33 M170,33 Q178,19 186,33" fill="none" stroke="#4d7c0f" stroke-width="3.2" stroke-linecap="round"/>' +
      "</svg>"
    );
  }

  return {
    CRITTER_SPECIES: CRITTER_SPECIES,
    CRITTER_BELLY_GEOMETRY: CRITTER_BELLY_GEOMETRY,
    normalizeVariant: normalizeVariant,
    pickCritterForMole: pickCritterForMole,
    getCritterSpritePath: getCritterSpritePath,
    getAllCritterSpritePaths: getAllCritterSpritePaths,
    preloadCritterSprites: preloadCritterSprites,
    renderDizzyStarsSvg: renderDizzyStarsSvg,
    renderCritterMarkup: renderCritterMarkup,
    renderCritterSvg: renderCritterSvg,
    renderDirtHoleSvg: renderDirtHoleSvg,
    renderDirtHoleBackSvg: renderDirtHoleBackSvg,
    renderDirtHoleFrontSvg: renderDirtHoleFrontSvg,
  };
});
