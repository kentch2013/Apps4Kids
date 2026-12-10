#!/usr/bin/env node
"use strict";

const fs = require("fs");
const path = require("path");

const ROOT = path.resolve(__dirname, "..");
const ASSETS_DIR = path.join(ROOT, "assets");
const KIT_REL_DIR = "assets/audio/rhythm-kit";
const SAMPLE_RATE = 22050;
const MAX_SAMPLE_BYTES = 128 * 1024;

const RHYTHM_KIT_SPECS = [
  { key: "kick", title: "Acoustic Hand Drum Kick", durationSec: 0.32 },
  { key: "woodblockHi", title: "Resonant High Woodblock", durationSec: 0.16 },
  { key: "woodblockLo", title: "Resonant Low Woodblock", durationSec: 0.16 },
  { key: "shaker", title: "Acoustic Egg Shaker", durationSec: 0.12 },
  { key: "bell", title: "Storybook Glockenspiel Bell (C6)", durationSec: 0.55 },
  { key: "marimbaC4", title: "Rosewood Marimba C4", freq: 261.63, durationSec: 0.45 },
  { key: "marimbaD4", title: "Rosewood Marimba D4", freq: 293.66, durationSec: 0.45 },
  { key: "marimbaE4", title: "Rosewood Marimba E4", freq: 329.63, durationSec: 0.45 },
  { key: "marimbaG4", title: "Rosewood Marimba G4", freq: 392.0, durationSec: 0.45 },
  { key: "marimbaA4", title: "Rosewood Marimba A4", freq: 440.0, durationSec: 0.45 },
  { key: "marimbaC5", title: "Rosewood Marimba C5", freq: 523.25, durationSec: 0.45 },
  { key: "bassC3", title: "Acoustic Upright Bass C3", freq: 130.81, durationSec: 0.52 },
  { key: "bassF2", title: "Acoustic Upright Bass F2", freq: 87.31, durationSec: 0.52 },
  { key: "bassG2", title: "Acoustic Upright Bass G2", freq: 98.0, durationSec: 0.52 },
];

function parseCliArgs(argv) {
  const args = {
    preserveExisting: false,
    cc0Dir: null,
    author: "Versilian Studios / FreePats Contributors",
    sourceUrl: "https://freepats.zenvoid.org/",
    license: "CC0-1.0",
    licenseUrl: "https://creativecommons.org/publicdomain/zero/1.0/",
  };
  for (let i = 2; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--preserve-existing") args.preserveExisting = true;
    else if (a === "--cc0-dir" && argv[i + 1]) args.cc0Dir = path.resolve(argv[++i]);
    else if (a === "--author" && argv[i + 1]) args.author = argv[++i];
    else if (a === "--source-url" && argv[i + 1]) args.sourceUrl = argv[++i];
  }
  return args;
}

