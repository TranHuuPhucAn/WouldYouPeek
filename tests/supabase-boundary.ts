import { beforeEach, afterEach, vi, type Mock } from "vitest";
import type { AccountUser } from "@/contracts/auth";
import type { Database } from "@/types/database";

type Procedure = keyof Database["public"]["Functions"];
type Handler = (input: Record<string, unknown>) => unknown;
const responses = new Map<Procedure, Mock<Handler>>();
export function rpc(name: Procedure) {
  let response = responses.get(name);
  if (!response) {
    response = vi.fn<Handler>();
    responses.set(name, response);
  }
  return response;
}
export const account = vi.fn<() => Promise<AccountUser | null>>();
export const resend = vi.fn();

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/headers", () => ({
  cookies: async () => ({ getAll: () => [] }),
}));
vi.mock("@supabase/ssr", () => ({
  createServerClient: () => {
    const user = account();
    return {
      auth: {
        resend,
        getClaims: async () => ({
          data: { claims: { sub: (await user)?.id } },
        }),
        getUser: async () => {
          const current = await user;
          return {
            data: {
              user: {
                ...current,
                email_confirmed_at: current?.emailVerified
                  ? current.createdAt
                  : null,
              },
            },
          };
        },
      },
      from: () => ({
        select: () => ({
          eq: () => ({
            single: async () => {
              const current = await user;
              return {
                data: {
                  role: current?.role,
                  created_at: current?.createdAt,
                  email_verified_at: current?.emailVerified
                    ? current.createdAt
                    : null,
                },
              };
            },
          }),
        }),
      }),
      rpc: (name: Procedure, input: Record<string, unknown>) => {
        const result = Promise.resolve(rpc(name)(input)).then((data) =>
          data && typeof data === "object" && "error" in data ? data : { data },
        );
        return Object.assign(result, { abortSignal: () => result });
      },
    };
  },
}));

beforeEach(() => {
  responses.clear();
  account.mockReset().mockResolvedValue(null);
  resend.mockReset();
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "http://localhost");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "local");
  vi.stubEnv("NEXT_PUBLIC_APP_URL", "http://127.0.0.1:3000");
  vi.stubEnv("WYP_DEPLOYMENT_MODE", "local");
});
afterEach(() => {
  vi.unstubAllEnvs();
});

export const creatorAccount: AccountUser = {
  id: "11221122-1122-4122-8122-112211221122",
  email: "creator@example.test",
  emailVerified: true,
  role: "creator",
  createdAt: "2026-12-19T12:34:56Z",
  capabilities: ["learn", "create"],
};
export function signInCreator() {
  account.mockResolvedValue(creatorAccount);
}
