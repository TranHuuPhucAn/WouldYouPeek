import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, writeFileSync, symlinkSync, unlinkSync, mkdirSync, renameSync } from "node:fs";
import { spawn } from "node:child_process";
import { createServer } from "node:net";
import { once } from "node:events";
import { join } from "node:path";
import { runFullVerification, startTestApp, runCli, prepareTestWorkspace, refreshTestSources, cleanupTestWorkspace, assertDockerOwnership, applicationEnvironment, runVerificationPipeline, applyPendingMigrations, LAST_M4_MIGRATION, LAST_M5_MIGRATION, LAST_M6_MIGRATION } from "../../scripts/local-test-stack.mjs";
import { assertDisposableTarget, readDisposableWorkspace, readLocalProject, OWNER_FILE } from "../../scripts/local-target.mjs";
import { fixtureProject, fixtureEnvironment } from "./helpers.mjs";

async function listen(t, port, host = "127.0.0.1") {
  const server = createServer(socket => {
    server.visits++;
    socket.destroy();
  });
  server.visits = 0;
  server.listen(port, host);
  await once(server, "listening");
  t.after(() => server.close());
  return server;
}

test("full CI skips an occupied block and retries a lost Docker bind without touching either listener", async (t) => {
  const root = fixtureProject(t);
  let before, competitor, initial, raced;
  const stopped = [];
  const target = await runFullVerification(root, {
    identifyDaemon: () => "fixture",
    registryDirectory: fixtureProject(t),
    install: async (command, args, { cwd }) => {
      initial = readDisposableWorkspace(cwd);
      // A separate IPv6 listener can share a localhost port with Next on IPv4.
      try { before = await listen(t, initial.ports.app, "::1"); }
      catch (error) {
        if (error.code === "EADDRINUSE") return; // Already occupied outside the fixture.
        if (!["EAFNOSUPPORT", "EADDRNOTAVAIL"].includes(error.code)) throw error;
        before = await listen(t, initial.ports.app);
      }
    },
    startStack: async (target) => {
      if (!competitor) {
        raced = target;
        competitor = await listen(t, target.ports.api);
        const bin = join(target.workspace, "node_modules/.bin");
        mkdirSync(bin, { recursive: true });
        writeFileSync(join(bin, "supabase"), `#!/usr/bin/env node
          const server = require("node:net").createServer();
          server.on("error", error => {
            console.error(error.code === "EADDRINUSE" ? "Bind failed: port is already allocated" : "unexpected failure");
            process.exitCode = 1;
          });
          server.listen(${target.ports.api}, "127.0.0.1", () => server.close());
        `, { mode: 0o700 });
        await runCli(target, ["start"]);
      }
    },
    stopStack: async target => stopped.push(target.ports.api),
    verify: async target => {
      const fake = pipelineFakes(target);
      await runVerificationPipeline(target, fake.options);
      assert.ok(fake.calls.includes("test:http"));
    },
  });
  assert.equal(initial.runId, target.runId);
  assert.notEqual(raced.ports.app, initial.ports.app);
  assert.notEqual(target.ports.api, raced.ports.api);
  assert.deepEqual(stopped, [raced.ports.api, target.ports.api]);
  assert.equal(existsSync(target.workspace), false);
  for (const server of [before, competitor].filter(Boolean)) {
    assert.equal(server.listening, true);
    assert.equal(server.visits, 0);
  }
});

test("a listener winning the app handoff receives no readiness probes and CI retries", async (t) => {
  let competitor;
  const target = await runFullVerification(fixtureProject(t), {
    identifyDaemon: () => "fixture",
    registryDirectory: fixtureProject(t),
    install: async (command, args, { cwd }) => {
      const bin = join(cwd, "node_modules/next/dist/bin");
      mkdirSync(bin, { recursive: true });
      writeFileSync(join(bin, "next"), `
        const http = require("node:http");
        const server = http.createServer((req, res) => res.end(JSON.stringify({ challenges: [1,2,3] })));
        server.listen(Number(process.argv.at(-1)), "127.0.0.1", () => console.log("Ready in 1s"));
      `);
    },
    startStack: async () => {},
    stopStack: async () => {},
    verify: async (target, options) => {
      const fake = pipelineFakes(target);
      delete fake.options.stopApp;
      fake.options.startApp = async (...args) => {
        if (!competitor) competitor = await listen(t, target.ports.app);
        return startTestApp(...args);
      };
      await runVerificationPipeline(target, { ...fake.options, ...options });
    },
  });
  assert.notEqual(competitor.address().port, target.ports.app);
  assert.equal(competitor.visits, 0);
  assert.ok(competitor.listening);
});

