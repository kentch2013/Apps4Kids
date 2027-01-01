import fs from "node:fs";
import path from "node:path";
import { spawn, execSync } from "node:child_process";
import { createRequire } from "node:module";
import assert from "node:assert/strict";

const ROOT = path.resolve(import.meta.dirname, "..");

function parseArgs(argv) {
  const args = {
    screenshotsDir: "",
    pmPrefix: "PM-169",
    baseUrl: "http://127.0.0.1:8444",
    serve: "npm run serve:poc",
    playwrightDir:
      process.env.PLAYWRIGHT_QA_DIR || "D:/aiprojects/tools/playwright-qa",
  };
  for (let i = 2; i < argv.length; i++) {
    const k = argv[i];
    const v = argv[i + 1];
    if (k === "--screenshots-dir" && v) {
      args.screenshotsDir = v;
      i++;
    } else if (k === "--pm-prefix" && v) {
      args.pmPrefix = v;
      i++;
    } else if (k === "--base-url" && v) {
      args.baseUrl = v.replace(/\/+$/, "");
      i++;
    } else if (k === "--serve" && v) {
      args.serve = v;
      i++;
    } else if (k === "--playwright-dir" && v) {
      args.playwrightDir = v;
      i++;
    }
  }
  return args;
}

async function waitForServer(url, timeoutMs = 20000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(url);
      if (res.ok) return;
    } catch {
      // retry
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`Timed out waiting for server at ${url}`);
}

function killProcessTree(proc) {
  if (!proc || !proc.pid) return;
  try {
    if (process.platform === "win32") {
      execSync(`taskkill /PID ${proc.pid} /T /F`, { stdio: "ignore" });
    } else {
      proc.kill("SIGTERM");
    }
  } catch {
    // ignore
  }
}

async function auditLayout(page, viewportWidth, label) {
  const res = await page.evaluate((vpWidth) => {
    const overflowPx = Math.max(
      0,
      document.documentElement.scrollWidth - window.innerWidth
    );
    const hiddenLeaks = [];
    for (const el of document.querySelectorAll("[hidden]")) {
      const cs = getComputedStyle(el);
      if (cs.display !== "none" && cs.visibility !== "hidden") {
        hiddenLeaks.push(el.id || el.className || el.tagName);
      }
    }
    const smallTargets = [];
    if (vpWidth <= 500) {
      const sel =
        'button, a[href], input:not([type="hidden"]), select, [role="button"]';
      for (const el of document.querySelectorAll(sel)) {
        if (el.disabled) continue;
        const rect = el.getBoundingClientRect();
        const cs = getComputedStyle(el);
        if (
          rect.width === 0 ||
          rect.height === 0 ||
          cs.display === "none" ||
          cs.visibility === "hidden"
        ) {
          continue;
        }
        if (rect.width < 43.5 || rect.height < 43.5) {
          smallTargets.push({
            id: el.id || el.className || el.tagName,
            w: Math.round(rect.width * 10) / 10,
            h: Math.round(rect.height * 10) / 10,
          });
        }
      }
    }
    return { overflowPx, hiddenLeaks, smallTargets };
  }, viewportWidth);

  assert.ok(
    res.overflowPx <= 1,
    `[${label}] Horizontal overflow ${res.overflowPx}px > 1px`
  );
  assert.equal(
    res.hiddenLeaks.length,
    0,
    `[${label}] [hidden] leaks: ${JSON.stringify(res.hiddenLeaks)}`
  );
  assert.equal(
    res.smallTargets.length,
    0,
    `[${label}] Touch targets < 44px: ${JSON.stringify(res.smallTargets)}`
  );
}

async function saveShot(page, screenshotsDir, filename, savedShots) {
  if (!screenshotsDir) return;
  fs.mkdirSync(screenshotsDir, { recursive: true });
  const fullPath = path.join(screenshotsDir, filename);
  await page.screenshot({ path: fullPath, fullPage: false });
  savedShots.push(filename);
}

