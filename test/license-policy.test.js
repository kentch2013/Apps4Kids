#!/usr/bin/env node
"use strict";

const assert = require("assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { spawnSync } = require("child_process");

const ROOT = path.resolve(__dirname, "..");
const VALIDATOR_PATH = path.join(ROOT, "scripts", "validate-license-policy.js");
const {
  validateLicensePolicy,
  isAllowedSpdxExpression,
} = require(VALIDATOR_PATH);

function writeFile(baseDir, relPath, content) {
  const full = path.join(baseDir, relPath);
  fs.mkdirSync(path.dirname(full), { recursive: true });
  fs.writeFileSync(full, content, "utf8");
}

function createPassingFixtureRepo() {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "apps4kids-license-test-"));
  writeFile(tmpDir, "preschool-curriculum/schema.json", "{}\n");
  writeFile(tmpDir, "scripts/validate-curriculum.js", "// stub\n");
  writeFile(
    tmpDir,
    "LICENSE",
    "MIT License\n\nPermission is hereby granted, free of charge, to any person obtaining a copy.\n"
  );
  writeFile(
    tmpDir,
    "docs/ASSETS_LICENSE_POLICY.md",
    fs.readFileSync(path.join(ROOT, "docs", "ASSETS_LICENSE_POLICY.md"), "utf8")
  );
  writeFile(
    tmpDir,
    "web-poc/index.html",
    `<!doctype html><head><meta http-equiv="Content-Security-Policy" content="default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self';" /></head><body></body>`
  );
  writeFile(
    tmpDir,
    "web-poc/spike-voice/index.html",
    `<!doctype html><head><meta http-equiv="Content-Security-Policy" content="default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self';" /></head><body></body>`
  );
  writeFile(tmpDir, "web-poc/app.js", `"use strict";\nconst ok = true;\n`);
  writeFile(tmpDir, "assets/audio/sfx/bop.wav", "RIFF");
  writeFile(
    tmpDir,
    "assets/ATTRIBUTION.json",
    JSON.stringify(
      {
        schema_version: 1,
        assets: [
          {
            path: "assets/audio/sfx/bop.wav",
            title: "Soft Bop",
            author: "kentch2013",
            source_url: "original",
            license: "Original",
            license_url: "LICENSE",
            creation_method: "procedural_pcm_synthesis",
            commercial_terms_verified: true,
          },
        ],
      },
      null,
      2
    )
  );
  return tmpDir;
}

function runCli(targetRoot) {
  return spawnSync(process.execPath, [VALIDATOR_PATH, "--root", targetRoot], {
    encoding: "utf8",
  });
}

// 1. SPDX expression helper unit tests
assert.strictEqual(isAllowedSpdxExpression("MIT"), true);
assert.strictEqual(isAllowedSpdxExpression("Apache-2.0"), true);
assert.strictEqual(isAllowedSpdxExpression("BSD-2-Clause"), true);
assert.strictEqual(isAllowedSpdxExpression("BSD-3-Clause"), true);
assert.strictEqual(isAllowedSpdxExpression("ISC"), true);
assert.strictEqual(isAllowedSpdxExpression("CC0-1.0"), true);
assert.strictEqual(isAllowedSpdxExpression("0BSD"), true);
assert.strictEqual(isAllowedSpdxExpression("(MIT OR Apache-2.0)"), true);
assert.strictEqual(isAllowedSpdxExpression("(MIT AND ISC)"), true);
assert.strictEqual(isAllowedSpdxExpression("(GPL-3.0-only OR MIT)"), true);
assert.strictEqual(isAllowedSpdxExpression("GPL-3.0-only"), false);
assert.strictEqual(isAllowedSpdxExpression("AGPL-3.0-only"), false);
assert.strictEqual(isAllowedSpdxExpression("LGPL-2.1-only"), false);
assert.strictEqual(isAllowedSpdxExpression("CC-BY-SA-4.0"), false);
assert.strictEqual(isAllowedSpdxExpression("CC-BY-NC-4.0"), false);
assert.strictEqual(isAllowedSpdxExpression("CC-BY-ND-4.0"), false);
assert.strictEqual(isAllowedSpdxExpression("(MIT AND GPL-3.0-only)"), false);
assert.strictEqual(isAllowedSpdxExpression(""), false);

