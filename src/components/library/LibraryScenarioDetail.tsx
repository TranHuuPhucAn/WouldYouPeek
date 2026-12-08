"use client";
import { useEffect, useState, type CSSProperties } from "react";
import Link from "next/link";
import type { AccountUser } from "@/contracts/auth";
import { ChallengePlayer } from "@/components/challenge/ChallengePlayer";
import type { SessionSnapshot } from "@/contracts/session";
import type { LibraryScenarioPreview } from "@/contracts/library";
import { SourceAttribution } from "@/components/challenge/SourceAttribution";
import { ScenarioHeader } from "@/components/challenge/ScenarioHeader";
import { useScenarioReport } from "@/hooks/use-scenario-report";
import {
  ReportRequestStatus,
  ReportScenarioDialog,
} from "@/components/reports/ReportScenarioDialog";
import { analysisLabel } from "./ScenarioCard";
import { useUploadBackdropRatio } from "@/hooks/use-upload-backdrop-ratio";
import { ScenarioStart } from "./ScenarioStart";

/** One displayed publication owns its recording, context, and attribution. */
export function LibraryScenarioDetail({
  scenario,
  viewer,
}: {
  scenario: LibraryScenarioPreview;
  viewer: AccountUser | null;
}) {
  const [started, setStarted] = useState<SessionSnapshot | null>(null);
  const [openingRatio, setOpeningRatio] = useState<number | null>(null);
  const [displayed, setDisplayed] = useState(scenario);
  useEffect(() => setDisplayed(scenario), [scenario]);
  const report = useScenarioReport(
    viewer?.emailVerified ? viewer.id : null,
    setDisplayed,
  );
  const returnTo = encodeURIComponent(`/library/${displayed.id}`);
  const measuredRatio = useUploadBackdropRatio(
    displayed.id,
    displayed.setup.kind === "uploaded-video" ? displayed.setup.assetId : null,
    openingRatio === null && !!viewer?.emailVerified,
  );
  const ratio = openingRatio ?? measuredRatio;
  const pictureStyle = ratio
    ? ({ "--opening-picture-ratio": ratio } as CSSProperties)
    : undefined;

  if (started && viewer?.emailVerified)
    return (
      <div className="standalone-scenario" style={pictureStyle}>
        <ChallengePlayer
          initialSession={started}
          viewer={viewer}
          startedInPlace
        />
      </div>
    );

  return (
    <main
      className="play-shell scenario-player standalone-scenario"
      style={pictureStyle}
    >
      <ScenarioHeader challenge={displayed} phase="setup" total={1} />
      <ScenarioStart
        scenarioId={displayed.id}
        viewer={viewer}
        onStartRequest={() => setOpeningRatio(ratio ?? 16 / 9)}
        onFreshStart={setStarted}
      />
      <section className="scenario-context" aria-label="The situation">
        <p className="scenario-situation">{displayed.context}</p>
        <Link href={`/library/players/${displayed.player.id}`}>
          {displayed.player.displayName}
        </Link>
        <p>{analysisLabel(displayed)}</p>
        {displayed.source && <SourceAttribution source={displayed.source} />}
        <div className="report-entry">
          {viewer?.emailVerified ? (
            <button
              className="text-button"
              disabled={report.invalid}
              onClick={() =>
                report.begin({
                  kind: "publication",
                  scenarioId: displayed.id,
                  contentVersion: displayed.contentVersion,
                })
              }
            >
              Report a problem
            </button>
          ) : (
            <Link
              className="text-button"
              href={`${viewer ? "/check-email" : "/sign-in"}?returnTo=${returnTo}`}
            >
              {viewer
                ? "Verify email to report a problem"
                : "Sign in to report a problem"}
            </Link>
          )}
          <ReportRequestStatus report={report} />
        </div>
      </section>
      <ReportScenarioDialog report={report} />
    </main>
  );
}
