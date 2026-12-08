import type { AccountUser } from "@/contracts/auth";
import type { LibraryScenarioPreview } from "@/contracts/library";
import { SessionStart } from "@/components/sessions/SessionStart";
import { scenarioEntryPath } from "@/lib/session/scenario-entry";
import { ScenarioReplayStart } from "./ReplayItems";

export function ScenarioEntry({
  scenario,
  viewer,
  replay = false,
}: {
  scenario: LibraryScenarioPreview;
  viewer: AccountUser | null;
  replay?: boolean;
}) {
  const { setup } = scenario;
  return (
    <main
      className="play-shell scenario-player scenario-entry"
      aria-label={scenario.title}
    >
      <div className="scenario-entry-screen">
        {setup.kind === "illustration" ? (
          <img className="scenario-entry-frame" src={setup.src} alt="" />
        ) : setup.kind === "video" ? (
          <video
            className="scenario-entry-frame"
            src={setup.src}
            preload="auto"
            muted
            playsInline
            aria-hidden="true"
          />
        ) : setup.openingFrame ? (
          <img
            className="scenario-entry-frame"
            src={setup.openingFrame}
            alt=""
          />
        ) : null}
        {replay && viewer?.emailVerified ? (
          <ScenarioReplayStart
            id={scenario.id}
            title={scenario.title}
            viewerId={viewer.id}
          />
        ) : (
          <SessionStart
            target={{ kind: "scenario", scenarioId: scenario.id }}
            viewer={viewer}
            returnTo={scenarioEntryPath(scenario.id, replay)}
            inPlayer
          />
        )}
      </div>
    </main>
  );
}
