import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { once } from "node:events";
import { readDisposableWorkspace } from "../../scripts/local-target.mjs";
import { cleanupTestWorkspace, runFullVerification, withVerificationSignals } from "../../scripts/local-test-stack.mjs";

const source = process.argv[2];
if (process.argv[3] === "cleanup") {
  cleanupTestWorkspace(readDisposableWorkspace(source));
} else await withVerificationSignals(async signal => {
  const result = runFullVerification(source, {
    signal, keep: process.argv[3] === "keep",
    install: async () => process.send({ phase: "install" }),
    startStack: async () => {},
    verify: async target => {
      process.send({ phase: "ready", ...target });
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
