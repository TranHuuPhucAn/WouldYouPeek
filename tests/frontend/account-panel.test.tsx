import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it, vi } from "vitest";
import { AccountPanel } from "@/components/account/AccountPanel";
import { enableCreatorAccess } from "@/lib/client/account-api";
import { viewer } from "./session-fixtures";
const router = vi.hoisted(() => ({ refresh: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));
vi.mock("@/app/(auth)/actions", () => ({ signOutAction: vi.fn() }));
vi.mock("@/components/auth/AuthStateSync", () => ({
  invalidateAccountView: vi.fn(),
}));
vi.mock("@/lib/client/account-api", () => ({ enableCreatorAccess: vi.fn() }));
it("keeps the verified sign-in email private with protected password change and separate sign-out", () => {
  render(<AccountPanel viewer={viewer} />);
  const details = within(
    screen.getByRole("region", { name: "Sign-in details" }),
  );
  expect(details.getByText(viewer.email)).toBeVisible();
  expect(details.getByText(/private/i)).toBeVisible();
  expect(details.getByText(/Verified/)).toBeVisible();
  expect(
    details.getByRole("link", { name: "Change password" }),
  ).toHaveAttribute("href", "/reset-password");
  expect(screen.getByRole("button", { name: "Sign out" })).toBeEnabled();
  expect(details.queryByRole("button", { name: "Sign out" })).toBeNull();
});
it("waits for enrollment confirmation and preserves learner access", async () => {
  let resolve!: (
    value: Awaited<ReturnType<typeof enableCreatorAccess>>,
  ) => void;
  vi.mocked(enableCreatorAccess).mockImplementationOnce(
    () => new Promise((r) => (resolve = r)),
  );
  const user = userEvent.setup();
  render(<AccountPanel viewer={viewer} />);
  await user.click(
    screen.getByRole("button", { name: "Enable creator access" }),
  );
  expect(
    screen.queryByRole("link", { name: "Open Creator Studio" }),
  ).not.toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Enabling…" })).toBeDisabled();
  resolve({ ...viewer, role: "creator", capabilities: ["learn", "create"] });
  expect(
    await screen.findByRole("link", { name: "Open Creator Studio" }),
  ).toHaveAttribute("href", "/creator");
  expect(screen.getByRole("status")).toHaveTextContent(/saved practice/);
});
it("offers retry without optimistic role change after failure", async () => {
  vi.mocked(enableCreatorAccess).mockRejectedValueOnce(new Error("Offline"));
  const user = userEvent.setup();
  render(<AccountPanel viewer={viewer} />);
  await user.click(
    screen.getByRole("button", { name: "Enable creator access" }),
  );
  expect(await screen.findByRole("alert")).toHaveTextContent("try again");
  expect(
    screen.queryByRole("link", { name: "Open Creator Studio" }),
  ).not.toBeInTheDocument();
});
it("only exposes operator access from its separate verified membership flag", () => {
  const view = render(
    <AccountPanel
      viewer={{ ...viewer, role: "creator", capabilities: ["learn", "create"] }}
    />,
  );
  expect(
    screen.queryByRole("link", { name: /Review scenario reports/ }),
  ).not.toBeInTheDocument();
  view.rerender(<AccountPanel viewer={viewer} operatorAccess />);
  expect(
    screen.getByRole("link", { name: /Review scenario reports/ }),
  ).toHaveAttribute("href", "/operator/reports");
  view.rerender(
    <AccountPanel
      viewer={{ ...viewer, emailVerified: false }}
      operatorAccess
    />,
  );
  expect(
    screen.queryByRole("link", { name: /Review scenario reports/ }),
  ).not.toBeInTheDocument();
});
