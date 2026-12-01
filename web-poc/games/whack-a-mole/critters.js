(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory();
  } else {
    root.Apps4KidsCritters = factory();
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  const CRITTER_SPECIES = ["mole", "mouse", "bunny", "chipmunk"];

  const PALETTES = {
    mole: {
      fur: "#8B5A2B",
      furDark: "#5C3A1B",
      belly: "#D9B38C",
      earInner: "#F9A8D4",
      nose: "#EC4899",
      cheek: "#F472B6",
    },
    mouse: {
      fur: "#94A3B8",
      furDark: "#475569",
      belly: "#E2E8F0",
      earInner: "#FBCFE8",
      nose: "#F472B6",
      cheek: "#FDA4AF",
    },
    bunny: {
      fur: "#F5F5F4",
      furDark: "#78716C",
      belly: "#FFFFFF",
      earInner: "#FBCFE8",
      nose: "#FB7185",
      cheek: "#FDA4AF",
    },
    chipmunk: {
      fur: "#C27832",
      furDark: "#7C2D12",
      belly: "#FDE68A",
      earInner: "#FED7AA",
      nose: "#451A03",
      cheek: "#FDBA74",
    },
  };

  function normalizeVariant(variantOrGameId) {
    if (variantOrGameId === "b" || variantOrGameId === "whack-a-mole-b") {
      return "b";
    }
    return "a";
  }

  function pickCritterForMole(holeIndex, itemId) {
    const idx = Number.isFinite(holeIndex) ? Math.abs(Math.floor(holeIndex)) : 0;
    const str = typeof itemId === "string" ? itemId : "";
    let hash = 0;
    for (let i = 0; i < str.length; i++) {
      hash = (hash + str.charCodeAt(i) * (i + 1)) % 997;
    }
    return CRITTER_SPECIES[(idx + hash) % CRITTER_SPECIES.length];
  }

  function renderEars(species, p) {
    if (species === "bunny") {
      return (
        '<ellipse cx="48" cy="24" rx="11" ry="22" transform="rotate(-10 48 24)" fill="' + p.fur + '" stroke="' + p.furDark + '" stroke-width="3.5"/>' +
        '<ellipse cx="48" cy="25" rx="5.5" ry="14" transform="rotate(-10 48 25)" fill="' + p.earInner + '"/>' +
        '<ellipse cx="92" cy="24" rx="11" ry="22" transform="rotate(10 92 24)" fill="' + p.fur + '" stroke="' + p.furDark + '" stroke-width="3.5"/>' +
        '<ellipse cx="92" cy="25" rx="5.5" ry="14" transform="rotate(10 92 25)" fill="' + p.earInner + '"/>'
      );
    }
    if (species === "mouse") {
      return (
        '<circle cx="36" cy="34" r="18" fill="' + p.fur + '" stroke="' + p.furDark + '" stroke-width="3.5"/>' +
        '<circle cx="36" cy="34" r="10.5" fill="' + p.earInner + '"/>' +
        '<circle cx="104" cy="34" r="18" fill="' + p.fur + '" stroke="' + p.furDark + '" stroke-width="3.5"/>' +
        '<circle cx="104" cy="34" r="10.5" fill="' + p.earInner + '"/>'
      );
    }
    if (species === "chipmunk") {
      return (
        '<ellipse cx="42" cy="34" rx="11" ry="12" fill="' + p.fur + '" stroke="' + p.furDark + '" stroke-width="3.5"/>' +
        '<ellipse cx="42" cy="35" rx="5.5" ry="6.5" fill="' + p.earInner + '"/>' +
        '<ellipse cx="98" cy="34" rx="11" ry="12" fill="' + p.fur + '" stroke="' + p.furDark + '" stroke-width="3.5"/>' +
        '<ellipse cx="98" cy="35" rx="5.5" ry="6.5" fill="' + p.earInner + '"/>'
      );
    }
    return (
      '<circle cx="42" cy="38" r="10" fill="' + p.fur + '" stroke="' + p.furDark + '" stroke-width="3.5"/>' +
      '<circle cx="42" cy="38" r="5" fill="' + p.earInner + '"/>' +
      '<circle cx="98" cy="38" r="10" fill="' + p.fur + '" stroke="' + p.furDark + '" stroke-width="3.5"/>' +
      '<circle cx="98" cy="38" r="5" fill="' + p.earInner + '"/>'
    );
  }

  function renderEyesAndStars(mood) {
    if (mood === "bopped") {
      return (
        '<path d="M50 56 Q56 49 62 56" fill="none" stroke="#1E293B" stroke-width="4" stroke-linecap="round"/>' +
        '<path d="M78 56 Q84 49 90 56" fill="none" stroke="#1E293B" stroke-width="4" stroke-linecap="round"/>' +
        '<polygon points="24,18 27,25 34,25 28,29 30,36 24,32 18,36 20,29 14,25 21,25" fill="#FACC15" stroke="#A16207" stroke-width="1.5"/>' +
        '<polygon points="116,16 119,22 125,22 120,26 122,32 116,28 110,32 112,26 107,22 113,22" fill="#FACC15" stroke="#A16207" stroke-width="1.5"/>' +
        '<polygon points="70,6 72.5,12 79,12 74,16 76,22 70,18 64,22 66,16 61,12 67.5,12" fill="#FDE047" stroke="#A16207" stroke-width="1.5"/>'
      );
    }
    return (
      '<circle cx="56" cy="55" r="5.5" fill="#1E293B"/>' +
      '<circle cx="58" cy="53" r="2" fill="#FFFFFF"/>' +
      '<circle cx="84" cy="55" r="5.5" fill="#1E293B"/>' +
      '<circle cx="86" cy="53" r="2" fill="#FFFFFF"/>'
    );
  }

  function renderCritterSvg(species, options) {
    const sp = PALETTES[species] ? species : "mole";
    const p = PALETTES[sp];
    const mood = options && options.mood === "bopped" ? "bopped" : "normal";
    const stripes =
      sp === "chipmunk"
        ? '<path d="M62 34 L62 46 M70 32 L70 46 M78 34 L78 46" stroke="' + p.furDark + '" stroke-width="3.5" stroke-linecap="round"/>'
        : "";
    const smile =
      mood === "bopped"
        ? '<path d="M61 68 Q70 78 79 68" fill="none" stroke="' + p.furDark + '" stroke-width="3.2" stroke-linecap="round"/>'
        : '<path d="M63 69 Q70 75 77 69" fill="none" stroke="' + p.furDark + '" stroke-width="3" stroke-linecap="round"/>';

    return (
      '<svg viewBox="0 0 140 96" class="critter-svg" data-critter="' +
      sp +
      '" data-mood="' +
      mood +
      '" aria-hidden="true">' +
      renderEars(sp, p) +
      '<ellipse cx="70" cy="64" rx="38" ry="30" fill="' + p.fur + '" stroke="' + p.furDark + '" stroke-width="3.5"/>' +
      '<ellipse cx="70" cy="76" rx="22" ry="15" fill="' + p.belly + '"/>' +
      stripes +
      '<circle cx="44" cy="64" r="6" fill="' + p.cheek + '" opacity="0.65"/>' +
      '<circle cx="96" cy="64" r="6" fill="' + p.cheek + '" opacity="0.65"/>' +
      renderEyesAndStars(mood) +
      '<ellipse cx="70" cy="63" rx="6" ry="4.5" fill="' + p.nose + '"/>' +
      smile +
      '<ellipse cx="36" cy="84" rx="11" ry="7" fill="' + p.fur + '" stroke="' + p.furDark + '" stroke-width="3"/>' +
      '<ellipse cx="104" cy="84" rx="11" ry="7" fill="' + p.fur + '" stroke="' + p.furDark + '" stroke-width="3"/>' +
      "</svg>"
    );
  }

  function renderDirtHoleSvg() {
    return (
      '<svg viewBox="0 0 180 42" class="dirt-hole-svg" data-dirt-hole="true" aria-hidden="true">' +
      '<ellipse cx="90" cy="22" rx="80" ry="16" fill="#78350F"/>' +
      '<ellipse cx="90" cy="20" rx="68" ry="11" fill="#3F1D0B"/>' +
      '<path d="M12 24 Q42 38 90 38 Q138 38 168 24 Q146 31 90 31 Q34 31 12 24 Z" fill="#92400E"/>' +
      '<circle cx="34" cy="30" r="3" fill="#B45309"/>' +
      '<circle cx="144" cy="29" r="3.5" fill="#B45309"/>' +
      '<circle cx="72" cy="34" r="2.5" fill="#78350F"/>' +
      '<path d="M18 22 L12 12 L22 18 Z M162 22 L168 12 L158 18 Z" fill="#16A34A"/>' +
      "</svg>"
    );
  }

  return {
    CRITTER_SPECIES,
    normalizeVariant,
    pickCritterForMole,
    renderCritterSvg,
    renderDirtHoleSvg,
  };
});
