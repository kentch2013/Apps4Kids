#!/usr/bin/env node
"use strict";

const { execFileSync } = require("child_process");
const fs = require("fs");
const os = require("os");
const path = require("path");

const ROOT = path.resolve(__dirname, "..");
const ASSETS_DIR = path.join(ROOT, "assets");
const SAMPLE_RATE = 16000;

const TRAIL_SFX_SPECS = [
  { key: "river_hop", title: "River Stone Hop Plop", description: "Playful water plop and hop chime for correct stepping stone" },
  { key: "river_splash", title: "Gentle River Water Splash", description: "Soft playful water splash for wrong stepping stone retry" },
  { key: "river_cheer", title: "River Crossing Celebration Chime", description: "Upbeat celebratory river-crossing fanfare on reaching the far bank" },
  { key: "pad_wobble", title: "Lily Pad Wobble Bubbles", description: "Gentle bubbling water cue signaling the frog's lily pad is wobbling" },
  { key: "firefly_chime", title: "Firefly Streak Sparkle Chime", description: "Bright playful sparkle chime awarded on quick dry-feet streak hops" },
];

const TRAIL_PROMPT_DEFS = {
  trail_hop_to: "Hop to",
  trail_and: "and",
  trail_num_bigger: "Hop to the bigger number!",
  trail_num_biggest: "Hop to the biggest number!",
  trail_num_smaller: "Hop to the smaller number!",
  trail_num_smallest: "Hop to the smallest number!",
  trail_num_after: "Hop to the number right after",
  trail_num_before: "Hop to the number right before",
  trail_num_between: "Hop to the number between",
  trail_shape_round: "Hop to the round shape!",
  trail_shape_circle_wheel: "Hop to the shape like a bicycle wheel!",
  trail_shape_circle_clock: "Hop to the shape like a round wall clock!",
  trail_shape_3_sides: "Hop to the shape with three sides!",
  trail_shape_triangle_pizza: "Hop to the shape like a pizza slice!",
  trail_shape_triangle_roof: "Hop to the shape like a pointy house roof!",
  trail_shape_4_equal_sides: "Hop to the shape with four equal sides!",
  trail_shape_square_window: "Hop to the shape like a square windowpane!",
  trail_shape_square_checker: "Hop to the shape like a checkerboard tile!",
  trail_shape_rectangle: "Hop to the shape with two long sides and two short sides!",
  trail_shape_rectangle_door: "Hop to the shape like a tall bedroom door!",
  trail_shape_rectangle_book: "Hop to the shape like a storybook!",
  trail_shape_star: "Hop to the shape that shines in the sky!",
  trail_shape_star_points: "Hop to the shape with five pointy tips!",
  trail_shape_heart: "Hop to the shape that means love!",
  trail_shape_heart_valentine: "Hop to the Valentine shape!",
  trail_shape_oval: "Hop to the shape shaped like an egg!",
  trail_shape_oval_stretched: "Hop to the stretched round shape!",
  trail_shape_diamond: "Hop to the shape shaped like a kite!",
  trail_shape_diamond_jewel: "Hop to the shape that sparkles like a jewel!",
  trail_shape_5_sides: "Hop to the shape with five sides!",
  trail_shape_pentagon_house: "Hop to the five-sided house shape!",
  trail_shape_6_sides: "Hop to the shape with six sides!",
  trail_shape_hexagon_honeycomb: "Hop to the shape like a beehive honeycomb!",
  trail_shape_8_sides: "Hop to the shape with eight sides!",
  trail_shape_octagon_stop: "Hop to the shape like a stop sign!",
  trail_shape_crescent: "Hop to the shape shaped like the moon!",
  trail_shape_crescent_banana: "Hop to the curved banana shape!",
  trail_shape_sphere: "Hop to the shape shaped like a ball!",
  trail_shape_cube: "Hop to the shape shaped like a box!",
  trail_shape_cone: "Hop to the shape shaped like an ice cream cone!",
  trail_shape_cylinder: "Hop to the shape shaped like a soup can!",
  trail_color_red: "Hop to the color of a fire truck!",
  trail_color_red_strawberry: "Hop to the color of a ripe strawberry!",
  trail_color_red_ladybug: "Hop to the color of a ladybug!",
  trail_color_red_stopsign: "Hop to the color of a stop sign!",
  trail_color_blue: "Hop to the color of the sky!",
  trail_color_blue_ocean: "Hop to the color of the ocean!",
  trail_color_blue_blueberry: "Hop to the color of blueberries!",
  trail_color_blue_whale: "Hop to the color of a blue whale!",
  trail_color_yellow: "Hop to the color of the sun!",
  trail_color_yellow_banana: "Hop to the color of a ripe banana!",
  trail_color_yellow_duck: "Hop to the color of a rubber ducky!",
  trail_color_yellow_bus: "Hop to the color of a school bus!",
  trail_color_green: "Hop to the color of grass!",
  trail_color_green_frog: "Hop to the color of a frog!",
  trail_color_green_tree: "Hop to the color of a leafy tree!",
  trail_color_green_broccoli: "Hop to the color of broccoli!",
  trail_color_orange: "Hop to the color of a pumpkin!",
  trail_color_orange_carrot: "Hop to the color of a carrot!",
  trail_color_orange_cone: "Hop to the color of a traffic cone!",
  trail_color_orange_basketball: "Hop to the color of a basketball!",
  trail_color_purple: "Hop to the color of grapes!",
  trail_color_purple_eggplant: "Hop to the color of an eggplant!",
  trail_color_purple_plum: "Hop to the color of a ripe plum!",
  trail_color_pink: "Hop to the color of a flamingo!",
  trail_color_pink_cottoncandy: "Hop to the color of cotton candy!",
  trail_color_pink_bubblegum: "Hop to the color of bubblegum!",
  trail_color_brown: "Hop to the color of a teddy bear!",
  trail_color_brown_chocolate: "Hop to the color of chocolate!",
  trail_color_brown_trunk: "Hop to the color of a tree trunk!",
  trail_color_white: "Hop to the color of snow!",
  trail_color_white_cloud: "Hop to the color of a fluffy cloud!",
  trail_color_white_milk: "Hop to the color of milk!",
  trail_color_black: "Hop to the color of the night sky!",
  trail_color_black_tire: "Hop to the color of a car tire!",
  trail_color_black_crow: "Hop to the color of a crow!",
  trail_color_gray: "Hop to the color of a rainy cloud!",
  trail_color_gray_elephant: "Hop to the color of an elephant!",
  trail_color_gray_pebble: "Hop to the color of a river pebble!",
};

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

