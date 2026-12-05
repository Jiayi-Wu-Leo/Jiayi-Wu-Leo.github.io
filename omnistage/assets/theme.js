(() => {
  "use strict";

  const root = document.documentElement;
  const storageKey = "omnistage-theme";
  const modes = ["auto", "light", "dark"];
  const labels = {light: "Light", dark: "Dark", auto: "Auto"};
  const colors = {light: "#f6f8fb", dark: "#111820"};
  const system = window.matchMedia("(prefers-color-scheme: dark)");
  const normalize = value => modes.includes(value) ? value : "auto";
  const nextMode = () => modes[(modes.indexOf(mode) + 1) % modes.length];
  let mode = "auto";

  try {
    mode = normalize(window.localStorage.getItem(storageKey));
  } catch {
  }

  function applyTheme() {
    const theme = mode === "auto" ? (system.matches ? "dark" : "light") : mode;
    root.dataset.theme = theme;
    root.dataset.themeMode = mode;
    root.style.colorScheme = theme;

    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.content = root.getAttribute(`data-theme-color-${theme}`) || colors[theme];

    document.querySelectorAll("[data-theme-toggle]").forEach(toggle => {
      const next = nextMode();
      toggle.setAttribute("aria-label", `Theme: ${labels[mode]}. Switch to ${labels[next]}.`);
      toggle.setAttribute("title", `${labels[mode]} · switch to ${labels[next]}`);
      toggle.querySelectorAll("[data-theme-icon]").forEach(icon => {
        icon.toggleAttribute("hidden", icon.dataset.themeIcon !== mode);
      });
    });
  }

  applyTheme();

  const onSystemChange = () => {
    if (mode === "auto") applyTheme();
  };
  if (system.addEventListener) system.addEventListener("change", onSystemChange);
  else system.addListener(onSystemChange);

  window.addEventListener("storage", event => {
    if (event.key !== storageKey && event.key !== null) return;
    mode = normalize(event.newValue);
    applyTheme();
  });

  function bindControls() {
    applyTheme();

    document.querySelectorAll("[data-theme-toggle]").forEach(toggle => {
      toggle.addEventListener("click", () => {
        mode = nextMode();
        applyTheme();
        try {
          window.localStorage.setItem(storageKey, mode);
        } catch {
        }
      });
    });
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", bindControls, {once: true});
  } else {
    bindControls();
  }
})();
