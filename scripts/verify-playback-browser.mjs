import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import {
  copyFileSync,
  mkdirSync,
  realpathSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { createServer } from "node:net";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { setTimeout as delay } from "node:timers/promises";
import { launchChrome } from "../tests/browser/chrome.mjs";
import { checkPlaybackSmoke } from "../tests/browser/playback-smoke.mjs";
import { checkLiveYouTube } from "../tests/browser/playback-youtube.mjs";
import fixture from "../tests/browser/playback-fixture.json" with { type: "json" };
import { generateVideoFixtures } from "./generate-video-fixtures.mjs";
import { cleanChildEnvironment } from "./local-target.mjs";
import {
  cleanupTestWorkspace,
  prepareTestWorkspace,
} from "./local-test-stack.mjs";

const root = realpathSync(fileURLToPath(new URL("../", import.meta.url)));
const route = "/playback-verification";

async function availableOrigin() {
  const listener = createServer();
  return new Promise((resolve, reject) => {
    listener.once("error", reject);
    listener.listen(0, "127.0.0.1", () => {
      const { port } = listener.address();
      listener.close((error) => {
        if (error) reject(error);
        else resolve(new URL("http://127.0.0.1:" + port));
      });
    });
  });
}

function prepareRoute(target, includeVideo) {
  const page = join(target.workspace, "src/app", route);
  mkdirSync(page);
  writeFileSync(
    join(page, "page.tsx"),
    'export { default } from "../../../tests/browser/playback-page";\n',
    { flag: "wx" },
  );
  symlinkSync(
    join(root, "node_modules"),
    join(target.workspace, "node_modules"),
    "junction",
  );

  if (includeVideo) {
    const { silent, portrait } = generateVideoFixtures({
      root: target.workspace,
      includePortrait: true,
    });
    const bucket = join(
      target.workspace,
      "public/storage/v1/object/sign/creator-vods",
    );
    for (const [folder, file] of [
      ["", silent],
      ["portrait", portrait],
    ]) {
      const storage = join(bucket, folder, fixture.assetId);
      mkdirSync(storage, { recursive: true });
      copyFileSync(file, join(storage, "source.mp4"));
    }
  }
}

function launchNext(target, origin, env) {
  const child = spawn(
    process.execPath,
    [
      "node_modules/next/dist/bin/next",
      "dev",
      "--webpack",
      "--hostname",
      origin.hostname,
      "--port",
      origin.port,
    ],
    {
      cwd: target.workspace,
      env,
      detached: process.platform !== "win32",
      stdio: ["ignore", "pipe", "inherit"],
    },
  );

  let ready = false;
  let error;
  let output = "";
  child.stdout.setEncoding("utf8");
  child.stdout.on("data", (chunk) => {
    process.stdout.write(chunk);
    output = (output + chunk).slice(-4096);
    ready ||= output.includes("Ready in");
  });
  child.on("error", (cause) => {
    error = cause;
  });
  const closed = new Promise((resolve) => child.once("close", resolve));

  async function waitForRoute(signal) {
    const deadline = Date.now() + 45000;
    while (Date.now() < deadline) {
      signal.throwIfAborted();
      if (error) throw error;
      if (child.exitCode !== null || child.signalCode)
        throw new Error(
          "The disposable Next.js server exited before readiness.",
        );
      if (ready) {
        const response = await fetch(new URL(route, origin), {
          signal: AbortSignal.any([signal, AbortSignal.timeout(30000)]),
        });
        if (
          !response.ok ||
          !(await response.text()).includes('id="verification-data"')
        )
          throw new Error(
            "Next.js failed to serve the disposable playback fixture (HTTP " +
              response.status +
              ").",
          );
        return;
      }
      await delay(100, undefined, { signal });
    }
    throw new Error("The disposable Next.js server did not become ready.");
  }

  function kill(signal) {
    if (!child.pid) return;
    if (process.platform === "win32") child.kill(signal);
    else {
      try {
        process.kill(-child.pid, signal);
      } catch (error) {
        if (error.code !== "ESRCH") throw error;
      }
    }
  }

  async function stop() {
    kill("SIGTERM");
    const force = setTimeout(() => kill("SIGKILL"), 3000);
    try {
      await closed;
    } finally {
      clearTimeout(force);
    }
  }

  return { waitForRoute, stop };
}

async function verify(mode) {
  const controller = new AbortController();
  const signal = AbortSignal.any([
    controller.signal,
    AbortSignal.timeout(mode === "smoke" ? 210_000 : 135_000),
  ]);
  const onInterrupt = () =>
    controller.abort(new Error("Browser verification interrupted."));
  process.once("SIGINT", onInterrupt);
  process.once("SIGTERM", onInterrupt);
  const report = {
    startedAt: new Date().toISOString(),
    phase: "setup",
    timeline: [],
    providerErrors: [],
  };
  let target;
  let next;
  let chrome;
  try {
    target = prepareTestWorkspace(root, { baseline: false });
    prepareRoute(target, mode === "smoke");
    const origin = await availableOrigin();
    const env = {
      ...cleanChildEnvironment(),
      NEXT_TELEMETRY_DISABLED: "1",
      NEXT_PUBLIC_APP_URL: origin.origin,
      NEXT_PUBLIC_SUPABASE_URL: origin.origin,
      NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "playback-fixture",
      WYP_DEPLOYMENT_MODE: "local",
    };
    next = launchNext(target, origin, env);
    await next.waitForRoute(signal);
    chrome = launchChrome(target.workspace, {
      env,
      signal,
      offline: mode === "smoke",
    });
    const browser = await chrome.open();
    if (mode === "smoke")
      await checkPlaybackSmoke(browser, origin.origin, chrome.open);
    else await checkLiveYouTube(browser, origin.origin, report);
    report.outcome = "passed";
  } catch (error) {
    report.outcome = "failed";
    report.error = error.message;
    throw error;
  } finally {
    try {
      await Promise.all([chrome?.stop(), next?.stop()]);
    } finally {
      if (target) cleanupTestWorkspace(target);
      process.off("SIGINT", onInterrupt);
      process.off("SIGTERM", onInterrupt);
      if (mode === "youtube") {
        const results = join(root, "test-results");
        mkdirSync(results, { recursive: true });
        const path = join(
          results,
          "youtube-playback-" + randomUUID() + ".json",
        );
        writeFileSync(
          path,
          JSON.stringify(
            { ...report, finishedAt: new Date().toISOString() },
            null,
            2,
          ) + "\n",
          { flag: "wx" },
        );
        console.log("Live YouTube report written to " + path);
      }
    }
  }
}

const mode = process.argv[2];
try {
  if (process.argv.length !== 3 || !["smoke", "youtube"].includes(mode))
    throw new Error(
      "Use npm run test:browser or npm run test:browser:youtube.",
    );
  await verify(mode);
  if (mode === "youtube")
    console.log("Live YouTube reached the Decision Point.");
} catch (error) {
  console.error(error);
  process.exitCode = 1;
}
