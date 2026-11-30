#!/usr/bin/env node
"use strict";

const fs = require("fs");
const path = require("path");

const DEFAULT_ROOT = path.resolve(__dirname, "..");

const ALLOWED_DEPENDENCY_LICENSES = new Set([
  "MIT",
  "Apache-2.0",
  "BSD-2-Clause",
  "BSD-3-Clause",
  "ISC",
  "CC0-1.0",
  "0BSD",
  "Unlicense",
  "Zlib",
]);

const ALLOWED_ASSET_LICENSES = new Set([
  ...ALLOWED_DEPENDENCY_LICENSES,
  "Original",
  "CC-BY-4.0",
]);

const ALLOWED_CREATION_METHODS = new Set([
  "original_human",
  "third_party_permissive",
  "offline_ai_assisted",
  "procedural_pcm_synthesis",
  "procedural_svg_generator",
  "procedural_tone_fallback",
  "offline_sapi_tts_poc_placeholder",
]);

const DISALLOWED_LICENSE_PATTERN = /(?:^|[^A-Za-z])(GPL|AGPL|LGPL|CC-BY-SA|CC-BY-NC|CC-BY-ND|NC|ND)(?:[^A-Za-z]|$)/i;
const MODEL_PATH_PATTERN = /(?:^|\/)(?:models?|vosk|sherpa|stt|vad|onnx)(?:\/|$)|\.(?:onnx|tflite|bin|tar\.gz|zip)$/i;

function toPosix(relPath) {
  return relPath.split(path.sep).join("/");
}

function stripOuterParens(expr) {
  let s = expr.trim();
  while (s.startsWith("(") && s.endsWith(")")) {
    let depth = 0;
    let wrapsWhole = true;
    for (let i = 0; i < s.length; i++) {
      if (s[i] === "(") depth++;
      else if (s[i] === ")") depth--;
      if (depth === 0 && i < s.length - 1) {
        wrapsWhole = false;
        break;
      }
    }
    if (!wrapsWhole) break;
    s = s.slice(1, -1).trim();
  }
  return s;
}

function splitTopLevelOperator(expr, op) {
  const parts = [];
  let depth = 0;
  let lastIdx = 0;
  const token = ` ${op} `;
  for (let i = 0; i < expr.length; i++) {
    if (expr[i] === "(") depth++;
    else if (expr[i] === ")") depth--;
    else if (depth === 0 && expr.slice(i, i + token.length).toUpperCase() === token) {
      parts.push(expr.slice(lastIdx, i).trim());
      i += token.length - 1;
      lastIdx = i + 1;
    }
  }
  if (parts.length > 0) {
    parts.push(expr.slice(lastIdx).trim());
    return parts;
  }
  return null;
}

function isAllowedSpdxExpression(rawExpr, allowSet = ALLOWED_DEPENDENCY_LICENSES) {
  if (typeof rawExpr !== "string") return false;
  const expr = stripOuterParens(rawExpr);
  if (!expr) return false;

  const orParts = splitTopLevelOperator(expr, "OR");
  if (orParts) {
    return orParts.some((part) => isAllowedSpdxExpression(part, allowSet));
  }
  const andParts = splitTopLevelOperator(expr, "AND");
  if (andParts) {
    return andParts.every((part) => isAllowedSpdxExpression(part, allowSet));
  }

  if (DISALLOWED_LICENSE_PATTERN.test(expr)) {
    return false;
  }
  return allowSet.has(expr);
}

function collectFilesRecursive(dirAbs, baseRoot, outList, skipDirNames = new Set()) {
  if (!fs.existsSync(dirAbs)) return;
  for (const entry of fs.readdirSync(dirAbs, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (skipDirNames.has(entry.name)) continue;
      collectFilesRecursive(path.join(dirAbs, entry.name), baseRoot, outList, skipDirNames);
    } else if (entry.isFile()) {
      outList.push(toPosix(path.relative(baseRoot, path.join(dirAbs, entry.name))));
    }
  }
}

