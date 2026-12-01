(function () {
  "use strict";

  class ComparisonGroup {
    constructor(cards, options) {
      this.cards = cards.map((card) => ({
        ...card, loaded: false, visible: false, active: false, attempt: 0, lastState: null
      }));
      this.videos = this.cards.flatMap((card) => card.videos);
      this.master = null;
      this.timeline = Math.max(0, options.time || 0);
      this.fps = options.fps || 16;
      this.preloadMargin = navigator.connection && navigator.connection.saveData ? 0 : innerWidth <= 700 ? 180 : 350;
      this.onState = options.onState || function () {};
      this.onLoop = options.onLoop || function () {};
      this.completedLoops = 0;
      this.desired = options.play !== undefined ? options.play : true;
      this.visible = false;
      this.running = false;
      this.destroyed = false;
      this.blocked = false;
      this.raf = 0;
      this.layoutRaf = 0;
      this.recoveryTimer = 0;
      this.lastAlignment = 0;
      this.handlers = [];
      this.lastState = "";
      this.visibilityHandler = () => {
        if (this.checkVisibility && !document.hidden) this.checkVisibility();
        this.update();
      };
      document.addEventListener("visibilitychange", this.visibilityHandler);
      this.interactionHandler = () => {
        if (this.blocked) this.play();
      };
      document.addEventListener("pointerdown", this.interactionHandler, { passive: true });
      document.addEventListener("keydown", this.interactionHandler);

      this.cards.forEach((card) => {
        card.videos.forEach((video) => {
          video.muted = true;
          video.defaultMuted = true;
          video.playsInline = true;
          video.loop = true;
          const metadata = () => {
            if (this.destroyed) return;
            this.seek(video, this.currentTime);
            this.update();
          };
          const ready = () => this.update();
          [
            ["loadedmetadata", metadata],
            ["loadeddata", ready],
            ["canplay", ready],
            ["waiting", ready],
            ["seeking", ready],
            ["seeked", ready],
            ["error", ready]
          ].forEach(([event, handler]) => {
            video.addEventListener(event, handler);
            this.handlers.push([video, event, handler]);
          });
        });
      });

      if ("IntersectionObserver" in window) {
        const byNode = new Map(this.cards.map((card) => [card.node, card]));
        this.loadObserver = new IntersectionObserver((entries) => {
          entries.forEach((entry) => {
            if (entry.isIntersecting) this.load(byNode.get(entry.target));
          });
        }, { rootMargin: `${this.preloadMargin}px 0px` });
        this.visibilityObserver = new IntersectionObserver((entries) => {
          entries.forEach((entry) => {
            const card = byNode.get(entry.target);
            card.visible = entry.isIntersecting && entry.intersectionRatio >= 0.1;
            if (card.visible) this.load(card);
          });
          this.update();
        }, { threshold: [0, 0.1] });
        this.cards.forEach((card) => {
          this.loadObserver.observe(card.node);
          this.visibilityObserver.observe(card.node);
        });
      } else {
        // Keep the same loading boundary on browsers without IntersectionObserver.
        this.checkVisibility = () => {
          this.layoutRaf = 0;
          if (this.destroyed) return;
          this.cards.forEach((card) => {
            const rect = card.node.getBoundingClientRect();
            const width = Math.max(0, Math.min(rect.right, innerWidth) - Math.max(rect.left, 0));
            const height = Math.max(0, Math.min(rect.bottom, innerHeight) - Math.max(rect.top, 0));
            card.visible = rect.width > 0 && rect.height > 0 && width * height / (rect.width * rect.height) >= 0.1;
            if (width > 0 && rect.bottom >= -this.preloadMargin && rect.top <= innerHeight + this.preloadMargin) this.load(card);
          });
          this.update();
        };
        this.layoutHandler = () => {
          if (!this.layoutRaf) this.layoutRaf = requestAnimationFrame(this.checkVisibility);
        };
        window.addEventListener("scroll", this.layoutHandler, { passive: true });
        window.addEventListener("resize", this.layoutHandler);
        this.checkVisibility();
      }
      this.update();
    }

    load(card) {
      if (this.destroyed || card.loaded) return;
      card.loaded = true;
      card.videos.forEach((video) => {
        if (video.dataset.poster) video.poster = video.dataset.poster;
        video.preload = "metadata";
        if (!video.getAttribute("src") && video.dataset.src) video.src = video.dataset.src;
      });
      if (this.loadObserver) this.loadObserver.unobserve(card.node);
    }

    captureTime() {
      if (!this.running || !this.master) return this.timeline;
      // Native looping seeks to zero. Either half can wrap first, so adopt
      // that active video's new cycle before the readiness barrier pauses it.
      const wrapped = this.cards.flatMap((card) => card.active ? card.videos : []).find((video) =>
        video.loop && video.readyState && Number.isFinite(video.duration) && video.duration > 0 &&
        this.timeline > video.duration * 0.75 && video.currentTime < video.duration * 0.25);
      if (wrapped) {
        this.master = wrapped;
        this.timeline = wrapped.currentTime;
        // Count the common timeline once, before aligning the other videos to
        // its new cycle. A native loop can still be seeking at this point.
        if (this.desired && !document.hidden &&
            this.cards.some((card) => card.active && card.visible && card.videos.includes(wrapped))) {
          const count = ++this.completedLoops;
          // Case changes destroy this group. Defer them until update/align has
          // finished, and discard callbacks from a manually replaced case.
          queueMicrotask(() => {
            if (!this.destroyed) this.onLoop(count);
          });
        }
      } else if (this.master.readyState && !this.master.seeking) this.timeline = this.master.currentTime;
      return this.timeline;
    }

    get currentTime() {
      return this.captureTime();
    }

    seek(video, time, tolerance = 0.025) {
      if (!video.readyState || !Number.isFinite(video.duration) || video.duration <= 0) return;
      const target = time % video.duration;
      if (Math.abs(video.currentTime - target) > tolerance) video.currentTime = target;
    }

    play() {
      this.desired = true;
      this.blocked = false;
      this.update();
    }

    pause() {
      this.desired = false;
      this.update();
    }

    stopCard(card) {
      if (!card.active) return;
      card.active = false;
      card.attempt += 1;
      card.videos.forEach((video) => video.pause());
    }

    startCard(card) {
      if (card.active) return;
      card.active = true;
      const attempt = ++card.attempt;
      card.videos.forEach((video) => {
        this.seek(video, this.timeline);
        video.play().catch((error) => {
          if (this.destroyed || !card.active || card.attempt !== attempt || error.name === "AbortError") return;
          if (error.name === "NotAllowedError") {
            this.blocked = true;
            this.update();
          }
        });
      });
    }

    recoverDecodedFrames() {
      this.recoveryTimer = 0;
      if (this.destroyed || !this.desired || document.hidden || this.blocked || this.running) return;
      this.cards.forEach((card) => {
        if (!card.visible || !card.loaded) return;
        card.videos.forEach((video) => {
          if (video.readyState !== 2 || video.seeking || video.error ||
              !Number.isFinite(video.duration) || video.duration <= 0) return;
          const target = this.timeline % video.duration;
          const ahead = Math.min(video.duration, target + 1 / this.fps);
          const buffered = Array.from({ length: video.buffered.length }, (_, index) =>
            video.buffered.start(index) <= target && video.buffered.end(index) >= ahead).some(Boolean);
          // A paused decoder can retain only its current frame even when the
          // next frame is downloaded. Re-seeking that same time wakes decoding
          // without allowing any visible comparison to run ahead.
          if (buffered) video.currentTime = target;
        });
      });
      this.update();
    }

    update() {
      if (this.destroyed) return;
      // Capture the outgoing visible master before pausing or replacing it.
      this.captureTime();
      const permitted = this.desired && !document.hidden && !this.blocked;
      const visibleCards = this.cards.filter((card) =>
        card.visible && card.loaded && card.videos.every((video) => !video.error));
      this.cards.forEach((card) => {
        if (!card.loaded) return;
        const preload = permitted && card.visible ? "auto" : "metadata";
        card.videos.forEach((video) => {
          if (video.preload !== preload) video.preload = preload;
        });
      });
      const candidate = visibleCards.some((card) => card.videos.includes(this.master))
        ? this.master : visibleCards.length ? visibleCards[0].videos[0] : null;
      if (permitted) {
        if (candidate && candidate !== this.master) this.seek(candidate, this.timeline);
        visibleCards.forEach((card) => {
          if (!card.active) card.videos.forEach((video) => this.seek(video, this.timeline));
        });
      }
      // A visible pair must never run ahead of its buffering counterpart.
      // Freeze the common clock until every visible pair can advance.
      const ready = visibleCards.every((card) =>
        card.videos.every((video) => video.readyState >= 3 && !video.seeking));
      const playing = permitted && ready ? visibleCards : [];
      this.cards.forEach((card) => {
        if (!playing.includes(card)) this.stopCard(card);
      });
      if (!playing.length && !document.hidden) {
        visibleCards.forEach((card) => card.videos.forEach((video) => this.seek(video, this.timeline)));
      }
      this.master = playing.length ? candidate : null;
      playing.forEach((card) => this.startCard(card));
      this.running = playing.length > 0;
      this.visible = this.cards.some((card) => card.visible);
      if (this.running && !this.raf) this.raf = requestAnimationFrame((time) => this.tick(time));
      if (!this.running && this.raf) {
        cancelAnimationFrame(this.raf);
        this.raf = 0;
      }
      const state = {
        playing: this.running,
        requested: this.desired,
        blocked: this.blocked,
        visible: this.visible,
        waiting: permitted && visibleCards.length > 0 && !this.running
      };
      if (state.waiting && !this.recoveryTimer) {
        this.recoveryTimer = setTimeout(() => this.recoverDecodedFrames(), 200);
      } else if (!state.waiting && this.recoveryTimer) {
        clearTimeout(this.recoveryTimer);
        this.recoveryTimer = 0;
      }
      const key = JSON.stringify(state);
      if (key !== this.lastState) {
        this.lastState = key;
        this.onState(state);
      }
      this.cards.forEach((card) => {
        if (!card.onState) return;
        const times = card.videos.map((video) => video.currentTime);
        const cardState = {
          visible: card.visible,
          playing: card.active,
          waiting: state.waiting && card.visible,
          error: card.videos.some((video) => video.error),
          frameReady: card.videos.every((video) => video.readyState >= 2 && !video.seeking)
            && Math.max(...times) - Math.min(...times) <= Math.max(1.5 / this.fps, 0.08)
        };
        const previous = card.lastState;
        // A burst of media events can report the same state repeatedly.
        // Notify the UI only when a visible/readiness flag actually changes.
        if (!previous || previous.visible !== cardState.visible ||
            previous.playing !== cardState.playing || previous.waiting !== cardState.waiting ||
            previous.error !== cardState.error || previous.frameReady !== cardState.frameReady) {
          card.lastState = cardState;
          card.onState(cardState);
        }
      });
    }

    align() {
      if (!this.master || !this.master.readyState || this.master.seeking) return;
      const time = this.captureTime();
      const tolerance = Math.max(1.5 / this.fps, 0.08);
      this.cards.forEach((card) => {
        if (!card.active) return;
        card.videos.forEach((video) => {
          if (video !== this.master && video.readyState >= 2 && !video.seeking) this.seek(video, time, tolerance);
        });
      });
    }

    tick(time) {
      this.raf = 0;
      if (this.destroyed || !this.running) return;
      if (this.cards.some((card) => card.active &&
        card.videos.some((video) => video.readyState < 3 || video.seeking))) this.update();
      if (!this.running) return;
      if (time - this.lastAlignment >= 1000 / 30) {
        this.align();
        this.lastAlignment = time;
      }
      if (!this.raf) this.raf = requestAnimationFrame((next) => this.tick(next));
    }

    destroy() {
      this.destroyed = true;
      this.running = false;
      cancelAnimationFrame(this.raf);
      cancelAnimationFrame(this.layoutRaf);
      clearTimeout(this.recoveryTimer);
      if (this.loadObserver) this.loadObserver.disconnect();
      if (this.visibilityObserver) this.visibilityObserver.disconnect();
      if (this.layoutHandler) {
        window.removeEventListener("scroll", this.layoutHandler);
        window.removeEventListener("resize", this.layoutHandler);
      }
      document.removeEventListener("visibilitychange", this.visibilityHandler);
      document.removeEventListener("pointerdown", this.interactionHandler);
      document.removeEventListener("keydown", this.interactionHandler);
      this.handlers.forEach(([node, event, handler]) => node.removeEventListener(event, handler));
      this.cards.forEach((card) => {
        if (card.onDestroy) card.onDestroy();
      });
      this.videos.forEach((video) => {
        video.pause();
        video.removeAttribute("src");
        video.load();
      });
    }
  }

  window.DuoComparisonGroup = ComparisonGroup;
})();
