(() => {
  "use strict";

  const namespace = "http://www.w3.org/2000/svg";
  const motion = matchMedia("(prefers-reduced-motion: reduce)");
  const saveData = navigator.connection?.saveData;
  const stageDuration = 2400;
  const completeDuration = 3600;
  const manualPauseDuration = 6000;
  const svgElement = (tag, attributes) => {
    const node = document.createElementNS(namespace, tag);
    Object.entries(attributes || {}).forEach(([key, value]) => node.setAttribute(key, String(value)));
    return node;
  };

  document.querySelectorAll("[data-flow]").forEach((figure) => {
    const name = figure.dataset.flow;
    const config = (window.DUOEDIT_FLOWS || {})[name];
    if (!config || !config.stages.length) return;
    const diagram = figure.querySelector(".flow-diagram");
    const stageLabel = figure.querySelector(".flow-stage");
    const description = figure.querySelector(".flow-description");
    const previousButton = figure.querySelector("[data-flow-prev]");
    const nextButton = figure.querySelector("[data-flow-next]");
    const prefix = `flow-${name}-`;
    let index = 0;
    let remaining = stageDuration;
    let deadline = 0;
    let timer = 0;
    let visible = false;
    let loaded = false;
    let loading = false;
    let modules = [];
    let running = false;
    let descriptionWidth = 0;

    function reserveDescriptionSpace() {
      const width = Math.round(description.getBoundingClientRect().width);
      if (!width || width === descriptionWidth) return;
      descriptionWidth = width;
      const probes = config.stages.map((stage) => {
        const probe = description.cloneNode(false);
        probe.removeAttribute("id");
        probe.setAttribute("aria-hidden", "true");
        probe.style.cssText = `position:absolute;visibility:hidden;pointer-events:none;min-height:0;height:auto;width:${width}px`;
        probe.textContent = stage.description;
        return probe;
      });
      // Append all text variants before measuring, avoiding a forced layout
      // for every caption while keeping the figure's height stable.
      figure.append(...probes);
      const height = Math.max(...probes.map((probe) => Math.ceil(probe.getBoundingClientRect().height)));
      description.style.minHeight = `${height}px`;
      probes.forEach((probe) => probe.remove());
    }

    function selectStage(next) {
      index = next;
      const stage = config.stages[index];
      figure.dataset.stage = String(index);
      figure.dataset.complete = String(index === config.stages.length - 1);
      description.textContent = stage.description;
      window.DuoWordmark.setText(stageLabel, stage.title);
      if (previousButton) {
        previousButton.disabled = !loaded || index === 0;
        previousButton.hidden = previousButton.disabled;
      }
      if (nextButton) {
        nextButton.disabled = !loaded || index === config.stages.length - 1;
        nextButton.hidden = nextButton.disabled;
      }
      modules.forEach(({ node, step }) => {
        node.dataset.flowVisible = String(step <= index);
      });
    }

    function duration() {
      return index === config.stages.length - 1
        ? completeDuration
        : config.stages[index].duration || stageDuration;
    }

    function schedule() {
      deadline = performance.now() + remaining;
      timer = setTimeout(() => {
        timer = 0;
        if (!running) return;
        selectStage((index + 1) % config.stages.length);
        remaining = duration();
        schedule();
      }, remaining);
    }

    function update() {
      const shouldRun = loaded && visible && !motion.matches && !document.hidden;
      if (shouldRun && !running) {
        running = true;
        schedule();
      } else if (!shouldRun && running) {
        running = false;
        clearTimeout(timer);
        timer = 0;
        remaining = Math.max(0, deadline - performance.now());
      }
      figure.dataset.playing = String(running);
    }

    function stepBy(direction) {
      const next = index + direction;
      // Manual navigation stops at the boundaries; automatic playback loops.
      if (!loaded || next < 0 || next >= config.stages.length) return;
      const focusedButton = document.activeElement;
      clearTimeout(timer);
      timer = 0;
      running = false;
      selectStage(next);
      // Keep keyboard focus within the controls when the clicked arrow hides.
      if (focusedButton === previousButton && previousButton.hidden && nextButton && !nextButton.disabled) {
        nextButton.focus({ preventScroll: true });
      } else if (focusedButton === nextButton && nextButton.hidden && previousButton && !previousButton.disabled) {
        previousButton.focus({ preventScroll: true });
      }
      // Every manual step starts a fresh reading interval. Auto-play resumes
      // forwards from this step; visibility and reduced-motion still apply.
      remaining = manualPauseDuration;
      update();
    }

    function changeMotion() {
      // Reduced motion always exposes the entire scientific figure.
      // Re-enabling animation starts a fresh reveal from the first module.
      if (running) {
        clearTimeout(timer);
        timer = 0;
        running = false;
      }
      figure.dataset.playing = "false";
      selectStage(motion.matches ? config.stages.length - 1 : 0);
      remaining = duration();
      update();
    }

    async function load() {
      if (loaded || loading) return;
      loading = true;
      const fallback = diagram.querySelector("img[data-src]");
      if (fallback && !fallback.getAttribute("src")) fallback.src = fallback.dataset.src;
      try {
        const response = await fetch(figure.dataset.svg);
        if (!response.ok) throw new Error("Figure could not be loaded");
        const documentSvg = new DOMParser().parseFromString(await response.text(), "image/svg+xml");
        if (documentSvg.querySelector("parsererror") || documentSvg.documentElement.localName !== "svg") {
          throw new Error("Invalid SVG");
        }
        const svg = document.importNode(documentSvg.documentElement, true);
        // The original diagrams reuse marker IDs. Give each inline SVG its own IDs.
        const ids = new Map();
        svg.querySelectorAll("[id]").forEach((node) => {
          ids.set(node.id, prefix + node.id);
          node.id = prefix + node.id;
        });
        svg.querySelectorAll("*").forEach((node) => {
          [...node.attributes].forEach((attribute) => {
            let value = attribute.value.replace(/url\(\s*['"]?#([^)'"\s]+)['"]?\s*\)/g,
              (match, id) => ids.has(id) ? `url(#${ids.get(id)})` : match);
            if (value.startsWith("#") && ids.has(value.slice(1))) value = "#" + ids.get(value.slice(1));
            if (value !== attribute.value) node.setAttributeNS(attribute.namespaceURI, attribute.name, value);
          });
        });
        svg.classList.add("flow-vector");
        svg.setAttribute("aria-hidden", "true");
        svg.setAttribute("focusable", "false");
        const nativeModules = [...svg.querySelectorAll("[data-flow-step]")];
        if (!nativeModules.length || nativeModules.some((node) => {
          const step = Number(node.dataset.flowStep);
          return !Number.isInteger(step) || step < 0 || step >= config.stages.length ||
            node.parentElement?.closest("[data-flow-step]");
        })) throw new Error("Invalid figure module sequence");
        modules = nativeModules.map((node) => {
          const step = Number(node.dataset.flowStep);
          // Animate a wrapper so the original artwork's opacity, transforms,
          // clip paths, images, text, and connector markers stay unchanged.
          const wrapper = svgElement("g", {
            class: "flow-module",
            "data-flow-step": step,
            "data-flow-visible": String(step <= index)
          });
          node.removeAttribute("data-flow-step");
          node.replaceWith(wrapper);
          wrapper.append(node);
          return { node: wrapper, step };
        });
        diagram.replaceChildren(svg);
        loaded = true;
        figure.dataset.loaded = "true";
        selectStage(motion.matches ? config.stages.length - 1 : index);
        remaining = duration();
        update();
      } catch {
        // Keep the complete static preview if the animated SVG is unavailable.
        figure.dataset.loaded = "false";
        update();
      } finally {
        loading = false;
      }
    }

    previousButton?.addEventListener("click", () => stepBy(-1));
    nextButton?.addEventListener("click", () => stepBy(1));
    document.addEventListener("visibilitychange", update);
    motion.addEventListener("change", changeMotion);
    if ("IntersectionObserver" in window) {
      const nearObserver = new IntersectionObserver((entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          load();
          nearObserver.disconnect();
        }
      }, { rootMargin: saveData ? "0px" : "500px 0px" });
      nearObserver.observe(diagram);
      new IntersectionObserver((entries) => {
        visible = entries.some((entry) => entry.isIntersecting && entry.intersectionRatio >= 0.08);
        update();
      }, { threshold: 0.08 }).observe(diagram);
    } else {
      visible = true;
      load();
    }
    selectStage(motion.matches ? config.stages.length - 1 : 0);
    reserveDescriptionSpace();
    if ("ResizeObserver" in window) new ResizeObserver(reserveDescriptionSpace).observe(description);
    else window.addEventListener("resize", reserveDescriptionSpace);
    update();
  });
})();
