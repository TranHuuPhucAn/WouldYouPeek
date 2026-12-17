const coordinate = (value) =>
  Number.isInteger(value) && value >= 0 && value <= 32767;
const delta = (value) => Number.isInteger(value) && Math.abs(value) <= 32767;
const key = (value) =>
  typeof value === "string" &&
  /^(?:[a-zA-Z0-9]|Shift|Control|Alt|Meta|Tab|Enter|Space|Escape|Backspace|Delete|Home|End|PageUp|PageDown|Arrow(?:Up|Down|Right|Left))$/.test(
    value,
  );
const button = (value) => ["left", "right", "middle"].includes(value);
const point = [coordinate, coordinate];
const inputs = new Map([
  ["mousemove", point],
  ["mousedown", [button]],
  ["mouseup", [button]],
  ["drag", [...point, ...point]],
  ["mousewheel", [delta, delta]],
  ["keydown", [key]],
  ["keyup", [key]],
  ["press", [key]],
  ["tap", point],
  ["swipe", [...point, ...point]],
  ["wait", [(value) => coordinate(value) && value <= 2000]],
]);

export function parseInputs(args) {
  const [name, ...values] = args;
  const sequence = name === "sequence";
  // Preserve Playwright's full shortcut syntax outside sequences.
  if (!sequence && (!inputs.has(name) || name === "press")) return;
  const invalid = () => {
    throw new Error(
      "Invalid sequence or input. Check actions, arguments and timing limits.",
    );
  };
  let steps;
  if (sequence) {
    if (values.length !== 1) invalid();
    try {
      steps = JSON.parse(values[0]);
    } catch {
      invalid();
    }
  } else {
    steps = [
      [
        name,
        ...values.map((value) =>
          /^-?\d+$/.test(value) && !name.startsWith("key")
            ? Number(value)
            : value,
        ),
      ],
    ];
  }
  if (!Array.isArray(steps) || !steps.length || steps.length > 32) invalid();
  let duration = 0;
  for (const step of steps) {
    if (!Array.isArray(step)) invalid();
    const checks = inputs.get(step[0]);
    if ((step[0] === "mousedown" || step[0] === "mouseup") && step.length === 1)
      step.push("left");
    if (
      !checks ||
      checks.length !== step.length - 1 ||
      checks.some((check, i) => !check(step[i + 1]))
    )
      invalid();
    if (step[0] === "wait") duration += step[1];
    if (duration > 5000) invalid();
  }
  return steps;
}

// This function runs once per command in Playwright's active page session.
// Keep it self-contained. Only validated data crosses into the fixed program.
async function dispatch(page, steps, held) {
  const capture = steps.length > 1;
  if (capture)
    await page.evaluate(() => {
      const events = [];
      const controller = new AbortController();
      const stop = () => controller.abort();
      window.__reviewInputEvents = () => {
        stop();
        delete window.__reviewInputEvents;
        return events;
      };
      for (const type of [
        "pointermove",
        "pointerdown",
        "pointerup",
        "wheel",
        "keydown",
        "keyup",
        "touchstart",
        "touchmove",
        "touchend",
      ]) {
        window.addEventListener(
          type,
          (event) => {
            events.push({
              type,
              timestampMs: performance.timeOrigin + performance.now(),
            });
            if (events.length === 256) stop();
          },
          { capture: true, passive: true, signal: controller.signal },
        );
      }
      setTimeout(stop, 11000);
    });
  const started = Date.now();
  const results = [];
  let requestedMs = 0;
  async function release([kind, value]) {
    if (kind === "keyup") await page.keyboard.up(value);
    else await page.mouse.up({ button: value });
    const index = held.findIndex(
      ([type, key]) => type === kind && key === value,
    );
    if (index !== -1) held.splice(index, 1);
  }
  function hold(kind, value) {
    if (!held.some(([type, key]) => type === kind && key === value))
      held.push([kind, value]);
  }
  async function perform([name, x, y, endX, endY]) {
    switch (name) {
      case "wait":
        return new Promise((resolve) => setTimeout(resolve, x));
      case "mousemove":
        return page.mouse.move(x, y);
      case "mousewheel":
        return page.mouse.wheel(x, y);
      case "mousedown":
        hold("mouseup", x);
        return page.mouse.down({ button: x });
      case "keydown":
        hold("keyup", x);
        return page.keyboard.down(x);
      case "mouseup":
      case "keyup":
        return release([name, x]);
      case "press":
        return page.keyboard.press(x);
      case "drag":
        await page.mouse.move(x, y);
        await perform(["mousedown", "left"]);
        await page.mouse.move(endX, endY, { steps: 8 });
        return release(["mouseup", "left"]);
      case "tap":
        try {
          await page.touchscreen.tap(x, y);
        } catch (error) {
          throw new Error("Touch tap unsupported or failed: " + error.message);
        }
        break;
      case "swipe":
        return page.evaluate(
          ([x, y, endX, endY]) => {
            const target = document.elementFromPoint(x, y);
            if (
              !target ||
              !navigator.maxTouchPoints ||
              !window.Touch ||
              !window.TouchEvent
            )
              throw new Error("Simulated swipe unsupported at this point");
            function send(type, fraction) {
              const touch = new Touch({
                identifier: 1,
                target,
                clientX: x + (endX - x) * fraction,
                clientY: y + (endY - y) * fraction,
              });
              const active = type === "touchend" ? [] : [touch];
              target.dispatchEvent(
                new TouchEvent(type, {
                  bubbles: true,
                  cancelable: true,
                  touches: active,
                  targetTouches: active,
                  changedTouches: [touch],
                }),
              );
            }
            send("touchstart", 0);
            try {
              for (let i = 1; i <= 8; i++) send("touchmove", i / 8);
            } finally {
              send("touchend", 1);
            }
          },
          [x, y, endX, endY],
        );
    }
  }
  const cleanupErrors = [];
  for (const step of steps) {
    const timestampMs = Date.now();
    const name = step[0];
    const mode =
      name === "tap"
        ? "emulated-touch"
        : name === "swipe"
          ? "simulated-dom-touch"
          : name === "wait"
            ? "wait"
            : name.startsWith("key") || name === "press"
              ? "keyboard"
              : "mouse";
    const result = {
      step,
      mode,
      requestedMs,
      timestampMs,
      elapsedMs: timestampMs - started,
    };
    results.push(result);
    try {
      if (result.elapsedMs >= 10000)
        throw new Error("Sequence deadline exceeded");
      await perform(step);
      result.completedMs = Date.now() - started;
      if (name === "wait") requestedMs += step[1];
    } catch (error) {
      result.error = error.message;
      for (const input of held.slice().reverse()) {
        try {
          await release(input);
        } catch (e) {
          cleanupErrors.push(e.message);
        }
      }
      break;
    }
  }
  const events = capture
    ? await page
        .evaluate(() => window.__reviewInputEvents?.() ?? null)
        .catch(() => null)
    : undefined;
  return { steps: results, held, cleanupErrors, events };
}

export function inputProgram(steps, held) {
  return `async page => (${dispatch})(page,${JSON.stringify(steps)},${JSON.stringify(held)})`;
}
