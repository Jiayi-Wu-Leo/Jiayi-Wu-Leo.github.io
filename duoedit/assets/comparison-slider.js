(function () {
  "use strict";

  const mounted = new WeakMap();

  function mount(container, options) {
    if (!container || container.nodeType !== 1) {
      throw new TypeError("DuoSlider.mount requires a container element.");
    }
    const { input, output } = options || {};
    if (!input || !output || input.tagName !== "VIDEO" ||
        output.tagName !== "VIDEO" || input === output) {
      throw new TypeError("DuoSlider.mount requires two distinct video elements.");
    }
    if (mounted.has(container)) mounted.get(container).destroy();

    const doc = container.ownerDocument;
    const inputLabel = options.inputLabel || "Source";
    const outputLabel = options.outputLabel || "DuoEdit";
    const root = doc.createElement("div");
    root.className = "comparison-slider";
    root.style.aspectRatio = options.aspectRatio || "16 / 9";

    // Mark each original position so destroying the slider restores the DOM
    // without changing video sources, playback, or externally owned listeners.
    const placements = [input, output].map((video) => {
      const marker = video.parentNode ? doc.createComment("comparison video") : null;
      if (marker) video.parentNode.insertBefore(marker, video);
      const hadClass = video.classList.contains("comparison-video");
      video.classList.add("comparison-video");
      return { video, marker, hadClass };
    });

    function layer(video, side, label) {
      const element = doc.createElement("div");
      element.className = "comparison-layer comparison-" + side;
      const caption = doc.createElement("span");
      caption.className = "comparison-label comparison-label-" + side;
      window.DuoWordmark.setText(caption, label);
      element.append(video, caption);
      return element;
    }

    const divider = doc.createElement("span");
    divider.className = "comparison-divider";
    divider.setAttribute("aria-hidden", "true");
    const grip = doc.createElement("span");
    grip.className = "comparison-grip";
    const icon = doc.createElementNS("http://www.w3.org/2000/svg", "svg");
    icon.setAttribute("viewBox", "0 0 24 24");
    icon.setAttribute("focusable", "false");
    const arrows = doc.createElementNS("http://www.w3.org/2000/svg", "path");
    arrows.setAttribute("d", "m9 8-4 4 4 4m6-8 4 4-4 4");
    icon.append(arrows);
    grip.append(icon);
    divider.append(grip);

    const range = doc.createElement("input");
    range.type = "range";
    range.className = "comparison-range";
    range.min = "0";
    range.max = "100";
    range.step = "0.1";
    range.setAttribute("aria-label", options.label || "Compare source and result");
    range.setAttribute("aria-description",
      "Hover over the source or touch and hold to see edit annotations. Keyboard focus also shows annotations; Escape hides them.");
    const inputLayer = layer(input, "input", inputLabel);
    root.append(layer(output, "output", outputLabel), inputLayer, divider, range);
    container.append(root);

    let destroyed = false;
    let pointerId = null;
    let pointerType = "";
    let startValue = 50;
    let hovering = false;
    let hoverPosition = 0;
    let hoverPoint = null;
    let keyboardFocused = false;
    let overlayDismissed = false;
    let overlayIntent = false;
    let sharedOverlayVisible = false;
    let overlayOverride = null;
    const overlayListeners = new Set();
    const overlay = window.DuoSourceOverlay?.mount({ video: input, container: inputLayer });

    function refreshOverlay() {
      if (destroyed) return;
      const holding = pointerId !== null && pointerType !== "mouse";
      const overSource = hovering && hoverPosition <= Number(range.value) + 0.1;
      const intent = !overlayDismissed && (holding || overSource || keyboardFocused);
      if (intent !== overlayIntent) {
        overlayIntent = intent;
        overlayListeners.forEach((listener) => listener());
      }
      // Shared visibility must never become a local hover/focus contribution.
      overlay?.setVisible(overlayOverride === null
        ? overlayIntent || sharedOverlayVisible : overlayOverride);
    }

    function onOverlayIntent(listener) {
      overlayListeners.add(listener);
      return () => overlayListeners.delete(listener);
    }

    function setSharedOverlayVisible(value) {
      if (sharedOverlayVisible === value) return;
      sharedOverlayVisible = value;
      refreshOverlay();
    }

    function dismissOverlay() {
      overlayDismissed = true;
      hovering = false;
      hoverPoint = null;
      keyboardFocused = false;
      refreshOverlay();
    }

    function refreshOverlayIntent() {
      if (destroyed || (!hovering && !keyboardFocused && pointerId === null)) return;
      const bounds = root.getBoundingClientRect();
      const visible = !doc.hidden && bounds.bottom > 0 && bounds.right > 0 &&
        bounds.top < doc.defaultView.innerHeight && bounds.left < doc.defaultView.innerWidth;
      if (!visible) {
        dismissOverlay();
        return;
      }
      keyboardFocused = keyboardFocused && doc.activeElement === range;
      if (hoverPoint) {
        hovering = root.contains(doc.elementFromPoint(hoverPoint.x, hoverPoint.y));
        hoverPosition = bounds.width > 0 ? (hoverPoint.x - bounds.left) / bounds.width * 100 : 0;
      }
      refreshOverlay();
    }

    function setOverlayVisible(value) {
      overlayOverride = typeof value === "boolean" ? value : null;
      refreshOverlay();
    }

    function setCase(item) {
      if (destroyed || !overlay) return;
      overlay.setCase(item);
      refreshOverlay();
    }

    function setValue(percent) {
      if (destroyed) return;
      const number = Number(percent);
      const value = Number.isFinite(number) ? Math.max(0, Math.min(100, number)) : 50;
      range.value = String(value);
      const actual = Number(range.value);
      root.style.setProperty("--comparison-position", actual + "%");
      range.setAttribute("aria-valuetext",
        Math.round(actual) + "% " + inputLabel + "; " +
        Math.round(100 - actual) + "% " + outputLabel);
      refreshOverlay();
    }

    function emit(type) {
      range.dispatchEvent(new doc.defaultView.Event(type, { bubbles: true }));
    }

    function moveTo(event) {
      const bounds = root.getBoundingClientRect();
      if (bounds.width <= 0) return;
      overlayDismissed = false;
      const position = (event.clientX - bounds.left) / bounds.width * 100;
      if (event.pointerType !== "touch") {
        hoverPoint = { x: event.clientX, y: event.clientY };
        hovering = event.clientX >= bounds.left && event.clientX <= bounds.right &&
          event.clientY >= bounds.top && event.clientY <= bounds.bottom;
        hoverPosition = position;
      }
      const previous = range.value;
      setValue(position);
      if (range.value !== previous) emit("input");
    }

    function onInput() {
      setValue(range.value);
    }

    function onPointerDown(event) {
      if (pointerId !== null || event.button !== 0) return;
      // Cancel native range positioning: it includes thumb padding and does
      // not put the divider exactly under a click anywhere on the canvas.
      if (event.cancelable) event.preventDefault();
      pointerId = event.pointerId;
      pointerType = event.pointerType || "mouse";
      if (pointerType === "touch") hovering = false;
      keyboardFocused = false;
      range.focus({ preventScroll: true });
      startValue = Number(range.value);
      range.setPointerCapture(pointerId);
      root.classList.add("comparison-dragging");
      moveTo(event);
    }

    function onPointerMove(event) {
      if (event.pointerId !== pointerId) return;
      if (event.cancelable) event.preventDefault();
      moveTo(event);
    }

    function finishPointer(cancelled) {
      if (pointerId === null) return;
      const previousPointer = pointerId;
      pointerId = null;
      pointerType = "";
      root.classList.remove("comparison-dragging");
      if (range.hasPointerCapture(previousPointer)) {
        range.releasePointerCapture(previousPointer);
      }
      if (cancelled) {
        const changed = Number(range.value) !== startValue;
        setValue(startValue);
        if (changed) emit("input");
      } else if (Number(range.value) !== startValue) {
        emit("change");
      }
      refreshOverlay();
    }

    function onPointerUp(event) {
      if (event.pointerId !== pointerId) return;
      moveTo(event);
      finishPointer(false);
    }

    function onPointerCancel(event) {
      if (event.pointerId === pointerId) finishPointer(true);
    }

    function onLostCapture(event) {
      if (event.pointerId === pointerId) finishPointer(false);
    }

    function trackHover(event) {
      if (event.pointerType === "touch") return;
      overlayDismissed = false;
      hoverPoint = { x: event.clientX, y: event.clientY };
      const bounds = root.getBoundingClientRect();
      hovering = bounds.width > 0 && event.clientX >= bounds.left && event.clientX <= bounds.right &&
        event.clientY >= bounds.top && event.clientY <= bounds.bottom;
      hoverPosition = bounds.width > 0 ? (event.clientX - bounds.left) / bounds.width * 100 : 0;
      refreshOverlay();
    }

    function leaveHover() {
      hovering = false;
      hoverPoint = null;
      refreshOverlay();
    }

    function onFocus() {
      overlayDismissed = false;
      keyboardFocused = pointerId === null && range.matches(":focus-visible");
      refreshOverlay();
    }

    function onBlur() {
      keyboardFocused = false;
      refreshOverlay();
    }

    function onKeyDown(event) {
      if (event.key === "Escape") {
        dismissOverlay();
        return;
      }
      overlayDismissed = false;
      keyboardFocused = true;
      refreshOverlay();
    }

    const handlers = {
      input: onInput,
      pointerdown: onPointerDown,
      pointermove: onPointerMove,
      pointerup: onPointerUp,
      pointercancel: onPointerCancel,
      lostpointercapture: onLostCapture,
      focus: onFocus,
      blur: onBlur,
      keydown: onKeyDown
    };
    Object.entries(handlers).forEach(([name, handler]) => {
      range.addEventListener(name, handler);
    });
    root.addEventListener("pointerenter", trackHover);
    root.addEventListener("pointermove", trackHover);
    root.addEventListener("pointerleave", leaveHover);

    function destroy() {
      if (destroyed) return;
      dismissOverlay();
      overlayListeners.clear();
      Object.entries(handlers).forEach(([name, handler]) => {
        range.removeEventListener(name, handler);
      });
      root.removeEventListener("pointerenter", trackHover);
      root.removeEventListener("pointermove", trackHover);
      root.removeEventListener("pointerleave", leaveHover);
      if (overlay) overlay.destroy();
      if (pointerId !== null && range.hasPointerCapture(pointerId)) {
        range.releasePointerCapture(pointerId);
      }
      pointerId = null;
      destroyed = true;
      placements.forEach(({ video, marker, hadClass }) => {
        if (!hadClass) video.classList.remove("comparison-video");
        if (marker && marker.parentNode) marker.replaceWith(video);
        else video.remove();
      });
      root.remove();
      if (mounted.get(container) === instance) mounted.delete(container);
    }

    const instance = {
      range, setValue, setCase, setOverlayVisible, destroy,
      onOverlayIntent, setSharedOverlayVisible, refreshOverlayIntent, dismissOverlay,
      get overlayIntent() { return overlayIntent; },
      get overlayState() { return inputLayer.dataset.overlayState || "hidden"; }
    };
    setValue(50);
    if (options.caseData) setCase(options.caseData);
    mounted.set(container, instance);
    return instance;
  }

  function synchronizeOverlays(sliders) {
    const doc = sliders[0].range.ownerDocument;
    const view = doc.defaultView;
    let destroyed = false;
    let raf = 0;
    let recheck = false;

    function flush() {
      view.cancelAnimationFrame(raf);
      raf = 0;
      if (destroyed) return;
      if (recheck) {
        recheck = false;
        sliders.forEach((slider) => slider.refreshOverlayIntent());
      }
      const visible = sliders.some((slider) => slider.overlayIntent);
      sliders.forEach((slider) => slider.setSharedOverlayVisible(visible));
    }

    function schedule() {
      // Coalesce leave/enter when moving between methods in the same grid.
      if (!destroyed && !raf) raf = view.requestAnimationFrame(flush);
    }

    function onViewportChange() {
      recheck = true;
      schedule();
    }

    function dismiss() {
      sliders.forEach((slider) => slider.dismissOverlay());
      flush();
    }

    function onKeyDown(event) {
      if (event.key === "Escape") dismiss();
    }

    function onVisibilityChange() {
      if (doc.hidden) dismiss();
    }

    const unsubscribe = sliders.map((slider) => {
      slider.range.addEventListener("keydown", onKeyDown);
      return slider.onOverlayIntent(schedule);
    });
    doc.addEventListener("scroll", onViewportChange, { capture: true, passive: true });
    doc.addEventListener("visibilitychange", onVisibilityChange);
    view.addEventListener("resize", onViewportChange, { passive: true });
    view.addEventListener("blur", dismiss);
    flush();

    return {
      destroy() {
        if (destroyed) return;
        destroyed = true;
        view.cancelAnimationFrame(raf);
        unsubscribe.forEach((stop) => stop());
        sliders.forEach((slider) => {
          slider.range.removeEventListener("keydown", onKeyDown);
          slider.setSharedOverlayVisible(false);
        });
        doc.removeEventListener("scroll", onViewportChange, true);
        doc.removeEventListener("visibilitychange", onVisibilityChange);
        view.removeEventListener("resize", onViewportChange);
        view.removeEventListener("blur", dismiss);
      }
    };
  }

  // One short introduction per case, driven by the playback group's existing
  // visibility/readiness state. All methods share a single animation clock.
  function introduce(sliders) {
    const doc = sliders[0].range.ownerDocument;
    const view = doc.defaultView;
    const reducedMotion = view.matchMedia("(prefers-reduced-motion: reduce)");
    const states = new Array(sliders.length).fill(null);
    const stops = [[0, 50], [375, 0], [1125, 100], [1500, 50]];
    const interactionEvents = ["pointerdown", "keydown", "input", "focus"];
    let stopped = false;
    let raf = 0;
    let elapsed = 0;
    let previousTime = null;

    function pause() {
      view.cancelAnimationFrame(raf);
      raf = 0;
      previousTime = null;
    }

    function finish(center = false) {
      if (stopped) return;
      stopped = true;
      pause();
      if (center) sliders.forEach((slider) => slider.setValue(50));
      sliders.forEach((slider) => interactionEvents.forEach((event) => {
        slider.range.removeEventListener(event, cancel, true);
      }));
      doc.removeEventListener("visibilitychange", refresh);
      reducedMotion.removeEventListener("change", onMotionChange);
    }

    function cancel() {
      // Leave the current position intact so pointer/keyboard input takes over
      // without a snap back to the center.
      finish();
    }

    function ready() {
      if (doc.hidden) return false;
      const visible = states.filter((state) => state && state.visible && !state.error);
      return visible.length > 0 &&
        visible.every((state) => state.frameReady && !state.waiting);
    }

    function tick(time) {
      raf = 0;
      if (stopped || !ready()) {
        previousTime = null;
        return;
      }
      // Initial video decoding can delay a frame; do not let that delay skip
      // an entire side of the introduction on a busy device.
      if (previousTime !== null) elapsed += Math.min(time - previousTime, 50);
      previousTime = time;
      if (elapsed >= stops[stops.length - 1][0]) {
        finish(true);
        return;
      }
      const index = stops.findIndex(([end]) => end > elapsed);
      const [start, from] = stops[index - 1];
      const [end, to] = stops[index];
      const progress = (elapsed - start) / (end - start);
      const eased = (1 - Math.cos(Math.PI * progress)) / 2;
      sliders.forEach((slider) => slider.setValue(from + (to - from) * eased));
      raf = view.requestAnimationFrame(tick);
    }

    function refresh() {
      if (stopped) return;
      if (!ready()) pause();
      else if (!raf) raf = view.requestAnimationFrame(tick);
    }

    function onMotionChange() {
      if (reducedMotion.matches) finish(true);
    }

    sliders.forEach((slider) => interactionEvents.forEach((event) => {
      // Capture runs before mount's pointer handler places the divider.
      slider.range.addEventListener(event, cancel, true);
    }));
    doc.addEventListener("visibilitychange", refresh);
    reducedMotion.addEventListener("change", onMotionChange);
    if (reducedMotion.matches) finish(true);
    else if (sliders.some((slider) => slider.range === doc.activeElement)) cancel();

    return {
      update(index, state) {
        if (stopped) return;
        states[index] = state;
        refresh();
      },
      destroy: cancel
    };
  }

  function afterDrag(container, callback) {
    const events = ["pointerup", "pointercancel", "lostpointercapture"];
    let cancelled = false;
    function cancel() {
      cancelled = true;
      events.forEach((event) => container.removeEventListener(event, check));
    }
    function check() {
      if (cancelled || container.querySelector(".comparison-dragging")) return;
      cancel();
      callback();
    }
    events.forEach((event) => container.addEventListener(event, check));
    check();
    return cancel;
  }

  window.DuoSlider = { mount, synchronizeOverlays, introduce, afterDrag };
})();