test("the disposable assignment uses distinct ports and isolates Auth redirects", (t) => {
  const root = fixtureProject(t);
  const { workspace, ports } = prepareTestWorkspace(root);
  const assigned = Object.values(ports);
  assert.equal(new Set(assigned).size, 8);
  const config = readFileSync(join(workspace, "supabase/config.toml"), "utf8");
  assert.ok(config.includes(`site_url = "http://localhost:${ports.app}"`));
  assert.ok(config.includes(`additional_redirect_urls = ["http://localhost:${ports.app}/auth/confirm"]`));
  assert.ok(readFileSync(join(root, "supabase/config.toml"), "utf8").includes("port = 54321"));
});

test("source snapshots omit credentials and build output and stage only new migrations", (t) => {
  const root = fixtureProject(t), target = prepareTestWorkspace(root);
  assert.equal(target.projectId.length, 40);
  assert.equal(existsSync(join(target.workspace, ".env.local")), false);
  assert.equal(existsSync(join(target.workspace, ".next")), false);
  assert.equal(existsSync(join(target.workspace, "supabase/migrations/20261117000500_baseline.sql")), true);
  assert.equal(existsSync(join(target.workspace, "supabase/migrations/20261118000100_new.sql")), false);
  assert.equal(existsSync(join(target.workspace, ".wyp-pending-migrations/20261118000100_new.sql")), true);
  assert.equal(readFileSync(join(root, ".next/sentinel"), "utf8"), "preserve");
  assert.match(readFileSync(join(root, ".env.local"), "utf8"), /do-not-copy/);
});

test("disposable profile proves marker, config, process identity and exact endpoints", (t) => {
  const root = fixtureProject(t), target = prepareTestWorkspace(root), env = fixtureEnvironment(target);
  assert.equal(assertDisposableTarget(env, target.workspace).projectId, target.projectId);
  for (const patch of [
    { WYP_TEST_PROJECT_ID: "would-you-peek" }, { WYP_TEST_RUN_ID: "wrong" },
    { SUPABASE_TEST_URL: "http://127.0.0.1:54321" }, { SUPABASE_TEST_URL: "https://hosted.supabase.co" },
    { SUPABASE_TEST_APP_URL: "http://127.0.0.1:3000" }, { SUPABASE_TEST_MAIL_URL: "http://127.0.0.1:54324" },
    { SUPABASE_TEST_APP_URL: "http://127.0.0.1:3100" },
  ]) assert.throws(() => assertDisposableTarget({ ...env, ...patch }, target.workspace));
  assert.throws(() => assertDisposableTarget(env, root));
  assert.throws(() => assertDisposableTarget({}, target.workspace));
});

test("refresh removes deleted sources while preserving explicit run state", (t) => {
  const root = fixtureProject(t), target = prepareTestWorkspace(root);
  mkdirSync(join(target.workspace, "supabase/.temp"));
  writeFileSync(join(target.workspace, "supabase/.temp/owned-state"), "keep");
  mkdirSync(join(target.workspace, "node_modules"));
  writeFileSync(join(target.workspace, "node_modules/sentinel"), "keep");
  renameSync(join(root, "src/example.ts"), join(root, "src/renamed.ts"));
  unlinkSync(join(root, "supabase/migrations/20261118000100_new.sql"));
  refreshTestSources(target);
  assert.equal(existsSync(join(target.workspace, "src/example.ts")), false);
  assert.equal(existsSync(join(target.workspace, "src/renamed.ts")), true);
  assert.equal(existsSync(join(target.workspace, ".wyp-pending-migrations")), false);
  assert.equal(readFileSync(join(target.workspace, "supabase/.temp/owned-state"), "utf8"), "keep");
  assert.equal(readFileSync(join(target.workspace, "node_modules/sentinel"), "utf8"), "keep");
});

