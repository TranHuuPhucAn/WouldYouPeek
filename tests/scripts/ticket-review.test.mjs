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

test(
  "separate reviewer commands share the scoped browser and expire on done",
  { timeout: 10000 },
  async (t) => {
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
    const review = ticketReview(ticket)(
      target,
      {
        SUPABASE_TEST_APP_URL: policy.appOrigin,
        SUPABASE_TEST_URL: policy.apiOrigin,
      },
      {
        signal: controller.signal,
        async run(command, args) {
          assert.equal(command, "docker");
          if (args[0] === "create")
            return args.includes("none") ? "browser" : "gateway";
          if (args[0] === "exec") {
            assert.deepEqual(args.slice(1, 3), ["browser", "playwright-cli"]);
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
    assert.deepEqual(
      JSON.parse(await Promise.race([review, firstSnapshot()])),
      ["--raw", "snapshot"],
    );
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
    await action("done");
    await review;
    await assert.rejects(action("snapshot"), /Review is not active/);
  },
);
