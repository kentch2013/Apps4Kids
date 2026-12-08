#!/usr/bin/env node
"use strict";

const fs = require("fs");
const path = require("path");

const ROOT = path.resolve(__dirname, "..");
const ASSETS_DIR = path.join(ROOT, "assets");
const SAMPLE_RATE = 16000;

const SNAKE_SFX_SPECS = [
  {
    key: "snake_bite_1",
    title: "Sequence Snake Crunch Bite 1",
    description: "Crisp playful apple/leaf crunch synchronized to bite 1 of caterpillar munching",
  },
  {
    key: "snake_bite_2",
    title: "Sequence Snake Crunch Bite 2",
    description: "Brighter mid-pitch crunch synchronized to bite 2 of caterpillar munching",
  },
  {
    key: "snake_bite_3",
    title: "Sequence Snake Crunch Bite 3",
    description: "Upbeat finishing crunch synchronized to bite 3 of caterpillar munching",
  },
  {
    key: "snake_munch_complete",
    title: "Sequence Snake Munch Complete Sparkle",
    description: "Happy rising two-note sparkle chime when a tile is fully munched",
  },
  {
    key: "snake_wrong_boop",
    title: "Sequence Snake Gentle Wrong-Tile Boop",
    description: "Soft forgiving wooden boop when bumping an out-of-order tile",
  },
  {
    key: "snake_wrap_whoosh",
    title: "Sequence Snake Edge Wrap Whoosh",
    description: "Soft airy meadow breeze whoosh when caterpillar wraps across a board edge",
  },
  {
    key: "snake_round_win",
    title: "Sequence Snake Round Complete Fanfare",
    description: "Joyful five-note meadow victory fanfare when the sequence is completed",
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

function makeSeededNoise(seed) {
  let s = seed >>> 0;
  return function () {
    s = (s * 1664525 + 1013904223) >>> 0;
    return (s / 0x100000000) * 2 - 1;
  };
}

function synthesizeCrunch(baseFreq, seed) {
  const dur = 0.14;
  const n = Math.floor(SAMPLE_RATE * dur);
  const out = new Float32Array(n);
  const rand = makeSeededNoise(seed);
  let prevNoise = 0;
  for (let i = 0; i < n; i++) {
    const t = i / SAMPLE_RATE;
    const attack = Math.min(1, t / 0.005);
    const decay = Math.exp(-26 * t);
    const burst = 1 + 0.35 * Math.sin(2 * Math.PI * 52 * t);
    const raw = rand();
    // High-pass crisp crunch texture + woody tonal pop
    const crisp = raw - 0.65 * prevNoise;
    prevNoise = raw;
    const tone =
      Math.sin(2 * Math.PI * baseFreq * t) +
      0.35 * Math.sin(2 * Math.PI * baseFreq * 1.9 * t);
    out[i] = 0.52 * attack * decay * burst * (0.58 * crisp + 0.42 * tone);
  }
  return { samples: out, durationMs: Math.round(dur * 1000) };
}

function synthesizeSnakeSfx(kind) {
  if (kind === "snake_bite_1") {
    return synthesizeCrunch(340, 101);
  }
  if (kind === "snake_bite_2") {
    return synthesizeCrunch(410, 202);
  }
  if (kind === "snake_bite_3") {
    return synthesizeCrunch(490, 303);
  }

  if (kind === "snake_munch_complete") {
    const notes = [587.33, 880.0];
    const noteDur = 0.11;
    const tailDur = 0.16;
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
          0.44 * env * (Math.sin(2 * Math.PI * freq * t) + 0.25 * Math.sin(2 * Math.PI * freq * 2 * t));
      }
    }
    return { samples: out, durationMs: Math.round(totalDur * 1000) };
  }

  if (kind === "snake_wrong_boop") {
    const dur = 0.18;
    const n = Math.floor(SAMPLE_RATE * dur);
    const out = new Float32Array(n);
    let phase = 0;
    for (let i = 0; i < n; i++) {
      const t = i / SAMPLE_RATE;
      const frac = t / dur;
      const freq = 250 - 75 * frac;
      phase += (2 * Math.PI * freq) / SAMPLE_RATE;
      const env = Math.min(1, t / 0.01) * Math.exp(-15 * t);
      out[i] = 0.56 * env * Math.sin(phase);
    }
    return { samples: out, durationMs: Math.round(dur * 1000) };
  }

  if (kind === "snake_wrap_whoosh") {
    const dur = 0.15;
    const n = Math.floor(SAMPLE_RATE * dur);
    const out = new Float32Array(n);
    const rand = makeSeededNoise(404);
    let smooth = 0;
    let phase = 0;
    for (let i = 0; i < n; i++) {
      const t = i / SAMPLE_RATE;
      const frac = t / dur;
      const freq = 320 + 260 * Math.sin(Math.PI * frac);
      phase += (2 * Math.PI * freq) / SAMPLE_RATE;
      smooth = 0.82 * smooth + 0.18 * rand();
      const env = Math.sin(Math.PI * Math.min(1, frac));
      out[i] = 0.34 * env * (0.65 * smooth + 0.35 * Math.sin(phase));
    }
    return { samples: out, durationMs: Math.round(dur * 1000) };
  }

  // snake_round_win: joyful meadow C5-D5-E5-G5-C6 fanfare
  const notes = [523.25, 587.33, 659.25, 783.99, 1046.5];
  const noteDur = 0.1;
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
      const env = Math.min(1, t / 0.008) * Math.exp(-7 * t);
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
  for (const spec of SNAKE_SFX_SPECS) {
    const rel = `assets/audio/sfx/${spec.key}.wav`;
    const abs = path.join(ROOT, rel);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    const { samples, durationMs } = synthesizeSnakeSfx(spec.key);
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
      notes: "Procedural 16kHz 16-bit mono PCM Sequence Snake SFX generated by scripts/generate-sequence-snake-audio.js",
    });
  }

  const mergedAssets = Array.from(attrByPath.values()).sort((a, b) => a.path.localeCompare(b.path));
  fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + "\n", "utf8");
  fs.writeFileSync(attrPath, JSON.stringify({ schema_version: 1, assets: mergedAssets }, null, 2) + "\n", "utf8");

  console.log(`GENERATED SEQUENCE SNAKE AUDIO | sfx=${SNAKE_SFX_SPECS.length}`);
}

if (require.main === module) {
  run();
}

module.exports = { SNAKE_SFX_SPECS, synthesizeSnakeSfx, run };
