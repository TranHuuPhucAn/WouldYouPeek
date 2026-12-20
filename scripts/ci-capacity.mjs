import { createRequire } from "node:module";
import { existsSync, mkdirSync, readFileSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { OWNER_FILE } from "./local-target.mjs";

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
  db.exec(`
    PRAGMA busy_timeout = 5000;
    CREATE TABLE IF NOT EXISTS runs (id TEXT PRIMARY KEY, workspace TEXT NOT NULL, pid INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS retained (
      id TEXT PRIMARY KEY, workspace TEXT NOT NULL, attempt INTEGER NOT NULL, releasing INTEGER
    );
    CREATE TRIGGER IF NOT EXISTS forget_retention AFTER DELETE ON runs
      BEGIN DELETE FROM retained WHERE id = OLD.id; END;
    CREATE TABLE IF NOT EXISTS requests (
      sequence INTEGER PRIMARY KEY, id TEXT UNIQUE NOT NULL, workspace TEXT NOT NULL,
      pid INTEGER NOT NULL, created INTEGER NOT NULL
    );
    CREATE VIEW IF NOT EXISTS waiting AS
      SELECT id, row_number() OVER (ORDER BY sequence) AS position
      FROM requests WHERE id NOT IN (SELECT id FROM runs);
    CREATE TRIGGER IF NOT EXISTS forget_request AFTER DELETE ON runs
      BEGIN DELETE FROM requests WHERE id = OLD.id; END;
  `);
  return db;
}

export async function acquireCapacity(request, snapshot, signal, directory) {
  const db = openRegistry(directory);
  const { runId, workspace } = request;
  try {
    db.prepare("INSERT INTO requests (id, workspace, pid, created) VALUES (?, ?, ?, ?)")
      .run(runId, workspace, process.pid, Date.now());
    snapshot();
    // Keep the existing runs table compatible with other checkouts and manual cleanup.
    const claim = db.prepare(`
      INSERT INTO runs SELECT id, workspace, pid FROM requests
      WHERE id = ? AND id = (SELECT id FROM waiting WHERE position = 1)
        AND (SELECT count(*) FROM runs) < ?
    `);
    const lookup = db.prepare("SELECT position FROM waiting WHERE id = ?");
    let previous;
    for (;;) {
      signal?.throwIfAborted();
      if (claim.run(runId, capacity(directory)).changes) return;
      const { position } = lookup.get(runId);
      if (position !== previous) console.log(`[verify] ${runId} waiting for CI capacity, queue position ${position}`);
      previous = position;
      await delay(200, undefined, { signal });
    }
  } catch (error) {
    db.prepare("DELETE FROM requests WHERE id = ? AND workspace = ? AND pid = ?").run(runId, workspace, process.pid);
    throw error;
  } finally {
    db.close();
  }
}

export function printCapacityStatus() {
  const db = openRegistry();
  try {
    const rows = db.prepare(`
      SELECT runs.id, runs.workspace, created, NULL AS position, retained.id AS kept
      FROM runs LEFT JOIN requests USING (id) LEFT JOIN retained USING (id)
      UNION ALL
      SELECT id, workspace, created, position, NULL FROM waiting JOIN requests USING (id)
      ORDER BY position, created
    `).all();
    console.log("Run ID\tState\tElapsed\tPosition\tCheckout");
    for (const { id, workspace, position, created, kept } of rows) {
      // Runs started by older checkouts have no request timestamp.
      const start = created ?? statSync(workspace, { throwIfNoEntry: false })?.birthtimeMs;
      const elapsed = start ? Math.max(0, Math.floor((Date.now() - start) / 1000)) + "s" : "-";
      // Registration fixes arrival order. The owner file appears only after all source reads.
      const state = position
        ? (existsSync(join(workspace, OWNER_FILE)) ? "waiting" : "preparing")
        : kept ? "retained" : existsSync(join(workspace, ".wyp-kept")) ? "legacy-kept" : "active";
      const checkout = dirname(dirname(workspace)).replace(/[\x00-\x1f\x7f]/g, "?");
      console.log([id, state, elapsed, position ?? "-", checkout].join("\t"));
    }
  } finally {
    db.close();
  }
}

export function retainCapacity(target, directory) {
  const db = openRegistry(directory);
  try {
    const result = db.prepare(`
      INSERT INTO retained (id, workspace, attempt)
      SELECT id, workspace, ? FROM runs WHERE id = ? AND workspace = ? AND pid = ?
    `).run(target.attempt, target.runId, target.workspace, process.pid);
    if (!result.changes) throw new Error("Cannot retain an unowned CI run.");
  } finally {
    db.close();
  }
}

export async function withRetainedRun(id, cleanup) {
  const db = openRegistry();
  try {
    // Claim only this run. Never hold a registry transaction across Docker calls.
    const previous = db.prepare("SELECT releasing FROM retained WHERE id = ?").get(id)?.releasing;
    if (previous != null) {
      try {
        process.kill(previous, 0);
        throw new Error("Another process is already releasing this retained CI run.");
      } catch (error) {
        if (error.code !== "ESRCH") throw error;
      }
    }
    // If another releaser won the race after the liveness check, leave its claim alone.
    const run = db.prepare(`
      UPDATE retained SET releasing = ? WHERE id = ? AND releasing IS ?
        AND EXISTS (SELECT 1 FROM runs WHERE runs.id = retained.id AND runs.workspace = retained.workspace)
      RETURNING workspace, attempt
    `).get(process.pid, id, previous ?? null);
    if (!run) throw new Error("Expected a retained CI run ID that is not already being released.");
    try {
      await cleanup(run);
    } catch (error) {
      db.prepare("UPDATE retained SET releasing = NULL WHERE id = ? AND releasing = ?").run(id, process.pid);
      throw error;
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
