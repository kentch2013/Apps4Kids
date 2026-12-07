#!/usr/bin/env node
"use strict";

const fs = require("fs");
const path = require("path");

const ROOT = path.resolve(__dirname, "..");
const ASSETS_DIR = path.join(ROOT, "assets");
const SAMPLE_RATE = 16000;

const BUBBLE_SFX_SPECS = [
  {
    key: "bubble_aim_tick",
    title: "Fact Bubbles Aim Step Tick",
    description: "Crisp short wooden marimba tick when stepping aim left or right",
  },
  {
    key: "bubble_edge_bump",
    title: "Fact Bubbles Outer Edge Bump",
    description: "Soft gentle low boop when aim hits the outer column boundary",
  },
  {
    key: "bubble_launch",
    title: "Fact Bubbles Launch Whoosh-Pop",
    description: "Playful rising whoosh-pop cue when firing a bubble up the hex grid",
  },
  {
    key: "bubble_pop_cheer",
    title: "Fact Bubbles Family Pop Cheer",
    description: "Bright major-sixth sparkle cheer when a fact family pops",
  },
  {
    key: "bubble_cascade_drop",
    title: "Fact Bubbles Cascade Drop Arpeggio",
    description: "Playful bubbly descending arpeggio when unanchored bubbles drop",
  },
  {
    key: "bubble_board_clear",
    title: "Fact Bubbles Board Clear Fanfare",
    description: "Upbeat five-note victory fanfare when the board is cleared",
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

function synthesizeBubbleSfx(kind) {
  if (kind === "bubble_aim_tick") {
    const dur = 0.09;
    const n = Math.floor(SAMPLE_RATE * dur);
    const out = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const t = i / SAMPLE_RATE;
      const env = Math.min(1, t / 0.004) * Math.exp(-32 * t);
      out[i] = 0.65 * env * (Math.sin(2 * Math.PI * 620 * t) + 0.25 * Math.sin(2 * Math.PI * 1240 * t));
    }
    return { samples: out, durationMs: Math.round(dur * 1000) };
  }

  if (kind === "bubble_edge_bump") {
    const dur = 0.16;
    const n = Math.floor(SAMPLE_RATE * dur);
    const out = new Float32Array(n);
    let phase = 0;
    for (let i = 0; i < n; i++) {
      const t = i / SAMPLE_RATE;
      const frac = t / dur;
      const freq = 260 - 95 * frac;
      phase += (2 * Math.PI * freq) / SAMPLE_RATE;
      const env = Math.min(1, t / 0.01) * Math.exp(-16 * t);
      out[i] = 0.6 * env * Math.sin(phase);
    }
    return { samples: out, durationMs: Math.round(dur * 1000) };
  }

  if (kind === "bubble_launch") {
    const dur = 0.17;
    const n = Math.floor(SAMPLE_RATE * dur);
    const out = new Float32Array(n);
    let phase = 0;
    for (let i = 0; i < n; i++) {
      const t = i / SAMPLE_RATE;
      const frac = t / dur;
      const freq = 280 + 480 * Math.pow(frac, 0.75);
      phase += (2 * Math.PI * freq) / SAMPLE_RATE;
      const env = Math.min(1, t / 0.008) * Math.sin(Math.PI * Math.min(1, frac));
      out[i] = 0.68 * env * Math.sin(phase);
    }
    return { samples: out, durationMs: Math.round(dur * 1000) };
  }

  if (kind === "bubble_pop_cheer") {
    const notes = [523.25, 880.0];
    const noteDur = 0.12;
    const tailDur = 0.15;
    const totalDur = notes.length * noteDur + tailDur;
    const n = Math.floor(SAMPLE_RATE * totalDur);
    const out = new Float32Array(n);
    for (let idx = 0; idx < notes.length; idx++) {
      const start = Math.floor(idx * noteDur * SAMPLE_RATE);
      const len = Math.floor((noteDur + tailDur) * SAMPLE_RATE);
      const freq = notes[idx];
      for (let j = 0; j < len && start + j < n; j++) {
        const t = j / SAMPLE_RATE;
        const env = Math.min(1, t / 0.007) * Math.exp(-10 * t);
        out[start + j] += 0.44 * env * (Math.sin(2 * Math.PI * freq * t) + 0.25 * Math.sin(2 * Math.PI * freq * 2 * t));
      }
    }
    return { samples: out, durationMs: Math.round(totalDur * 1000) };
  }

  if (kind === "bubble_cascade_drop") {
    const notes = [783.99, 659.25, 523.25];
    const noteDur = 0.09;
    const tailDur = 0.12;
    const totalDur = notes.length * noteDur + tailDur;
    const n = Math.floor(SAMPLE_RATE * totalDur);
    const out = new Float32Array(n);
    for (let idx = 0; idx < notes.length; idx++) {
      const start = Math.floor(idx * noteDur * SAMPLE_RATE);
      const len = Math.floor((noteDur + tailDur) * SAMPLE_RATE);
      const freq = notes[idx];
      for (let j = 0; j < len && start + j < n; j++) {
        const t = j / SAMPLE_RATE;
        const env = Math.min(1, t / 0.006) * Math.exp(-13 * t);
        out[start + j] += 0.42 * env * Math.sin(2 * Math.PI * freq * t);
      }
    }
    return { samples: out, durationMs: Math.round(totalDur * 1000) };
  }

  // bubble_board_clear: joyful C5-E5-G5-C6-E6 fanfare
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
      out[start + j] += 0.36 * env * (Math.sin(2 * Math.PI * freq * t) + 0.2 * Math.sin(2 * Math.PI * freq * 2 * t));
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
  for (const spec of BUBBLE_SFX_SPECS) {
    const rel = `assets/audio/sfx/${spec.key}.wav`;
    const abs = path.join(ROOT, rel);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    const { samples, durationMs } = synthesizeBubbleSfx(spec.key);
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
      notes: "Procedural 16kHz 16-bit mono PCM Fact Bubbles SFX generated by scripts/generate-fact-bubble-audio.js",
    });
  }

  const mergedAssets = Array.from(attrByPath.values()).sort((a, b) => a.path.localeCompare(b.path));
  fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + "\n", "utf8");
  fs.writeFileSync(attrPath, JSON.stringify({ schema_version: 1, assets: mergedAssets }, null, 2) + "\n", "utf8");

  console.log(`GENERATED FACT BUBBLE AUDIO | sfx=${BUBBLE_SFX_SPECS.length}`);
}

if (require.main === module) {
  run();
}

module.exports = { BUBBLE_SFX_SPECS, synthesizeBubbleSfx, run };
