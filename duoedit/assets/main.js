(() => {
  "use strict";

  const $ = (selector) => document.querySelector(selector);
  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
  const config = window.DUOEDIT_PROJECT || {};
  if (config.paperUrl) {
    document.querySelectorAll("[data-paper-link]").forEach((link) => { link.href = config.paperUrl; });
  }
  if (config.codeUrl) {
    $("#code-link").href = config.codeUrl;
    $("#code-link").hidden = false;
  }
  if (config.modelUrl) {
    $("#model-link").href = config.modelUrl;
    $("#model-link").hidden = false;
  }

  const cases = new Map((window.SUPP_CASES || []).map((item) => [item.cols[0].src.split("/")[1], item]));
  const compositionalCases = [...cases].filter(([id, item]) =>
    item.task === "compositional" && !["c07", "c12"].includes(id));
  const interactionCases = [...cases].filter(([, item]) => item.task === "interaction");
  // Distribute the interaction examples through the existing gallery while
  // preserving the order within each collection.
  const galleryCases = compositionalCases.length ? compositionalCases.flatMap((item, index) => {
    const start = Math.floor(index * interactionCases.length / compositionalCases.length);
    const end = Math.floor((index + 1) * interactionCases.length / compositionalCases.length);
    return [item, ...interactionCases.slice(start, end)];
  }) : interactionCases;
  const examplePicker = $("#showcase-examples");
  const videos = [$("#showcase-input"), $("#showcase-output")];
  const galleryStatus = $("#gallery-status");
  const showcaseSlider = window.DuoSlider.mount($("#showcase-comparison"), {
    input: videos[0],
    output: videos[1],
    aspectRatio: "854 / 480",
    inputLabel: "Source",
    outputLabel: "Edited",
    label: "Drag to compare the source video and DuoEdit result"
  });
  let currentCase = "c01";
  let playback;
  let galleryDemo;
  let pendingImages = [];
  let cancelAdvance;
  let caseRevision = 0;
  let advanceTimer = 0;

  function element(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text) node.textContent = text;
    return node;
  }

  galleryCases.forEach(([id, item], index) => {
    const button = element("button", "example-button");
    button.type = "button";
    button.dataset.case = id;
    button.setAttribute("aria-pressed", "false");
    button.setAttribute("aria-controls", "showcase");
    const description = item.ops.map((op) =>
      `${op.verb} ${op.old_label ? op.old_label + " → " : ""}${op.label}`).join("; ");
    button.setAttribute("aria-label", `Example ${index + 1} of ${galleryCases.length}: ${description}`);
    button.title = description;
    const image = element("img");
    image.alt = "";
    image.width = 180;
    image.height = 101;
    button.append(image);
    examplePicker.append(button);
    window.DuoMedia.image(image, `assets/thumbnails/${id}.webp`);
  });

  function changeCase(id) {
    const item = cases.get(id);
    const index = galleryCases.findIndex(([caseId]) => caseId === id);
    if (!item || index < 0) return;
    const revision = ++caseRevision;
    clearTimeout(advanceTimer);
    advanceTimer = 0;
    if (cancelAdvance) cancelAdvance();
    if (galleryDemo) galleryDemo.destroy();
    if (playback) playback.destroy();
    pendingImages.forEach((cancel) => cancel());
    pendingImages = [];
    currentCase = id;
    $("#showcase").dataset.currentCase = id;
    showcaseSlider.range.setAttribute("aria-label", `Compare source and DuoEdit result for example ${index + 1}`);
    showcaseSlider.setOverlayVisible(false);
    showcaseSlider.setValue(100);
    videos.forEach((video, index) => {
      // Unload the previous case before showing the new case's poster.
      video.removeAttribute("src");
      video.load();
      video.poster = `assets/posters/${id}-${index ? "ours" : "input"}.jpg`;
      video.dataset.src = item.cols.find((col) => col.key === (index ? "ours" : "input")).src;
    });
    showcaseSlider.setCase(item);
    const requests = $("#edit-requests");
    requests.replaceChildren();
    item.ops.forEach((operation) => {
      const request = element("div", `edit-request ${operation.role}`);
      request.dataset.tone = operation.tone || "gray";
      const images = element("div", "request-images");
      function addImage(src, alt) {
        const image = element("img");
        image.alt = alt;
        image.width = 45;
        image.height = 45;
        images.append(image);
        pendingImages.push(window.DuoMedia.image(image, window.DuoMedia.reference(src)));
      }
      if (operation.old) {
        addImage(operation.old, operation.old_label);
        images.append(element("span", "request-arrow", "→"));
      }
      addImage(operation.ref || operation.sil, operation.label);
      const text = element("div", "request-text");
      const action = element("div", "request-action");
      if (operation.num) action.append(element("span", "request-number", String(operation.num)));
      action.append(document.createTextNode(operation.verb));
      const label = operation.old_label ? `${operation.old_label} → ${operation.label}` : operation.label;
      text.append(action, element("p", "request-label", label));
      request.append(images, text);
      requests.append(request);
    });
    examplePicker.querySelectorAll("[data-case]").forEach((button) => {
      const selected = button.dataset.case === id;
      button.classList.toggle("is-selected", selected);
      button.setAttribute("aria-pressed", String(selected));
    });
    requestAnimationFrame(() => {
      const active = examplePicker.querySelector(".example-button:focus-visible") ||
        examplePicker.querySelector('[aria-pressed="true"]');
      if (!active) return;
      const itemBounds = active.getBoundingClientRect();
      const stripBounds = examplePicker.getBoundingClientRect();
      if (itemBounds.left < stripBounds.left || itemBounds.right > stripBounds.right) {
        examplePicker.scrollLeft += (itemBounds.left + itemBounds.right - stripBounds.left - stripBounds.right) / 2;
      }
    });
    galleryDemo = window.DuoGalleryDemo.mount({
      node: $("#showcase"),
      slider: showcaseSlider
    });
    playback = new window.DuoComparisonGroup([{
      node: $("#showcase-comparison"),
      videos,
      onState(state) {
        galleryDemo.update(state);
        $("#showcase-comparison").setAttribute("aria-busy", String(state.waiting));
        galleryStatus.hidden = !state.error;
        galleryStatus.textContent = state.error ? "This video could not be loaded. Select another example." : "";
      }
    }], {
      play: true,
      fps: item.fps || 16,
      onLoop(count) {
        if (count === 1) {
          galleryDemo.startSecondLoop();
          return;
        }
        if (count !== 2) return;
        galleryDemo.whenFinished(() => {
          // Wait for the complete pointer event: microtasks may run between
          // its capture listener and the slider's drag handler.
          advanceTimer = setTimeout(() => {
            advanceTimer = 0;
            if (revision !== caseRevision) return;
            cancelAdvance = window.DuoSlider.afterDrag($("#showcase-comparison"), () => {
              changeCase(galleryCases[(index + 1) % galleryCases.length][0]);
            });
          }, 0);
        });
      }
    });
  }

  examplePicker.querySelectorAll("[data-case]").forEach((button, index) => {
    button.addEventListener("click", () => {
      changeCase(button.dataset.case);
      const bounds = $("#showcase").getBoundingClientRect();
      if (bounds.top < 0 || bounds.bottom > window.innerHeight) {
        $("#showcase").scrollIntoView({
          behavior: reducedMotion.matches ? "instant" : "smooth",
          block: "start"
        });
      }
    });
    button.addEventListener("keydown", (event) => {
      let next;
      if (event.key === "ArrowRight") next = (index + 1) % galleryCases.length;
      if (event.key === "ArrowLeft") next = (index - 1 + galleryCases.length) % galleryCases.length;
      if (event.key === "Home") next = 0;
      if (event.key === "End") next = galleryCases.length - 1;
      if (next === undefined) return;
      event.preventDefault();
      const target = examplePicker.children[next];
      target.focus({ preventScroll: true });
      const itemBounds = target.getBoundingClientRect();
      const stripBounds = examplePicker.getBoundingClientRect();
      if (itemBounds.left < stripBounds.left + 5 || itemBounds.right > stripBounds.right - 5) {
        examplePicker.scrollLeft += (itemBounds.left + itemBounds.right - stripBounds.left - stripBounds.right) / 2;
      }
    });
  });
  changeCase(currentCase);

  // The fallback keeps copying available on a local HTTP preview.
  $("#copy-citation").addEventListener("click", async () => {
    const text = $("#bibtex").textContent;
    const status = $("#copy-status");
    let copied = false;
    try {
      await navigator.clipboard.writeText(text);
      copied = true;
    } catch {
      const textarea = element("textarea");
      textarea.value = text;
      textarea.style.cssText = "position:fixed;left:-9999px;top:0";
      document.body.append(textarea);
      textarea.select();
      copied = document.execCommand("copy");
      textarea.remove();
      $("#copy-citation").focus({ preventScroll: true });
    }
    status.textContent = copied ? "BibTeX copied to clipboard." : "Select the citation above and copy it with your keyboard.";
    $("#copy-citation span").textContent = copied ? "Copied!" : "Copy BibTeX";
    setTimeout(() => { $("#copy-citation span").textContent = "Copy BibTeX"; }, 2500);
  });

})();
