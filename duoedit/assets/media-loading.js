(function () {
  "use strict";

  const pending = new WeakMap();
  const margin = navigator.connection?.saveData ? 0 : innerWidth <= 700 ? 200 : 400;
  const observer = "IntersectionObserver" in window
    ? new IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        if (!entry.isIntersecting) return;
        const activate = pending.get(entry.target);
        pending.delete(entry.target);
        observer.unobserve(entry.target);
        if (activate) activate();
      });
    }, { rootMargin: `${margin}px` })
    : null;

  function near(node, activate) {
    if (!observer) {
      activate();
      return function () {};
    }
    pending.set(node, activate);
    observer.observe(node);
    return () => {
      pending.delete(node);
      observer.unobserve(node);
    };
  }

  function image(node, source) {
    node.decoding = "async";
    // Geometry is reserved by the caller. A shared observer keeps distant
    // images from competing with the hero, including horizontal filmstrips.
    return near(node, () => { node.src = source; });
  }

  function reference(source) {
    return source.replace(/^videos\//, "assets/references/").replace(/\.png$/, ".webp");
  }

  window.DuoMedia = { near, image, reference };
})();
