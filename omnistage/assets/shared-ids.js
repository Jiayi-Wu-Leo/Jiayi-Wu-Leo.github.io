(() => {
  "use strict";

  const duration = 1300;
  const stagger = 60;
  const svgNamespace = "http://www.w3.org/2000/svg";
  const controllers = typeof WeakMap === "function" ? new WeakMap() : null;
  const supportsAnimationFrame = typeof window.requestAnimationFrame === "function"
    && typeof window.cancelAnimationFrame === "function";
  const requestFrame = supportsAnimationFrame
    ? callback => window.requestAnimationFrame(callback)
    : callback => window.setTimeout(callback, 16);
  const cancelFrame = supportsAnimationFrame
    ? handle => window.cancelAnimationFrame(handle)
    : handle => window.clearTimeout(handle);

  function create(element) {
    if (!element || !element.classList) return { select() {} };
    if (controllers && controllers.has(element)) return controllers.get(element);

    const reducedMotion = typeof window.matchMedia === "function"
      ? window.matchMedia("(prefers-reduced-motion: reduce)")
      : { matches: false };
    let scene = null;
    let pending = false;
    let connecting = false;
    let visible = false;
    let pageActive = true;
    let frame = null;
    let finishTimer = null;
    let generation = 0;
    let palette = [];
    let foregroundCount = 0;
    let backgroundCount = 0;
    let verticalLanes = [];
    let horizontalLanes = [];

    const bridge = typeof element.querySelector === "function"
      ? element.querySelector(".shared-id-bridge")
      : null;
    const verticalGroup = bridge && bridge.querySelector(".shared-id-vertical");
    const horizontalGroup = bridge && bridge.querySelector(".shared-id-horizontal");
    const hasBridge = Boolean(verticalGroup && horizontalGroup);

    function normalizePalette(colors) {
      if (!Array.isArray(colors)) return [];
      const normalized = Array.from(colors, color => color === null
        ? null : typeof color === "string" ? color.trim() : "");
      if (normalized.some(color => color !== null && !color)) return [];
      const foregroundColors = normalized.filter(color => color !== null);
      if (window.CSS && typeof window.CSS.supports === "function") {
        if (foregroundColors.some(color => !window.CSS.supports("color", color))) return [];
      } else if (foregroundColors.length) {
        const style = document.createElement("span").style;
        for (const color of foregroundColors) {
          style.color = "";
          style.color = color;
          if (!style.color) return [];
        }
      }
      return normalized;
    }

    function makeLane({ color, referenceIndex, groupIndex }) {
      const background = color === null;
      const group = document.createElementNS(svgNamespace, "g");
      group.setAttribute("class", `shared-id-lane ${background
        ? "shared-id-background-lane" : "shared-id-foreground"}`);
      group.setAttribute("data-reference-index", referenceIndex);
      if (!background) group.style.setProperty("--id-color", color);
      group.style.setProperty("--id-delay", `${referenceIndex * stagger}ms`);
      const paths = ["track", "line", "pulse"].map(kind => {
        const path = document.createElementNS(svgNamespace, "path");
        path.setAttribute("class", `shared-id-${kind}`);
        if (kind !== "track") path.setAttribute("pathLength", "1");
        group.appendChild(path);
        return path;
      });
      const nodes = ["start", "end"].map(kind => {
        const node = document.createElementNS(svgNamespace, "circle");
        node.setAttribute("class", `shared-id-endpoint shared-id-${kind}`);
        node.setAttribute("r", background ? "3.5" : "2.5");
        group.appendChild(node);
        return node;
      });
      return { group, paths, nodes, background, groupIndex };
    }

    function positionLane(lane, path, startX, startY, endX, endY) {
      lane.paths.forEach(item => item.setAttribute("d", path));
      lane.nodes[0].setAttribute("cx", startX);
      lane.nodes[0].setAttribute("cy", startY);
      lane.nodes[1].setAttribute("cx", endX);
      lane.nodes[1].setAttribute("cy", endY);
    }

    function sizeBridge() {
      if (!hasBridge) return;
      const { width, height } = element.getBoundingClientRect();
      if (!(width > 0 && height > 0)) return;
      bridge.setAttribute("viewBox", `0 0 ${width} ${height}`);
      const foregroundSpan = Math.max(0, foregroundCount - 1) * 12;
      const backgroundSpan = Math.max(0, backgroundCount - 1) * 12;
      const foregroundWidth = foregroundCount ? 76 + foregroundSpan : 0;
      const backgroundWidth = backgroundCount ? 78 + backgroundSpan : 0;
      const gap = foregroundCount && backgroundCount ? 20 : 0;
      const start = (width - foregroundWidth - gap - backgroundWidth) / 2;
      const backgroundLabel = start + foregroundWidth + gap;
      element.style.setProperty("--shared-id-label-x", `${start}px`);
      element.style.setProperty("--background-label-x", `${backgroundLabel}px`);
      verticalLanes.forEach(lane => {
        const first = lane.background ? backgroundLabel + 74 : start + 73;
        const x = first + lane.groupIndex * 12;
        positionLane(lane, `M${x} 0V${height}`, x, 0, x, height);
      });
      const foregroundHalf = Math.max(0, foregroundCount - 1) * 3;
      const foregroundDepth = foregroundCount ? 16 + (foregroundCount - 1) * 5 : 0;
      const backgroundInnerDepth = foregroundCount ? foregroundDepth + 28 : 16;
      horizontalLanes.forEach(lane => {
        const offset = lane.background
          ? -foregroundHalf - 16 - (backgroundCount - 1 - lane.groupIndex) * 8
          : (lane.groupIndex - (foregroundCount - 1) / 2) * 6;
        const start = width / 4 + offset;
        const end = width * 3 / 4 - offset;
        const depth = lane.background
          ? backgroundInnerDepth + (backgroundCount - 1 - lane.groupIndex) * 8
          : 16 + (foregroundCount - 1 - lane.groupIndex) * 5;
        const radius = Math.min(6, depth / 3);
        const path = `M${start} 0V${depth - radius}`
          + `Q${start} ${depth} ${start + radius} ${depth}`
          + `H${end - radius}Q${end} ${depth} ${end} ${depth - radius}V0`;
        positionLane(lane, path, start, 0, end, 0);
      });
    }

    function renderPalette() {
      const count = palette.length;
      foregroundCount = palette.filter(color => color !== null).length;
      backgroundCount = count - foregroundCount;
      const foregroundDepth = foregroundCount ? 16 + (foregroundCount - 1) * 5 : 0;
      const backgroundInnerDepth = foregroundCount ? foregroundDepth + 28 : 16;
      const backgroundDepth = backgroundCount
        ? backgroundInnerDepth + (backgroundCount - 1) * 8 : 0;
      element.style.setProperty("--shared-id-label-y", `${foregroundDepth + 6}px`);
      element.style.setProperty("--background-label-y", `${backgroundDepth + 6}px`);
      element.style.setProperty("--shared-id-mobile-height", `${(backgroundCount ? backgroundDepth : foregroundDepth) + 22}px`);
      element.setAttribute("data-ref-count", count);
      element.setAttribute("data-foreground-count", foregroundCount);
      element.setAttribute("data-background-count", backgroundCount);
      element.setAttribute("aria-label", count
        ? `${foregroundCount} foreground connection${foregroundCount === 1 ? "" : "s"} and ${backgroundCount} separate background connection${backgroundCount === 1 ? "" : "s"} between the appearance and geometry windows.`
        : "No reference connections for this scene.");
      if (!hasBridge) return;
      let foregroundIndex = 0;
      let backgroundIndex = 0;
      const references = palette.map((color, referenceIndex) => ({
        color,
        referenceIndex,
        groupIndex: color === null ? backgroundIndex++ : foregroundIndex++
      }));
      verticalLanes = references.map(makeLane);
      horizontalLanes = references.map(makeLane);
      verticalGroup.replaceChildren(...verticalLanes.map(lane => lane.group));
      horizontalGroup.replaceChildren(...horizontalLanes.map(lane => lane.group));
      sizeBridge();
    }

    renderPalette();
    if (hasBridge) {
      if (typeof window.ResizeObserver === "function") {
        new window.ResizeObserver(sizeBridge).observe(element);
      } else {
        window.addEventListener("resize", sizeBridge, { passive: true });
      }
    }

    function updateState() {
      if (!element.dataset) return;
      element.dataset.connectionState = connecting
        ? "connecting"
        : pending ? "pending" : "static";
    }

    function cancelActivity() {
      generation += 1;
      if (frame !== null) cancelFrame(frame);
      if (finishTimer !== null) window.clearTimeout(finishTimer);
      frame = null;
      finishTimer = null;
      connecting = false;
      element.classList.remove("is-connecting");
      updateState();
    }

    function canAnimate() {
      return pageActive
        && !document.hidden
        && document.visibilityState !== "hidden"
        && !reducedMotion.matches
        && visible;
    }

    function reconcile() {
      if (reducedMotion.matches) pending = false;
      if (!canAnimate()) {
        cancelActivity();
        return;
      }
      if (!pending || connecting || frame !== null) return;

      const current = generation;
      frame = requestFrame(() => {
        if (current !== generation) return;
        frame = null;
        if (!pending) return;
        if (!canAnimate()) {
          reconcile();
          return;
        }

        frame = requestFrame(() => {
          if (current !== generation) return;
          frame = null;
          if (!pending) return;
          if (!canAnimate()) {
            reconcile();
            return;
          }

          pending = false;
          connecting = true;
          element.classList.add("is-connecting");
          updateState();
          finishTimer = window.setTimeout(() => {
            if (current !== generation) return;
            finishTimer = null;
            connecting = false;
            element.classList.remove("is-connecting");
            updateState();
          }, duration + Math.max(0, palette.length - 1) * stagger);
        });
      });
    }

    function checkViewport() {
      if (element.isConnected === false) {
        visible = false;
      } else {
        const bounds = element.getBoundingClientRect();
        const width = window.innerWidth || document.documentElement.clientWidth;
        const height = window.innerHeight || document.documentElement.clientHeight;
        visible = bounds.width > 0
          && bounds.height > 0
          && bounds.bottom > 0
          && bounds.top < height
          && bounds.right > 0
          && bounds.left < width;
      }
      reconcile();
    }

    const usesObserver = typeof window.IntersectionObserver === "function";
    if (usesObserver) {
      const observer = new window.IntersectionObserver(entries => {
        entries.forEach(entry => {
          if (entry.target !== element) return;
          visible = typeof entry.isIntersecting === "boolean"
            ? entry.isIntersecting
            : entry.intersectionRatio > 0;
        });
        reconcile();
      });
      observer.observe(element);
    } else {
      window.addEventListener("scroll", checkViewport, { passive: true });
      window.addEventListener("resize", checkViewport, { passive: true });
      checkViewport();
    }

    function refresh() {
      if (usesObserver) reconcile();
      else checkViewport();
    }

    document.addEventListener("visibilitychange", refresh);
    window.addEventListener("pagehide", () => {
      pageActive = false;
      cancelActivity();
    });
    window.addEventListener("pageshow", () => {
      pageActive = true;
      refresh();
    });
    if (typeof reducedMotion.addEventListener === "function") {
      reducedMotion.addEventListener("change", refresh);
    } else if (typeof reducedMotion.addListener === "function") {
      reducedMotion.addListener(refresh);
    }

    const controller = {
      select(sceneId, refColors, replay = false) {
        if (sceneId === null || typeof sceneId === "undefined") return;
        const nextScene = String(sceneId);
        const nextPalette = normalizePalette(refColors);
        const samePalette = palette.length === nextPalette.length
          && palette.every((color, index) => color === nextPalette[index]);
        if (scene === nextScene && samePalette && !replay) return;

        cancelActivity();
        scene = nextScene;
        if (!samePalette) {
          palette = nextPalette;
          renderPalette();
        }
        pending = hasBridge && palette.length > 0 && !reducedMotion.matches;
        if (element.dataset) element.dataset.scene = scene;
        updateState();
        refresh();
      }
    };

    if (controllers) controllers.set(element, controller);
    updateState();
    return controller;
  }

  window.OmniStageSharedIds = { create };
})();