for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"]) test(`${signal} cancels owned commands and reaches cleanup`, { timeout: 10_000 }, async (t) => {
  const root = fixtureProject(t), marker = join(root, "cleanup-ran");
  const moduleUrl = new URL("../../scripts/local-test-stack.mjs", import.meta.url).href;
  const script = `
    import { writeFileSync } from 'node:fs';
    import { withVerificationSignals, runTestCommand } from ${JSON.stringify(moduleUrl)};
    try {
      await withVerificationSignals(async (signal) => {
        try { await runTestCommand(process.execPath, ['-e', 'console.log("ready"); setInterval(() => {}, 1000)'], { signal }); }
        finally { writeFileSync(${JSON.stringify(marker)}, 'cleaned'); }
      });
    } catch { process.exitCode = 1; }
  `;
  const child = spawn(process.execPath, ["--input-type=module", "-e", script], { stdio: ["ignore", "pipe", "pipe"] });
  t.after(() => { if (child.exitCode === null && child.signalCode === null) child.kill("SIGKILL"); });
  const completed = new Promise((done) => child.once("close", (code, killedBy) => done({ code, killedBy })));
  await new Promise((done, fail) => {
    child.stdout.on("data", (chunk) => { if (String(chunk).includes("ready")) done(); });
    child.once("error", fail);
  });
  child.kill(signal);
  assert.deepEqual(await completed, { code: 1, killedBy: null });
  assert.equal(readFileSync(marker, "utf8"), "cleaned");
});

test("missing or tampered markers cannot become normal development projects", (t) => {
  const root = fixtureProject(t), target = prepareTestWorkspace(root), path = join(target.workspace, OWNER_FILE);
  const marker = readFileSync(path, "utf8");
  writeFileSync(path, JSON.stringify({ ...JSON.parse(marker), sourceRoot: "/tmp" }));
  assert.throws(() => cleanupTestWorkspace(target));
  assert.ok(existsSync(target.workspace));
  writeFileSync(path, marker);
  unlinkSync(path);
  assert.throws(() => readLocalProject(target.workspace), /marker/);
});

test("a symlink cannot redirect a test workspace or marker", (t) => {
  const root = fixtureProject(t), target = prepareTestWorkspace(root);
  const alias = join(root, "alias");
  symlinkSync(target.workspace, alias, "dir");
  assert.throws(() => readDisposableWorkspace(alias), /symlink/);
  const marker = join(target.workspace, OWNER_FILE), alternative = join(target.workspace, "marker-copy");
  writeFileSync(alternative, readFileSync(marker)); unlinkSync(marker); symlinkSync(alternative, marker);
  assert.throws(() => readDisposableWorkspace(target.workspace), /symlink/);
});

function dockerFixture(target, ports = target.ports) {
  const labels = { "com.supabase.cli.project": target.projectId, "com.supabase.cli.workdir": target.workspace };
  const published = port => [{ HostIp: "127.0.0.1", HostPort: String(port) }];
  const bindings = {
    db: { "5432/tcp": published(ports.db) },
    kong: { "8000/tcp": published(ports.api) },
    inbucket: { "8025/tcp": published(ports.mail), "1025/tcp": published(ports.smtp), "1110/tcp": published(ports.pop3) },
  };
  return (command, args) => args[0] === "ps" ? "db kong inbucket" :
    Object.entries(bindings).map(([service, ports]) =>
      JSON.stringify({ name: "/supabase_" + service + "_" + target.projectId, labels, ports })).join("\n");
}

