(() => {
  "use strict";

  const cards = Array.from(document.querySelectorAll(".core-idea, .core-feature"));
  if (!cards.length || typeof window.IntersectionObserver !== "function") return;
  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
  if (reducedMotion.matches) return;

  let observer;
  const showAll = () => {
    observer?.disconnect();
    cards.forEach((card) => {
      card.classList.remove("core-entering");
      card.style.removeProperty("--reveal-delay");
    });
  };

  try {
    observer = new window.IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        if (!entry.isIntersecting) return;
        observer.unobserve(entry.target);
        entry.target.classList.add("core-entering");
        entry.target.addEventListener("animationend", () => {
          entry.target.classList.remove("core-entering");
        }, { once: true });
      });
    }, { threshold: 0 });

    // Waiting cards stay fully visible, even if no observer callback ever arrives.
    cards.forEach((card) => {
      const index = Array.from(card.parentElement.children).indexOf(card);
      card.style.setProperty("--reveal-delay", `${index * 180}ms`);
      observer.observe(card);
    });
  } catch {
    showAll();
    return;
  }

  const onMotionChange = (event) => {
    if (event.matches) showAll();
  };
  if (reducedMotion.addEventListener) reducedMotion.addEventListener("change", onMotionChange);
  else reducedMotion.addListener?.(onMotionChange);
  window.addEventListener("beforeprint", showAll, { once: true });
})();
