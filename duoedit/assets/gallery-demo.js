(() => {
  "use strict";

  function mount({ node, slider }) {
    const doc = node.ownerDocument;
    const view = doc.defaultView;
    const reducedMotion = view.matchMedia("(prefers-reduced-motion: reduce)");
    const interactionEvents = ["pointerdown", "keydown", "input", "focus"];
    let state = null;
    let phase = "source";
    let elapsed = 0;
    let previousTime = null;
    let raf = 0;
    let destroyed = false;
    let afterComplete = null;
    let manuallyControlled = false;
    let centerFrom = 0;

    function stopClock() {
      view.cancelAnimationFrame(raf);
      raf = 0;
      previousTime = null;
    }

    function setPhase(next) {
      phase = next;
      elapsed = 0;
      node.dataset.demoPhase = next;
    }

    function finish(center = false) {
      if (destroyed) return;
      const cue = center && phase === "center" && !manuallyControlled &&
        !reducedMotion.matches && ready();
      stopClock();
      setPhase("done");
      slider.setOverlayVisible(null);
      if (center) slider.setValue(50);
      node.classList.toggle("is-slider-cued", cue);
      const callback = afterComplete;
      afterComplete = null;
      if (callback) callback();
    }

    function cancel() {
      // Capture fires before the slider handles a pointer or keyboard action.
      // Keep its current position so the user's gesture takes over directly.
      manuallyControlled = true;
      node.classList.remove("is-slider-cued");
      if (phase !== "done") finish();
    }

    function ready() {
      return !doc.hidden && state?.visible && state.frameReady &&
        !state.waiting && !state.error;
    }

    function referencesReady() {
      return [...node.querySelectorAll(".request-images img")]
        .every(image => image.complete && Boolean(image.getAttribute("src")));
    }

    function ease(value) {
      return (1 - Math.cos(Math.PI * Math.max(0, Math.min(1, value)))) / 2;
    }

    function tick(time) {
      raf = 0;
      if (destroyed || phase === "done" || !ready()) {
        previousTime = null;
        return;
      }
      if (previousTime !== null) elapsed += Math.min(time - previousTime, 50);
      previousTime = time;
      if (phase === "source") {
        if (elapsed >= 500) {
          // Instructions stay visible from the start. Keep the source clean
          // until its annotation layer and the reference images are ready.
          slider.setOverlayVisible(true);
          if ((slider.overlayState === "ready" && referencesReady()) ||
              slider.overlayState === "error" || elapsed >= 3000) {
            setPhase("instructions");
          }
        }
      } else if (phase === "instructions") {
        if (elapsed >= 1250) setPhase("press");
      } else if (phase === "press") {
        if (elapsed >= 180) setPhase("reveal");
      } else if (phase === "reveal") {
        if (elapsed < 850) {
          slider.setValue(100 * (1 - ease(elapsed / 850)));
        } else {
          slider.setValue(0);
          finish();
          return;
        }
      } else if (phase === "center") {
        if (elapsed < 450) {
          slider.setValue(centerFrom + (50 - centerFrom) * ease(elapsed / 450));
        } else {
          finish(true);
          return;
        }
      }
      if (!destroyed && phase !== "done") raf = view.requestAnimationFrame(tick);
    }

    function refresh() {
      if (destroyed) return;
      if (!ready()) node.classList.remove("is-slider-cued");
      if (phase === "done") return;
      if (!ready()) stopClock();
      else if (!raf) raf = view.requestAnimationFrame(tick);
    }

    function start() {
      stopClock();
      node.classList.remove("is-slider-cued");
      manuallyControlled = false;
      setPhase("source");
      slider.setOverlayVisible(false);
      slider.setValue(100);
      refresh();
    }

    function onMotionChange() {
      if (reducedMotion.matches) finish(true);
    }

    interactionEvents.forEach(event => slider.range.addEventListener(event, cancel, true));
    doc.addEventListener("visibilitychange", refresh);
    reducedMotion.addEventListener("change", onMotionChange);
    start();
    if (reducedMotion.matches || slider.range === doc.activeElement) finish(true);

    return {
      update(next) {
        if (destroyed) return;
        state = next;
        if (state.error) finish();
        else refresh();
      },
      startSecondLoop() {
        if (destroyed || manuallyControlled) return;
        stopClock();
        slider.setOverlayVisible(null);
        centerFrom = Number(slider.range.value);
        if (reducedMotion.matches || Math.abs(centerFrom - 50) < 0.05) {
          finish(true);
          return;
        }
        setPhase("center");
        refresh();
      },
      whenFinished(callback) {
        if (destroyed) return;
        if (phase === "done") callback();
        else afterComplete = callback;
      },
      destroy() {
        if (destroyed) return;
        destroyed = true;
        stopClock();
        node.classList.remove("is-slider-cued");
        afterComplete = null;
        slider.setOverlayVisible(null);
        interactionEvents.forEach(event => slider.range.removeEventListener(event, cancel, true));
        doc.removeEventListener("visibilitychange", refresh);
        reducedMotion.removeEventListener("change", onMotionChange);
      }
    };
  }

  window.DuoGalleryDemo = { mount };
})();
