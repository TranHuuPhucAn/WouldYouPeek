import { acquireCapacity, printCapacityStatus, recordPhase, releaseCapacity, retainCapacity, withRetainedRun } from "./ci-capacity.mjs";
import { recoverReview, ticketReview } from "./ticket-review/session.mjs";
import { execFileSync } from "node:child_process";
import { spawnSupervised, stopSupervised, waitForChildren } from "./ci-children.mjs";
import { randomUUID } from "node:crypto";
import { createServer } from "node:net";
import {
  cpSync, existsSync, lstatSync, mkdirSync, readFileSync, readdirSync,
  realpathSync, renameSync, rmSync, writeFileSync, openSync, closeSync,
} from "node:fs";
import { basename, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { cleanChildEnvironment, configureLocalCapabilities, assertLocalHostedReady, assertDisposableStatus, assertDisposableTarget, assertPublicKey, OWNER_FILE, readDisposableWorkspace, servicePorts, testPorts, testAppOrigin, testProjectId } from "./local-target.mjs";

const sourceDefault = fileURLToPath(new URL("../", import.meta.url));
export const LAST_M3_MIGRATION = "20261117000500";
export const LAST_M4_MIGRATION = "20261118000400";
export const LAST_M5_MIGRATION = "20261120000300";
export const LAST_M6_MIGRATION = "20261120000400";
const sourceEntries = ["src", "tests", "scripts", "public", "supabase", "docs", "README.md",
  "package.json", "package-lock.json", "next.config.ts", "postcss.config.mjs", "tsconfig.json", "vitest.config.ts", ".env.example"];

function testConfig(original, projectId, ports) {
  const origin = testAppOrigin(ports);
  const settings = new Map(servicePorts.map(([section, key, name]) => [section + "." + key, ports[name]]));
  settings.set(".project_id", projectId);
  settings.set("auth.site_url", origin);
  settings.set("auth.additional_redirect_urls", [origin + "/auth/confirm"]);
  settings.set("studio.enabled", false);
  let section = "";
  return original.replace(/^\[([^\]]+)\]$|^([a-z0-9_]+)\s*=.*$/gm, (line, heading, key) => {
    if (heading) { section = heading; return line; }
    const value = settings.get(section + "." + key);
    return value === undefined ? line : key + " = " + JSON.stringify(value);
  });
}

export function copyProjectSources(sourceRoot, workspace) {
  for (const name of sourceEntries) {
    const source = join(sourceRoot, name);
    if (!existsSync(source)) continue;
    cpSync(source, join(workspace, name), { recursive: true, filter(path) {
      const parts = relative(sourceRoot, path).split(/[\\/]/);
      if (parts.some((part) => [".git", "node_modules", ".next", ".temp", ".branches", ".wyp-test-work"].includes(part))) return false;
      if (basename(path).startsWith(".env") && basename(path) !== ".env.example") return false;
      if (lstatSync(path).isSymbolicLink()) throw new Error("Source snapshots cannot include symlinks.");
      return true;
    } });
  }
  const evidence = join(sourceRoot, "artifacts/vod-review");
  if (existsSync(evidence)) for (const name of readdirSync(evidence)) {
    if (!/^scenario-[\w.-]+\.jpg$/.test(name)) continue;
    const destination = join(workspace, "artifacts/vod-review", name);
    mkdirSync(join(workspace, "artifacts/vod-review"), { recursive: true });
    cpSync(join(evidence, name), destination);
  }
}

function createWorkspace(source) {
  const sourceRoot = realpathSync(source);
  const runId = randomUUID();
  const parent = join(sourceRoot, ".wyp-test-work");
  mkdirSync(parent, { recursive: true, mode: 0o700 });
  if (realpathSync(parent) !== parent) throw new Error("Disposable parent cannot be a symlink.");
  const workspace = join(parent, runId), projectId = testProjectId(runId);
  mkdirSync(workspace, { mode: 0o700 });
  return { workspace, sourceRoot, projectId, runId };
}

export function prepareTestWorkspace(source = sourceDefault, { baseline = true } = {}) {
  return snapshotWorkspace(createWorkspace(source), baseline);
}

