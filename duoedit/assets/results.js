(function () {
  "use strict";

  if (!Array.isArray(window.SUPP_CASES) || !window.DuoSlider || !window.DuoComparisonGroup) return;
  const cases = window.SUPP_CASES.map((item) => ({
    ...item,
    id: item.cols[0].src.split("/")[1]
  }));

  function caseLink() {
    const parts = location.hash.replace(/^#/, "").split("/");
    if (parts[0] === "results" && parts[1]) {
      return { category: parts[1], id: parts[2] || "" };
    }
    // Preserve legacy links such as #removal/r01. Bare section anchors
    // (#results, #removal, #insertion, etc.) retain native navigation.
    return parts.length > 1 && parts[0] ? { category: parts[0], id: parts[1] } : null;
  }

  function initializeExplorer(root) {
    const prefix = root.dataset.idPrefix || "";
    const byId = (id) => root.querySelector(`#${prefix}${id}`);
    const categories = root.dataset.categories.split(",").map((category) => category.trim())
      .filter((category) => cases.some((item) => item.task === category));
    const picker = byId("case-picker");
    const grid = byId("video-grid");
    if (!categories.length || !picker || !grid) return;
    const categoryCases = (category) => cases.filter((item) => item.task === category);
    let selectedCase = null;
    let activeGroup = null;
    let activeSliders = [];
    let sliderIntro = null;
    let overlaySync = null;
    let cancelActivation = null;
    let pendingImages = [];
    let cancelAdvance = null;

    function element(tag, className, text) {
      const node = document.createElement(tag);
      if (className) node.className = className;
      if (text !== undefined) node.textContent = text;
      return node;
    }

    function requestText(op) {
      return op.old_label ? `${op.old_label} → ${op.label}` : op.label;
    }

    function shortTitle(item) {
      return item.ops.map((op) => `${op.verb} ${requestText(op)}`).join(" · ");
    }

    function goTo(item) {
      const hash = `#results/${item.task}/${item.id}`;
      // pushState updates the shareable URL without native fragment scrolling.
      if (location.hash !== hash) history.pushState(history.state, "", hash);
      // A deliberate selection starts two fresh plays, including reselecting
      // the currently displayed sample.
      renderCase(item);
      const firstFrame = grid.querySelector(".video-frame");
      if (!firstFrame) return;
      const bounds = firstFrame.getBoundingClientRect();
      const header = document.querySelector(".site-header");
      const visibleTop = header ? Math.max(0, header.getBoundingClientRect().bottom) : 0;
      // The picker sits below the full comparison grid. Return to the new
      // DuoEdit result only when that frame has completely left the viewport.
      if (bounds.bottom <= visibleTop || bounds.top >= window.innerHeight) {
        (byId("comparison-edit-requests") || grid).scrollIntoView({
          block: "start",
          behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth"
        });
      }
    }

    function revealPickerSelection() {
      requestAnimationFrame(() => {
        const active = picker.querySelector(".case-choice:focus-visible") ||
          picker.querySelector('[aria-pressed="true"]');
        if (!active) return;
        const left = active.offsetLeft - picker.offsetLeft;
        if (left < picker.scrollLeft || left + active.offsetWidth > picker.scrollLeft + picker.clientWidth) {
          picker.scrollLeft = Math.max(0, left - picker.clientWidth / 2 + active.offsetWidth / 2);
        }
      });
    }

    function renderPicker(item) {
      const items = categoryCases(item.task);
      const pickerContainer = picker.closest(".picker-wrap") || picker;
      pickerContainer.hidden = items.length < 2;
      // Retain the buttons and keyboard focus when a carousel advances.
      if (picker.dataset.category === item.task) {
        [...picker.children].forEach((button) => {
          const selected = button.dataset.case === item.id;
          button.classList.toggle("is-selected", selected);
          button.setAttribute("aria-pressed", String(selected));
        });
        revealPickerSelection();
        return;
      }
      picker.dataset.category = item.task;
      picker.replaceChildren();
      if (items.length < 2) return;
      items.forEach((example, index) => {
        const button = element("button", "case-choice example-button");
        button.type = "button";
        button.dataset.case = example.id;
        const selected = example.id === item.id;
        button.classList.toggle("is-selected", selected);
        button.setAttribute("aria-pressed", String(selected));
        button.setAttribute("aria-controls", grid.id);
        button.setAttribute("aria-label", `Example ${index + 1} of ${items.length}: ${shortTitle(example)}`);
        button.title = shortTitle(example);
        const image = element("img");
        image.alt = "";
        image.width = 180;
        image.height = 101;
        button.append(image);
        button.addEventListener("click", () => goTo(example));
        button.addEventListener("keydown", (event) => {
          let next;
          if (event.key === "ArrowRight") next = (index + 1) % items.length;
          if (event.key === "ArrowLeft") next = (index - 1 + items.length) % items.length;
          if (event.key === "Home") next = 0;
          if (event.key === "End") next = items.length - 1;
          if (next === undefined) return;
          event.preventDefault();
          const target = picker.children[next];
          target.focus({ preventScroll: true });
          const itemBounds = target.getBoundingClientRect();
          const stripBounds = picker.getBoundingClientRect();
          // Native focus can leave a partially visible thumbnail clipped.
          // Scroll this strip explicitly without moving the page vertically.
          if (itemBounds.left < stripBounds.left + 5 || itemBounds.right > stripBounds.right - 5) {
            picker.scrollLeft += (itemBounds.left + itemBounds.right - stripBounds.left - stripBounds.right) / 2;
          }
        });
        picker.append(button);
        window.DuoMedia.image(image, `assets/thumbnails/${example.id}.webp`);
      });
      revealPickerSelection();
    }

    function renderRequests(item) {
      const requests = byId("comparison-edit-requests");
      requests.replaceChildren();
      item.ops.forEach((op) => {
        const request = element("div", "edit-request");
        request.dataset.role = op.role;
        request.dataset.tone = op.tone || "gray";
        const pictures = element("div", "request-pictures");
        const addImage = (src, alt) => {
          const image = element("img");
          image.alt = alt;
          image.width = 56;
          image.height = 54;
          pictures.append(image);
          pendingImages.push(window.DuoMedia.image(image, window.DuoMedia.reference(src)));
        };
        if (op.old) {
          addImage(op.old, `Original ${op.old_label}`);
          pictures.append(element("span", "request-arrow", "→"));
        }
        addImage(op.ref || op.sil, op.ref ? `Appearance reference: ${op.label}` : `Object to remove: ${op.label}`);
        const description = element("div", "request-description");
        const verb = element("span", "request-verb");
        if (op.num) verb.append(element("span", "request-number", String(op.num)));
        verb.append(document.createTextNode(op.verb));
        description.append(verb, element("span", "request-name", requestText(op)));
        request.append(pictures, description);
        requests.append(request);
      });
    }

    function renderVideos() {
      if (cancelActivation) cancelActivation();
      if (sliderIntro) sliderIntro.destroy();
      if (overlaySync) overlaySync.destroy();
      overlaySync = null;
      if (activeGroup) activeGroup.destroy();
      activeGroup = null;
      activeSliders.forEach((slider) => slider.destroy());
      activeSliders = [];
      grid.replaceChildren();
      const item = selectedCase;
      const inputColumn = item.cols.find((col) => col.key === "input");
      const videoColumns = item.cols.filter((col) => col.src && !col.panel);
      const columns = [
        ...videoColumns.filter((col) => col.ours),
        ...videoColumns.filter((col) => col.key !== "input" && !col.ours)
      ];
      grid.classList.toggle("one-slider", columns.length === 1);
      // Keep every method's caption and exact frame geometry in the document,
      // but defer media elements/listeners until this group approaches view.
      const frames = columns.map((col) => {
        const card = element("figure", "video-card" + (col.ours ? " ours" : ""));
        const caption = element("figcaption", "video-caption");
        const methodName = element("span");
        window.DuoWordmark.setText(methodName, col.ours ? "DuoEdit (Ours)" : col.label);
        caption.append(methodName);
        if (col.tag) caption.append(element("span", "method-detail", col.tag));
        const frame = element("div", "video-frame");
        frame.style.aspectRatio = `${item.w} / ${item.h}`;
        card.append(caption, frame);
        grid.append(card);
        return frame;
      });

      function mountCard(col, index) {
        const frame = frames[index];
        const loading = element("span", "video-loading", "Loading video…");
        const error = element("span", "video-state", "This video could not be loaded. Check your connection and select the example again.");
        error.hidden = true;
        const pair = [inputColumn, col].map((source) => {
          const video = element("video");
          video.muted = true;
          video.defaultMuted = true;
          video.playsInline = true;
          video.loop = true;
          video.preload = "none";
          video.setAttribute("muted", "");
          video.setAttribute("playsinline", "");
          video.setAttribute("aria-label", `${source.ours ? "DuoEdit result" : source.label} — ${shortTitle(item)}`);
          if (source.key === "input" || source.ours) video.dataset.poster = `assets/posters/${item.id}-${source.key}.jpg`;
          video.addEventListener("error", () => {
            if (!video.getAttribute("src")) return;
            loading.hidden = true;
            error.hidden = false;
          });
          video.dataset.src = source.src;
          return video;
        });
        activeSliders.push(window.DuoSlider.mount(frame, {
          input: pair[0],
          output: pair[1],
          caseData: item,
          aspectRatio: `${item.w} / ${item.h}`,
          inputLabel: "Source",
          outputLabel: col.ours ? "DuoEdit" : col.label,
          label: `Compare input and ${col.ours ? "DuoEdit" : col.label}: ${shortTitle(item)}`
        }));
        frame.append(loading, error);
        let maskTimer = 0;
        const reveal = () => pair.forEach((video) => { video.style.visibility = ""; });
        return {
          node: frame,
          videos: pair,
          onState(state) {
            sliderIntro.update(index, state);
            loading.hidden = state.error || state.playing || (state.frameReady && !state.waiting);
            loading.textContent = state.frameReady ? "Waiting for comparisons…" : "Loading video…";
            frame.setAttribute("aria-busy", String(!loading.hidden));
            if (state.visible && !state.playing && !state.error && !state.frameReady) {
              // Keep brief in-buffer seeks visually stable; hide unmatched halves
              // only when decoding/loading takes long enough to be noticeable.
              if (!maskTimer) maskTimer = setTimeout(() => {
                pair.forEach((video) => { video.style.visibility = "hidden"; });
              }, 180);
            } else {
              clearTimeout(maskTimer);
              maskTimer = 0;
              reveal();
            }
          },
          onDestroy() {
            clearTimeout(maskTimer);
            reveal();
          }
        };
      }

      function activate() {
        const cards = columns.map(mountCard);
        overlaySync = window.DuoSlider.synchronizeOverlays(activeSliders);
        sliderIntro = window.DuoSlider.introduce(activeSliders);
        activeGroup = new window.DuoComparisonGroup(cards, {
          fps: item.fps, time: 0, play: true,
          onLoop(count) {
            const items = categoryCases(item.task);
            if (count !== 2 || items.length < 2) return;
            cancelAdvance = window.DuoSlider.afterDrag(grid, () => {
              const index = items.findIndex((example) => example.id === item.id);
              renderCase(items[(index + 1) % items.length]);
            });
          }
        });
      }
      cancelActivation = window.DuoMedia.near(grid, activate);
    }

    function renderCase(item) {
      if (cancelAdvance) cancelAdvance();
      pendingImages.forEach((cancel) => cancel());
      pendingImages = [];
      selectedCase = item;
      root.dataset.currentCase = item.id;
      root.dataset.category = item.task;
      const note = byId("example-note");
      note.textContent = item.note || "";
      note.hidden = !item.note;
      renderPicker(item);
      renderRequests(item);
      renderVideos();
    }

    function readHash(scrollToExplorer) {
      const link = caseLink();
      // Every section initializes its own first case, even when another
      // section owns the incoming link. Later foreign links preserve it.
      if (!link || !categories.includes(link.category)) {
        if (!selectedCase) renderCase(categoryCases(categories[0])[0]);
        return;
      }
      const items = categoryCases(link.category);
      const item = items.find((example) => example.id === link.id) || items[0];
      if (!item) return;
      const canonical = `#results/${item.task}/${item.id}`;
      if (location.hash !== canonical) history.replaceState(history.state, "", canonical);
      if (!selectedCase || selectedCase.id !== item.id) renderCase(item);
      if (scrollToExplorer) {
        requestAnimationFrame(() => {
          if (location.hash !== canonical) return;
          const section = root.closest("section") || root;
          section.scrollIntoView({ block: "start", behavior: "instant" });
        });
      }
    }

    grid.addEventListener("input", (event) => {
      const source = activeSliders.find((slider) => slider.range === event.target);
      if (!source) return;
      // setValue updates the companion slider without emitting another event.
      // Keeping this listener on the local grid isolates each case section.
      activeSliders.forEach((slider) => {
        if (slider !== source) slider.setValue(source.range.value);
      });
    });
    window.addEventListener("hashchange", () => readHash(true));
    window.addEventListener("popstate", () => readHash(false));
    readHash(true);
  }

  document.querySelectorAll("[data-categories]").forEach(initializeExplorer);
})();
