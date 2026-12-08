// The still travels with the edited timing and the published Scenario version.
// Only an image generated from the video belongs in this field.
export const maxOpeningFrameLength = 98_304;

export function isOpeningFrame(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.length <= maxOpeningFrameLength &&
    /^data:image\/jpeg;base64,\/9j\/[A-Za-z0-9+/]+={0,2}$/.test(value)
  );
}

export function captureOpeningFrame(
  url: string,
  seconds: number,
  signal: AbortSignal,
): Promise<string> {
  return new Promise((resolve, reject) => {
    const video = document.createElement("video");
    let positioned = false;
    const timer = window.setTimeout(fail, 20_000);
    function cleanup() {
      clearTimeout(timer);
      signal.removeEventListener("abort", fail);
      video.onseeked =
        video.onloadeddata =
        video.onloadedmetadata =
        video.onerror =
          null;
      video.removeAttribute("src");
      video.load();
    }
    function fail() {
      cleanup();
      reject(new Error("Could not capture the opening frame."));
    }
    function capture() {
      if (!positioned || video.seeking || video.readyState < 2) return;
      try {
        const canvas = document.createElement("canvas");
        const context = canvas.getContext("2d");
        if (!context || !video.videoWidth || !video.videoHeight) return fail();
        for (const [size, quality] of [
          [960, 0.82],
          [960, 0.65],
          [720, 0.55],
          [480, 0.45],
          [320, 0.4],
        ]) {
          const scale = Math.min(
            1,
            size / Math.max(video.videoWidth, video.videoHeight),
          );
          canvas.width = Math.max(1, Math.round(video.videoWidth * scale));
          canvas.height = Math.max(1, Math.round(video.videoHeight * scale));
          context.drawImage(video, 0, 0, canvas.width, canvas.height);
          const image = canvas.toDataURL("image/jpeg", quality);
          if (isOpeningFrame(image)) {
            cleanup();
            resolve(image);
            return;
          }
        }
        fail();
      } catch {
        fail();
      }
    }
    if (signal.aborted) return fail();
    signal.addEventListener("abort", fail, { once: true });
    video.crossOrigin = "anonymous";
    video.muted = true;
    video.playsInline = true;
    video.preload = "auto";
    video.onerror = fail;
    video.onloadedmetadata = () => {
      if (seconds < 0 || seconds >= video.duration) return fail();
      if (seconds === 0) {
        positioned = true;
        capture();
      } else video.currentTime = seconds;
    };
    video.onseeked = () => {
      positioned = true;
      capture();
    };
    video.onloadeddata = capture;
    video.src = url;
  });
}
