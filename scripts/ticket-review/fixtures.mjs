const preview = "/library/bind-clove-smoke-contest";
const examples = " While signed out, run mail-open HANDLE example with expired or consumed. Confirm explicitly. Expect rejection and no access. For a replacement use the expired handle, submit after cooldown and run mail-open HANDLE for delivery 2. Reset clears examples and handles.";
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
    roles: [...Object.keys(verificationStarts), "expired", "consumed"],
    start: preview,
    steps: "Signed out. From Contest the smoke at 35 HP or TenZ — Three decisions on Bind follow Sign in to registration. Use auth-fill HANDLE for the matching role, submit, then mail-open HANDLE. Reload before Verify email. Expect the preview, idle playback and empty History. Playlist order: Utility before the next fight, Contest the smoke at 35 HP, Reassess after gaining the advantage. For resend, visit the resend start and use auth-fill with its handle before submitting. Expect neutral feedback and a countdown. Reapply for fresh addresses." + examples,
  },
  "auth-recovery": {
    roles: ["player", "expired", "consumed"],
    start: "/sign-in",
    steps: "Signed out. Use auth-fill HANDLE then submit Sign in. Expect the verified player. Sign out. On /forgot-password use auth-fill HANDLE request and submit. Use mail-open HANDLE, reload and choose Continue to reset password. On /reset-password use auth-fill HANDLE mismatch then submit for confirmation feedback. Use auth-fill HANDLE reset and submit for the Account settings success notice. Sign out and use auth-fill HANDLE new on /sign-in. Use mail-open HANDLE replay to retry the used link. Reapply for a fresh verified account." + examples,
  },
  "operator-reports": {
    roles: ["player", "creator", "operator"],
    start: "/library/[scenarioId]",
    steps: "As player, choose Report a problem and save the reference. Switch to operator and open the queue via /account. Compare the open report with the updated publication. As creator compare the resolved report's hold reason in Studio with the withdrawn example, which requires fresh review to Republish. As operator hide the open report's Scenario. As player check Library and preview are unavailable for that Scenario, then open History for the original Locked Choice and Debrief. Restore as operator and expect the revised publication back in Library with the report still open. Reset expires access and removes fixture reports. Reapply for fresh references.",
  },
  "dated-history": {
    roles: ["player"],
    start: "/history",
    steps: "Use this tab with simulated Melbourne time. Compare Today and Yesterday and the older dates in each collection, newest first. Review Morning opener, resume Morning practice at Morning follow-up. Resume Evening practice and Finish to move it to Completed. Reapply for original progress and dates. Reset closes the simulated tab.",
  },
  "playlist-editor": {
    roles: ["creator", "publisher", "returning", "visitor"],
    start: "/creator/playlists/[id]",
    steps: "Compare the 19 saved items with editor.selected. Load page two or search Scout20 to add Crossfire 20. Search Scout21 and expect the 20-item limit. Remove one, add Scout21 and save. Separately, as publisher open /creator/playlists/{editor.versions.id}. Expand Flank, update to latest, save and reload. Compare /library/playlists/{same id} before and after review and publication as visitor. As returning expect 1 of 2 and resume Flank from History. As publisher withdraw Anchor in Studio then review and restore it. Visitor starts remain blocked until you review and republish the Playlist. Reset signs out and preserves independent runs. Reapply for fresh IDs." +
      " For editor.conflicts use tab-new --isolated-context=device2 and fixture sign-in HANDLE with the same creator. Open each permitted path on both devices. Review incomplete (02 then 01) for the missing title. In scenario type North and South respectively. Save South first, then try North, keep local edits and explicitly save again. In sequence reverse the order locally while device two updates the Crossfire 21 version and saves. Try saving locally, replace with saved changes and reload. Reapply for initial revisions and fresh handles.",
  },
  "creator-catalogue": {
    roles: ["creator", "empty", "other"],
    start: "/creator",
    steps: "Search Scenarios for Lantern and Playlists for Beacon before loading more. Compare Harbor (Scenarios) and Coast (Playlists) counts across filters. Under Private drafts load more and open the later match in Review. Glacier matches neither. Compare the revised Opening round (Unpublished changes, zero draft items, one live) with Late flank (Needs attention, withdrawn Scenario). Where permitted compare the live previews as a guest. Switch to empty for a first visit or other for one matching draft per dashboard. Reset signs out and reapply creates fresh owners.",
  },
};

export const historyClock = {
  reference: "2024-01-02T14:00:00.000Z",
  timeZone: "Australia/Melbourne",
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
