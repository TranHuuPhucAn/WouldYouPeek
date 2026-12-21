import { readFileSync } from "node:fs";
import { join } from "node:path";

const actions = {
  signInAction: "sign-in",
  signUpAction: "sign-up",
  resendVerificationAction: "resend-verification",
  requestResetAction: "forgot-password",
  updatePasswordAction: "reset-password",
  restoreWarnings: "restore-warnings",
};

export const writes = [
  ...Object.values(actions),
  "create-scenario",
  "create-playlist",
  "save-scenario",
  "save-playlist",
];

// Only pass the selected action IDs into the browser daemon. The manifest
// also contains unrelated references and a private encryption key.
export function readActionIds(workspace) {
  const manifest = JSON.parse(
    readFileSync(join(workspace, ".next/server/server-reference-manifest.json"), "utf8"),
  );
  return Object.fromEntries(
    Object.entries(manifest.node)
      .filter(([, ref]) => Object.hasOwn(actions, ref.exportedName))
      .map(([id, ref]) => [id, actions[ref.exportedName]]),
  );
}

// Runs in the CLI daemon. A Server Action ID identifies the operation even
// when several actions share a page. Never parse form data.
export function writeOperation(request, origin, actionIds) {
  if (request.resourceType() !== "fetch") return;
  const path = request.url().slice(origin.length).split("?")[0];
  const id = request.headers()["next-action"];
  if (request.method() === "POST" && Object.hasOwn(actionIds, id)) {
    const operation = actionIds[id];
    const destination = {
      "restore-warnings": "account",
      "resend-verification": "check-email",
    }[operation] ?? operation;
    if (path === "/" + destination) return operation;
  }
  if (request.headers()["content-type"] !== "application/json") return;
  const draft = /^\/api\/creator\/(scenario|playlist)s(?:\/([a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}))?$/i.exec(path);
  if (!draft) return;
  if (request.method() === "POST" && !draft[2]) return "create-" + draft[1];
  if (request.method() === "PUT" && draft[2]) return "save-" + draft[1];
}
