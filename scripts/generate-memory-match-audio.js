#!/usr/bin/env node
"use strict";

const fs = require("fs");
const path = require("path");

const ROOT = path.resolve(__dirname, "..");
const ASSETS_DIR = path.join(ROOT, "assets");
const SAMPLE_RATE = 16000;

const MEMORY_SFX_SPECS = [
  {
    key: "mem_col_lock",
    title: "Memory Column Lock-In Click",
    description: "Crisp wooden marimba tap confirming column letter highlight",
  },
  {
    key: "mem_row_lock",
    title: "Memory Row Lock-In Chime",
    description: "Warm ascending marimba tap confirming row number highlight",
  },
  {
    key: "mem_card_flip",
    title: "Memory Card 3D Flip Pop",
    description: "Playful rising whoosh-pop cue when a card flips face-up",
  },
  {
    key: "mem_pair_match",
    title: "Memory Pair Match Sparkle",
    description: "Bright major-fifth two-note cheer when two cards match",
  },
  {
    key: "mem_mismatch",
    title: "Memory Gentle Mismatch Boop",
    description: "Soft gentle descending boop when two flipped cards do not match",
  },
  {
    key: "mem_round_win",
    title: "Memory Round Celebration Fanfare",
    description: "Upbeat celebratory five-note fanfare when all pairs are matched",
  },
];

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

function synthesizeMemorySfx(kind) {
  if (kind === "mem_col_lock") {
    const dur = 0.12;
    const n = Math.floor(SAMPLE_RATE * dur);
    const out = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const t = i / SAMPLE_RATE;
      const env = Math.min(1, t / 0.005) * Math.exp(-26 * t);
      out[i] = 0.7 * env * (Math.sin(2 * Math.PI * 523.25 * t) + 0.25 * Math.sin(2 * Math.PI * 1046.5 * t));
    }
    return { samples: out, durationMs: Math.round(dur * 1000) };
  }

  if (kind === "mem_row_lock") {
    const dur = 0.14;
    const n = Math.floor(SAMPLE_RATE * dur);
    const out = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const t = i / SAMPLE_RATE;
      const env = Math.min(1, t / 0.006) * Math.exp(-22 * t);
      out[i] = 0.72 * env * (Math.sin(2 * Math.PI * 659.25 * t) + 0.25 * Math.sin(2 * Math.PI * 1318.5 * t));
    }
    return { samples: out, durationMs: Math.round(dur * 1000) };
  }

  if (kind === "mem_card_flip") {
    const dur = 0.18;
    const n = Math.floor(SAMPLE_RATE * dur);
    const out = new Float32Array(n);
    let phase = 0;
    for (let i = 0; i < n; i++) {
      const t = i / SAMPLE_RATE;
      const frac = t / dur;
      const freq = 320 + 420 * Math.pow(frac, 0.8);
      phase += (2 * Math.PI * freq) / SAMPLE_RATE;
      const env = Math.min(1, t / 0.01) * Math.sin(Math.PI * Math.min(1, frac));
      out[i] = 0.68 * env * Math.sin(phase);
    }
    return { samples: out, durationMs: Math.round(dur * 1000) };
  }

  if (kind === "mem_pair_match") {
    const notes = [587.33, 880.0];
    const noteDur = 0.14;
    const tailDur = 0.14;
    const totalDur = notes.length * noteDur + tailDur;
    const n = Math.floor(SAMPLE_RATE * totalDur);
    const out = new Float32Array(n);
    for (let idx = 0; idx < notes.length; idx++) {
      const start = Math.floor(idx * noteDur * SAMPLE_RATE);
      const len = Math.floor((noteDur + tailDur) * SAMPLE_RATE);
      const freq = notes[idx];
      for (let j = 0; j < len && start + j < n; j++) {
        const t = j / SAMPLE_RATE;
        const env = Math.min(1, t / 0.008) * Math.exp(-9 * t);
        out[start + j] += 0.45 * env * (Math.sin(2 * Math.PI * freq * t) + 0.25 * Math.sin(2 * Math.PI * freq * 2 * t));
      }
    }
    return { samples: out, durationMs: Math.round(totalDur * 1000) };
  }

  if (kind === "mem_mismatch") {
    const dur = 0.22;
    const n = Math.floor(SAMPLE_RATE * dur);
    const out = new Float32Array(n);
    let phase = 0;
    for (let i = 0; i < n; i++) {
      const t = i / SAMPLE_RATE;
      const frac = t / dur;
      const freq = 392 - 140 * frac;
      phase += (2 * Math.PI * freq) / SAMPLE_RATE;
      const env = Math.min(1, t / 0.012) * Math.exp(-10 * t);
      out[i] = 0.58 * env * Math.sin(phase);
    }
    return { samples: out, durationMs: Math.round(dur * 1000) };
  }

  // mem_round_win: joyful C5-E5-G5-A5-C6 fanfare
  const notes = [523.25, 659.25, 783.99, 880.0, 1046.5];
  const noteDur = 0.12;
  const tailDur = 0.22;
  const totalDur = notes.length * noteDur + tailDur;
  const n = Math.floor(SAMPLE_RATE * totalDur);
  const out = new Float32Array(n);
  for (let idx = 0; idx < notes.length; idx++) {
    const start = Math.floor(idx * noteDur * SAMPLE_RATE);
    const len = Math.floor((noteDur + tailDur) * SAMPLE_RATE);
    const freq = notes[idx];
    for (let j = 0; j < len && start + j < n; j++) {
      const t = j / SAMPLE_RATE;
      const env = Math.min(1, t / 0.01) * Math.exp(-7 * t);
      out[start + j] += 0.38 * env * (Math.sin(2 * Math.PI * freq * t) + 0.2 * Math.sin(2 * Math.PI * freq * 2 * t));
    }
  }
  return { samples: out, durationMs: Math.round(totalDur * 1000) };
}

