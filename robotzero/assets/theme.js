(() => {
  "use strict";
  const key = "robotzero-theme";
  const modes = ["auto", "light", "dark"];
  const labels = { auto: "Auto", light: "Light", dark: "Dark" };
  const root = document.documentElement;
  const systemTheme = window.matchMedia("(prefers-color-scheme: dark)");
  let preference = "auto";

  try {
    const saved = window.localStorage.getItem(key);
    if (modes.includes(saved)) preference = saved;
  } catch (_) {
    // Private browsing can make storage unavailable; switching still works.
  }

  function applyTheme() {
    const resolved = preference === "auto"
      ? (systemTheme.matches ? "dark" : "light")
      : preference;
    root.dataset.themePreference = preference;
    root.dataset.theme = resolved;
    root.style.colorScheme = resolved;
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute("content", resolved === "dark" ? "#10131d" : "#ffffff");
    document.querySelectorAll(".theme-toggle").forEach((button) => {
      const next = modes[(modes.indexOf(preference) + 1) % modes.length];
      button.setAttribute("aria-label", `${labels[preference]} color theme. Switch to ${labels[next]}.`);
      button.setAttribute("title", `Theme: ${labels[preference]}`);
      button.querySelectorAll("[data-theme-icon]").forEach((icon) => {
        icon.toggleAttribute("hidden", icon.dataset.themeIcon !== preference);
      });
    });
  }

  function cycleTheme() {
    preference = modes[(modes.indexOf(preference) + 1) % modes.length];
    try {
      window.localStorage.setItem(key, preference);
    } catch (_) {
      // Retain the selection for this page even when persistence is blocked.
    }
    applyTheme();
  }

  // This script runs in <head>, before styles and content, to avoid a theme flash.
  applyTheme();

  function connectButtons() {
    document.querySelectorAll(".theme-toggle").forEach((button) => {
      button.addEventListener("click", cycleTheme);
    });
    applyTheme();
  }
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", connectButtons, { once: true });
  } else {
    connectButtons();
  }

  const followSystem = () => {
    if (preference === "auto") applyTheme();
  };
  if (systemTheme.addEventListener) systemTheme.addEventListener("change", followSystem);
  else systemTheme.addListener(followSystem);

  window.addEventListener("storage", (event) => {
    if (event.key !== key && event.key !== null) return;
    preference = modes.includes(event.newValue) ? event.newValue : "auto";
    applyTheme();
  });
})();