function validatePackageLock(rootDir, errors) {
  const lockPath = path.join(rootDir, "package-lock.json");
  if (!fs.existsSync(lockPath)) {
    return { checkedPackages: 0, present: false };
  }

  let lockData;
  try {
    lockData = JSON.parse(fs.readFileSync(lockPath, "utf8"));
  } catch (err) {
    errors.push(`package-lock.json is not valid JSON: ${err.message}`);
    return { checkedPackages: 0, present: true };
  }

  let checkedPackages = 0;
  if (lockData && lockData.packages && typeof lockData.packages === "object") {
    for (const [pkgPath, pkgMeta] of Object.entries(lockData.packages)) {
      if (pkgPath === "") continue; // root package
      if (!pkgMeta || typeof pkgMeta !== "object") continue;
      checkedPackages++;
      const lic = pkgMeta.license;
      if (typeof lic !== "string" || lic.trim() === "") {
        errors.push(`package-lock.json[${pkgPath}]: missing license field`);
      } else if (!isAllowedSpdxExpression(lic, ALLOWED_DEPENDENCY_LICENSES)) {
        errors.push(`package-lock.json[${pkgPath}]: disallowed or non-allowlisted SPDX license "${lic}"`);
      }
    }
  }
  return { checkedPackages, present: true };
}

function validateAssetsAttribution(rootDir, errors) {
  const assetsDir = path.join(rootDir, "assets");
  if (!fs.existsSync(assetsDir)) {
    return { checkedAssets: 0, present: false };
  }

  const diskFiles = [];
  collectFilesRecursive(assetsDir, rootDir, diskFiles);
  const trackedDiskAssets = new Set(
    diskFiles.filter((rel) => rel !== "assets/ATTRIBUTION.json" && rel !== "assets/manifest.json")
  );

  const attrPath = path.join(assetsDir, "ATTRIBUTION.json");
  if (!fs.existsSync(attrPath)) {
    errors.push("assets/ exists but required assets/ATTRIBUTION.json is missing.");
    return { checkedAssets: 0, present: true };
  }

  let attrData;
  try {
    attrData = JSON.parse(fs.readFileSync(attrPath, "utf8"));
  } catch (err) {
    errors.push(`assets/ATTRIBUTION.json is not valid JSON: ${err.message}`);
    return { checkedAssets: 0, present: true };
  }

  if (!attrData || typeof attrData !== "object" || attrData.schema_version !== 1 || !Array.isArray(attrData.assets)) {
    errors.push("assets/ATTRIBUTION.json must be an object with schema_version === 1 and an assets array.");
    return { checkedAssets: 0, present: true };
  }

  const seenPaths = new Set();
  for (let i = 0; i < attrData.assets.length; i++) {
    const entry = attrData.assets[i];
    const ctx = `assets/ATTRIBUTION.json[${i}]`;
    if (!entry || typeof entry !== "object") {
      errors.push(`${ctx}: entry must be an object`);
      continue;
    }

    const normPath = typeof entry.path === "string" ? toPosix(entry.path) : "";
    if (!normPath || !normPath.startsWith("assets/")) {
      errors.push(`${ctx}: path must be a non-empty string starting with "assets/"`);
    } else {
      seenPaths.add(normPath);
    }

    if (typeof entry.license !== "string" || !isAllowedSpdxExpression(entry.license, ALLOWED_ASSET_LICENSES)) {
      errors.push(`${ctx} (${normPath || "unknown"}): disallowed or missing license "${entry.license}"`);
    }

    if (entry.creation_method !== undefined) {
      if (typeof entry.creation_method !== "string" || !ALLOWED_CREATION_METHODS.has(entry.creation_method)) {
        errors.push(`${ctx} (${normPath}): invalid creation_method "${entry.creation_method}"`);
      }
      if (typeof entry.commercial_terms_verified !== "boolean") {
        errors.push(`${ctx} (${normPath}): commercial_terms_verified must be a boolean`);
      } else if (entry.creation_method === "offline_ai_assisted" && entry.commercial_terms_verified !== true) {
        errors.push(`${ctx} (${normPath}): offline_ai_assisted assets require commercial_terms_verified === true`);
      }
    }

    const isModelEntry =
      entry.asset_type === "speech_model" ||
      entry.asset_type === "model" ||
      MODEL_PATH_PATTERN.test(normPath);

    if (isModelEntry) {
      if (
        typeof entry.engine_license !== "string" ||
        !isAllowedSpdxExpression(entry.engine_license, ALLOWED_DEPENDENCY_LICENSES)
      ) {
        errors.push(
          `${ctx} (${normPath}): speech/ML model entry requires permissive engine_license (got "${entry.engine_license}")`
        );
      }
      if (
        typeof entry.model_weights_license !== "string" ||
        !isAllowedSpdxExpression(entry.model_weights_license, ALLOWED_ASSET_LICENSES)
      ) {
        errors.push(
          `${ctx} (${normPath}): speech/ML model entry requires permissive model_weights_license (got "${entry.model_weights_license}")`
        );
      }
      if (
        typeof entry.source_url !== "string" ||
        entry.source_url.trim() === "" ||
        /^(?:unknown|tbd)$/i.test(entry.source_url.trim())
      ) {
        errors.push(`${ctx} (${normPath}): speech/ML model entry requires a canonical source_url`);
      }
    }
  }

  for (const diskPath of trackedDiskAssets) {
    if (!seenPaths.has(diskPath)) {
      errors.push(`Undeclared asset file on disk missing from assets/ATTRIBUTION.json: ${diskPath}`);
    }
  }

  return { checkedAssets: attrData.assets.length, present: true };
}

