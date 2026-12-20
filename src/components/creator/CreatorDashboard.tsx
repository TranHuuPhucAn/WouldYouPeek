"use client";
import { useEffect, useState } from "react";
import { NewScenario } from "./NewScenario";
import { CreationRecovery } from "./CreationRecovery";
import {
  creationKey,
  recoverCreation,
  type ScenarioCreationState,
} from "./creation-storage";
import type { CreatorListResponse } from "@/contracts/creator";
import { StudioHeader } from "./StudioHeader";
import { listCreatorScenarios } from "@/lib/client/creator-api";
import { StudioList, useStudioList } from "./StudioList";
import { defaultView } from "./StudioFilters";
export function CreatorDashboard({
  initial,
  creatorId,
}: {
  initial: CreatorListResponse;
  creatorId?: string;
}) {
  const studio = useStudioList(
    creatorId ?? "sample",
    initial,
    listCreatorScenarios,
  );
  const [creating, setCreating] = useState(false);
  const storageKey = creationKey(creatorId);
  const [recovery, setRecovery] = useState<ScenarioCreationState | null>(null);
  useEffect(() => {
    if (creating) return;
    const read = () => setRecovery(recoverCreation(storageKey));
    const sync = (event: StorageEvent) => {
      if (!event.key || event.key === storageKey) read();
    };
    read();
    window.addEventListener("storage", sync);
    window.addEventListener("pageshow", read);
    return () => {
      window.removeEventListener("storage", sync);
      window.removeEventListener("pageshow", read);
    };
  }, [creating, storageKey]);
  if (studio.invalid)
    return (
      <p role="status">Your sign-in changed. Refreshing creator access…</p>
    );
  if (creating)
    return (
      <NewScenario
        key={creatorId}
        creatorId={creatorId}
        onBack={(created) => {
          setCreating(false);
          if (created) studio.changeFilter(defaultView);
        }}
      />
    );
  return (
    <>
      <StudioHeader active={creatorId ? "Scenarios" : undefined}>
        {!recovery && (
          <button className="primary-action" onClick={() => setCreating(true)}>
            New scenario →
          </button>
        )}
      </StudioHeader>
      {recovery && (
        <CreationRecovery
          key={recovery.requestId}
          work={recovery}
          storageKey={storageKey}
          onContinue={() => setCreating(true)}
          onDiscard={() => setRecovery(recoverCreation(storageKey))}
        />
      )}
      <StudioList studio={studio}>
        {recovery ? (
          <h2>No private drafts yet.</h2>
        ) : (
          <>
            <h2>Your first scenario starts with one moment.</h2>
            <p>
              Save a video moment privately, add your reasoning and review it
              before players see it.
            </p>
            <button
              className="secondary-action"
              onClick={() => setCreating(true)}
            >
              Create your first scenario
            </button>
          </>
        )}
      </StudioList>
    </>
  );
}
