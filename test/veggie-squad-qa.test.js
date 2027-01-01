"use strict";

const assert = require("assert");
const fs = require("fs");
const path = require("path");

const ROOT = path.resolve(__dirname, "..");

function testQaRunnerAndPackageWiring() {
  const qaScriptPath = path.join(ROOT, "scripts", "qa-veggie-squad.mjs");
  assert.ok(
    fs.existsSync(qaScriptPath),
    "Expected scripts/qa-veggie-squad.mjs to exist"
  );

  const pkg = JSON.parse(
    fs.readFileSync(path.join(ROOT, "package.json"), "utf8")
  );
  assert.strictEqual(
    pkg.scripts["qa:veggie-squad"],
    "node scripts/qa-veggie-squad.mjs",
    'Expected package.json scripts["qa:veggie-squad"] to equal "node scripts/qa-veggie-squad.mjs"'
  );
  assert.ok(
    typeof pkg.scripts.test === "string" &&
      pkg.scripts.test.includes("node test/veggie-squad-qa.test.js"),
    "Expected package.json scripts.test to include node test/veggie-squad-qa.test.js"
  );
  console.log("PASS: Test 1 - QA Runner & package.json wiring contract");
}

function testStaticWavIntegrityAndPrecache() {
  const manifest = JSON.parse(
    fs.readFileSync(path.join(ROOT, "assets", "manifest.json"), "utf8")
  );
  const precache = require(path.join(ROOT, "web-poc", "precache-manifest.js"));
  const sw = require(path.join(ROOT, "web-poc", "sw.js"));

  const requiredRuntimeFiles = [
    "./games/veggie-squad/app.js",
    "./games/veggie-squad/engine.js",
    "./games/veggie-squad/styles.css",
    "./shared/arithmetic-voice.js",
  ];

  for (const rel of requiredRuntimeFiles) {
    assert.ok(
      precache.PRECACHE_ASSETS.includes(rel),
      `Expected PRECACHE_ASSETS to include ${rel}`
    );
    assert.ok(
      precache.REQUIRED_SHELL_URLS.includes(rel),
      `Expected REQUIRED_SHELL_URLS to include ${rel}`
    );
  }

  const swUrls = sw.extractManifestAssetUrls(manifest, "../");
  const sfxKeys = [
    "veggie_launch",
    "veggie_gate_pop",
    "veggie_preview_shimmer",
    "veggie_life_fade",
    "veggie_victory",
  ];

  for (const key of sfxKeys) {
    const expectedSwUrl = `../assets/audio/sfx/${key}.wav`;
    assert.ok(
      swUrls.includes(expectedSwUrl),
      `Expected swUrls to include ${expectedSwUrl}`
    );
    assert.ok(
      manifest.sfx && manifest.sfx[key],
      `Expected manifest.sfx.${key} to exist`
    );

    const wavPath = path.join(ROOT, "assets", "audio", "sfx", `${key}.wav`);
    assert.ok(fs.existsSync(wavPath), `Expected ${wavPath} to exist`);
    const buf = fs.readFileSync(wavPath);

    assert.strictEqual(buf.toString("ascii", 0, 4), "RIFF", `${key}: RIFF`);
    assert.strictEqual(buf.toString("ascii", 8, 12), "WAVE", `${key}: WAVE`);
    assert.strictEqual(buf.toString("ascii", 12, 16), "fmt ", `${key}: fmt `);
    assert.strictEqual(buf.toString("ascii", 36, 40), "data", `${key}: data`);

    const audioFormat = buf.readUInt16LE(20);
    const channels = buf.readUInt16LE(22);
    const sampleRate = buf.readUInt32LE(24);
    const bitsPerSample = buf.readUInt16LE(34);
    const dataSize = buf.readUInt32LE(40);

    assert.strictEqual(audioFormat, 1, `${key}: PCM format === 1`);
    assert.strictEqual(channels, 1, `${key}: mono channels === 1`);
    assert.strictEqual(sampleRate, 16000, `${key}: sampleRate === 16000`);
    assert.strictEqual(bitsPerSample, 16, `${key}: bitsPerSample === 16`);

    const numSamples = Math.floor(dataSize / 2);
    assert.ok(numSamples > 0, `${key}: numSamples > 0`);

    let sumSq = 0;
    let peak = 0;
    for (let i = 0; i < numSamples; i++) {
      const sample = buf.readInt16LE(44 + i * 2);
      const norm = sample / 32768;
      sumSq += norm * norm;
      const absNorm = Math.abs(norm);
      if (absNorm > peak) peak = absNorm;
    }

    const rms = Math.sqrt(sumSq / numSamples);
    assert.ok(rms >= 0.01, `${key}: rms ${rms.toFixed(4)} >= 0.01`);
    assert.ok(peak <= 0.99, `${key}: peak ${peak.toFixed(4)} <= 0.99`);

    const actualDurationMs = Math.round((numSamples / 16000) * 1000);
    const manifestDurationMs = manifest.sfx[key].duration_ms;
    assert.ok(
      Math.abs(actualDurationMs - manifestDurationMs) <= 5,
      `${key}: actualDurationMs (${actualDurationMs}) vs manifest (${manifestDurationMs}) <= 5ms`
    );
  }

  console.log(
    `PASS: Test 2 - Static WAV integrity & SW precache verified for ${sfxKeys.length} clips`
  );
}

