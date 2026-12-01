(() => {
  "use strict";
  const key = "duoedit-theme";
  const choices = ["auto", "light", "dark"];
  const system = matchMedia("(prefers-color-scheme: dark)");
  let mode = "auto";
  try {
    const saved = localStorage.getItem(key);
    if (choices.includes(saved)) mode = saved;
  } catch {}

  function apply() {
    const theme = mode === "auto" ? (system.matches ? "dark" : "light") : mode;
    const next = choices[(choices.indexOf(mode) + 1) % choices.length];
    const currentLabel = mode === "auto" ? `Auto (system ${theme})` : mode === "light" ? "Light" : "Dark";
    const nextLabel = next === "auto" ? "Auto, following the system" : next === "light" ? "Light" : "Dark";
    const label = `Color theme: ${currentLabel}. Switch to ${nextLabel}.`;
    document.documentElement.dataset.theme = theme;
    document.documentElement.dataset.themeMode = mode;
    document.documentElement.style.colorScheme = theme;
    document.querySelector('meta[name="theme-color"]')?.setAttribute("content", theme === "dark" ? "#10131a" : "#ffffff");
    document.querySelectorAll("[data-theme-toggle]").forEach((button) => {
      button.setAttribute("aria-label", label);
      button.setAttribute("title", label);
    });
  }

  apply();
  system.addEventListener("change", () => { if (mode === "auto") apply(); });
  window.addEventListener("storage", (event) => {
    if (event.key !== key && event.key !== null) return;
    mode = choices.includes(event.newValue) ? event.newValue : "auto";
    apply();
  });
  document.addEventListener("DOMContentLoaded", () => {
    document.querySelectorAll("[data-theme-toggle]").forEach((button) => {
      button.addEventListener("click", () => {
        mode = choices[(choices.indexOf(mode) + 1) % choices.length];
        try { localStorage.setItem(key, mode); } catch {}
        apply();
      });
    });
    apply();
  });
})();
