(() => {
  "use strict";

  const root = document.querySelector("#features");
  const atlases = window.ROBOTZERO_TRANSFER_ATLASES;
  if (!root || !atlases) return;

  const reducedMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)");
  const fineHover = window.matchMedia?.("(any-hover: hover) and (any-pointer: fine)");
  const saveData = Boolean(navigator.connection?.saveData);
  const transfer = window.ROBOTZERO_TRANSFER || {};
  const players = [];
  const scrollDuration = 7500;
  const annotationIdle = 3000;
  const annotationFade = 650;
  const annotationHold = 1800;
  let windowFocused = true;
  let sharedHover = false;
  const active = (player) => player.visible && !document.hidden && !player.failed &&
    (!saveData || player.activated);
  const modulo = (value, length) => ((value % length) + length) % length;

  function reelItems(player) {
    const step = Math.floor(player.position);
    const fraction = player.position - step;
    const first = modulo(step * player.direction, player.clips.length);
    const next = modulo(first + player.direction, player.clips.length);
    const offset = Math.round(fraction * player.canvas.height);
    return player.reel ? [
      { clip: player.clips[first], y: -player.direction * offset },
      { clip: player.clips[next], y: player.direction * (player.canvas.height - offset) },
    ] : [{ clip: player.clips[0], y: 0 }];
  }

  function cancelFrames(clip) {
    if (clip.videoFrame !== null) {
      clip.video?.cancelVideoFrameCallback?.(clip.videoFrame);
      clip.videoFrame = null;
    }
    cancelAnimationFrame(clip.animationFrame);
    clip.animationFrame = null;
  }

  function stopClip(clip) {
    cancelFrames(clip);
    clip.playRequest++;
    clip.playPending = false;
    if (clip.video && !clip.video.paused) clip.video.pause();
  }

  function releaseClip(clip) {
    if (!clip.loaded) return;
    stopClip(clip);
    clip.loaded = clip.hasFrame = false;
    clip.mediaTime = null;
    clip.video.removeAttribute("src");
    clip.video.preload = "none";
    clip.video.load();
    // Retain the small DOM/canvas objects, but free decoded video and atlas pixels.
    clip.frame.width = clip.frame.height = 0;
  }

  function cancelMotion(player) {
    cancelAnimationFrame(player.motionFrame);
    player.motionFrame = null;
    player.motionTime = null;
  }

  function stopPlayback(player) {
    cancelMotion(player);
    player.clips.forEach(stopClip);
  }

  function reportAnnotation(player) {
    player.button.style.setProperty("--annotation-opacity", String(player.alpha));
  }

  function crop(player, clip, width, height) {
    if (!player.reel) return [0, 0, width, height];
    const scale = Math.max(player.canvas.width / width, player.canvas.height / height);
    const croppedWidth = player.canvas.width / scale;
    const croppedHeight = player.canvas.height / scale;
    const x = clip.id === "franka_robotiq-006" ? 0.25 : clip.id === "g1_inspire-001" ? 0.2 : 0.5;
    const y = player.button.dataset.stage === "human" ? 0.65 : 0.5;
    return [(width - croppedWidth) * x, (height - croppedHeight) * y, croppedWidth, croppedHeight];
  }

  function hasVisual(clip) {
    return clip.hasFrame || (clip.poster?.complete && clip.poster.naturalWidth > 0);
  }

  function paint(player) {
    if (!active(player)) return;
    const items = reelItems(player);
    const height = player.canvas.height;
    const visible = items.filter(({ y }) => y > -height && y < height);
    if (!visible.every(({ clip }) => hasVisual(clip))) return;
    const { context, canvas } = player;
    try {
      visible.forEach(({ clip, y }) => {
        const { atlas, frame } = clip;
        const destination = [0, y, canvas.width, height];
        context.globalAlpha = 1;
        if (clip.hasFrame) {
          const [sx, sy, sw, sh] = crop(player, clip, atlas.width, atlas.height);
          // RGB and annotations use the same cached decoder frame and moving rectangle.
          context.drawImage(frame, sx, sy, sw, sh, ...destination);
          if (player.alpha > 0) {
            const cell = atlas.views[player.button.dataset.overlay];
            context.globalAlpha = player.alpha;
            context.drawImage(frame, (cell % atlas.columns) * atlas.width + sx,
              Math.floor(cell / atlas.columns) * atlas.height + sy, sw, sh, ...destination);
          }
        } else {
          const { poster } = clip;
          context.drawImage(poster,
            ...crop(player, clip, poster.naturalWidth, poster.naturalHeight), ...destination);
        }
      });
      context.globalAlpha = 1;
      // Keep the divider on the exact rounded boundary used for both video crops.
      const seam = visible.length === 2 ? Math.max(...visible.map(({ y }) => y)) : null;
      player.button.style.setProperty("--reel-seam", seam === null ? "-2px" : `${seam / height * 100}%`);
      player.button.classList.add("is-ready");
      const dominant = items[player.position % 1 >= 0.5 && player.reel ? 1 : 0].clip;
      if (player.caption && player.caption.textContent !== dominant.label) {
        player.caption.textContent = dominant.label;
      }
    } catch {
      unavailable(player);
    }
  }

  function setAnnotation(player, target, immediate = false, duration = 240, restartAt = null) {
    const unchanged = player.target === target;
    player.target = target;
    player.button.classList.toggle("is-annotated", Boolean(target));
    player.button.setAttribute("aria-pressed", String(Boolean(target)));
    player.button.setAttribute("aria-label", `${target ? "Hide" : "Show"} ${player.label}`);
    if (unchanged && restartAt === null && !immediate && !reducedMotion?.matches) return;
    cancelAnimationFrame(player.fadeFrame);
    player.fadeFrame = null;
    if (immediate || reducedMotion?.matches || !active(player)) {
      player.alpha = target;
      reportAnnotation(player);
      paint(player);
      return;
    }
    const from = player.alpha;
    const started = restartAt ?? performance.now();
    const fade = (now) => {
      player.fadeFrame = null;
      if (!active(player)) return;
      const progress = Math.min(1, (now - started) / duration);
      const eased = progress * progress * (3 - 2 * progress);
      player.alpha = from + (target - from) * eased;
      reportAnnotation(player);
      paint(player);
      if (progress < 1 && !player.failed) player.fadeFrame = requestAnimationFrame(fade);
    };
    player.fadeFrame = requestAnimationFrame(fade);
  }

  function cancelAutoAnnotation(player) {
    clearTimeout(player.autoTimer);
    player.autoTimer = null;
    player.autoRevealed = false;
  }

  function canAutoAnnotate(player) {
    return active(player) && windowFocused && !reducedMotion?.matches &&
      !sharedHover && !player.hovered && !player.focused && !player.pinned;
  }

  function scheduleAutoAnnotation(player, delay = annotationIdle) {
    if (!canAutoAnnotate(player) || player.autoTimer !== null) return;
    player.autoTimer = setTimeout(() => {
      player.autoTimer = null;
      if (!canAutoAnnotate(player)) {
        cancelAutoAnnotation(player);
        return;
      }
      player.autoRevealed = !player.autoRevealed;
      setAnnotation(player, Number(player.autoRevealed), false, annotationFade);
      scheduleAutoAnnotation(player, annotationFade +
        (player.autoRevealed ? annotationHold : annotationIdle));
    }, delay);
  }

  function updateAnnotation(player, restartAt = null) {
    if (!canAutoAnnotate(player)) cancelAutoAnnotation(player);
    const reveal = sharedHover || player.pinned || (player.focused && !player.dismissed);
    setAnnotation(player, Number(active(player) && (reveal || player.autoRevealed)),
      false, 240, restartAt);
    scheduleAutoAnnotation(player);
  }

  function updateAnnotations() {
    const hovered = windowFocused && players.some((player) =>
      active(player) && player.hovered && !player.dismissed);
    // A shared transition retimes every fade, including an in-flight auto pulse.
    // Start from the current opacity so taking control never causes a jump.
    const restartAt = hovered !== sharedHover ? performance.now() : null;
    sharedHover = hovered;
    players.forEach((player) => updateAnnotation(player, restartAt));
  }

  function resetAnnotation(player, immediate = false) {
    const wasHovered = player.hovered;
    cancelAutoAnnotation(player);
    player.hovered = player.focused = player.pinned = player.dismissed = false;
    player.pointerFocus = false;
    setAnnotation(player, 0, immediate);
    if (wasHovered || sharedHover) updateAnnotations();
    else scheduleAutoAnnotation(player);
  }

  function unavailable(player) {
    player.failed = true;
    stopPlayback(player);
    resetAnnotation(player, true);
    player.button.classList.remove("is-ready");
    player.button.classList.add("is-unavailable");
    player.button.setAttribute("aria-disabled", "true");
  }

  function capture(player, clip, mediaTime = clip.video.currentTime) {
    const { video, frame } = clip;
    if (!active(player) || video.readyState < 2 || video.error) return false;
    if (clip.hasFrame && clip.mediaTime === mediaTime) return false;
    try {
      clip.frameContext.drawImage(video, 0, 0, frame.width, frame.height);
      clip.hasFrame = true;
      clip.mediaTime = mediaTime;
      return true;
    } catch (error) {
      // A decoder can briefly lack a frame while loading or wrapping its native loop.
      if (error.name !== "InvalidStateError") unavailable(player);
      return false;
    }
  }

  function moving(player) {
    return active(player) && player.reel && !reducedMotion?.matches &&
      reelItems(player).every(({ clip }) =>
        hasVisual(clip) && !clip.blocked && clip.video && !clip.video.paused);
  }

  function scheduleMotion(player) {
    if (!moving(player) || player.motionFrame !== null) return;
    if (player.motionTime === null) player.motionTime = performance.now();
    player.motionFrame = requestAnimationFrame((now) => {
      player.motionFrame = null;
      if (!moving(player)) {
        player.motionTime = null;
        return;
      }
      // Frozen tabs and delayed animation frames must not skip whole clips on return.
      const elapsed = Math.min(100, Math.max(0, now - player.motionTime));
      player.motionTime = now;
      const previous = Math.floor(player.position);
      player.position = modulo(player.position + elapsed / scrollDuration, player.clips.length);
      if (Math.floor(player.position) !== previous) {
        updateClips(player);
        // Hold precisely at the seam if neither a poster nor a frame has arrived yet.
        if (!reelItems(player).every(({ clip }) => hasVisual(clip))) {
          player.position = Math.floor(player.position);
        }
      }
      paint(player);
      scheduleMotion(player);
      if (player.motionFrame === null) player.motionTime = null;
    });
  }

  function scheduleFrames(player, clip) {
    const { video } = clip;
    if (!active(player) || !clip.wanted || clip.blocked || video.paused) return;
    if (video.requestVideoFrameCallback) {
      if (clip.videoFrame !== null) return;
      clip.videoFrame = video.requestVideoFrameCallback((_, metadata) => {
        clip.videoFrame = null;
        if (!active(player) || !clip.wanted || video.paused || clip.blocked) return;
        if (capture(player, clip, metadata.mediaTime)) paint(player);
        scheduleMotion(player);
        scheduleFrames(player, clip);
      });
    } else {
      if (clip.animationFrame !== null) return;
      clip.animationFrame = requestAnimationFrame((now) => {
        clip.animationFrame = null;
        if (!active(player) || !clip.wanted || video.paused || clip.blocked) return;
        if (now - clip.lastCapture >= 1000 / (clip.atlas.fps || 15)) {
          clip.lastCapture = now;
          if (capture(player, clip)) paint(player);
        }
        scheduleMotion(player);
        scheduleFrames(player, clip);
      });
    }
  }

  function play(player, clip, explicit = false) {
    if (!active(player) || !clip.wanted) return;
    if (explicit) clip.blocked = false;
    if (clip.blocked || clip.playPending || !clip.video.paused) return;
    const request = ++clip.playRequest;
    clip.playPending = true;
    const rejected = (error) => {
      if (request !== clip.playRequest) return;
      clip.playPending = false;
      if (error?.name === "AbortError" || !active(player) || !clip.wanted) return;
      if (error?.name === "NotSupportedError") unavailable(player);
      else {
        clip.blocked = true;
        cancelFrames(clip);
        cancelMotion(player);
      }
    };
    try {
      const result = clip.video.play();
      scheduleFrames(player, clip);
      Promise.resolve(result).then(() => {
        if (request !== clip.playRequest) {
          if ((!active(player) || !clip.wanted) && !clip.video.paused) clip.video.pause();
          return;
        }
        clip.playPending = false;
        if (!active(player) || !clip.wanted) stopClip(clip);
        else {
          scheduleFrames(player, clip);
          scheduleMotion(player);
        }
      }).catch(rejected);
    } catch (error) {
      rejected(error);
    }
  }

  function prepareClip(player, clip) {
    if (clip.video) return true;
    try {
      clip.video = clip === player.clips[0] ? player.originalVideo : document.createElement("video");
      const { video } = clip;
      video.classList.add("feature-source");
      // Decoders retain layout for frame callbacks, but their full atlas is never shown.
      video.style.opacity = "0";
      video.muted = video.defaultMuted = video.loop = video.playsInline = true;
      video.preload = "none";
      video.setAttribute("aria-hidden", "true");
      if (video !== player.originalVideo) player.button.appendChild(video);
      clip.frame = document.createElement("canvas");
      clip.frame.width = clip.frame.height = 0;
      clip.frameContext = clip.frame.getContext("2d", { alpha: false });
      if (!clip.frameContext) throw new Error("Canvas unavailable");
      ["loadeddata", "canplay", "playing"].forEach((type) => video.addEventListener(type, () => {
        if (!clip.loaded || !active(player)) return;
        if (capture(player, clip)) paint(player);
        if (!clip.wanted && !video.paused) video.pause();
        scheduleFrames(player, clip);
        scheduleMotion(player);
      }));
      video.addEventListener("pause", () => cancelFrames(clip));
      video.addEventListener("error", () => {
        if (clip.loaded && video.getAttribute("src")) unavailable(player);
      });
      clip.poster = clip === player.clips[0] ? player.button.querySelector(".feature-poster") : null;
      if (!clip.poster && clip.posterSource) {
        clip.poster = document.createElement("img");
        clip.poster.decoding = "async";
        clip.poster.addEventListener("load", () => {
          paint(player);
          scheduleMotion(player);
        });
        clip.poster.src = clip.posterSource;
      }
      return true;
    } catch {
      unavailable(player);
      return false;
    }
  }

  function loadClip(player, clip) {
    if (!prepareClip(player, clip)) return false;
    if (!clip.loaded) {
      const { atlas, frame } = clip;
      frame.width = atlas.width * atlas.columns;
      frame.height = atlas.height *
        Math.ceil((Math.max(...Object.values(atlas.views)) + 1) / atlas.columns);
      clip.loaded = true;
      clip.video.preload = "auto";
      clip.video.src = clip.atlas.src;
      try {
        clip.video.load();
      } catch {
        unavailable(player);
        return false;
      }
    }
    capture(player, clip);
    return !player.failed;
  }

  function updateClips(player, explicit = false) {
    const items = reelItems(player);
    const wanted = new Set(items.map(({ clip }) => clip));
    const following = player.reel && player.clips.length > 2
      ? player.clips[modulo(player.clips.indexOf(items[1].clip) + player.direction, player.clips.length)]
      : null;
    const cached = new Set([...wanted, following]);
    // Keep two visible clips and one lookahead; a long reel must not accumulate
    // a decoded video and a full atlas canvas for every example it has visited.
    player.clips.forEach((clip) => {
      if (clip.wanted && !wanted.has(clip)) stopClip(clip);
      clip.wanted = wanted.has(clip);
      if (!cached.has(clip)) releaseClip(clip);
    });
    for (const { clip } of items) {
      if (!loadClip(player, clip)) return;
      play(player, clip, explicit);
      scheduleFrames(player, clip);
    }
    // The next incoming clip gets a full viewport's travel time to load.
    if (following) loadClip(player, following);
  }

  function updatePlayback(player) {
    if (!active(player)) {
      stopPlayback(player);
      resetAnnotation(player, true);
      return;
    }
    updateClips(player);
    // Repaint RGB immediately on return, even when a cached media time is unchanged.
    paint(player);
    updateAnnotations();
    scheduleMotion(player);
  }

  root.querySelectorAll(".feature-player").forEach((button) => {
    const originalVideo = button.querySelector(".feature-source");
    const canvas = button.querySelector(".feature-canvas");
    if (!originalVideo || !canvas) return;
    const human = button.dataset.stage === "human";
    const atlasGroup = human ? atlases.human : atlases.robots;
    const metadata = human ? transfer.human : transfer.robots;
    const ids = [...new Set((button.dataset.clips || button.dataset.clip || "").split(/\s+/).filter(Boolean))];
    const clips = ids.map((id) => {
      const record = metadata?.find((item) => item.id === id);
      return {
        id, atlas: atlasGroup?.[id], label: record?.label || id,
        posterSource: human ? record?.variants?.rgb?.poster : record?.poster,
        video: null, loaded: false, hasFrame: false, mediaTime: null,
        lastCapture: -Infinity, playRequest: 0, playPending: false, blocked: false,
        wanted: false, videoFrame: null, animationFrame: null,
      };
    });
    const player = {
      button, originalVideo, canvas, clips, visible: false, failed: false, activated: false,
      reel: clips.length > 1, position: 0, direction: button.dataset.direction === "down" ? -1 : 1,
      motionFrame: null, motionTime: null, fadeFrame: null, alpha: 0, target: 0,
      autoTimer: null, autoRevealed: false,
      hovered: false, focused: false, pinned: false, dismissed: false,
      pointerType: "", pointerFocus: false, label: button.dataset.overlayLabel || "annotations",
      caption: button.closest?.("figure")?.querySelector(".feature-current-label"),
    };
    originalVideo.style.opacity = "0";
    resetAnnotation(player, true);
    if (!clips.length || clips.some(({ atlas }) => !atlas?.src || atlas.views?.rgb !== 0 ||
        !Number.isInteger(atlas.views[button.dataset.overlay]) ||
        ![atlas.width, atlas.height, atlas.columns].every((value) => Number.isInteger(value) && value > 0))) {
      unavailable(player);
      return;
    }
    try {
      canvas.width = player.reel ? 360 : clips[0].atlas.width;
      canvas.height = player.reel ? 270 : clips[0].atlas.height;
      player.context = canvas.getContext("2d", { alpha: false });
      if (!player.context) throw new Error("Canvas unavailable");
    } catch {
      unavailable(player);
      return;
    }
    if (!prepareClip(player, clips[0])) return;
    players.push(player);

    button.addEventListener("pointerenter", (event) => {
      if (event.pointerType !== "mouse" || fineHover?.matches === false) return;
      player.hovered = true;
      player.dismissed = false;
      updateAnnotations();
    });
    button.addEventListener("pointerleave", () => {
      player.hovered = false;
      updateAnnotations();
    });
    button.addEventListener("pointerdown", (event) => {
      player.pointerType = event.pointerType;
      player.pointerFocus = true;
      player.focused = false;
      if (event.pointerType !== "mouse") player.hovered = false;
      updateAnnotations();
    });
    button.addEventListener("focus", () => {
      player.focused = !player.pointerFocus && button.matches(":focus-visible");
      player.pointerFocus = false;
      player.dismissed = false;
      updateAnnotations();
    });
    button.addEventListener("blur", () => resetAnnotation(player));
    button.addEventListener("click", (event) => {
      if (!player.visible || document.hidden || player.failed) return;
      if (saveData && !player.activated) {
        player.activated = true;
        updatePlayback(player);
      }
      const pointerType = event.pointerType || player.pointerType;
      if (event.detail === 0 || pointerType !== "mouse") {
        player.pinned = player.autoRevealed || !player.target;
        player.dismissed = !player.pinned;
        updateAnnotations();
      }
      // Only explicit activation retries a denied autoplay request.
      player.clips.filter((clip) => clip.wanted && clip.blocked).forEach((clip) => play(player, clip, true));
    });
    button.addEventListener("keydown", (event) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      if (sharedHover) players.forEach((item) => resetAnnotation(item));
      else resetAnnotation(player);
    });
  });

  if (!players.length) return;
  const byButton = new Map(players.map((player) => [player.button, player]));
  let visibilityFrame = null;
  function checkVisibility() {
    visibilityFrame = null;
    players.forEach((player) => {
      const bounds = player.button.getBoundingClientRect();
      const visible = bounds.bottom > 0 && bounds.top < window.innerHeight &&
        bounds.right > 0 && bounds.left < window.innerWidth &&
        bounds.width > 0 && bounds.height > 0;
      if (visible !== player.visible) {
        player.visible = visible;
        updatePlayback(player);
      }
    });
  }
  function scheduleVisibility() {
    if (visibilityFrame === null) visibilityFrame = requestAnimationFrame(checkVisibility);
  }
  let observer;
  try {
    observer = new window.IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        const player = byButton.get(entry.target);
        if (!player) return;
        player.visible = entry.isIntersecting && entry.intersectionRatio !== 0;
        updatePlayback(player);
      });
    }, { threshold: [0, 0.01] });
    players.forEach((player) => observer.observe(player.button));
  } catch {
    observer?.disconnect();
    window.addEventListener("scroll", scheduleVisibility, { passive: true });
    window.addEventListener("resize", scheduleVisibility, { passive: true });
    checkVisibility();
  }
  document.addEventListener("visibilitychange", () => {
    cancelAnimationFrame(visibilityFrame);
    visibilityFrame = null;
    if (!document.hidden) checkVisibility();
    players.forEach(updatePlayback);
  });
  window.addEventListener("blur", () => {
    windowFocused = false;
    players.forEach((player) => resetAnnotation(player));
  });
  window.addEventListener("focus", () => {
    windowFocused = true;
    updateAnnotations();
  });
  const updateMotion = () => players.forEach((player) => {
    cancelMotion(player);
    updateAnnotation(player);
    setAnnotation(player, player.target, true);
    scheduleMotion(player);
  });
  if (reducedMotion?.addEventListener) reducedMotion.addEventListener("change", updateMotion);
  else reducedMotion?.addListener?.(updateMotion);
})();
