"use client";

import { useState } from "react";
import { ScenarioPreview } from "@/components/creator/ScenarioPreview";
import type { CreatorReviewPreview } from "@/contracts/creator";

export function SwitchablePreview({
  preview,
}: {
  preview: CreatorReviewPreview;
}) {
  const [second, setSecond] = useState(false);
  const id = "11111111-1111-4111-8111-111111111119";
  return (
    <>
      <ScenarioPreview
        preview={
          second
            ? {
                ...preview,
                scenario: { ...preview.scenario, id },
                challenge: {
                  ...preview.challenge,
                  id,
                  context:
                    "Second scenario context. " + preview.challenge.context,
                },
              }
            : preview
        }
      />
      <button type="button" onClick={() => setSecond(!second)}>
        Switch scenario
      </button>
    </>
  );
}
