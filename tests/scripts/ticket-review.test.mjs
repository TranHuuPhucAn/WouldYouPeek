import assert from "node:assert/strict";
import test from "node:test";
import {
  parseTicketPages,
  allowsRequest,
} from "../../scripts/ticket-review/scope.mjs";

const pages = ["/library", "/library/[scenarioId]"];
const routes = [
  { page: "/library/players", regex: "^/library/players/?$" },
  { page: "/library/[scenarioId]", regex: "^/library/([^/]+)/?$" },
];
const policy = {
  pages,
  routes,
  appOrigin: "http://localhost:3100",
  apiOrigin: "http://127.0.0.1:55321",
};
test("ticket pages admit their concrete routes and exclude unlisted pages, including static siblings", () => {
  assert.deepEqual(
    parseTicketPages("**Pages for testing:** /library, /library/[scenarioId]"),
    pages,
  );
  const request = (path, dest = "document") =>
    allowsRequest(policy, {
      url: path,
      method: "GET",
      headers: {
        host: "localhost:3100",
        "sec-fetch-dest": dest,
        referer: "http://localhost:3100/library",
      },
    });
  assert.ok(request("/library/example?q=one"));
  assert.ok(request("/_next/static/chunks/app.js", "script"));
  assert.ok(request("/api/library/scenarios", "empty"));
  assert.equal(request("/library/players"), false);
  assert.equal(request("/history", "empty"), false);
  assert.equal(request("/api/library/scenarios"), false);
  assert.throws(() => parseTicketPages("**Pages for testing:** /*"));
});

test("a Server Action may return a bundled redirect only for a page on the ticket", async () => {
  const { allowsActionRedirect } =
    await import("../../scripts/ticket-review/scope.mjs");
  assert.equal(
    allowsActionRedirect(policy, "/library", "/history;push"),
    false,
  );
  assert.equal(
    allowsActionRedirect(policy, "/library", "/library/a;replace"),
    true,
  );
});

test("a page with no-referrer can recheck its account without enabling account API navigation", () => {
  const policy = {
    pages: ["/auth/error"],
    routes,
    appOrigin: "http://localhost:3100",
    apiOrigin: "http://127.0.0.1:55321",
  };
  const headers = {
    host: "localhost:3100",
    "sec-fetch-site": "same-origin",
    "sec-fetch-dest": "empty",
  };
  const req = { url: "/api/account", method: "GET", headers };
  assert.equal(allowsRequest(policy, req), true);
  assert.equal(
    allowsRequest(policy, {
      ...req,
      headers: { ...headers, "sec-fetch-dest": "document" },
    }),
    false,
  );
});

async function startReview(t) {
  const { randomUUID } = await import("node:crypto");
  const { mkdirSync, writeFileSync, rmSync } = await import("node:fs");
  const { join } = await import("node:path");
  const { setTimeout: delay } = await import("node:timers/promises");
  const { runBrowserAction } =
    await import("../../scripts/playwright-ticket.mjs");
  const { ticketReview } =
    await import("../../scripts/ticket-review/session.mjs");
  const runId = randomUUID();
  const target = {
    sourceRoot: process.cwd(),
    runId,
    workspace: join(process.cwd(), ".wyp-test-work", runId),
  };
  mkdirSync(join(target.workspace, ".next"), { recursive: true });
  t.after(() => rmSync(target.workspace, { recursive: true, force: true }));
  const ticket = join(target.workspace, "ticket.md");
  writeFileSync(ticket, "**Pages for testing:** /library");
  writeFileSync(
    join(target.workspace, ".next/routes-manifest.json"),
    '{"staticRoutes":[],"dynamicRoutes":[]}',
  );
  const controller = new AbortController();
  const events = [];
  const page = {
    async evaluate() {
      return [];
    },
    mouse: {
      wheel: (x, y) => events.push(["wheel", x, y]),
      down: ({ button }) => events.push(["down", button]),
      up: ({ button }) => events.push(["up", button]),
    },
    keyboard: {
      down: (key) => events.push(["down", key]),
      up: (key) => events.push(["up", key]),
    },
    touchscreen: {
      tap() {
        throw new Error("hasTouch disabled");
      },
    },
  };
  const review = ticketReview(ticket)(
    target,
    {
      SUPABASE_TEST_APP_URL: policy.appOrigin,
      SUPABASE_TEST_URL: policy.apiOrigin,
    },
    {
      signal: controller.signal,
      async run(command, args, { signal }) {
        assert.equal(command, "docker");
        if (args[0] === "create")
          return args.includes("none") ? "browser" : "gateway";
        if (args[0] === "exec") {
          assert.deepEqual(args.slice(1, 3), ["browser", "playwright-cli"]);
          if (args[4] === "run-code") {
            const { runInNewContext } = await import("node:vm");
            const result = await runInNewContext(args[5], { setTimeout })(page);
            signal?.throwIfAborted();
            return JSON.stringify(result);
          }
          return JSON.stringify(args.slice(3));
        }
        return "";
      },
    },
  );
  // Surface startup errors as well as commands reaching a ready runner.
  t.after(async () => {
    controller.abort();
    await Promise.allSettled([review]);
  });
  const action = (...args) => runBrowserAction(runId, args);
  async function firstSnapshot() {
    for (;;) {
      try {
        return await action("snapshot");
      } catch (error) {
        if (!error.message.includes("Review is not active")) throw error;
        await delay(10, undefined, { signal: controller.signal });
      }
    }
  }
  assert.deepEqual(JSON.parse(await Promise.race([review, firstSnapshot()])), [
    "--raw",
    "snapshot",
  ]);
  return { action, review, controller, events, page };
}
test(
  "separate reviewer commands share the scoped browser and expire on done",
  { timeout: 10000 },
  async (t) => {
    const { action, review, events } = await startReview(t);
    assert.deepEqual(JSON.parse(await action("fill", "e3", "My playlist")), [
      "--raw",
      "fill",
      "e3",
      "My playlist",
    ]);
    await assert.rejects(action("open"), /listed Playwright CLI action/);
    assert.deepEqual(JSON.parse(await action("click", "e4")), [
      "--raw",
      "click",
      "e4",
    ]);
    await action("mousedown");
    await action("done");
    await review;
    assert.deepEqual(events.at(-1), ["up", "left"]);
    await assert.rejects(action("snapshot"), /Review is not active/);
  },
);