function snapshotWorkspace({ workspace, sourceRoot, projectId, runId }, baseline) {
  copyProjectSources(sourceRoot, workspace);
  writeFileSync(join(workspace, "supabase/config.toml"), testConfig(readFileSync(join(sourceRoot, "supabase/config.toml"), "utf8"), projectId, testPorts(runId, 0)));
  writeFileSync(join(workspace, OWNER_FILE), JSON.stringify({ schemaVersion: 2, attempt: 0, sourceRoot, workspace, projectId, runId }), { mode: 0o600, flag: "wx" });
  const target = readDisposableWorkspace(workspace);
  if (baseline) stagePendingMigrations(target);
  return target;
}

export function refreshTestSources(target, { baseline = false } = {}) {
  const owned = readDisposableWorkspace(target.workspace, target);
  // Reconcile source-owned entries without removing CLI state or installed dependencies.
  for (const name of sourceEntries) {
    if (name === "supabase") {
      for (const entry of readdirSync(join(owned.workspace, name))) {
        if (![".temp", ".branches"].includes(entry)) rmSync(join(owned.workspace, name, entry), { recursive: true, force: true });
      }
    } else rmSync(join(owned.workspace, name), { recursive: true, force: true });
  }
  rmSync(join(owned.workspace, "artifacts/vod-review"), { recursive: true, force: true });
  rmSync(join(owned.workspace, ".wyp-pending-migrations"), { recursive: true, force: true });
  copyProjectSources(owned.sourceRoot, owned.workspace);
  writeFileSync(join(owned.workspace, "supabase/config.toml"), testConfig(readFileSync(join(owned.sourceRoot, "supabase/config.toml"), "utf8"), owned.projectId, owned.ports));
  if (baseline) stagePendingMigrations(owned);
  return readDisposableWorkspace(owned.workspace);
}

export function stagePendingMigrations(target) {
  const owned = readDisposableWorkspace(target.workspace, target);
  const directory = join(owned.workspace, "supabase/migrations"), pending = join(owned.workspace, ".wyp-pending-migrations");
  mkdirSync(pending, { recursive: true });
  for (const name of readdirSync(directory)) {
    if (/^\d{14}_[\w-]+\.sql$/.test(name) && name.slice(0, 14) > LAST_M3_MIGRATION) renameSync(join(directory, name), join(pending, name));
  }
}

const bindFailure = /EADDRINUSE|address already in use|port is already allocated|ports? (?:\d+ )?(?:is |are )?(?:already in use|not available)/i;

export async function runTestCommand(command, args, { cwd, env = cleanChildEnvironment(), capture = false, input, signal, detectBindFailure = false } = {}) {
  signal?.throwIfAborted();
  return new Promise((resolvePromise, reject) => {
    const child = spawnSupervised(command, args, { cwd, env, stdio: [input === undefined ? "ignore" : "pipe", capture ? "pipe" : "inherit", detectBindFailure ? "pipe" : "inherit"] });
    const abort = () => stopSupervised(child);
    signal?.addEventListener("abort", abort, { once: true });
    let diagnostic = "";
    child.stderr?.on("data", chunk => {
      diagnostic = (diagnostic + chunk).slice(-16384);
      process.stderr.write(chunk);
    });
    let output = "";
    child.stdout?.on("data", (chunk) => {
      output += chunk;
      if (output.length > 20 * 1024 * 1024) abort();
    });
    if (input !== undefined) child.stdin.end(input);
    child.on("error", () => reject(new Error(`Could not start ${basename(command)}.`)));
    child.on("close", (code, exitSignal) => {
      signal?.removeEventListener("abort", abort);
      if (signal?.aborted) reject(signal.reason);
      else if (code === 0) resolvePromise(output);
      else if (detectBindFailure && bindFailure.test(diagnostic))
        reject(Object.assign(new Error("Supabase could not bind an assigned port."), { code: "EADDRINUSE" }));
      else reject(new Error(`${basename(command)} ${args[0] ?? ""} failed (${exitSignal ?? code}).`));
    });
  });
}