function synthesizeRiverSfx(kind) {
  if (kind === "river_hop") {
    const dur = 0.22;
    const n = Math.floor(SAMPLE_RATE * dur);
    const out = new Float32Array(n);
    let phase = 0;
    for (let i = 0; i < n; i++) {
      const t = i / SAMPLE_RATE;
      const frac = t / dur;
      const freq = 320 + 460 * Math.pow(frac, 0.85);
      phase += (2 * Math.PI * freq) / SAMPLE_RATE;
      const env = Math.min(1, t / 0.01) * Math.exp(-9 * t);
      out[i] = 0.72 * env * (Math.sin(phase) + 0.28 * Math.sin(phase * 2));
    }
    return { samples: out, durationMs: Math.round(dur * 1000) };
  }

  if (kind === "river_splash") {
    const dur = 0.28;
    const n = Math.floor(SAMPLE_RATE * dur);
    const out = new Float32Array(n);
    let seed = 1337;
    let phase = 0;
    for (let i = 0; i < n; i++) {
      const t = i / SAMPLE_RATE;
      const frac = t / dur;
      seed = (seed * 1664525 + 1013904223) >>> 0;
      const white = (seed / 2147483648) - 1;
      const bubbleFreq = 380 - 180 * frac + 55 * Math.sin(2 * Math.PI * 18 * t);
      phase += (2 * Math.PI * bubbleFreq) / SAMPLE_RATE;
      const env = Math.min(1, t / 0.015) * Math.exp(-8.5 * t);
      out[i] = 0.55 * env * (0.45 * white + 0.55 * Math.sin(phase));
    }
    return { samples: out, durationMs: Math.round(dur * 1000) };
  }

  if (kind === "pad_wobble") {
    const dur = 0.3;
    const n = Math.floor(SAMPLE_RATE * dur);
    const out = new Float32Array(n);
    const blips = [
      { start: 0.0, len: 0.08, f0: 260, f1: 420 },
      { start: 0.095, len: 0.08, f0: 300, f1: 480 },
      { start: 0.19, len: 0.09, f0: 340, f1: 540 },
    ];
    for (const blip of blips) {
      const startIdx = Math.floor(blip.start * SAMPLE_RATE);
      const lenIdx = Math.floor(blip.len * SAMPLE_RATE);
      let phase = 0;
      for (let j = 0; j < lenIdx && startIdx + j < n; j++) {
        const t = j / SAMPLE_RATE;
        const frac = t / blip.len;
        const freq = blip.f0 + (blip.f1 - blip.f0) * frac;
        phase += (2 * Math.PI * freq) / SAMPLE_RATE;
        const env = Math.sin(Math.PI * frac);
        out[startIdx + j] += 0.45 * env * Math.sin(phase);
      }
    }
    return { samples: out, durationMs: Math.round(dur * 1000) };
  }

  if (kind === "firefly_chime") {
    const notes = [1318.51, 1760.0];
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
        const env = Math.min(1, t / 0.006) * Math.exp(-10 * t);
        out[start + j] += 0.36 * env * (Math.sin(2 * Math.PI * freq * t) + 0.22 * Math.sin(4 * Math.PI * freq * t));
      }
    }
    return { samples: out, durationMs: Math.round(totalDur * 1000) };
  }

  // river_cheer: bouncy 5-note C5-D5-E5-G5-C6 river-crossing celebration
  const notes = [523.25, 587.33, 659.25, 783.99, 1046.5];
  const noteDur = 0.11;
  const tailDur = 0.2;
  const totalDur = notes.length * noteDur + tailDur;
  const n = Math.floor(SAMPLE_RATE * totalDur);
  const out = new Float32Array(n);
  for (let idx = 0; idx < notes.length; idx++) {
    const start = Math.floor(idx * noteDur * SAMPLE_RATE);
    const len = Math.floor((noteDur + tailDur) * SAMPLE_RATE);
    const freq = notes[idx];
    for (let j = 0; j < len && start + j < n; j++) {
      const t = j / SAMPLE_RATE;
      const env = Math.min(1, t / 0.008) * Math.exp(-6.5 * t);
      out[start + j] += 0.42 * env * (Math.sin(2 * Math.PI * freq * t) + 0.25 * Math.sin(4 * Math.PI * freq * t));
    }
  }
  return { samples: out, durationMs: Math.round(totalDur * 1000) };
}

