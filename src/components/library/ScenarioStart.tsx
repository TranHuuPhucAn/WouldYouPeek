"use client";
import type { SessionSnapshot } from "@/contracts/session";
import type { AccountUser } from "@/contracts/auth";
import { SessionStart } from "@/components/sessions/SessionStart";
export function ScenarioStart({
  scenarioId,
  viewer,
  onStartRequest,
  onFreshStart,
}: {
  scenarioId: string;
  viewer: AccountUser | null;
  onStartRequest?: () => void;
  onFreshStart?: (session: SessionSnapshot) => void;
}) {
  return (
    <SessionStart
      key={`${viewer?.id ?? "guest"}-${scenarioId}`}
      target={{ kind: "scenario", scenarioId }}
      viewer={viewer}
      onStartRequest={onStartRequest}
      onFreshStart={onFreshStart}
      returnTo={`/library/${scenarioId}`}
    />
  );
}