export async function runCli(target, args, { capture = true, signal } = {}) {
  const owned = readDisposableWorkspace(target.workspace, target);
  const localBinary = join(owned.workspace, "node_modules/.bin/supabase");
  const binary = existsSync(localBinary) ? localBinary : join(owned.sourceRoot, "node_modules/.bin/supabase");
  if (args.some((arg) => /^(--remote|--all|--workdir|--project-id)(=|$)/.test(arg))) throw new Error("Test commands cannot override their target.");
  if (["migration", "db"].includes(args[0])) assertDockerOwnership(owned);
  return runTestCommand(binary, args, { cwd: owned.workspace, capture, signal, detectBindFailure: args[0] === "start" });
}

// Binding is the cross-process claim. Keep inactive services bound so the block stays
// reserved even while Docker or Next takes over its individual ports.
async function reservePorts(target) {
  const sockets = new Map();
  function release(...names) {
    for (const name of names) {
      sockets.get(name)?.close();
      sockets.delete(name);
    }
  }
  async function bind(name, port, host) {
    const server = createServer(socket => socket.destroy());
    await new Promise((resolve, reject) => {
      server.once("error", reject);
      server.listen(port, host, resolve);
    });
    sockets.set(name, server);
  }
  try {
    for (const [name, port] of Object.entries(target.ports)) await bind(name, port, "127.0.0.1");
    // localhost can resolve to either address. Exclude an existing IPv6 listener too.
    try { await bind("appV6", target.ports.app, "::1"); }
    catch (error) {
      if (!["EAFNOSUPPORT", "EADDRNOTAVAIL"].includes(error.code)) throw error;
    }
    return {
      releaseDocker: () => release("api", "db", "mail", "smtp", "pop3"),
      releaseApp: () => release("app"),
      close: () => release(...sockets.keys()),
    };
  } catch (error) {
    release(...sockets.keys());
    throw error;
  }
}

function nextAssignment(target) {
  const { workspace, sourceRoot, runId, projectId, schemaVersion, attempt } = readDisposableWorkspace(target.workspace, target);
  const ports = testPorts(runId, attempt + 1);
  const config = join(workspace, "supabase/config.toml");
  writeFileSync(config, testConfig(readFileSync(config, "utf8"), projectId, ports));
  writeFileSync(join(workspace, OWNER_FILE), JSON.stringify({ schemaVersion, attempt: attempt + 1, sourceRoot, workspace, projectId, runId }));
  return readDisposableWorkspace(workspace);
}

export function assertDockerOwnership(target, execute = execFileSync, { allowMissing = false } = {}) {
  const owned = readDisposableWorkspace(target.workspace, target);
  const options = { encoding: "utf8", env: cleanChildEnvironment() };
  const ids = execute("docker", ["ps", "-aq", "--filter", "label=com.supabase.cli.project=" + owned.projectId], options)
    .trim().split(/\s+/).filter(Boolean);
  if (!ids.length) {
    if (allowMissing) return owned;
    throw new Error("Disposable Docker services are missing; refusing to assume a target.");
  }
  // Inspect only public metadata. Full container configuration includes credentials.
  const format = '{"name":{{json .Name}},"labels":{{json .Config.Labels}},"ports":{{json .NetworkSettings.Ports}}}';
  const rows = execute("docker", ["inspect", "--format", format, ...ids], options).trim().split("\n");
  const bindings = new Map();
  for (const row of rows) {
    const { name, labels, ports } = JSON.parse(row);
    if (labels?.["com.supabase.cli.project"] !== owned.projectId || labels?.["com.supabase.cli.workdir"] !== owned.workspace
      || !name?.endsWith("_" + owned.projectId)) throw new Error("Docker resource ownership does not match this test run.");
    bindings.set(name, ports);
  }
  if (bindings.size !== ids.length) throw new Error("Incomplete Docker ownership inspection.");
  for (const [service, internal, key] of [
    ["db", 5432, "db"], ["kong", 8000, "api"], ["inbucket", 8025, "mail"],
    ["inbucket", 1025, "smtp"], ["inbucket", 1110, "pop3"],
  ]) {
    const published = bindings.get("/supabase_" + service + "_" + owned.projectId)?.[internal + "/tcp"];
    if (!published?.length && allowMissing) continue; // A partial start may have stopped containers.
    if (!published?.some(binding => ["127.0.0.1", "0.0.0.0"].includes(binding.HostIp))
      || published.some(binding => binding.HostPort !== String(owned.ports[key]))) {
      throw new Error("Docker port binding does not match the disposable assignment.");
    }
  }
  return owned;
}

