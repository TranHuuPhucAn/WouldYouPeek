import { request } from "node:http";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { reviewSocket } from "./ticket-review/control.mjs";

export async function runBrowserAction(runId, args) {
  if (!args.length) throw new Error("Expected a Playwright CLI action.");
  const socketPath = reviewSocket(runId);
  return new Promise((resolveAction, reject) => {
    const req = request(
      { socketPath, method: "POST", agent: false },
      async (res) => {
        try {
          res.setEncoding("utf8");
          let output = "";
          for await (const chunk of res) output += chunk;
          if (res.statusCode !== 200) throw new Error(output);
          resolveAction(output);
        } catch (error) {
          reject(error);
        }
      },
    );
    req.on("error", (error) => {
      reject(
        ["ENOENT", "ECONNREFUSED"].includes(error.code)
          ? new Error(
              "Review is not active. Use the attempt ID printed by the runner in this checkout.",
            )
          : error,
      );
    });
    req.end(JSON.stringify(args));
  });
}

if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  try {
    console.log(await runBrowserAction(process.argv[2], process.argv.slice(3)));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
