import { lstatSync, readFileSync, realpathSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { execFileSync } from "node:child_process";

// Use aligned blocks so a single held port prevents another runner choosing the same set.
// Stay below the usual ephemeral range and away from development and browser-restricted ports.
export function testPorts(runId, attempt) {
  if (!UUID.test(runId) || !Number.isInteger(attempt) || attempt < 0 || attempt >= 32)
    throw new Error("Invalid disposable port assignment.");
  const base = 16000 + ((parseInt(runId.slice(0, 8), 16) + attempt) % 2000) * 8;
  return Object.freeze({
    shadow: base, api: base + 1, db: base + 2, studio: base + 3,
    mail: base + 4, smtp: base + 5, pop3: base + 6, app: base + 7,
  });
}

export const servicePorts = [
  ["api", "port", "api"], ["db", "port", "db"], ["db", "shadow_port", "shadow"],
  ["studio", "port", "studio"], ["local_smtp", "port", "mail"],
  ["local_smtp", "smtp_port", "smtp"], ["local_smtp", "pop3_port", "pop3"],
];

export const OWNER_FILE = ".wyp-test-owner.json";
// Cookies ignore ports. A separate hostname keeps browser QA from replacing the user's 127.0.0.1 cookies.
export const testApiOrigin = (ports) => `http://127.0.0.1:${ports.api}`;
export const testAppOrigin = (ports) => `http://localhost:${ports.app}`;
export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

export function testProjectId(runId) {
  if (!UUID.test(runId)) throw new Error("Invalid test run identifier.");
  // CLI 3 normalizes project IDs to at most 40 characters.
  return `wyp-test-${runId.slice(0, 31)}`;
}

export function localUrl(value, port) {
  const url = new URL(value);
  if (url.protocol !== "http:" || !["127.0.0.1", "localhost"].includes(url.hostname)
    || url.port !== String(port) || url.username || url.password
    || url.pathname !== "/" || url.search || url.hash) {
    throw new Error(`Expected a loopback service on port ${port}; other targets are refused.`);
  }
  return url.origin;
}

export function assertPublicKey(key) {
  if (typeof key !== "string" || !key)
    throw new Error("Local public API key unavailable.");
  if (key.startsWith("sb_publishable_")) return;
  try {
    if (
      JSON.parse(Buffer.from(key.split(".")[1], "base64url").toString("utf8"))
        .role === "anon"
    )
      return;
  } catch {
    /* Fail closed below. */
  }
  throw new Error(
    "Expected a public Supabase API key.",
  );
}

export function assertDisposableStatus(target, status) {
  const { db, mail } = target.ports;
  assertPublicKey(status.PUBLISHABLE_KEY || status.ANON_KEY);
  let database;
  try { database = new URL(status.DB_URL); }
  catch { throw new Error("Invalid disposable database address."); }
  if (status.API_URL !== testApiOrigin(target.ports)
    || (status.MAILPIT_URL ?? status.INBUCKET_URL) !== "http://127.0.0.1:" + mail
    || database.protocol !== "postgresql:" || database.hostname !== "127.0.0.1"
    || database.port !== String(db) || database.pathname !== "/postgres" || database.search || database.hash) {
    throw new Error("Supabase status does not match the disposable service assignment.");
  }
}

export function configValue(config, section, key) {
  let current = "";
  for (const line of config.split(/\r?\n/)) {
    const heading = line.trim().match(/^\[([^\]]+)\]$/);
    if (heading) { current = heading[1]; continue; }
    if (current !== section) continue;
    const field = line.match(/^\s*([a-z][a-z0-9_]*)\s*=\s*(.+?)\s*$/);
    if (field?.[1] === key) return JSON.parse(field[2]);
  }
  throw new Error(`Local configuration is missing ${section ? `${section}.` : ""}${key}.`);
}

/** A marker never authorizes cleanup outside its exact, non-symlink workspace. */
export function readDisposableWorkspace(rootPath, expected) {
  const workspace = realpathSync(rootPath);
  if (lstatSync(resolve(rootPath)).isSymbolicLink()) throw new Error("A test workspace cannot be a symlink.");
  const markerPath = join(workspace, OWNER_FILE);
  if (lstatSync(markerPath).isSymbolicLink()) throw new Error("A test marker cannot be a symlink.");
  const marker = JSON.parse(readFileSync(markerPath, "utf8"));
  if (Object.keys(marker).sort().join() !== "attempt,projectId,runId,schemaVersion,sourceRoot,workspace"
    || marker.schemaVersion !== 2 || !UUID.test(marker.runId)
    || marker.projectId !== testProjectId(marker.runId)
    || marker.workspace !== workspace || typeof marker.sourceRoot !== "string") {
    throw new Error("Invalid disposable test project identity.");
  }
  const sourceRoot = realpathSync(marker.sourceRoot);
  const expectedParent = join(sourceRoot, ".wyp-test-work");
  if (sourceRoot !== marker.sourceRoot || dirname(workspace) !== expectedParent
    || realpathSync(expectedParent) !== expectedParent
    || workspace !== join(expectedParent, marker.runId)) {
    throw new Error("Test workspace is outside its owned directory.");
  }
  const configPath = join(workspace, "supabase/config.toml");
  if (realpathSync(configPath) !== configPath) throw new Error("Disposable configuration cannot be a symlink.");
  const config = readFileSync(configPath, "utf8");
  if (configValue(config, "", "project_id") !== marker.projectId) {
    throw new Error("Disposable project configuration does not match its marker.");
  }
  const ports = testPorts(marker.runId, marker.attempt);
  if (expected && (expected.runId !== marker.runId || expected.projectId !== marker.projectId
    || expected.workspace !== workspace || expected.sourceRoot !== sourceRoot || expected.attempt !== marker.attempt
    || Object.keys(ports).some(name => expected.ports?.[name] !== ports[name]))) {
    throw new Error("Disposable workspace ownership or port assignment changed.");
  }
  for (const [section, key, name] of servicePorts) {
    if (configValue(config, section, key) !== ports[name]) throw new Error("Disposable project ports do not match its profile.");
  }
  const origin = testAppOrigin(ports);
  const redirects = configValue(config, "auth", "additional_redirect_urls");
  if (configValue(config, "auth", "site_url") !== origin || !Array.isArray(redirects)
    || redirects.length !== 1 || redirects[0] !== origin + "/auth/confirm") {
    throw new Error("Disposable authentication origin does not match its profile.");
  }
  return { ...marker, sourceRoot, workspace, ports, disposable: true };
}