export async function startTestStack(target, { signal } = {}) {
  readDisposableWorkspace(target.workspace, target);
  await runCli(target, ["start"], { signal });
  assertDockerOwnership(target);
  const { api, db, mail } = target.ports;
  console.log(`[verify] ${target.projectId} ready. API ${api}, database ${db}, inbox ${mail}, app ${testAppOrigin(target.ports)}`);
}

export async function readTestEnvironment(target) {
  const owned = assertDockerOwnership(target);
  const status = JSON.parse(await runCli(owned, ["status", "-o", "json"]));
  assertDisposableStatus(owned, status);
  const api = status.API_URL, mail = status.MAILPIT_URL ?? status.INBUCKET_URL;
  const key = status.PUBLISHABLE_KEY || status.ANON_KEY;
  if (!key || !status.SERVICE_ROLE_KEY) throw new Error("Disposable credentials are unavailable.");
  const app = testAppOrigin(owned.ports);
  return {
    ...cleanChildEnvironment(), WYP_DEPLOYMENT_MODE: "local", WYP_TEST_WORKSPACE: owned.workspace, WYP_TEST_RUN_ID: owned.runId,
    WYP_TEST_PROJECT_ID: owned.projectId, SUPABASE_TEST_URL: api, SUPABASE_TEST_MAIL_URL: mail,
    SUPABASE_TEST_APP_URL: app, SUPABASE_TEST_PUBLISHABLE_KEY: key, SUPABASE_TEST_SERVICE_ROLE_KEY: status.SERVICE_ROLE_KEY,
    NEXT_PUBLIC_SUPABASE_URL: api, NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: key, NEXT_PUBLIC_APP_URL: app,
  };
}

export function applicationEnvironment(testEnv, profile = "connected") {
  if (profile === "sample") return {
    ...cleanChildEnvironment(testEnv), VERCEL_ENV: "preview", VERCEL_GIT_COMMIT_REF: "review/sample",
  };
  assertPublicKey(testEnv.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY);
  return { ...cleanChildEnvironment(testEnv), WYP_DEPLOYMENT_MODE: "local", NEXT_PUBLIC_SUPABASE_URL: testEnv.NEXT_PUBLIC_SUPABASE_URL,
    NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: testEnv.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
    NEXT_PUBLIC_APP_URL: testEnv.NEXT_PUBLIC_APP_URL,
    ...(profile === "hosted" ? { WYP_REVIEW_HOSTED: "1" } : {}) };
}

export async function applyPendingMigrations(target, { through, cli = runCli } = {}) {
  const owned = readDisposableWorkspace(target.workspace, target);
  if (through !== undefined && !/^\d{14}$/.test(through)) throw new Error("Invalid migration boundary.");
  const pending = join(owned.workspace, ".wyp-pending-migrations");
  if (existsSync(pending)) for (const name of readdirSync(pending)) {
    if (!/^\d{14}_[\w-]+\.sql$/.test(name)) throw new Error("Unexpected pending migration file.");
    if (through !== undefined && name.slice(0, 14) > through) continue;
    renameSync(join(pending, name), join(owned.workspace, "supabase/migrations", name));
  }
  // Migration diagnostics contain schema statements, not captured status credentials.
  // Keep the actual SQL failure visible instead of reducing it to a CLI exit code.
  await cli(owned, ["migration", "up"], { capture: false });
}

export async function stopTestStack(target) {
  const owned = assertDockerOwnership(target, execFileSync, { allowMissing: true });
  const localBinary = join(owned.workspace, "node_modules/.bin/supabase");
  const binary = existsSync(localBinary) ? localBinary : join(owned.sourceRoot, "node_modules/.bin/supabase");
  await runTestCommand(binary, ["stop", "--project-id", owned.projectId, "--no-backup"], { cwd: owned.workspace, capture: true });
  console.log("[verify] Removed only this run's disposable Supabase services and volumes.");
}

