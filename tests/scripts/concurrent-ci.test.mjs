import assert from "node:assert/strict";
import { execFile, execFileSync, fork } from "node:child_process";
import { promisify } from "node:util";
import { fileURLToPath } from "node:url";
import { once } from "node:events";
import { existsSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import test from "node:test";
import { assertDisposableTarget } from "../../scripts/local-target.mjs";
import { fixtureProject, fixtureEnvironment } from "./helpers.mjs";

function launch(t, home, source, mode = "run", ...args) {
  if (!existsSync(join(home, "docker")))
    writeFileSync(join(home, "docker"), '#!/bin/sh\nif [ "$1" = info ]; then echo fixture; fi\n', { mode: 0o700 });
  const child = fork(new URL("./ci-child.mjs", import.meta.url), [source, mode, ...args], {
    env: { HOME: home, PATH: home + ":" + process.env.PATH }, silent: true,
  });
  const messages = [];
  let output = "";
  child.stdout.on("data", chunk => { output += chunk; });
  let errors = "";
  child.stderr.on("data", chunk => { errors += chunk; });
  child.on("message", message => messages.push(message));
  const exit = once(child, "exit");
  t.after(async () => {
    if (child.exitCode === null && !child.signalCode) child.kill("SIGKILL");
    await exit;
  });
  async function until(label, observe) {
    for (let i = 0; i < 500; i++) {
      const found = observe();
      if (found) return found;
      if (child.exitCode !== null || child.signalCode) break;
      await delay(10);
    }
    assert.fail(`Missing ${label}: ${output} ${errors}`);
  }
  return {
    child, exit, messages,
    get output() { return output; },
    warning(id) { return until("recovery warning", () => errors.includes("Cannot safely recover CI run " + id)); },
    get workspace() { return /Isolated workspace: (.+)/.exec(output)[1]; },
    position(number) {
      return until(`position ${number}`, () => output.includes(`queue position ${number}\n`));
    },
    wait(phase) {
      return until(phase, () => messages.find(message => message.phase === phase));
    },
  };
}

function limitToOne(home) {
  writeFileSync(join(home, ".would-you-peek/ci/limit"), "1");
}

async function crash(peer) {
  peer.child.kill("SIGKILL");
  assert.deepEqual(await peer.exit, [null, "SIGKILL"]);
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
  await fifth.position(1);
  const cancelled = launch(t, home, source);
  await cancelled.position(2);
  const last = launch(t, home, clone);
  await last.position(3);
  assert.ok(existsSync(cancelled.workspace));
  cancelled.child.kill("SIGINT");
  assert.deepEqual(await cancelled.exit, [1, null]);
  await last.position(2);
  assert.equal(existsSync(cancelled.workspace), false);
  runs[0].child.send("finish");
  await runs[0].wait("stopping");
  await delay(300);
  assert.deepEqual(fifth.messages.map(m => m.phase), ["snapshot"]);
  runs[0].child.send("remove");
  const arrival = launch(t, home, source);
  await fifth.wait("ready");
  await last.position(1);
  await arrival.position(2);
  assert.deepEqual(last.messages.map(m => m.phase), ["snapshot"]);
  await finish(fifth);
  await last.wait("ready");
  await arrival.position(1);
  await finish(last);
  await arrival.wait("ready");
  assert.equal(existsSync(targets[0].workspace), false);
  for (const run of [...runs.slice(1), arrival]) run.child.send("finish");
  for (const run of [...runs.slice(1), arrival]) {
    await run.wait("stopping");
    run.child.send("remove");
  }
  for (const run of [...runs, arrival]) assert.deepEqual(await run.exit, [0, null]);
});

