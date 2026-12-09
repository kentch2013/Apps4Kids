"use strict";

const CACHE_PREFIX = "apps4kids-webpoc-";
const CACHE_NAME = "apps4kids-webpoc-v32";
const MANIFEST_URL = "../assets/manifest.json";
const PRECACHE_ASSETS = [
  "./index.html",
  "./core/shell.css",
  "./games/whack-a-mole/styles.css",
  "./games/stepping-stones/styles.css",
  "./games/memory-match/styles.css",
  "./games/fact-bubble-shooter/styles.css",
  "./games/sequence-snake/styles.css",
  "./games/rhythm-match/styles.css",
  "./manifest.webmanifest",
  "./games.manifest.json",
  "./core/version.js",
  "./core/audio/audio-engine.js",
  "./core/voice/voice-controller.js",
  "./core/shell/registry.js",
  "./core/shell/offline-cache.js",
  "./core/shell/host.js",
  "./launcher.js",
  "./shared/voice-matcher.js",
  "./shared/critters.js",
  "./shared/concept-key.js",
  "./shared/coordinate-grid.js",
  "./shared/hex-bubble-engine.js",
  "./shared/fact-family-rules.js",
  "./shared/sequence-snake-engine.js",
  "./shared/directional-voice.js",
  "./shared/api-key-store.js",
  "./shared/mic-rhythm.js",
  "./shared/lyria-realtime.js",
  "./spike-voice/index.html",
  "./spike-voice/styles.css",
  "./spike-voice/manifest.webmanifest",
  "./spike-voice/calibration.js",
  "./spike-voice/resampler.js",
  "./spike-voice/vocab-matcher.js",
  "./spike-voice/vosk-adapter.js",
  "./spike-voice/pcm-worklet.js",
  "./spike-voice/app.js",
  "./games/whack-a-mole/engine.js",
  "./games/whack-a-mole/critters.js",
  "./games/whack-a-mole/app.js",
  "./games/stepping-stones/engine.js",
  "./games/stepping-stones/app.js",
  "./games/memory-match/engine.js",
  "./games/memory-match/app.js",
  "./games/fact-bubble-shooter/app.js",
  "./games/sequence-snake/app.js",
  "./games/rhythm-match/engine.js",
  "./games/rhythm-match/app.js",
  "../assets/manifest.json",
  "../preschool-curriculum/core/02_numbers_quantities.json",
  "../preschool-curriculum/core/04_shapes_spatial.json",
  "../preschool-curriculum/core/05_colors_measurement.json",
];
const OPTIONAL_VOSK_ASSETS = [
  "./spike-voice/vendor/vosk/vosk.js",
  "./spike-voice/vendor/vosk/vosk-model-small-en-us-0.15.tar.gz",
];

function resolveNavigateFallbackUrl(pathname) {
  const clean = typeof pathname === "string" ? pathname.split("?")[0] : "/";
  if (clean.indexOf("/spike-voice") !== -1) {
    return "./spike-voice/index.html";
  }
  return "./index.html";
}