function dockerDaemon() {
  const id = execFileSync("docker", ["info", "--format", "{{.ID}}"], {
    encoding: "utf8", env: cleanChildEnvironment(),
  }).trim();
  if (!id || id === "<no value>") throw new Error("Cannot identify the Docker daemon.");
  return id;
}

function projectResources(target) {
  const filter = "label=com.supabase.cli.project=" + target.projectId;
  function list(...args) {
    return execFileSync("docker", [...args, "--filter", filter], {
      encoding: "utf8", env: cleanChildEnvironment(),
    }).trim().split(/\s+/).filter(Boolean);
  }
  return {
    containers: list("ps", "-aq"),
    volumes: list("volume", "ls", "-q"),
    networks: list("network", "ls", "--format", "{{.Name}}"),
  };
}

async function releaseRetainedRun(runId, { workspace, attempt }) {
  const target = readDisposableWorkspace(workspace);
  const marker = join(workspace, ".wyp-kept");
  if (target.runId !== runId || target.workspace !== workspace || target.attempt !== attempt
    || !lstatSync(marker).isFile()) {
    throw new Error("Cannot verify retained workspace ownership.");
  }
  const daemon = readFileSync(marker, "utf8");
  if (daemon !== "no-start" && daemon !== dockerDaemon())
    throw new Error("Docker daemon does not match the retained run.");
  await waitForChildren(workspace);
  await removeProject(target, daemon);
  readDisposableWorkspace(workspace, target);
}

async function recoverResources(target, daemon) {
  await waitForChildren(target.workspace);
  if (daemon === null) return;
  if (daemon !== dockerDaemon()) throw new Error("Docker daemon changed.");
  await recoverReview(target, runTestCommand);
  await removeProject(target, daemon);
}

async function removeProject(target, daemon) {
  const { containers, volumes, networks } = projectResources(target);
  const allowedVolumes = ["supabase_db_" + target.projectId, "supabase_storage_" + target.projectId];
  if (volumes.some(name => !allowedVolumes.includes(name))
    || networks.some(name => name !== "supabase_network_" + target.projectId)) {
    throw new Error("Cannot verify Docker resource ownership.");
  }
  // Installation may have failed before Supabase was even installed.
  if (containers.length || volumes.length || networks.length) {
    if (daemon === "no-start") throw new Error("Unexpected Docker resources for an unstarted run.");
    await stopTestStack(target);
    if (Object.values(projectResources(target)).some(resources => resources.length))
      throw new Error("Disposable Docker resources remain.");
  }
}

export function cleanupTestWorkspace(target, registryDirectory) {
  const owned = readDisposableWorkspace(target.workspace, target);
  const kept = existsSync(join(owned.workspace, ".wyp-kept"));
  if (kept) {
    // Manual cleanup can be called independently of stopTestStack.
    if (Object.values(projectResources(owned)).some(resources => resources.length))
      throw new Error("Stop the kept Supabase project before removing its workspace.");
  }
  rmSync(owned.workspace, { recursive: true, force: false });
  if (kept) releaseCapacity(owned, registryDirectory);
}

class AppPortConflict extends Error {}

