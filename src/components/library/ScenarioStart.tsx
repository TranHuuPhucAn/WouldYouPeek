"use client";
import type { SessionSnapshot } from "@/contracts/session";
import type { AccountUser } from "@/contracts/auth";
import { SessionStart } from "@/components/sessions/SessionStart";
export function ScenarioStart({
  scenarioId,
  viewer,
  expectedContentVersion,
  onFreshStart,
}: {
  scenarioId: string;
  viewer: AccountUser | null;
  expectedContentVersion?: string;
  onFreshStart?: (session: SessionSnapshot) => void;
}) {
  return (
    <SessionStart
      key={`${viewer?.id ?? "guest"}-${scenarioId}`}
      target={{ kind: "scenario", scenarioId }}
      viewer={viewer}
      expectedContentVersion={expectedContentVersion}
      onFreshStart={onFreshStart}
      returnTo={`/library/${scenarioId}`}
    />
  );
}
