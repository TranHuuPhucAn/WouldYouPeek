import fs, { mkdirSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { syncBuiltinESMExports } from "node:module";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import { fixtureEnvironment } from "./helpers.mjs";
import { once } from "node:events";
import { readDisposableWorkspace } from "../../scripts/local-target.mjs";
import { cleanupTestWorkspace, runFullVerification, withVerificationSignals } from "../../scripts/local-test-stack.mjs";

const source = process.argv[2];

if (process.argv[3] === "inspect-copy") {
  // Inspect from another process during the first copy without relying on file sizes or sleeps.
  const copy = fs.cpSync;
  fs.cpSync = (...args) => {
    fs.cpSync = copy;
    syncBuiltinESMExports();
    const runner = fileURLToPath(new URL("../../scripts/local-test-stack.mjs", import.meta.url));
    const report = execFileSync(process.execPath, [runner, "--status"], { encoding: "utf8", timeout: 5000 });
    process.send({ phase: "copying", report });
    return copy(...args);
  };
  syncBuiltinESMExports();
}

async function gatewayPages(target, review) {
  mkdirSync(join(target.workspace, ".next"));
  writeFileSync(join(target.workspace, ".next/routes-manifest.json"), '{"staticRoutes":[],"dynamicRoutes":[]}');
  // Stop at the gateway launch, before creating any containers.
  const captured = new Error("Captured gateway policy");
  let pages;
  try {
    await review(target, fixtureEnvironment(target), {
      async run(command, args) {
        if (args[0] === "build") return "sha256:" + "a".repeat(64);
        if (args[0] === "info") return "Linux";
        if (!args.includes("/review/gateway.mjs")) throw new Error("Expected gateway");
        pages = JSON.parse(args.at(-1)).pages;
        throw captured;
      },
    });
  } catch (error) {
    if (error !== captured) throw error;
  }
  return pages;
}

if (process.argv[3] === "cleanup") {
  cleanupTestWorkspace(readDisposableWorkspace(source));
} else await withVerificationSignals(async signal => {
  const result = runFullVerification(source, {
    signal, keep: process.argv[3] === "keep",
    ticket: process.argv[3] === "review" ? process.argv[4] : undefined,
    install: async () => process.send({ phase: "install" }),
    startStack: async target => {
      if (process.argv[3] === "partial") {
        process.send({ phase: "starting", ...target });
        await once(process, "message", { signal });
      }
    },
    verify: async (target, { review }) => {
      const pages = review && await gatewayPages(target, review);
      process.send({ phase: "ready", ...target, pages });
      const [action] = await once(process, "message", { signal });
      if (action === "fail") {
        writeFileSync(join(target.workspace, ".wyp-server.log"), "x".repeat(120_000) + target.runId);
        throw new Error("suite failed");
      }
    },
    stopStack: async () => {
      process.send({ phase: "stopping" });
      const [action] = await once(process, "message");
      if (action === "unsafe") throw new Error("cleanup refused");
    },
  });
  process.send({ phase: "snapshot" });
  await result;
});
