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
