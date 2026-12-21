import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { prepareTestWorkspace } from "../../scripts/local-test-stack.mjs";
import { fixtureEnvironment, fixtureProject } from "./helpers.mjs";

async function availableWorkspace(t) {
  const source = fixtureProject(t);
  for (;;) {
    const target = prepareTestWorkspace(source);
    const socket = createServer().listen(target.ports.app, "127.0.0.1");
    try { await once(socket, "listening"); }
    catch (error) {
      if (error.code === "EADDRINUSE") continue;
      throw error;
    }
    await new Promise(done => socket.close(done));
    return target;
  }
}

test("abrupt owner death stops its app, worker and running command", { timeout: 12000 }, async t => {
  const target = await availableWorkspace(t);
  const app = join(target.workspace, "node_modules/next/dist/bin");
  mkdirSync(app, { recursive: true });
  mkdirSync(join(target.workspace, "scripts"));
  const hold = "setTimeout(() => process.exit(), 10000);";
  writeFileSync(join(target.workspace, "descendant.mjs"), `
    process.on("SIGTERM", () => {});
    console.log(process.pid);
    ${hold}
  `);
  writeFileSync(join(target.workspace, "command.mjs"), `
    import { spawn } from "node:child_process";
    import { writeFileSync } from "node:fs";
    writeFileSync("command.pid", String(process.pid));
    spawn(process.execPath, ["descendant.mjs"], { stdio: "inherit" });
  `);
  writeFileSync(join(app, "next"), `
    require("node:fs").writeFileSync("app.pid", String(process.pid));
    require("node:http").createServer((req, res) => res.end('{"challenges":[1,2,3]}'))
      .listen(Number(process.argv.at(-1)), "127.0.0.1", () => console.log("Ready in 1s"));
    ${hold}
  `);
  writeFileSync(join(target.workspace, "package.json"), '{"scripts":{"media:setup":"true","media:check":"true"}}');
  writeFileSync(join(target.workspace, "scripts/local-media-worker.mjs"), `
    import { writeFileSync } from "node:fs";
    writeFileSync("worker.pid", String(process.pid));
    console.log("[media] Validator ready");
    ${hold}
  `);
  const runner = new URL("../../scripts/local-test-stack.mjs", import.meta.url);
  const owner = spawn(process.execPath, ["--input-type=module", "-e", `
    import { startTestApp, startTestMediaWorker, runTestCommand } from "${runner}";
    const target = ${JSON.stringify(target)}, env = ${JSON.stringify(fixtureEnvironment(target))};
    await startTestApp(target, env);
    await startTestMediaWorker(target, env);
    await runTestCommand(process.execPath, ["command.mjs"], { cwd: target.workspace });
  `], { stdio: ["ignore", "pipe", "inherit"] });
  t.after(() => { if (owner.exitCode === null && owner.signalCode === null) owner.kill(); });
  const signal = AbortSignal.timeout(8000);
  let output;
  do { [output] = await once(owner.stdout, "data", { signal }); } while (!(Number(output) > 0));
  const pids = ["app", "worker", "command"].map(name => Number(readFileSync(join(target.workspace, name + ".pid"))));
  pids.push(Number(output));
  assert.ok(owner.kill("SIGKILL"));
  await once(owner, "exit");
  for (let i = 0; i < 50; i++) {
    if (pids.every(pid => {
      try { process.kill(pid, 0); return false; }
      catch (error) { return error.code === "ESRCH"; }
    })) return;
    await delay(40);
  }
  assert.fail("Orphaned CI children are still running");
});
