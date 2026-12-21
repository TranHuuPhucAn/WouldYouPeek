// The browser reaches only these Unix sockets. Each listener has one fixed upstream.
import { chmodSync } from "node:fs";
import { createServer, request } from "node:http";
import { allowsRequest, allowsActionRedirect } from "./scope.mjs";

const [hostname, config] = process.argv.slice(2);
const policy = JSON.parse(config);

function deny(res) {
  res.writeHead(403, {
    "content-type": "text/plain",
    "cache-control": "no-store",
  });
  res.end("Outside this ticket's allowed pages.");
}

for (const origin of [policy.appOrigin, policy.apiOrigin].filter(Boolean)) {
  const { host, port } = new URL(origin);
  const socket = `/connections/${port}.sock`;
  createServer((req, res) => {
    if (req.headers.host !== host || !allowsRequest(policy, req)) {
      deny(res);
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
        // Next can bundle the destination page into a Server Action response.
        const redirect = reply.headers["x-action-redirect"];
        if (redirect && !allowsActionRedirect(policy, req.url, redirect)) {
          reply.destroy();
          deny(res);
          return;
        }
        res.writeHead(reply.statusCode, reply.headers);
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
