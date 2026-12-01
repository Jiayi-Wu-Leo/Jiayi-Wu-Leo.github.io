(() => {
  "use strict";

  const namespace = "http://www.w3.org/2000/svg";
  const cache = new Map();
  const cacheLimit = 6;
  const visibility = new Map();
  let nextMask = 0;
  let visibilityFrame = 0;
  let watchingFallback = false;

  function trimCache() {
    for (const [id, entry] of cache) {
      if (cache.size <= cacheLimit) break;
      if (!entry.users) cache.delete(id);
    }
  }

  function acquire(id) {
    let entry = cache.get(id);
    if (entry) {
      cache.delete(id);
      cache.set(id, entry);
    } else {
      const controller = new AbortController();
      entry = { controller, users: 0, data: null, promise: null };
      entry.promise = fetch(`assets/overlays/${id}.json`, { signal: controller.signal })
        .then((response) => {
          if (!response.ok) throw new Error("Source annotations could not be loaded");
          return response.json();
        })
        .then((data) => {
          if (!(data.w > 0 && data.h > 0 && data.frames > 0 && data.fps > 0) ||
              !Array.isArray(data.layers)) throw new Error("Invalid source annotations");
          entry.data = data;
          trimCache();
          return data;
        })
        .catch((error) => {
          if (cache.get(id) === entry) cache.delete(id);
          throw error;
        });
      cache.set(id, entry);
    }
    entry.users += 1;
    trimCache();
    let released = false;
    return {
      promise: entry.promise,
      release() {
        if (released) return;
        released = true;
        entry.users -= 1;
        if (!entry.users && !entry.data) {
          if (cache.get(id) === entry) cache.delete(id);
          entry.controller.abort();
        }
        trimCache();
      }
    };
  }

  function notifyVisibility(node, visible) {
    const record = visibility.get(node);
    if (!record || record.visible === visible) return;
    record.visible = visible;
    record.listeners.forEach((listener) => listener(visible));
  }

  const observer = "IntersectionObserver" in window ? new IntersectionObserver((entries) => {
    entries.forEach((entry) => {
      notifyVisibility(entry.target, entry.isIntersecting && entry.intersectionRatio > 0);
    });
  }, { threshold: [0, 0.01] }) : null;

  function measureVisibility() {
    visibilityFrame = 0;
    visibility.forEach((record, node) => {
      const rect = node.getBoundingClientRect();
      notifyVisibility(node, rect.width > 0 && rect.height > 0 &&
        rect.bottom > 0 && rect.top < innerHeight && rect.right > 0 && rect.left < innerWidth);
    });
  }

  function requestVisibility() {
    if (!visibilityFrame) visibilityFrame = requestAnimationFrame(measureVisibility);
  }

  function observe(node, listener) {
    let record = visibility.get(node);
    if (!record) {
      record = { visible: false, listeners: new Set() };
      visibility.set(node, record);
      if (observer) observer.observe(node);
    }
    record.listeners.add(listener);
    listener(record.visible);
    if (!observer) {
      if (!watchingFallback) {
        watchingFallback = true;
        window.addEventListener("scroll", requestVisibility, { passive: true });
        window.addEventListener("resize", requestVisibility);
      }
      requestVisibility();
    }
    return () => {
      record.listeners.delete(listener);
      if (!record.listeners.size) {
        visibility.delete(node);
        if (observer) observer.unobserve(node);
      }
      if (!visibility.size && watchingFallback) {
        window.removeEventListener("scroll", requestVisibility);
        window.removeEventListener("resize", requestVisibility);
        cancelAnimationFrame(visibilityFrame);
        visibilityFrame = 0;
        watchingFallback = false;
      }
    };
  }

  function pathOf(rings) {
    if (!rings) return "";
    return rings.filter((ring) => ring.length >= 2).map((ring) => {
      let path = `M${ring[0]} ${ring[1]}`;
      for (let index = 2; index < ring.length; index += 2) path += `L${ring[index]} ${ring[index + 1]}`;
      return path + "Z";
    }).join("");
  }

  function build(data, item, id, doc) {
    const style = window.DUOEDIT_OVERLAY_STYLE;
    const maskStyle = style.mask;
    const boxStyle = style.box;
    const badgeStyle = style.badge;
    const node = (tag, attributes, parent) => {
      const element = doc.createElementNS(namespace, tag);
      Object.entries(attributes || {}).forEach(([key, value]) => element.setAttribute(key, value));
      if (parent) parent.append(element);
      return element;
    };
    const svg = node("svg", {
      class: "source-overlay",
      viewBox: `0 0 ${data.w} ${data.h}`,
      preserveAspectRatio: "xMidYMid meet",
      "aria-hidden": "true",
      focusable: "false",
      "data-case": id
    });
    const defs = node("defs", {}, svg);
    // Group opacity preserves the union fill where removal masks overlap.
    const fills = node("g", { opacity: maskStyle.opacity }, svg);
    const halos = node("g", {}, svg);
    const edges = node("g", {}, svg);
    const boxes = node("g", {}, svg);
    const badges = node("g", {}, svg);
    const maskBounds = { x: -64, y: -64, width: data.w + 128, height: data.h + 128 };
    const draws = [];

    data.layers.forEach((layer, layerIndex) => {
      if (layer.visible === false) return;
      const operation = (item.ops || [])[layer.op] || {};
      const tone = style.tones[layer.tone || operation.tone] || style.tones.gray;
      const identity = { "data-kind": layer.kind, "data-layer": layer.id || layerIndex };
      if (layer.kind === "mask") {
        const maskId = `duo-source-mask-${++nextMask}`;
        const mask = node("mask", { id: maskId, maskUnits: "userSpaceOnUse", ...maskBounds }, defs);
        node("rect", { fill: "#fff", ...maskBounds }, mask);
        const hole = node("path", { fill: "#000", "fill-rule": "evenodd" }, mask);
        const fill = node("path", {
          fill: layer.fill || maskStyle.fill, "fill-rule": "evenodd", ...identity
        }, fills);
        const band = (width, color, parent) => node("path", {
          fill: "none", stroke: color, "stroke-width": 2 * width,
          "stroke-linejoin": "round", mask: `url(#${maskId})`
        }, parent);
        const halo = band(maskStyle.edgeWidth + maskStyle.haloWidth, maskStyle.halo, halos);
        const edge = band(maskStyle.edgeWidth, maskStyle.edge, edges);
        draws.push((index) => {
          const path = pathOf(layer.frames[index]);
          [hole, fill, halo, edge].forEach((element) => element.setAttribute("d", path));
        });
      } else if (layer.kind === "box") {
        const group = node("g", {
          fill: "none", "stroke-linecap": "butt", "stroke-linejoin": "miter",
          "stroke-dasharray": boxStyle.dash.join(" "), ...identity
        }, boxes);
        const under = node("path", { stroke: tone.under, "stroke-width": boxStyle.underWidth }, group);
        const over = node("path", { stroke: tone.stroke, "stroke-width": boxStyle.width }, group);
        draws.push((index) => {
          const box = layer.frames[index];
          if (!box) {
            group.setAttribute("display", "none");
            return;
          }
          group.removeAttribute("display");
          const path = `M${box[0]} ${box[1]}H${box[2]}V${box[3]}H${box[0]}Z`;
          under.setAttribute("d", path);
          over.setAttribute("d", path);
        });
      } else if (layer.kind === "badge") {
        const group = node("g", identity, badges);
        node("circle", {
          r: badgeStyle.radius + badgeStyle.rimWidth,
          fill: badgeStyle.rim, "fill-opacity": badgeStyle.rimOpacity
        }, group);
        node("circle", { r: badgeStyle.radius, fill: badgeStyle.ring }, group);
        node("circle", { r: badgeStyle.radius - badgeStyle.ringWidth, fill: tone.badge }, group);
        const text = node("text", {
          "text-anchor": "middle", "dominant-baseline": "central",
          "font-family": badgeStyle.font, "font-weight": "700",
          "font-size": badgeStyle.fontSize, fill: tone.digit
        }, group);
        text.textContent = String(layer.num ?? operation.num ?? "");
        draws.push((index) => {
          const position = layer.frames[index];
          if (!position) {
            group.setAttribute("display", "none");
            return;
          }
          group.removeAttribute("display");
          group.setAttribute("transform", `translate(${position[0]} ${position[1]})`);
        });
      }
    });

    let currentFrame = -1;
    return {
      svg,
      fps: data.fps,
      draw(frame) {
        const index = Math.max(0, Math.min(data.frames - 1, Math.floor(frame)));
        if (index === currentFrame) return;
        currentFrame = index;
        draws.forEach((draw) => draw(index));
        svg.dataset.frame = String(index);
      }
    };
  }

  function mount({ video, container }) {
    if (!video || video.tagName !== "VIDEO" || !container) {
      throw new TypeError("DuoSourceOverlay.mount requires a source video and its layer.");
    }
    const doc = video.ownerDocument;
    const view = doc.defaultView;
    let item = null;
    let id = "";
    let requested = false;
    let onscreen = false;
    let destroyed = false;
    let failed = false;
    let revision = 0;
    let lease = null;
    let drawing = null;
    let videoFrame = null;
    let animationFrame = null;
    const hasVideoFrames = typeof video.requestVideoFrameCallback === "function" &&
      typeof video.cancelVideoFrameCallback === "function";

    const isVisible = () => !destroyed && requested && onscreen && !doc.hidden && Boolean(id);
    const canAnimate = () => isVisible() && drawing && !video.paused &&
      !video.ended && !video.seeking && video.readyState >= 2;

    function stopFrames() {
      if (videoFrame !== null && typeof video.cancelVideoFrameCallback === "function") {
        video.cancelVideoFrameCallback(videoFrame);
      }
      if (animationFrame !== null) view.cancelAnimationFrame(animationFrame);
      videoFrame = null;
      animationFrame = null;
    }

    function drawCurrentTime() {
      if (drawing && isVisible()) drawing.draw(Math.floor(video.currentTime * drawing.fps + 1e-3));
    }

    function scheduleFrame() {
      if (!canAnimate() || videoFrame !== null || animationFrame !== null) return;
      const version = revision;
      if (hasVideoFrames) {
        const handle = video.requestVideoFrameCallback((now, metadata) => {
          if (videoFrame !== handle) return;
          videoFrame = null;
          if (version !== revision || !canAnimate()) return;
          drawing.draw(Math.round(metadata.mediaTime * drawing.fps));
          scheduleFrame();
        });
        videoFrame = handle;
      } else {
        const handle = view.requestAnimationFrame(() => {
          if (animationFrame !== handle) return;
          animationFrame = null;
          if (version !== revision || !canAnimate()) return;
          drawCurrentTime();
          scheduleFrame();
        });
        animationFrame = handle;
      }
    }

    function discard() {
      revision += 1;
      stopFrames();
      if (drawing) drawing.svg.remove();
      drawing = null;
      if (lease) lease.release();
      lease = null;
    }

    function refresh(event) {
      if (!isVisible()) {
        discard();
        container.dataset.overlayState = "hidden";
        return;
      }
      if (drawing) {
        // While playing, the presented frame callback is the authority.
        // Pointer movement must not advance geometry to a not-yet-shown frame.
        if (!video.seeking && (video.paused || event?.type === "seeked" ||
            event?.type === "loadeddata")) drawCurrentTime();
        if (canAnimate()) scheduleFrame();
        else stopFrames();
        return;
      }
      if (lease || failed || !window.DUOEDIT_OVERLAY_STYLE) return;
      const version = ++revision;
      const request = acquire(id);
      lease = request;
      container.dataset.overlayState = "loading";
      request.promise.then((data) => {
        if (version !== revision || lease !== request || !isVisible()) return;
        drawing = build(data, item, id, doc);
        drawCurrentTime();
        container.append(drawing.svg);
        container.dataset.overlayState = "ready";
        scheduleFrame();
      }).catch(() => {
        if (version !== revision || destroyed) return;
        discard();
        failed = true;
        container.dataset.overlayState = "error";
        // The clean source remains usable; retry on the next deliberate reveal.
      });
    }

    const events = ["playing", "pause", "seeking", "seeked", "loadeddata", "emptied"];
    events.forEach((event) => video.addEventListener(event, refresh));
    const onTimeUpdate = () => {
      if (video.paused) drawCurrentTime();
    };
    video.addEventListener("timeupdate", onTimeUpdate);
    doc.addEventListener("visibilitychange", refresh);
    const unobserve = observe(container.parentElement || container, (visible) => {
      onscreen = visible;
      refresh();
    });

    return {
      setCase(next) {
        discard();
        item = next || null;
        const source = item?.cols?.find((column) => column.key === "input")?.src || "";
        const candidate = item?.id || source.split("/").slice(-2, -1)[0] || "";
        id = /^[a-z]\d{2}$/.test(candidate) ? candidate : "";
        failed = false;
        refresh();
      },
      setVisible(value) {
        const next = Boolean(value);
        if (next === requested) return;
        if (next) failed = false;
        requested = next;
        refresh();
      },
      destroy() {
        if (destroyed) return;
        destroyed = true;
        discard();
        unobserve();
        events.forEach((event) => video.removeEventListener(event, refresh));
        video.removeEventListener("timeupdate", onTimeUpdate);
        doc.removeEventListener("visibilitychange", refresh);
        delete container.dataset.overlayState;
      }
    };
  }

  window.DuoSourceOverlay = { mount };
})();