function run() {
  const manifestPath = path.join(ASSETS_DIR, "manifest.json");
  const attrPath = path.join(ASSETS_DIR, "ATTRIBUTION.json");
  const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
  const attr = JSON.parse(fs.readFileSync(attrPath, "utf8"));

  const attrByPath = new Map();
  for (const entry of attr.assets || []) {
    attrByPath.set(entry.path, entry);
  }

  manifest.sfx = manifest.sfx || {};
  for (const spec of MEMORY_SFX_SPECS) {
    const rel = `assets/audio/sfx/${spec.key}.wav`;
    const abs = path.join(ROOT, rel);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    const { samples, durationMs } = synthesizeMemorySfx(spec.key);
    fs.writeFileSync(abs, encodeWavMono16(samples, SAMPLE_RATE));
    manifest.sfx[spec.key] = {
      path: rel,
      format: "wav",
      duration_ms: durationMs,
      non_verbal: true,
      description: spec.description,
    };
    attrByPath.set(rel, {
      path: rel,
      title: spec.title,
      author: "kentch2013",
      source_url: "original",
      license: "Original",
      license_url: "LICENSE",
      creation_method: "procedural_pcm_synthesis",
      commercial_terms_verified: true,
      notes: "Procedural 16kHz 16-bit mono PCM Memory Match SFX generated by scripts/generate-memory-match-audio.js",
    });
  }

  const mergedAssets = Array.from(attrByPath.values()).sort((a, b) => a.path.localeCompare(b.path));
  fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + "\n", "utf8");
  fs.writeFileSync(attrPath, JSON.stringify({ schema_version: 1, assets: mergedAssets }, null, 2) + "\n", "utf8");

  console.log(`GENERATED MEMORY MATCH AUDIO | sfx=${MEMORY_SFX_SPECS.length}`);
}

if (require.main === module) {
  run();
}

module.exports = { MEMORY_SFX_SPECS, synthesizeMemorySfx, run };
