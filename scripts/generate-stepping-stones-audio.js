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
  trail_num_bigger: "Bigger number!",
  trail_num_biggest: "Biggest number!",
  trail_num_smaller: "Smaller number!",
  trail_num_smallest: "Smallest number!",
  trail_num_after: "After",
  trail_num_before: "Before",
  trail_num_between: "Between",
  trail_num_plus_one: "One more than",
  trail_num_minus_one: "One less than",
  trail_num_fact_1_nose: "How many noses?",
  trail_num_fact_2_eyes: "How many eyes?",
  trail_num_fact_2_bike: "Wheels on a bike!",
  trail_num_fact_3_trike: "Wheels on a trike!",
  trail_num_fact_3_triangle: "Sides on a triangle!",
  trail_num_fact_4_dog: "Legs on a dog!",
  trail_num_fact_4_car: "Wheels on a car!",
  trail_num_fact_5_hand: "Fingers on one hand!",
  trail_num_fact_5_star: "Points on a star!",
  trail_num_fact_6_bug: "Legs on a bug!",
  trail_num_fact_8_spider: "Legs on a spider!",
  trail_num_fact_10_hands: "Fingers on two hands!",
  trail_shape_round: "Round shape!",
  trail_shape_circle_wheel: "Wheels are...",
  trail_shape_circle_clock: "Wall clocks are...",
  trail_shape_circle_coin: "Coins are...",
  trail_shape_3_sides: "Three sides!",
  trail_shape_triangle_pizza: "Pizza slices are...",
  trail_shape_triangle_roof: "House roofs are...",
  trail_shape_triangle_sail: "Sailboat sails are...",
  trail_shape_4_equal_sides: "Four equal sides!",
  trail_shape_square_window: "Windowpanes are...",
  trail_shape_square_checker: "Checker tiles are...",
  trail_shape_square_cracker: "Crackers are...",
  trail_shape_rectangle: "Two long, two short!",
  trail_shape_rectangle_door: "Doors are...",
  trail_shape_rectangle_book: "Storybooks are...",
  trail_shape_rectangle_ruler: "Rulers are...",
  trail_shape_star: "Shines in the sky!",
  trail_shape_star_points: "Five pointy tips!",
  trail_shape_star_twinkle: "Twinkles at night!",
  trail_shape_heart: "Means love!",
  trail_shape_heart_valentine: "Valentine shape!",
  trail_shape_heart_hugs: "Hugs and kisses!",
  trail_shape_oval: "Eggs are...",
  trail_shape_oval_stretched: "Stretched round!",
  trail_shape_oval_football: "Footballs are...",
  trail_shape_diamond: "Kites are...",
  trail_shape_diamond_jewel: "Sparkling jewel!",
  trail_shape_diamond_baseball: "Baseball field!",
  trail_shape_5_sides: "Five sides!",
  trail_shape_pentagon_house: "Five-sided house!",
  trail_shape_pentagon_plate: "Home plate shape!",
  trail_shape_6_sides: "Six sides!",
  trail_shape_hexagon_honeycomb: "Honeycombs are...",
  trail_shape_hexagon_bolt: "Six-sided nut!",
  trail_shape_8_sides: "Eight sides!",
  trail_shape_octagon_stop: "Stop signs are...",
  trail_shape_octagon_sign: "Eight-sided sign!",
  trail_shape_crescent: "Moon sliver!",
  trail_shape_crescent_banana: "Curved banana!",
  trail_shape_crescent_night: "Night moon!",
  trail_shape_sphere: "Balls are...",
  trail_shape_sphere_globe: "Globes are...",
  trail_shape_sphere_marble: "Marbles are...",
  trail_shape_cube: "Boxes are...",
  trail_shape_cube_dice: "Dice are...",
  trail_shape_cube_block: "Toy blocks are...",
  trail_shape_cone: "Pointy hats are...",
  trail_shape_cone_hat: "Birthday hats are...",
  trail_shape_cone_funnel: "Funnels are...",
  trail_shape_cylinder: "Soup cans are...",
  trail_shape_cylinder_drum: "Drums are...",
  trail_shape_cylinder_cup: "Cups are...",
  trail_color_red: "Fire trucks are...",
  trail_color_red_strawberry: "Strawberries are...",
  trail_color_red_ladybug: "Ladybugs are...",
  trail_color_red_stopsign: "Stop signs are...",
  trail_color_red_cherry: "Cherries are...",
  trail_color_red_tomato: "Tomatoes are...",
  trail_color_red_apple: "Apples are...",
  trail_color_red_crab: "Crabs are...",
  trail_color_red_ketchup: "Ketchup is...",
  trail_color_red_santa: "Santa's suit is...",
  trail_color_blue: "The sky is...",
  trail_color_blue_ocean: "The ocean is...",
  trail_color_blue_blueberry: "Raindrops are...",
  trail_color_blue_whale: "Whales are...",
  trail_color_blue_jeans: "Denim jeans are...",
  trail_color_blue_pool: "Pool water is...",
  trail_color_blue_jay: "Peacocks are...",
  trail_color_blue_lake: "Lakes are...",
  trail_color_blue_dolphin: "Dolphins are...",
  trail_color_blue_wave: "Ocean waves are...",
  trail_color_yellow: "The sun is...",
  trail_color_yellow_banana: "Bananas are...",
  trail_color_yellow_duck: "Rubber ducks are...",
  trail_color_yellow_bus: "School buses are...",
  trail_color_yellow_lemon: "Lemons are...",
  trail_color_yellow_corn: "Corn is...",
  trail_color_yellow_sunflower: "Sunflowers are...",
  trail_color_yellow_bee: "Bumblebees are...",
  trail_color_yellow_butter: "Butter is...",
  trail_color_yellow_chick: "Baby chicks are...",
  trail_color_green: "Grass is...",
  trail_color_green_frog: "Frogs are...",
  trail_color_green_tree: "Tree leaves are...",
  trail_color_green_broccoli: "Broccoli is...",
  trail_color_green_peas: "Peas are...",
  trail_color_green_turtle: "Turtles are...",
  trail_color_green_lime: "Limes are...",
  trail_color_green_pickle: "Pickles are...",
  trail_color_green_cactus: "Cacti are...",
  trail_color_green_clover: "Clovers are...",
  trail_color_orange: "Pumpkins are...",
  trail_color_orange_carrot: "Carrots are...",
  trail_color_orange_cone: "Traffic cones are...",
  trail_color_orange_basketball: "Basketballs are...",
  trail_color_orange_tiger: "Tigers are...",
  trail_color_orange_goldfish: "Goldfish are...",
  trail_color_orange_tangerine: "Tangerines are...",
  trail_color_orange_fox: "Foxes are...",
  trail_color_orange_peach: "Peaches are...",
  trail_color_orange_clementine: "Clementines are...",
  trail_color_purple: "Grapes are...",
  trail_color_purple_eggplant: "Eggplants are...",
  trail_color_purple_plum: "Plums are...",
  trail_color_purple_lavender: "Lavender is...",
  trail_color_purple_lilac: "Lilacs are...",
  trail_color_purple_violet: "Violets are...",
  trail_color_purple_jelly: "Grape jelly is...",
  trail_color_purple_amethyst: "Amethysts are...",
  trail_color_purple_beet: "Beets are...",
  trail_color_purple_iris: "Irises are...",
  trail_color_pink: "Flamingos are...",
  trail_color_pink_cottoncandy: "Cotton candy is...",
  trail_color_pink_bubblegum: "Bubblegum is...",
  trail_color_pink_pig: "Pigs are...",
  trail_color_pink_tongue: "Tongues are...",
  trail_color_pink_eraser: "Erasers are...",
  trail_color_pink_blossom: "Cherry blossoms are...",
  trail_color_pink_milk: "Berry milk is...",
  trail_color_pink_ham: "Ham is...",
  trail_color_pink_shrimp: "Shrimp are...",
  trail_color_brown: "Teddy bears are...",
  trail_color_brown_chocolate: "Chocolate is...",
  trail_color_brown_trunk: "Tree trunks are...",
  trail_color_brown_mud: "Mud is...",
  trail_color_brown_acorn: "Acorns are...",
  trail_color_brown_cocoa: "Hot cocoa is...",
  trail_color_brown_pretzel: "Pretzels are...",
  trail_color_brown_pinecone: "Pinecones are...",
  trail_color_brown_peanut: "Peanuts are...",
  trail_color_brown_wood: "Wood is...",
  trail_color_white: "Snow is...",
  trail_color_white_cloud: "Fluffy clouds are...",
  trail_color_white_milk: "Milk is...",
  trail_color_white_snowman: "Snowmen are...",
  trail_color_white_polarbear: "Polar bears are...",
  trail_color_white_teeth: "Teeth are...",
  trail_color_white_cotton: "Cotton balls are...",
  trail_color_white_marshmallow: "Marshmallows are...",
  trail_color_white_sheep: "Sheep are...",
  trail_color_white_sugar: "Sugar is...",
  trail_color_black: "Night skies are...",
  trail_color_black_tire: "Car tires are...",
  trail_color_black_crow: "Crows are...",
  trail_color_black_bat: "Bats are...",
  trail_color_black_coal: "Coal is...",
  trail_color_black_shadow: "Shadows are...",
  trail_color_black_spider: "Spiders are...",
  trail_color_black_panther: "Panthers are...",
  trail_color_black_skunk: "Skunks are...",
  trail_color_black_raven: "Ravens are...",
  trail_color_gray: "Rain clouds are...",
  trail_color_gray_elephant: "Elephants are...",
  trail_color_gray_pebble: "Pebbles are...",
  trail_color_gray_koala: "Koalas are...",
  trail_color_gray_rhino: "Rhinos are...",
  trail_color_gray_hippo: "Hippos are...",
  trail_color_gray_shark: "Sharks are...",
  trail_color_gray_mouse: "Mice are...",
  trail_color_gray_smoke: "Smoke is...",
  trail_color_gray_sidewalk: "Sidewalks are...",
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