test("invalid sequences dispatch no prefix", async (t) => {
  const { action, events } = await startReview(t);
  for (const tail of [
    ["sequence", []],
    ["if", true],
    ["fixture", "apply"],
    ["wait", 2001],
    ["mousemove", 0, -1],
    ["mousewheel", null, ["-5"]],
    ["keydown", "NoSuchKey"],
    ["run-code", "page => 1"],
  ]) {
    await assert.rejects(
      action("sequence", JSON.stringify([["mousedown"], tail])),
      /Invalid sequence/,
    );
  }
  for (const steps of [
    Array(33).fill(["mousedown"]),
    Array(3).fill(["wait", 2000]),
  ]) {
    await assert.rejects(
      action("sequence", JSON.stringify(steps)),
      /Invalid sequence/,
    );
  }
  assert.deepEqual(events, []);
});
test("failed sequences report timing, skip subsequent inputs and release holds", async (t) => {
  const { action, events } = await startReview(t);
  await action("keydown", "Shift");
  const result = JSON.parse(
    await action(
      "sequence",
      JSON.stringify([
        ["mousedown"],
        ["wait", 10],
        ["mousewheel", 0, -5],
        ["tap", 10, 20],
        ["mousewheel", 0, 100],
      ]),
    ),
  );
  assert.equal(result.steps.length, 4);
  assert.equal(result.steps[2].requestedMs, 10);
  assert.ok(result.steps[2].elapsedMs >= 8);
  assert.ok(result.steps[2].timestampMs >= result.steps[0].timestampMs);
  assert.match(result.steps[3].error, /unsupported/i);
  assert.deepEqual(events, [
    ["down", "Shift"],
    ["down", "left"],
    ["wheel", 0, -5],
    ["up", "left"],
    ["up", "Shift"],
  ]);
});
test("interrupting a review releases held inputs and expires the attempt", async (t) => {
  const { action, events, controller, review } = await startReview(t);
  await action("keydown", "Shift");
  controller.abort();
  await assert.rejects(review, { name: "AbortError" });
  assert.deepEqual(events, [
    ["down", "Shift"],
    ["up", "Shift"],
  ]);
  await assert.rejects(action("snapshot"), /Review is not active/);
});

test("interruption during dispatch releases the newly held key", async (t) => {
  const { action, controller, events, review, page } = await startReview(t);
  page.keyboard.down = (key) => {
    events.push(["down", key]);
    controller.abort();
  };
  await Promise.all([
    assert.rejects(action("sequence", '[["keydown","Shift"],["wait",10]]')),
    assert.rejects(review, { name: "AbortError" }),
  ]);
  assert.deepEqual(events, [
    ["down", "Shift"],
    ["up", "Shift"],
  ]);
});

test("simulated swipes deliver a touch path without a Touch constructor", async (t) => {
  const { action, page } = await startReview(t);
  const { runInNewContext } = await import("node:vm");
  const target = new EventTarget();
  const path = [];
  for (const name of ["touchstart", "touchmove", "touchend"])
    target.addEventListener(name, (e) =>
      path.push([name, e.changedTouches[0].clientY, e.touches.length]),
    );
  const navigator = { maxTouchPoints: 1 };
  page.evaluate = async (fn, args) =>
    runInNewContext("(" + fn + ")", {
      navigator,
      window: {},
      Event,
      document: { elementFromPoint: () => target },
    })(args);
  const swipe = async () =>
    JSON.parse(await action("swipe", "20", "40", "20", "120")).steps[0];
  assert.equal((await swipe()).error, undefined);
  assert.deepEqual(path[0], ["touchstart", 40, 1]);
  assert.deepEqual(path.at(-2), ["touchmove", 120, 1]);
  assert.deepEqual(path.at(-1), ["touchend", 120, 0]);
  navigator.maxTouchPoints = 0;
  assert.match((await swipe()).error, /unsupported/);
});
