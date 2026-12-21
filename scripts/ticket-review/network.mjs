import { randomUUID } from "node:crypto";
import { writeOperation, writes } from "./writes.mjs";
import { listRule, matchesList } from "./reads.mjs";

export function networkProgram([action, ...args], origin, holdMayBeActive, actionIds = {}) {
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
    !["requests", "hold", "release", "fail", "lose-reply", "network-reset"].includes(action)
  )
    return;
  const list = action === "hold" && listRule(args, origin);
  if (
    action === "hold"
      ? !list &&
        (args.length !== 1 ||
          !["start-scenario", "start-playlist", "scenario-row", "playlist-row", ...writes].includes(args[0]))
      : ["release", "fail", "lose-reply"].includes(action)
        ? args.length !== 1
        : args.length
  )
    throw Error(
      "Use requests, hold start-scenario, hold start-playlist, hold scenario-row, hold playlist-row, hold " + writes.join(", hold ") + ", a documented read hold, release ID, fail ID, lose-reply ID or network-reset.",
    );
  const options = {
    actionIds,
    list,
    origin,
    action,
    hold: action === "hold" ? args[0] : undefined,
    id: action === "hold" ? randomUUID() : args[0],
  };
  return `async page => (${network})(page.context(),${JSON.stringify(options)},${matchesList},${writeOperation})`;
}

// Runs inside the Playwright CLI daemon. Keep only categorical metadata.
async function network(
  context,
  { origin, action, hold, id, list, actionIds },
  matchesList,
  classifyWrite,
) {
  const endpoint = origin + "/api/sessions";
  const rowEndpoint = origin + "/api/library/scenarios?";
  const playlistEndpoint = origin + "/api/library/playlists?";
  const holdDurationMs = 120_000;
  if (!context.reviewNetwork) {
    const state = (context.reviewNetwork = { history: [], dropped: 0 });
    const entries = new WeakMap();
    function operation(request) {
      const write = classifyWrite(request, origin, actionIds);
      if (write) return write;
      if (state.armed && matchesList(request, state.list)) return state.armed;
      if (
        request.method() === "GET" &&
        request.resourceType() === "fetch" &&
        request.url().startsWith(playlistEndpoint) &&
        /^query=(?:[A-Za-z0-9*._+-]|%[0-9a-fA-F]{2})+(?:&cursor=[A-Za-z0-9_-]{1,2048})?$/.test(
          request.url().slice(playlistEndpoint.length),
        )
      )
        return "playlist-row";
      if (
        request.method() === "GET" &&
        request.resourceType() === "fetch" &&
        request.url().startsWith(rowEndpoint)
      ) {
        const fields = request.url().slice(rowEndpoint.length).split("&");
        if (
          fields.length === 2 &&
          fields.some((field) =>
            /^cursor=[A-Za-z0-9_-]{1,1024}$/.test(field),
          ) &&
          fields.some((field) =>
            /^playerId=[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(
              field,
            ),
          )
        )
          return "scenario-row";
      }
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
    const results = new WeakMap();
    context.on("response", (response) => {
      const request = response.request();
      const entry = entries.get(request);
      if (!entry) return;
      entry.status = response.status();
      if (entry.status === 200 && Object.values(actionIds).includes(entry.operation))
        results.set(request, response);
    });
    // Read only the Flight action result, never infer success from other
    // rendered components. Unfamiliar encodings are inconclusive.
    async function formOutcome(response, operation) {
      try {
        const lines = (await response.text()).split("\n");
        const row = id => lines.find(line => line.startsWith(id + ":"))?.slice(id.length + 1);
        const id = /^\$@([0-9a-f]+)$/.exec(JSON.parse(row("0")).a)?.[1];
        if (!id) return "unconfirmed";
        const value = JSON.parse(row(id));
        if (operation === "restore-warnings") {
          if (value === null) return "completed";
          if (typeof value === "string") return "server-rejected";
        }
        if (value?.status === "error") return "server-rejected";
        if (value?.status === "success") return "completed";
      } catch {
        // Do not expose response text or parsing errors.
      }
      return "unconfirmed";
    }
    function finish(request, outcome) {
      const entry = entries.get(request);
      if (entry && entry.finishedMs === undefined)
        Object.assign(entry, { outcome, finishedMs: Date.now() });
    }
    context.on("requestfinished", async (request) => {
      const entry = entries.get(request);
      const response = results.get(request);
      finish(request, response
        ? await formOutcome(response, entry.operation)
        : entry?.status >= 400 ? "server-rejected" : "completed");
    });
    context.on("requestfailed", (request) => finish(request, "failed"));
    state.loseReply = async (route) => {
      const request = route.request();
      const response = await route.fetch({ maxRedirects: 0, maxRetries: 0 })
        .catch(() => null);
      if (!response) {
        finish(request, "forward-failed");
        return route.abort("failed");
      }
      try {
        const status = entries.get(request).status = response.status();
        if (status < 200 || status >= 300) {
          finish(request, "server-rejected");
          await route.fulfill({ response });
        } else {
          finish(request, "lost-reply");
          await route.abort("failed");
        }
      } finally {
        await response.dispose();
      }
    };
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
      await context.unroute(state.matcher, state.intercept);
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
    state.armed = hold;
    state.list = list;
    state.matcher = list
      ? list.endpoint + "*"
      : {
          "scenario-row": rowEndpoint + "*",
          "playlist-row": playlistEndpoint + "*",
          "start-scenario": endpoint,
          "start-playlist": endpoint,
        }[hold] ?? ((url) => url.origin === origin);
    state.nextId = id;
    state.matched = new Promise((resolve) => (state.notify = resolve));
    state.cancellation = null;
    await context.route(state.matcher, state.intercept);
    state.expiresMs = Date.now() + holdDurationMs;
    state.timer = setTimeout(
      () => state.cancel("expired").catch(() => {}),
      holdDurationMs,
    );
  }
  if (state.expiresMs && Date.now() >= state.expiresMs)
    await state.cancel("expired");
  if (action === "network-reset") await state.cancel("reset");
  if (["release", "fail", "lose-reply"].includes(action)) {
    if (!state.pending || state.pending !== id)
      return { error: "Unknown or expired pending request." };
    const route = state.route;
    if (action === "lose-reply" &&
        !/^(create|save)-(playlist|scenario)$/.test(classifyWrite(route.request(), origin, actionIds)))
      return { error: "Only pending draft creates and saves support lose-reply." };
    state.clear();
    try {
      if (action === "release") await route.continue();
      else if (action === "lose-reply") await state.loseReply(route);
      else await route.abort("failed");
    } finally {
      await context.unroute(state.matcher, state.intercept);
    }
  }
  const { history, dropped, armed, pending, cancellation, expiresMs } = state;
  return { history, dropped, armed, pending, cancellation, expiresMs };
}