function validateConsumerOfflineRuntime(rootDir, errors) {
  const webPocDir = path.join(rootDir, "web-poc");
  if (!fs.existsSync(webPocDir)) {
    return { checkedWebFiles: 0 };
  }

  const webFiles = [];
  collectFilesRecursive(webPocDir, rootDir, webFiles, new Set(["vendor"]));
  const scannableExts = new Set([".html", ".js", ".css"]);
  let checkedWebFiles = 0;

  for (const rel of webFiles) {
    const ext = path.extname(rel).toLowerCase();
    if (!scannableExts.has(ext)) continue;
    checkedWebFiles++;
    const content = fs.readFileSync(path.join(rootDir, rel), "utf8");
    const sanitized = content
      .replace(/xmlns="http:\/\/www\.w3\.org\/2000\/svg"/g, "")
      .replace(/xmlns:xlink="http:\/\/www\.w3\.org\/1999\/xlink"/g, "");
    const urlMatch = sanitized.match(/https?:\/\/[^\s"'`<>]+/i);
    if (urlMatch) {
      errors.push(`${rel}: disallowed hardcoded external runtime URL "${urlMatch[0]}"`);
    }
  }

  for (const htmlRel of ["web-poc/index.html", "web-poc/spike-voice/index.html"]) {
    const full = path.join(rootDir, htmlRel);
    if (!fs.existsSync(full)) continue;
    const html = fs.readFileSync(full, "utf8");
    if (!html.includes("default-src 'self'") || !html.includes("connect-src 'self'")) {
      errors.push(`${htmlRel}: strict CSP must enforce default-src 'self' and connect-src 'self'`);
    }
  }

  return { checkedWebFiles };
}

function validateLicensePolicy(rootDir = DEFAULT_ROOT) {
  const errors = [];

  function checkFileExists(relPath) {
    const fullPath = path.join(rootDir, relPath);
    if (!fs.existsSync(fullPath)) {
      errors.push(`Missing required file: ${relPath}`);
      return null;
    }
    return fs.readFileSync(fullPath, "utf8");
  }

  // 1. Confirm Issue #1 curriculum baseline is present on main
  checkFileExists("preschool-curriculum/schema.json");
  checkFileExists("scripts/validate-curriculum.js");

  // 2. Verify root MIT LICENSE
  const licenseText = checkFileExists("LICENSE");
  if (licenseText !== null) {
    if (!licenseText.includes("MIT License")) {
      errors.push("LICENSE must declare 'MIT License'.");
    }
    if (!licenseText.includes("Permission is hereby granted, free of charge")) {
      errors.push("LICENSE must contain standard MIT License grant text.");
    }
  }

  // 3. Verify docs/ASSETS_LICENSE_POLICY.md
  const policyText = checkFileExists("docs/ASSETS_LICENSE_POLICY.md");
  if (policyText !== null) {
    const requiredTokens = [
      "MIT",
      "Apache-2.0",
      "BSD",
      "CC0",
      "GPL",
      "AGPL",
      "CC-BY-SA",
      "assets/ATTRIBUTION.json",
      "engine_license",
      "model_weights_license",
      "creation_method",
      "commercial_terms_verified",
      "Kids Category",
    ];
    for (const token of requiredTokens) {
      if (!policyText.includes(token)) {
        errors.push(`docs/ASSETS_LICENSE_POLICY.md missing required token: ${token}`);
      }
    }
    if (!/100%\s+offline/i.test(policyText)) {
      errors.push("docs/ASSETS_LICENSE_POLICY.md must document the 100% offline consumer runtime boundary.");
    }
    if (!/\bNC\b/.test(policyText) || !/\bND\b/.test(policyText)) {
      errors.push("docs/ASSETS_LICENSE_POLICY.md must explicitly disallow Creative Commons NC and ND terms.");
    }
  }

  // 4. Deterministic package-lock.json SPDX allowlist check (when present)
  const lockSummary = validatePackageLock(rootDir, errors);

  // 5. Deterministic assets/ + assets/ATTRIBUTION.json provenance & dual model-license check (when assets/ exists)
  const assetsSummary = validateAssetsAttribution(rootDir, errors);

  // 6. Static 100% offline & strict CSP check on consumer web-poc/ bundles
  const webSummary = validateConsumerOfflineRuntime(rootDir, errors);

  return {
    errors,
    summary: {
      lockfilePresent: lockSummary.present,
      checkedPackages: lockSummary.checkedPackages,
      assetsPresent: assetsSummary.present,
      checkedAssets: assetsSummary.checkedAssets,
      checkedWebFiles: webSummary.checkedWebFiles,
    },
  };
}

if (require.main === module) {
  const args = process.argv.slice(2);
  let targetRoot = DEFAULT_ROOT;
  const rootFlagIdx = args.indexOf("--root");
  if (rootFlagIdx !== -1 && args[rootFlagIdx + 1]) {
    targetRoot = path.resolve(args[rootFlagIdx + 1]);
  }

  const { errors, summary } = validateLicensePolicy(targetRoot);
  if (errors.length > 0) {
    console.error("LICENSE POLICY VALIDATION FAILED:");
    for (const err of errors) {
      console.error(` - ${err}`);
    }
    process.exit(1);
  }

  console.log(
    `LICENSE POLICY VALIDATION PASSED | Baseline curriculum, MIT LICENSE, docs/ASSETS_LICENSE_POLICY.md, lockfile (${summary.checkedPackages} pkgs), assets (${summary.checkedAssets} entries), and web-poc (${summary.checkedWebFiles} files) verified.`
  );
}

module.exports = {
  ALLOWED_DEPENDENCY_LICENSES,
  ALLOWED_ASSET_LICENSES,
  ALLOWED_CREATION_METHODS,
  isAllowedSpdxExpression,
  validateLicensePolicy,
};