export function assertDisposableTarget(env = process.env, cwd = process.cwd()) {
  if (!env.WYP_TEST_WORKSPACE || !env.WYP_TEST_RUN_ID || !env.WYP_TEST_PROJECT_ID) {
    throw new Error("Use npm run test:ci; publication tests require an owned disposable test project.");
  }
  const target = readDisposableWorkspace(env.WYP_TEST_WORKSPACE);
  if (target.workspace !== realpathSync(cwd) || target.runId !== env.WYP_TEST_RUN_ID
    || target.projectId !== env.WYP_TEST_PROJECT_ID) {
    throw new Error("Test process identity does not match its disposable workspace.");
  }
  const api = testApiOrigin(target.ports);
  const app = testAppOrigin(target.ports);
  if (env.SUPABASE_TEST_URL !== api || env.SUPABASE_TEST_MAIL_URL !== "http://127.0.0.1:" + target.ports.mail
    || env.SUPABASE_TEST_APP_URL !== app || (env.NEXT_PUBLIC_SUPABASE_URL !== undefined && env.NEXT_PUBLIC_SUPABASE_URL !== api)
    || (env.NEXT_PUBLIC_APP_URL !== undefined && env.NEXT_PUBLIC_APP_URL !== app)) {
    throw new Error("Test endpoints do not match the disposable assignment.");
  }
  return target;
}

export function readLocalProject(rootPath) {
  const root = realpathSync(rootPath);
  let hasMarker = false;
  try { lstatSync(join(root, OWNER_FILE)); hasMarker = true; } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
  if (hasMarker) return readDisposableWorkspace(root);
  // A missing marker must never turn a former disposable workspace into a normal project.
  if (root.split(/[\\/]/).includes(".wyp-test-work")) throw new Error("Disposable marker is missing.");
  const config = readFileSync(join(root, "supabase/config.toml"), "utf8");
  if (configValue(config, "", "project_id") !== "would-you-peek"
    || configValue(config, "api", "port") !== 54321 || configValue(config, "db", "port") !== 54322) {
    throw new Error("Expected the Would You Peek local development project.");
  }
  return { workspace: root, sourceRoot: root, projectId: "would-you-peek", disposable: false,
    ports: { api: 54321, db: 54322, mail: 54324, app: 3000 } };
}

/** Do not allow an inherited provider environment to retarget CLI or application commands. */
export function cleanChildEnvironment(env = process.env) {
  return Object.fromEntries(Object.entries(env).filter(([key]) =>
    !/^(SUPABASE_|WYP_|VERCEL_|TURNSTILE_|NEXT_PUBLIC_SUPABASE_|NEXT_PUBLIC_APP_URL$|NEXT_PUBLIC_TURNSTILE_|DATABASE_URL$|PG[A-Z_]+$)/.test(key)));
}

/** Never enable media merely because a database URL looks local. Prove container ownership too. */
function runLocalMaintenance(rootPath, filename, { execute = execFileSync, env = process.env } = {}) {
  const target = readLocalProject(rootPath), container = `supabase_db_${target.projectId}`;
  const options = { cwd: target.workspace, env: cleanChildEnvironment(env), encoding: "utf8",
    stdio: ["pipe", "pipe", "pipe"], maxBuffer: 1024 * 1024 };
  let labels;
  try { labels = JSON.parse(execute("docker", ["inspect", container, "--format", "{{json .Config.Labels}}"], options)); }
  catch { throw new Error("Cannot establish local database container ownership."); }
  if (labels?.["com.supabase.cli.project"] !== target.projectId
    || labels?.["com.supabase.cli.workdir"] !== target.workspace) {
    throw new Error("Local database container ownership does not match this project.");
  }
  const input = readFileSync(join(target.workspace, "supabase/maintenance", filename), "utf8");
  try { execute("docker", ["exec", "-i", container, "psql", "-U", "postgres", "-d", "postgres", "-X", "-q", "-v", "ON_ERROR_STOP=1"], { ...options, input }); }
  catch { throw new Error("Local source-capability maintenance failed; no remote target was used."); }
}

export function configureLocalCapabilities(rootPath, options) {
  return runLocalMaintenance(rootPath, "configure_local_capabilities.sql", options);
}

export function assertLocalHostedReady(rootPath, options) {
  return runLocalMaintenance(rootPath, "assert_hosted_ready.sql", options);
}
