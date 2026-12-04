(() => {
  "use strict";

  const root = document.getElementById("policy-selection");
  const data = window.ROBOTZERO_POLICY_RESULTS?.figure6;
  if (!root || !data || !Array.isArray(data.tasks) || data.tasks.length !== 6) return;
  const tasks = data.tasks;
  const validRate = (value) => Number.isFinite(value) && value >= 0 && value <= 1;
  if (tasks.some((task) => !task.id || !task.label || !Array.isArray(task.curve) ||
      task.curve.length !== 10 || !task.curve.every(validRate) ||
      !validRate(task.base) || !validRate(task.selected) ||
      Math.abs(task.base - task.curve[0]) > 1e-8 ||
      Math.abs(task.selected - task.curve[9]) > 1e-8 ||
      !Number.isFinite(task.gainPercentagePoints))) return;

  const plot = root.querySelector(".ps-plot");
  const legend = root.querySelector(".ps-task-list");
  const bars = root.querySelector(".ps-bars");
  const chart = root.querySelector(".ps-chart");
  if (![plot, legend, bars, chart].every(Boolean)) return;

  const NS = "http://www.w3.org/2000/svg";
  const dimensions = { width: 620, height: 380, left: 48, right: 18, top: 36, bottom: 64 };
  const plotWidth = dimensions.width - dimensions.left - dimensions.right;
  const plotHeight = dimensions.height - dimensions.top - dimensions.bottom;
  const x = (n) => dimensions.left + (n - 1) * plotWidth / 9;
  const y = (rate) => dimensions.top + (1 - rate / .8) * plotHeight;
  const percent = (rate) => `${Number((rate * 100).toFixed(2))}%`;
  const svgElement = (tag, attributes = {}, text) => {
    const element = document.createElementNS(NS, tag);
    Object.entries(attributes).forEach(([name, value]) => element.setAttribute(name, String(value)));
    if (text !== undefined) element.textContent = text;
    return element;
  };
  const htmlElement = (tag, className, text) => {
    const element = document.createElement(tag);
    element.className = className;
    if (text !== undefined) element.textContent = text;
    return element;
  };
  const state = { n: 10, visible: false, barsVisible: false, pageActive: true, started: false, done: false, timer: null };
  const reducedMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)");
  const points = [];
  const svg = svgElement("svg", {
    viewBox: `0 0 ${dimensions.width} ${dimensions.height}`,
    width: dimensions.width, height: dimensions.height, role: "img",
    "aria-label": "Success rate versus recorded candidate count",
    "aria-describedby": "ps-svg-description",
  });
  svg.append(svgElement("desc", { id: "ps-svg-description" },
    "Six RoboCasa365 tasks, with exact points for one through ten recorded candidates per scene. " +
    "Some curves decrease locally. The comparison bars show N equals one and ten. " +
    tasks.map((task) => `${task.label}: ${percent(task.base)} at N = 1 and ${percent(task.selected)} at N = 10.`).join(" ")));
  const defs = svgElement("defs");
  const clip = svgElement("clipPath", { id: "ps-curve-reveal" });
  const mask = svgElement("rect", {
    class: "ps-reveal-mask", x: dimensions.left - 7, y: dimensions.top - 8,
    width: plotWidth + 14, height: plotHeight + 16,
  });
  clip.append(mask);
  defs.append(clip);
  svg.append(defs);
  for (let tick = 0; tick <= 80; tick += 20) {
    svg.append(
      svgElement("line", { class: "ps-gridline", x1: x(1), x2: x(10), y1: y(tick / 100), y2: y(tick / 100) }),
      svgElement("text", { class: "ps-axis-text", x: dimensions.left - 11, y: y(tick / 100) + 4, "text-anchor": "end" }, tick),
    );
  }
  svg.append(svgElement("text", { class: "ps-axis-title", x: dimensions.left, y: 16 }, "Success rate of the picked rollout (%)"));
  for (let n = 1; n <= 10; n++) {
    svg.append(svgElement("text", {
      class: "ps-axis-text", x: x(n), y: dimensions.height - 37, "text-anchor": "middle",
    }, n));
  }
  svg.append(svgElement("text", {
    class: "ps-axis-title", x: dimensions.left + plotWidth / 2,
    y: dimensions.height - 7, "text-anchor": "middle",
  }, "Number of candidate rollouts N"));

  tasks.forEach((task, index) => {
    const color = `var(--ps-${index})`;
    const group = svgElement("g", {
      class: "ps-series", "data-task": task.id, "clip-path": "url(#ps-curve-reveal)",
      style: `--ps-color: ${color}`,
    });
    // Straight segments preserve the original values, including local decreases.
    const path = task.curve.map((rate, point) => `${point ? "L" : "M"}${x(point + 1)},${y(rate)}`).join(" ");
    group.append(svgElement("path", { class: "ps-curve", d: path }));
    const taskPoints = task.curve.map((rate, point) => {
      const circle = svgElement("circle", {
        class: "ps-point", cx: x(point + 1), cy: y(rate), r: 3.1,
        "data-n": point + 1, "data-rate": rate,
      });
      group.append(circle);
      return circle;
    });
    points.push(taskPoints);
    svg.append(group);

    const item = htmlElement("li", "ps-task");
    item.style.setProperty("--ps-color", color);
    item.append(htmlElement("span", "ps-task-label", task.label));
    legend.append(item);

    const row = htmlElement("li", "ps-bar-item");
    row.style.setProperty("--ps-color", color);
    row.style.setProperty("--ps-delay", `${index * 80}ms`);
    row.setAttribute("aria-label",
      `${task.label}: ${percent(task.base)} at N = 1, ${percent(task.selected)} at N = 10, ` +
      `${Number(task.gainPercentagePoints.toFixed(2))} percentage point gain.`);
    const heading = htmlElement("div", "ps-bar-heading");
    heading.append(htmlElement("span", "ps-bar-task", task.label),
      htmlElement("span", "ps-gain", `+${Number(task.gainPercentagePoints.toFixed(2))} pp`));
    row.append(heading);
    [["base", task.base], ["ranked", task.selected]].forEach(([kind, rate]) => {
      const track = htmlElement("div", `ps-track is-${kind}`);
      track.style.setProperty("--ps-fill", `${rate * 100}%`);
      track.setAttribute("aria-hidden", "true");
      track.append(htmlElement("span", "ps-fill"), htmlElement("span", "ps-bar-number", percent(rate)));
      row.append(track);
    });
    bars.append(row);
  });
  plot.append(svg);

  function render() {
    mask.setAttribute("width", x(state.n) - dimensions.left + 14);
    points.forEach((taskPoints) => taskPoints.forEach((point, index) => {
      point.setAttribute("visibility", index < state.n ? "visible" : "hidden");
      point.classList.toggle("is-current", index === state.n - 1);
      point.setAttribute("r", index === state.n - 1 ? "4.2" : "3.1");
    }));
  }

  function clearTimer() {
    if (state.timer !== null) window.clearTimeout(state.timer);
    state.timer = null;
  }

  function advanceSweep() {
    if (state.done || !state.visible || !state.pageActive || document.hidden || state.timer !== null || reducedMotion?.matches) return;
    if (!state.started) {
      state.started = true;
      state.n = 1;
      root.classList.add("ps-entered");
      render();
    }
    if (state.n === 10) { state.done = true; return; }
    state.timer = window.setTimeout(() => {
      state.timer = null;
      if (state.done || !state.visible || document.hidden) return;
      state.n++;
      render();
      advanceSweep();
    }, 240);
  }

  function updateBarMotion() {
    const running = state.barsVisible && state.pageActive && !document.hidden &&
      !reducedMotion?.matches && bars.classList.contains("ps-bars-animate");
    if (running) bars.classList.add("ps-bars-entered");
    bars.classList.toggle("ps-bars-running", running);
  }

  function finishWithoutMotion() {
    clearTimer();
    state.done = true;
    root.classList.remove("ps-animate");
    root.classList.add("ps-entered");
    bars.classList.remove("ps-bars-animate", "ps-bars-running");
    bars.classList.add("ps-bars-entered");
    state.n = 10;
    render();
  }

  render();
  chart.hidden = false;
  const fallback = root.querySelector(".ps-fallback");
  if (fallback) fallback.hidden = true;
  root.classList.add("ps-ready");
  let observer;
  if (reducedMotion?.matches) {
    finishWithoutMotion();
  } else {
    try {
      observer = new window.IntersectionObserver((entries) => {
        entries.forEach((entry) => {
          if (entry.target === bars) {
            // Keep watching so the repeating comparison pauses offscreen.
            state.barsVisible = entry.isIntersecting && entry.intersectionRatio >= .25;
            updateBarMotion();
            return;
          }
          if (entry.target !== plot) return;
          state.visible = entry.isIntersecting && entry.intersectionRatio > 0;
          if (state.visible) advanceSweep();
          else clearTimer();
        });
      }, { threshold: [0, 0.01, 0.25] });
      root.classList.add("ps-animate");
      bars.classList.add("ps-bars-animate");
      observer.observe(plot);
      observer.observe(bars);
    } catch {
      observer?.disconnect();
      finishWithoutMotion();
    }
  }
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) {
      clearTimer();
    }
    else advanceSweep();
    updateBarMotion();
  });
  window.addEventListener("pagehide", () => {
    state.pageActive = false;
    clearTimer();
    updateBarMotion();
  });
  window.addEventListener("pageshow", () => {
    state.pageActive = true;
    advanceSweep();
    updateBarMotion();
  });
  const updateMotion = () => {
    if (reducedMotion.matches) finishWithoutMotion();
  };
  if (reducedMotion?.addEventListener) reducedMotion.addEventListener("change", updateMotion);
  else reducedMotion?.addListener?.(updateMotion);
})();