async function getCanvasStats(page) {
  return page.evaluate(() => {
    const canvas = document.querySelector("canvas.veggie-canvas");
    if (!canvas) return null;
    const ctx = canvas.getContext("2d");
    const { data, width, height } = ctx.getImageData(
      0,
      0,
      canvas.width,
      canvas.height
    );
    const colors = new Set();
    let hash = 0;
    const step = 64;
    for (let i = 0; i < data.length; i += step) {
      const r = data[i];
      const g = data[i + 1];
      const b = data[i + 2];
      const a = data[i + 3];
      colors.add((r << 24) | (g << 16) | (b << 8) | a);
      hash = (hash * 31 + r + g + b + a) >>> 0;
    }
    return { width, height, distinctColors: colors.size, hash };
  });
}

function phraseForGate(gate) {
  const opWord =
    gate.op === "+"
      ? "plus"
      : gate.op === "-"
        ? "minus"
        : gate.op === "*"
          ? "times"
          : "divided by";
  return `${opWord} ${gate.operand}`;
}

async function collectTelemetry(page, aggTelemetry) {
  const vpTel = await page.evaluate(() => window.__VEGGIE_QA_TELEMETRY__);
  if (!vpTel) return;
  aggTelemetry.decodeSuccesses += vpTel.decodeSuccesses || 0;
  aggTelemetry.decodeErrors += vpTel.decodeErrors || 0;
  aggTelemetry.bufferSourceStarts += vpTel.bufferSourceStarts || 0;
  aggTelemetry.htmlAudioStarts += vpTel.htmlAudioStarts || 0;
  for (const k of Object.keys(aggTelemetry.sfxCounts)) {
    aggTelemetry.sfxCounts[k] += vpTel.sfxCounts?.[k] || 0;
  }
}

async function openGamesFromHubIfVisible(page) {
  const hubBtn = page.locator("#hubGamesCard");
  if (await hubBtn.isVisible().catch(() => false)) {
    await hubBtn.click();
    await page
      .locator('#gameList button[data-game-id="veggie-squad"]')
      .waitFor({ state: "visible" });
  }
}

async function startVeggieTier(page, tier) {
  await openGamesFromHubIfVisible(page);
  await page.locator('#gameList button[data-game-id="veggie-squad"]').click();
  await page.locator("#setupStep2Header").waitFor({ state: "visible" });
  await page.locator(`#tierList button:has-text("Tier ${tier}")`).click();
  await page.locator("#startSetupBtn").click();
  await page.locator("#veggieBoard:not([hidden])").waitFor({ state: "visible" });
}

async function speakAndBreakGate(page, phrase, opts = {}) {
  await page.evaluate(
    ({ p, o }) => window.__APPS4KIDS_QA__.injectVoice(p, o),
    { p: phrase, o: opts }
  );
  let gs = null;
  for (let i = 0; i < 30; i++) {
    await page.evaluate(() => window.__APPS4KIDS_QA__.advanceTime(100));
    gs = await page.evaluate(() => window.__APPS4KIDS_QA__.getGameState());
    if (
      gs.state.status !== "playing" ||
      gs.visual.inRoundBreakDelay ||
      gs.visual.victoryBarrage ||
      gs.visual.inLifeLossAnim
    ) {
      break;
    }
  }
  if (gs && gs.state.status === "playing") {
    if (gs.visual.inRoundBreakDelay) {
      await page.evaluate(() => window.__APPS4KIDS_QA__.advanceTime(1600));
    } else if (gs.visual.victoryBarrage) {
      await page.evaluate(() => window.__APPS4KIDS_QA__.advanceTime(1200));
    } else if (gs.visual.inLifeLossAnim) {
      await page.evaluate(() => window.__APPS4KIDS_QA__.advanceTime(1100));
    }
  }
  return page.evaluate(() => window.__APPS4KIDS_QA__.getGameState());
}