test("Docker ownership fails closed for absent or mismatched services", (t) => {
  const root = fixtureProject(t), target = prepareTestWorkspace(root);
  const peer = prepareTestWorkspace(root);
  assert.throws(() => assertDockerOwnership(target, dockerFixture(peer), { allowMissing: true }), /ownership/);
  assert.throws(() => assertDockerOwnership(target, () => ""), /missing/);
  assert.throws(() => assertDockerOwnership(target, (command, args) => args[0] === "ps" ? "container-id" : JSON.stringify({ "com.supabase.cli.project": "would-you-peek", "com.supabase.cli.workdir": root })), /ownership/);
  assert.throws(() => assertDockerOwnership(target, dockerFixture({ ...target, workspace: root })), /ownership/);
  for (const name of ["api", "db", "mail", "smtp", "pop3"]) {
    assert.throws(() => assertDockerOwnership(target, dockerFixture(target, { ...target.ports, [name]: 54321 })), /port/);
  }
  assert.equal(assertDockerOwnership(target, dockerFixture(target)).projectId, target.projectId);
});

test("a substituted public API stops verification before the first migration", async (t) => {
  const target = prepareTestWorkspace(fixtureProject(t));
  const fake = pipelineFakes(target);
  fake.options.environment = async () => ({ ...fixtureEnvironment(target), NEXT_PUBLIC_SUPABASE_URL: "http://127.0.0.1:54321" });
  await assert.rejects(runVerificationPipeline(target, fake.options), /assignment/);
  assert.deepEqual(fake.calls, []);
});

test("cleanup removes only the validated owned workspace", (t) => {
  const root = fixtureProject(t), first = prepareTestWorkspace(root), second = prepareTestWorkspace(root);
  assert.throws(() => cleanupTestWorkspace({ workspace: root }));
  cleanupTestWorkspace(first);
  assert.equal(existsSync(first.workspace), false);
  assert.equal(existsSync(second.workspace), true);
  assert.equal(readFileSync(join(root, ".next/sentinel"), "utf8"), "preserve");
});

test("the app receives public configuration without test administrator credentials", (t) => {
  const target = prepareTestWorkspace(fixtureProject(t));
  const env = applicationEnvironment({ ...fixtureEnvironment(target), WYP_MEDIA_VALIDATOR_TOKEN: "worker-only" });
  assert.equal(env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, "sb_publishable_test");
  assert.equal(env.NEXT_PUBLIC_APP_URL, "http://localhost:" + target.ports.app);
  assert.equal(Object.keys(env).some((key) => key.startsWith("SUPABASE_TEST_") || key.startsWith("WYP_TEST_")), false);
  assert.equal(env.WYP_MEDIA_VALIDATOR_TOKEN, undefined);
  const misconfigured = fixtureEnvironment(target);
  misconfigured.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = misconfigured.SUPABASE_TEST_SERVICE_ROLE_KEY;
  assert.throws(() => applicationEnvironment(misconfigured), /public/);
});

test("migration phases preserve the true M4, M5 and M6 boundaries before applying playlists", async (t) => {
  const root = fixtureProject(t);
  const mediaMigration = "20261120000100_video_assets.sql";
  writeFileSync(join(root, "supabase/migrations", mediaMigration), "-- media\n");
  const libraryMigration = "20261120000400_player_catalogue.sql";
  writeFileSync(join(root, "supabase/migrations", libraryMigration), "-- library\n");
  const playlistMigration = "20261121000100_creator_playlists.sql";
  writeFileSync(join(root, "supabase/migrations", playlistMigration), "-- playlists\n");
  const target = prepareTestWorkspace(root), calls = [];
  const cli = async (owned, args) => { assert.equal(owned.projectId, target.projectId); calls.push(args); };
  await applyPendingMigrations(target, { through: LAST_M4_MIGRATION, cli });
  assert.equal(existsSync(join(target.workspace, "supabase/migrations/20261118000100_new.sql")), true);
  assert.equal(existsSync(join(target.workspace, "supabase/migrations", mediaMigration)), false);
  assert.equal(existsSync(join(target.workspace, ".wyp-pending-migrations", mediaMigration)), true);
  await applyPendingMigrations(target, { through: LAST_M5_MIGRATION, cli });
  assert.equal(existsSync(join(target.workspace, "supabase/migrations", mediaMigration)), true);
  assert.equal(existsSync(join(target.workspace, ".wyp-pending-migrations", mediaMigration)), false);
  assert.equal(existsSync(join(target.workspace, "supabase/migrations", libraryMigration)), false);
  assert.equal(existsSync(join(target.workspace, ".wyp-pending-migrations", libraryMigration)), true);
  await applyPendingMigrations(target, { through: LAST_M6_MIGRATION, cli });
  assert.equal(existsSync(join(target.workspace, "supabase/migrations", libraryMigration)), true);
  assert.equal(existsSync(join(target.workspace, ".wyp-pending-migrations", libraryMigration)), false);
  assert.equal(existsSync(join(target.workspace, "supabase/migrations", playlistMigration)), false);
  assert.equal(existsSync(join(target.workspace, ".wyp-pending-migrations", playlistMigration)), true);
  await applyPendingMigrations(target, { cli });
  assert.equal(existsSync(join(target.workspace, "supabase/migrations", playlistMigration)), true);
  assert.equal(existsSync(join(target.workspace, ".wyp-pending-migrations", playlistMigration)), false);
  assert.deepEqual(calls, [["migration", "up"], ["migration", "up"], ["migration", "up"], ["migration", "up"]]);
  await assert.rejects(applyPendingMigrations(target, { through: "invalid", cli }), /boundary/);
});