function testFourTierStressAndVoiceCollisions() {
  const Engine = require(path.join(
    ROOT,
    "web-poc",
    "games",
    "veggie-squad",
    "engine.js"
  ));
  const Voice = require(path.join(
    ROOT,
    "web-poc",
    "shared",
    "arithmetic-voice.js"
  ));

  let totalRounds = 0;
  let totalGatesChecked = 0;
  let unsolvable = 0;
  let unmatched = 0;
  let crossMatches = 0;

  for (const tier of [1, 2, 3, 4]) {
    const cfg = Engine.getTierConfig(tier);
    for (let i = 0; i < 250; i++) {
      const seed = tier * 100000 + i + 1;
      let state = Engine.createGameState({ tier, seed });
      totalRounds += 1;

      let safety = 0;
      while (state.status === "playing" && safety < 48) {
        safety += 1;
        const row = state.activeRow;
        assert.ok(
          Array.isArray(row) && row.length >= 3,
          `Tier ${tier} seed ${seed}: activeRow must have >= 3 gates`
        );
        if (state.waveIndex === 0) {
          assert.strictEqual(
            state.targets.includes(state.startSquad),
            false,
            `Tier ${tier} seed ${seed}: startSquad must not be a target`
          );
          for (const g0 of row) {
            assert.strictEqual(
              state.targets.includes(Engine.applyGate(state.squadCount, g0)),
              false,
              `Tier ${tier} seed ${seed}: Wave 0 gate ${g0.label} must not reach target in 1 step`
            );
          }
        }

        for (let gIdx = 0; gIdx < row.length; gIdx++) {
          const g = row[gIdx];
          totalGatesChecked += 1;

          const nextVal = Engine.applyGate(state.squadCount, g);
          assert.ok(
            Number.isInteger(nextVal) &&
              nextVal >= cfg.minSquad &&
              nextVal <= cfg.maxSquad,
            `Tier ${tier} seed ${seed}: applyGate(${state.squadCount}, ${g.op}${g.operand}) = ${nextVal} out of [${cfg.minSquad}, ${cfg.maxSquad}]`
          );
          if (g.op === "/") {
            assert.strictEqual(
              state.squadCount % g.operand,
              0,
              `Tier ${tier} seed ${seed}: division must be exact`
            );
            assert.ok(
              state.squadCount / g.operand >= 2,
              `Tier ${tier} seed ${seed}: division result >= 2`
            );
          }

          const phrases = Voice.buildArithmeticGrammar([g], {
            includeUnk: false,
          });
          assert.ok(
            phrases.length >= 1,
            `Tier ${tier} seed ${seed}: expected >= 1 phrase for ${g.op}${g.operand}`
          );

          for (const p of phrases) {
            const m = Voice.matchArithmeticUtterance(p, row);
            if (!m) {
              unmatched += 1;
              assert.fail(
                `Unmatched phrase "${p}" on Tier ${tier} seed ${seed}`
              );
            }
            if (m.gateIndex !== gIdx) {
              crossMatches += 1;
              assert.fail(
                `Cross-match phrase "${p}" -> gateIndex ${m.gateIndex}, expected ${gIdx} on Tier ${tier} seed ${seed}`
              );
            }
          }
        }

        const optIdx = row.findIndex((g) => g.isOptimal);
        assert.ok(
          optIdx >= 0,
          `Tier ${tier} seed ${seed}: optimal gate must exist`
        );
        Engine.selectGate(state, optIdx);
      }

      if (
        state.status !== "won" ||
        !state.targets.includes(state.squadCount)
      ) {
        unsolvable += 1;
        assert.fail(
          `Tier ${tier} seed ${seed} failed to win: status=${state.status}, squad=${state.squadCount}, targets=${JSON.stringify(state.targets)}`
        );
      }
    }
  }

  console.log(
    `PASS: Test 3 - 4-Tier Stress Summary: rounds=${totalRounds}, gates=${totalGatesChecked}, unsolvable=${unsolvable}, unmatched=${unmatched}, crossMatches=${crossMatches}`
  );
}

testQaRunnerAndPackageWiring();
testStaticWavIntegrityAndPrecache();
testFourTierStressAndVoiceCollisions();
