import { createServer } from "node:http";
import { once } from "node:events";
import { randomUUID } from "node:crypto";
import { join, relative } from "node:path";
import { setTimeout as delay } from "node:timers/promises";

const pages = new Map([
  ["library-initial", "/library"],
  ["library-playlists-initial", "/library/playlists"],
  ["creator-initial", "/creator"],
  ["creator-playlists-initial", "/creator/playlists"],
  ["preferences-initial", "/account"],
]);

// A single scoped goto carries an opaque nonce. The app calls back only
// after auth, at the data read, leaving the page free to stream its shell.
export function initialReads(workspace, run, localArguments) {
  let active, last;
  function finish(outcome) {
    const rule = active;
    if (!rule) return;
    active = undefined;
    clearTimeout(rule.timer);
    rule.server.close();
    rule.response?.writeHead(outcome === "released" ? 204 : 503).end();
    last = { operation: rule.operation, matched: !!rule.response, outcome };
    return JSON.stringify(last);
  }
  function status() {
    if (!active) return JSON.stringify(last);
    return JSON.stringify({
      armed: active.response ? null : active.operation,
      pending: active.response ? active.id : null,
      operation: active.operation,
      expiresMs: active.expiresMs,
    });
  }
  async function handle(args, busy) {
    const [action, value] = args;
    if (action === "hold" && pages.has(value) && args.length === 2) {
      if (active || busy) throw Error("Resolve the existing hold first.");
      const nonce = randomUUID();
      const server = createServer((req, res) => {
        if (
          active?.server !== server ||
          active.response ||
          req.method !== "GET" ||
          req.url !== "/" + value + "/" + nonce
        )
          return res.writeHead(404).end();
        active.response = res;
        res.once("close", () => {
          if (active?.response === res) finish("cancelled");
        });
        active.notify?.();
      });
      server.keepAliveTimeout = 1;
      server.listen(relative(process.cwd(), join(workspace, "reads.sock")));
      await once(server, "listening");
      active = {
        operation: value,
        server,
        nonce,
        id: randomUUID(),
        expiresMs: Date.now() + 120000,
        timer: setTimeout(() => finish("expired"), 120000),
      };
      return status();
    }
    if (!active) {
      if (action === "requests" && last && !busy) {
        const result = status();
        last = undefined;
        return result;
      }
      if (action === "hold") last = undefined;
      return;
    }
    if (action === "requests" && args.length === 1) return status();
    if (action === "network-reset" && args.length === 1) return finish("reset");
    if (action === "release" || action === "fail") {
      if (!active.response || value !== active.id || args.length !== 2)
        throw Error("Unknown or expired pending request.");
      return finish(action === "release" ? "released" : "failed");
    }
    if (
      action === "hold" ||
      action === "sign-in" ||
      action === "text-zoom" ||
      (action === "fixture" && value === "sign-in") ||
      action.startsWith("tab-")
    )
      throw Error("Resolve the hold or use network-reset first.");
    if (action !== "goto" || active.response || args.length !== 2) return;
    const url = localArguments(args)[1];
    if (new URL(url).pathname !== pages.get(active.operation)) return;
    const matched = new Promise((resolve) => {
      active.notify = resolve;
    });
    await run(`async page => {
      const url = ${JSON.stringify(url)};
      await page.route(url, route => {
        const request = route.request();
        if (request.resourceType() !== "document") return route.continue();
        return route.continue({ headers: {...request.headers(), "x-review-read": ${JSON.stringify(active.nonce)}} });
      }, { times: 1 });
      page.goto(url, {timeout: 0}).catch(() => {});
      return true;
    }`);
    await Promise.race([matched, delay(1000)]);
    return status();
  }
  return { handle, close: () => finish("cancelled") };
}
