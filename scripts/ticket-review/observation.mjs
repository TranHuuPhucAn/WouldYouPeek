export function observationProgram([action, ...args]) {
  if (action === "text-zoom") {
    if (args.length > 1 || (args.length && !["100", "200"].includes(args[0])))
      throw Error("Unsupported text zoom. Use 100 or 200");
    return `async page => page.evaluate(${textZoom}, ${Number(args[0] ?? 0)})`;
  }
  if (/^(console|trace)-(start|stop)$/.test(action)) {
    if (args.length)
      throw Error(
        "Only metadata capture is supported. Raw traces can expose authentication state.",
      );
    return `async page => (${diagnostics})(page,${JSON.stringify(action)})`;
  }
  if (
    ![
      "measure",
      "observe-start",
      "observe-summary",
      "observe-stop",
      "focus",
      "wait-for",
    ].includes(action)
  )
    return;
  const targets = ["measure", "observe-start", "wait-for"].includes(action);
  let condition, timeout;
  if (action === "wait-for") {
    if (
      args.length < 2 ||
      args.length > 3 ||
      !["visible", "hidden", "stable"].includes(args[1]) ||
      !/^([1-9]\d{0,2}|[1-4]\d{3}|5000)$/.test(args[2] ?? "2000")
    )
      throw Error("Use wait-for target visible|hidden|stable [1-5000 ms]");
    [, condition, timeout = "2000"] = args;
    args.length = 1;
  }
  if (
    (targets ? !args.length || args.length > 6 : args.length) ||
    args.some(
      (x) =>
        !(action === "observe-start" && x === "preview") &&
        !(action === "measure" && /^(?:f\d{1,9})?e\d{1,9}:date$/.test(x)) &&
        !/^(?:f\d{1,9})?e\d{1,9}(?::media(?:[1-9]\d?)?)?$/.test(x),
    )
  )
    throw Error("Expected 1-6 snapshot targets like e3 or e3:media");
  return `async page => (${run})(page,${JSON.stringify({ action, refs: args, condition, timeout: Number(timeout) })},${inspect})`;
}

// Measure all sizes before changing any. This doubles fixed px text too,
// without multiplying inherited sizes or changing the viewport.
function textZoom(request) {
  const root = document.documentElement;
  const size = (el) => parseFloat(getComputedStyle(el).fontSize);
  if (request) window.__reviewZoom?.restore();
  if (request === 200) {
    const original = new Map();
    function reset() {
      for (const [el, [value, priority]] of original)
        el.style.setProperty("font-size", value, priority);
      original.clear();
    }
    const observer = new MutationObserver(refresh);
    const zoom = (window.__reviewZoom = {
      restore() {
        observer.disconnect();
        window.removeEventListener("resize", refresh);
        reset();
        delete window.__reviewZoom;
      },
    });
    function refresh() {
      observer.disconnect();
      reset();
      zoom.base = size(root);
      const sizes = [
        root,
        document.body,
        ...document.body.querySelectorAll("*"),
      ]
        .filter((el) => el instanceof HTMLElement)
        .map((el) => [el, size(el)]);
      for (const [el, px] of sizes) {
        if (!Number.isFinite(px)) continue;
        original.set(el, [
          el.style.fontSize,
          el.style.getPropertyPriority("font-size"),
        ]);
        el.style.setProperty("font-size", px * 2 + "px", "important");
      }
      observer.observe(root, {
        subtree: true,
        childList: true,
        attributes: true,
        attributeFilter: ["class"],
      });
    }
    refresh();
    window.addEventListener("resize", refresh);
  }
  const rootPx = size(root);
  const requestedPercent = window.__reviewZoom ? 200 : 100;
  const effectivePercent = Math.round(
    (100 * rootPx) / (window.__reviewZoom?.base ?? rootPx),
  );
  return {
    requestedPercent,
    effectivePercent,
    rootPx,
    width: innerWidth,
    height: innerHeight,
    pageScale: window.visualViewport?.scale ?? "unsupported",
    status: effectivePercent === requestedPercent ? "active" : "unsupported",
  };
}

