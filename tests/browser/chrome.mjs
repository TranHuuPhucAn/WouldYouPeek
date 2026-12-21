import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";

export const findButtons = String.raw`
window.findButton = (label) => [...document.querySelectorAll("button")].find(
  (button) => button.textContent.replace(/[↺→]/g, "").trim() === label
);
`;

// A fresh start uses the real client command and a single fixture session.
export const startSessionFixture = `
if (location.pathname === "/playback-verification" && new URLSearchParams(location.search).has("fresh")) {
  const originalFetch = window.fetch;
  window.startRequests = 0;
  window.fetch = (input, init) => {
    if (String(input).startsWith("/api/library/scenarios/")) {
      const { publication } = JSON.parse(document.querySelector("#verification-data").textContent);
      return Promise.resolve(Response.json(publication));
    }
    if (input === "/api/sessions" && init?.method === "POST") {
      window.startRequests++;
      const { session } = JSON.parse(document.querySelector("#verification-data").textContent);
      return Promise.resolve(Response.json({ session, created: true, replayed: false }));
    }
    return originalFetch(input, init);
  };
}
`;

export function launchChrome(workspace, { env, signal, offline }) {
  const executable =
    process.env.WYP_CHROME_PATH ||
    (process.platform === "darwin"
      ? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
      : "google-chrome");
  if (executable.includes("/") && !existsSync(executable))
    throw new Error(
      "Chrome was not found. Set WYP_CHROME_PATH to the Chrome executable.",
    );
  const child = spawn(
    executable,
    [
      "--headless",
      "--remote-debugging-pipe",
      "--no-first-run",
      "--disable-background-networking",
      "--disable-component-update",
      "--log-level=3",
      "--user-data-dir=" + join(workspace, "chrome"),
      ...(offline
        ? ["--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1"]
        : []),
    ],
    { env, stdio: ["ignore", "ignore", "inherit", "pipe", "pipe"] },
  );

  let id = 0;
  let sessionId;
  let buffer = "";
  let failure;
  const pending = new Map();
  const [commands, responses] = child.stdio.slice(3);

  function disconnect(error) {
    failure ??= error;
    for (const request of pending.values()) request.finish(error);
  }

  const closed = new Promise((resolve) => {
    child.once("error", (error) =>
      disconnect(
        new Error("Chrome failed to launch. Set WYP_CHROME_PATH if needed.", {
          cause: error,
        }),
      ),
    );
    child.once("close", (code, exitSignal) => {
      disconnect(new Error("Chrome closed (" + (exitSignal ?? code) + ")."));
      resolve();
    });
  });
  commands.on("error", disconnect);
  responses.on("error", disconnect);
  const abort = () => disconnect(signal.reason);
  signal.addEventListener("abort", abort, { once: true });

  responses.setEncoding("utf8");
  responses.on("data", (chunk) => {
    buffer += chunk;
    let end;
    while ((end = buffer.indexOf("\0")) !== -1) {
      const message = JSON.parse(buffer.slice(0, end));
      buffer = buffer.slice(end + 1);
      const request = pending.get(message.id);
      if (request) {
        const error =
          message.error &&
          new Error(request.method + ": " + message.error.message);
        request.finish(error, message.result);
      }
    }
  });

  function send(method, params = {}) {
    if (failure) return Promise.reject(failure);
    const requestId = ++id;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(
        () => finish(new Error("Chrome timed out on " + method)),
        5000,
      );
      function finish(error, result) {
        clearTimeout(timer);
        pending.delete(requestId);
        if (error) reject(error);
        else resolve(result);
      }
      pending.set(requestId, { method, finish });
      commands.write(
        JSON.stringify({ id: requestId, method, params, sessionId }) + "\0",
      );
    });
  }

  async function evaluate(expression) {
    const result = await send("Runtime.evaluate", {
      expression,
      returnByValue: true,
    });
    if (result.exceptionDetails) throw new Error(result.result.description);
    return result.result.value;
  }

  async function until(expression, label, timeout = 8000) {
    const deadline = Date.now() + timeout;
    do {
      signal.throwIfAborted();
      if (failure) throw failure;
      try {
        if (await evaluate(expression)) return;
      } catch (error) {
        if (failure) throw failure;
        if (!/context|Cannot read properties of null/.test(error.message))
          throw error;
      }
      await delay(75, undefined, { signal });
    } while (Date.now() < deadline);
    const page = await evaluate("document.body?.innerText.slice(0, 1600)");
    throw new Error(label + " timed out. Page text: " + page);
  }

  async function navigate(url) {
    const { errorText } = await send("Page.navigate", { url });
    if (errorText) throw new Error("Chrome navigation failed: " + errorText);
    await until(
      `location.href === ${JSON.stringify(url)} && !!document.querySelector("#verification-data")`,
      "Playback fixture navigation",
    );
  }

  async function click(label) {
    const position = await evaluate(`(() => {
      const button = findButton(${JSON.stringify(label)});
      button.scrollIntoView({ behavior: "instant", block: "center" });
      const rect = button.getBoundingClientRect();
      return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
    })()`);
    for (const type of ["mousePressed", "mouseReleased"])
      await send("Input.dispatchMouseEvent", {
        ...position,
        type,
        button: "left",
        clickCount: 1,
      });
  }

  async function key(key, windowsVirtualKeyCode) {
    for (const type of ["keyDown", "keyUp"]) {
      const event = { type, key, windowsVirtualKeyCode };
      if (key === "Enter" && type === "keyDown")
        Object.assign(event, {
          code: "Enter",
          text: "\r",
          unmodifiedText: "\r",
        });
      await send("Input.dispatchKeyEvent", event);
    }
  }

  async function open() {
    const { targetId } = await send("Target.createTarget", {
      url: "about:blank",
    });
    ({ sessionId } = await send("Target.attachToTarget", {
      targetId,
      flatten: true,
    }));
    await send("Page.enable");
    await send("Page.bringToFront");
    return { send, evaluate, until, navigate, click, key };
  }

  async function stop() {
    signal.removeEventListener("abort", abort);
    child.kill("SIGTERM");
    const force = setTimeout(() => child.kill("SIGKILL"), 3000);
    try {
      await closed;
    } finally {
      clearTimeout(force);
    }
  }

  return { open, stop };
}