function trimWavSilence(absPath) {
  const buf = fs.readFileSync(absPath);
  if (buf.length <= 44 || buf.slice(0, 4).toString("ascii") !== "RIFF") return;
  const dataOffset = buf.indexOf(Buffer.from("data", "ascii"), 12);
  if (dataOffset === -1 || dataOffset + 8 > buf.length) return;
  const dataLen = buf.readUInt32LE(dataOffset + 4);
  const pcmStart = dataOffset + 8;
  const sampleCount = Math.floor(Math.min(dataLen, buf.length - pcmStart) / 2);
  if (sampleCount < 160) return;

  const threshold = 220;
  let first = 0;
  while (first < sampleCount && Math.abs(buf.readInt16LE(pcmStart + first * 2)) < threshold) first++;
  let last = sampleCount - 1;
  while (last > first && Math.abs(buf.readInt16LE(pcmStart + last * 2)) < threshold) last--;

  const pad = Math.floor(SAMPLE_RATE * 0.04);
  const startIdx = Math.max(0, first - pad);
  const endIdx = Math.min(sampleCount - 1, last + pad);
  if (endIdx <= startIdx + 80) return;

  const trimmed = new Float32Array(endIdx - startIdx + 1);
  for (let i = 0; i < trimmed.length; i++) {
    trimmed[i] = buf.readInt16LE(pcmStart + (startIdx + i) * 2) / 32768;
  }
  fs.writeFileSync(absPath, encodeWavMono16(trimmed, SAMPLE_RATE));
}

function readWavDurationMs(absPath) {
  const buf = fs.readFileSync(absPath);
  if (buf.length < 44) return 0;
  const byteRate = buf.readUInt32LE(28) || SAMPLE_RATE * 2;
  const dataOffset = buf.indexOf(Buffer.from("data", "ascii"), 12);
  const dataLen = dataOffset !== -1 ? buf.readUInt32LE(dataOffset + 4) : buf.length - 44;
  return Math.round((dataLen / byteRate) * 1000);
}

