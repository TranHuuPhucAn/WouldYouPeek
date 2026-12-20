import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import AccountPage from "@/app/account/page";
import { viewer } from "./session-fixtures";

const storage = vi.hoisted(() => ({
  role: "learner",
  operator: vi.fn(),
  profile: vi.fn(),
  readPreference: vi.fn(),
  restore: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/headers", () => ({
  cookies: async () => ({ getAll: () => [] }),
}));
vi.mock("@supabase/ssr", () => ({
  createServerClient: () => ({
    auth: {
      getClaims: async () => ({ data: { claims: { sub: viewer.id } } }),
      getUser: async () => ({
        data: { user: { ...viewer, email_confirmed_at: viewer.createdAt } },
      }),
    },
    from: () => ({
      select: (columns: string) => ({
        eq: () => ({
          single:
            columns === "automatic_replacement"
              ? storage.readPreference
              : async () => ({
                  data: {
                    role: storage.role,
                    created_at: viewer.createdAt,
                    email_verified_at: viewer.createdAt,
                  },
                }),
        }),
      }),
    }),
    rpc: async (name: string) => {
      switch (name) {
        case "restore_capacity_warnings":
          return storage.restore();
        case "get_operator_access":
          return storage.operator();
        case "get_creator_profile":
          return storage.profile();
        default:
          throw new Error("Unknown procedure");
      }
    },
  }),
}));

beforeEach(() => {
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "http://localhost");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "local");
  storage.readPreference.mockReset();
  storage.restore.mockReset();
  storage.role = "learner";
  storage.operator.mockReset().mockResolvedValue({ data: false });
  storage.profile.mockReset();
});
afterEach(() => {
  vi.unstubAllEnvs();
});

it("keeps the sample workspace accessible without offering hosted account controls", async () => {
  vi.stubEnv("VERCEL_ENV", "preview");
  vi.stubEnv("VERCEL_GIT_COMMIT_REF", "sample/playground");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", undefined);
  render(await AccountPage({ searchParams: Promise.resolve({}) }));
  expect(screen.getByText(/Preview creator/)).toBeVisible();
  expect(
    screen.getByRole("link", { name: "Open Creator Studio" }),
  ).toHaveAttribute("href", "/creator");
  expect(screen.queryByRole("button", { name: "Sign out" })).toBeNull();
  expect(screen.queryByRole("link", { name: "Change password" })).toBeNull();
  expect(screen.queryByText("Practice preferences")).toBeNull();
});

it("keeps unchanged public credit separate from sign-in and returns focus after cancelling an edit", async () => {
  storage.role = "creator";
  storage.profile.mockResolvedValue({
    data: { displayName: "Coach Example", revision: 2 },
  });
  storage.readPreference.mockResolvedValue({
    data: { automatic_replacement: false },
  });
  const user = userEvent.setup();
  render(await AccountPage({ searchParams: Promise.resolve({}) }));
  const creator = within(
    screen.getByRole("region", { name: "Creator profile" }),
  );
  expect(creator.getByText("Coach Example")).toBeVisible();
  expect(creator.queryByText(viewer.email)).toBeNull();
  const edit = creator.getByRole("button", { name: "Edit public name" });
  await user.click(edit);
  const dialog = screen.getByRole("dialog", { name: "Public creator name" });
  expect(dialog).toHaveAccessibleDescription(
    /fresh playlist review.*original credit/i,
  );
  const input = within(dialog).getByRole("textbox");
  expect(input).toHaveFocus();
  await user.clear(input);
  await user.type(input, "  Coach   Example  ");
  expect(
    within(dialog).getByRole("button", { name: "Save public name" }),
  ).toBeDisabled();
  await user.tab({ shift: true });
  expect(within(dialog).getByRole("button", { name: "Cancel" })).toHaveFocus();
  await user.tab();
  expect(input).toHaveFocus();
  await user.type(input, "Smith");
  await user.keyboard("{Escape}");
  expect(edit).toHaveFocus();
  expect(screen.queryByRole("dialog")).toBeNull();
  await user.click(edit);
  expect(screen.getByRole("textbox")).toHaveValue("Coach Example");
});