export async function startTestApp(target, env, { signal, reviewReads, profile } = {}) {
  signal?.throwIfAborted();
  readDisposableWorkspace(target.workspace, target);
  assertDisposableTarget(env, target.workspace);
  const logPath = join(target.workspace, ".wyp-server.log"), fd = openSync(logPath, "w", 0o600);
  // Next normalizes loopback to localhost in proxy rewrites. Match the server's
  // origin so sample routes stay internal and keep the reserved IPv4 listener.
  const sample = profile === "sample";
  const app = spawnSupervised(process.execPath, [
    ...(sample ? ["--dns-result-order=ipv4first"] : []),
    join(target.workspace, "node_modules/next/dist/bin/next"), "start",
    "--hostname", sample ? "localhost" : "127.0.0.1", "--port", String(target.ports.app)],
    { cwd: target.workspace, env: { ...applicationEnvironment(env, profile), ...(reviewReads ? { WYP_REVIEW_READS: "1" } : {}) }, stdio: ["ignore", fd, fd] });
  closeSync(fd);
  let failed = false;
  app.once("error", () => { failed = true; });
  try {
    const deadline = Date.now() + 60_000;
    while (Date.now() < deadline) {
      signal?.throwIfAborted();
      // Next emits Ready from its listening callback. Never probe a port until our child owns it.
      const startup = readFileSync(logPath, "utf8");
      if (failed || app.exitCode !== null || app.signalCode !== null) {
        if (startup.includes("EADDRINUSE")) throw new AppPortConflict("Next could not bind its assigned port.");
        throw new Error("The disposable production app exited before readiness.");
      }
      if (startup.includes("Ready in ")) {
        try {
          const path = sample ? "/creator/videos" : "/api/challenges";
          const response = await fetch(`http://127.0.0.1:${target.ports.app}${path}`,
            { signal: AbortSignal.timeout(1500), redirect: "error" });
          if (response.ok && (sample ? (await response.text()).includes("This feature needs a connected workspace")
            : (await response.json()).challenges?.length === 3)) return app;
        } catch { /* App is still starting. */ }
      }
      await new Promise((done) => setTimeout(done, 250));
    }
    throw new Error("The disposable production app did not become ready.");
  } catch (error) { await stopTestApp(app); throw error; }
}

export async function stopTestApp(app) {
  if (!app || app.exitCode !== null || app.signalCode !== null) return;
  const exited = new Promise((done) => app.once("exit", done));
  stopSupervised(app);
  await exited;
}

export async function startTestMediaWorker(target, env, { signal } = {}) {
  const owned = readDisposableWorkspace(target.workspace, target);
  const options = { cwd: owned.workspace, env, signal };
  await runTestCommand("npm", ["run", "media:setup"], options);
  await runTestCommand("npm", ["run", "media:check"], options);
  const fd = openSync(join(owned.workspace, ".wyp-media-worker.log"), "a", 0o600);
  const worker = spawnSupervised(process.execPath, [join(owned.workspace, "scripts/local-media-worker.mjs"), "worker"],
    { cwd: owned.workspace, env: applicationEnvironment(env), stdio: ["ignore", "pipe", fd] });
  closeSync(fd);
  const abort = () => stopSupervised(worker);
  signal?.addEventListener("abort", abort, { once: true });
  try {
    await new Promise((done, fail) => {
      let output = "";
      const timer = setTimeout(() => fail(new Error("The disposable media validator did not become ready.")), 30_000);
      const cleanup = () => { clearTimeout(timer); worker.stdout.off("data", ready); worker.off("error", error); worker.off("exit", exited); };
      const error = () => { cleanup(); fail(new Error("Could not start the disposable media validator.")); };
      const exited = () => { cleanup(); fail(new Error("The disposable media validator exited before readiness.")); };
      const ready = (chunk) => {
        output = (output + chunk).slice(-4096);
        if (output.includes("[media] Validator ready")) { cleanup(); done(); }
      };
      worker.stdout.on("data", ready); worker.once("error", error); worker.once("exit", exited);
    });
    worker.stdout.resume();
    return worker;
  } catch (error) { await stopTestApp(worker); throw error; }
  finally { signal?.removeEventListener("abort", abort); }
}

function assertMediaWorkerRunning(worker) {
  if (worker && typeof worker === "object" && (worker.exitCode !== null || worker.signalCode !== null))
    throw new Error("The disposable media validator stopped unexpectedly.");
}