// 2. Real repository passes baseline compliance gate
{
  const result = validateLicensePolicy(ROOT);
  assert.deepStrictEqual(
    result.errors,
    [],
    `Real repository failed license policy validation:\n${result.errors.join("\n")}`
  );
  const cli = runCli(ROOT);
  assert.strictEqual(cli.status, 0, `Expected CLI exit 0 on repo root, got ${cli.status}: ${cli.stderr}`);
}

// 3. Permissive package-lock.json passes (exit 0)
{
  const tmpDir = createPassingFixtureRepo();
  try {
    writeFile(
      tmpDir,
      "package-lock.json",
      JSON.stringify(
        {
          name: "fixture",
          lockfileVersion: 3,
          packages: {
            "": { name: "fixture", license: "MIT" },
            "node_modules/alpha": { version: "1.0.0", license: "MIT" },
            "node_modules/beta": { version: "2.0.0", license: "(Apache-2.0 OR BSD-3-Clause)" },
            "node_modules/gamma": { version: "3.0.0", license: "0BSD" },
          },
        },
        null,
        2
      )
    );
    const cli = runCli(tmpDir);
    assert.strictEqual(cli.status, 0, `Expected permissive lockfile to pass: ${cli.stderr}`);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

// 4. Disallowed SPDX or missing license in package-lock.json fails (exit 1)
{
  const tmpDir = createPassingFixtureRepo();
  try {
    writeFile(
      tmpDir,
      "package-lock.json",
      JSON.stringify(
        {
          name: "fixture",
          lockfileVersion: 3,
          packages: {
            "": { name: "fixture", license: "MIT" },
            "node_modules/copyleft-pkg": { version: "1.0.0", license: "GPL-3.0-only" },
            "node_modules/unlicensed-pkg": { version: "1.0.0" },
          },
        },
        null,
        2
      )
    );
    const result = validateLicensePolicy(tmpDir);
    assert.ok(
      result.errors.some((e) => e.includes("copyleft-pkg") && e.includes("GPL-3.0-only")),
      `Expected GPL error, got: ${result.errors.join("; ")}`
    );
    assert.ok(
      result.errors.some((e) => e.includes("unlicensed-pkg") && e.includes("missing license")),
      `Expected missing license error, got: ${result.errors.join("; ")}`
    );
    const cli = runCli(tmpDir);
    assert.strictEqual(cli.status, 1, "Expected disallowed package-lock.json to exit 1");
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

// 5. Speech model missing model_weights_license or using non-commercial weights fails (exit 1)
{
  const tmpDir = createPassingFixtureRepo();
  try {
    writeFile(tmpDir, "assets/models/vosk-small.tar.gz", "fake-model");
    writeFile(
      tmpDir,
      "assets/ATTRIBUTION.json",
      JSON.stringify(
        {
          schema_version: 1,
          assets: [
            {
              path: "assets/audio/sfx/bop.wav",
              title: "Soft Bop",
              author: "kentch2013",
              source_url: "original",
              license: "Original",
              license_url: "LICENSE",
              creation_method: "procedural_pcm_synthesis",
              commercial_terms_verified: true,
            },
            {
              path: "assets/models/vosk-small.tar.gz",
              asset_type: "speech_model",
              title: "Vosk EN-US Small",
              author: "Alpha Cephei",
              source_url: "https://alphacephei.com/vosk/models",
              license: "Apache-2.0",
              license_url: "https://www.apache.org/licenses/LICENSE-2.0",
              engine_license: "Apache-2.0",
              creation_method: "third_party_permissive",
              commercial_terms_verified: true,
            },
          ],
        },
        null,
        2
      )
    );
    const result = validateLicensePolicy(tmpDir);
    assert.ok(
      result.errors.some((e) => e.includes("model_weights_license")),
      `Expected missing model_weights_license error, got: ${result.errors.join("; ")}`
    );
    const cli = runCli(tmpDir);
    assert.strictEqual(cli.status, 1, "Expected missing model_weights_license to exit 1");

    // Now set model_weights_license to disallowed CC-BY-NC-4.0 -> still exit 1
    const attr = JSON.parse(fs.readFileSync(path.join(tmpDir, "assets/ATTRIBUTION.json"), "utf8"));
    attr.assets[1].model_weights_license = "CC-BY-NC-4.0";
    writeFile(tmpDir, "assets/ATTRIBUTION.json", JSON.stringify(attr, null, 2));
    const ncResult = validateLicensePolicy(tmpDir);
    assert.ok(
      ncResult.errors.some((e) => e.includes("model_weights_license") && e.includes("CC-BY-NC-4.0")),
      `Expected disallowed model_weights_license error, got: ${ncResult.errors.join("; ")}`
    );

    // Now set model_weights_license to Apache-2.0 -> exit 0
    attr.assets[1].model_weights_license = "Apache-2.0";
    writeFile(tmpDir, "assets/ATTRIBUTION.json", JSON.stringify(attr, null, 2));
    const passCli = runCli(tmpDir);
    assert.strictEqual(passCli.status, 0, `Expected valid dual-licensed model to pass: ${passCli.stderr}`);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

// 6. Undeclared asset file under assets/ fails (exit 1)
{
  const tmpDir = createPassingFixtureRepo();
  try {
    writeFile(tmpDir, "assets/visuals/undeclared.svg", "<svg></svg>");
    const result = validateLicensePolicy(tmpDir);
    assert.ok(
      result.errors.some((e) => e.includes("assets/visuals/undeclared.svg")),
      `Expected undeclared asset error, got: ${result.errors.join("; ")}`
    );
    const cli = runCli(tmpDir);
    assert.strictEqual(cli.status, 1, "Expected undeclared asset file to exit 1");
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

// 7. Unverified offline_ai_assisted asset fails (exit 1)
{
  const tmpDir = createPassingFixtureRepo();
  try {
    writeFile(
      tmpDir,
      "assets/ATTRIBUTION.json",
      JSON.stringify(
        {
          schema_version: 1,
          assets: [
            {
              path: "assets/audio/sfx/bop.wav",
              title: "AI Bop",
              author: "kentch2013",
              source_url: "original",
              license: "Original",
              license_url: "LICENSE",
              creation_method: "offline_ai_assisted",
              commercial_terms_verified: false,
            },
          ],
        },
        null,
        2
      )
    );
    const result = validateLicensePolicy(tmpDir);
    assert.ok(
      result.errors.some((e) => e.includes("commercial_terms_verified")),
      `Expected commercial_terms_verified error for offline_ai_assisted, got: ${result.errors.join("; ")}`
    );
    const cli = runCli(tmpDir);
    assert.strictEqual(cli.status, 1, "Expected unverified offline_ai_assisted asset to exit 1");
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

// 8. Hardcoded external runtime URL or missing strict CSP in web-poc/ fails (exit 1)
{
  const tmpDir = createPassingFixtureRepo();
  try {
    writeFile(tmpDir, "web-poc/app.js", `fetch("https://analytics.example.com/ping");\n`);
    writeFile(
      tmpDir,
      "web-poc/index.html",
      `<!doctype html><head><meta http-equiv="Content-Security-Policy" content="default-src *;" /></head><body></body>`
    );
    const result = validateLicensePolicy(tmpDir);
    assert.ok(
      result.errors.some((e) => e.includes("web-poc/app.js") && e.includes("https://analytics.example.com/ping")),
      `Expected external runtime URL error, got: ${result.errors.join("; ")}`
    );
    assert.ok(
      result.errors.some((e) => e.includes("web-poc/index.html") && e.includes("default-src 'self'")),
      `Expected strict CSP error, got: ${result.errors.join("; ")}`
    );
    const cli = runCli(tmpDir);
    assert.strictEqual(cli.status, 1, "Expected external runtime URL / weak CSP to exit 1");
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

console.log(
  "LICENSE POLICY TESTS PASSED | SPDX lockfile allowlist, dual speech-model licensing, asset provenance, offline_ai_assisted verification, and web-poc offline/CSP gates verified."
);
