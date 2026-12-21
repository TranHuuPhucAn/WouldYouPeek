import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseLocalCommand, runLocalCommand } from "../../scripts/local-supabase.mjs";
import { localUrl, cleanChildEnvironment, configureLocalCapabilities } from "../../scripts/local-target.mjs";
import { fixtureProject, fixtureStatus } from "./helpers.mjs";
import { prepareTestWorkspace } from "../../scripts/local-test-stack.mjs";

test("only documented local commands with no target overrides are accepted", () => {
  for (const args of [[], ["migrate", "--remote"], ["reset", "--all"], ["migrate", "--workdir", "/tmp"], ["arbitrary"]]) {
    assert.throws(() => parseLocalCommand(args));
  }
  assert.equal(parseLocalCommand(["migrate"]), "migrate");
});

test("loopback target validation rejects remote, ambiguous and wrong-port endpoints", () => {
  for (const value of ["https://example.supabase.co", "http://127.0.0.1:54321@evil.test", "http://localhost:54322", "https://localhost:54321", "http://127.0.0.1:54321/path", "http://127.0.0.1:54321/?x=1", "http://127.0.0.1:54321/#x"]) {
    assert.throws(() => localUrl(value, 54321));
  }
  assert.equal(localUrl("http://127.0.0.1:54321", 54321), "http://127.0.0.1:54321");
});

test("additive migrate validates the project and status before invoking the local CLI", (t) => {
  const root = fixtureProject(t), calls = [];
  runLocalCommand("migrate", { root, log() {}, execute(command, args, options) {
    calls.push(args);
    assert.equal(options.cwd, root);
    if (command === "docker") {
      if (args[0] === "inspect") return JSON.stringify({ "com.supabase.cli.project": "would-you-peek", "com.supabase.cli.workdir": root });
      assert.match(options.input, /owned local capability/);
      return "";
    }
    assert.ok(command.endsWith("node_modules/.bin/supabase"));
    return args[0] === "status" ? JSON.stringify({ API_URL: "http://127.0.0.1:54321" }) : "";
  } });
  assert.deepEqual(calls.slice(0, 2), [["status", "-o", "json"], ["migration", "up"]]);
  assert.equal(calls[2][0], "inspect");
  assert.equal(calls[3][0], "exec");
});

test("a bad status target cannot apply migrations", (t) => {
  const root = fixtureProject(t), calls = [];
  assert.throws(() => runLocalCommand("migrate", { root, execute(command, args) {
    calls.push(args); return JSON.stringify({ API_URL: "https://production.supabase.co" });
  } }));
  assert.equal(calls.length, 1);
});

test("wrong local project identity is rejected before any CLI command", (t) => {
  const root = fixtureProject(t), config = join(root, "supabase/config.toml");
  writeFileSync(config, readFileSync(config, "utf8").replace('"would-you-peek"', '"some-other-project"'));
  let called = false;
  assert.throws(() => runLocalCommand("migrate", { root, execute() { called = true; } }));
  assert.equal(called, false);
});

test("publication/database test commands never target the user's normal project", (t) => {
  const root = fixtureProject(t);
  for (const command of ["integration", "http", "test-db"]) {
    let called = false;
    assert.throws(() => runLocalCommand(command, { root, execute() { called = true; } }), /test:ci/);
    assert.equal(called, false);
  }
});

test("environment output preserves unrelated settings and contains no administrator key", (t) => {
  const root = fixtureProject(t);
  runLocalCommand("env", { root, log() {}, execute() { return JSON.stringify({ API_URL: "http://127.0.0.1:54321", PUBLISHABLE_KEY: "public-placeholder", SERVICE_ROLE_KEY: "private-placeholder" }); } });
  const value = readFileSync(join(root, ".env.local"), "utf8");
  assert.match(value, /PRIVATE_TEST_SENTINEL=do-not-copy/);
  assert.match(value, /NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=public-placeholder/);
  assert.match(value, /WYP_DEPLOYMENT_MODE=local/);
  assert.doesNotMatch(value, /private-placeholder|SERVICE_ROLE_KEY/);
});

test("provider target and credential environment cannot leak into CLI defaults", () => {
  const env = cleanChildEnvironment({ PATH: "/bin", SUPABASE_ACCESS_TOKEN: "secret", SUPABASE_DB_URL: "remote", DATABASE_URL: "remote", PGPASSWORD: "secret", PGSERVICEFILE: "remote", WYP_TEST_WORKSPACE: "other", NEXT_PUBLIC_APP_URL: "wrong", WYP_DEPLOYMENT_MODE: "hosted", WYP_RELEASE_ENVIRONMENT: "production", WYP_HOSTED_ACCESS_TOKEN: "secret", WYP_TURNSTILE_SITE_KEY: "cloud", VERCEL_ENV: "production" });
  assert.deepEqual(env, { PATH: "/bin" });
});

test("capability setup refuses mismatched Docker ownership before SQL", (t) => {
  const root = fixtureProject(t), calls = [];
  assert.throws(() => configureLocalCapabilities(root, { execute(command, args) {
    calls.push(args); return JSON.stringify({ "com.supabase.cli.project": "would-you-peek", "com.supabase.cli.workdir": "/another/project" });
  } }), /ownership/);
  assert.equal(calls.length, 1);
});

test("another service address cannot authorize a disposable reset", (t) => {
  const target = prepareTestWorkspace(fixtureProject(t));
  const status = fixtureStatus(target);
  for (const patch of [
    { API_URL: status.API_URL.replace("127.0.0.1", "localhost") },
    { DB_URL: status.DB_URL.replace(String(target.ports.db), "54322") },
    { MAILPIT_URL: "https://hosted.example" },
  ]) {
    const calls = [];
    assert.throws(() => runLocalCommand("reset", { root: target.workspace, execute(command, args) {
      calls.push(args[0]);
      return JSON.stringify({ ...status, ...patch });
    } }));
    assert.deepEqual(calls, ["status"]);
  }
});

test("failed database tests expose TAP output while status credentials remain captured", (t) => {
  const target = prepareTestWorkspace(fixtureProject(t)), logs = [];
  assert.throws(() => runLocalCommand("test-db", { root: target.workspace, log: (value) => logs.push(value), execute(command, args, options) {
    if (args[0] === "status") {
      assert.deepEqual(options.stdio, ["ignore", "pipe", "inherit"]);
      return JSON.stringify(fixtureStatus(target));
    }
    assert.deepEqual(args, ["test", "db"]);
    assert.equal(options.stdio, "inherit");
    throw Object.assign(new Error("TAP failed"), { status: 1 });
  } }), /TAP failed/);
  assert.deepEqual(logs, []);
});
