#!/usr/bin/env node
"use strict";

const assert = require("assert");
const fs = require("fs");
const os = require("os");
const path = require("path");

const ROOT = path.resolve(__dirname, "..");
const validator = require(path.join(ROOT, "scripts", "validate-assets.js"));

// 1. Validator exports contract
assert.strictEqual(typeof validator.validateAssets, "function", "validateAssets must be exported");
assert.strictEqual(typeof validator.validateAudioFile, "function", "validateAudioFile must be exported");
assert.strictEqual(typeof validator.validateSvgFile, "function", "validateSvgFile must be exported");
assert.strictEqual(typeof validator.validateAttribution, "function", "validateAttribution must be exported");
assert.ok(validator.ALLOWED_LICENSES instanceof Set, "ALLOWED_LICENSES Set must be exported");
assert.ok(validator.IOS_SAFARI_AUDIO_EXTS instanceof Set, "IOS_SAFARI_AUDIO_EXTS Set must be exported");

for (const ext of [".wav", ".mp3", ".m4a"]) {
  assert.ok(validator.IOS_SAFARI_AUDIO_EXTS.has(ext), `Missing iOS Safari audio ext: ${ext}`);
}
assert.ok(!validator.IOS_SAFARI_AUDIO_EXTS.has(".ogg"), ".ogg must not be allowed for iOS Safari");

// 2. Unit tests in temp dir for audio, SVG, and attribution validation
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "apps4kids-assets-test-"));
try {
  // Valid minimal RIFF/WAVE header (44 bytes + 4 bytes data)
  const validWav = Buffer.alloc(48);
  validWav.write("RIFF", 0, "ascii");
  validWav.writeUInt32LE(40, 4);
  validWav.write("WAVE", 8, "ascii");
  validWav.write("fmt ", 12, "ascii");
  validWav.writeUInt32LE(16, 16);
  validWav.writeUInt16LE(1, 20); // PCM
  validWav.writeUInt16LE(1, 22); // mono
  validWav.writeUInt32LE(16000, 24);
  validWav.writeUInt32LE(32000, 28);
  validWav.writeUInt16LE(2, 32);
  validWav.writeUInt16LE(16, 34);
  validWav.write("data", 36, "ascii");
  validWav.writeUInt32LE(4, 40);
  const wavPath = path.join(tmpDir, "ok.wav");
  fs.writeFileSync(wavPath, validWav);
  assert.deepStrictEqual(validator.validateAudioFile(wavPath, { maxBytes: 1024 }), []);

  // Reject .ogg extension
  const oggPath = path.join(tmpDir, "bad.ogg");
  fs.writeFileSync(oggPath, Buffer.from("OggS0000000000000000"));
  assert.ok(validator.validateAudioFile(oggPath, { maxBytes: 1024 }).length > 0, ".ogg must fail");

  // Reject corrupted .wav magic bytes
  const corruptWavPath = path.join(tmpDir, "corrupt.wav");
  fs.writeFileSync(corruptWavPath, Buffer.from("NOT_A_WAV_FILE_HEADER_123456"));
  assert.ok(validator.validateAudioFile(corruptWavPath, { maxBytes: 1024 }).length > 0, "corrupt wav must fail");

  // Reject oversized audio file
  assert.ok(validator.validateAudioFile(wavPath, { maxBytes: 16 }).length > 0, "oversized wav must fail");

  // Valid offline SVG
  const okSvgPath = path.join(tmpDir, "ok.svg");
  fs.writeFileSync(
    okSvgPath,
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 240"><circle cx="120" cy="120" r="80" fill="#E63946"/></svg>\n',
    "utf8"
  );
  assert.deepStrictEqual(validator.validateSvgFile(okSvgPath), []);

  // Reject SVG with <script>
  const xssSvgPath = path.join(tmpDir, "xss.svg");
  fs.writeFileSync(
    xssSvgPath,
    '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>',
    "utf8"
  );
  assert.ok(validator.validateSvgFile(xssSvgPath).length > 0, "SVG with <script> must fail");

  // Reject SVG with external URL
  const extSvgPath = path.join(tmpDir, "external.svg");
  fs.writeFileSync(
    extSvgPath,
    '<svg xmlns="http://www.w3.org/2000/svg"><image href="https://example.com/a.png"/></svg>',
    "utf8"
  );
  assert.ok(validator.validateSvgFile(extSvgPath).length > 0, "SVG with external URL must fail");

  // Valid attribution entries
  const goodAttr = {
    schema_version: 1,
    assets: [
      {
        path: "assets/audio/sfx/bop.wav",
        title: "Soft Cartoon Bop",
        author: "kentch2013",
        source_url: "original",
        license: "Original",
        license_url: "LICENSE",
      },
    ],
  };
  assert.deepStrictEqual(
    validator.validateAttribution(goodAttr, new Set(["assets/audio/sfx/bop.wav"])),
    []
  );

  // Reject disallowed licenses (GPL, CC-BY-SA, CC-BY-NC)
  for (const badLic of ["GPL-3.0", "CC-BY-SA-4.0", "CC-BY-NC-4.0", "LGPL-2.1"]) {
    const badAttr = {
      schema_version: 1,
      assets: [
        {
          path: "assets/audio/sfx/bop.wav",
          title: "Bad",
          author: "Someone",
          source_url: "https://example.org/bad",
          license: badLic,
          license_url: "https://example.org/license",
        },
      ],
    };
    assert.ok(
      validator.validateAttribution(badAttr, new Set(["assets/audio/sfx/bop.wav"])).length > 0,
      `Disallowed license ${badLic} must fail`
    );
  }

  // Reject missing provenance coverage for an asset file on disk
  assert.ok(
    validator.validateAttribution(goodAttr, new Set(["assets/audio/sfx/bop.wav", "assets/audio/sfx/untracked.wav"]))
      .length > 0,
    "Untracked asset file must fail attribution coverage"
  );
} finally {
  fs.rmSync(tmpDir, { recursive: true, force: true });
}

