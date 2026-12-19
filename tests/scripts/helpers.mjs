import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync, realpathSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { configValue, servicePorts } from "../../scripts/local-target.mjs";

export function fixtureProject(t) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "wyp-script-")));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  mkdirSync(join(root, "supabase/migrations"), { recursive: true });
  mkdirSync(join(root, "supabase/maintenance"), { recursive: true });
  writeFileSync(join(root, "supabase/maintenance/configure_local_capabilities.sql"), "-- owned local capability fixture\n");
  // The suite itself may run inside a disposable copy with an arbitrary port block.
  let config = readFileSync(fileURLToPath(new URL("../../supabase/config.toml", import.meta.url)), "utf8");
  const dev = { shadow: 54320, api: 54321, db: 54322, studio: 54323, mail: 54324, smtp: 54325, pop3: 54326 };
  for (const [section, key, name] of servicePorts)
    config = config.replace(String(configValue(config, section, key)), String(dev[name]));
  config = config.replace(/^project_id\s*=.*$/m, 'project_id = "would-you-peek"')
    .replace(/^site_url\s*=.*$/m, 'site_url = "http://127.0.0.1:3000"');
  writeFileSync(join(root, "supabase/config.toml"), config);
  writeFileSync(join(root, "supabase/migrations/20261117000500_baseline.sql"), "-- baseline\n");
  writeFileSync(join(root, "supabase/migrations/20261118000100_new.sql"), "-- new\n");
  mkdirSync(join(root, "src"));
  writeFileSync(join(root, "src/example.ts"), "export const example = 1;\n");
  writeFileSync(join(root, ".env.local"), "PRIVATE_TEST_SENTINEL=do-not-copy\n");
  mkdirSync(join(root, ".next"));
  writeFileSync(join(root, ".next/sentinel"), "preserve");
  return root;
}

export function fixtureEnvironment(target) {
  return {
    PATH: process.env.PATH, WYP_DEPLOYMENT_MODE: "local", WYP_TEST_WORKSPACE: target.workspace,
    WYP_TEST_RUN_ID: target.runId, WYP_TEST_PROJECT_ID: target.projectId,
    SUPABASE_TEST_URL: "http://127.0.0.1:" + target.ports.api, SUPABASE_TEST_MAIL_URL: "http://127.0.0.1:" + target.ports.mail,
    SUPABASE_TEST_APP_URL: "http://localhost:" + target.ports.app, SUPABASE_TEST_SERVICE_ROLE_KEY: "test-admin-only",
    NEXT_PUBLIC_SUPABASE_URL: "http://127.0.0.1:" + target.ports.api, NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_test",
    NEXT_PUBLIC_APP_URL: "http://localhost:" + target.ports.app,
  };
}

export function fixtureStatus(target) {
  const env = fixtureEnvironment(target);
  return {
    API_URL: env.SUPABASE_TEST_URL, MAILPIT_URL: env.SUPABASE_TEST_MAIL_URL,
    DB_URL: `postgresql://postgres:postgres@127.0.0.1:${target.ports.db}/postgres`,
    PUBLISHABLE_KEY: "sb_publishable_test", SERVICE_ROLE_KEY: "test-admin-only",
  };
}
