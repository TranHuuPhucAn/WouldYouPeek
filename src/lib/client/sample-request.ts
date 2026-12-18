/** The server sets this attribute only on a database-free preview document. */
export function usesSampleData() {
  return (
    typeof document !== "undefined" &&
    !!document.documentElement.dataset.samplePreview
  );
}
export async function requestSampleData(
  url: string,
  method: string,
  input?: unknown,
  signal?: AbortSignal,
) {
  signal?.throwIfAborted();
  const { sampleRequest } = await import("@/lib/sample-preview/commands");
  signal?.throwIfAborted();
  return sampleRequest(url, method, input);
}
