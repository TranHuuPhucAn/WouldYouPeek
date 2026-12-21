export async function playback(args, previewId, { cli, run, target, env, signal }) {
  const operation = args[1];
  if (operation === "saved" && args.length === 2) {
    if (!previewId) throw Error("Apply creator-preview first.");
    try {
      return await run(
        process.execPath,
        ["--import", "tsx", "scripts/ticket-review/prepare.ts", "timing", "creator-preview"],
        { cwd: target.workspace, env, signal, capture: true, input: previewId },
      );
    } catch {
      throw Error("Saved preview timing unavailable.");
    }
  }
  const controls = ["reject-autoplay", "fail-check", "delay-seek", "status", "reset", "release"];
  if (args.length !== 2 || !controls.includes(operation))
    throw Error("Use a listed playback operation.");
  const result = await cli("--raw", "run-code", `page => page.evaluate(
    op => window.YT?.simulation?.(op) ?? "Simulated playback unavailable",
    ${JSON.stringify(operation)})`);
  return JSON.parse(result);
}