test("a shared limit of one preserves the waiting clone's snapshot across cancellation", async t => {
  const home = fixtureProject(t), source = fixtureProject(t), clone = fixtureProject(t);
  const active = launch(t, home, source);
  const first = await active.wait("ready");
  writeFileSync(join(home, ".would-you-peek/ci/limit"), "1\n");
  const ticket = join(source, "review.md");
  writeFileSync(ticket, "**Pages for testing:** /library");
  const peer = launch(t, home, clone, "review", ticket);
  await peer.position(1);
  writeFileSync(ticket, "**Pages for testing:** /history");
  writeFileSync(join(clone, "src/example.ts"), "later");
  assert.equal(existsSync(join(peer.workspace, ".env.local")), false);
  assert.equal(existsSync(join(peer.workspace, ".next")), false);
  await delay(300);
  assert.deepEqual(peer.messages.map(m => m.phase), ["snapshot"]);
  active.child.kill("SIGINT");
  await active.wait("stopping");
  active.child.send("remove");
  assert.deepEqual(await active.exit, [1, null]);
  const target = await peer.wait("ready");
  assert.deepEqual(target.pages, ["/library"]);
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
  disposableDatabase(home, target);
  writeFileSync(join(home, "inspect"), "{}");
  limitToOne(home);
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

test("status distinguishes an unfinished source copy from a frozen waiting snapshot", async t => {
  const home = fixtureProject(t), source = fixtureProject(t);
  const run = launch(t, home, source, "inspect-copy");
  const { report } = await run.wait("copying");
  const target = await run.wait("ready");
  assert.ok(report.includes(target.runId + "\tpreparing\t"), report);
  await finish(run);
});

test("status from another checkout reports full capacity without joining the queue", async t => {
  const home = fixtureProject(t), source = fixtureProject(t), clone = fixtureProject(t);
  const active = launch(t, home, source), kept = launch(t, home, source, "keep");
  const [first, second] = await Promise.all([active.wait("ready"), kept.wait("ready")]);
  kept.child.send("finish");
  assert.deepEqual(await kept.exit, [0, null]);
  writeFileSync(join(home, ".would-you-peek/ci/limit"), "2");
  const peer = launch(t, home, clone);
  await peer.position(1);
  const runner = fileURLToPath(new URL("../../scripts/local-test-stack.mjs", import.meta.url));
  const report = execFileSync(process.execPath, [runner, "--status"], {
    cwd: clone, encoding: "utf8", timeout: 5000,
    env: { HOME: home, SUPABASE_TEST_SERVICE_ROLE_KEY: "private-key" },
  });
  assert.doesNotMatch(report, /private-key|do-not-copy/);
  const [header, ...rows] = report.trim().split("\n");
  assert.match(header, /Run ID.*State.*Elapsed.*Position.*Checkout/);
  assert.equal(rows.length, 3);
  for (const [id, state, position, path] of [
    [first.runId, "active", "-", source], [second.runId, "retained", "-", source],
    [basename(peer.workspace), "waiting", "1", clone],
  ]) {
    const row = rows.find(line => line.startsWith(id)).split("\t");
    assert.match(row[2], /^\d+s$/);
    assert.deepEqual(row, [id, state, row[2], position, path]);
  }
  await finish(active);
  await peer.wait("ready");
  await finish(peer);
});

test("--keep prints a usable release command after success and suite failure", async t => {
  const home = fixtureProject(t), source = fixtureProject(t);
  for (const action of ["finish", "fail"]) {
    const kept = launch(t, home, source, "keep");
    const target = await kept.wait("ready");
    kept.child.send(action);
    assert.deepEqual(await kept.exit, [action === "fail" ? 1 : 0, null]);
    assert.ok(kept.output.includes("npm run test:ci -- --release " + target.runId), kept.output);
    assert.ok(existsSync(target.workspace));
  }
});

function release(home, cwd, id) {
  const runner = fileURLToPath(new URL("../../scripts/local-test-stack.mjs", import.meta.url));
  return promisify(execFile)(process.execPath, [runner, "--release", id], {
    cwd, timeout: 5000, env: { HOME: home, PATH: home + ":" + process.env.PATH },
  });
}

function disposableDatabase(home, target) {
  const { workspace, projectId, ports } = target;
  writeFileSync(join(home, "inspect"), JSON.stringify({
    name: "/supabase_db_" + projectId,
    labels: { "com.supabase.cli.project": projectId, "com.supabase.cli.workdir": workspace },
    ports: { "5432/tcp": [{ HostIp: "127.0.0.1", HostPort: String(ports.db) }] },
  }));
  writeFileSync(join(home, "docker"), `#!/bin/sh
if [ "$1" = info ]; then echo fixture; exit 0; fi
if [ -f "$HOME/stopped" ]; then exit 0; fi
case "$1" in
  ps) case "$*" in *wyp.review*) exit 0 ;; *) echo database ;; esac ;;
  inspect) cat "$HOME/inspect" ;;
esac
`, { mode: 0o700 });
  const bin = join(workspace, "node_modules/.bin");
  mkdirSync(bin, { recursive: true });
  writeFileSync(join(bin, "supabase"), `#!/bin/sh
echo "$*" >> "$HOME/stopped"
while [ -f "$HOME/pause" ]; do sleep 0.05; done
`, { mode: 0o700 });
}

async function retainAtCapacity(t, action) {
  const home = fixtureProject(t), source = fixtureProject(t);
  const kept = launch(t, home, source, "keep");
  const target = await kept.wait("ready");
  disposableDatabase(home, target);
  limitToOne(home);
  kept.child.send(action);
  assert.deepEqual(await kept.exit, [action === "fail" ? 1 : 0, null]);
  return { home, source, target };
}

test("release on a different empty Docker daemon preserves the retained environment", async t => {
  const { home, source, target } = await retainAtCapacity(t, "finish");
  writeFileSync(join(home, "docker"), '#!/bin/sh\nif [ "$1" = info ]; then echo other; fi\n');
  await assert.rejects(release(home, source, target.runId), /Docker/);
  assert.ok(existsSync(target.workspace));
});

test("another checkout releases a retained database at capacity", async t => {
  const { home, target } = await retainAtCapacity(t, "fail");
  const clone = fixtureProject(t);
  const peer = launch(t, home, clone);
  await peer.wait("snapshot");
  await release(home, clone, target.runId);
  assert.equal(readFileSync(join(home, "stopped"), "utf8"), `stop --project-id ${target.projectId} --no-backup\n`);
  assert.equal(existsSync(target.workspace), false);
  await peer.wait("ready");
  await finish(peer);
});

test("explicit release can resume after the previous releaser exits during cleanup", async t => {
  const { home, source, target } = await retainAtCapacity(t, "finish");
  const pause = join(home, "pause");
  writeFileSync(pause, "");
  const attempt = release(home, source, target.runId);
  const interrupted = assert.rejects(attempt, { signal: "SIGKILL" });
  try {
    for (let i = 0; i < 200 && !existsSync(join(home, "stopped")); i++) await delay(10);
    assert.ok(existsSync(join(home, "stopped")));
    const exited = once(attempt.child, "exit");
    attempt.child.kill("SIGKILL");
    await exited;
  } finally {
    unlinkSync(pause);
  }
  await interrupted;
  assert.ok(existsSync(target.workspace));
  await release(home, source, target.runId);
  assert.equal(existsSync(target.workspace), false);
});

test("racing releases stop once and admit just one successor after removal", async t => {
  const { home, source, target } = await retainAtCapacity(t, "finish");
  const first = launch(t, home, source);
  await first.position(1);
  const second = launch(t, home, source);
  await second.position(2);
  const pause = join(home, "pause");
  writeFileSync(pause, "");
  const attempts = [release(home, source, target.runId), release(home, source, target.runId)];
  const results = Promise.allSettled(attempts);
  try {
    for (let i = 0; i < 100 && !existsSync(join(home, "stopped")); i++) await delay(10);
    await delay(300);
    assert.equal(readFileSync(join(home, "stopped"), "utf8").trim().split("\n").length, 1);
    for (const peer of [first, second]) assert.deepEqual(peer.messages.map(m => m.phase), ["snapshot"]);
  } finally {
    unlinkSync(pause);
    await results;
  }
  assert.equal((await results).filter(r => r.status === "fulfilled").length, 1);
  await first.wait("ready");
  await assert.rejects(release(home, source, target.runId));
  await delay(250);
  assert.ok(existsSync(first.workspace));
  assert.deepEqual(second.messages.map(m => m.phase), ["snapshot"]);
  await finish(first);
  await second.wait("ready");
  await finish(second);
});

test("release refuses active, waiting and unknown IDs, and cancelling --keep cleans up", async t => {
  const home = fixtureProject(t), source = fixtureProject(t);
  const active = launch(t, home, source, "keep");
  const target = await active.wait("ready");
  disposableDatabase(home, target);
  limitToOne(home);
  const peer = launch(t, home, source);
  await peer.wait("snapshot");
  for (const id of [target.runId, basename(peer.workspace), "00000000-0000-4000-8000-000000000000"])
    await assert.rejects(release(home, source, id), /retained CI run/);
  assert.equal(existsSync(join(home, "stopped")), false);
  assert.deepEqual(peer.messages.map(m => m.phase), ["snapshot"]);
  active.child.kill("SIGINT");
  await active.wait("stopping");
  active.child.send("remove");
  assert.deepEqual(await active.exit, [1, null]);
  assert.equal(existsSync(target.workspace), false);
  await peer.wait("ready");
  await finish(peer);
});

test("unverified resources prevent release before stop and a corrected target can be retried", async t => {
  const home = fixtureProject(t), source = fixtureProject(t);
  const kept = launch(t, home, source, "keep");
  const target = await kept.wait("ready");
  kept.child.send("finish");
  assert.deepEqual(await kept.exit, [0, null]);
  disposableDatabase(home, target);
  const inspect = join(home, "inspect");
  const original = readFileSync(inspect, "utf8");
  writeFileSync(inspect, original.replace(target.workspace, source));
  await assert.rejects(release(home, source, target.runId), /ownership/);
  writeFileSync(inspect, original);
  const docker = join(home, "docker");
  const script = readFileSync(docker, "utf8");
  writeFileSync(docker, script.replace("case", 'if [ "$1" = volume ]; then echo unrelated; exit 0; fi\ncase'));
  await assert.rejects(release(home, source, target.runId));
  assert.equal(existsSync(join(home, "stopped")), false);
  assert.ok(existsSync(target.workspace));
  writeFileSync(docker, script);
  await release(home, source, target.runId);
  assert.equal(existsSync(target.workspace), false);
});

test("the existing manual cleanup of a kept workspace returns its slot", async t => {
  const home = fixtureProject(t), source = fixtureProject(t);
  const kept = launch(t, home, source, "keep");
  const target = await kept.wait("ready");
  limitToOne(home);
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
  writeFileSync(docker, '#!/bin/sh\nif [ "$1" = info ]; then echo fixture; fi\n');
  const cleanup = launch(t, home, target.workspace, "cleanup");
  assert.deepEqual(await cleanup.exit, [0, null]);
  await peer.wait("ready");
  await finish(peer);
});

test("a killed waiter loses its snapshot and later requests advance in order", async t => {
  const home = fixtureProject(t), source = fixtureProject(t);
  const active = launch(t, home, source);
  await active.wait("ready");
  limitToOne(home);
  const dead = launch(t, home, source);
  await dead.position(1);
  const first = launch(t, home, source);
  await first.position(2);
  const last = launch(t, home, source);
  await last.position(3);
  await crash(dead);
  await first.position(1);
  await last.position(2);
  assert.equal(existsSync(dead.workspace), false);
  await finish(active);
  await first.wait("ready");
  await finish(first);
  await last.wait("ready");
  await finish(last);
});

test("two waiters recover a dead partial launch once and only the oldest starts", async t => {
  const home = fixtureProject(t), source = fixtureProject(t);
  const dead = launch(t, home, source, "partial");
  const target = await dead.wait("starting");
  disposableDatabase(home, target);
  limitToOne(home);
  const first = launch(t, home, source);
  await first.position(1);
  const last = launch(t, home, source);
  await last.position(2);
  await crash(dead);
  await first.wait("ready");
  assert.equal(existsSync(target.workspace), false);
  assert.equal(readFileSync(join(home, "stopped"), "utf8"), `stop --project-id ${target.projectId} --no-backup\n`);
  assert.deepEqual(last.messages.map(m => m.phase), ["snapshot"]);
  await finish(first);
  await last.wait("ready");
  await finish(last);
});

test("interrupted teardown preserves conflicting resources and retries after verification", async t => {
  const home = fixtureProject(t), source = fixtureProject(t);
  const dead = launch(t, home, source);
  const target = await dead.wait("ready");
  disposableDatabase(home, target);
  const inspect = join(home, "inspect"), original = readFileSync(inspect, "utf8");
  writeFileSync(inspect, original.replace(target.workspace, source));
  limitToOne(home);
  const peer = launch(t, home, source);
  await peer.position(1);
  dead.child.send("finish");
  await dead.wait("stopping");
  await crash(dead);
  await peer.warning(target.runId);
  assert.ok(existsSync(target.workspace));
  assert.equal(existsSync(join(home, "stopped")), false);
  writeFileSync(inspect, original);
  await peer.wait("ready");
  assert.equal(existsSync(target.workspace), false);
  await finish(peer);
});

test("a successor resumes when the process recovering a dead run also dies", async t => {
  const home = fixtureProject(t), source = fixtureProject(t);
  const dead = launch(t, home, source);
  const target = await dead.wait("ready");
  disposableDatabase(home, target);
  limitToOne(home);
  writeFileSync(join(home, "pause"), "");
  const rescuer = launch(t, home, source);
  await rescuer.position(1);
  await crash(dead);
  for (let i = 0; i < 300 && !existsSync(join(home, "stopped")); i++) await delay(10);
  assert.ok(existsSync(join(home, "stopped")));
  await crash(rescuer);
  unlinkSync(join(home, "pause"));
  const next = launch(t, home, source);
  await next.wait("ready");
  assert.equal(existsSync(target.workspace), false);
  assert.equal(existsSync(rescuer.workspace), false);
  await finish(next);
});

test("unverified review containers keep their workspace and slot until cleanup succeeds", async t => {
  const home = fixtureProject(t), source = fixtureProject(t);
  const ticket = join(source, "review.md");
  writeFileSync(ticket, "**Pages for testing:** /");
  const review = launch(t, home, source, "review", ticket);
  const target = await review.wait("ready");
  limitToOne(home);
  const docker = join(home, "docker");
  const original = readFileSync(docker, "utf8");
  writeFileSync(docker, original + 'if [ "$1" = ps ]; then echo unknown; fi\n');
  review.child.send("finish");
  assert.deepEqual(await review.exit, [1, null]);
  const peer = launch(t, home, source);
  await peer.warning(target.runId);
  assert.ok(existsSync(target.workspace));
  await peer.position(1);
  writeFileSync(docker, original);
  await peer.wait("ready");
  assert.equal(existsSync(target.workspace), false);
  await finish(peer);
});
