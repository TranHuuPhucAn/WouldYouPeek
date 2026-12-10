import { mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { TEST_APP_ORIGIN } from "../local-target.mjs";
import { parseTicketPages } from "./scope.mjs";

const image = "wyp-review-cli:0.1.25";
const commands = new Set([
  "goto",
  "click",
  "dblclick",
  "press",
  "fill",
  "type",
  "select",
  "check",
  "uncheck",
  "hover",
  "resize",
  "reload",
  "go-back",
  "go-forward",
  "tab-list",
  "tab-new",
  "tab-select",
  "tab-close",
  "snapshot",
  "find",
  "screenshot",
]);

function cliArguments(line) {
  const args = line.startsWith("[") ? JSON.parse(line) : line.split(/\s+/);
  if (
    !Array.isArray(args) ||
    !commands.has(args[0]) ||
    args.some(
      (arg) =>
        typeof arg !== "string" ||
        (arg.startsWith("-") &&
          !(args[0] === "snapshot" && arg === "--boxes") &&
          !(
            args[0] === "tab-new" &&
            /^--isolated-context=[a-zA-Z0-9_-]+$/.test(arg)
          )),
    )
  )
    throw new Error(
      "Use a listed interaction and positional arguments. Use a JSON array for text containing spaces.",
    );
  if (["goto", "tab-new"].includes(args[0])) {
    const urls = args.slice(1).filter((arg) => !arg.startsWith("-"));
    if (!urls.length) return args;
    if (urls.length > 1) throw new Error("Expected a single local page.");
    const index = args.findIndex((arg, i) => i > 0 && !arg.startsWith("-"));
    const url = new URL(urls[0], TEST_APP_ORIGIN);
    if (
      url.protocol !== "http:" ||
      url.origin !== TEST_APP_ORIGIN ||
      url.username ||
      url.password
    )
      throw new Error("Use a local app path.");
    args[index] = url.href;
  }
  return args;
}

export function ticketReview(ticket) {
  const pages = parseTicketPages(readFileSync(ticket, "utf8"));
  return async (target, env, { signal, run }) => {
    const { workspace } = target;
    const directory = join(workspace, "scripts/ticket-review");
    const manifest = JSON.parse(
      readFileSync(join(workspace, ".next/routes-manifest.json"), "utf8"),
    );
    const routes = [...manifest.staticRoutes, ...manifest.dynamicRoutes];
    const origins = [env.SUPABASE_TEST_APP_URL, env.SUPABASE_TEST_URL];
    const policy = JSON.stringify({
      pages,
      routes,
      appOrigin: origins[0],
      apiOrigin: origins[1],
    });
    const docker = (args, options = {}) =>
      run("docker", args, { capture: true, signal, ...options });
    const containers = [];
    async function start(args) {
      signal?.throwIfAborted();
      // Acquire the exact ID before observing cancellation, so finally can reclaim it.
      const id = (
        await docker(
          [
            "create",
            "--init",
            "--cap-drop=ALL",
            "--security-opt=no-new-privileges",
            "--label",
            `wyp.review=${target.runId}`,
            ...args,
          ],
          { signal: undefined },
        )
      ).trim();
      containers.unshift(id);
      await docker(["start", id]);
      return id;
    }
    try {
      await docker(["build", "--quiet", "-t", image, directory]);
      const desktop = (
        await docker(["info", "--format", "{{.OperatingSystem}}"])
      ).includes("Docker Desktop");
      const gateway = await start([
        "--network",
        desktop ? "bridge" : "host",
        "--volume",
        "/connections",
        "--volume",
        directory + ":/review:ro",
        "node:24-bookworm-slim",
        "node",
        "/review/gateway.mjs",
        desktop ? "host.docker.internal" : "127.0.0.1",
        policy,
      ]);
      const browser = await start([
        "--network",
        "none",
        "--volumes-from",
        gateway + ":ro",
        image,
        "node",
        "/review/loopback.mjs",
        ...origins.map((origin) => new URL(origin).port),
      ]);
      await interact({ browser, docker, target, env, pages, signal, run });
    } finally {
      // Remove the consumer first so Docker can release the gateway's anonymous volume.
      const errors = [];
      for (const id of containers) {
        try {
          await docker(["rm", "--force", "--volumes", id], {
            signal: undefined,
          });
        } catch (error) {
          errors.push(error);
        }
      }
      if (errors.length)
        throw new AggregateError(
          errors,
          "Could not remove review containers: " + containers.join(", "),
        );
    }
  };
}

async function interact({ browser, docker, target, env, pages, signal, run }) {
  const cli = (...args) => docker(["exec", browser, "playwright-cli", ...args]);
  await cli("open", "--browser=firefox");
  console.log("Review ready. Allowed pages:", pages.join(", "));
  console.log("Commands:", [...commands, "sign-in", "done"].join(", "));
  console.log(
    'Use goto /path to start. For spaces use a JSON array, e.g. ["fill","e3","two words"].',
  );
  const input = createInterface({ input: process.stdin, terminal: false });
  const cancel = () => input.close();
  signal?.addEventListener("abort", cancel, { once: true });
  try {
    signal?.throwIfAborted();
    let screenshot = 0;
    const accounts = new Set();
    for await (const raw of input) {
      signal?.throwIfAborted();
      const line = raw.trim();
      if (line === "done") return;
      if (!line) continue;
      try {
        const signIn = /^sign-in(?: ([a-zA-Z0-9_-]{1,40}))?$/.exec(line);
        if (signIn) {
          const account = signIn[1] ?? "learner";
          const file = "/tmp/review-user-" + account + ".json";
          if (!accounts.has(account)) {
            const state = await run(
              process.execPath,
              ["--import", "tsx", "scripts/ticket-review/sign-in.ts"],
              { cwd: target.workspace, env, signal, capture: true },
            );
            await docker(
              [
                "exec",
                "-i",
                browser,
                "sh",
                "-c",
                'umask 077 && cat > "$1"',
                "save-state",
                file,
              ],
              { input: state },
            );
            accounts.add(account);
          }
          await cli("state-load", file);
          console.log(
            "Signed in as",
            account + ". Open or reload a ticket page.",
          );
          continue;
        }
        const args = cliArguments(line);
        if (args[0] === "screenshot") {
          await cli(...args, "--filename=/tmp/review.png");
          const folder = join(
            target.sourceRoot,
            "test-results",
            "review-" + target.runId,
          );
          mkdirSync(folder, { recursive: true });
          const destination = join(folder, `screenshot-${++screenshot}.png`);
          await docker(["cp", browser + ":/tmp/review.png", destination]);
          console.log(destination);
        } else {
          console.log((await cli("--raw", ...args)).trim());
        }
      } catch (error) {
        signal?.throwIfAborted();
        console.error(error.message);
      }
    }
    signal?.throwIfAborted();
    throw new Error("Review input closed before done.");
  } finally {
    input.close();
    signal?.removeEventListener("abort", cancel);
  }
}
