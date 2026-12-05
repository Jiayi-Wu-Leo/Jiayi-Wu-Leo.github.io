(() => {
  "use strict";
  const section = document.querySelector("#showcase");
  if (!section || !window.OMNISTAGE_RESULTS) return;
  const data = window.OMNISTAGE_RESULTS.s.find(group => group.id === "more").c;
  const names = {
    "035":"Outdoor meditation","036":"Strength training","037":"Martial arts",
    "038":"Studio performance","039":"Three-person scene","040":"Loft dance",
    "041":"On stage","042":"Pink studio","043":"Character performance",
    "044":"Colored lighting","045":"Portrait in motion","046":"Two-person interview",
    "047":"Low-light scene","048":"Urban performance","049":"On the court",
    "050":"Sunlit room","051":"Outdoor portrait","052":"In the driver's seat",
    "053":"Garden conversation","054":"Two-person cast","055":"At the table",
    "056":"Street scene","057":"Camera and character","058":"In the kitchen",
    "059":"Writing in space"
  };
  const order = ["049","038","053","040","039","042","058","044"];
  const cases = [...order.map(id => data.find(item => item.i === id)),
    ...data.filter(item => !order.includes(item.i))];
  const stage = document.querySelector("#showcase-stage");
  const output = document.querySelector("#showcase-output");
  const geometry = document.querySelector("#showcase-geometry");
  const videos = [output, geometry];
  const references = document.querySelector("#showcase-references");
  const picker = document.querySelector("#scene-picker");
  const status = document.querySelector("#showcase-status");
  const sharedIds = window.OmniStageSharedIds?.create(document.querySelector("#showcase-shared-ids"));
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  const connection = globalThis.navigator?.connection;
  const canAutoplay = () => !reduced.matches && !connection?.saveData;
  let index = 0, initialized = false, wantsPlayback = canAutoplay();
  let visible = false, near = false, pageActive = true, loaded = false;
  let generation = 0, playbackVersion = 0, pendingPlay = 0;
  let loadingTimer = 0, readyTimer = 0, syncTimer = 0, lastTime = 0, hasError = false;
  const mediaListeners = [];
  videos.forEach(video => { video.defaultMuted = true; video.muted = true; video.loop = true; video.playsInline = true; });

  function fitReferences() {
    const layout = references.firstElementChild;
    if (!layout) return;
    const ratios = cases[index].r;
    const width = layout.clientWidth, height = layout.clientHeight;
    const gap = parseFloat(getComputedStyle(layout).gap) || 6;
    let low = 0, high = height;
    for (let attempt = 0; attempt < 24; attempt++) {
      const size = (low + high) / 2;
      let rows = 1, used = 0;
      for (const ratio of ratios) {
        const itemWidth = ratio * size;
        if (used && used + gap + itemWidth > width) { rows++; used = 0; }
        used += (used ? gap : 0) + itemWidth;
      }
      if (rows * size + (rows - 1) * gap <= height && ratios.every(ratio => ratio * size <= width)) low = size;
      else high = size;
    }
    const size = Math.max(1, Math.floor(low - .5));
    [...layout.children].forEach((image, i) => {
      image.style.width = `${size * ratios[i]}px`;
      image.style.height = `${size}px`;
    });
  }
  if (typeof ResizeObserver === "function") new ResizeObserver(fitReferences).observe(references);
  else addEventListener("resize", fitReferences, {passive: true});

  function clearLoading() {
    clearTimeout(loadingTimer);
    loadingTimer = 0;
    clearInterval(readyTimer);
    readyTimer = 0;
    if (!hasError) status.textContent = "";
  }

  function pauseVideos() {
    playbackVersion += 1;
    pendingPlay = 0;
    clearInterval(syncTimer);
    syncTimer = 0;
    videos.forEach(video => video.pause());
  }

  function releaseMedia() {
    pauseVideos();
    clearLoading();
    if (!loaded && videos.every(video => !video.getAttribute("src"))) return;
    generation += 1;
    loaded = false;
    lastTime = 0;
    mediaListeners.splice(0).forEach(({video, ready, error}) => {
      video.removeEventListener("canplay", ready);
      video.removeEventListener("loadeddata", ready);
      video.removeEventListener("error", error);
    });
    videos.forEach(video => {
      video.removeAttribute("src");
      video.preload = "none";
      video.load();
      video.playbackRate = 1;
    });
  }

  const shouldPlay = () => visible && near && pageActive && wantsPlayback && !document.hidden && !hasError;

  function synchronize() {
    if (!shouldPlay() || !videos.every(video => video.readyState >= 2)) return;
    const time = output.currentTime;
    const wrapped = time + .5 < lastTime;
    lastTime = time;
    const drift = geometry.currentTime - time;
    if (wrapped || Math.abs(drift) > .3) {
      geometry.currentTime = Math.min(time, geometry.duration || time);
      geometry.playbackRate = 1;
    } else {
      geometry.playbackRate = Math.abs(drift) < .04 ? 1 : Math.max(.95, Math.min(1.05, 1 - drift * .5));
    }
    if (videos.some(video => video.paused)) startPlayback();
  }

  function startPlayback() {
    if (!shouldPlay() || !loaded || !videos.every(video => video.readyState >= 2)) return;
    if (pendingPlay || videos.every(video => !video.paused)) return;
    if (Math.abs(geometry.currentTime - output.currentTime) > .1) geometry.currentTime = output.currentTime;
    const currentGeneration = generation;
    const version = ++playbackVersion;
    pendingPlay = version;
    Promise.all(videos.map(video => video.play())).then(() => {
      if (currentGeneration !== generation || version !== playbackVersion) return;
      pendingPlay = 0;
      if (!shouldPlay()) { pauseVideos(); return; }
      if (!syncTimer) syncTimer = setInterval(synchronize, 300);
    }).catch(error => {
      if (currentGeneration !== generation || version !== playbackVersion) return;
      pendingPlay = 0;
      if (error.name === "AbortError" || !shouldPlay()) return;
      wantsPlayback = false;
      if (error.name !== "NotAllowedError") {
        hasError = true;
        status.textContent = "This video could not load. Select the scene to retry.";
      }
      pauseVideos();
    });
  }

  function load() {
    if (loaded || !near || !pageActive || !wantsPlayback || document.hidden || hasError) return;
    loaded = true;
    const currentGeneration = ++generation;
    videos.forEach(video => {
      const source = video.dataset.src;
      const isCurrent = () => currentGeneration === generation && video.getAttribute("src") === source;
      const ready = () => {
        if (!isCurrent() || !videos.every(item => item.readyState >= 2)) return;
        clearLoading();
        startPlayback();
      };
      const error = () => {
        if (!isCurrent() || !video.error) return;
        hasError = true;
        clearLoading();
        status.textContent = "This video could not load. Select the scene to retry.";
        pauseVideos();
      };
      video.addEventListener("canplay", ready);
      video.addEventListener("loadeddata", ready);
      video.addEventListener("error", error);
      mediaListeners.push({video, ready, error});
      video.preload = "auto";
      video.src = source;
      video.load();
    });
    loadingTimer = setTimeout(() => {
      if (currentGeneration === generation && pageActive && !document.hidden && !hasError &&
          !videos.every(video => video.readyState >= 2)) status.textContent = "Loading scene…";
    }, 1000);
  }

  function watchReadiness() {
    if (readyTimer || !loaded) return;
    const currentGeneration = generation;
    const check = () => {
      if (currentGeneration !== generation || !loaded || !near || !pageActive ||
          !wantsPlayback || document.hidden || hasError) {
        clearInterval(readyTimer);
        readyTimer = 0;
        return;
      }
      if (videos.every(video => video.readyState >= 2)) {
        clearLoading();
        startPlayback();
      }
    };
    check();
    if (!videos.every(video => video.readyState >= 2)) readyTimer = setInterval(check, 150);
  }

  function refreshVisibility() {
    const bounds = stage.getBoundingClientRect();
    const horizontal = bounds.right > 0 && bounds.left < innerWidth;
    visible = horizontal && bounds.bottom > 0 && bounds.top < innerHeight;
    near = horizontal && bounds.bottom > -300 && bounds.top < innerHeight + 300;
  }

  function reconcile() {
    if (!pageActive || !near) { releaseMedia(); return; }
    if (document.hidden || !wantsPlayback || hasError) {
      pauseVideos();
      clearLoading();
      return;
    }
    load();
    watchReadiness();
    if (visible) startPlayback();
    else pauseVideos();
  }

  function selectScene(next, reveal = false) {
    const selected = (next + cases.length) % cases.length;
    if (reveal) wantsPlayback = true;
    const changed = !initialized || selected !== index;
    if (changed || hasError) {
      releaseMedia();
      index = selected;
      hasError = false;
      status.textContent = "";
      const item = cases[index];
      videos.forEach((video, number) => {
        const method = number === 0 ? "ours" : "normal";
        video.poster = `v/${item.i}/${method}.jpg`;
        video.dataset.src = `v/${item.i}/${method}.mp4`;
      });
      if (changed) {
        const layout = document.createElement("div");
        layout.className = "reference-layout";
        references.replaceChildren(layout);
        item.r.forEach((ratio, n) => {
          const image = document.createElement("img");
          image.alt = `Appearance reference ${n + 1} for ${names[item.i].toLowerCase()}`;
          image.width = Math.round(120 * ratio);
          image.height = 120;
          image.decoding = "async";
          image.fetchPriority = "high";
          image.style.setProperty("--reference-ratio", ratio);
          image.src = `r/${item.i}/${n}.jpg`;
          layout.append(image);
        });
        fitReferences();
      }
      initialized = true;
    }
    const scene = cases[index];
    const refColors = scene.r.map((_, reference) =>
      window.OMNISTAGE_REFERENCE_COLORS?.[scene.i]?.[reference] ?? null);
    sharedIds?.select(scene.i, refColors, reveal);
    const buttons = [...picker.querySelectorAll("button")];
    buttons.forEach((button, n) => button.setAttribute("aria-pressed", String(n === index)));
    if (reveal) {
      const active = buttons[index];
      picker.scrollTo({
        left: active.offsetLeft - (picker.clientWidth - active.clientWidth) / 2,
        behavior: reduced.matches ? "instant" : "smooth"
      });
    }
    refreshVisibility();
    reconcile();
  }

  const eagerPreviews = innerWidth <= 700 ? 3 : 8;
  cases.forEach((item, n) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "scene-choice";
    button.setAttribute("aria-label", `Show ${names[item.i].toLowerCase()}`);
    button.setAttribute("aria-pressed", String(n === 0));
    const image = document.createElement("img");
    image.alt = "";
    image.width = 160;
    image.height = 90;
    image.loading = n < eagerPreviews ? "eager" : "lazy";
    image.decoding = "async";
    image.fetchPriority = "low";
    image.src = `v/${item.i}/preview.webp`;
    button.append(image);
    button.addEventListener("click", () => selectScene(n, true));
    picker.append(button);
  });
  document.querySelector("#showcase-previous").addEventListener("click", () => selectScene(index - 1, true));
  document.querySelector("#showcase-next").addEventListener("click", () => selectScene(index + 1, true));
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) refreshVisibility();
    reconcile();
  });
  const onPreferenceChange = () => {
    wantsPlayback = canAutoplay();
    releaseMedia();
    reconcile();
  };
  if (reduced.addEventListener) reduced.addEventListener("change", onPreferenceChange);
  else reduced.addListener(onPreferenceChange);
  let savingData = Boolean(connection?.saveData);
  connection?.addEventListener?.("change", () => {
    if (Boolean(connection.saveData) === savingData) return;
    savingData = Boolean(connection.saveData);
    onPreferenceChange();
  });
  addEventListener("pagehide", () => {
    pageActive = false;
    releaseMedia();
  });
  addEventListener("pageshow", () => {
    pageActive = true;
    refreshVisibility();
    reconcile();
  });
  if (typeof IntersectionObserver === "function") {
    const visibility = new IntersectionObserver(entries => {
      visible = entries[0].isIntersecting;
      if (visible) near = true;
      reconcile();
    }, {threshold: .08});
    visibility.observe(stage);
    const proximity = new IntersectionObserver(entries => {
      near = entries[0].isIntersecting;
      if (!near) visible = false;
      reconcile();
    }, {rootMargin: "300px 0px"});
    proximity.observe(stage);
  } else {
    const update = () => { refreshVisibility(); reconcile(); };
    addEventListener("scroll", update, {passive: true});
    addEventListener("resize", update, {passive: true});
  }
  selectScene(0);
})();
