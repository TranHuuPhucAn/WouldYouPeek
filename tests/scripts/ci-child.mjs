import { mkdirSync, writeFileSync } from "node:fs";
import { isAbsolute, join } from "node:path";
import { fixtureEnvironment } from "./helpers.mjs";
import { once } from "node:events";
import { readDisposableWorkspace } from "../../scripts/local-target.mjs";
import { cleanupTestWorkspace, runFullVerification, withVerificationSignals } from "../../scripts/local-test-stack.mjs";

const source = process.argv[2];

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
    ticket: isAbsolute(process.argv[3]) ? process.argv[3] : undefined,
    install: async () => process.send({ phase: "install" }),
    startStack: async () => {},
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