function pipelineFakes(target, { failOn } = {}) {
  const calls = [];
  const step = (name) => { calls.push(name); if (name === failOn) throw new Error(`failure: ${name}`); };
  return { calls, options: {
    environment: async () => fixtureEnvironment(target),
    run: async (command, args) => step(args.includes("tests/migrations/milestone-4-preservation.test.mjs") ? "upgrade"
      : args.includes("tests/migrations/milestone-5-preservation.test.mjs") ? "media-upgrade"
      : args.includes("tests/migrations/milestone-6-preservation.test.mjs") ? "library-upgrade"
      : args.includes("tests/migrations/milestone-7-preservation.test.mjs") ? "playlist-upgrade"
      : args.includes("tests/migrations/session-end-preservation.test.mjs") ? "session-end-upgrade"
      : args.includes("tests/migrations/moderation-preservation.test.mjs") ? "moderation-upgrade"
      : args.includes("tests/migrations/milestone-10-preservation.test.mjs") ? "launch-upgrade"
      : args.includes("tests/migrations/backup-restore.test.mjs") ? "backup-restore" : args[1] ?? args[0]),
    cli: async (owned, args) => { assert.equal(owned.projectId, target.projectId); step(args.join(" ")); },
    startApp: async () => { step("start-app"); return "owned-process"; },
    stopApp: async (app) => { assert.equal(app, "owned-process"); step("stop-app"); },
    startWorker: async () => { step("start-worker"); return "owned-worker"; },
    stopWorker: async (worker) => { assert.equal(worker, "owned-worker"); step("stop-worker"); },
    configureCapabilities: () => step("configure-local-capabilities"),
    verifyHostedReadiness: () => step("verify-hosted-readiness"),
  } };
}

test("failed upgrade cannot be hidden by a reset or a passing later build", async (t) => {
  const target = prepareTestWorkspace(fixtureProject(t)), fake = pipelineFakes(target, { failOn: "upgrade" });
  await assert.rejects(runVerificationPipeline(target, fake.options), /failure: upgrade/);
  assert.equal(fake.calls.includes("db reset --yes"), false);
  assert.equal(fake.calls.includes("build"), false);
});

