"use client";

import { useEffect, useEffectEvent, useState } from "react";
import { recordSessionResume } from "@/app/play/resume-action";

// A prefetched player has not been visited. Only record a resume on mount.
export function RecordSessionResume({
  sessionId,
  revision,
}: {
  sessionId: string;
  revision: number;
}) {
  const [failed, setFailed] = useState(false);
  const recordVisit = useEffectEvent(() =>
    recordSessionResume(sessionId, crypto.randomUUID(), revision),
  );
  useEffect(() => {
    let mounted = true;
    setFailed(false);
    recordVisit().catch(() => {
      if (mounted) setFailed(true);
    });
    return () => {
      mounted = false;
    };
  }, [sessionId]);
  return failed ? (
    <p role="status">
      Home couldn’t update your most recent session. Reload to try again.
    </p>
  ) : null;
}
