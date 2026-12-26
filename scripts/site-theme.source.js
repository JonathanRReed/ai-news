/* Theme boot. Runs before first paint so neither theme flashes. Stored choice wins, dark is the default. */
(function () {
  var KEY = "theme";
  var localChoice;
  function read() {
    if (localChoice) return localChoice;
    try {
      var saved = localStorage.getItem(KEY);
      if (saved === "light" || saved === "dark") return saved;
    } catch {
      // Storage can be blocked; fall through to the default theme.
    }
    return "dark";
  }
  function apply(theme) {
    var root = document.documentElement;
    root.dataset.theme = theme;
    root.classList.toggle("light", theme === "light");
    root.style.colorScheme = theme;
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute("content", theme === "light" ? "#f4f2ee" : "#0a0a0a");
  }
  // A theme swap recolors every element at once. Color transitions on links and buttons would
  // otherwise all start together, firing a transitionrun event per element and repainting the
  // page for each animation frame, which delays the frame that shows the new theme.
  // Transitions stay off for that one frame and come back once it has rendered.
  function withoutTransitions(change) {
    if (typeof requestAnimationFrame !== "function" || !document.head || !document.createElement) {
      change();
      return;
    }
    var pause = document.createElement("style");
    pause.textContent = "*,*::before,*::after{transition:none!important}";
    document.head.appendChild(pause);
    change();
    requestAnimationFrame(function () {
      setTimeout(function () { pause.remove(); }, 0);
    });
  }
  window.__ecoTheme = {
    get: function () { return document.documentElement.dataset.theme; },
    set: function (theme) {
      withoutTransitions(function () { apply(theme); });
      try {
        localStorage.setItem(KEY, theme);
        localChoice = undefined;
      } catch {
        localChoice = theme;
      }
    },
    toggle: function () {
      window.__ecoTheme.set(window.__ecoTheme.get() === "light" ? "dark" : "light");
    },
  };
  apply(read());
  window.addEventListener("pageshow", function (event) {
    if (event.persisted) withoutTransitions(function () { apply(read()); });
  });
  document.addEventListener("astro:after-swap", function () { apply(read()); });
})();