it("keeps Studio and practice available when public credit and operator checks fail", async () => {
  storage.role = "creator";
  storage.profile.mockRejectedValue(new Error("unavailable"));
  storage.operator.mockRejectedValue(new Error("unavailable"));
  storage.readPreference.mockResolvedValue({
    data: { automatic_replacement: false },
  });
  render(
    await AccountPage({
      searchParams: Promise.resolve({ password: "updated" }),
    }),
  );
  expect(screen.getByText(/password has been updated/)).toBeVisible();
  expect(
    screen.getByRole("link", { name: "Open Creator Studio" }),
  ).toHaveAttribute("href", "/creator");
  expect(screen.getByText("On")).toBeVisible();
  expect(
    screen.queryByRole("link", { name: /Review scenario reports/ }),
  ).toBeNull();
  for (const name of ["Creator profile", "Operator access"]) {
    const panel = within(screen.getByRole("region", { name }));
    expect(panel.getByRole("button", { name: "Retry" })).toBeEnabled();
  }
});

it("keeps sign-in and creator actions available while retrying an unavailable preference", async () => {
  storage.readPreference
    .mockRejectedValueOnce(new Error("offline"))
    .mockResolvedValueOnce({ data: { automatic_replacement: false } });
  const user = userEvent.setup();
  render(await AccountPage({ searchParams: Promise.resolve({}) }));
  expect(
    screen.getByRole("heading", { name: "Account settings" }),
  ).toBeVisible();
  expect(
    screen.getByRole("button", { name: "Enable creator access" }),
  ).toBeEnabled();
  expect(screen.getByRole("link", { name: "Change password" })).toBeVisible();
  expect(screen.getByRole("button", { name: "Sign out" })).toBeEnabled();
  const practice = within(
    screen.getByRole("region", { name: "Practice preferences" }),
  );
  expect(practice.getByRole("alert")).toHaveTextContent(/couldn’t load/);
  await user.click(practice.getByRole("button", { name: "Retry" }));
  expect(await practice.findByText("On")).toBeVisible();
  expect(practice.getByText(/50 unfinished sessions/)).toHaveTextContent(
    /ask before deleting/i,
  );
  expect(practice.queryByRole("button")).toBeNull();
});

it("retains automatic replacement on failure and announces only a confirmed restoration", async () => {
  storage.readPreference.mockResolvedValue({
    data: { automatic_replacement: true },
  });
  storage.restore
    .mockRejectedValueOnce(new Error("offline"))
    .mockResolvedValueOnce({ data: true });
  const user = userEvent.setup();
  render(await AccountPage({ searchParams: Promise.resolve({}) }));
  const practice = within(
    screen.getByRole("region", { name: "Practice preferences" }),
  );
  expect(practice.getByText("Off")).toBeVisible();
  expect(practice.getByText(/50 unfinished sessions/)).toHaveTextContent(
    /automatically deletes.*saved choices/,
  );
  await user.click(practice.getByRole("button", { name: "Restore warnings" }));
  expect(await practice.findByRole("alert")).toHaveTextContent(/try again/i);
  expect(practice.getByText("Off")).toBeVisible();
  await user.click(practice.getByRole("button", { name: "Restore warnings" }));
  expect(await screen.findByText(/warnings restored/i)).toHaveAttribute(
    "role",
    "status",
  );
  const dismiss = screen.getByRole("button", { name: "Dismiss notification" });
  dismiss.focus();
  await user.keyboard("{Enter}");
  expect(screen.queryByText(/warnings restored/i)).toBeNull();
  expect(practice.getByText(/50 unfinished sessions/)).toBeVisible();
  expect(practice.getByText("On")).toBeVisible();
  expect(practice.queryByRole("button")).toBeNull();
});
