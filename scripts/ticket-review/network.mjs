import { randomUUID } from "node:crypto";

export function networkProgram([action, ...args], origin, holdMayBeActive) {
  if (
    holdMayBeActive &&
    action === "click" &&
    args.length === 1 &&
    /^(?:f\d+)?e\d+$/.test(args[0])
  ) {
    return `async page => {
      await page.locator("aria-ref=" + ${JSON.stringify(args[0])}).click({noWaitAfter:true,timeout:5000});
      const state = page.context().reviewNetwork;
      if (state?.armed) await Promise.race([state.matched, new Promise(resolve => setTimeout(resolve,500))]);
      return {pending:state?.pending, armed:state?.armed};
    }`;
  }
  if (
    !["requests", "hold", "release", "fail", "network-reset"].includes(action)
  )
    return;
  if (
    action === "hold"
      ? args.length !== 1 || args[0] !== "start-scenario"
      : ["release", "fail"].includes(action)
        ? args.length !== 1
        : args.length
  )
    throw Error(
      "Use requests, hold start-scenario, release ID, fail ID or network-reset.",
    );
  const options = {
    origin,
    action,
    id: action === "hold" ? randomUUID() : args[0],
  };
  return `async page => (${network})(page.context(),${JSON.stringify(options)})`;
}

// Runs inside the Playwright CLI daemon. Keep only categorical metadata.
async function network(context, { origin, action, id }) {
  const endpoint = origin + "/api/sessions";
  const holdDurationMs = 120_000;
  if (!context.reviewNetwork) {
    const state = (context.reviewNetwork = { history: [], dropped: 0 });
    const entries = new WeakMap();
    function operation(request) {
      if (
        request.url() !== endpoint ||
        request.method() !== "POST" ||
        request.resourceType() !== "fetch" ||
        request.headers()["content-type"] !== "application/json"
      )
        return "support";
      try {
        const body = request.postDataJSON();
        if (typeof body.requestId !== "string") return "support";
        if (body.replaceSessionId !== undefined) return "replace-session";
        const target = body.target;
        if (
          target?.kind === "scenario" &&
          typeof target.scenarioId === "string"
        )
          return "start-scenario";
        if (target?.kind === "playlist") return "start-playlist";
        if (!target || target.kind === "demo") return "start-demo";
      } catch {
        // Never include parser errors or payload excerpts.
      }
      return "support";
    }
    context.on("request", (request) => {
      if (!request.url().startsWith(origin + "/")) return;
      const entry = {
        operation: operation(request),
        startedMs: Date.now(),
        outcome: "pending",
      };
      entries.set(request, entry);
      state.history.push(entry);
      if (state.history.length > 256) {
        state.history.shift();
        state.dropped++;
      }
    });
    context.on("response", (response) => {
      const entry = entries.get(response.request());
      if (entry) entry.status = response.status();
    });
    function finish(request, outcome) {
      const entry = entries.get(request);
      if (entry && entry.finishedMs === undefined)
        Object.assign(entry, { outcome, finishedMs: Date.now() });
    }
    context.on("requestfinished", (request) => finish(request, "completed"));
    context.on("requestfailed", (request) => finish(request, "failed"));
    state.clear = () => {
      clearTimeout(state.timer);
      state.pending = state.route = state.armed = state.expiresMs = null;
    };
    state.cancel = async (reason) => {
      if (!state.armed && !state.pending) return;
      const route = state.route;
      state.cancellation = {
        reason,
        id: state.pending,
        timestampMs: Date.now(),
      };
      if (route) finish(route.request(), "cancelled");
      state.clear();
      if (route) await route.abort("failed");
      await context.unroute(endpoint, state.intercept);
    };
    state.intercept = (route) => {
      const entry = entries.get(route.request());
      if (!state.armed || entry?.operation !== state.armed)
        return route.continue();
      state.pending = entry.id = state.nextId;
      state.armed = null;
      state.route = route;
      entry.heldMs = Date.now();
      // Removing the last route here would resume paused requests in Firefox.
      state.notify();
    };
  }
  const state = context.reviewNetwork;
  if (action === "hold") {
    if (state.pending || state.armed)
      return { error: "Resolve the existing hold first." };
    state.armed = "start-scenario";
    state.nextId = id;
    state.matched = new Promise((resolve) => (state.notify = resolve));
    state.cancellation = null;
    await context.route(endpoint, state.intercept);
    state.expiresMs = Date.now() + holdDurationMs;
    state.timer = setTimeout(
      () => state.cancel("expired").catch(() => {}),
      holdDurationMs,
    );
  }
  if (state.expiresMs && Date.now() >= state.expiresMs)
    await state.cancel("expired");
  if (action === "network-reset") await state.cancel("reset");
  if (action === "release" || action === "fail") {
    if (!state.pending || state.pending !== id)
      return { error: "Unknown or expired pending request." };
    const route = state.route;
    state.clear();
    if (action === "release") await route.continue();
    else await route.abort("failed");
    await context.unroute(endpoint, state.intercept);
  }
  const { history, dropped, armed, pending, cancellation, expiresMs } = state;
  return { history, dropped, armed, pending, cancellation, expiresMs };
}
