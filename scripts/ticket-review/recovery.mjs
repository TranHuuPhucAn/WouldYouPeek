// Playwright CLI stops waiting for run-code when a modal appears. Keep the
// outcome on this page until the next invocation, after the dialog closes.
async function reloadEditor(page, decision, origin) {
  const current = page.url();
  if (!current.startsWith(origin + "/") ||
      !/^\/creator\/(scenarios|playlists)\/[\w-]+$/.test(current.slice(origin.length).split(/[?#]/)[0]))
    throw Error("Open a saved editor first.");
  let handling;
  function respond(dialog) {
    if (handling || dialog.type() !== "beforeunload") return;
    handling = dialog[decision]().then(
      () => decision === "accept" ? "accepted" : "dismissed",
      () => "failed",
    );
  }
  page.on("dialog", respond);
  page.reviewLeave = (async () => {
    let navigation = "completed";
    try {
      await page.reload({ timeout: 8000, waitUntil: "domcontentloaded" });
    } catch {
      navigation = "failed";
    } finally {
      page.off("dialog", respond);
    }
    const prompt = await handling ?? "absent";
    return { prompt, navigation: prompt === "dismissed" ? "cancelled" : navigation };
  })();
  await page.reviewLeave;
  return true;
}

export function storage(cli, args) {
  if (args.length !== 2 || !["hold", "deny", "status", "release", "reset"].includes(args[1]))
    throw Error("Use storage hold, deny, status, release or reset.");
  return cli("--raw", "run-code", `page => page.evaluate(action => {
    if (!window.reviewCreation) throw Error("Open New scenario first.");
    return { simulatedStorage: window.reviewCreation(action) };
  }, ${JSON.stringify(args[1])})`);
}

export async function leave(cli, args, origin) {
  if (args.length !== 2 || !["accept", "dismiss"].includes(args[1]))
    throw Error("Use leave accept or leave dismiss.");
  await cli("--raw", "run-code",
    "page => (" + reloadEditor + ")(page," + JSON.stringify(args[1]) + "," + JSON.stringify(origin) + ")");
  return cli("--raw", "run-code", "page => page.reviewLeave");
}