async function main() {
  const args = parseArgs(process.argv);
  const require = createRequire(path.join(args.playwrightDir, "package.json"));
  const { chromium } = require("playwright");

  let serverProc = null;
  let browser = null;
  const savedShots = [];
  const consoleErrors = [];
  const pageErrors = [];
  const externalCalls = [];
  const networkFailures = [];
  let canvasStatsReport = null;

  try {
    if (args.serve) {
      serverProc = spawn(args.serve, {
        cwd: ROOT,
        shell: true,
        stdio: "ignore",
      });
      await waitForServer(`${args.baseUrl}/web-poc/index.html`);
    }

    browser = await chromium.launch({
      headless: true,
      args: [
        "--use-fake-ui-for-media-stream",
        "--use-fake-device-for-media-stream",
      ],
    });

    const viewports = [
      { name: "375x667", width: 375, height: 667 },
      { name: "1280x800", width: 1280, height: 800 },
    ];

    const aggTelemetry = {
      decodeSuccesses: 0,
      decodeErrors: 0,
      bufferSourceStarts: 0,
      htmlAudioStarts: 0,
      sfxCounts: {
        veggie_launch: 0,
        veggie_gate_pop: 0,
        veggie_preview_shimmer: 0,
        veggie_life_fade: 0,
        veggie_victory: 0,
      },
    };

    for (const vp of viewports) {
      const context = await browser.newContext({
        viewport: { width: vp.width, height: vp.height },
        permissions: ["microphone"],
        serviceWorkers: "allow",
      });

      await context.addInitScript(() => {
        const tel = {
          decodeSuccesses: 0,
          decodeErrors: 0,
          decodedClips: [],
          bufferSourceStarts: 0,
          htmlAudioStarts: 0,
          sfxCounts: {
            veggie_launch: 0,
            veggie_gate_pop: 0,
            veggie_preview_shimmer: 0,
            veggie_life_fade: 0,
            veggie_victory: 0,
          },
        };
        window.__VEGGIE_QA_TELEMETRY__ = tel;

        for (const CtxName of ["AudioContext", "webkitAudioContext"]) {
          const Ctx = window[CtxName];
          if (Ctx && Ctx.prototype && Ctx.prototype.decodeAudioData) {
            const origDecode = Ctx.prototype.decodeAudioData;
            Ctx.prototype.decodeAudioData = function (buf, ok, err) {
              return origDecode
                .call(this, buf, ok, err)
                .then((decoded) => {
                  tel.decodeSuccesses += 1;
                  tel.decodedClips.push({
                    duration: decoded.duration,
                    sampleRate: decoded.sampleRate,
                  });
                  return decoded;
                })
                .catch((e) => {
                  tel.decodeErrors += 1;
                  throw e;
                });
            };
          }
        }

        if (window.AudioBufferSourceNode && window.AudioBufferSourceNode.prototype) {
          const origStart = window.AudioBufferSourceNode.prototype.start;
          window.AudioBufferSourceNode.prototype.start = function (...a) {
            tel.bufferSourceStarts += 1;
            return origStart.apply(this, a);
          };
        }

        if (window.HTMLAudioElement && window.HTMLAudioElement.prototype) {
          const origPlay = window.HTMLAudioElement.prototype.play;
          window.HTMLAudioElement.prototype.play = function (...a) {
            tel.htmlAudioStarts += 1;
            return origPlay.apply(this, a);
          };
        }

        let realEngine = null;
        Object.defineProperty(window, "Apps4KidsAudioEngine", {
          configurable: true,
          enumerable: true,
          get() {
            return realEngine;
          },
          set(val) {
            if (val && typeof val.createAudioEngine === "function") {
              const origCreate = val.createAudioEngine.bind(val);
              realEngine = {
                ...val,
                createAudioEngine(...cArgs) {
                  const eng = origCreate(...cArgs);
                  const origPlaySfx = eng.playSfx.bind(eng);
                  eng.playSfx = function (key, manifest) {
                    tel.sfxCounts[key] = (tel.sfxCounts[key] || 0) + 1;
                    return origPlaySfx(key, manifest);
                  };
                  return eng;
                },
              };
            } else {
              realEngine = val;
            }
          },
        });
      });

      const page = await context.newPage();

      page.on("console", (msg) => {
        if (msg.type() === "error") {
          consoleErrors.push(`[${vp.name}] ${msg.text()}`);
        }
      });
      page.on("pageerror", (err) => {
        pageErrors.push(`[${vp.name}] ${err.message}`);
      });
      page.on("request", (req) => {
        const u = req.url();
        if (
          !u.startsWith("http://127.0.0.1") &&
          !u.startsWith("http://localhost") &&
          !u.startsWith("data:") &&
          !u.startsWith("blob:") &&
          !u.startsWith("about:")
        ) {
          externalCalls.push(`[${vp.name}] ${u}`);
        }
      });
      page.on("response", (res) => {
        if (res.status() >= 400) {
          const u = res.url();
          if (!u.includes("/spike-voice/vendor/vosk/")) {
            networkFailures.push(`[${vp.name}] ${res.status()} ${u}`);
          }
        }
      });
      let isOfflineMode = false;
      page.on("requestfailed", (req) => {
        if (isOfflineMode) return;
        const errText = req.failure() ? req.failure().errorText : "";
        if (errText === "net::ERR_ABORTED") return;
        const u = req.url();
        if (
          !u.includes("/spike-voice/vendor/vosk/") &&
          !u.includes("/assets/audio/sfx/veggie_")
        ) {
          networkFailures.push(`[${vp.name}] FAILED ${u} (${errText || "unknown"})`);
        }
      });

      // Pillar 1: Hub -> Wizard Launch & Offline SW v57
      await page.goto(`${args.baseUrl}/web-poc/index.html`, {
        waitUntil: "networkidle",
      });
      await page.locator("#hubGamesCard").waitFor({ state: "visible" });
      const badge = await page.locator("#appVersionBadge").textContent();
      const swMatch = badge ? badge.match(/SW v(\d+)/) : null;
      assert.ok(
        swMatch && Number(swMatch[1]) >= 62,
        `Expected SW v62+ in badge, got: ${badge}`
      );
      await page.evaluate(() => navigator.serviceWorker.ready);
      await openGamesFromHubIfVisible(page);

      await page
        .locator('#gameList button[data-game-id="veggie-squad"]')
        .click();
      await page.locator("#setupStep2Header").waitFor({ state: "visible" });
      const title = await page.locator("#setupSelectedGameTitle").textContent();
      assert.equal(title.trim(), "Veggie Squad");
      for (const t of [1, 2, 3, 4]) {
        await page
          .locator(`#tierList button:has-text("Tier ${t}")`)
          .waitFor({ state: "visible" });
      }
      await saveShot(
        page,
        args.screenshotsDir,
        `${args.pmPrefix}-veggie-step2-${vp.name}.png`,
        savedShots
      );
      await auditLayout(page, vp.width, `${vp.name}-step2`);

      // Offline SW v57 reload & WAV + Option C sprite fetch
      isOfflineMode = true;
      await context.setOffline(true);
      const reloadRes = await page.reload({ waitUntil: "domcontentloaded" });
      assert.equal(reloadRes.status(), 200, "Offline reload must return 200");
      await startVeggieTier(page, 1);
      const offlineState = await page.evaluate(() =>
        window.__APPS4KIDS_QA__.getGameState()
      );
      assert.equal(offlineState.gameId, "veggie-squad");
      const wavChecks = await page.evaluate(async () => {
        const keys = [
          "veggie_launch",
          "veggie_gate_pop",
          "veggie_preview_shimmer",
          "veggie_life_fade",
          "veggie_victory",
        ];
        const out = [];
        for (const k of keys) {
          const r = await fetch(`../assets/audio/sfx/${k}.wav`);
          out.push({ key: k, ok: r.ok, status: r.status });
        }
        return out;
      });
      for (const w of wavChecks) {
        assert.ok(w.ok && w.status === 200, `Offline WAV failed: ${w.key}`);
      }
      const spriteChecks = await page.evaluate(async () => {
        const files = [
          "carrot.png",
          "broccoli.png",
          "tomato.png",
          "snail.png",
          "bridge.jpg",
        ];
        const out = [];
        for (const f of files) {
          const r = await fetch(`../assets/visuals/veggie-squad/${f}`);
          out.push({ file: f, ok: r.ok, status: r.status });
        }
        return out;
      });
      for (const s of spriteChecks) {
        assert.ok(s.ok && s.status === 200, `Offline sprite failed: ${s.file}`);
      }
      await context.setOffline(false);
      isOfflineMode = false;

      // Return to setup for clean Pillar 2 runs
      await page.goto(`${args.baseUrl}/web-poc/index.html`, {
        waitUntil: "networkidle",
      });

      // Pillar 2: Full Win-Run across Tiers 1..4
      for (const tier of [1, 2, 3, 4]) {
        await startVeggieTier(page, tier);

        if (tier === 1) {
          await page.waitForFunction(
            () => {
              const gs = window.__APPS4KIDS_QA__ && window.__APPS4KIDS_QA__.getGameState();
              return gs && gs.visual && gs.visual.spritesLoaded === gs.visual.spritesTotal;
            },
            { timeout: 4000 }
          );
          const spriteVis = await page.evaluate(() =>
            window.__APPS4KIDS_QA__.getGameState().visual
          );
          assert.equal(
            spriteVis.spritesLoaded,
            5,
            `Expected all 5 Option C sprites loaded, got ${spriteVis.spritesLoaded}/${spriteVis.spritesTotal}`
          );
          const stats0 = await getCanvasStats(page);
          assert.ok(
            stats0 && stats0.distinctColors >= 6,
            `Expected >= 6 distinct canvas colors, got ${stats0?.distinctColors}`
          );
          await saveShot(
            page,
            args.screenshotsDir,
            `${args.pmPrefix}-veggie-tier1-active-${vp.name}.png`,
            savedShots
          );
          await auditLayout(page, vp.width, `${vp.name}-tier1-active`);

          // Strictly Voice-Only Invariant
          const btnCount = await page.locator("#veggieBoard button").count();
          assert.equal(btnCount, 0, "Zero buttons allowed inside #veggieBoard");
          const beforeClick = await page.evaluate(() =>
            window.__APPS4KIDS_QA__.getGameState()
          );
          const box = await page
            .locator("canvas.veggie-canvas")
            .boundingBox();
          for (const [fx, fy] of [
            [0.5, 0.5],
            [0.25, 0.35],
            [0.75, 0.35],
            [0.5, 0.7],
          ]) {
            await page.mouse.click(
              box.x + box.width * fx,
              box.y + box.height * fy
            );
          }
          const afterClick = await page.evaluate(() =>
            window.__APPS4KIDS_QA__.getGameState()
          );
          assert.equal(
            afterClick.state.waveIndex,
            beforeClick.state.waveIndex
          );
          assert.equal(
            afterClick.state.squadCount,
            beforeClick.state.squadCount
          );

          // Distractor & Partial Voice Test
          await page.evaluate(() =>
            window.__APPS4KIDS_QA__.injectVoice("banana purple elephant")
          );
          const afterDistractor = await page.evaluate(() =>
            window.__APPS4KIDS_QA__.getGameState()
          );
          assert.equal(
            afterDistractor.state.waveIndex,
            beforeClick.state.waveIndex
          );
          assert.equal(
            afterDistractor.state.squadCount,
            beforeClick.state.squadCount
          );

          // Verbalized-only shooting invariant: zero projectiles before speech
          await page.evaluate(() => window.__APPS4KIDS_QA__.advanceTime(300));
          const preSpeech = await page.evaluate(() =>
            window.__APPS4KIDS_QA__.getGameState()
          );
          assert.equal(
            preSpeech.visual.projectileCount,
            0,
            "Zero projectiles allowed before verbalization"
          );

          const optGate = beforeClick.state.activeRow.find((g) => g.isOptimal);
          const spoken = phraseForGate(optGate);
          await page.evaluate(
            (p) => window.__APPS4KIDS_QA__.injectVoice(p, { partial: true }),
            spoken
          );
          await page.evaluate(() => window.__APPS4KIDS_QA__.advanceTime(300));
          await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
          const stats1 = await getCanvasStats(page);
          assert.notEqual(
            stats1.hash,
            stats0.hash,
            "Canvas pixels must mutate after voice + advanceTime(300)"
          );
          if (vp.name === "1280x800") {
            canvasStatsReport = {
              distinctColors: stats0.distinctColors,
              hashBefore: stats0.hash,
              hashAfter: stats1.hash,
            };
          }
          // Finish current volley + 1.5s post-break delay cleanly
          await speakAndBreakGate(page, spoken, { partial: true });
        }

        if (tier === 3) {
          const st = await page.evaluate(() =>
            window.__APPS4KIDS_QA__.getGameState()
          );
          assert.ok(
            Array.isArray(st.state.previewRow) &&
              st.state.previewRow.length > 0,
            "Tier 3 must have non-empty previewRow"
          );
          const opt = st.state.activeRow.find((g) => g.isOptimal);
          await speakAndBreakGate(page, phraseForGate(opt));
          await saveShot(
            page,
            args.screenshotsDir,
            `${args.pmPrefix}-veggie-tier34-active-${vp.name}.png`,
            savedShots
          );
          await auditLayout(page, vp.width, `${vp.name}-tier34-active`);
        }

        // Complete 3-boss tier run to won
        for (let step = 0; step < 25; step++) {
          const st = await page.evaluate(() =>
            window.__APPS4KIDS_QA__.getGameState()
          );
          if (st.state.status !== "playing") break;
          assert.ok(
            Array.isArray(st.state.activeRow) && st.state.activeRow.length >= 3,
            `Tier ${tier}: expected >= 3 lanes`
          );
          const opt = st.state.activeRow.find((g) => g.isOptimal);
          await speakAndBreakGate(page, phraseForGate(opt));
        }
        const wonState = await page.evaluate(() =>
          window.__APPS4KIDS_QA__.getGameState()
        );
        assert.equal(wonState.state.bossesDefeated, 3, `Tier ${tier}: expected 3 bosses defeated`);
        await page.evaluate(() => window.__APPS4KIDS_QA__.advanceTime(1200));
        await page.locator("#screenWin:not([hidden])").waitFor({ state: "visible" });
        const winSummary = await page.locator("#winSummary").textContent();
        assert.ok(
          winSummary.includes("Boss Shield Popped!"),
          `Tier ${tier} winSummary: ${winSummary}`
        );

        if (tier === 1) {
          await saveShot(
            page,
            args.screenshotsDir,
            `${args.pmPrefix}-veggie-victory-${vp.name}.png`,
            savedShots
          );
          await auditLayout(page, vp.width, `${vp.name}-victory`);
        }

        await collectTelemetry(page, aggTelemetry);
        await page.evaluate(() => window.__APPS4KIDS_QA__.resetClock());
        await page.goto(`${args.baseUrl}/web-poc/index.html`, {
          waitUntil: "networkidle",
        });
        await openGamesFromHubIfVisible(page);
        await page
          .locator('#gameList button[data-game-id="veggie-squad"]')
          .waitFor({ state: "visible" });
      }

      // Dynamic re-pathing (veggie_preview_shimmer) on Tier 3/4
      let shimmerFired = false;
      for (let attempt = 0; attempt < 5 && !shimmerFired; attempt++) {
        await startVeggieTier(page, 3);
        const st = await page.evaluate(() =>
          window.__APPS4KIDS_QA__.getGameState()
        );
        const sub = st.state.activeRow.find((g) => !g.isOptimal);
        if (sub) {
          await speakAndBreakGate(page, phraseForGate(sub));
        }
        const count = await page.evaluate(
          () => window.__VEGGIE_QA_TELEMETRY__.sfxCounts.veggie_preview_shimmer
        );
        if (count >= 1) shimmerFired = true;
        await collectTelemetry(page, aggTelemetry);
        await page.evaluate(() => window.__APPS4KIDS_QA__.resetClock());
        await page.goto(`${args.baseUrl}/web-poc/index.html`, {
          waitUntil: "networkidle",
        });
      }
      assert.ok(shimmerFired, "Expected veggie_preview_shimmer >= 1");

      // Timeout & 3-Lives Mechanics
      await startVeggieTier(page, 3);
      let stLife = await page.evaluate(() =>
        window.__APPS4KIDS_QA__.getGameState()
      );
      await page.evaluate(
        (ms) => window.__APPS4KIDS_QA__.advanceTime(ms),
        stLife.state.waveDurationMs + 100
      );
      stLife = await page.evaluate(() =>
        window.__APPS4KIDS_QA__.getGameState()
      );
      assert.equal(stLife.state.lives, 2);
      assert.equal(
        await page.locator(".veggie-life-icon.is-lost").count(),
        1
      );
      await saveShot(
        page,
        args.screenshotsDir,
        `${args.pmPrefix}-veggie-timeout-life-lost-${vp.name}.png`,
        savedShots
      );
      await auditLayout(page, vp.width, `${vp.name}-timeout-life-lost`);

      await page.evaluate(() => window.__APPS4KIDS_QA__.advanceTime(1400));
      stLife = await page.evaluate(() =>
        window.__APPS4KIDS_QA__.getGameState()
      );
      await page.evaluate(
        (ms) => window.__APPS4KIDS_QA__.advanceTime(ms),
        stLife.state.waveDurationMs + 100
      );
      await page.evaluate(() => window.__APPS4KIDS_QA__.advanceTime(1400));
      stLife = await page.evaluate(() =>
        window.__APPS4KIDS_QA__.getGameState()
      );
      assert.equal(stLife.state.lives, 1);
      assert.equal(
        await page.locator(".veggie-life-icon.is-lost").count(),
        2
      );

      await page.evaluate(
        (ms) => window.__APPS4KIDS_QA__.advanceTime(ms),
        stLife.state.waveDurationMs + 100
      );
      await page.evaluate(() => window.__APPS4KIDS_QA__.advanceTime(1400));
      await page.locator("#screenWin:not([hidden])").waitFor({ state: "visible" });
      const lostSummary = await page.locator("#winSummary").textContent();
      assert.ok(lostSummary.includes("Nice Try, Veggie Squad!"));

      await page.evaluate(() => window.__APPS4KIDS_QA__.resetClock());
      await page.locator("#playAgainBtn").click();
      await page.locator("#veggieBoard:not([hidden])").waitFor({ state: "visible" });
      const replayState = await page.evaluate(() =>
        window.__APPS4KIDS_QA__.getGameState()
      );
      assert.equal(replayState.state.lives, 3);
      assert.equal(replayState.state.bossesDefeated, 0);
      assert.equal(replayState.state.waveIndex, 0);
      assert.equal(replayState.state.status, "playing");
      assert.ok(replayState.state.activeRow.length >= 3);
      await page.waitForFunction(
        () => {
          const gs = window.__APPS4KIDS_QA__ && window.__APPS4KIDS_QA__.getGameState();
          return gs && gs.visual && gs.visual.spritesLoaded === gs.visual.spritesTotal;
        },
        { timeout: 4000 }
      );

      // Collect telemetry from this viewport
      await collectTelemetry(page, aggTelemetry);

      await context.close();
    }

    // Pillar 3 assertions
    assert.equal(consoleErrors.length, 0, `Console errors: ${consoleErrors.join("; ")}`);
    assert.equal(pageErrors.length, 0, `Page errors: ${pageErrors.join("; ")}`);
    assert.equal(externalCalls.length, 0, `External calls: ${externalCalls.join("; ")}`);
    assert.equal(networkFailures.length, 0, `Network failures: ${networkFailures.join("; ")}`);
    assert.equal(aggTelemetry.decodeErrors, 0, "Expected 0 decodeErrors");
    assert.ok(aggTelemetry.decodeSuccesses >= 5, "Expected >= 5 decodeSuccesses");
    assert.ok(
      aggTelemetry.bufferSourceStarts + aggTelemetry.htmlAudioStarts >= 5,
      "Expected >= 5 audio starts"
    );
    for (const k of Object.keys(aggTelemetry.sfxCounts)) {
      assert.ok(
        aggTelemetry.sfxCounts[k] >= 1,
        `Expected ${k} >= 1, got ${aggTelemetry.sfxCounts[k]}`
      );
    }

    // Pillar 4 & 6: Structured Markdown QA Summary
    console.log("\n## Veggie Squad E2E QA Summary\n");
    console.log("| Pillar | Status | Details |");
    console.log("| --- | --- | --- |");
    console.log("| 1. Hub, Wizard & Offline SW v62+ | PASS | 375x667 & 1280x800, offline reload 200, 5 WAVs + 5 Option C sprites fetched offline |");
    console.log("| 2. Live 4-Tier Gameplay | PASS | Tiers 1-4 won, voice-only canvas, distractor/partial, 3-lives timeout & replay |");
    console.log(`| 3. WebAudio SFX Telemetry | PASS | decodeSuccesses=${aggTelemetry.decodeSuccesses}, decodeErrors=${aggTelemetry.decodeErrors}, bufferSourceStarts=${aggTelemetry.bufferSourceStarts} |`);
    console.log(`| 4. Layout & Canvas | PASS | 0 overflow, 0 [hidden] leaks, 0 <44px targets, distinctColors=${canvasStatsReport?.distinctColors} |`);
    console.log(`| 5. Screenshots | PASS | ${savedShots.length} saved (${savedShots.join(", ")}) |`);
    console.log("\n### SFX Trigger Counts");
    console.log(JSON.stringify(aggTelemetry.sfxCounts, null, 2));
    console.log("\n### Human-Only Playtest Checklist");
    console.log("- Real microphone acoustics / Acer Purified Voice DSP");
    console.log("- Kid-facing pacing and readability");
  } finally {
    if (browser) await browser.close();
    killProcessTree(serverProc);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
