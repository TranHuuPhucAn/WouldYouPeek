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
  const actions = {
    wait: ["wait", (ms) => new Promise((resolve) => setTimeout(resolve, ms))],
    mousemove: ["mouse", (x, y) => page.mouse.move(x, y)],
    mousewheel: ["mouse", (dx, dy) => page.mouse.wheel(dx, dy)],
    mousedown: ["mouse", mouseDown],
    mouseup: ["mouse", (button) => release(["mouseup", button])],
    keydown: [
      "keyboard",
      (key) => {
        hold("keyup", key);
        return page.keyboard.down(key);
      },
    ],
    keyup: ["keyboard", (key) => release(["keyup", key])],
    press: ["keyboard", (key) => page.keyboard.press(key)],
    drag: [
      "mouse",
      async (x, y, endX, endY) => {
        await page.mouse.move(x, y);
        await mouseDown("left");
        await page.mouse.move(endX, endY, { steps: 8 });
        await release(["mouseup", "left"]);
      },
    ],
    tap: [
      "emulated-touch",
      async (x, y) => {
        try {
          await page.touchscreen.tap(x, y);
        } catch (error) {
          throw new Error("Touch tap unsupported or failed: " + error.message);
        }
      },
    ],
    swipe: ["simulated-dom-touch", swipe],
  };
  function mouseDown(button) {
    hold("mouseup", button);
    return page.mouse.down({ button });
  }
  function swipe(x, y, endX, endY) {
    return page.evaluate(
      ([x, y, endX, endY]) => {
        const target = document.elementFromPoint(x, y);
        if (
          !target ||
          target.localName === "iframe" ||
          typeof Event !== "function"
        )
          throw new Error("Simulated swipe unsupported at this point");
        function send(type, fraction) {
          // Hardware touch counts don't describe simulated DOM event support.
          // Deliver only the DOM listener contract, never a native scroll.
          const touch = {
            identifier: 1,
            target,
            clientX: x + (endX - x) * fraction,
            clientY: y + (endY - y) * fraction,
          };
          const active = type === "touchend" ? [] : [touch];
          target.dispatchEvent(
            Object.assign(
              new Event(type, { bubbles: true, cancelable: true }),
              {
                touches: active,
                targetTouches: active,
                changedTouches: [touch],
              },
            ),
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
  const cleanupErrors = [];
  for (const step of steps) {
    const timestampMs = Date.now();
    const [name, ...args] = step;
    const [mode, perform] = actions[name];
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
      await perform(...args);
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