async function run(page, options, inspect) {
  if (options.action === "observe-start") {
    if (page.reviewMotion) throw Error("Use observe-stop first");
    if (!page.reviewBound) {
      await page.exposeBinding("__reviewFrame", ({ frame }, data) => {
        if (frame && frame !== page.mainFrame()) return;
        const recording = page.reviewMotion;
        if (!recording || recording.reason || recording.id !== data.id) return;
        if (data.event) {
          if (recording.events.length < 256) recording.events.push(data.event);
          else recording.eventsTruncated = true;
          return;
        }
        if (recording.samples.length < 3602)
          recording.samples.push(data.sample);
        recording.reason = data.reason;
      });
      page.reviewBound = true;
    }
    options.id = Date.now();
    page.reviewMotion = { id: options.id, samples: [], events: [] };
  }
  if (["observe-summary", "observe-stop"].includes(options.action)) {
    const recording = page.reviewMotion;
    if (!recording) throw Error("No recording on this tab");
    const stop = options.action === "observe-stop";
    if (!recording.reason) {
      const present = await page
        .evaluate((stop) => window.__reviewMotion?.(stop), stop)
        .catch(() => false);
      if (!present)
        recording.reason = "document changed, last frame may be missing";
    }
    const { samples, events, eventsTruncated, reason } = recording;
    const extremes = {},
      gaps = [];
    for (const [i, s] of samples.entries()) {
      if (i && s.timestampMs - samples[i - 1].timestampMs > 34)
        gaps.push({
          at: s.timestampMs,
          gapMs: s.timestampMs - samples[i - 1].timestampMs,
        });
      for (const [ref, { x, y }] of Object.entries(s.targets)) {
        if (y === undefined) continue;
        const e = (extremes[ref] ??= { minY: y, maxY: y, minX: x, maxX: x });
        e.minY = Math.min(e.minY, y);
        e.maxY = Math.max(e.maxY, y);
        e.minX = Math.min(e.minX, x);
        e.maxX = Math.max(e.maxX, x);
      }
    }
    const appearance = samples.find(
      (s) => s.targets.preview?.state === "visible",
    );
    const last = samples.at(-1);
    const panel = last?.targets.preview;
    const settled =
      panel?.state === "visible" &&
      !panel.animating &&
      JSON.stringify(panel) ===
        JSON.stringify(samples.at(-2)?.targets.preview) &&
      last.timestampMs - samples.at(-2).timestampMs <= 34
        ? last
        : undefined;
    if (stop) delete page.reviewMotion;
    return {
      reason: reason || "recording",
      events,
      eventsTruncated,
      gaps,
      extremes,
      count: samples.length,
      baseline: samples[0],
      appearance,
      settled,
      final: samples.at(-1),
      samples: stop ? samples : undefined,
    };
  }
  const nodes = await Promise.all(
    options.refs.map((ref) =>
      ref === "preview"
        ? null
        : page
            .locator("aria-ref=" + ref.split(":")[0])
            .elementHandle({ timeout: 500 })
            .catch(() => null),
    ),
  );
  try {
    return await page.evaluate(inspect, { ...options, nodes });
  } catch (error) {
    if (options.action === "observe-start") delete page.reviewMotion;
    throw error;
  } finally {
    await Promise.all(nodes.map((node) => node?.dispose?.().catch(() => {})));
  }
}

