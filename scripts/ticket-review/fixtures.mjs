const preview = "/library/bind-clove-smoke-contest";
export const fixtures = {
  unverified: {
    roles: ["unverified player"],
    start: preview,
    steps:
      "Unverified player. Start Contest the smoke at 35 HP to reach Check email.",
  },
  resume: {
    roles: ["player"],
    start: "/history",
    steps:
      "Resume TenZ — Three decisions on Bind at Contest the smoke at 35 HP (2 of 3, one saved choice).",
  },
  conflict: {
    roles: ["player"],
    start: "/history",
    steps:
      "Resume TenZ — Three decisions on Bind after the first saved choice. Advance to Contest the smoke at 35 HP, already answered standalone. Reapply before testing the other recovery choice.",
  },
  capacity: {
    roles: ["player"],
    start: preview,
    steps:
      "50 Active Sessions, warnings on. Start the Untouched Scenario Contest the smoke at 35 HP.",
  },
  "creator-preview": {
    roles: ["creator", "player"],
    start: "/creator/scenarios/[id]/review",
    steps: "Expect two private drafts and zero publications. Use goto with either draft path to review the upload or simulated YouTube.",
  },
};

export function fixtureCommand(args) {
  const [, action, name, ...extra] = args;
  if (action === "list" && name === undefined) return { action };
  if (
    ["apply", "reset"].includes(action) &&
    Object.hasOwn(fixtures, name) &&
    !extra.length
  )
    return { action, name, ...fixtures[name] };
  throw Error("Use fixture list, fixture apply NAME or fixture reset NAME.");
}
