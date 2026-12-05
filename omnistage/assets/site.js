(() => {
  "use strict";
  const links = [...document.querySelectorAll(".nav-links a")];
  const sections = links.map(link => document.querySelector(link.hash)).filter(Boolean);
  let scheduled = false;
  const update = () => {
    scheduled = false;
    let active = "";
    for (const section of sections) {
      if (section.getBoundingClientRect().top <= 160) active = section.id;
    }
    links.forEach(link => {
      if (link.hash === `#${active}`) link.setAttribute("aria-current", "location");
      else link.removeAttribute("aria-current");
    });
  };
  addEventListener("scroll", () => {
    if (!scheduled) { scheduled = true; requestAnimationFrame(update); }
  }, {passive: true});
  update();
})();