/** The upgrade check is a required phase before resetting the disposable database. */
export async function runVerificationPipeline(target, {
  run = runTestCommand, environment = readTestEnvironment, cli = runCli,
  startApp = startTestApp, stopApp = stopTestApp, releaseApp,
  startWorker = startTestMediaWorker, stopWorker = stopTestApp, signal, review, profile = "connected",
  configureCapabilities = configureLocalCapabilities,
  verifyHostedReadiness = assertLocalHostedReady,
} = {}) {
  const owned = readDisposableWorkspace(target.workspace, target);
  const env = await environment(owned);
  assertDisposableTarget(env, owned.workspace);
  const options = { cwd: owned.workspace, env, signal };
  const appEnv = applicationEnvironment(env);
  if (review) appEnv.NEXT_PUBLIC_REVIEW_CREATION = "1";
  await run(process.execPath, ["--test", "tests/scripts/*.test.mjs"], options);
  console.log("[verify] Checking preservation of milestone-three accounts and sessions.");
  await run(process.execPath, ["tests/migrations/milestone-4-preservation.test.mjs"], options);
  console.log("[verify] Checking preservation of milestone-four creator drafts, reviews and published sessions.");
  await run(process.execPath, ["tests/migrations/milestone-5-preservation.test.mjs"], options);
  console.log("[verify] Checking preservation of milestone-five uploads, immutable content and saved sessions.");
  await run(process.execPath, ["tests/migrations/milestone-6-preservation.test.mjs"], options);
  console.log("[verify] Checking preservation of milestone-six accounts, player identities, uploads and saved practice.");
  await run(process.execPath, ["tests/migrations/milestone-7-preservation.test.mjs"], options);
  console.log("[verify] Checking preservation of existing practice before session ending.");
  await run(process.execPath, ["tests/migrations/session-end-preservation.test.mjs"], options);
  console.log("[verify] Checking preservation of saved decisions before scenario reporting and operator visibility.");
  await run(process.execPath, ["tests/migrations/moderation-preservation.test.mjs"], options);
  console.log("[verify] Checking preserved local data and hosted source restrictions before launch.");
  await run(process.execPath, ["tests/migrations/milestone-10-preservation.test.mjs"], options);
  await applyPendingMigrations(owned, { cli });
  await cli(owned, ["db", "reset", "--yes"], { signal });
  verifyHostedReadiness(owned.workspace);
  console.log("[verify] Rehearsing encrypted backup and recovery in owned scratch databases.");
  await run(process.execPath, ["tests/migrations/backup-restore.test.mjs"], options);
  configureCapabilities(owned.workspace);
  await run(process.execPath, ["scripts/generate-video-fixtures.mjs"], options);
  let app, worker;
  try {
    worker = await startWorker(owned, env, { signal });
    for (const script of ["db:seed:check", "db:types:check", "test", "test:db", "test:integration", "typecheck", "build"]) {
      assertMediaWorkerRunning(worker);
      console.log(`[verify] ${script}`);
      await run("npm", ["run", script], { cwd: owned.workspace, signal, env: script === "build" ? appEnv : env });
    }
    assertMediaWorkerRunning(worker);
    releaseApp?.();
    app = await startApp(owned, env, { signal, reviewReads: Boolean(review) });
    await run("npm", ["run", "test:http"], options);
    if (review && profile !== "connected") {
      await stopApp(app);
      app = undefined;
      console.log("[review] Building local profile", profile);
      await run("npm", ["run", "build"], { ...options, env: applicationEnvironment(env, profile) });
      app = await startApp(owned, env, { signal, profile, reviewReads: profile !== "sample" });
    }
    if (review) await review(owned, env, { signal, run });
    assertMediaWorkerRunning(worker);
  } finally {
    try { if (app) await stopApp(app); }
    finally { if (worker) await stopWorker(worker); }
  }
}

