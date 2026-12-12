import { once } from "node:events";
import { createServer } from "node:http";
import { join, relative } from "node:path";
import { UUID } from "../local-target.mjs";

export function reviewSocket(runId, checkout = process.cwd()) {
  if (!UUID.test(runId))
    throw new Error("Expected the review attempt ID printed by the runner.");
  if (process.platform === "win32") return `\\\\.\\pipe\\wyp-review-${runId}`;
  // A relative socket name fits Unix path limits even in deeply nested checkouts.
  return relative(
    process.cwd(),
    join(checkout, ".wyp-test-work", runId, "review.sock"),
  );
}

export async function serveBrowserActions(target, signal, execute, ready) {
  let active;
  const server = createServer(async (req, res) => {
    if (req.method !== "POST" || req.url !== "/") {
      res.writeHead(404).end();
      return;
    }
    try {
      let body = "";
      req.setEncoding("utf8");
      for await (const chunk of req) {
        body += chunk;
        if (body.length > 65536)
          throw new Error("Review command is too large.");
      }
      const args = JSON.parse(body);
      if (
        !Array.isArray(args) ||
        !args.length ||
        args.some((arg) => typeof arg !== "string")
      )
        throw new Error("Expected a Playwright CLI action and its arguments.");
      if (active || !server.listening)
        throw new Error("Review busy or finishing.");
      if (args.length === 1 && args[0] === "done") {
        server.close();
        res.end("Review finished. Check the CI runner for teardown.");
        return;
      }
      signal?.throwIfAborted();
      active = execute(args);
      try {
        res.end(await active);
      } finally {
        active = undefined;
      }
    } catch (error) {
      res.writeHead(400).end(error.message);
    }
  });
  server.keepAliveTimeout = 1;
  const stop = () => {
    server.close();
    server.closeAllConnections();
  };
  signal?.throwIfAborted();
  server.listen(reviewSocket(target.runId, target.sourceRoot));
  try {
    await once(server, "listening");
    const closed = once(server, "close");
    signal?.addEventListener("abort", stop, { once: true });
    signal?.throwIfAborted();
    ready();
    await closed;
    signal?.throwIfAborted();
  } finally {
    signal?.removeEventListener("abort", stop);
    stop();
    await active?.catch(() => {});
  }
}
