"use client";

import { useEffect, useState } from "react";
import { recordSessionResume } from "@/app/play/resume-action";

// A prefetched player has not been visited. Only record a resume on mount.
export function RecordSessionResume({ sessionId }: { sessionId: string }) {
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let mounted = true;
    recordSessionResume(sessionId).catch(() => {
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