test("full verification includes upgrade before clean install and every required suite", async (t) => {
  const target = prepareTestWorkspace(fixtureProject(t)), fake = pipelineFakes(target);
  await runVerificationPipeline(target, fake.options);
  assert.ok(fake.calls.indexOf("upgrade") < fake.calls.indexOf("db reset --yes"));
  assert.ok(fake.calls.indexOf("upgrade") < fake.calls.indexOf("media-upgrade"));
  assert.ok(fake.calls.indexOf("media-upgrade") < fake.calls.indexOf("library-upgrade"));
  assert.ok(fake.calls.indexOf("library-upgrade") < fake.calls.indexOf("playlist-upgrade"));
  assert.ok(fake.calls.indexOf("playlist-upgrade") < fake.calls.indexOf("session-end-upgrade"));
  assert.ok(fake.calls.indexOf("session-end-upgrade") < fake.calls.indexOf("moderation-upgrade"));
  assert.ok(fake.calls.indexOf("moderation-upgrade") < fake.calls.indexOf("launch-upgrade"));
  assert.ok(fake.calls.indexOf("launch-upgrade") < fake.calls.indexOf("db reset --yes"));
  assert.ok(fake.calls.indexOf("db reset --yes") < fake.calls.indexOf("configure-local-capabilities"));
  assert.ok(fake.calls.indexOf("db reset --yes") < fake.calls.indexOf("verify-hosted-readiness"));
  assert.ok(fake.calls.indexOf("verify-hosted-readiness") < fake.calls.indexOf("configure-local-capabilities"));
  assert.ok(fake.calls.indexOf("verify-hosted-readiness") < fake.calls.indexOf("backup-restore"));
  assert.ok(fake.calls.indexOf("backup-restore") < fake.calls.indexOf("configure-local-capabilities"));
  assert.ok(fake.calls.indexOf("configure-local-capabilities") < fake.calls.indexOf("start-worker"));
  assert.ok(fake.calls.indexOf("scripts/generate-video-fixtures.mjs") < fake.calls.indexOf("start-worker"));
  for (const phase of ["db:seed:check", "db:types:check", "test", "test:db", "test:integration", "typecheck", "build", "test:http"]) assert.ok(fake.calls.includes(phase), phase);
  assert.deepEqual(fake.calls.slice(-2), ["stop-app", "stop-worker"]);
});

test("failed recovery rehearsal stops before enabling uploads or starting the app", async (t) => {
  const target = prepareTestWorkspace(fixtureProject(t)), fake = pipelineFakes(target, { failOn: "backup-restore" });
  await assert.rejects(runVerificationPipeline(target, fake.options), /failure: backup-restore/);
  assert.equal(fake.calls.includes("configure-local-capabilities"), false);
  assert.equal(fake.calls.includes("start-worker"), false);
  assert.equal(fake.calls.includes("build"), false);
});

test("HTTP failure propagates while stopping the exact app process", async (t) => {
  const target = prepareTestWorkspace(fixtureProject(t)), fake = pipelineFakes(target, { failOn: "test:http" });
  await assert.rejects(runVerificationPipeline(target, fake.options), /failure: test:http/);
  assert.deepEqual(fake.calls.slice(-2), ["stop-app", "stop-worker"]);
});

test("failed media upgrade prevents reset and worker startup", async (t) => {
  const target = prepareTestWorkspace(fixtureProject(t)), fake = pipelineFakes(target, { failOn: "media-upgrade" });
  await assert.rejects(runVerificationPipeline(target, fake.options), /failure: media-upgrade/);
  assert.ok(fake.calls.includes("upgrade"));
  assert.equal(fake.calls.includes("db reset --yes"), false);
  assert.equal(fake.calls.includes("start-worker"), false);
});

test("failed library preservation prevents reset and later passing suites", async (t) => {
  const target = prepareTestWorkspace(fixtureProject(t)), fake = pipelineFakes(target, { failOn: "library-upgrade" });
  await assert.rejects(runVerificationPipeline(target, fake.options), /failure: library-upgrade/);
  assert.ok(fake.calls.includes("media-upgrade"));
  assert.equal(fake.calls.includes("db reset --yes"), false);
  assert.equal(fake.calls.includes("start-worker"), false);
  assert.equal(fake.calls.includes("build"), false);
});

test("failed playlist preservation cannot be hidden by reset or passing suites", async (t) => {
  const target = prepareTestWorkspace(fixtureProject(t)), fake = pipelineFakes(target, { failOn: "playlist-upgrade" });
  await assert.rejects(runVerificationPipeline(target, fake.options), /failure: playlist-upgrade/);
  assert.ok(fake.calls.includes("library-upgrade"));
  assert.equal(fake.calls.includes("db reset --yes"), false);
  assert.equal(fake.calls.includes("start-worker"), false);
  assert.equal(fake.calls.includes("build"), false);
});

test("a failed integration suite stops the owned worker without starting the app", async (t) => {
  const target = prepareTestWorkspace(fixtureProject(t)), fake = pipelineFakes(target, { failOn: "test:integration" });
  await assert.rejects(runVerificationPipeline(target, fake.options), /failure: test:integration/);
  assert.equal(fake.calls.includes("start-app"), false);
  assert.equal(fake.calls.at(-1), "stop-worker");
});

