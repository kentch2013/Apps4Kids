(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory(root);
  } else {
    root.Apps4KidsOfflineCache = factory(root);
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function (root) {
  "use strict";

  const VersionMod =
    (root && root.Apps4KidsVersion) ||
    (typeof require === "function" ? require("../version.js") : null);

  const REQUIRED_SHELL_URLS = [
    "./index.html",
    "./core/shell.css",
    "./games/whack-a-mole/styles.css",
    "./games/stepping-stones/styles.css",
    "./games/memory-match/styles.css",
    "./games/fact-bubble-shooter/styles.css",
    "./games/sequence-snake/styles.css",
    "./games/rhythm-match/styles.css",
    "./core/version.js",
    "./core/audio/audio-engine.js",
    "./core/voice/voice-controller.js",
    "./core/shell/registry.js",
    "./core/shell/offline-cache.js",
    "./core/shell/host.js",
    "./launcher.js",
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
    "./spike-voice/index.html",
  ];

  const OPTIONAL_VOSK_URLS = [
    "./spike-voice/vendor/vosk/vosk.js",
    "./spike-voice/vendor/vosk/vosk-model-small-en-us-0.15.tar.gz",
  ];

  function resolveHref(rel, baseHref) {
    const base =
      baseHref ||
      (root && root.location && root.location.href) ||
      (typeof window !== "undefined" && window.location && window.location.href) ||
      "";
    return base ? new URL(rel, base).href : rel;
  }

  function collectExpectedAssetUrls(manifest, baseHref) {
    const urls = [];
    const seen = new Set();
    if (!manifest || typeof manifest !== "object") return urls;

    function addRel(rel) {
      if (!rel || typeof rel !== "string") return;
      if (/^https?:\/\//i.test(rel) || rel.startsWith("//")) return;
      const abs = resolveHref("../" + rel.replace(/^\/+/, ""), baseHref);
      if (!seen.has(abs)) {
        seen.add(abs);
        urls.push(abs);
      }
    }

    if (manifest.sfx && typeof manifest.sfx === "object") {
      Object.keys(manifest.sfx).forEach(function (k) {
        if (manifest.sfx[k] && manifest.sfx[k].path) addRel(manifest.sfx[k].path);
      });
    }
    if (manifest.prompts && typeof manifest.prompts === "object") {
      Object.keys(manifest.prompts).forEach(function (k) {
        if (manifest.prompts[k] && manifest.prompts[k].path) addRel(manifest.prompts[k].path);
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

  async function verifyOfflineCacheReady(options) {
    const opts = options || {};
    const cachesApi =
      opts.cachesObj || (typeof caches !== "undefined" ? caches : null);
    if (!cachesApi || typeof cachesApi.open !== "function") {
      return { shellReady: false, voskCached: false };
    }
    const cacheName =
      opts.cacheName || (VersionMod && VersionMod.SW_CACHE_NAME) || "apps4kids-webpoc-v32";
    const baseHref = opts.baseHref;
    const requiredShell = opts.requiredShellUrls || REQUIRED_SHELL_URLS;
    const optionalVosk = opts.optionalVoskUrls || OPTIONAL_VOSK_URLS;

    const cache = await cachesApi.open(cacheName);
    const manifestUrl = resolveHref("../assets/manifest.json", baseHref);
    const manifestRes = await cache.match(manifestUrl);
    if (!manifestRes) return { shellReady: false, voskCached: false };
    const manifest = await manifestRes.json();
    const expectedUrls = collectExpectedAssetUrls(manifest, baseHref);
    if (expectedUrls.length === 0) return { shellReady: false, voskCached: false };
    const cachedKeys = await cache.keys();
    const cachedSet = new Set(
      cachedKeys.map(function (req) {
        return req.url;
      })
    );
    const shellValid = requiredShell.every(function (rel) {
      return cachedSet.has(resolveHref(rel, baseHref));
    });
    const manifestValid = expectedUrls.every(function (url) {
      return cachedSet.has(url);
    });
    const voskCached = optionalVosk.every(function (rel) {
      return cachedSet.has(resolveHref(rel, baseHref));
    });
    return {
      shellReady: shellValid && manifestValid,
      voskCached: voskCached,
    };
  }

  function registerServiceWorker(options) {
    const opts = options || {};
    const swStatusEl = opts.swStatusEl || null;
    const nav = opts.navigatorObj || (typeof navigator !== "undefined" ? navigator : null);

    function setStatus(text) {
      if (swStatusEl) {
        swStatusEl.textContent = text;
      }
    }

    if (!nav || !("serviceWorker" in nav) || !nav.serviceWorker) {
      setStatus("Offline cache unavailable");
      return;
    }
    setStatus("Caching offline pack...");

    function refreshOfflineStatus() {
      return verifyOfflineCacheReady(opts).then(function (status) {
        if (!status || !status.shellReady) {
          setStatus("Caching offline pack...");
        } else if (status.voskCached) {
          setStatus("Ready for Airplane Mode (Vosk cached)");
        } else {
          setStatus("Ready for Airplane Mode (dry-run only)");
        }
      });
    }

    if (typeof nav.serviceWorker.addEventListener === "function") {
      nav.serviceWorker.addEventListener("controllerchange", function () {
        refreshOfflineStatus().catch(function () {});
      });
    }

    nav.serviceWorker
      .register("./sw.js", { scope: "/" })
      .catch(function () {
        return nav.serviceWorker.register("./sw.js");
      })
      .then(function () {
        return nav.serviceWorker.ready;
      })
      .then(refreshOfflineStatus)
      .catch(function () {
        setStatus("Local session");
      });
  }

  return {
    REQUIRED_SHELL_URLS: REQUIRED_SHELL_URLS,
    OPTIONAL_VOSK_URLS: OPTIONAL_VOSK_URLS,
    collectExpectedAssetUrls: collectExpectedAssetUrls,
    verifyOfflineCacheReady: verifyOfflineCacheReady,
    registerServiceWorker: registerServiceWorker,
  };
});
