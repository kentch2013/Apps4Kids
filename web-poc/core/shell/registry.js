(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory(root);
  } else {
    root.Apps4KidsGameRegistry = factory(root);
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  function createRegistry() {
    const plugins = new Map();

    function register(plugin) {
      if (!plugin || typeof plugin !== "object") {
        throw new Error("Apps4KidsGameRegistry.register requires a plugin object");
      }
      if (typeof plugin.id !== "string" || plugin.id.trim().length === 0) {
        throw new Error("Apps4KidsGameRegistry.register requires a non-empty string plugin.id");
      }
      if (typeof plugin.createController !== "function") {
        throw new Error(
          'Apps4KidsGameRegistry.register("' +
            plugin.id +
            '") requires typeof plugin.createController === "function"'
        );
      }
      plugins.set(plugin.id, plugin);
      return plugin;
    }

    function get(gameId) {
      return plugins.has(gameId) ? plugins.get(gameId) : null;
    }

    function has(gameId) {
      return plugins.has(gameId);
    }

    function list() {
      return Array.from(plugins.values());
    }

    function unregister(gameId) {
      return plugins.delete(gameId);
    }

    function clear() {
      plugins.clear();
    }

    return {
      register: register,
      get: get,
      has: has,
      list: list,
      unregister: unregister,
      clear: clear,
    };
  }

  const defaultRegistry = createRegistry();

  return {
    createRegistry: createRegistry,
    register: defaultRegistry.register,
    get: defaultRegistry.get,
    has: defaultRegistry.has,
    list: defaultRegistry.list,
    unregister: defaultRegistry.unregister,
    clear: defaultRegistry.clear,
  };
});
