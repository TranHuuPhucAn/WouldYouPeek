export function scenarioEntryPath(id: string, replay = false) {
  return `/play/scenario/${encodeURIComponent(id)}${replay ? "?replay=1" : ""}`;
}

// A click can hand playback to the next client route once. Reloading a saved
// session or following Continue must never opt a player into autoplay.
let startIntent: { viewerId: string; sessionId: string } | undefined;

export function queueSetupPlayback(viewerId: string, sessionId: string) {
  startIntent = { viewerId, sessionId };
}

export function takeSetupPlayback(viewerId: string, sessionId: string) {
  if (startIntent?.viewerId !== viewerId || startIntent.sessionId !== sessionId)
    return false;
  startIntent = undefined;
  return true;
}