function parseCliArgs(argv) {
  const args = { cluesZip: null, onlyMissing: false };
  for (let i = 2; i < argv.length; i++) {
    if (argv[i] === "--clues-zip" && argv[i + 1]) {
      args.cluesZip = argv[++i];
    } else if (argv[i] === "--only-missing") {
      args.onlyMissing = true;
    }
  }
  return args;
}

function extractCluesFromZip(zipPath, jobs) {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "apps4kids-trail-zip-"));
  try {
    if (process.platform === "win32") {
      execFileSync(
        "powershell",
        [
          "-NoProfile",
          "-NonInteractive",
          "-ExecutionPolicy",
          "Bypass",
          "-Command",
          `Expand-Archive -LiteralPath '${zipPath.replace(/'/g, "''")}' -DestinationPath '${tmpDir.replace(/'/g, "''")}' -Force`,
        ],
        { stdio: "inherit" }
      );
    } else {
      execFileSync("unzip", ["-o", zipPath, "-d", tmpDir], { stdio: "inherit" });
    }

    for (const job of jobs) {
      const candidate = path.join(tmpDir, `${job.key}.wav`);
      if (!fs.existsSync(candidate)) {
        throw new Error(`Missing ${job.key}.wav inside ${zipPath}`);
      }
      const stat = fs.statSync(candidate);
      if (stat.size <= 12000) {
        throw new Error(`Unexpectedly small WAV for ${job.key}.wav (${stat.size} bytes)`);
      }
      fs.copyFileSync(candidate, job.outPath);
    }
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
  return "offline_ai_assisted";
}

function synthesizeSpeechBatch(jobs) {
  let usedSapi = false;
  if (process.platform === "win32") {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "apps4kids-trail-sapi-"));
    const jobsJsonPath = path.join(tmpDir, "jobs.json");
    const psScriptPath = path.join(tmpDir, "synth.ps1");
    try {
      fs.writeFileSync(jobsJsonPath, JSON.stringify(jobs, null, 2), "utf8");
      const psScript = [
        "Add-Type -AssemblyName System.Speech",
        "$synth = New-Object System.Speech.Synthesis.SpeechSynthesizer",
        "$voices = $synth.GetInstalledVoices() | Where-Object { $_.Enabled }",
        "$preferred = $voices | Where-Object { $_.VoiceInfo.Name -match 'Zira|Aria|Jenny|Eva' } | Select-Object -First 1",
        "if ($preferred) { $synth.SelectVoice($preferred.VoiceInfo.Name) }",
        "$synth.Rate = -1",
        "$synth.Volume = 100",
        "$fmt = New-Object System.Speech.AudioFormat.SpeechAudioFormatInfo(16000, [System.Speech.AudioFormat.AudioBitsPerSample]::Sixteen, [System.Speech.AudioFormat.AudioChannel]::Mono)",
        `$jobs = Get-Content -Raw -Path '${jobsJsonPath.replace(/'/g, "''")}' | ConvertFrom-Json`,
        "foreach ($j in $jobs) {",
        "  $synth.SetOutputToWaveFile($j.outPath, $fmt)",
        "  $synth.Speak($j.text)",
        "}",
        "$synth.SetOutputToNull()",
        "$synth.Dispose()",
      ].join("\r\n");
      fs.writeFileSync(psScriptPath, psScript, "utf8");
      execFileSync(
        "powershell",
        ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", psScriptPath],
        { stdio: "inherit" }
      );
      usedSapi = true;
    } catch (err) {
      console.warn(`Windows SAPI synthesis failed (${err.message}); using procedural tone fallback.`);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  }

  let sapiCount = 0;
  for (let i = 0; i < jobs.length; i++) {
    const job = jobs[i];
    if (usedSapi && fs.existsSync(job.outPath) && fs.statSync(job.outPath).size > 44) {
      trimWavSilence(job.outPath);
      sapiCount++;
    } else {
      const dur = 0.25;
      const n = Math.floor(SAMPLE_RATE * dur);
      const samples = new Float32Array(n);
      const freq = 350 + (i % 12) * 26;
      for (let s = 0; s < n; s++) {
        const t = s / SAMPLE_RATE;
        const env = Math.min(1, t / 0.015) * Math.exp(-8 * t);
        samples[s] = 0.55 * env * Math.sin(2 * Math.PI * freq * t);
      }
      fs.writeFileSync(job.outPath, encodeWavMono16(samples, SAMPLE_RATE));
    }
  }

  return sapiCount === jobs.length ? "offline_sapi_tts_poc_placeholder" : "procedural_tone_fallback";
}

