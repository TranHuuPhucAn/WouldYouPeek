import { createRequire } from "node:module";
import { existsSync, lstatSync, mkdirSync, readFileSync, realpathSync, rmSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { OWNER_FILE, readDisposableWorkspace, testProjectId } from "./local-target.mjs";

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
    CREATE TABLE IF NOT EXISTS recovery (
      id TEXT PRIMARY KEY, workspace TEXT NOT NULL, owner INTEGER NOT NULL,
      identity TEXT NOT NULL, phase TEXT NOT NULL, claimant INTEGER,
      attempt INTEGER NOT NULL DEFAULT 0, daemon TEXT
    );
    CREATE TRIGGER IF NOT EXISTS forget_recovery AFTER DELETE ON requests
      BEGIN DELETE FROM recovery WHERE id = OLD.id; END;
  `);
  return db;
}

function identity(workspace) {
  const info = lstatSync(workspace, { bigint: true, throwIfNoEntry: false });
  if (!info) return null;
  if (!info.isDirectory() || realpathSync(workspace) !== workspace)
    throw new Error("Invalid workspace directory.");
  return [info.dev, info.ino, info.birthtimeNs].join("/");
}

function gone(pid) {
  if (!Number.isSafeInteger(pid) || pid <= 0) throw new Error("Invalid owner.");
  try { process.kill(pid, 0); return false; }
  catch (error) {
    if (error.code === "ESRCH") return true;
    throw error;
  }
}

export function recordPhase(target, phase, directory, daemon = null) {
  const db = openRegistry(directory);
  try {
    const result = db.prepare(`
      UPDATE recovery SET phase = ?, attempt = ?, daemon = ?
      WHERE id = ? AND workspace = ? AND owner = ? AND identity = ?
    `).run(phase, target.attempt, daemon, target.runId, target.workspace, process.pid, identity(target.workspace));
    if (!result.changes) throw new Error("CI workspace ownership changed.");
  } finally {
    db.close();
  }
}

async function removeSnapshot(db, row, cleanup) {
  const { id, workspace, phase } = row;
  testProjectId(id);
  const current = identity(workspace);
  if (phase === "removing" && current === null) return;
  if (workspace !== join(dirname(dirname(workspace)), ".wyp-test-work", id)
    || current !== row.identity || existsSync(join(workspace, ".wyp-kept")))
    throw new Error("Cannot verify workspace.");
  if (!["copying", "waiting", "starting", "reassigning", "removing"].includes(phase)
    || (phase === "starting" && !row.daemon)) throw new Error("Unknown recovery phase.");
  // During copy and reassignment the config and marker may be half-written.
  // Neither phase has live services. Verify the original directory itself.
  if (phase === "waiting" || phase === "starting") {
    const target = readDisposableWorkspace(workspace);
    if (target.runId !== id || target.attempt !== row.attempt)
      throw new Error("CI assignment changed.");
    await cleanup(target, row.daemon);
    readDisposableWorkspace(workspace, target);
    if (identity(workspace) !== current) throw new Error("Workspace replaced.");
  }
  db.prepare("UPDATE recovery SET phase = 'removing' WHERE id = ?").run(id);
  rmSync(workspace, { recursive: true });
}

async function recoverAbandoned(db, warned, cleanup) {
  const rows = db.prepare(`
    SELECT requests.id, requests.pid, requests.workspace, recovery.claimant, recovery.owner,
      runs.pid AS active, runs.workspace AS admitted
    FROM requests LEFT JOIN runs USING (id)
    LEFT JOIN recovery USING (id, workspace)
    WHERE requests.pid != ? AND requests.id NOT IN (SELECT id FROM retained)
  `).all(process.pid);
  for (const row of rows) {
    const { id, pid, claimant } = row;
    try {
      if (!gone(pid) || (claimant != null && !gone(claimant))) continue;
      if (row.owner !== pid || (row.active != null && (row.active !== pid || row.admitted !== row.workspace)))
        throw new Error("Conflicting CI owner.");
      // Recheck retention atomically. A live owner could have exited with --keep
      // between the initial scan and the liveness probe.
      const claim = db.prepare(`
        UPDATE recovery SET claimant = ?
        WHERE id = ? AND claimant IS ? AND owner = ? AND workspace = ?
          AND id NOT IN (SELECT id FROM retained)
        RETURNING *
      `).get(process.pid, id, claimant, pid, row.workspace);
      if (!claim) continue;
      await removeSnapshot(db, claim, cleanup);
      // Admission may have happened between the scan and owner exit.
      if (!db.prepare("DELETE FROM runs WHERE id = ?").run(id).changes)
        db.prepare("DELETE FROM requests WHERE id = ?").run(id);
    } catch {
      if (!warned.has(id)) console.error(`[verify] Cannot safely recover CI run ${id}. Check ownership and resources.`);
      warned.add(id);
      db.prepare("UPDATE recovery SET claimant = NULL WHERE id = ? AND claimant = ?").run(id, process.pid);
    }
  }
}

export async function acquireCapacity(request, snapshot, signal, directory, cleanup) {
  const db = openRegistry(directory);
  const { runId, workspace } = request;
  try {
    db.exec("BEGIN IMMEDIATE");
    db.prepare("INSERT INTO requests (id, workspace, pid, created) VALUES (?, ?, ?, ?)")
      .run(runId, workspace, process.pid, Date.now());
    db.prepare("INSERT INTO recovery (id, workspace, owner, identity, phase) VALUES (?, ?, ?, ?, 'copying')")
      .run(runId, workspace, process.pid, identity(workspace));
    db.exec("COMMIT");
    snapshot();
    db.prepare("UPDATE recovery SET phase = 'waiting' WHERE id = ?").run(runId);
    // Keep the existing runs table compatible with other checkouts and manual cleanup.
    const claim = db.prepare(`
      INSERT INTO runs SELECT id, workspace, pid FROM requests
      WHERE id = ? AND id = (SELECT id FROM waiting WHERE position = 1)
        AND (SELECT count(*) FROM runs) < ?
    `);
    const lookup = db.prepare("SELECT position FROM waiting WHERE id = ?");
    const warned = new Set();
    let previous;
    for (;;) {
      signal?.throwIfAborted();
      await recoverAbandoned(db, warned, cleanup);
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
      SELECT runs.id, runs.workspace, created, NULL AS position, retained.id AS kept, runs.pid
      FROM runs LEFT JOIN requests USING (id) LEFT JOIN retained USING (id)
      UNION ALL
      SELECT id, workspace, created, position, NULL, pid FROM waiting JOIN requests USING (id)
      ORDER BY position, created
    `).all();
    console.log("Run ID\tState\tElapsed\tPosition\tCheckout");
    for (const { id, workspace, position, created, kept, pid } of rows) {
      // Runs started by older checkouts have no request timestamp.
      const start = created ?? statSync(workspace, { throwIfNoEntry: false })?.birthtimeMs;
      const elapsed = start ? Math.max(0, Math.floor((Date.now() - start) / 1000)) + "s" : "-";
      // Registration fixes arrival order. The owner file appears only after all source reads.
      let state = position
        ? (existsSync(join(workspace, OWNER_FILE)) ? "waiting" : "preparing")
        : kept ? "retained" : existsSync(join(workspace, ".wyp-kept")) ? "legacy-kept" : "active";
      if (!kept && state !== "legacy-kept") {
        try { if (gone(pid)) state = "abandoned"; }
        catch { state = "unknown-owner"; }
      }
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
      const journal = db.prepare("SELECT identity, phase FROM recovery WHERE id = ? AND workspace = ?")
        .get(id, run.workspace);
      const current = identity(run.workspace);
      if (journal && current !== journal.identity && !(current === null && journal.phase === "released"))
        throw new Error("Retained workspace ownership changed.");
      if (journal?.phase !== "released") {
        await cleanup(run);
        db.prepare("UPDATE recovery SET phase = 'released' WHERE id = ?").run(id);
      }
      // Retry even if recursive removal already deleted the ownership marker.
      if (current !== null) {
        if (identity(run.workspace) !== current) throw new Error("Retained workspace replaced.");
        rmSync(run.workspace, { recursive: true });
      }
      db.prepare("DELETE FROM runs WHERE id = ? AND workspace = ?").run(id, run.workspace);
      console.log(`[verify] Released ${id}.`);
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
