// The browser reaches only these Unix sockets. Each listener has one fixed upstream.
import { chmodSync } from "node:fs";
import { createServer, request } from "node:http";
import { allowsRequest } from "./scope.mjs";

const [hostname, config] = process.argv.slice(2);
const { pages, routes } = JSON.parse(config);

for (const [port, host] of [
  [3100, "localhost:3100"],
  [55321, "127.0.0.1:55321"],
]) {
  const socket = `/connections/${port}.sock`;
  createServer((req, res) => {
    if (req.headers.host !== host || !allowsRequest(pages, routes, req)) {
      res.writeHead(403, {
        "content-type": "text/plain",
        "cache-control": "no-store",
      });
      res.end("Outside this ticket's allowed pages.");
      return;
    }
    const upstream = request(
      {
        hostname,
        port,
        method: req.method,
        path: req.url,
        headers: req.headers,
      },
      (reply) => {
        // Preserve the source page on local cross-origin storage and Auth requests.
        res.writeHead(reply.statusCode, {
          ...reply.headers,
          "referrer-policy": "unsafe-url",
        });
        reply.on("error", () => res.destroy());
        reply.pipe(res);
      },
    );
    upstream.on("error", () => {
      if (!res.headersSent) res.writeHead(502);
      res.end("Disposable app service unavailable.");
    });
    res.on("close", () => upstream.destroy());
    req.pipe(upstream);
  }).listen(socket, () => chmodSync(socket, 0o666));
}
