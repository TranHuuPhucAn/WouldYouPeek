import { createRequire } from "node:module";
import { mkdirSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";

const defaultDirectory = join(homedir(), ".would-you-peek", "ci");

function capacity(directory = defaultDirectory) {
  const path = join(directory, "limit");
  let value;
  try { value = readFileSync(path, "utf8").trim(); }
  catch (error) {
    if (error.code === "ENOENT") return 4;
    throw error;
  }
  if (!/^[1-9]\d*$/.test(value) || !Number.isSafeInteger(Number(value)))
    throw new Error(`Expected a positive integer in ${path}.`);
  return Number(value);
}

const require = createRequire(import.meta.url);

function openRegistry(directory = defaultDirectory) {
  const { DatabaseSync } = require("node:sqlite");
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  const path = join(directory, "runs.sqlite");
  const db = new DatabaseSync(path);
  db.exec("PRAGMA busy_timeout = 5000");
  return db;
}

export async function acquireCapacity(target, signal, directory) {
  const db = openRegistry(directory);
  try {
    db.exec(`CREATE TABLE IF NOT EXISTS runs (id TEXT PRIMARY KEY, workspace TEXT NOT NULL, pid INTEGER NOT NULL)`);
    // A single write statement serializes the count and claim across processes.
    const claim = db.prepare("INSERT INTO runs SELECT ?, ?, ? WHERE (SELECT count(*) FROM runs) < ?");
    let waiting = false;
    for (;;) {
      signal?.throwIfAborted();
      if (claim.run(target.runId, target.workspace, process.pid, capacity(directory)).changes) break;
      if (!waiting) console.log(`[verify] ${target.runId} waiting for CI capacity.`);
      waiting = true;
      await delay(200, undefined, { signal });
    }
  } finally {
    db.close();
  }
}

// Manual cleanup may run in a different process after --keep exits.
export function releaseCapacity(target, directory) {
  const db = openRegistry(directory);
  try {
    db.prepare("DELETE FROM runs WHERE id = ? AND workspace = ?").run(target.runId, target.workspace);
  } finally {
    db.close();
  }
}