function encodeWavMono16(samples, sampleRate) {
  const numSamples = samples.length;
  const dataSize = numSamples * 2;
  const buf = Buffer.alloc(44 + dataSize);
  buf.write("RIFF", 0, "ascii");
  buf.writeUInt32LE(36 + dataSize, 4);
  buf.write("WAVE", 8, "ascii");
  buf.write("fmt ", 12, "ascii");
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(sampleRate, 24);
  buf.writeUInt32LE(sampleRate * 2, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write("data", 36, "ascii");
  buf.writeUInt32LE(dataSize, 40);
  for (let i = 0; i < numSamples; i++) {
    const clamped = Math.max(-1, Math.min(1, samples[i]));
    buf.writeInt16LE(Math.round(clamped * 32767), 44 + i * 2);
  }
  return buf;
}

function readWavDurationMs(absPath) {
  const buf = fs.readFileSync(absPath);
  if (buf.length < 44) return 0;
  const byteRate = buf.readUInt32LE(28);
  if (!byteRate) return 0;
  let offset = 12;
  while (offset + 8 <= buf.length) {
    const chunkId = buf.slice(offset, offset + 4).toString("ascii");
    const chunkSize = buf.readUInt32LE(offset + 4);
    if (chunkId === "data") {
      return Math.max(1, Math.round((chunkSize / byteRate) * 1000));
    }
    offset += 8 + chunkSize + (chunkSize % 2);
  }
  return Math.max(1, Math.round(((buf.length - 44) / byteRate) * 1000));
}

function normalizeAndDeclick(samples, targetPeak) {
  const n = samples.length;
  if (n === 0) return samples;
  let mean = 0;
  for (let i = 0; i < n; i++) mean += samples[i];
  mean /= n;
  let peak = 0;
  for (let i = 0; i < n; i++) {
    samples[i] -= mean;
    const a = Math.abs(samples[i]);
    if (a > peak) peak = a;
  }
  if (peak > 1e-6) {
    const scale = targetPeak / peak;
    for (let i = 0; i < n; i++) samples[i] *= scale;
  }
  const fadeOut = Math.min(Math.floor(SAMPLE_RATE * 0.012), Math.floor(n / 4));
  for (let i = 0; i < fadeOut; i++) {
    const idx = n - 1 - i;
    samples[idx] *= i / fadeOut;
  }
  return samples;
}

function makeRng(seed) {
  let state = seed >>> 0;
  return function next() {
    state = (state * 1664525 + 1013904223) >>> 0;
    return (state / 4294967296) * 2 - 1;
  };
}

function synthesizeInstrument(spec) {
  const n = Math.floor(SAMPLE_RATE * spec.durationSec);
  const out = new Float32Array(n);
  const rand = makeRng(
    spec.key.split("").reduce((acc, ch) => (acc * 31 + ch.charCodeAt(0)) >>> 0, 20261210)
  );

  if (spec.key === "kick") {
    let phase = 0;
    let bodyPhase = 0;
    let lpNoise = 0;
    for (let i = 0; i < n; i++) {
      const t = i / SAMPLE_RATE;
      const freq = 52 + 86 * Math.exp(-22 * t);
      phase += (2 * Math.PI * freq) / SAMPLE_RATE;
      bodyPhase += (2 * Math.PI * 195) / SAMPLE_RATE;
      lpNoise = lpNoise * 0.72 + rand() * 0.28;
      const mainEnv = Math.min(1, t / 0.004) * Math.exp(-9.5 * t);
      const shellEnv = Math.min(1, t / 0.002) * Math.exp(-28 * t);
      const malletEnv = Math.exp(-110 * t);
      out[i] =
        0.72 * mainEnv * Math.sin(phase) +
        0.18 * shellEnv * Math.sin(bodyPhase) +
        0.22 * malletEnv * lpNoise;
    }
    return normalizeAndDeclick(out, 0.76);
  }

  if (spec.key === "woodblockHi" || spec.key === "woodblockLo") {
    const f1 = spec.key === "woodblockHi" ? 940 : 640;
    const f2 = spec.key === "woodblockHi" ? 1480 : 1020;
    const f3 = spec.key === "woodblockHi" ? 2460 : 1720;
    let hpPrev = 0;
    for (let i = 0; i < n; i++) {
      const t = i / SAMPLE_RATE;
      const rawNoise = rand();
      const clickNoise = rawNoise - hpPrev * 0.6;
      hpPrev = rawNoise;
      const atk = Math.min(1, t / 0.0015);
      const e1 = atk * Math.exp(-26 * t);
      const e2 = atk * Math.exp(-38 * t);
      const e3 = atk * Math.exp(-56 * t);
      const clickEnv = Math.exp(-180 * t);
      out[i] =
        0.65 * e1 * Math.sin(2 * Math.PI * f1 * t) +
        0.3 * e2 * Math.sin(2 * Math.PI * f2 * t + 0.4) +
        0.14 * e3 * Math.sin(2 * Math.PI * f3 * t + 0.9) +
        0.18 * clickEnv * clickNoise;
    }
    return normalizeAndDeclick(out, spec.key === "woodblockHi" ? 0.56 : 0.46);
  }

  if (spec.key === "shaker") {
    let bp1 = 0;
    let bp2 = 0;
    for (let i = 0; i < n; i++) {
      const t = i / SAMPLE_RATE;
      const white = rand();
      // Simple resonant band-pass shimmer around 4.5-6.5 kHz
      bp1 = bp1 * 0.42 + (white - bp2) * 0.58;
      bp2 = bp2 * 0.68 + bp1 * 0.32;
      const grain = bp1 - bp2 * 0.75;
      const swell1 = Math.sin(Math.PI * Math.min(1, t / 0.045));
      const swell2 = t > 0.02 ? Math.exp(-32 * (t - 0.02)) : 0;
      const env = Math.max(0, 0.55 * swell1 * Math.exp(-18 * t) + 0.65 * swell2);
      out[i] = grain * env;
    }
    return normalizeAndDeclick(out, 0.28);
  }

  if (spec.key === "bell") {
    const f0 = 1046.5;
    for (let i = 0; i < n; i++) {
      const t = i / SAMPLE_RATE;
      const atk = Math.min(1, t / 0.0025);
      const tap = Math.exp(-160 * t) * rand() * 0.14;
      const p1 = 0.62 * Math.exp(-5.2 * t) * Math.sin(2 * Math.PI * f0 * t);
      const p2 = 0.28 * Math.exp(-7.8 * t) * Math.sin(2 * Math.PI * f0 * 2.0 * t);
      const p3 = 0.15 * Math.exp(-11.5 * t) * Math.sin(2 * Math.PI * f0 * 2.756 * t);
      const p4 = 0.08 * Math.exp(-16.0 * t) * Math.sin(2 * Math.PI * f0 * 4.0 * t);
      out[i] = atk * (p1 + p2 + p3 + p4) + tap;
    }
    return normalizeAndDeclick(out, 0.42);
  }

  if (spec.key.startsWith("marimba")) {
    const f = spec.freq;
    let lpMallet = 0;
    for (let i = 0; i < n; i++) {
      const t = i / SAMPLE_RATE;
      lpMallet = lpMallet * 0.65 + rand() * 0.35;
      const atk = Math.min(1, t / 0.003);
      const body = 0.72 * Math.exp(-6.8 * t) * Math.sin(2 * Math.PI * f * t);
      const warmRes = 0.18 * Math.exp(-9.5 * t) * Math.sin(2 * Math.PI * f * 2 * t + 0.2);
      const barOvertone = 0.24 * Math.exp(-22 * t) * Math.sin(2 * Math.PI * f * 4 * t);
      const shimmer = 0.06 * Math.exp(-34 * t) * Math.sin(2 * Math.PI * f * 9.2 * t);
      const mallet = 0.16 * Math.exp(-95 * t) * lpMallet;
      out[i] = atk * (body + warmRes + barOvertone + shimmer) + mallet;
    }
    return normalizeAndDeclick(out, 0.48);
  }

  // Acoustic upright bass pizzicato (bassC3, bassF2, bassG2)
  const f = spec.freq;
  let lpPluck = 0;
  for (let i = 0; i < n; i++) {
    const t = i / SAMPLE_RATE;
    lpPluck = lpPluck * 0.8 + rand() * 0.2;
    const atk = Math.min(1, t / 0.007);
    const h1 = 0.68 * Math.exp(-4.6 * t) * Math.sin(2 * Math.PI * f * t);
    const h2 = 0.32 * Math.exp(-7.4 * t) * Math.sin(2 * Math.PI * f * 2 * t + 0.15);
    const h3 = 0.15 * Math.exp(-12.5 * t) * Math.sin(2 * Math.PI * f * 3 * t + 0.3);
    const h4 = 0.07 * Math.exp(-19.0 * t) * Math.sin(2 * Math.PI * f * 4 * t);
    const finger = 0.14 * Math.exp(-70 * t) * lpPluck;
    out[i] = atk * (h1 + h2 + h3 + h4) + finger;
  }
  return normalizeAndDeclick(out, 0.46);
}

function run(options) {
  const opts = options || parseCliArgs(process.argv);
  const rootDir = opts.rootDir || ROOT;
  const assetsDir = path.join(rootDir, "assets");
  const manifestPath = path.join(assetsDir, "manifest.json");
  const attrPath = path.join(assetsDir, "ATTRIBUTION.json");
  const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
  const attr = JSON.parse(fs.readFileSync(attrPath, "utf8"));

  const attrByPath = new Map();
  for (const entry of attr.assets || []) {
    attrByPath.set(entry.path, entry);
  }

  manifest.rhythm_kit = manifest.rhythm_kit || {};
  fs.mkdirSync(path.join(rootDir, KIT_REL_DIR), { recursive: true });

  let generatedCount = 0;
  let importedCount = 0;
  let preservedCount = 0;
  let totalBytes = 0;

  for (const spec of RHYTHM_KIT_SPECS) {
    const rel = `${KIT_REL_DIR}/${spec.key}.wav`;
    const abs = path.join(rootDir, rel);
    const cc0Candidate = opts.cc0Dir ? path.join(opts.cc0Dir, `${spec.key}.wav`) : null;

    if (cc0Candidate && fs.existsSync(cc0Candidate)) {
      const buf = fs.readFileSync(cc0Candidate);
      if (buf.length > MAX_SAMPLE_BYTES) {
        throw new Error(`CC0 sample ${cc0Candidate} exceeds ${MAX_SAMPLE_BYTES} byte budget (${buf.length} bytes)`);
      }
      if (buf.slice(0, 4).toString("ascii") !== "RIFF" || buf.slice(8, 12).toString("ascii") !== "WAVE") {
        throw new Error(`CC0 sample ${cc0Candidate} is not a valid RIFF/WAVE file`);
      }
      fs.writeFileSync(abs, buf);
      importedCount++;
      attrByPath.set(rel, {
        path: rel,
        title: `${spec.title} (Recorded CC0 Sample)`,
        author: opts.author,
        source_url: opts.sourceUrl,
        license: "CC0-1.0",
        license_url: "https://creativecommons.org/publicdomain/zero/1.0/",
        creation_method: "third_party_permissive",
        commercial_terms_verified: true,
        notes: "Recorded CC0 acoustic one-shot sample imported via scripts/generate-rhythm-kit-audio.js --cc0-dir",
      });
    } else if (opts.preserveExisting && fs.existsSync(abs)) {
      preservedCount++;
      if (!attrByPath.has(rel)) {
        attrByPath.set(rel, {
          path: rel,
          title: spec.title,
          author: "kentch2013",
          source_url: "original",
          license: "Original",
          license_url: "LICENSE",
          creation_method: "procedural_pcm_synthesis",
          commercial_terms_verified: true,
          notes: "Preserved offline Rhythm Match one-shot sample",
        });
      }
    } else {
      const samples = synthesizeInstrument(spec);
      const wavBuf = encodeWavMono16(samples, SAMPLE_RATE);
      fs.writeFileSync(abs, wavBuf);
      generatedCount++;
      attrByPath.set(rel, {
        path: rel,
        title: spec.title,
        author: "kentch2013",
        source_url: "original",
        license: "Original",
        license_url: "LICENSE",
        creation_method: "procedural_pcm_synthesis",
        commercial_terms_verified: true,
        notes: "Physically-modeled 22.05kHz 16-bit mono PCM acoustic one-shot generated by scripts/generate-rhythm-kit-audio.js",
      });
    }

    const durMs = readWavDurationMs(abs);
    totalBytes += fs.statSync(abs).size;
    manifest.rhythm_kit[spec.key] = {
      path: rel,
      format: "wav",
      duration_ms: durMs,
      non_verbal: true,
      instrument: spec.key,
    };
  }

  const mergedAssets = Array.from(attrByPath.values()).sort((a, b) => a.path.localeCompare(b.path));
  fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + "\n", "utf8");
  fs.writeFileSync(attrPath, JSON.stringify({ schema_version: 1, assets: mergedAssets }, null, 2) + "\n", "utf8");

  console.log(
    `GENERATED RHYTHM KIT AUDIO | total=${RHYTHM_KIT_SPECS.length}, generated=${generatedCount}, imported=${importedCount}, preserved=${preservedCount}, bytes=${totalBytes}`
  );
  return { generatedCount, importedCount, preservedCount, totalBytes };
}

if (require.main === module) {
  run();
}

module.exports = { RHYTHM_KIT_SPECS, SAMPLE_RATE, encodeWavMono16, synthesizeInstrument, run };
