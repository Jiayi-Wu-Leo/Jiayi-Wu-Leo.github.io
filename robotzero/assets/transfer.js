(() => {
  "use strict";
  const data = window.ROBOTZERO_TRANSFER;
  const atlases = window.ROBOTZERO_TRANSFER_ATLASES;
  const root = document.querySelector("#showcase");
  if (!root || !data?.human?.length || !data?.robots?.length || !atlases) return;

  const $ = (selector) => root.querySelector(selector);
  const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
  let mediaActivated = !window.navigator?.connection?.saveData;
  // Keep the interaction in view when the cover crops a square source.
  const humanPositions = {
    "clip-001989": "55% 65%", "clip-002059": "50% 70%",
    "clip-002399": "60% 70%", "clip-002809": "55% 65%",
    "clip-002879": "50% 65%", "clip-002969": "50% 65%",
    "clip-003079": "60% 70%", "clip-003129": "90% 65%",
    "clip-002629": "55% 80%", "clip-002219": "55% 85%",
    "clip-002679": "65% 80%", "clip-002389": "55% 70%",
  };
  const phases = [
    { stage: "human", view: "hand_contact", label: "Hand contact" },
    { stage: "human", view: "normal", label: "Normals" },
    { stage: "human", view: "contact_heat", label: "Contact heat" },
    { stage: "robot", view: "rgb", label: "Robot RGB" },
    { stage: "robot", view: "action", label: "Robot action input over RGB" },
    { stage: "robot", view: "contact", label: "Predicted contact" },
  ];
  const chapters = [
    { lead: "Pretrained video backbone.", claim: "Adapted only on human demos." },
    { lead: "Embodiment-agnostic", claim: "action–contact representation." },
    { lead: "Zero-shot transfer", claim: "to diverse robot embodiments." },
  ];
  const story = root.closest(".hero");
  const navigation = document.querySelector(".topbar");
  const navigationLinks = navigation.querySelector(".nav-links");
  const introduction = $("#transfer-intro");
  const storyHeading = $(".transfer-heading");
  const scrollHint = $("#transfer-scroll-hint");
  const titleLead = $("#transfer-title > span");
  const titleClaim = $("#transfer-title > strong");
  const actionWord = document.createElement("span");
  actionWord.className = "representation-action";
  actionWord.textContent = "action";
  const contactWord = document.createElement("span");
  contactWord.className = "representation-contact";
  contactWord.textContent = "contact";
  const project = document.querySelector("#project");
  const phaseStarts = [0, .33, .48, .68, .78, .89];
  let phaseIndex = 0;
  let chapterIndex = -1;
  let autoplayBlocked = false;
  let visible = false;
  let animationFrame = null;
  let scrollFrame = null;
  let blend = { from: "hand_contact", to: "hand_contact", mix: 0 };
  let contactVisibility = 1;
  let contactTarget = 1;
  let contactFadeFrame = null;
  let contactIdleTimer = null;
  let contactWakeTimer = null;
  let contactActivityVisible = false;
  const storyIdleDelay = 6000;
  const storyStops = [
    [.105, .18], [.33, .405], [.48, .58],
    [.68, .715], [.78, .835], [.89, .955],
  ];
  let storyIdleTimer = null;
  let automaticScrollTarget = null;
  let storyFocused = document.hasFocus();
  let touchHeld = false;
  const heldPointers = new Set();
  const active = () => visible && mediaActivated && !autoplayBlocked && !document.hidden;
  const tileCount = Math.min(12, data.human.length, data.robots.length);
  const tiles = Array.from({ length: tileCount }, () => {
    const figure = document.createElement("figure");
    figure.className = "transfer-tile";
    const frame = document.createElement("div");
    frame.className = "transfer-frame";
    const poster = document.createElement("img");
    poster.className = "transfer-poster";
    poster.alt = "";
    const video = document.createElement("video");
    video.className = "transfer-base";
    video.muted = video.defaultMuted = true;
    video.loop = video.playsInline = true;
    video.preload = "none";
    video.setAttribute("aria-hidden", "true");
    const render = document.createElement("canvas");
    render.className = "transfer-render";
    render.setAttribute("role", "img");
    const freeze = document.createElement("canvas");
    freeze.className = "transfer-freeze";
    freeze.setAttribute("aria-hidden", "true");
    const atlasFrame = document.createElement("canvas");
    frame.append(poster, video, render, freeze);
    figure.append(frame);
    $("#transfer-grid").append(figure);
    return {
      figure, frame, poster, video, render, freeze, atlasFrame,
      context: render.getContext("2d", { alpha: false }),
      atlasContext: atlasFrame.getContext("2d", { alpha: false }),
      shown: false, stage: null, version: 0, events: null,
      frameCallback: null, frameTime: null, hasFrame: false,
      lastPaint: 0, posters: new Map(), atlas: null, clip: null,
    };
  });

  const hasHandContact = () => blend.from === "hand_contact" || blend.to === "hand_contact";
  function reportContactVisibility() {
    root.dataset.contactVisibility = String(contactVisibility);
    root.dataset.contactTarget = String(contactTarget);
  }

  function clearContactTimers() {
    clearTimeout(contactIdleTimer);
    clearTimeout(contactWakeTimer);
    contactIdleTimer = contactWakeTimer = null;
  }

  function scheduleContactWake() {
    clearTimeout(contactWakeTimer);
    contactWakeTimer = null;
    if (!visible || document.hidden || reducedMotion.matches || !hasHandContact()) return;
    contactWakeTimer = setTimeout(() => {
      contactWakeTimer = null;
      revealHandContact();
    }, 3000);
  }

  function fadeHandContact(target) {
    const nextTarget = reducedMotion.matches ? 1 : target;
    const sameTarget = nextTarget === contactTarget;
    contactTarget = nextTarget;
    if (!visible || document.hidden || reducedMotion.matches || !hasHandContact()) {
      cancelAnimationFrame(contactFadeFrame);
      contactFadeFrame = null;
      contactVisibility = contactTarget;
      reportContactVisibility();
      if (visible && !document.hidden && hasHandContact()) tiles.forEach(drawTile);
      return;
    }
    if (contactFadeFrame !== null && sameTarget) return;
    if (contactVisibility === contactTarget) {
      cancelAnimationFrame(contactFadeFrame);
      contactFadeFrame = null;
      reportContactVisibility();
      if (contactTarget === 0) scheduleContactWake();
      return;
    }
    cancelAnimationFrame(contactFadeFrame);
    const from = contactVisibility;
    const to = contactTarget;
    const started = performance.now();
    const duration = to === 0 ? 1400 : 300;
    reportContactVisibility();
    const step = (now) => {
      contactFadeFrame = null;
      if (!visible || document.hidden || !hasHandContact()) {
        contactVisibility = contactTarget;
        reportContactVisibility();
        return;
      }
      const progress = Math.min(1, (now - started) / duration);
      const eased = progress * progress * (3 - 2 * progress);
      contactVisibility = from + (to - from) * eased;
      reportContactVisibility();
      tiles.forEach(drawTile);
      if (progress < 1) contactFadeFrame = requestAnimationFrame(step);
      else if (to === 0) scheduleContactWake();
    };
    contactFadeFrame = requestAnimationFrame(step);
  }

  function revealHandContact() {
    if (!visible || document.hidden || !hasHandContact()) return;
    clearContactTimers();
    fadeHandContact(1);
    if (!reducedMotion.matches) {
      contactIdleTimer = setTimeout(() => {
        contactIdleTimer = null;
        fadeHandContact(0);
      }, 1200);
    }
  }

  function updateContactActivity() {
    if (!visible || !mediaActivated || document.hidden || !hasHandContact()) {
      clearContactTimers();
      cancelAnimationFrame(contactFadeFrame);
      contactFadeFrame = null;
      contactActivityVisible = false;
    } else if (!contactActivityVisible) {
      contactActivityVisible = true;
      revealHandContact();
    }
  }

  reportContactVisibility();

  function posterAsset(tile, view) {
    if (tile.stage === "human") return tile.clip.variants[view].poster;
    if (view === "action") return tile.clip.actionPoster || tile.clip.poster;
    return view === "contact" ? tile.clip.contactPoster : tile.clip.poster;
  }

  function getPoster(tile, view) {
    if (tile.posters.has(view)) return tile.posters.get(view);
    const image = new Image();
    const version = tile.version;
    tile.posters.set(view, image);
    image.onload = () => { if (version === tile.version) drawTile(tile); };
    image.src = posterAsset(tile, view);
    return image;
  }

  function captureFrame(tile, mediaTime = tile.video.currentTime) {
    const { video, atlasFrame } = tile;
    if (!tile.shown || video.readyState < 2 || video.error || !video.getAttribute("src")) return;
    if (tile.hasFrame && tile.frameTime === mediaTime) return;
    // Read the decoder once per frame. Scroll and pointer fades reuse this image.
    try {
      tile.atlasContext.drawImage(video, 0, 0, atlasFrame.width, atlasFrame.height);
    } catch (error) {
      // A frame can become unavailable between the readiness check and capture.
      if (error.name === "InvalidStateError") return;
      throw error;
    }
    tile.frameTime = mediaTime;
    tile.hasFrame = true;
  }

  function drawTile(tile) {
    if (!tile.atlas || !tile.shown) return;
    const { video, atlas, context } = tile;
    const defaultView = Object.hasOwn(atlas.views, "rgb") ? "rgb" : Object.keys(atlas.views)[0];
    const from = Object.hasOwn(atlas.views, blend.from) ? blend.from : defaultView;
    const to = Object.hasOwn(atlas.views, blend.to) ? blend.to : from;
    const useVideo = tile.hasFrame && !video.error && !!video.getAttribute("src");
    const weights = new Map();
    const addLayer = (view, weight) => {
      if (weight <= 0) return;
      weights.set(view, (weights.get(view) || 0) + weight);
    };
    const addView = (view, weight) => {
      if (view === "hand_contact") {
        addLayer("rgb", weight * (1 - contactVisibility));
        addLayer(view, weight * contactVisibility);
      } else addLayer(view, weight);
    };
    addView(from, to === from ? 1 : 1 - blend.mix);
    if (to !== from) addView(to, blend.mix);
    const layers = Array.from(weights, ([view, weight]) => ({
      view, weight, source: useVideo ? tile.atlasFrame : getPoster(tile, view),
    }));
    if (!useVideo && layers.some(({ source }) => !source.complete || !source.naturalWidth)) return;
    const paint = (source, view, alpha) => {
      context.globalAlpha = alpha;
      if (useVideo) {
        const cell = atlas.views[view];
        context.drawImage(source, (cell % atlas.columns) * atlas.width,
          Math.floor(cell / atlas.columns) * atlas.height, atlas.width, atlas.height,
          0, 0, atlas.width, atlas.height);
      } else context.drawImage(source, 0, 0, atlas.width, atlas.height);
    };
    // Normalize each source-over step so activity and scroll weights compose correctly.
    let accumulated = 0;
    layers.forEach(({ view, weight, source }) => {
      accumulated += weight;
      paint(source, view, weight / accumulated);
    });
    context.globalAlpha = 1;
    tile.render.classList.add("is-ready");
    tile.freeze.classList.remove("is-visible");
    if (useVideo) video.classList.add("is-ready");
  }

  function stopFrameLoop(tile) {
    if (tile.frameCallback !== null) tile.video.cancelVideoFrameCallback?.(tile.frameCallback);
    tile.frameCallback = null;
  }

  function startFrameLoop(tile) {
    if (!active() || !tile.shown || tile.frameCallback !== null || !tile.video.requestVideoFrameCallback) return;
    const version = tile.version;
    tile.frameCallback = tile.video.requestVideoFrameCallback((_, metadata) => {
      if (version !== tile.version) return;
      tile.frameCallback = null;
      captureFrame(tile, metadata.mediaTime);
      drawTile(tile);
      startFrameLoop(tile);
    });
  }

  function playTile(tile) {
    const video = tile.video;
    // play() must also resume a paused loop seek that is still waiting for data.
    if (!active() || !tile.shown || !video.getAttribute("src") || video.error) return;
    startFrameLoop(tile);
    if (!video.paused) return;
    const version = tile.version;
    video.play().then(() => {
      if (version === tile.version && (!active() || !tile.shown)) video.pause();
    }).catch((error) => {
      if (version !== tile.version || error.name === "AbortError") return;
      if (error.name === "NotAllowedError" && !autoplayBlocked) {
        autoplayBlocked = true;
        updatePlayback();
      }
    });
  }

  function prepare(tile) {
    if (!active() || !tile.shown || tile.video.getAttribute("src")) return;
    tile.video.preload = "auto";
    tile.video.src = tile.video.dataset.src;
    tile.video.load();
  }

  function configureTile(tile, clip, stage) {
    if (tile.render.classList.contains("is-ready") && !reducedMotion.matches) {
      tile.freeze.width = tile.render.width;
      tile.freeze.height = tile.render.height;
      tile.freeze.getContext("2d").drawImage(tile.render, 0, 0);
      tile.freeze.classList.add("is-visible");
    }
    tile.version += 1;
    const version = tile.version;
    tile.events?.abort();
    stopFrameLoop(tile);
    tile.video.pause();
    tile.video.removeAttribute("src");
    tile.video.load();
    tile.video.classList.remove("is-ready");
    tile.video.preload = "none";
    tile.stage = stage;
    tile.clip = clip;
    tile.atlas = (stage === "human" ? atlases.human : atlases.robots)[clip.id];
    tile.hasFrame = false;
    tile.frameTime = null;
    tile.atlasFrame.width = tile.atlas.width * tile.atlas.columns;
    tile.atlasFrame.height = tile.atlas.height
      * Math.ceil((Math.max(...Object.values(tile.atlas.views)) + 1) / tile.atlas.columns);
    tile.posters.clear();
    tile.render.width = tile.atlas.width;
    tile.render.height = tile.atlas.height;
    tile.render.classList.remove("is-ready");
    tile.video.dataset.src = tile.atlas.src;
    tile.events = new AbortController();
    const options = { signal: tile.events.signal };
    ["loadeddata", "canplay", "playing"].forEach((event) => tile.video.addEventListener(event, () => {
      if (version !== tile.version) return;
      if (!tile.hasFrame) captureFrame(tile);
      drawTile(tile);
      playTile(tile);
    }, options));
    tile.video.addEventListener("error", () => {
      if (version !== tile.version || !tile.video.getAttribute("src")) return;
      drawTile(tile);
    }, options);
  }

  function updatePlayback() {
    cancelAnimationFrame(animationFrame);
    const bounds = root.getBoundingClientRect();
    visible = bounds.bottom > 0 && bounds.top < innerHeight && bounds.right > 0 && bounds.left < innerWidth;
    updateContactActivity();
    tiles.forEach((tile) => {
      tile.shown = tile.figure.getClientRects().length > 0;
      if (!active() || !tile.shown) {
        const wasPlaying = !tile.video.paused;
        tile.video.pause();
        stopFrameLoop(tile);
        if (wasPlaying && visible && !document.hidden && tile.shown) captureFrame(tile);
      } else {
        prepare(tile);
        playTile(tile);
      }
      drawTile(tile);
    });
    root.dataset.playing = String(active());
    if (active() && !tiles[0].video.requestVideoFrameCallback) animationFrame = requestAnimationFrame(tick);
    updateStoryAdvance();
  }

  function setPhase(nextIndex) {
    const next = phases[nextIndex];
    phaseIndex = nextIndex;
    root.dataset.stage = next.stage;
    root.dataset.phase = next.view;
    root.dataset.phaseIndex = String(nextIndex);
    const clips = next.stage === "human" ? data.human : data.robots;
    tiles.forEach((tile, index) => {
      const clip = clips[index % clips.length];
      if (tile.stage !== next.stage) configureTile(tile, clip, next.stage);
      tile.figure.dataset.clip = clip.id;
      tile.figure.dataset.group = clip.group || "human";
      tile.frame.style.setProperty("--media-position", next.stage === "human"
        ? (humanPositions[clip.id] || "50% 65%") : "50% 50%");
      tile.poster.src = posterAsset(tile, next.view);
      tile.render.setAttribute("aria-label", `${clip.label || "Human interaction"}: ${next.label}`);
    });
    updatePlayback();
  }

  function blendAt(progress, stage) {
    const transitions = stage === "human"
      ? [[.275, .385, "hand_contact", "normal"], [.425, .535, "normal", "contact_heat"]]
      : [[.75, .81, "rgb", "action"], [.86, .92, "action", "contact"]];
    let view = stage === "human" ? "hand_contact" : "rgb";
    for (const [start, end, from, to] of transitions) {
      if (progress < start) return { from: view, to: view, mix: 0 };
      if (progress < end) {
        const t = (progress - start) / (end - start);
        return { from, to, mix: t * t * (3 - 2 * t) };
      }
      view = to;
    }
    return { from: view, to: view, mix: 0 };
  }

  function updateStoryHeading(stage) {
    // Use the same weights as the rendered views, including the crossfade.
    const viewWeight = (view) => blend.from === blend.to
      ? Number(blend.from === view)
      : (blend.from === view ? 1 - blend.mix : 0) + (blend.to === view ? blend.mix : 0);
    const actionWeight = viewWeight("normal") + viewWeight("action");
    const contactWeight = viewWeight("contact_heat") + viewWeight("contact");
    root.style.setProperty("--action-emphasis", String(actionWeight));
    root.style.setProperty("--contact-emphasis", String(contactWeight));
    const representationVisible = [blend.from, blend.to].some(
      (view) => view === "normal" || view === "contact_heat");
    const nextChapter = stage === "robot" ? 2 : representationVisible ? 1 : 0;
    if (nextChapter === chapterIndex) return;
    chapterIndex = nextChapter;
    const chapter = chapters[chapterIndex];
    root.dataset.chapter = String(chapterIndex);
    titleLead.textContent = chapter.lead;
    titleClaim.classList.toggle("representation-claim", chapterIndex === 1);
    if (chapterIndex === 1) {
      titleClaim.replaceChildren(actionWord, "–", contactWord, " representation.");
    } else titleClaim.textContent = chapter.claim;
  }

  function tick(now) {
    if (!active()) return;
    tiles.forEach((tile) => {
      if (tile.shown && now - tile.lastPaint >= 1000 / tile.atlas.fps) {
        captureFrame(tile);
        drawTile(tile);
        tile.lastPaint = now;
      }
    });
    animationFrame = requestAnimationFrame(tick);
  }

  function storyGeometry() {
    const stickyTop = parseFloat(getComputedStyle(root).top) || 0;
    return {
      start: window.scrollY + story.getBoundingClientRect().top - stickyTop,
      range: Math.max(1, story.offsetHeight - root.offsetHeight),
    };
  }

  function canAdvanceStory() {
    const { start } = storyGeometry();
    // The grid remains visible after its sticky range ends. Keep the final
    // idle exit active until the paper introduction actually reaches the top.
    return visible && mediaActivated && !document.hidden && storyFocused && !heldPointers.size && !touchHeld
      && window.scrollY >= start - 1 && project.getBoundingClientRect().top > 1;
  }

  function clearStoryAdvance() {
    clearTimeout(storyIdleTimer);
    storyIdleTimer = null;
  }

  function updateStoryAdvance(reset = false) {
    const eligible = canAdvanceStory();
    if (reset || !eligible) clearStoryAdvance();
    if (!eligible || storyIdleTimer !== null) return;
    storyIdleTimer = setTimeout(() => {
      storyIdleTimer = null;
      if (!canAdvanceStory()) return;
      const { start, range } = storyGeometry();
      const progress = Math.max(0, (window.scrollY - start) / range);
      const next = storyStops.find(([boundary]) => progress < boundary);
      const behavior = reducedMotion.matches ? "instant" : "smooth";
      automaticScrollTarget = next ? start + range * next[1] : "paper";
      if (next) window.scrollTo({ top: automaticScrollTarget, behavior });
      else project.scrollIntoView({ behavior, block: "start" });
      // Scroll events keep restarting this delay until the movement settles.
      updateStoryAdvance(true);
    }, storyIdleDelay);
  }

  function cancelAutomaticScroll() {
    if (automaticScrollTarget === null) return;
    automaticScrollTarget = null;
    window.scrollTo({ top: window.scrollY, behavior: "instant" });
  }

  function interruptStoryAdvance() {
    cancelAutomaticScroll();
    updateStoryAdvance(true);
  }

  function onStoryScroll() {
    if (typeof automaticScrollTarget === "number"
      && Math.abs(window.scrollY - automaticScrollTarget) <= 1) automaticScrollTarget = null;
    scheduleScrollUpdate();
    updateStoryAdvance(true);
  }

  function measureNavigation() {
    const links = Array.from(navigationLinks.children).filter((link) => link.getClientRects().length);
    const gap = parseFloat(getComputedStyle(navigationLinks).columnGap) || 0;
    // The opening brand is enlarged; its transform must not inflate link widths.
    const width = links.reduce((sum, link) => sum + parseFloat(getComputedStyle(link).width), 0)
      + gap * Math.max(0, links.length - 1);
    navigation.style.setProperty("--nav-links-width", `${Math.ceil(width)}px`);
  }

  function updateScrollPhase() {
    scrollFrame = null;
    const projectTop = project.getBoundingClientRect().top;
    const navigationProgress = Math.min(1, Math.max(0,
      (window.innerHeight * .65 - projectTop) / (window.innerHeight * .4)));
    navigation.style.setProperty("--nav-progress", String(navigationProgress));
    navigation.classList.toggle("is-expanded", navigationProgress >= .99);
    navigationLinks.inert = navigationProgress < .99;
    const { start, range } = storyGeometry();
    const progress = Math.min(1, Math.max(0, (window.scrollY - start) / range));
    const introT = Math.min(1, Math.max(0, (progress - .025) / .08));
    const introProgress = introT * introT * (3 - 2 * introT);
    root.style.setProperty("--intro-progress", String(introProgress));
    introduction.inert = introProgress >= .99;
    introduction.setAttribute("aria-hidden", String(introProgress >= .99));
    if (scrollHint) {
      const hintT = Math.min(1, Math.max(0, (progress - .275) / .045));
      const hintProgress = hintT * hintT * (3 - 2 * hintT);
      root.style.setProperty("--scroll-hint-progress", String(hintProgress));
      scrollHint.inert = hintProgress >= .99;
      scrollHint.setAttribute("aria-hidden", String(hintProgress >= .99));
    }
    storyHeading.setAttribute("aria-hidden", String(introProgress <= .01));
    navigation.style.setProperty("--brand-progress", String(reducedMotion.matches ? 1 : Math.min(1, progress / .16)));
    let nextIndex = 0;
    phaseStarts.forEach((boundary, index) => {
      if (progress >= boundary) nextIndex = index;
    });
    blend = blendAt(progress, phases[nextIndex].stage);
    updateContactActivity();
    root.dataset.blendFrom = blend.from;
    root.dataset.blendTo = blend.to;
    root.dataset.blendMix = String(blend.mix);
    updateStoryHeading(phases[nextIndex].stage);
    if (nextIndex !== phaseIndex) setPhase(nextIndex);
    else tiles.forEach(drawTile);
  }

  function scheduleScrollUpdate() {
    if (scrollFrame === null) scrollFrame = requestAnimationFrame(updateScrollPhase);
  }

  scrollHint?.addEventListener("click", () => {
    interruptStoryAdvance();
    const { start, range } = storyGeometry();
    const progress = Math.max(0, (window.scrollY - start) / range);
    window.scrollTo({
      top: start + range * (progress < .175 ? .18 : .405),
      behavior: reducedMotion.matches ? "instant" : "smooth",
    });
  });

  // Data-saving visitors keep the poster grid until they activate the showcase.
  root.addEventListener("click", (event) => {
    if (mediaActivated || event.target?.closest?.("a")) return;
    mediaActivated = true;
    updatePlayback();
  });

  // A browser may require a gesture before allowing even muted playback.
  ["pointerdown", "pointerup", "keydown"].forEach((event) => {
    window.addEventListener(event, () => {
      if (!autoplayBlocked) return;
      autoplayBlocked = false;
      updatePlayback();
    }, { passive: true });
  });
  window.addEventListener("scroll", onStoryScroll, { passive: true });
  window.addEventListener("scrollend", () => {
    automaticScrollTarget = null;
    updateStoryAdvance(true);
  }, { passive: true });
  window.addEventListener("pointerdown", (event) => {
    heldPointers.add(event.pointerId);
    interruptStoryAdvance();
  }, { passive: true });
  ["pointerup", "pointercancel"].forEach((event) => window.addEventListener(event, (input) => {
    heldPointers.delete(input.pointerId);
    interruptStoryAdvance();
  }, { passive: true }));
  window.addEventListener("touchstart", () => {
    touchHeld = true;
    interruptStoryAdvance();
  }, { passive: true });
  ["touchend", "touchcancel"].forEach((event) => window.addEventListener(event, (input) => {
    touchHeld = input.touches.length > 0;
    interruptStoryAdvance();
  }, { passive: true }));
  ["wheel", "touchmove", "keydown"].forEach((event) => {
    window.addEventListener(event, interruptStoryAdvance, { passive: true });
  });
  ["pointermove", "pointerdown", "wheel", "touchmove", "keydown"].forEach((event) => {
    window.addEventListener(event, revealHandContact, { passive: true });
  });
  window.addEventListener("resize", () => {
    measureNavigation();
    scheduleScrollUpdate();
    updatePlayback();
    interruptStoryAdvance();
  });
  document.addEventListener("visibilitychange", () => {
    storyFocused = document.hasFocus();
    if (document.hidden) {
      heldPointers.clear();
      touchHeld = false;
      cancelAutomaticScroll();
    }
    updatePlayback();
    updateStoryAdvance(true);
  });
  window.addEventListener("blur", () => {
    storyFocused = false;
    heldPointers.clear();
    touchHeld = false;
    cancelAutomaticScroll();
    clearStoryAdvance();
  });
  window.addEventListener("focus", () => {
    storyFocused = true;
    updateStoryAdvance(true);
  });
  reducedMotion.addEventListener("change", () => {
    scheduleScrollUpdate();
    clearContactTimers();
    fadeHandContact(1);
    if (!reducedMotion.matches) revealHandContact();
    interruptStoryAdvance();
  });
  const observer = new IntersectionObserver(updatePlayback, { threshold: 0.04 });
  measureNavigation();
  setPhase(0);
  updateScrollPhase();
  observer.observe(root);
})();
