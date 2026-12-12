"use client";

import { useEffect, useState } from "react";
import { getPlaybackAccess } from "@/lib/client/video-api";

/** A published upload has no dimensions in its public preview. Read only its metadata. */
export function useUploadBackdropRatio(
  scenarioId: string,
  assetId: string | null,
  preload: boolean,
) {
  const [measured, setMeasured] = useState<{
    assetId: string;
    ratio: number;
  } | null>(null);
  useEffect(() => {
    if (!preload || !assetId) return;
    const controller = new AbortController();
    const video = document.createElement("video");
    video.preload = "metadata";
    function release() {
      controller.abort();
      video.onloadedmetadata = null;
      if (video.hasAttribute("src")) {
        video.removeAttribute("src");
        video.load();
      }
    }
    video.onloadedmetadata = () => {
      if (video.videoWidth && video.videoHeight)
        setMeasured({ assetId, ratio: video.videoWidth / video.videoHeight });
      release();
    };
    void getPlaybackAccess(
      { kind: "library-scenario", scenarioId },
      assetId,
      controller.signal,
    )
      .then(({ url }) => {
        if (!controller.signal.aborted) video.src = url;
      })
      .catch(() => {
        // Starting still works if the browser cannot preload the dimensions.
      });
    window.addEventListener("wyp:identity-invalidated", release);
    return () => {
      window.removeEventListener("wyp:identity-invalidated", release);
      release();
    };
  }, [scenarioId, assetId, preload]);
  return measured && measured.assetId === assetId ? measured.ratio : undefined;
}