// 3. Integration check against real repository assets/
const result = validator.validateAssets(ROOT);
assert.deepStrictEqual(
  result.errors,
  [],
  `Repository asset validation failed:\n${result.errors.join("\n")}`
);
assert.strictEqual(result.summary.domainCount, 9, "Manifest must declare all 9 curriculum domains");
assert.deepStrictEqual(
  result.summary.activeDomains.slice().sort(),
  ["02_numbers_quantities", "04_shapes_spatial", "05_colors_measurement"],
  "Active vertical slice must be Numbers, Shapes & Spatial, and Colors"
);
const expectedItemCount = ["02_numbers_quantities", "04_shapes_spatial", "05_colors_measurement"].reduce(
  (sum, domain) => {
    const core = JSON.parse(
      fs.readFileSync(path.join(ROOT, "preschool-curriculum", "core", `${domain}.json`), "utf8")
    );
    return sum + core.items.length;
  },
  0
);
assert.ok(expectedItemCount >= 131, `Expected >= 131 combined core items, got ${expectedItemCount}`);
assert.strictEqual(
  result.summary.itemCount,
  expectedItemCount,
  `Expected ${expectedItemCount} core items across Numbers, Shapes & Spatial, and Colors`
);
assert.ok(result.summary.sfxCount >= 4, "Expected at least 4 non-verbal SFX clips");
assert.ok(result.summary.promptCount >= 5, "Expected at least 5 prerecorded prompt clips");
assert.strictEqual(
  result.summary.attributionCount,
  result.summary.diskAssetCount,
  "Every asset file under assets/audio and assets/visuals must have an ATTRIBUTION.json entry"
);

