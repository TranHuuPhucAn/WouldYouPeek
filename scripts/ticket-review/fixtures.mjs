const preview = "/library/bind-clove-smoke-contest";
export const verificationStarts = {
  scenario: preview,
  playlist: "/library/playlists/7ecf3523-18cb-5cbe-a307-5b5cd43d1836",
  resend: "/check-email?resend=1&returnTo=" + encodeURIComponent(preview),
};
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
  "auth-verification": {
    roles: Object.keys(verificationStarts),
    start: preview,
    steps: "Signed out. From Contest the smoke at 35 HP or TenZ — Three decisions on Bind follow Sign in to registration. Use auth-fill HANDLE for the matching role, submit, then mail-open HANDLE. Reload before Verify email. Expect the preview, idle playback and empty History. Playlist order: Utility before the next fight, Contest the smoke at 35 HP, Reassess after gaining the advantage. For resend, visit the resend start and use auth-fill with its handle before submitting. Expect neutral feedback and a countdown. Reapply for fresh addresses.",
  },
  "operator-reports": {
    roles: ["player", "creator", "operator"],
    start: "/library/[scenarioId]",
    steps: "As player, choose Report a problem and save the reference. Switch to operator and open the queue via /account. Compare the open report with the updated publication and find the resolved report on the held Scenario. Reset expires access and removes fixture reports. Reapply for fresh references.",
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