function run(options) {
  const opts = options || parseCliArgs(process.argv);
  const manifestPath = path.join(ASSETS_DIR, "manifest.json");
  const attrPath = path.join(ASSETS_DIR, "ATTRIBUTION.json");
  const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
  const attr = JSON.parse(fs.readFileSync(attrPath, "utf8"));

  const attrByPath = new Map();
  for (const entry of attr.assets || []) {
    attrByPath.set(entry.path, entry);
  }

  // 1. River-crossing SFX
  manifest.sfx = manifest.sfx || {};
  for (const spec of TRAIL_SFX_SPECS) {
    const rel = `assets/audio/sfx/${spec.key}.wav`;
    const abs = path.join(ROOT, rel);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    const { samples, durationMs } = synthesizeRiverSfx(spec.key);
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
      notes: "Procedural 16kHz 16-bit mono PCM river-crossing SFX generated by scripts/generate-stepping-stones-audio.js",
    });
  }

  // 2. Spoken trail clue prompts (prefer --clues-zip pack when provided)
  manifest.prompts = manifest.prompts || {};
  const speechJobs = Object.entries(TRAIL_PROMPT_DEFS).map(([key, text]) => {
    const rel = `assets/audio/prompts/${key}.wav`;
    const outPath = path.join(ROOT, rel);
    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    return { key, text, rel, outPath };
  });

  const jobsToSynthesize =
    opts.onlyMissing && !opts.cluesZip
      ? speechJobs.filter((j) => !(fs.existsSync(j.outPath) && fs.statSync(j.outPath).size > 44))
      : speechJobs;
  const synthesizedKeys = new Set(jobsToSynthesize.map((j) => j.key));

  const speechMethod = opts.cluesZip
    ? extractCluesFromZip(opts.cluesZip, speechJobs)
    : jobsToSynthesize.length > 0
      ? synthesizeSpeechBatch(jobsToSynthesize)
      : "preserved_existing";

  for (const job of speechJobs) {
    const wasSynthesized = Boolean(opts.cluesZip) || synthesizedKeys.has(job.key);
    const durMs = readWavDurationMs(job.outPath);
    if (wasSynthesized || !manifest.prompts[job.key]) {
      manifest.prompts[job.key] = {
        path: job.rel,
        text: job.text,
        format: "wav",
        duration_ms: durMs,
      };
    }
    if (wasSynthesized || !attrByPath.has(job.rel)) {
      const isAiPack = speechMethod === "offline_ai_assisted";
      const methodForAttr = wasSynthesized ? speechMethod : "offline_sapi_tts_poc_placeholder";
      attrByPath.set(job.rel, {
        path: job.rel,
        title: `Prompt: ${job.key}`,
        author: "kentch2013",
        source_url: "original",
        license: "Original",
        license_url: "LICENSE",
        creation_method: methodForAttr,
        commercial_terms_verified: methodForAttr !== "offline_sapi_tts_poc_placeholder",
        notes: isAiPack
          ? "Offline AI-assisted preschool voice narration (16kHz mono WAV) unpacked from stepping-stones-clues-v1.zip"
          : methodForAttr === "offline_sapi_tts_poc_placeholder"
            ? "Offline Windows SAPI TTS placeholder for Stepping Stones clues; replace with human/CC0 voice recordings before App Store release"
            : "Offline procedural fallback clip generated by scripts/generate-stepping-stones-audio.js",
      });
    }
  }

  const mergedAssets = Array.from(attrByPath.values()).sort((a, b) => a.path.localeCompare(b.path));
  fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + "\n", "utf8");
  fs.writeFileSync(attrPath, JSON.stringify({ schema_version: 1, assets: mergedAssets }, null, 2) + "\n", "utf8");

  console.log(
    `GENERATED STEPPING STONES AUDIO | sfx=${TRAIL_SFX_SPECS.length}, prompts=${speechJobs.length}, speechMethod=${speechMethod}`
  );
}

if (require.main === module) {
  run();
}

module.exports = { TRAIL_SFX_SPECS, TRAIL_PROMPT_DEFS, run };
