import assert from "node:assert/strict";
import { fork } from "node:child_process";
import { once } from "node:events";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import test from "node:test";
import { assertDisposableTarget } from "../../scripts/local-target.mjs";
import { fixtureProject, fixtureEnvironment } from "./helpers.mjs";

function launch(t, home, source, mode = "run") {
  const child = fork(new URL("./ci-child.mjs", import.meta.url), [source, mode], {
    env: { HOME: home, PATH: home + ":" + process.env.PATH }, silent: true,
  });
  const messages = [];
  let errors = "";
  child.stderr.on("data", chunk => { errors += chunk; });
  child.on("message", message => messages.push(message));
  const exit = once(child, "exit");
  t.after(async () => {
    if (child.exitCode === null && !child.signalCode) child.kill("SIGKILL");
    await exit;
  });
  return {
    child, exit, messages,
    async wait(phase) {
      for (let i = 0; i < 500; i++) {
        const found = messages.find(message => message.phase === phase);
        if (found) return found;
        if (child.exitCode !== null) break;
        await delay(10);
      }
      assert.fail(`Missing ${phase}: ${errors}`);
    },
  };
}

async function finish(peer) {
  peer.child.send("finish");
  await peer.wait("stopping");
  peer.child.send("remove");
  assert.deepEqual(await peer.exit, [0, null]);
}

test("four simultaneous environments share capacity across checkouts through teardown", async t => {
  const home = fixtureProject(t), source = fixtureProject(t), clone = fixtureProject(t);
  const runs = [source, source, clone, clone].map(root => launch(t, home, root));
  const targets = await Promise.all(runs.map(run => run.wait("ready")));
  for (const key of ["runId", "workspace", "projectId"])
    assert.equal(new Set(targets.map(target => target[key])).size, 4);
  assert.equal(new Set(targets.flatMap(target => Object.values(target.ports))).size, 32);
  const fifth = launch(t, home, clone);
  await fifth.wait("snapshot");
  runs[0].child.send("finish");
  await runs[0].wait("stopping");
  await delay(300);
  assert.deepEqual(fifth.messages.map(m => m.phase), ["snapshot"]);
  runs[0].child.send("remove");
  await fifth.wait("ready");
  assert.equal(existsSync(targets[0].workspace), false);
  for (const run of [...runs.slice(1), fifth]) run.child.send("finish");
  for (const run of [...runs.slice(1), fifth]) {
    await run.wait("stopping");
    run.child.send("remove");
  }
  for (const run of [...runs, fifth]) assert.deepEqual(await run.exit, [0, null]);
});

test("a shared limit of one preserves the waiting clone's snapshot across cancellation", async t => {
  const home = fixtureProject(t), source = fixtureProject(t), clone = fixtureProject(t);
  const active = launch(t, home, source);
  const first = await active.wait("ready");
  writeFileSync(join(home, ".would-you-peek/ci/limit"), "1\n");
  const peer = launch(t, home, clone);
  await peer.wait("snapshot");
  writeFileSync(join(clone, "src/example.ts"), "later");
  await delay(300);
  assert.deepEqual(peer.messages.map(m => m.phase), ["snapshot"]);
  active.child.kill("SIGINT");
  await active.wait("stopping");
  active.child.send("remove");
  assert.deepEqual(await active.exit, [1, null]);
  const target = await peer.wait("ready");
  assert.equal(existsSync(first.workspace), false);
  assert.equal(readFileSync(join(target.workspace, "src/example.ts"), "utf8"), "export const example = 1;\n");
  await finish(peer);
});

test("a failed run leaves bounded evidence and its same-checkout peer continues", async t => {
  const home = fixtureProject(t), source = fixtureProject(t);
  const failed = launch(t, home, source), peer = launch(t, home, source);
  const [a, b] = await Promise.all([failed.wait("ready"), peer.wait("ready")]);
  const env = fixtureEnvironment(a), other = fixtureEnvironment(b);
  for (const key of ["SUPABASE_TEST_URL", "SUPABASE_TEST_MAIL_URL", "SUPABASE_TEST_APP_URL"])
    assert.throws(() => assertDisposableTarget({ ...env, [key]: other[key] }, a.workspace), /assignment/);
  failed.child.send("fail");
  await failed.wait("stopping");
  failed.child.send("remove");
  assert.deepEqual(await failed.exit, [1, null]);
  assert.equal(existsSync(a.workspace), false);
  const evidence = id => join(source, "test-results", "milestone-7-" + id, "wyp-server.log");
  const log = readFileSync(evidence(a.runId), "utf8");
  assert.equal(log.length, 100_000);
  assert.ok(log.endsWith(a.runId));
  assert.equal(existsSync(evidence(b.runId)), false);
  assertDisposableTarget(other, b.workspace);
  await finish(peer);
  assert.equal(existsSync(b.workspace), false);
});

test("a teardown failure keeps capacity occupied until cleanup is safe", async t => {
  const home = fixtureProject(t), source = fixtureProject(t);
  const run = launch(t, home, source);
  const target = await run.wait("ready");
  writeFileSync(join(home, ".would-you-peek/ci/limit"), "1");
  run.child.send("finish");
  await run.wait("stopping");
  run.child.send("unsafe");
  assert.deepEqual(await run.exit, [1, null]);
  assert.ok(existsSync(target.workspace));
  const peer = launch(t, home, source);
  await peer.wait("snapshot");
  await delay(300);
  assert.deepEqual(peer.messages.map(m => m.phase), ["snapshot"]);
  peer.child.kill("SIGTERM");
  assert.deepEqual(await peer.exit, [1, null]);
});

test("the existing manual cleanup of a kept workspace returns its slot", async t => {
  const home = fixtureProject(t), source = fixtureProject(t);
  const kept = launch(t, home, source, "keep");
  const target = await kept.wait("ready");
  writeFileSync(join(home, ".would-you-peek/ci/limit"), "1");
  kept.child.send("finish");
  assert.deepEqual(await kept.exit, [0, null]);
  const peer = launch(t, home, source);
  await peer.wait("snapshot");
  await delay(300);
  assert.deepEqual(peer.messages.map(m => m.phase), ["snapshot"]);
  const docker = join(home, "docker");
  writeFileSync(docker, '#!/bin/sh\nif [ "$1" = volume ]; then echo owned-volume; fi\n', { mode: 0o700 });
  const unsafe = launch(t, home, target.workspace, "cleanup");
  assert.deepEqual(await unsafe.exit, [1, null]);
  assert.ok(existsSync(target.workspace));
  writeFileSync(docker, "#!/bin/sh\nexit 0\n");
  const cleanup = launch(t, home, target.workspace, "cleanup");
  assert.deepEqual(await cleanup.exit, [0, null]);
  await peer.wait("ready");
  await finish(peer);
});
