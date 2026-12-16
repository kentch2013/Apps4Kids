#!/usr/bin/env node
"use strict";

const fs = require("fs");
const path = require("path");

const ROOT = path.resolve(__dirname, "..");
const ASSETS_DIR = path.join(ROOT, "assets");
const SAMPLE_RATE = 16000;

const VEGGIE_SFX_SPECS = [
  {
    key: "veggie_launch",
    title: "Veggie Squad Autoshoot Launch Pop",
    description: "Short playful carrot/tomato toss pop when the Veggie Squad fires down a lane",
  },
  {
    key: "veggie_gate_pop",
    title: "Veggie Squad Math Gate Burst",
    description: "Bright upbeat two-note pop chime when a spoken math gate bursts open",
  },
  {
    key: "veggie_preview_shimmer",
    title: "Veggie Squad Preview Re-Path Shimmer",
    description: "Sparkling ascending three-note shimmer when the lookahead preview row re-paths",
  },
  {
    key: "veggie_life_fade",
    title: "Veggie Squad Timeout Life Fade",
    description: "Gentle descending soft-whoosh cue when a wave times out and the squad fades briefly",
  },
  {
    key: "veggie_victory",
    title: "Veggie Squad Boss Victory Fanfare",
    description: "Joyful five-note victory fanfare when the veggie barrage pops a Zombie Boss shield",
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

function synthesizeVeggieSfx(kind) {
  if (kind === "veggie_launch") {
    const dur = 0.085;
    const n = Math.floor(SAMPLE_RATE * dur);
    const out = new Float32Array(n);
    let phase = 0;
    for (let i = 0; i < n; i++) {
      const t = i / SAMPLE_RATE;
      const frac = t / dur;
      const freq = 340 + 360 * Math.pow(frac, 0.7);
      phase += (2 * Math.PI * freq) / SAMPLE_RATE;
      const env = Math.min(1, t / 0.005) * Math.exp(-26 * t);
      out[i] = 0.52 * env * Math.sin(phase);
    }
    return { samples: out, durationMs: Math.round(dur * 1000) };
  }

  if (kind === "veggie_gate_pop") {
    const notes = [587.33, 880.0];
    const noteDur = 0.1;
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
        const env = Math.min(1, t / 0.006) * Math.exp(-11 * t);
        out[start + j] +=
          0.45 * env * (Math.sin(2 * Math.PI * freq * t) + 0.25 * Math.sin(2 * Math.PI * freq * 2 * t));
      }
    }
    return { samples: out, durationMs: Math.round(totalDur * 1000) };
  }

  if (kind === "veggie_preview_shimmer") {
    const notes = [659.25, 783.99, 1046.5];
    const noteDur = 0.08;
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
        const env = Math.min(1, t / 0.008) * Math.exp(-12 * t);
        out[start + j] +=
          0.38 * env * (Math.sin(2 * Math.PI * freq * t) + 0.3 * Math.sin(2 * Math.PI * freq * 1.5 * t));
      }
    }
    return { samples: out, durationMs: Math.round(totalDur * 1000) };
  }

  if (kind === "veggie_life_fade") {
    const dur = 0.34;
    const n = Math.floor(SAMPLE_RATE * dur);
    const out = new Float32Array(n);
    let phase = 0;
    for (let i = 0; i < n; i++) {
      const t = i / SAMPLE_RATE;
      const frac = t / dur;
      const freq = 392 - 180 * frac;
      phase += (2 * Math.PI * freq) / SAMPLE_RATE;
      const env = Math.min(1, t / 0.015) * Math.exp(-6.5 * t);
      out[i] = 0.55 * env * Math.sin(phase);
    }
    return { samples: out, durationMs: Math.round(dur * 1000) };
  }

  // veggie_victory: joyful C5-E5-G5-C6-E6 fanfare
  const notes = [523.25, 659.25, 783.99, 1046.5, 1318.51];
  const noteDur = 0.11;
  const tailDur = 0.24;
  const totalDur = notes.length * noteDur + tailDur;
  const n = Math.floor(SAMPLE_RATE * totalDur);
  const out = new Float32Array(n);
  for (let idx = 0; idx < notes.length; idx++) {
    const start = Math.floor(idx * noteDur * SAMPLE_RATE);
    const len = Math.floor((noteDur + tailDur) * SAMPLE_RATE);
    const freq = notes[idx];
    for (let j = 0; j < len && start + j < n; j++) {
      const t = j / SAMPLE_RATE;
      const env = Math.min(1, t / 0.009) * Math.exp(-7 * t);
      out[start + j] +=
        0.36 * env * (Math.sin(2 * Math.PI * freq * t) + 0.2 * Math.sin(2 * Math.PI * freq * 2 * t));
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
  for (const spec of VEGGIE_SFX_SPECS) {
    const rel = `assets/audio/sfx/${spec.key}.wav`;
    const abs = path.join(ROOT, rel);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    const { samples, durationMs } = synthesizeVeggieSfx(spec.key);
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
      notes: "Procedural 16kHz 16-bit mono PCM Veggie Squad SFX generated by scripts/generate-veggie-squad-audio.js",
    });
  }

  const mergedAssets = Array.from(attrByPath.values()).sort((a, b) => a.path.localeCompare(b.path));
  fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + "\n", "utf8");
  fs.writeFileSync(attrPath, JSON.stringify({ schema_version: 1, assets: mergedAssets }, null, 2) + "\n", "utf8");

  console.log(`GENERATED VEGGIE SQUAD AUDIO | sfx=${VEGGIE_SFX_SPECS.length}`);
}

if (require.main === module) {
  run();
}

module.exports = { VEGGIE_SFX_SPECS, encodeWavMono16, synthesizeVeggieSfx, run };
