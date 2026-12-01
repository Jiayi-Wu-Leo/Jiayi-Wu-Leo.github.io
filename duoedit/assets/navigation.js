(() => {
  "use strict";
  const dock = document.querySelector(".page-dock");
  const strip = dock?.querySelector(".dock-links");
  if (!strip) return;
  const entries = [...strip.querySelectorAll(".dock-link")].map((link) => ({
    link,
    section: document.getElementById(link.hash.slice(1))
  })).filter(({ section }) => section);
  if (!entries.length) return;
  let current = entries[0].link;
  let frame = 0;
  let interacting = false;
  let pendingReveal = false;
  let scrollEndTimer = 0;
  let resized = false;

  function revealCurrent() {
    if (interacting) {
      pendingReveal = true;
      return;
    }
    pendingReveal = false;
    if (strip.querySelector(":focus-visible")) return;
    const bounds = current.getBoundingClientRect();
    const viewport = strip.getBoundingClientRect();
    if (bounds.left < viewport.left || bounds.right > viewport.right) {
      // Move only the navigation strip, never the page or keyboard focus.
      strip.scrollLeft += bounds.left + bounds.width / 2 - viewport.left - viewport.width / 2;
    }
  }

  function update() {
    frame = 0;
    // Read only on scroll/resize; there is no continuously running animation.
    const threshold = dock.getBoundingClientRect().bottom + 40;
    let next = entries[0].link;
    entries.forEach(({ link, section }) => {
      if (section.getBoundingClientRect().top <= threshold) next = link;
    });
    if (window.scrollY + window.innerHeight >= document.documentElement.scrollHeight - 4) {
      next = entries[entries.length - 1].link;
    }
    const changed = next !== current;
    if (changed) {
      current.removeAttribute("aria-current");
      current = next;
      current.setAttribute("aria-current", "location");
    }
    if (changed || resized) {
      resized = false;
      revealCurrent();
    }
  }

  function requestUpdate() {
    if (!frame) frame = requestAnimationFrame(update);
  }

  // Keep native anchors and browser history. Section jumps therefore leave
  // the selected video examples and their sliders untouched.
  window.addEventListener("scroll", requestUpdate, { passive: true });
  window.addEventListener("resize", () => {
    resized = true;
    requestUpdate();
  }, { passive: true });
  window.addEventListener("hashchange", requestUpdate);
  window.addEventListener("pageshow", requestUpdate);
  if ("ResizeObserver" in window) {
    new ResizeObserver(requestUpdate).observe(document.querySelector("main"));
  }
  strip.addEventListener("pointerdown", () => { interacting = true; }, { passive: true });
  const release = () => {
    interacting = false;
    if (pendingReveal) revealCurrent();
  };
  window.addEventListener("pointerup", release, { passive: true });
  window.addEventListener("pointercancel", release, { passive: true });
  strip.addEventListener("scroll", () => {
    // Let touch/trackpad navigation finish before following the active section.
    clearTimeout(scrollEndTimer);
    interacting = true;
    scrollEndTimer = setTimeout(release, 180);
  }, { passive: true });
  requestUpdate();
})();
