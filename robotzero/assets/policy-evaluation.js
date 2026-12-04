(() => {
  "use strict";

  const root = document.querySelector("#policy-evaluation");
  const data = window.ROBOTZERO_POLICY_RESULTS?.figure5;
  if (!root || !data?.ranking?.policies?.length || !data?.progress?.tasks?.length) return;
  const rankPlot = root.querySelector("#pe-rank-plot");
  const progressPlot = root.querySelector("#pe-progress-plot");
  if (!rankPlot || !progressPlot) return;

  const ns = "http://www.w3.org/2000/svg";
  const policies = [...data.ranking.policies].sort((a, b) => a.simulatorRank - b.simulatorRank);
  const tasks = data.progress.tasks;
  const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)");
  let widthKey = "";
  let resizeFrame = null;
  const entrances = [
    { node: rankPlot, duration: 1800, played: false, done: false, timer: null },
    { node: progressPlot, duration: 2600, played: false, done: false, timer: null },
  ];
  let observer = null;

  function svg(tag, attributes = {}, text = null) {
    const node = document.createElementNS(ns, tag);
    Object.entries(attributes).forEach(([name, value]) => node.setAttribute(name, String(value)));
    if (text !== null) node.textContent = text;
    return node;
  }

  const rounded = (value) => Math.round(value * 1000) / 1000;
  const percent = (value) => `${(value * 100).toFixed(1).replace(/\.0$/, "")}%`;
  const rankValue = (value) => Number.isInteger(value) ? String(value) : value.toFixed(1);
  const plotWidth = (node) => Math.max(280, Math.round(node.clientWidth || 530));
  const mean = (values) => values.reduce((sum, value) => sum + value, 0) / values.length;
  const paperMean = (values) => {
    const value = mean(values) * 100;
    const lower = Math.floor(value);
    // Match the paper's Python half-even formatting (62.5 is displayed as 62).
    return Math.abs(value - lower - 0.5) < 1e-9 ? lower + lower % 2 : Math.round(value);
  };

  function chart(width, height, id, title, description) {
    const node = svg("svg", {
      viewBox: `0 0 ${width} ${height}`, width, height,
      role: "img", "aria-label": title, "aria-describedby": `${id}-desc`,
    });
    node.append(svg("desc", { id: `${id}-desc` }, description));
    return node;
  }

  function renderRanks(width) {
    const height = 330;
    const left = 48, right = width - 24;
    const top = 42, bottom = 276;
    const x = (rank) => left + (rank - 1) / 6 * (right - left);
    const y = (rank) => bottom - (rank - 1) / 6 * (bottom - top);
    const drawing = chart(width, height, "pe-ranks",
      "Agreement between simulator and predicted-video policy ranks",
      "Seven policies over six simulator tasks and 504 episodes. Horizontal position is simulator rank; vertical position is predicted-video rank. Rank one is best, and the diagonal marks identical rankings. Ties receive average ranks. " +
      policies.map((policy) => `${policy.label}: simulator ${rankValue(policy.simulatorRank)}, predicted ${rankValue(policy.predictedRank)}.`).join(" "));
    drawing.append(svg("text", { x: left, y: 20, class: "pe-axis-title" }, "Policy rank from our predicted videos"),
      svg("text", { x: (left + right) / 2, y: 319, "text-anchor": "middle", class: "pe-axis-title" }, "Policy rank in the simulator (1 = best)"));
    for (let rank = 1; rank <= 7; rank++) {
      if (rank > 1) drawing.append(
        svg("line", { x1: left, x2: right, y1: y(rank), y2: y(rank), class: "pe-rank-grid" }),
        svg("line", { x1: x(rank), x2: x(rank), y1: top, y2: bottom, class: "pe-rank-grid" }));
      drawing.append(
        svg("text", { x: left - 12, y: y(rank) + 4, "text-anchor": "end", class: "pe-axis" }, rankValue(rank)),
        svg("text", { x: x(rank), y: bottom + 20, "text-anchor": "middle", class: "pe-axis" }, rankValue(rank)));
    }
    drawing.append(
      svg("path", { d: `M${left},${top} V${bottom} H${right}`, class: "pe-rank-axis" }),
      svg("line", { x1: left, x2: right, y1: bottom, y2: top, class: "pe-rank-guide" }));
    policies.forEach((policy, index) => {
      const pointX = x(policy.simulatorRank), pointY = y(policy.predictedRank);
      const group = svg("g", {
        class: "pe-rank-group",
        "data-policy": policy.id,
        style: `--pe-delay:${index * 100}ms`,
      });
      group.append(svg("circle", { cx: pointX, cy: pointY, r: 5.5, class: "pe-rank-dot pe-enter-mark" }));
      const labelOnLeft = policy.simulatorRank >= 6;
      const below = policy.simulatorRank === 5 || policy.simulatorRank === 7;
      group.append(svg("text", {
        x: pointX + (labelOnLeft ? -10 : 10), y: pointY + (below ? 22 : -11),
        "text-anchor": labelOnLeft ? "end" : "start", class: "pe-rank-label pe-enter-mark",
      }, policy.label));
      drawing.append(group);
    });
    rankPlot.replaceChildren(drawing);
  }

  function violin(values, center, halfWidth, direction, y) {
    const average = mean(values);
    const deviation = Math.sqrt(values.reduce((sum, value) => sum + (value - average) ** 2, 0) /
      Math.max(1, values.length - 1));
    const minimum = Math.min(...values), maximum = Math.max(...values);
    if (deviation === 0 || minimum === maximum) {
      return `M${center},${y(average)} L${center + direction * halfWidth},${y(average)}`;
    }
    // The original figure uses scipy gaussian_kde with bw_method=0.35.
    const bandwidth = 0.35 * deviation;
    const points = Array.from({ length: 100 }, (_, index) => {
      const value = minimum + (maximum - minimum) * index / 99;
      const density = values.reduce((sum, sample) =>
        sum + Math.exp(-0.5 * ((value - sample) / bandwidth) ** 2), 0) /
        (values.length * bandwidth * Math.sqrt(2 * Math.PI));
      return { value, density };
    });
    const peak = Math.max(...points.map((point) => point.density));
    return `M${rounded(center)},${rounded(y(minimum))} ` +
      points.map((point) => `L${rounded(center + direction * halfWidth * point.density / peak)},${rounded(y(point.value))}`).join(" ") +
      ` L${rounded(center)},${rounded(y(maximum))} Z`;
  }

  function jitter(index, side) {
    // Horizontal spread only: every dot retains the exact judged score on the y-axis.
    return 0.18 + (((index + 1) * 0.61803398875 + side * 0.2718281828) % 1) * 0.72;
  }

  function renderProgress(width) {
    const height = 330;
    const left = 34, right = width - 7;
    const top = 80, bottom = 260;
    const slot = (right - left) / tasks.length;
    const halfWidth = slot * 0.41;
    const y = (score) => bottom - score * (bottom - top);
    const drawing = chart(width, height, "pe-progress-svg",
      "Judged task progress in real and predicted videos",
      `Four tasks; ${data.progress.summary.windows} paired windows from ${data.progress.summary.source_episodes} source episodes. Left gray halves show real RGB; right blue halves show predicted RGB. Dots are individual judged windows and ticks are means. Pearson correlation uses all paired windows, not task means. ` +
      tasks.map((task) => `${task.label}: mean judged progress ${percent(mean(task.pairs.map((pair) => pair.real)))} for real video and ${percent(mean(task.pairs.map((pair) => pair.predicted)))} for predicted video.`).join(" "));
    drawing.append(svg("circle", { cx: left + 3, cy: 17, r: 3, class: "pe-real-dot pe-progress-real" }),
      svg("text", { x: left + 12, y: 21, class: "pe-axis-title pe-progress-real" }, "Real video"),
      svg("circle", { cx: left + 77, cy: 17, r: 3, class: "pe-predicted-dot pe-progress-predicted" }),
      svg("text", { x: left + 86, y: 21, class: "pe-axis-title pe-progress-predicted" }, "Our predicted video"),
      svg("line", { x1: left + 196, x2: left + 206, y1: 17, y2: 17, class: "pe-mean-key" }),
      svg("text", { x: left + 213, y: 21, class: "pe-axis-title" }, "Mean"));
    [0, 0.25, 0.5, 0.75, 1].forEach((score) => {
      drawing.append(svg("line", { x1: left, x2: right, y1: y(score), y2: y(score), class: "pe-grid" }),
        svg("text", { x: left - 7, y: y(score) + 4, "text-anchor": "end", class: "pe-axis" }, `${score * 100}`));
    });
    drawing.append(svg("text", { x: left, y: 45, class: "pe-axis-title" }, "Task progress (%)"));
    tasks.forEach((task, taskIndex) => {
      const center = left + slot * (taskIndex + 0.5);
      const group = svg("g", { class: "pe-progress-task", "data-task": task.id });
      const real = task.pairs.map((pair) => pair.real);
      const predicted = task.pairs.map((pair) => pair.predicted);
      group.append(svg("path", {
        d: violin(real, center, halfWidth, -1, y), class: "pe-real-violin pe-progress-real",
      }), svg("path", {
        d: violin(predicted, center, halfWidth, 1, y), class: "pe-predicted-violin pe-progress-predicted",
      }));
      task.pairs.forEach((pair, index) => {
        const x1 = center - halfWidth * jitter(index, 0);
        const x2 = center + halfWidth * jitter(index, 1);
        const point = svg("g", {
          class: "pe-window", "data-task": task.id, "data-window": index,
        });
        point.append(
          svg("circle", { cx: x1, cy: y(pair.real), r: 2.7, class: "pe-real-dot pe-progress-real" }),
          svg("circle", { cx: x2, cy: y(pair.predicted), r: 2.7, class: "pe-predicted-dot pe-progress-predicted" }));
        group.append(point);
      });
      group.append(svg("line", {
        x1: center - halfWidth * 0.75, x2: center - 3, y1: y(mean(real)), y2: y(mean(real)), class: "pe-mean pe-progress-real",
      }), svg("line", {
        x1: center + 3, x2: center + halfWidth * 0.75, y1: y(mean(predicted)), y2: y(mean(predicted)), class: "pe-mean pe-progress-predicted",
      }));
      group.append(svg("text", {
        x: center - halfWidth * 0.5, y: top - 14, "text-anchor": "middle",
        class: "pe-mean-label pe-progress-real",
      }, paperMean(real)), svg("text", {
        x: center + halfWidth * 0.5, y: top - 14, "text-anchor": "middle",
        class: "pe-mean-label pe-progress-predicted",
      }, paperMean(predicted)));
      const words = task.label.split(" ");
      const label = svg("text", { x: center, y: 284, class: "pe-task-name" });
      label.append(svg("tspan", { x: center, dy: 0 }, words[0]),
        svg("tspan", { x: center, dy: 14 }, words.slice(1).join(" ")));
      group.append(label);
      drawing.append(group);
    });
    progressPlot.replaceChildren(drawing);
  }

  function finishEntrance(entrance) {
    clearTimeout(entrance.timer);
    entrance.timer = null;
    entrance.played = entrance.done = true;
    entrance.node.classList.remove("pe-pending", "pe-animating");
    observer?.unobserve?.(entrance.node);
    if (entrances.every((item) => item.done)) stopTracking();
  }

  function stopTracking() {
    observer?.disconnect();
    window.removeEventListener("scroll", checkView);
    window.removeEventListener("resize", checkView);
  }

  function render() {
    resizeFrame = null;
    const widths = [plotWidth(rankPlot), plotWidth(progressPlot)];
    const key = widths.join(":");
    if (key === widthKey) return;
    widthKey = key;
    // Rebuilding animated nodes would replay their CSS delays during a resize.
    entrances.forEach((entrance) => {
      if (entrance.timer !== null) finishEntrance(entrance);
    });
    renderRanks(widths[0]);
    renderProgress(widths[1]);
  }

  root.querySelector("#pe-rank-correlation").textContent = data.ranking.spearman.toFixed(2);
  root.querySelector("#pe-progress-correlation").textContent = data.progress.summary.pearson_r.toFixed(2);
  render();
  const fallback = root.querySelector(".pe-data");
  if (fallback) fallback.hidden = true;

  function enter(entrance, visible) {
    if (!visible || document.hidden) {
      if (entrance.timer !== null) finishEntrance(entrance);
      return;
    }
    if (entrance.played) return;
    entrance.played = true;
    if (reduced?.matches) {
      finishEntrance(entrance);
      return;
    }
    entrance.node.classList.remove("pe-pending");
    entrance.node.classList.add("pe-animating");
    entrance.timer = setTimeout(() => finishEntrance(entrance), entrance.duration);
  }

  function checkView() {
    entrances.forEach((entrance) => {
      const bounds = entrance.node.getBoundingClientRect();
      enter(entrance, bounds.bottom > 0 && bounds.top < window.innerHeight * 0.9);
    });
  }
  if (reduced?.matches) {
    entrances.forEach(finishEntrance);
  } else {
    entrances.forEach((entrance) => entrance.node.classList.add("pe-pending"));
    try {
      observer = new IntersectionObserver((entries) => {
        entries.forEach((entry) => {
          const entrance = entrances.find((item) => item.node === entry.target);
          if (entrance) enter(entrance, entry.isIntersecting && entry.intersectionRatio > 0);
        });
      }, { threshold: [0, 0.12] });
      entrances.forEach((entrance) => observer.observe(entrance.node));
    } catch {
      observer?.disconnect();
      observer = null;
      window.addEventListener("scroll", checkView, { passive: true });
      window.addEventListener("resize", checkView, { passive: true });
      checkView();
    }
  }
  const scheduleResize = () => {
    if (resizeFrame === null && !document.hidden) resizeFrame = requestAnimationFrame(render);
  };
  if (window.ResizeObserver) {
    const resizeObserver = new ResizeObserver(scheduleResize);
    resizeObserver.observe(rankPlot);
    resizeObserver.observe(progressPlot);
  } else window.addEventListener("resize", scheduleResize, { passive: true });
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) {
      cancelAnimationFrame(resizeFrame);
      resizeFrame = null;
      entrances.forEach((entrance) => {
        if (entrance.timer !== null) finishEntrance(entrance);
      });
    } else {
      render();
      checkView();
    }
  });
  const motionChanged = () => {
    if (reduced?.matches) {
      entrances.forEach(finishEntrance);
    }
  };
  if (reduced?.addEventListener) reduced.addEventListener("change", motionChanged);
  else reduced?.addListener?.(motionChanged);
})();
