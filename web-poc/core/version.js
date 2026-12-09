(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory(root);
  } else {
    root.Apps4KidsVersion = factory(root);
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  const APP_VERSION = "0.1.0";
  const SW_CACHE_PREFIX = "apps4kids-webpoc-";
  const SW_CACHE_NAME = "apps4kids-webpoc-v32";

  function getSwTag(cacheName) {
    const match = String(cacheName || "").match(/-(v\d+)$/);
    return match ? match[1] : "sw";
  }

  function formatVersionBadge(appVersion, cacheName) {
    const ver = appVersion || APP_VERSION;
    const swTag = getSwTag(cacheName || SW_CACHE_NAME);
    return "v" + ver + " \u00b7 SW " + swTag;
  }

  return {
    APP_VERSION: APP_VERSION,
    SW_CACHE_PREFIX: SW_CACHE_PREFIX,
    SW_CACHE_NAME: SW_CACHE_NAME,
    getSwTag: getSwTag,
    formatVersionBadge: formatVersionBadge,
  };
});
