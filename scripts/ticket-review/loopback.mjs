// Firefox keeps the same public origins and cookies as the CI build. Docker's
// network=none leaves loopback as its only interface.
import { createConnection, createServer } from "node:net";

for (const port of [3100, 55321]) {
  createServer((client) => {
    const gateway = createConnection(`/connections/${port}.sock`);
    gateway.on("error", () => client.destroy());
    client.on("error", () => gateway.destroy());
    client.on("close", () => gateway.destroy());
    gateway.on("close", () => client.destroy());
    client.pipe(gateway).pipe(client);
  }).listen(port, "127.0.0.1");
}
