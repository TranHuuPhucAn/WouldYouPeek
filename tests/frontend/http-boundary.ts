import { beforeEach, vi } from "vitest";
import { ApiClientError } from "@/lib/client/api-response";

const routes = new Map<
  string,
  (
    body: unknown,
    search: URLSearchParams,
    signal?: AbortSignal | null,
  ) => unknown
>();
export function endpoint<Body = unknown>(method: string, path: string) {
  const handler =
    vi.fn<
      (
        body: Body,
        search: URLSearchParams,
        signal?: AbortSignal | null,
      ) => unknown
    >();
  routes.set(method + " " + path, (body, search, signal) =>
    handler(body as Body, search, signal),
  );
  return handler;
}

beforeEach(() => {
  vi.stubGlobal("fetch", async (url: string, init: RequestInit = {}) => {
    const { pathname, searchParams } = new URL(url, location.href);
    const route = routes.get((init.method ?? "GET") + " " + pathname);
    if (!route) throw new Error("Unexpected request to " + pathname);
    try {
      const body = init.body ? JSON.parse(String(init.body)) : undefined;
      return Response.json(await route(body, searchParams, init.signal));
    } catch (error) {
      if (!(error instanceof ApiClientError)) throw error;
      const { code, message, status, details } = error;
      return Response.json({ error: { code, message, details } }, { status });
    }
  });
});