export async function runFullVerification(source = sourceDefault, {
  keep = false, signal, ticket, profile = "connected", review = ticket === undefined ? undefined : ticketReview(ticket, profile),
  registryDirectory, install = runTestCommand, identifyDaemon = dockerDaemon,
  startStack = startTestStack, stopStack = stopTestStack, verify = runVerificationPipeline,
} = {}) {
  signal?.throwIfAborted();
  const request = createWorkspace(source);
  console.log(`[verify] Isolated workspace: ${request.workspace}`);
  let target;
  try {
    await acquireCapacity(request, () => {
      target = snapshotWorkspace(request, true);
    }, signal, registryDirectory, recoverResources);
  } catch (error) {
    rmSync(request.workspace, { recursive: true, force: true });
    throw error;
  }
  let reservation, started = false, succeeded = false, daemon = "no-start";
  try {
    await install("npm", ["ci", "--prefer-offline"], { cwd: target.workspace, signal });
    for (;;) {
      signal?.throwIfAborted();
      let stackReady = false;
      try {
        reservation = await reservePorts(target);
        daemon = identifyDaemon();
        recordPhase(target, "starting", registryDirectory, daemon);
        reservation.releaseDocker();
        started = true; // A failed start may still have created owned resources.
        await startStack(target, { signal });
        stackReady = true;
        await verify(target, { signal, review, profile, releaseApp: reservation.releaseApp });
        succeeded = true;
        console.log("[verify] All isolated verification phases passed.");
        return target;
      } catch (error) {
        if (signal?.aborted || (stackReady ? !(error instanceof AppPortConflict) : error.code !== "EADDRINUSE")) throw error;
        if (started) {
          await stopStack(target);
          started = false;
        }
        if (error instanceof AppPortConflict) stagePendingMigrations(target);
        console.log("[verify] Port occupied. Retrying with a new assignment.");
        reservation?.close();
        recordPhase(target, "reassigning", registryDirectory);
        target = nextAssignment(target);
        recordPhase(target, "waiting", registryDirectory);
      }
    }
  } finally {
    const retain = keep && !signal?.aborted;
    try {
      await waitForChildren(target.workspace);
      if (started && review && !retain) {
        if (daemon !== dockerDaemon()) throw new Error("Docker daemon changed during review.");
        await recoverReview(target, runTestCommand);
      }
      if (started && !retain) await stopStack(target);
    } finally {
      reservation?.close();
    }
    if (retain) {
      writeFileSync(join(target.workspace, ".wyp-kept"), daemon, { flag: "wx" });
      retainCapacity(target, registryDirectory);
      console.log(`[verify] Retained ${target.runId}. Release with npm run test:ci -- --release ${target.runId}`);
    } else {
      if (!succeeded) {
        for (const name of [".wyp-server.log", ".wyp-media-worker.log"]) {
          const log = join(target.workspace, name);
          if (!existsSync(log)) continue;
          const evidence = join(target.sourceRoot, "test-results", `milestone-7-${target.runId}`);
          mkdirSync(evidence, { recursive: true });
          // These services must redact credentials; preserve only bounded diagnostics.
          writeFileSync(join(evidence, name.slice(1)), readFileSync(log, "utf8").slice(-100_000), { mode: 0o600 });
        }
      }
      readDisposableWorkspace(target.workspace, target);
      recordPhase(target, "removing", registryDirectory);
      cleanupTestWorkspace(target, registryDirectory);
      releaseCapacity(target, registryDirectory);
    }
  }
}

/** Cancellation stops owned children, then allows the normal finally blocks to clean up. */
export async function withVerificationSignals(run) {
  const controller = new AbortController();
  const interrupt = (name) => controller.abort(new Error(`Verification cancelled by ${name}.`));
  const sigint = () => interrupt("SIGINT"), sigterm = () => interrupt("SIGTERM");
  const sighup = () => interrupt("SIGHUP");
  process.on("SIGHUP", sighup);
  process.on("SIGINT", sigint); process.on("SIGTERM", sigterm);
  try {
    const result = await run(controller.signal);
    controller.signal.throwIfAborted();
    return result;
  } finally {
    process.off("SIGHUP", sighup);
    process.off("SIGINT", sigint); process.off("SIGTERM", sigterm);
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const args = process.argv.slice(2);
    if (args.length === 1 && args[0] === "--status") {
      printCapacityStatus();
    } else if (args.length === 2 && args[0] === "--release") {
      await withRetainedRun(args[1], run => releaseRetainedRun(args[1], run));
    } else {
      let ticket;
      if ((args.length === 2 || (args.length === 4 && args[2] === "--profile")) && args[0] === "--review") {
        ticket = args[1];
      } else if (args.length && !(args.length === 1 && args[0] === "--keep")) {
        throw new Error("Use npm run test:ci, optionally with -- --keep, -- --status, -- --release <run-id> or -- --review <ticket.md> [--profile connected|hosted|sample].");
      }
      await withVerificationSignals((signal) => runFullVerification(sourceDefault, { signal, ticket, profile: args[3], keep: args[0] === "--keep" }));
    }
  } catch (error) { console.error(error.message); process.exitCode = 1; }
}
