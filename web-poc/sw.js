"use strict";

if (typeof importScripts === "function") {
  importScripts("./precache-manifest.js");
}

const PRECACHE_MANIFEST =
  typeof module === "object" && module.exports && typeof require === "function"
    ? require("./precache-manifest.js")
    : typeof self !== "undefined" && self.Apps4KidsPrecacheManifest
      ? self.Apps4KidsPrecacheManifest
      : { PRECACHE_ASSETS: (typeof self !== "undefined" && self.APPS4KIDS_PRECACHE_ASSETS) || [] };

const CACHE_PREFIX = "apps4kids-webpoc-";
const CACHE_NAME = "apps4kids-webpoc-v58";
const MANIFEST_URL = "../assets/manifest.json";
const PRECACHE_ASSETS = Array.isArray(PRECACHE_MANIFEST.PRECACHE_ASSETS)
  ? PRECACHE_MANIFEST.PRECACHE_ASSETS
  : [];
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
  if (manifest.rhythm_kit && typeof manifest.rhythm_kit === "object") {
    Object.keys(manifest.rhythm_kit).forEach(function (key) {
      const entry = manifest.rhythm_kit[key];
      if (entry && entry.path) addRel(entry.path);
    });
  }
  if (manifest.veggie_squad && typeof manifest.veggie_squad === "object") {
    Object.keys(manifest.veggie_squad).forEach(function (key) {
      const entry = manifest.veggie_squad[key];
      if (entry && entry.path) addRel(entry.path);
    });
  }
  if (manifest.whack_a_mole && typeof manifest.whack_a_mole === "object") {
    Object.keys(manifest.whack_a_mole).forEach(function (key) {
      const entry = manifest.whack_a_mole[key];
      if (entry && entry.path) addRel(entry.path);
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
        const rangeHeader =
          event.request.headers && typeof event.request.headers.get === "function"
            ? event.request.headers.get("range")
            : null;
        const cacheLookup = rangeHeader ? cache.match(event.request.url) : cache.match(event.request);
        return cacheLookup.then(function (cached) {
          if (cached) {
            return rangeHeader ? createRangeResponse(cached, rangeHeader) : cached;
          }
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

function parseByteRange(rangeHeader, totalSize) {
  if (typeof rangeHeader !== "string" || typeof totalSize !== "number" || totalSize <= 0) {
    return { ok: false };
  }
  const trimmed = rangeHeader.trim();
  if (!/^bytes=/i.test(trimmed)) {
    return { ok: false };
  }
  const firstSpec = trimmed.slice(6).split(",")[0].trim();
  const match = firstSpec.match(/^(\d*)-(\d*)$/);
  if (!match) {
    return { ok: false };
  }
  const startStr = match[1];
  const endStr = match[2];
  if (startStr === "" && endStr === "") {
    return { ok: false };
  }
  let start;
  let end;
  if (startStr === "") {
    const suffixLen = parseInt(endStr, 10);
    if (!Number.isFinite(suffixLen) || suffixLen <= 0) {
      return { ok: false };
    }
    start = Math.max(0, totalSize - suffixLen);
    end = totalSize - 1;
  } else {
    start = parseInt(startStr, 10);
    end = endStr === "" ? totalSize - 1 : Math.min(parseInt(endStr, 10), totalSize - 1);
  }
  if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || start >= totalSize || start > end) {
    return { ok: false };
  }
  return { ok: true, start: start, end: end };
}

async function createRangeResponse(cachedResponse, rangeHeader, ResponseCtor) {
  if (!cachedResponse || typeof rangeHeader !== "string" || !rangeHeader.trim()) {
    return cachedResponse;
  }
  const Ctor = ResponseCtor || (typeof Response === "function" ? Response : null);
  const buf = await cachedResponse.arrayBuffer();
  const total = buf.byteLength;
  const parsed = parseByteRange(rangeHeader, total);
  if (!parsed.ok) {
    const errHeaders = {
      "Content-Range": "bytes */" + total,
      "Accept-Ranges": "bytes",
    };
    if (Ctor) {
      return new Ctor(null, { status: 416, statusText: "Range Not Satisfiable", headers: errHeaders });
    }
    return { status: 416, statusText: "Range Not Satisfiable", headers: errHeaders, body: null };
  }
  const sliced = buf.slice(parsed.start, parsed.end + 1);
  const contentType =
    cachedResponse.headers && typeof cachedResponse.headers.get === "function"
      ? cachedResponse.headers.get("Content-Type") || "application/octet-stream"
      : "application/octet-stream";
  const headers = {
    "Content-Type": contentType,
    "Content-Range": "bytes " + parsed.start + "-" + parsed.end + "/" + total,
    "Accept-Ranges": "bytes",
    "Content-Length": String(sliced.byteLength),
  };
  if (Ctor) {
    return new Ctor(sliced, { status: 206, statusText: "Partial Content", headers: headers });
  }
  return { status: 206, statusText: "Partial Content", headers: headers, body: sliced };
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
    parseByteRange,
    createRangeResponse,
    isLocalConfigPath,
    createOfflineConfigLocalResponse,
    extractManifestAssetUrls,
    cacheUrlsInBatches,
    cacheOptionalAssets,
    precacheAll,
    cleanupStaleCaches,
  };
}
