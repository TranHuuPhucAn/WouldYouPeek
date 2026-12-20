import { spawn } from "node:child_process";
import { existsSync, readdirSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Socket } from "node:net";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { OWNER_FILE } from "./local-target.mjs";

const supervisor = fileURLToPath(import.meta.url);
const prefix = ".wyp-running-";

// Losing the runner's pipe (including SIGKILL) requests exactly the
// same shutdown as explicit cancellation. Only the direct parent sends signals.
export function spawnSupervised(command, args, options) {
  return spawn(process.execPath, [supervisor, String(process.pid), command, ...args], {
    ...options, detached: true, stdio: [...options.stdio, "pipe"],
  });
}

export function stopSupervised(child) {
  child.stdio[3].destroy();
}

export async function waitForChildren(workspace) {
  const deadline = Date.now() + 7_000;
  while (readdirSync(workspace).some(name => name.startsWith(prefix))) {
    if (Date.now() >= deadline) throw new Error("Cannot confirm that CI children stopped.");
    await delay(50);
  }
}

function supervise(owner, command, args) {
  const marker = prefix + process.pid;
  const tracked = existsSync(join(process.cwd(), OWNER_FILE));
  if (tracked) writeFileSync(marker, "", { flag: "wx", mode: 0o600 });
  function finish(code) {
    if (tracked) unlinkSync(marker);
    process.exit(code);
  }
  // Publish before rechecking parentage. A late supervisor cannot launch
  // anything after recovery has already observed an empty workspace.
  if (String(process.ppid) !== owner) return finish(1);
  const connection = new Socket({ fd: 3, readable: true, writable: false });
  const grouped = process.platform !== "win32";
  const child = spawn(command, args, { detached: grouped, stdio: "inherit" });
  function signal(kind) {
    if (!child.pid) return;
    try {
      if (grouped) process.kill(-child.pid, kind);
      else child.kill(kind);
      return true;
    } catch (error) {
      if (error.code !== "ESRCH") throw error;
    }
  }
  let escalation;
  connection.on("error", () => connection.destroy());
  connection.once("close", () => {
    signal("SIGTERM");
    escalation = setTimeout(() => signal("SIGKILL"), 5000);
  });
  connection.resume();
  child.on("error", () => finish(1));
  child.on("exit", async code => {
    clearTimeout(escalation);
    // A command can exit before its descendants. Keep the marker until
    // the private process group has actually disappeared.
    if (grouped && escalation && signal("SIGKILL")) {
      for (let i = 0; signal(0); i++) {
        if (i === 100) process.exit(1);
        await delay(20);
      }
    }
    finish(code ?? 1);
  });
}

if (process.argv[1] === supervisor) supervise(process.argv[2], process.argv[3], process.argv.slice(4));
