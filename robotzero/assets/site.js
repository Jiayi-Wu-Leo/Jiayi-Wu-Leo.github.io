(() => {
  "use strict";
  const data = window.ROBOTZERO_RESULTS;
  if (!data) return;
  const $ = (selector) => document.querySelector(selector);
  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
  const compactPlayback = window.matchMedia("(max-width: 760px), (pointer: coarse)");
  const saveData = Boolean(navigator.connection?.saveData);
  const autoplay = !reduceMotion.matches && !saveData;
  const players = new Set();
  const formatTime = (seconds) => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, "0")}`;
  const posterFor = (src) => `assets/posters/${src.replace(/^videos\//, "").replace(/\.mp4$/i, ".jpg")}`;
  const release = (video) => {
    video.pause();
    video.removeAttribute("src");
    video.load();
  };

  // Related clips share a clock; only visible players load and play their media.
  class VideoGroup {
    constructor(root, options = {}) {
      this.root = root;
      this.button = options.button;
      this.progress = options.progress;
      this.time = options.time;
      this.status = options.status;
      this.fallbackOnly = Boolean(options.fallbackOnly);
      this.onActivity = options.onActivity;
      this.onCycleEnd = options.onCycleEnd;
      this.synchronized = options.synchronized !== false;
      this.wantsPlay = autoplay;
      this.visible = false;
      this.videos = [];
      this.version = 0;
      this.frame = null;
      this.pendingPlay = new Map();
      this.resumeAfterSeek = new Set();
      this.failedVideos = new Set();
      this.lastCorrection = new Map();
      this.lastSync = -Infinity;
      this.cycleHeld = false;
      this.mediaCleanup = [];
      this.tileObserver = null;
      this.tileGeneration = 0;
      this.tileStreams = new Map();
      this.videoTiles = new Map();
      this.visibleTiles = new Set();
      this.scrubbing = false;
      this.button?.addEventListener("click", () => {
        this.wantsPlay = !this.wantsPlay;
        if (this.wantsPlay) this.failedVideos.clear();
        this.update();
        this.label();
      });
      options.restart?.addEventListener("click", () => this.seek(0));
      this.progress?.addEventListener("input", () => this.seek(Number(this.progress.value) / 1000));
      this.progress?.addEventListener("pointerdown", () => { this.scrubbing = true; });
      ["pointerup", "pointercancel", "change", "blur"].forEach((event) => {
        this.progress?.addEventListener(event, () => { this.scrubbing = false; });
      });
      this.observer = new IntersectionObserver((entries) => {
        this.visible = entries[0].isIntersecting;
        this.update();
      }, { threshold: 0.06 });
      this.observer.observe(root);
      const updateViewport = () => { this.observeTiles(); this.update(); };
      if (compactPlayback.addEventListener) compactPlayback.addEventListener("change", updateViewport);
      else compactPlayback.addListener?.(updateViewport);
      players.add(this);
      this.label();
    }
    label() {
      if (!this.button) return;
      if (this.fallbackOnly) this.button.hidden = this.wantsPlay;
      this.button.textContent = this.wantsPlay ? "Ⅱ Pause" : "▶ Play";
      this.button.setAttribute("aria-label", `${this.wantsPlay ? "Pause" : "Play"} ${this.root.id === "showcase" ? "showcase" : "comparison"} videos`);
    }
    setVideos(videos, { preservePlayback = false } = {}) {
      const nextVideos = Array.from(videos);
      const retained = new Set(preservePlayback ? nextVideos.filter((video) => this.videos.includes(video)) : []);
      this.version += 1;
      for (const video of this.pendingPlay.keys()) if (!retained.has(video)) this.pendingPlay.delete(video);
      for (const video of this.resumeAfterSeek) if (!retained.has(video)) this.resumeAfterSeek.delete(video);
      for (const video of this.failedVideos) if (!retained.has(video)) this.failedVideos.delete(video);
      for (const video of this.lastCorrection.keys()) if (!retained.has(video)) this.lastCorrection.delete(video);
      if (!preservePlayback) {
        this.lastSync = -Infinity;
        this.cycleHeld = false;
      }
      this.mediaCleanup.forEach((cleanup) => cleanup());
      this.mediaCleanup = [];
      if (!preservePlayback) {
        cancelAnimationFrame(this.frame);
        this.frame = null;
      }
      this.videos.forEach((video) => { if (!retained.has(video)) release(video); });
      this.videos = nextVideos;
      const version = this.version;
      const listen = (video, event, callback) => {
        video.addEventListener(event, callback);
        this.mediaCleanup.push(() => video.removeEventListener(event, callback));
      };
      this.videos.forEach((video) => {
        video.muted = true;
        video.playsInline = true;
        if (!retained.has(video)) video.playbackRate = 1;
        const ready = () => {
          if (version !== this.version) return;
          if (this.status && this.videos.every((item) => item.readyState >= 2)) this.status.textContent = "";
          if (this.active()) this.play();
        };
        listen(video, "loadeddata", ready);
        listen(video, "canplay", ready);
        listen(video, "seeked", ready);
        if (this.synchronized && video !== this.videos[0]) listen(video, "ended", ready);
        listen(video, "error", () => {
          if (version !== this.version) return;
          if (video.getAttribute("src")) {
            this.failedVideos.add(video);
            if (this.status) this.status.textContent = "A video could not load. Try another example.";
          }
        });
      });
      if (this.status) this.status.textContent = "";
      if (!preservePlayback) {
        if (this.progress) this.progress.value = 0;
        if (this.time) this.time.textContent = "0:00";
      }
      if (this.synchronized && this.videos[0]) {
        listen(this.videos[0], "ended", () => {
          if (version === this.version) this.finishCycle();
        });
      }
      this.observeTiles();
      this.update();
    }
    observeTiles() {
      if (!compactPlayback.matches || this.videos.length < 2) {
        this.tileGeneration++;
        this.tileObserver?.disconnect();
        this.tileObserver = null;
        this.tileStreams.clear();
        this.videoTiles.clear();
        this.visibleTiles.clear();
        return;
      }
      try {
        if (!this.tileObserver) {
          const generation = ++this.tileGeneration;
          this.tileObserver = new IntersectionObserver((entries) => {
            if (generation !== this.tileGeneration) return;
            let changed = false;
            entries.forEach((entry) => {
              if (!this.tileStreams.has(entry.target)) return;
              const visible = entry.isIntersecting && entry.intersectionRatio > 0;
              if (visible === this.visibleTiles.has(entry.target)) return;
              if (visible) this.visibleTiles.add(entry.target);
              else this.visibleTiles.delete(entry.target);
              changed = true;
            });
            if (changed) this.update();
          }, { threshold: [0, 0.01] });
        }
        const previousTiles = new Set(this.tileStreams.keys());
        this.tileStreams.clear();
        this.videoTiles.clear();
        this.videos.forEach((video) => {
          // Cropped videos can extend beyond their visible frame. Observe the
          // window shared by RGB/contact, rather than the transformed video.
          const tile = video.closest(".media-window") || video.closest(".contact-figure") || video.parentElement;
          this.videoTiles.set(video, tile);
          if (!this.tileStreams.has(tile)) this.tileStreams.set(tile, []);
          this.tileStreams.get(tile).push(video);
        });
        previousTiles.forEach((tile) => {
          if (this.tileStreams.has(tile)) return;
          this.tileObserver.unobserve(tile);
          this.visibleTiles.delete(tile);
        });
        this.tileStreams.forEach((_, tile) => {
          if (previousTiles.has(tile)) return;
          const bounds = tile.getBoundingClientRect();
          if (bounds.bottom > 0 && bounds.top < window.innerHeight &&
              bounds.right > 0 && bounds.left < window.innerWidth &&
              bounds.width > 0 && bounds.height > 0) this.visibleTiles.add(tile);
          this.tileObserver.observe(tile);
        });
      } catch {
        // A browser without tile observation keeps the existing whole-row mode.
        this.tileObserver?.disconnect();
        this.tileGeneration++;
        this.tileObserver = null;
        this.tileStreams.clear();
        this.videoTiles.clear();
        this.visibleTiles.clear();
      }
    }
    wanted(video) {
      return !this.tileObserver || video === this.videos[0] ||
        this.visibleTiles.has(this.videoTiles.get(video));
    }
    releaseHiddenVideos() {
      if (!this.tileObserver) return;
      this.videos.forEach((video) => {
        if (this.wanted(video) || !video.getAttribute("src")) return;
        this.pendingPlay.delete(video);
        this.resumeAfterSeek.delete(video);
        this.failedVideos.delete(video);
        this.lastCorrection.delete(video);
        release(video);
      });
    }
    active() { return this.visible && this.wantsPlay && !document.hidden; }
    finishCycle() {
      if (!this.active() || this.cycleHeld || !this.videos[0]?.ended || this.videos[0].seeking) return;
      const version = this.version;
      // Claim this ending before a callback can navigate or rebind media.
      this.cycleHeld = true;
      const repeat = this.onCycleEnd?.() !== false;
      if (version !== this.version) return;
      if (!repeat) {
        this.videos.forEach((video) => { if (!video.paused) video.pause(); });
        cancelAnimationFrame(this.frame);
        this.frame = null;
        return;
      }
      this.seek(0);
    }
    prepare() {
      // Readiness events start each stream independently; a slow baseline never
      // holds the rest of the comparison behind a group-wide loading barrier.
      this.videos.forEach((video) => {
        if (this.wanted(video) && !video.getAttribute("src")) {
          video.preload = "auto";
          video.src = video.dataset.src;
          video.load();
        }
      });
    }
    update() {
      this.onActivity?.(this.active());
      this.releaseHiddenVideos();
      if (this.visible && !document.hidden && this.videos.some((v) => !v.getAttribute("src"))) {
        if (this.wantsPlay) this.prepare();
      }
      if (!this.active()) {
        this.videos.forEach((video) => video.pause());
        cancelAnimationFrame(this.frame);
        this.frame = null;
      } else this.play();
    }
    bufferedAt(video, time) {
      for (let index = 0; index < video.buffered.length; index++) {
        if (time >= video.buffered.start(index) && time <= video.buffered.end(index)) return true;
      }
      return false;
    }
    play() {
      if (!this.active() || this.cycleHeld) return;
      const leader = this.videos[0];
      // A queued ending may arrive after the row/tab pauses. Resume that
      // completed cycle exactly once when the group becomes active again.
      if (this.synchronized && leader?.ended && !leader.seeking) {
        this.finishCycle();
        return;
      }
      if (this.synchronized && (!leader || leader.readyState < 2)) return;
      this.videos.forEach((video) => {
        if (!this.wanted(video) || video.readyState < 2 || video.seeking || (!video.paused && !video.ended) ||
            this.pendingPlay.has(video) || this.failedVideos.has(video)) return;
        if (this.synchronized && video !== leader && Number.isFinite(video.duration)) {
          if (leader.paused || leader.seeking || leader.readyState < 3) return;
          // A shorter stream may finish just before GT. Hold its final frame
          // there, but allow it to rejoin once GT has started the next pass.
          if (video.ended && leader.currentTime >= video.duration - 0.08) return;
          const target = Math.min(leader.currentTime, Math.max(0, video.duration - 0.01));
          if (!this.resumeAfterSeek.has(video) && (video.ended || Math.abs(video.currentTime - target) > 0.15)) {
            if (!this.bufferedAt(video, target)) return;
            this.resumeAfterSeek.add(video);
            video.currentTime = target;
          }
        }
        // Rewinding is asynchronous in browsers. seeked retries this stream
        // after its old ended state and decoder position have both cleared.
        if (video.seeking || video.ended) return;
        // Let a completed seek play before correcting drift again. Otherwise a
        // slow decoder can keep chasing the advancing GT clock without playing.
        if (this.resumeAfterSeek.delete(video)) this.lastCorrection.set(video, performance.now());
        const attempt = {};
        this.pendingPlay.set(video, attempt);
        const currentAttempt = () => this.pendingPlay.get(video) === attempt && this.videos.includes(video);
        video.play().then(() => {
          if (currentAttempt() && !this.active()) video.pause();
        }, (error) => {
          if (!currentAttempt() || error.name === "AbortError") return;
          this.failedVideos.add(video);
          if (error.name === "NotAllowedError" && this.wantsPlay) {
            this.wantsPlay = false;
            this.update();
            this.label();
          }
        }).finally(() => {
          if (this.pendingPlay.get(video) === attempt) this.pendingPlay.delete(video);
        });
      });
      if (this.frame === null) this.frame = requestAnimationFrame(() => this.tick());
    }
    tick() {
      this.frame = null;
      if (!this.active() || this.cycleHeld) return;
      const leader = this.videos[0];
      if (leader && Number.isFinite(leader.duration) && leader.duration > 0) {
        if (this.progress && !this.scrubbing) this.progress.value = Math.round(leader.currentTime / leader.duration * 1000);
        if (this.time) this.time.textContent = formatTime(leader.currentTime);
        const now = performance.now();
        if (this.synchronized && now - this.lastSync >= 160) {
          this.lastSync = now;
          const clockRunning = !leader.paused && !leader.seeking && leader.readyState >= 3;
          this.videos.slice(1).forEach((video) => {
            if (!this.wanted(video)) return;
            if (!clockRunning) {
              video.playbackRate = 1;
              if (!video.paused) video.pause();
              return;
            }
            if (video.paused || video.readyState < 3 || video.seeking || video.ended) {
              video.playbackRate = 1;
              return;
            }
            const target = Math.min(leader.currentTime, Math.max(0, video.duration - 0.01));
            const drift = target - video.currentTime;
            if (!this.bufferedAt(video, target)) {
              video.playbackRate = 1;
              return;
            }
            if (Math.abs(drift) > 0.22) {
              // A hard correction is reserved for a real discontinuity, never
              // repeated each frame while the decoder is catching up.
              video.playbackRate = 1;
              if (now - (this.lastCorrection.get(video) ?? -Infinity) >= 1000) {
                video.currentTime = target;
                this.lastCorrection.set(video, now);
              }
            } else video.playbackRate = Math.abs(drift) > 0.08 ? (drift > 0 ? 1.04 : 0.96) : 1;
          });
          this.play();
        }
      }
      if (!this.cycleHeld && this.frame === null) this.frame = requestAnimationFrame(() => this.tick());
    }
    seek(ratio) {
      const leader = this.videos[0];
      if (!leader || !Number.isFinite(leader.duration)) return;
      this.cycleHeld = false;
      this.lastCorrection.clear();
      this.lastSync = -Infinity;
      const time = ratio * Math.max(0, leader.duration - 0.04);
      // Old play promises must not block the next pass while the decoder seeks.
      this.pendingPlay.clear();
      this.resumeAfterSeek.clear();
      this.videos.forEach((video) => {
        video.pause();
        video.playbackRate = 1;
        if (video.readyState >= 1) {
          this.resumeAfterSeek.add(video);
          video.currentTime = Math.min(time, Math.max(0, video.duration - 0.04));
        }
      });
      if (this.progress) this.progress.value = ratio * 1000;
      if (this.time) this.time.textContent = formatTime(time);
      if (this.active()) this.play();
    }
  }

  function makeTile(figure, caption, deferPoster = false) {
    const tile = document.createElement("figure");
    tile.className = `result-tile${figure.classes.includes("ours") ? " is-ours" : ""}`;
    const window = document.createElement("div");
    window.className = "media-window";
    window.style.aspectRatio = figure.aspect;
    for (const media of figure.media) {
      const element = document.createElement(media.type === "img" ? "img" : "video");
      element.style.cssText = media.style;
      if (media.type === "img") {
        element.src = media.src;
        element.alt = caption;
        element.loading = "lazy";
      } else {
        element.dataset.src = media.src;
        element.preload = "none";
        element.muted = true;
        element.playsInline = true;
        element.setAttribute("aria-label", `${caption}${media.overlay ? " with predicted contact" : ""}`);
        element.dataset.poster = posterFor(media.src);
        if (!deferPoster) element.poster = element.dataset.poster;
        if (media.overlay) element.className = "contact-overlay";
      }
      window.append(element);
    }
    const label = document.createElement("figcaption");
    label.textContent = caption;
    tile.append(window, label);
    return tile;
  }
  // Begin with contact-reviewed samples, while keeping every sample browsable.
  const embodimentFamilies = [
    { id: "grippers", label: "Grippers", examples: [
      ["xarm_robotiq", "015", "xArm · Robotiq"], ["franka_tri", "003", "Franka · Tri-gripper"],
      ["franka_robotiq", "006", "Franka · Robotiq"],
    ] },
    { id: "dexterous-hands", label: "Dexterous hands", examples: [
      ["xarm_allegro", "001", "xArm · Allegro"], ["xarm_inspire", "006", "xArm · Inspire"],
      ["vega_sharpa", "001", "Vega · Sharpa"], ["g1_inspire", "001", "G1 · Inspire"],
    ] },
  ];
  const comparisonMethods = [
    ["GT video", "Ground truth"], ["Ours", "RobotZero"],
    ["OSCAR", "OSCAR"], ["IRASim", "IRASim"],
    ["MVA", "MVA"], ["InterDyn", "InterDyn"], ["DreamDojo", "DreamDojo"], ["DaS", "DaS"],
  ];
  const defaultBaselines = comparisonMethods.slice(2).map(([method]) => method);
  const baselineCatalog = [...defaultBaselines, "Cosmos3-Nano", "RynnWorld-Teleop", "Ctrl-World"];
  const availableBaselines = (clip) => baselineCatalog.filter((method) =>
    clip.figures.some((figure) => figure.label === method));
  function resolveBaselines(clip, preferences) {
    const available = availableBaselines(clip);
    const used = new Set();
    const selected = preferences.map((method) => {
      if (!available.includes(method) || used.has(method)) return null;
      used.add(method);
      return method;
    });
    // Reserve valid preferences before filling unavailable slots, so a
    // fallback never displaces another slot or creates duplicate comparisons.
    return selected.map((method) => {
      if (method) return method;
      const fallback = available.find((item) => !used.has(item));
      used.add(fallback);
      return fallback;
    });
  }
  function updateBaselinePicker(select, available, selected, slot) {
    select.replaceChildren(...available.map((method) => {
      const option = document.createElement("option");
      option.value = method;
      option.textContent = method;
      option.disabled = selected.some((item, index) => index !== slot && item === method);
      return option;
    }));
    select.value = selected[slot];
  }
  const fineHover = window.matchMedia("(any-hover: hover) and (any-pointer: fine)");
  const matrix = $("#results-matrix");

  function addRobotZeroBrand(tile) {
    const brand = document.createElement("span");
    brand.className = "wordmark matrix-brand";
    const logo = document.createElement("img");
    logo.src = "assets/images/robotzero-logo.svg";
    logo.alt = "";
    logo.width = 22;
    logo.height = 19;
    const name = document.createElement("span");
    const zero = document.createElement("span");
    zero.className = "zero";
    zero.textContent = "Zero";
    name.append(document.createTextNode("Robot"), zero);
    brand.append(logo, name);
    tile.querySelector("figcaption").replaceChildren(brand);
  }

  function buildSample(clip, selectedBaselines, onBaselineChange, onContactHover) {
    const comparison = document.createElement("div");
    comparison.className = "embodiment-comparison";
    const inputGroup = document.createElement("div");
    inputGroup.className = "embodiment-inputs";
    const inputLabel = document.createElement("p");
    inputLabel.className = "matrix-group-label";
    inputLabel.textContent = "Inputs";
    const inputs = document.createElement("div");
    inputs.className = "embodiment-input-grid";
    inputs.append(
      makeTile(clip.figures.find((figure) => figure.label === "First frame (input)"), "First frame", true),
      makeTile(clip.figures.find((figure) => figure.label === "Control"), "Action · VGA", true));
    inputGroup.append(inputLabel, inputs);
    const resultGroup = document.createElement("div");
    resultGroup.className = "embodiment-predictions";
    const resultLabel = document.createElement("p");
    resultLabel.className = "matrix-group-label";
    resultLabel.textContent = "Results";
    const results = document.createElement("div");
    results.className = "embodiment-videos";
    comparisonMethods.slice(0, 2).forEach(([method, caption]) => {
      const figure = clip.figures.find((item) => item.label === method);
      const tile = makeTile(figure, caption, true);
      tile.dataset.method = method;
      if (figure.classes.includes("ours")) {
        addRobotZeroBrand(tile);
        if (figure.media.some((media) => media.overlay)) {
          const surface = tile.querySelector(".media-window");
          const hover = (event) => {
            if (event.pointerType !== "touch" && fineHover.matches) onContactHover(surface, true);
          };
          surface.addEventListener("pointerenter", hover);
          surface.addEventListener("pointermove", hover);
          surface.addEventListener("pointerleave", () => onContactHover(surface, false));
          surface.addEventListener("pointercancel", () => onContactHover(surface, false));
        }
      }
      results.append(tile);
    });
    const available = availableBaselines(clip);
    selectedBaselines.forEach((method, slot) => {
      const tile = makeTile(clip.figures.find((figure) => figure.label === method), method, true);
      tile.dataset.method = method;
      tile.dataset.baselineSlot = String(slot);
      const picker = document.createElement("div");
      picker.className = "matrix-baseline-picker";
      const select = document.createElement("select");
      select.className = "matrix-baseline-select";
      select.dataset.slot = String(slot);
      select.setAttribute("aria-label", `Baseline ${slot + 1}`);
      updateBaselinePicker(select, available, selectedBaselines, slot);
      select.addEventListener("change", () => onBaselineChange(slot, select.value, select));
      picker.append(select);
      tile.querySelector("figcaption").replaceChildren(picker);
      results.append(tile);
    });
    resultGroup.append(resultLabel, results);
    comparison.append(inputGroup, resultGroup);
    return comparison;
  }

  function buildAblationSample(clip) {
    const comparison = document.createElement("div");
    comparison.className = "embodiment-comparison";
    const groups = [
      {
        className: "embodiment-inputs", gridClass: "embodiment-input-grid",
        figures: [
          ["First frame (input)", "First frame"], ["Control: hand skeleton", "Hand skeleton"],
          ["Control: 3D tracks", "3D tracks"], ["Control: VGA", "VGA"],
        ],
      },
      {
        className: "embodiment-predictions", gridClass: "embodiment-videos",
        figures: [
          ["GT video", "Ground truth"], ["Hand skeleton", "Hand skeleton"],
          ["3D tracks", "3D tracks"], ["VGA (ours)", "VGA"],
        ],
      },
    ];
    groups.forEach(({ className, gridClass, figures }) => {
      const group = document.createElement("div");
      group.className = className;
      const grid = document.createElement("div");
      grid.className = gridClass;
      figures.forEach(([method, caption]) => {
        const figure = clip.figures.find((item) => item.label === method);
        const tile = makeTile(figure, caption, true);
        tile.dataset.method = method;
        grid.append(tile);
      });
      group.append(grid);
      comparison.append(group);
    });
    return comparison;
  }

  function buildContactSample(clip) {
    const figure = document.createElement("figure");
    figure.className = "contact-figure embodiment-videos";
    const video = document.createElement("video");
    video.className = "contact-video";
    video.dataset.src = clip.src;
    video.dataset.poster = clip.poster;
    video.preload = "none";
    video.muted = true;
    video.playsInline = true;
    video.setAttribute("aria-label", "Real and predicted RGB with contact overlays and frame-by-frame contact timelines");
    figure.append(video);
    return figure;
  }

  function buildFamilyGallery(parent, family) {
    const sourceGroups = family.sourceGroups ?? data.groups;
    const renderSample = family.renderSample ?? buildSample;
    const groups = family.examples.flatMap(([id, defaultClip, tagLabel]) => {
      const group = sourceGroups.find((item) => item.id === id);
      return group?.clips.length ? [{
        group, defaultClip, tagLabel, label: group.title.replace(/\s*\([^)]*\)$/, ""),
      }] : [];
    });
    if (!groups.length) return;
    const entries = groups.flatMap(({ group, label }) =>
      group.clips.map((clip, localIndex) => ({ group, label, clip, localIndex })));
    const clips = entries.map((entry) => entry.clip);
    const baselinePreferences = (family.baselines ?? defaultBaselines).slice();
    const destinations = new Map(groups.map(({ group, defaultClip }) => [
      group.id, entries.findIndex((entry) => entry.group.id === group.id && entry.clip.id === defaultClip),
    ]));
    const row = document.createElement("article");
    row.className = "embodiment-row";
    row.id = family.playerId ?? `comparison-${family.id}`;
    row.dataset.family = family.id;
    row.setAttribute("aria-labelledby", family.headingId ?? `matrix-${family.id}-title`);
    const header = document.createElement("header");
    header.className = "embodiment-heading";
    const tags = document.createElement("div");
    tags.className = "matrix-embodiment-tags";
    tags.setAttribute("role", "group");
    tags.setAttribute("aria-label", `${family.label} embodiments`);
    const tagButtons = groups.map(({ group, label, tagLabel }) => {
      const tag = document.createElement("button");
      tag.type = "button";
      tag.className = "matrix-embodiment-tag";
      tag.dataset.group = group.id;
      tag.textContent = tagLabel;
      tag.setAttribute("aria-label", `Jump to ${label}`);
      tag.setAttribute("aria-pressed", "false");
      tag.setAttribute("aria-controls", `${row.id}-gallery`);
      tag.addEventListener("click", () => goToSample(destinations.get(group.id)));
      tags.append(tag);
      return tag;
    });
    const controls = document.createElement("div");
    controls.className = "embodiment-row-controls";
    const samples = document.createElement("div");
    samples.className = "matrix-samples";
    samples.setAttribute("role", "group");
    samples.setAttribute("aria-label", `Browse ${family.label} samples`);
    const prev = document.createElement("button");
    prev.type = "button";
    prev.className = "icon-button matrix-sample-prev";
    prev.setAttribute("aria-label", `Previous ${family.label} sample`);
    const count = document.createElement("span");
    count.className = "matrix-sample-count sr-only";
    count.setAttribute("aria-live", "polite");
    count.setAttribute("aria-atomic", "true");
    const next = document.createElement("button");
    next.type = "button";
    next.className = "icon-button matrix-sample-next";
    next.setAttribute("aria-label", `Next ${family.label} sample`);
    const play = document.createElement("button");
    play.type = "button";
    play.className = "small-button matrix-play";
    play.hidden = true;
    controls.append(play);
    if (groups.length > 1) header.append(tags);
    header.append(controls);

    const gallery = document.createElement("div");
    gallery.className = "sample-gallery";
    gallery.id = `${row.id}-gallery`;
    gallery.setAttribute("role", "group");
    gallery.setAttribute("aria-label", `${family.label} sample gallery`);
    gallery.tabIndex = 0;
    prev.setAttribute("aria-controls", gallery.id);
    next.setAttribute("aria-controls", gallery.id);
    const previews = document.createElement("div");
    previews.className = "sample-previews";
    previews.setAttribute("role", "group");
    previews.setAttribute("aria-label", `Preview ${family.label} samples`);
    samples.append(prev, previews, next, count);
    const browser = document.createElement("div");
    browser.className = "sample-browser";
    browser.append(samples);
    const slides = [], thumbnails = [];
    entries.forEach(({ group, label: groupLabel, clip, localIndex }, index) => {
      const slide = document.createElement("div");
      slide.className = "sample-slide";
      slide.dataset.group = group.id;
      slide.dataset.clip = clip.id;
      slide.dataset.index = String(index);
      slide.setAttribute("role", "group");
      slide.setAttribute("aria-label", `${groupLabel}, sample ${localIndex + 1} of ${group.clips.length}`);
      gallery.append(slide);
      slides.push(slide);
      const preview = document.createElement("button");
      preview.type = "button";
      preview.className = `matrix-sample-preview${localIndex === 0 ? " starts-embodiment" : ""}`;
      preview.dataset.group = group.id;
      preview.dataset.clip = clip.id;
      preview.dataset.index = String(index);
      preview.setAttribute("aria-label", `${groupLabel}, sample ${localIndex + 1}`);
      preview.setAttribute("aria-controls", gallery.id);
      preview.setAttribute("aria-pressed", "false");
      const image = document.createElement("img");
      image.src = family.previewFor?.(clip) ??
        clip.figures.find((figure) => figure.label === "First frame (input)").media[0].src;
      image.alt = "";
      image.loading = "lazy";
      image.decoding = "async";
      const label = document.createElement("span");
      label.textContent = `${groupLabel}, sample ${localIndex + 1}`;
      preview.append(image, label);
      previews.append(preview);
      thumbnails.push(preview);
    });
    const status = document.createElement("p");
    status.className = "load-status";
    status.setAttribute("role", "status");
    row.append(header, gallery, browser, status);
    parent.append(row);

    let currentIndex = -1, requestedIndex = null;
    let scrollFrame = null, settleTimer = null;
    const rendered = new Set();
    let pass = 0;
    const contact = { active: false, hoveredSurface: null };
    const hasContact = () => currentIndex >= 0 && Boolean(slides[currentIndex].querySelector(".contact-overlay"));
    const contactHovered = () => currentIndex >= 0 && fineHover.matches &&
      Boolean(contact.hoveredSurface && slides[currentIndex].contains(contact.hoveredSurface));
    const showContact = () => {
      if (currentIndex >= 0) slides[currentIndex].classList.toggle("show-contact",
        contact.active && hasContact() && (contactHovered() || pass === 1));
    };
    const hoverContact = (index, surface, hovered) => {
      if (!rendered.has(index) || !slides[index].contains(surface)) return;
      if (hovered) {
        if (contact.hoveredSurface === surface) return;
        contact.hoveredSurface = surface;
      } else {
        if (contact.hoveredSurface !== surface) return;
        contact.hoveredSurface = null;
      }
      if (index !== currentIndex) return;
      showContact();
    };
    const player = new VideoGroup(row, {
      button: play, fallbackOnly: true, status,
      onActivity(active) {
        renderAround(currentIndex);
        contact.active = active;
        if (!active) contact.hoveredSurface = null;
        showContact();
      },
      onCycleEnd() {
        if (pass === 0) {
          pass = 1;
          showContact();
          return true;
        }
        // Let an in-progress manual gallery movement settle on its own target.
        if (requestedIndex === null && scrollFrame === null && settleTimer === null) {
          goToSample((currentIndex + 1) % clips.length);
        }
        return false;
      },
    });

    function renderAround(index) {
      const keep = new Set([currentIndex, index, requestedIndex]);
      if (player.visible) {
        keep.add(index - 1);
        keep.add(index + 1);
      }
      for (const item of keep) {
        if (!Number.isInteger(item) || item < 0 || item >= clips.length) continue;
        if (!rendered.has(item)) {
          slides[item].append(renderSample(clips[item], resolveBaselines(clips[item], baselinePreferences),
            (slot, method, select) => chooseBaseline(item, slot, method, select),
            (surface, hovered) => hoverContact(item, surface, hovered)));
          rendered.add(item);
        }
        // Posters also cost network bandwidth. Defer them until the row is
        // visible; neighboring slides remain image previews without decoders.
        if (player.visible) slides[item].querySelectorAll("video").forEach((video) => {
          if (!video.poster) video.poster = video.dataset.poster;
        });
      }
      for (const item of rendered) {
        if (keep.has(item)) continue;
        slides[item].replaceChildren();
        rendered.delete(item);
      }
    }
    function chooseBaseline(index, slot, method, source) {
      if (!rendered.has(index) || !slides[index].contains(source)) return;
      const selected = resolveBaselines(clips[index], baselinePreferences);
      const valid = Number.isInteger(slot) && slot >= 0 && slot < selected.length &&
        availableBaselines(clips[index]).includes(method) &&
        !selected.some((item, at) => at !== slot && item === method);
      if (!valid || selected[slot] === method) {
        // Also reject stale or programmatic duplicate changes at the state boundary.
        slides[index].querySelectorAll(".matrix-baseline-select").forEach((select, at) =>
          updateBaselinePicker(select, availableBaselines(clips[index]), selected, at));
        return;
      }
      baselinePreferences[slot] = method;
      for (const item of rendered) {
        const choices = resolveBaselines(clips[item], baselinePreferences);
        const available = availableBaselines(clips[item]);
        slides[item].querySelectorAll("[data-baseline-slot]").forEach((tile) => {
          const at = Number(tile.dataset.baselineSlot);
          if (tile.dataset.method !== choices[at]) {
            const figure = clips[item].figures.find((entry) => entry.label === choices[at]);
            const replacement = makeTile(figure, choices[at], true).querySelector(".media-window");
            // Keep the caption/select mounted so keyboard focus survives a choice.
            tile.replaceChild(replacement, tile.querySelector(".media-window"));
            tile.dataset.method = choices[at];
            if (player.visible) replacement.querySelectorAll("video").forEach((video) => {
              video.poster = video.dataset.poster;
            });
          }
          updateBaselinePicker(tile.querySelector(".matrix-baseline-select"), available, choices, at);
        });
      }
      const slide = slides[currentIndex];
      player.setVideos([
        ...slide.querySelectorAll(".embodiment-videos video"),
        ...slide.querySelectorAll(".embodiment-input-grid video"),
      ], { preservePlayback: true });
    }
    function updatePreview(behavior = "auto") {
      const preview = thumbnails[currentIndex];
      const left = preview.offsetLeft;
      const right = left + preview.offsetWidth;
      if (left < previews.scrollLeft || right > previews.scrollLeft + previews.clientWidth) {
        previews.scrollTo({ left: Math.max(0, left - (previews.clientWidth - preview.offsetWidth) / 2), behavior });
      }
    }
    function activate(index) {
      if (index < 0 || index >= clips.length) return;
      requestedIndex = null;
      if (index === currentIndex) {
        renderAround(index);
        if (player.cycleHeld) {
          // A drag or resize can cancel automatic navigation back onto the
          // same sample. Start a fresh pair instead of holding its last frame.
          pass = 0;
          showContact();
          player.seek(0);
        }
        return;
      }
      renderAround(index);
      if (currentIndex >= 0) slides[currentIndex].classList.remove("is-current", "show-contact");
      pass = 0;
      currentIndex = index;
      if (!slides[index].contains(contact.hoveredSurface)) contact.hoveredSurface = null;
      const { group, label, clip, localIndex } = entries[index];
      row.dataset.group = group.id;
      row.dataset.clip = clip.id;
      destinations.set(group.id, index);
      tagButtons.forEach((tag) => {
        const selected = tag.dataset.group === group.id;
        tag.classList.toggle("is-current", selected);
        tag.setAttribute("aria-pressed", String(selected));
      });
      const slide = slides[index];
      slide.classList.add("is-current");
      count.textContent = `${localIndex + 1} / ${group.clips.length}`;
      count.setAttribute("aria-label", `${label}, sample ${localIndex + 1} of ${group.clips.length}`);
      prev.disabled = index === 0;
      next.disabled = index === clips.length - 1;
      thumbnails.forEach((thumbnail, at) => {
        thumbnail.classList.toggle("is-current", at === index);
        thumbnail.setAttribute("aria-pressed", String(at === index));
      });
      // Reuse one player: old streams are released; adjacent previews stay unloaded.
      player.setVideos([
        ...slide.querySelectorAll(".embodiment-videos video"),
        ...slide.querySelectorAll(".embodiment-input-grid video"),
      ]);
      renderAround(index);
      showContact();
      updatePreview(reduceMotion.matches ? "auto" : "smooth");
    }
    function nearestSample() {
      let nearest = 0, distance = Infinity;
      slides.forEach((slide, index) => {
        const delta = Math.abs(slide.offsetLeft - gallery.scrollLeft);
        if (delta < distance) { distance = delta; nearest = index; }
      });
      return nearest;
    }
    function finishScroll() {
      cancelAnimationFrame(scrollFrame);
      scrollFrame = null;
      clearTimeout(settleTimer);
      settleTimer = null;
      activate(nearestSample());
    }
    function onScroll() {
      if (scrollFrame === null) scrollFrame = requestAnimationFrame(() => {
        scrollFrame = null;
        renderAround(nearestSample());
      });
      clearTimeout(settleTimer);
      settleTimer = setTimeout(finishScroll, 140);
    }
    function goToSample(index) {
      const target = Math.max(0, Math.min(clips.length - 1, index));
      requestedIndex = target;
      renderAround(target);
      gallery.scrollTo({ left: slides[target].offsetLeft, behavior: reduceMotion.matches ? "auto" : "smooth" });
      // Also settle browsers that omit scrollend or do not emit a zero-distance scroll.
      clearTimeout(settleTimer);
      settleTimer = setTimeout(finishScroll, 140);
    }
    prev.addEventListener("click", () => goToSample((requestedIndex ?? currentIndex) - 1));
    next.addEventListener("click", () => goToSample((requestedIndex ?? currentIndex) + 1));
    thumbnails.forEach((thumbnail, index) => thumbnail.addEventListener("click", () => goToSample(index)));
    gallery.addEventListener("scroll", onScroll, { passive: true });
    gallery.addEventListener("scrollend", finishScroll);
    gallery.addEventListener("pointerdown", () => { requestedIndex = null; }, { passive: true });
    gallery.addEventListener("keydown", (event) => {
      if (event.target !== gallery || !["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
      event.preventDefault();
      const index = requestedIndex ?? currentIndex;
      goToSample(event.key === "Home" ? 0 : event.key === "End" ? clips.length - 1 : index + (event.key === "ArrowRight" ? 1 : -1));
    });
    window.addEventListener("resize", () => {
      cancelAnimationFrame(scrollFrame);
      scrollFrame = null;
      clearTimeout(settleTimer);
      settleTimer = null;
      requestedIndex = null;
      gallery.scrollLeft = slides[currentIndex].offsetLeft;
      updatePreview();
      if (player.cycleHeld) activate(currentIndex);
    }, { passive: true });
    const initial = Math.max(0, destinations.get(groups[0].group.id));
    activate(initial);
    gallery.scrollLeft = slides[initial].offsetLeft;
    updatePreview();
  }

  if (matrix) embodimentFamilies.forEach((family) => {
    const section = document.createElement("section");
    section.className = "embodiment-family";
    section.dataset.family = family.id;
    section.setAttribute("aria-labelledby", `matrix-${family.id}-title`);
    const header = document.createElement("header");
    header.className = "embodiment-family-heading";
    const title = document.createElement("h3");
    title.className = "embodiment-family-title";
    title.id = `matrix-${family.id}-title`;
    title.textContent = family.label;
    header.append(title);
    const rows = document.createElement("div");
    rows.className = "embodiment-family-rows";
    section.append(header, rows);
    matrix.append(section);
    buildFamilyGallery(rows, family);
  });

  const humanGallery = $("#human-gallery");
  if (humanGallery) buildFamilyGallery(humanGallery, {
    id: "human", label: "Human hands", examples: [["human", "001", "Human"]], baselines: [],
  });

  const ablationGallery = $("#ablation-gallery");
  if (ablationGallery) buildFamilyGallery(ablationGallery, {
    id: "ablation", label: "Action representation", examples: [["ablation", "001", ""]],
    sourceGroups: [data.ablation], baselines: [], renderSample: buildAblationSample,
    playerId: "ablation-player", headingId: "ablation-title",
  });

  const contactGallery = $("#contact-gallery");
  if (contactGallery && data.contacts.length) buildFamilyGallery(contactGallery, {
    id: "contact", label: "Contact comparison", examples: [["contact", "01", ""]],
    sourceGroups: [{
      id: "contact", title: "Contact comparison",
      clips: data.contacts.map((item, index) => ({
        ...item, id: String(index + 1).padStart(2, "0"), figures: [],
      })),
    }],
    baselines: [], renderSample: buildContactSample, previewFor: (clip) => clip.poster,
    playerId: "contact-player", headingId: "contact-title",
  });

  document.addEventListener("visibilitychange", () => {
    players.forEach((player) => player.update());
  });
  reduceMotion.addEventListener("change", (event) => {
    if (event.matches) {
      players.forEach((player) => { player.wantsPlay = false; player.update(); player.label(); });
    }
  });
  $("#copy-citation").addEventListener("click", async () => {
    const text = $("#bibtex").textContent;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
      } else {
        const input = document.createElement("textarea");
        input.value = text;
        input.style.cssText = "position:fixed;left:-9999px;top:0";
        document.body.append(input);
        input.select();
        const copied = document.execCommand("copy");
        input.remove();
        $("#copy-citation").focus();
        if (!copied) throw new Error("Clipboard unavailable");
      }
      $("#copy-status").textContent = "BibTeX copied to clipboard.";
    } catch {
      $("#copy-status").textContent = "Select the citation above and copy it to your clipboard.";
      const range = document.createRange();
      range.selectNodeContents($("#bibtex"));
      const selection = window.getSelection();
      selection.removeAllRanges();
      selection.addRange(range);
    }
  });
})();
