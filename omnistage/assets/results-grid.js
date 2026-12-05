(() => {
  "use strict";

  const section = document.querySelector("#comparisons");
  if (!section) return;

  const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
  const coarsePointer = matchMedia("(pointer: coarse)");
  const connection = navigator.connection;
  const byElement = new Map();
  const cases = [...section.querySelectorAll("[data-result-case]")].map(element => {
    const videos = [...element.querySelectorAll("video")];
    const state = {
      element,
      videos,
      geometry: videos.map(video => video.parentElement.querySelector(".result-geometry")),
      visible: false,
      near: false,
      visibleVideos: [],
      members: [],
      loaded: new Set(),
      started: false,
      master: null,
      time: 0,
      failed: new Set(),
      hovered: new Set(),
      overlayEnabled: false,
      overlayFrame: null,
      playbackVersion: 0,
    };
    byElement.set(element, state);
    return state;
  });

  let lastSaveData = Boolean(connection?.saveData);
  let wantsPlayback = !reducedMotion.matches && !lastSaveData;
  let pageActive = true;
  let active = null;
  let warm = null;
  let warmTimer = 0;
  let pinned = null;
  let pendingUpdate = 0;
  let syncTimer = 0;
  let readinessTimer = 0;
  let overlayHandle = null;
  let overlayVideo = null;
  let overlayUsesAnimationFrame = false;

  const usesVisibleCohort = () => coarsePointer.matches || innerWidth <= 700;

  function showPosters(state) {
    state.videos.forEach(video => {
      if (!video.getAttribute("poster")) video.poster = video.dataset.poster;
    });
  }

  function stopOverlayLoop() {
    if (overlayHandle !== null) {
      if (overlayUsesAnimationFrame) cancelAnimationFrame(overlayHandle);
      else overlayVideo?.cancelVideoFrameCallback?.(overlayHandle);
    }
    overlayHandle = null;
    overlayVideo = null;
  }

  function overlayMaster(state) {
    return state.master && !state.failed.has(state.master) ? state.master : null;
  }

  function currentTime(state) {
    return state.started && overlayMaster(state) ? state.master.currentTime : state.time;
  }

  function positionOverlays(state, mediaTime) {
    if (!hasOverlay(state)) return;
    const time = Number.isFinite(mediaTime) ? mediaTime : currentTime(state);
    const frame = Math.max(0, Math.min(80, Math.round(time * 16)));
    if (state.overlayFrame === frame) return;
    state.overlayFrame = frame;
    const position = `${frame % 9 * 12.5}% ${Math.floor(frame / 9) * 12.5}%`;
    state.geometry.forEach(overlay => {
      if (!overlay || overlay.hidden) return;
      overlay.style.backgroundPosition = position;
    });
  }

  function hasOverlay(state) {
    return Boolean(state.element.dataset.overlay && state.hovered.size);
  }

  function startOverlayLoop(state) {
    if (state !== active || !state.started || !wantsPlayback || document.hidden || !hasOverlay(state) || overlayHandle !== null) return;
    const master = overlayMaster(state);
    if (!master) return;
    overlayVideo = master;
    overlayUsesAnimationFrame = !master.requestVideoFrameCallback;
    const frame = (_, metadata) => {
      overlayHandle = null;
      if (state !== active || !state.started || !wantsPlayback || document.hidden || !hasOverlay(state)) return;
      positionOverlays(state, metadata?.mediaTime);
      overlayHandle = overlayUsesAnimationFrame
        ? requestAnimationFrame(frame)
        : master.requestVideoFrameCallback(frame);
    };
    overlayHandle = overlayUsesAnimationFrame
      ? requestAnimationFrame(frame)
      : master.requestVideoFrameCallback(frame);
  }

  function updateOverlay(state) {
    if (state === active) stopOverlayLoop();
    const enabled = hasOverlay(state);
    if (enabled !== state.overlayEnabled) {
      state.overlayEnabled = enabled;
      state.overlayFrame = null;
      state.geometry.forEach(overlay => {
        if (!overlay) return;
        overlay.hidden = !enabled;
        overlay.style.backgroundImage = enabled ? `url("${state.element.dataset.overlay}")` : "";
      });
    }
    positionOverlays(state);
    if (state === active && state.started && wantsPlayback) startOverlayLoop(state);
  }

  function stopReadinessPoll() {
    clearTimeout(readinessTimer);
    readinessTimer = 0;
  }

  function pollReadiness(state) {
    if (readinessTimer || !pageActive || state !== active || !wantsPlayback || document.hidden) return;
    readinessTimer = setTimeout(() => {
      readinessTimer = 0;
      maybeStart(state);
    }, 120);
  }

  function pause(state) {
    if (!state) return;
    state.time = currentTime(state);
    state.playbackVersion += 1;
    state.started = false;
    state.loaded.forEach(video => video.pause());
    if (state === active) {
      clearInterval(syncTimer);
      syncTimer = 0;
      stopReadinessPoll();
      stopOverlayLoop();
    }
    positionOverlays(state);
  }

  function unload(state) {
    if (!state) return;
    pause(state);
    state.hovered.clear();
    state.loaded.forEach(video => {
      video.removeAttribute("src");
      video.load();
      video.playbackRate = 1;
      video.parentElement.classList.remove("is-loading");
      video.parentElement.removeAttribute("aria-busy");
      video.parentElement.querySelector(".result-error").hidden = true;
    });
    state.loaded.clear();
    state.failed.clear();
    state.members = [];
    state.master = null;
    state.time = 0;
    state.overlayEnabled = false;
    state.overlayFrame = null;
    state.geometry.forEach(overlay => {
      if (!overlay) return;
      overlay.hidden = true;
      overlay.style.backgroundImage = "";
    });
  }

  function releaseWarm() {
    clearTimeout(warmTimer);
    warmTimer = 0;
    const previous = warm;
    warm = null;
    if (previous) unload(previous);
  }

  function keepWarm(state) {
    if (warm !== state) releaseWarm();
    warm = state;
    clearTimeout(warmTimer);
    warmTimer = setTimeout(releaseWarm, 1500);
  }

  function updateCohort(state) {
    const next = state.visibleVideos;
    if (next.length === state.members.length && next.every((video, index) => video === state.members[index])) return;
    pause(state);
    state.members = next;
    if (!next.includes(state.master)) state.master = null;
  }

  function playVideo(video, state) {
    if (!video.paused || state.failed.has(video)) return;
    const version = state.playbackVersion;
    video.play().catch(error => {
      if (version !== state.playbackVersion || state !== active || !wantsPlayback || document.hidden || error.name === "AbortError") return;
      if (error.name === "NotAllowedError") {
        wantsPlayback = false;
        pause(active);
      }
    });
  }

  function synchronize(state) {
    if (state !== active || !wantsPlayback || document.hidden) return;
    const playable = state.members.filter(video => !state.failed.has(video));
    if (playable.some(video => video.readyState < 2 || video.seeking)) {
      pause(state);
      pollReadiness(state);
      return;
    }
    const master = overlayMaster(state);
    if (!master) return;
    state.time = master.currentTime;
    const duration = master.duration;
    playable.filter(video => video !== master).forEach(video => {
      let drift = video.currentTime - master.currentTime;
      if (Number.isFinite(duration) && duration > 0) {
        if (drift > duration / 2) drift -= duration;
        if (drift < -duration / 2) drift += duration;
      }
      if (Math.abs(drift) > .08) {
        const end = Number.isFinite(video.duration) ? Math.max(0, video.duration - .025) : master.currentTime;
        video.currentTime = Math.min(master.currentTime, end);
        video.playbackRate = 1;
      } else {
        video.playbackRate = Math.abs(drift) < .02 ? 1 : Math.min(1.04, Math.max(.96, 1 - drift * .5));
      }
    });
    playable.forEach(video => playVideo(video, state));
    if (hasOverlay(state) && !master.requestVideoFrameCallback) positionOverlays(state);
  }

  function maybeStart(state) {
    if (!pageActive || state !== active || !state.loaded.size || !wantsPlayback || document.hidden) return;
    const playable = state.members.filter(video => !state.failed.has(video));
    if (!playable.length) {
      pause(state);
      return;
    }
    if (playable.some(video => !state.loaded.has(video) || video.readyState < 2 || video.seeking)) {
      pollReadiness(state);
      return;
    }
    playable.forEach(video => {
      video.parentElement.classList.remove("is-loading");
      video.parentElement.removeAttribute("aria-busy");
    });
    if (!state.started) {
      if (!playable.includes(state.master)) state.master = playable[0];
      playable.forEach(video => {
        const end = Number.isFinite(video.duration) ? Math.max(0, video.duration - .025) : state.time;
        const time = Math.min(state.time, end);
        if (Math.abs(video.currentTime - time) > .001) video.currentTime = time;
        video.playbackRate = 1;
      });
      if (playable.some(video => video.seeking)) {
        pollReadiness(state);
        return;
      }
      state.started = true;
      playable.forEach(video => playVideo(video, state));
    }
    stopReadinessPoll();
    if (!syncTimer) syncTimer = setInterval(() => synchronize(state), 100);
    startOverlayLoop(state);
  }

  function load(state) {
    if (!pageActive || state.element.hidden) return;
    showPosters(state);
    if (hasOverlay(state) !== state.overlayEnabled) updateOverlay(state);
    state.members.forEach(video => {
      if (state.loaded.has(video)) return;
      state.loaded.add(video);
      video.parentElement.classList.add("is-loading");
      video.parentElement.setAttribute("aria-busy", "true");
      video.parentElement.querySelector(".result-error").hidden = true;
      video.preload = "auto";
      video.src = video.dataset.src;
      video.load();
    });
    maybeStart(state);
  }

  function setActive(state, release = false) {
    if (!pageActive || state?.element.hidden) state = null;
    if (release) releaseWarm();
    if (state !== active) {
      if (active) {
        if (state || release || active.element.hidden || !active.near) unload(active);
        else {
          pause(active);
          keepWarm(active);
        }
      }
      active = state;
      if (active === warm) {
        clearTimeout(warmTimer);
        warmTimer = 0;
        warm = null;
      } else if (active) releaseWarm();
    }
    if (active && wantsPlayback && !document.hidden) {
      updateCohort(active);
      load(active);
    }
  }

  function refreshVisibility(state) {
    if (state.element.hidden) {
      state.visible = false;
      state.near = false;
      state.visibleVideos = [];
      return;
    }
    const bounds = state.element.getBoundingClientRect();
    const hasWidth = bounds.width > 0 && bounds.right > 0 && bounds.left < innerWidth;
    state.visible = hasWidth && bounds.height > 0 && bounds.bottom > 0 && bounds.top < innerHeight;
    state.near = hasWidth && bounds.height > 0 && bounds.bottom > -650 && bounds.top < innerHeight + 650;
    state.visibleVideos = state.visible ? state.videos.filter(video => {
      if (!usesVisibleCohort()) return true;
      const frame = video.parentElement.getBoundingClientRect();
      return frame.width > 0 && frame.height > 0 && frame.right > 0 && frame.left < innerWidth && frame.bottom > 0 && frame.top < innerHeight;
    }) : [];
  }

  function chooseVisibleCase() {
    if (pinned?.visible && pinned.visibleVideos.length && !pinned.element.hidden) return pinned;
    pinned = null;
    const center = innerHeight / 2;
    let best = null;
    let distance = Infinity;
    cases.forEach(state => {
      if (!state.visible || !state.visibleVideos.length || state.element.hidden) return;
      const bounds = state.element.getBoundingClientRect();
      const nextDistance = Math.abs((bounds.top + bounds.bottom) / 2 - center);
      if (nextDistance < distance) {
        best = state;
        distance = nextDistance;
      }
    });
    return best;
  }

  function reconcile() {
    pendingUpdate = 0;
    if (!pageActive) {
      setActive(null, true);
      return;
    }
    cases.forEach(refreshVisibility);
    if (warm && (warm.element.hidden || !warm.near)) releaseWarm();
    if (document.hidden || !wantsPlayback) {
      pause(active);
      if (active && (active.element.hidden || !active.visible)) setActive(null);
      return;
    }
    setActive(chooseVisibleCase());
  }

  function scheduleUpdate() {
    if (!pendingUpdate) pendingUpdate = requestAnimationFrame(reconcile);
  }

  const visibility = new IntersectionObserver(entries => {
    entries.forEach(entry => refreshVisibility(byElement.get(entry.target)));
    scheduleUpdate();
  });
  const proximity = new IntersectionObserver(entries => {
    entries.forEach(entry => {
      const state = byElement.get(entry.target);
      refreshVisibility(state);
      if (state.near) showPosters(state);
      else if (state === warm) releaseWarm();
      else if (state !== active) unload(state);
    });
  }, {rootMargin: "650px 0px"});

  cases.forEach(state => {
    state.videos.forEach(video => {
      video.muted = true;
      video.defaultMuted = true;
      video.loop = true;
      video.playsInline = true;
      const ready = () => {
        if (!state.loaded.has(video)) return;
        if (video.readyState >= 2) {
          video.parentElement.classList.remove("is-loading");
          video.parentElement.removeAttribute("aria-busy");
        }
        positionOverlays(state);
        maybeStart(state);
      };
      video.addEventListener("loadeddata", ready);
      video.addEventListener("canplay", ready);
      video.addEventListener("seeked", ready);
      const updateStillOverlay = () => {
        if (!state.started || !overlayMaster(state)?.requestVideoFrameCallback) positionOverlays(state);
      };
      video.addEventListener("seeked", updateStillOverlay);
      video.addEventListener("timeupdate", updateStillOverlay);
      video.addEventListener("error", () => {
        if (!video.error || !state.loaded.has(video) || !video.getAttribute("src")) return;
        if (state === active && state.members.includes(video)) pause(state);
        state.failed.add(video);
        video.parentElement.classList.remove("is-loading");
        video.parentElement.removeAttribute("aria-busy");
        video.parentElement.querySelector(".result-error").hidden = false;
        if (state === active) stopOverlayLoop();
        maybeStart(state);
      });
      const frame = video.parentElement;
      if (state.element.dataset.overlay && frame.querySelector(".result-geometry")) {
        frame.addEventListener("pointerenter", event => {
          if (event.pointerType !== "mouse" && event.pointerType !== "pen") return;
          if (state.element.hidden) return;
          state.hovered.add(video);
          updateOverlay(state);
        });
        const leave = () => {
          if (!state.hovered.delete(video)) return;
          updateOverlay(state);
        };
        frame.addEventListener("pointerleave", leave);
        frame.addEventListener("pointercancel", leave);
      }
    });
    visibility.observe(state.element);
    proximity.observe(state.element);
  });

  section.querySelectorAll("[data-result-browser]").forEach(browser => {
    const group = browser.closest(".results-group");
    const panels = cases.filter(state => state.element.closest(".results-group") === group);
    const previews = [...browser.querySelectorAll("[data-result-select]")];
    const rail = browser.querySelector("[data-result-previews]");
    if (!panels.length || !rail || previews.length !== panels.length) return;
    const indexes = new Map(panels.map((state, index) => [state.element.dataset.scene, index]));
    let selected = Math.max(0, panels.findIndex(state => !state.element.hidden));

    function revealPreview(button) {
      const railBounds = rail.getBoundingClientRect();
      const buttonBounds = button.getBoundingClientRect();
      rail.scrollTo({
        left: rail.scrollLeft + buttonBounds.left - railBounds.left - (rail.clientWidth - buttonBounds.width) / 2,
        behavior: reducedMotion.matches ? "instant" : "smooth",
      });
    }

    function selectScene(index, reveal = true, focus = false) {
      const next = (index + panels.length) % panels.length;
      const previous = panels[selected];
      const state = panels[next];
      if (reveal) {
        wantsPlayback = true;
        if (state.failed.size) unload(state);
      }
      if (previous !== state) {
        if (active === previous) setActive(null, true);
        else if (warm === previous) releaseWarm();
        else unload(previous);
        if (pinned === previous) pinned = null;
      }
      selected = next;
      panels.forEach(panel => {
        panel.element.hidden = panel !== state;
        if (panel !== state) {
          panel.visible = false;
          panel.near = false;
        }
      });
      let selectedPreview = null;
      previews.forEach(button => {
        const chosen = button.dataset.resultSelect === state.element.dataset.scene;
        button.setAttribute("aria-pressed", String(chosen));
        button.tabIndex = chosen ? 0 : -1;
        if (chosen) selectedPreview = button;
      });
      refreshVisibility(state);
      if (state.near || reveal) showPosters(state);
      updateOverlay(state);
      if (reveal && state.visible) pinned = state;
      if (focus) selectedPreview?.focus({preventScroll: true});
      if (reveal && selectedPreview) revealPreview(selectedPreview);
      reconcile();
    }

    previews.forEach(button => {
      button.addEventListener("click", () => {
        const index = indexes.get(button.dataset.resultSelect);
        if (index !== undefined) selectScene(index);
      });
    });
    browser.querySelector("[data-result-previous]")?.addEventListener("click", () => selectScene(selected - 1));
    browser.querySelector("[data-result-next]")?.addEventListener("click", () => selectScene(selected + 1));
    rail.addEventListener("keydown", event => {
      const button = event.target.closest("[data-result-select]");
      if (!button || !rail.contains(button)) return;
      const index = indexes.get(button.dataset.resultSelect);
      if (index === undefined) return;
      let next;
      if (event.key === "ArrowLeft") next = index - 1;
      else if (event.key === "ArrowRight") next = index + 1;
      else if (event.key === "Home") next = 0;
      else if (event.key === "End") next = panels.length - 1;
      else return;
      event.preventDefault();
      selectScene(next, true, true);
    });
    selectScene(selected, false);
  });

  addEventListener("scroll", scheduleUpdate, {passive: true});
  addEventListener("resize", scheduleUpdate);
  coarsePointer.addEventListener("change", scheduleUpdate);
  document.addEventListener("visibilitychange", reconcile);
  reducedMotion.addEventListener("change", () => {
    wantsPlayback = !reducedMotion.matches && !lastSaveData;
    if (reducedMotion.matches) setActive(null, true);
    reconcile();
  });
  connection?.addEventListener?.("change", () => {
    const saveData = Boolean(connection.saveData);
    if (saveData === lastSaveData) return;
    lastSaveData = saveData;
    wantsPlayback = !reducedMotion.matches && !saveData;
    if (saveData) setActive(null, true);
    reconcile();
  });
  addEventListener("pagehide", () => {
    pageActive = false;
    cancelAnimationFrame(pendingUpdate);
    pendingUpdate = 0;
    setActive(null, true);
  });
  addEventListener("pageshow", () => {
    pageActive = true;
    scheduleUpdate();
  });
})();