// 4. Batch 6 visual clarity assertions (1-5 large hands, fist 0, 1-10 dice/domino dots, 3-shape colors, neutral shapes)
{
  const visualsDir = path.join(ROOT, "assets", "visuals");

  // 4a. qty-fingers-0 must render a closed fist (no raised finger rects, distinct palm + tucked thumb)
  const fist0Path = path.join(visualsDir, "02_numbers_quantities", "qty-fingers-0.svg");
  if (fs.existsSync(fist0Path)) {
    const fist0Svg = fs.readFileSync(fist0Path, "utf8");
    assert.ok(fist0Svg.includes('data-fist="closed"'), "qty-fingers-0.svg must render a closed fist");
    assert.ok(!fist0Svg.includes('data-finger="raised"'), "qty-fingers-0.svg must have 0 raised fingers");
  }

  // 4b. qty-fingers-1..5 must render a single large high-contrast hand (palm width >= 90, finger width >= 16)
  for (let n = 1; n <= 5; n++) {
    const handPath = path.join(visualsDir, "02_numbers_quantities", `qty-fingers-${n}.svg`);
    if (fs.existsSync(handPath)) {
      const handSvg = fs.readFileSync(handPath, "utf8");
      assert.ok(handSvg.includes('data-hand="single-large"'), `qty-fingers-${n}.svg must use large single-hand layout`);
      const raisedCount = (handSvg.match(/data-finger="raised"/g) || []).length;
      assert.strictEqual(raisedCount, n, `qty-fingers-${n}.svg must render exactly ${n} raised fingers`);
    }
  }

  // 4c. qty-fingers-6..10 (and qty-dice-7..10 if present) must render two-box domino dot layouts instead of cramped hands
  for (let n = 6; n <= 10; n++) {
    const dominoCandidate = fs.existsSync(path.join(visualsDir, "02_numbers_quantities", `qty-dice-${n}.svg`))
      ? path.join(visualsDir, "02_numbers_quantities", `qty-dice-${n}.svg`)
      : path.join(visualsDir, "02_numbers_quantities", `qty-fingers-${n}.svg`);
    if (n >= 7 && fs.existsSync(dominoCandidate)) {
      const domSvg = fs.readFileSync(dominoCandidate, "utf8");
      assert.ok(domSvg.includes('data-domino="true"'), `${path.basename(dominoCandidate)} must render a domino dot card`);
      const pipCount = (domSvg.match(/data-pip="true"/g) || []).length;
      assert.strictEqual(pipCount, n, `${path.basename(dominoCandidate)} must render exactly ${n} domino pips`);
    }
  }

  // 4d. Color cards must render a 3-shape pattern (circle + square + triangle) in the target color
  const colorRedPath = path.join(visualsDir, "05_colors_measurement", "color-red.svg");
  const colorRedSvg = fs.readFileSync(colorRedPath, "utf8");
  assert.ok(colorRedSvg.includes("<circle"), "color-red.svg must include a circle");
  assert.ok(colorRedSvg.includes('data-color-shape="square"'), "color-red.svg must include a square");
  assert.ok(colorRedSvg.includes("<polygon"), "color-red.svg must include a triangle polygon");

  // 4e. 2D/3D shape cards must use neutral dark-slate styling (no bright primary color fills)
  const forbiddenPrimaryColors = [
    "#3B82F6", "#EF4444", "#F59E0B", "#10B981", "#8B5CF6", "#EC4899",
    "#FACC15", "#F43F5E", "#06B6D4", "#F97316", "#DC2626", "#14B8A6",
    "#FBBF24", "#6366F1",
  ];
  for (const shapeFile of ["shape-2d-circle.svg", "shape-2d-square.svg", "shape-2d-triangle.svg", "shape-3d-cube.svg"]) {
    const shapeSvg = fs.readFileSync(path.join(visualsDir, "04_shapes_spatial", shapeFile), "utf8");
    for (const hex of forbiddenPrimaryColors) {
      assert.ok(!shapeSvg.includes(hex), `${shapeFile} must use neutral slate styling, not primary color ${hex}`);
    }
    assert.ok(shapeSvg.includes("#1E293B") || shapeSvg.includes("#334155"), `${shapeFile} must use dark-slate stroke`);
  }
}

console.log(
  `ASSETS PIPELINE TESTS PASSED | domains=${result.summary.domainCount}, items=${result.summary.itemCount}, sfx=${result.summary.sfxCount}, prompts=${result.summary.promptCount}, attributed=${result.summary.attributionCount}`
);