test("failed session-ending preservation prevents reset and every later suite", async (t) => {
  const target = prepareTestWorkspace(fixtureProject(t)), fake = pipelineFakes(target, { failOn: "session-end-upgrade" });
  await assert.rejects(runVerificationPipeline(target, fake.options), /failure: session-end-upgrade/);
  assert.ok(fake.calls.includes("playlist-upgrade"));
  assert.equal(fake.calls.includes("db reset --yes"), false);
  assert.equal(fake.calls.includes("start-worker"), false);
  assert.equal(fake.calls.includes("build"), false);
});

test("an unexpectedly exited validator cannot be hidden by passing application checks", async (t) => {
  const target = prepareTestWorkspace(fixtureProject(t)), fake = pipelineFakes(target);
  let stopped = false;
  fake.options.startWorker = async () => ({ exitCode: 1, signalCode: null });
  fake.options.stopWorker = async () => { stopped = true; };
  await assert.rejects(runVerificationPipeline(target, fake.options), /stopped unexpectedly/);
  assert.equal(stopped, true);
  assert.equal(fake.calls.includes("build"), false);
});

test("failed moderation preservation prevents reset and later passing checks", async (t) => {
  const target = prepareTestWorkspace(fixtureProject(t)), fake = pipelineFakes(target, { failOn: "moderation-upgrade" });
  await assert.rejects(runVerificationPipeline(target, fake.options), /failure: moderation-upgrade/);
  assert.ok(fake.calls.includes("session-end-upgrade"));
  assert.equal(fake.calls.includes("db reset --yes"), false);
  assert.equal(fake.calls.includes("start-worker"), false);
  assert.equal(fake.calls.includes("build"), false);
});

test("worker cleanup still happens when stopping the app fails", async (t) => {
  const target = prepareTestWorkspace(fixtureProject(t)), fake = pipelineFakes(target, { failOn: "stop-app" });
  await assert.rejects(runVerificationPipeline(target, fake.options), /failure: stop-app/);
  assert.equal(fake.calls.at(-1), "stop-worker");
});

test("failed launch preservation stops before reset or local upload enabling", async (t) => {
  const target = prepareTestWorkspace(fixtureProject(t)), fake = pipelineFakes(target, { failOn: "launch-upgrade" });
  await assert.rejects(runVerificationPipeline(target, fake.options), /failure: launch-upgrade/);
  assert.ok(fake.calls.includes("moderation-upgrade"));
  assert.equal(fake.calls.includes("db reset --yes"), false);
  assert.equal(fake.calls.includes("configure-local-capabilities"), false);
});

test("sample rebuild omits backend configuration and interruption stops both apps", async t => {
  const target = prepareTestWorkspace(fixtureProject(t));
  const fake = pipelineFakes(target);
  const builds = [];
  await assert.rejects(runVerificationPipeline(target, {
    ...fake.options,
    profile: "sample",
    async run(command, args, options) {
      if (args[1] === "build") builds.push(options.env);
      return fake.options.run(command, args, options);
    },
    async review() { throw Error("interrupted"); },
  }), /interrupted/);
  assert.equal(builds.length, 2);
  assert.equal(builds[1].VERCEL_ENV, "preview");
  assert.ok(!Object.keys(builds[1]).some(key => key.includes("SUPABASE")));
  assert.deepEqual(fake.calls.slice(-6), ["test:http", "stop-app", "build", "start-app", "stop-app", "stop-worker"]);
});

test("a ticket review uses the running HTTP app and cancellation still tears it down", async (t) => {
  const target = prepareTestWorkspace(fixtureProject(t));
  const fake = pipelineFakes(target);
  const review = async () => {
    assert.equal(fake.calls.at(-1), "test:http");
    throw new Error("review interrupted");
  };
  await assert.rejects(runVerificationPipeline(target, { ...fake.options, review }), /review interrupted/);
  assert.deepEqual(fake.calls.slice(-2), ["stop-app", "stop-worker"]);
});