function inspect({ nodes, refs, action, condition, timeout, id }) {
  if (action === "focus") {
    const el = document.activeElement;
    return {
      tag: el?.localName,
      type: el?.type,
      role: el?.getAttribute("role"),
      name:
        el?.getAttribute("aria-label") || el?.textContent?.trim().slice(0, 80),
    };
  }
  const targets = nodes.map((node, i) => {
    const [, media] = refs[i].split(":");
    return media && media !== "date" && node
      ? node.querySelectorAll("img,video,iframe,canvas,.scenario-backdrop")[
          Number(media.slice(5) || 1) - 1
        ]
      : node;
  });
  function bounds(node) {
    if (!node) return { state: "stale" };
    if (!node.isConnected) return { state: "detached" };
    const { x, y, width, height } = node.getBoundingClientRect();
    const style = getComputedStyle(node);
    const visible =
      width > 0 &&
      height > 0 &&
      style.visibility === "visible" &&
      style.display !== "none";
    return {
      state: visible ? "visible" : "hidden",
      x,
      y,
      width,
      height,
      opacity: Number(style.opacity || 1),
      fontSize: style.fontSize,
      focused: document.activeElement === node,
    };
  }
  function historyDate(node) {
    const times =
      location.pathname === "/history" &&
      node?.closest("article")?.querySelectorAll("time");
    const time = times?.length === 1 && times[0];
    const accessible = time && time.getAttribute("aria-label");
    const local = time && time.textContent.trim();
    if (
      !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?(?:Z|[+-]\d\d:\d\d)$/.test(
        accessible,
      ) ||
      !/^(Today|Yesterday|\d{1,2} [A-Z][a-z]{2}(?: \d{4})?) · \d\d:\d\d$/.test(
        local,
      )
    )
      return { state: "unavailable" };
    return { local, accessible };
  }
  let panel;
  function preview() {
    panel ??= document.querySelector(
      'dialog[open]:has(> button[aria-label="Close preview"])',
    );
    if (!panel) return { state: "waiting" };
    const rect = bounds(panel);
    if (rect.state !== "visible") return rect;
    return {
      ...rect,
      animating: panel
        .getAnimations?.()
        .some((a) => a.playState === "running" || a.pending),
      backdropFilter:
        getComputedStyle(panel, "::backdrop").backdropFilter || "unsupported",
    };
  }
  function sample() {
    return {
      timestampMs: performance.timeOrigin + performance.now(),
      scrollX,
      scrollY,
      viewport: { width: innerWidth, height: innerHeight },
      targets: Object.fromEntries(
        refs.map((ref, i) => [
          ref,
          ref === "preview"
            ? preview()
            : ref.endsWith(":date")
              ? historyDate(targets[i])
              : bounds(targets[i]),
        ]),
      ),
    };
  }
  if (action === "wait-for")
    return new Promise((resolve) => {
      let previous, last, frame;
      const timer = setTimeout(() => finish("timeout"), timeout);
      function finish(result) {
        clearTimeout(timer);
        cancelAnimationFrame(frame);
        resolve({ result, last });
      }
      function poll() {
        last = sample();
        const { state, x, y, width, height } = last.targets[refs[0]];
        if (["stale", "detached"].includes(state)) return finish(state);
        const key = JSON.stringify([x, y, width, height]);
        if (
          state === condition ||
          (condition === "stable" && state === "visible" && previous === key)
        )
          return finish(condition);
        previous = state === "visible" ? key : null;
        frame = requestAnimationFrame(poll);
      }
      poll();
    });
  if (action === "measure") return sample();
  if (action !== "observe-start") throw Error("Unknown observation action");
  const controller = new AbortController();
  const options = { capture: true, passive: true, signal: controller.signal };
  let frame,
    count = 0;
  const timer = setTimeout(() => finish("timeout"), 30000);
  function finish(reason) {
    controller.abort();
    clearTimeout(timer);
    cancelAnimationFrame(frame);
    delete window.__reviewMotion;
    return window.__reviewFrame({ id, reason, sample: sample() });
  }
  window.__reviewMotion = async (stop) => {
    if (stop) await finish("stopped");
    return true;
  };
  window.addEventListener(
    "pagehide",
    () => finish("document changed"),
    options,
  );
  for (const type of [
    "wheel",
    "pointermove",
    "touchmove",
    "keydown",
    "keyup",
    "pointerdown",
    "pointerup",
    "click",
    "touchstart",
    "touchend",
    "scroll",
  ]) {
    window.addEventListener(
      type,
      () =>
        window.__reviewFrame({
          id,
          event: {
            type,
            timestampMs: performance.timeOrigin + performance.now(),
          },
        }),
      options,
    );
  }
  function tick() {
    if (++count >= 3600) return finish("truncated");
    window.__reviewFrame({ id, sample: sample() });
    frame = requestAnimationFrame(tick);
  }
  const baseline = sample();
  frame = requestAnimationFrame(tick);
  return Promise.resolve(window.__reviewFrame({ id, sample: baseline })).then(
    () => baseline,
  );
}

// Keep diagnostics in the Playwright process, outside the document. Never
// serialize a message, request, URL, header, stack, DOM snapshot or body.
function diagnostics(page, action) {
  const [kind, operation] = action.split("-");
  const key = "review-" + kind;
  if (operation === "stop") {
    const capture = page[key];
    if (!capture) throw Error("No active " + kind + " on this tab");
    capture.finish("stopped");
    delete page[key];
    return capture.result;
  }
  if (page[key]) throw Error("Stop the previous " + kind + " first");
  const result = { startedMs: Date.now(), events: [] };
  const listeners = [];
  function listen(name, listener) {
    page.on(name, listener);
    listeners.push([name, listener]);
  }
  function add(type, requestId, status) {
    result.events.push({ timestampMs: Date.now(), type, requestId, status });
    if (result.events.length === 512) finish("truncated");
  }
  function finish(reason) {
    if (result.reason) return;
    clearTimeout(timer);
    for (const [name, fn] of listeners) page.off(name, fn);
    result.reason = reason;
    result.finishedMs = Date.now();
  }
  const timer = setTimeout(() => finish("timeout"), 30000);
  page[key] = { finish, result };
  listen("console", (msg) => {
    const type = msg.type();
    if (["error", "warning"].includes(type)) add(type);
  });
  listen("pageerror", () => add("pageerror"));
  if (kind === "trace") {
    const ids = new WeakMap();
    let next = 0;
    function identify(request) {
      if (!ids.has(request)) ids.set(request, ++next);
      return ids.get(request);
    }
    for (const name of ["framenavigated", "load"])
      listen(name, () => add(name));
    for (const name of ["request", "requestfailed", "requestfinished"])
      listen(name, (request) => add(name, identify(request)));
    listen("response", (response) =>
      add("response", identify(response.request()), response.status()),
    );
  }
  listen("close", () => finish("closed"));
  return result;
}
