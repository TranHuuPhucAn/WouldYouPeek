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
test("ticket pages admit their concrete routes and exclude unlisted pages, including static siblings", () => {
  assert.deepEqual(
    parseTicketPages("**Pages for testing:** /library, /library/[scenarioId]"),
    pages,
  );
  const request = (path, dest = "document") =>
    allowsRequest(pages, routes, {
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