function extractManifestAssetUrls(manifest, prefix) {
  const basePrefix = typeof prefix === "string" ? prefix : "../";
  const urls = [];
  const seen = new Set();
  if (!manifest || typeof manifest !== "object") {
    return urls;
  }

  function addRel(rel) {
    if (!rel || typeof rel !== "string") return;
    if (/^https?:\/\//i.test(rel) || rel.startsWith("//")) return;
    const normalized = basePrefix + rel.replace(/^\/+/, "");
    if (!seen.has(normalized)) {
      seen.add(normalized);
      urls.push(normalized);
    }
  }

  if (manifest.sfx && typeof manifest.sfx === "object") {
    Object.keys(manifest.sfx).forEach(function (key) {
      const entry = manifest.sfx[key];
      if (entry && entry.path) addRel(entry.path);
    });
  }
  if (manifest.prompts && typeof manifest.prompts === "object") {
    Object.keys(manifest.prompts).forEach(function (key) {
      const entry = manifest.prompts[key];
      if (entry && entry.path) addRel(entry.path);
    });
  }
  if (manifest.items && typeof manifest.items === "object") {
    Object.keys(manifest.items).forEach(function (id) {
      const entry = manifest.items[id];
      if (!entry) return;
      if (entry.audio) addRel(entry.audio);
      if (entry.visual && entry.visual.svg) addRel(entry.visual.svg);
    });
  }
  if (manifest.critters && typeof manifest.critters === "object") {
    Object.keys(manifest.critters).forEach(function (species) {
      const entry = manifest.critters[species];
      if (!entry) return;
      if (entry.normal) addRel(entry.normal);
      if (entry.bopped) addRel(entry.bopped);
    });
  }
  return urls;
}

async function cacheUrlsInBatches(cache, urls, batchSize, fetchFn) {
  const size = typeof batchSize === "number" && batchSize > 0 ? batchSize : 8;
  const doFetch = fetchFn || fetch;
  for (let i = 0; i < urls.length; i += size) {
    const slice = urls.slice(i, i + size);
    await Promise.all(
      slice.map(async function (url) {
        const res = await doFetch(url);
        if (!res || !res.ok) {
          throw new Error("Failed to precache asset: " + url);
        }
        await cache.put(url, res);
      })
    );
  }
  return urls.length;
}

async function cacheOptionalAssets(cache, urls, fetchFn) {
  const doFetch = fetchFn || fetch;
  const cached = [];
  const skipped = [];
  for (const url of urls) {
    try {
      const res = await doFetch(url);
      if (res && res.ok) {
        await cache.put(url, res);
        cached.push(url);
      } else {
        skipped.push(url);
      }
    } catch (_err) {
      skipped.push(url);
    }
  }
  return { cached, skipped };
}

async function precacheAll(cacheStorage, fetchFn) {
  const doFetch = fetchFn || fetch;
  const cache = await cacheStorage.open(CACHE_NAME);
  await cache.addAll(PRECACHE_ASSETS);

  let manifestRes = await cache.match(MANIFEST_URL);
  if (!manifestRes || typeof manifestRes.json !== "function") {
    manifestRes = await doFetch(MANIFEST_URL);
    if (!manifestRes || !manifestRes.ok) {
      throw new Error("Failed to load asset manifest for precaching");
    }
  }
  const manifest = await manifestRes.json();
  const manifestUrls = extractManifestAssetUrls(manifest, "../");
  await cacheUrlsInBatches(cache, manifestUrls, 8, doFetch);
  const voskResult = await cacheOptionalAssets(cache, OPTIONAL_VOSK_ASSETS, doFetch);

  return {
    cacheName: CACHE_NAME,
    coreCount: PRECACHE_ASSETS.length,
    manifestCount: manifestUrls.length,
    voskCached: voskResult.cached,
    voskSkipped: voskResult.skipped,
  };
}

async function cleanupStaleCaches(cacheStorage) {
  const keys = await cacheStorage.keys();
  const stale = keys.filter(function (k) {
    return k.startsWith(CACHE_PREFIX) && k !== CACHE_NAME;
  });
  await Promise.all(
    stale.map(function (k) {
      return cacheStorage.delete(k);
    })
  );
  return stale;
}

if (typeof self !== "undefined" && typeof self.addEventListener === "function") {
  self.addEventListener("install", function (event) {
    event.waitUntil(
      precacheAll(caches, fetch).then(function () {
        return self.skipWaiting();
      })
    );
  });

  self.addEventListener("activate", function (event) {
    event.waitUntil(
      cleanupStaleCaches(caches).then(function () {
        return self.clients.claim();
      })
    );
  });

  self.addEventListener("fetch", function (event) {
    if (event.request.method !== "GET") {
      return;
    }
    const reqUrl = new URL(event.request.url);
    if (reqUrl.origin !== self.location.origin) {
      return;
    }
    const localConfigReq = isLocalConfigPath(reqUrl.pathname);
    event.respondWith(
      caches.open(CACHE_NAME).then(function (cache) {
        if (localConfigReq) {
          return fetch(event.request).catch(function () {
            return createOfflineConfigLocalResponse();
          });
        }
        return cache.match(event.request).then(function (cached) {
          if (cached) return cached;
          return fetch(event.request)
            .then(function (networkRes) {
              if (networkRes && networkRes.status === 200) {
                cache.put(event.request, networkRes.clone());
              }
              return networkRes;
            })
            .catch(function (err) {
              if (event.request.mode === "navigate") {
                return cache.match(resolveNavigateFallbackUrl(reqUrl.pathname)).then(function (fallbackRes) {
                  if (fallbackRes) return fallbackRes;
                  throw err;
                });
              }
              throw err;
            });
        });
      })
    );
  });
}

function isLocalConfigPath(pathname) {
  return String(pathname || "").endsWith("/config.local.js");
}

function createOfflineConfigLocalResponse(ResponseCtor) {
  const Ctor = ResponseCtor || (typeof Response === "function" ? Response : null);
  const body = "window.APPS4KIDS_LOCAL_CONFIG = {};\n";
  const init = {
    status: 200,
    headers: { "Content-Type": "application/javascript; charset=utf-8" },
  };
  if (Ctor) {
    return new Ctor(body, init);
  }
  return { status: 200, headers: init.headers, body };
}

if (typeof module === "object" && module.exports) {
  module.exports = {
    CACHE_PREFIX,
    CACHE_NAME,
    MANIFEST_URL,
    PRECACHE_ASSETS,
    OPTIONAL_VOSK_ASSETS,
    resolveNavigateFallbackUrl,
    isLocalConfigPath,
    createOfflineConfigLocalResponse,
    extractManifestAssetUrls,
    cacheUrlsInBatches,
    cacheOptionalAssets,
    precacheAll,
    cleanupStaleCaches,
  };
}
