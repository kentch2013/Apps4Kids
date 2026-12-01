(function (root, factory) {
  const api = factory(root);
  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  }
  if (root) {
    root.Apps4KidsCritters = api;
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function (root) {
  "use strict";
  if (typeof require === "function") {
    return require("../../shared/critters.js");
  }
  return root && root.Apps4KidsSharedCritters ? root.Apps4KidsSharedCritters : {};
});
