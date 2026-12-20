"use client";

import { useLayoutEffect } from "react";
import type { AccountUser } from "@/contracts/auth";
import type { SessionSnapshot } from "@/contracts/session";
import { ChallengePlayer } from "@/components/challenge/ChallengePlayer";

export function PreviewPlayback({
  session,
  viewer,
}: {
  session: SessionSnapshot;
  viewer: AccountUser;
}) {
  useLayoutEffect(() => {
    if (window.scrollY) window.scrollTo({ top: 0, behavior: "instant" });
    return () => {
      window.dispatchEvent(new Event("wyp:scenario-interrupted"));
    };
  }, []);
  return (
    <div className="standalone-scenario">
      <ChallengePlayer
        key={session.id}
        initialSession={session}
        viewer={viewer}
        startedInPlace
        recapOnSessionPage
      />
    </div>
  );
}
