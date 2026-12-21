import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it, vi } from "vitest";
import * as actions from "@/app/(auth)/actions";
import { SignInForm } from "@/components/auth/SignInForm";
import { SignUpForm } from "@/components/auth/SignUpForm";
import { ForgotPasswordForm } from "@/components/auth/ForgotPasswordForm";
import ForgotPasswordPage from "@/app/(auth)/forgot-password/page";
import { ResetPasswordForm } from "@/components/auth/ResetPasswordForm";
import { ResendVerificationForm } from "@/components/auth/ResendVerificationForm";
vi.mock("server-only", () => ({}));
vi.mock("@/app/(auth)/actions", () => ({
  signInAction: vi.fn(async () => ({
    status: "error",
    message: "Email or password is incorrect.",
    fieldErrors: { email: "Check your email." },
  })),
  signUpAction: vi.fn(async () => ({
    status: "success",
    message: "Check your inbox.",
  })),
  requestResetAction: vi.fn(async () => ({
    status: "success",
    message:
      "If this email has an account, a password reset link is on its way.",
  })),
  updatePasswordAction: vi.fn(async () => ({
    status: "success",
    message: "Password updated.",
  })),
  resendVerificationAction: vi.fn(async () => ({
    status: "success",
    message: "If this account needs verification, a fresh link is on its way.",
    retryAfter: 60,
  })),
}));
it("sends credential fields and safe destination while focusing server errors", async () => {
  const user = userEvent.setup();
  render(<SignInForm returnTo="/history" />);
  await user.type(screen.getByLabelText("Email"), "learner@example.test");
  await user.type(screen.getByLabelText("Password"), " WrongPassword123 ");
  await user.click(screen.getByRole("button", { name: "Sign in" }));
  const error = await screen.findByRole("alert");
  expect(error).toHaveFocus();
  const data = vi.mocked(actions.signInAction).mock.calls[0][1];
  expect(data.get("password")).toBe(" WrongPassword123 ");
  expect(data.get("returnTo")).toBe("/history");
  expect(screen.getByLabelText("Email")).toHaveAttribute(
    "aria-invalid",
    "true",
  );
});
it("does not submit a mismatched confirmation", async () => {
  const user = userEvent.setup();
  render(<SignUpForm />);
  await user.type(screen.getByLabelText("Email"), "learner@example.test");
  await user.type(screen.getByLabelText("New password"), "Abcd123!");
  await user.type(screen.getByLabelText("Confirm password"), "Different123!");
  await user.click(screen.getByRole("button", { name: "Create account" }));
  expect(actions.signUpAction).not.toHaveBeenCalled();
  expect(screen.getByLabelText("Confirm password")).toBeInvalid();
});
it.each([
  { Form: SignUpForm, label: "Create account", action: actions.signUpAction },
  {
    Form: ResetPasswordForm,
    label: "Update password",
    action: actions.updatePasswordAction,
  },
])(
  "accepts an eight-character password in $label",
  async ({ Form, label, action }) => {
    const user = userEvent.setup();
    render(<Form />);
    const email = screen.queryByLabelText("Email");
    if (email) await user.type(email, "learner@example.test");
    const password = screen.getByLabelText("New password");
    const confirmation = screen.getByLabelText("Confirm password");
    expect(password).toHaveAttribute("minlength", "8");
    expect(confirmation).toHaveAttribute("minlength", "8");
    expect(password).toHaveAttribute("maxlength", "128");
    expect(password).toHaveAccessibleDescription(
      "Use 8–128 characters with uppercase, lowercase, a number and a symbol.",
    );
    await user.type(password, "Abcd123!");
    await user.type(confirmation, "Abcd123!");
    await user.click(screen.getByRole("button", { name: label }));
    await screen.findByRole("status");
    const data = vi.mocked(action).mock.calls.at(-1)![1];
    expect(data.get("password")).toBe("Abcd123!");
    expect(data.get("confirmPassword")).toBe("Abcd123!");
  },
);
it("offers password recovery with retry feedback and a way back to sign in", async () => {
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "http://127.0.0.1");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "local");
  vi.stubEnv("NEXT_PUBLIC_APP_URL", "http://127.0.0.1");
  vi.stubEnv("WYP_DEPLOYMENT_MODE", "local");
  try {
    render(ForgotPasswordPage());
  } finally {
    vi.unstubAllEnvs();
  }
  expect(
    screen.getByRole("heading", { name: "Forgot password" }),
  ).toBeVisible();
  expect(screen.getByRole("link", { name: "Sign in" })).toHaveAttribute(
    "href",
    "/sign-in",
  );
  const user = userEvent.setup();
  await user.type(screen.getByLabelText("Email"), "missing-domain{Enter}");
  expect(screen.getByRole("alert")).toHaveFocus();
  expect(screen.getByLabelText("Email")).toHaveAccessibleDescription(
    "Enter a valid email address.",
  );
});
it("shows generic reset response without revealing account existence", async () => {
  const user = userEvent.setup();
  render(<ForgotPasswordForm />);
  await user.type(screen.getByLabelText("Email"), "unknown@example.test");
  await user.click(screen.getByRole("button", { name: "Send reset link" }));
  expect(await screen.findByRole("status")).toHaveTextContent(
    "If this email has an account",
  );
});
it("reveals verification resend by keyboard and keeps the selected preview", async () => {
  const user = userEvent.setup();
  render(
    <ResendVerificationForm returnTo="/library/tenz-bind-clove-utility-before-contact" />,
  );
  expect(screen.queryByRole("textbox")).toBeNull();
  await user.tab();
  expect(
    screen.getByRole("button", { name: "Resend verification email" }),
  ).toHaveFocus();
  await user.keyboard("{Enter}");
  expect(screen.getByLabelText("Email")).toHaveFocus();
  await user.type(screen.getByLabelText("Email"), "learner@example.test");
  await user.click(
    screen.getByRole("button", { name: "Resend verification email" }),
  );
  expect(await screen.findByRole("status")).toHaveTextContent("fresh link");
  expect(
    await screen.findByRole("button", { name: "Try again in 60s" }),
  ).toBeDisabled();
  expect(
    vi
      .mocked(actions.resendVerificationAction)
      .mock.calls.at(-1)?.[1]
      .get("returnTo"),
  ).toBe("/library/tenz-bind-clove-utility-before-contact");
});
it("lets players inspect and correct their password without losing either entry", async () => {
  const user = userEvent.setup();
  render(<ResetPasswordForm />);
  const password = screen.getByLabelText("New password");
  const confirmation = screen.getByLabelText("Confirm password");
  await user.type(password, "Abcd1234");
  expect(screen.getByRole("list")).toHaveTextContent("Needed Symbol");
  await user.keyboard("!");
  expect(screen.getByRole("list")).toHaveTextContent("Met Symbol");
  await user.type(confirmation, "Abcd1234");
  for (const name of ["Show new password", "Show password confirmation"])
    await user.click(screen.getByRole("button", { name }));
  await user.click(screen.getByRole("button", { name: "Update password" }));
  expect(password).toHaveAttribute("type", "text");
  expect(confirmation).toHaveAttribute("type", "text");
  expect(password).toHaveValue("Abcd1234!");
  expect(confirmation).toHaveValue("Abcd1234");
  expect(confirmation).toHaveAccessibleDescription("Passwords must match.");
  expect(
    screen.getByRole("link", { name: "Confirm password" }),
  ).toHaveAttribute("href", "#" + confirmation.id);
  expect(actions.updatePasswordAction).not.toHaveBeenCalled();
});
it("offers a fresh reset link after recovery authorization expires", async () => {
  vi.mocked(actions.updatePasswordAction).mockResolvedValueOnce({
    status: "error",
    message: "Request a new reset link.",
  });
  const user = userEvent.setup();
  render(<ResetPasswordForm />);
  await user.type(screen.getByLabelText("New password"), "Abcd123!");
  await user.type(screen.getByLabelText("Confirm password"), "Abcd123!{Enter}");
  expect(await screen.findByRole("alert")).toHaveFocus();
  expect(
    screen.getByRole("link", { name: "Request a new reset link" }),
  ).toHaveAttribute("href", "/forgot-password");
});
it("disables repeated submissions during recovery", async () => {
  let resolve!: (value: { status: "success"; message: string }) => void;
  vi.mocked(actions.updatePasswordAction).mockImplementationOnce(
    () => new Promise((r) => (resolve = r)),
  );
  const user = userEvent.setup();
  render(<ResetPasswordForm />);
  await user.type(screen.getByLabelText("New password"), "Abcd123!");
  await user.type(screen.getByLabelText("Confirm password"), "Abcd123!");
  await user.click(screen.getByRole("button", { name: "Update password" }));
  expect(screen.getByRole("button", { name: "Please wait…" })).toBeDisabled();
  resolve({ status: "success", message: "Updated" });
  await waitFor(() =>
    expect(screen.getByRole("status")).toHaveTextContent("Updated"),
  );
});

it("keeps the selected scenario in verification links and Library as the default", () => {
  const view = render(
    <SignInForm returnTo="/library/tenz-bind-clove-utility-before-contact" />,
  );
  const href = screen
    .getByRole("link", { name: "Resend verification email" })
    .getAttribute("href")!;
  expect(new URL(href, "http://localhost").searchParams.get("resend")).toBe(
    "1",
  );
  expect(new URL(href, "http://localhost").searchParams.get("returnTo")).toBe(
    "/library/tenz-bind-clove-utility-before-contact",
  );
  view.rerender(<SignInForm />);
  expect(document.querySelector('input[name="returnTo"]')).toHaveValue(
    "/library",
  );
});

it("offers password recovery and a keyboard toggle without changing the password", async () => {
  const user = userEvent.setup();
  render(<SignInForm />);
  const password = screen.getByLabelText("Password");
  expect(password).toHaveAttribute("autocomplete", "current-password");
  expect(screen.getByLabelText("Email")).toHaveAttribute(
    "autocomplete",
    "email",
  );
  expect(
    screen.getByRole("link", { name: "Forgot password?" }),
  ).toHaveAttribute("href", "/forgot-password");
  await user.type(password, "My password");
  await user.tab();
  const toggle = screen.getByRole("button", {
    name: "Show password",
    pressed: false,
  });
  expect(toggle).toHaveFocus();
  await user.keyboard("{Enter}");
  expect(toggle).toHaveAttribute("aria-pressed", "true");
  expect(password).toHaveAttribute("type", "text");
  expect(password).toHaveValue("My password");
  await user.keyboard(" ");
  expect(password).toHaveAttribute("type", "password");
  expect(password).toHaveValue("My password");
});

it("updates all five requirements as the new password changes", async () => {
  const user = userEvent.setup();
  render(<SignUpForm />);
  const input = screen.getByLabelText("New password");
  const confirmation = screen.getByLabelText("Confirm password");
  for (const field of [input, confirmation])
    expect(field).toHaveAttribute("autocomplete", "new-password");
  const rules = screen.getByRole("list", { name: "Password requirements" });
  await user.type(input, "Abcde12 ");
  for (const rule of ["8–128 characters", "Uppercase", "Lowercase", "Number"])
    expect(rules).toHaveTextContent("Met " + rule);
  expect(rules).toHaveTextContent("Needed Symbol");
  await user.keyboard("!");
  expect(rules).toHaveTextContent("Met Symbol");
  await user.clear(input);
  expect(rules).toHaveTextContent("Needed 8–128 characters");
  expect(rules).not.toHaveTextContent("Met");
});

it("gives a focused summary and linked field errors while keeping corrections local", async () => {
  const user = userEvent.setup();
  render(<SignUpForm />);
  const email = screen.getByLabelText("Email");
  const password = screen.getByLabelText("New password");
  const confirmation = screen.getByLabelText("Confirm password");
  await user.type(email, "missing-domain");
  await user.type(password, "abcdefgh");
  await user.type(confirmation, "Password!");
  await user.click(screen.getByRole("button", { name: "Create account" }));
  const summary = screen.getByRole("alert");
  expect(summary).toHaveFocus();
  expect(summary).toHaveTextContent("Email");
  expect(summary).toHaveTextContent("New password");
  expect(summary).toHaveTextContent("Confirm password");
  expect(email).toHaveAccessibleDescription("Enter a valid email address.");
  expect(password).toBeInvalid();
  expect(confirmation).toHaveAccessibleDescription("Passwords must match.");
  expect(email).toHaveValue("missing-domain");
  expect(password).toHaveValue("abcdefgh");
  expect(confirmation).toHaveValue("Password!");
  expect(actions.signUpAction).not.toHaveBeenCalled();
  await user.clear(email);
  await user.type(email, "player@example.test");
  await user.clear(confirmation);
  await user.type(confirmation, "abcdefgh");
  await user.click(screen.getByRole("button", { name: "Create account" }));
  expect(actions.signUpAction).not.toHaveBeenCalled();
  expect(screen.getByRole("alert")).not.toHaveTextContent("Confirm password");
});

it("keeps registration pending once, then allows a retry after the server cooldown", async () => {
  let finish!: (result: {
    status: "error";
    message: string;
    retryAfter: number;
  }) => void;
  vi.mocked(actions.signUpAction).mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  );
  const user = userEvent.setup();
  render(<SignUpForm />);
  await user.type(screen.getByLabelText("Email"), "player@example.test");
  await user.type(screen.getByLabelText("New password"), "Password1!");
  await user.type(screen.getByLabelText("Confirm password"), "Password1!");
  await user.dblClick(screen.getByRole("button", { name: "Create account" }));
  expect(actions.signUpAction).toHaveBeenCalledOnce();
  expect(
    screen.getByRole("button", { name: "Please wait…", busy: true }),
  ).toBeDisabled();
  expect(screen.getByRole("status")).toHaveTextContent("Please wait…");
  finish({
    status: "error",
    message: "Please try again later.",
    retryAfter: 1,
  });
  expect(
    await screen.findByRole("button", { name: "Try again in 1s" }),
  ).toBeDisabled();
  await waitFor(
    () =>
      expect(
        screen.getByRole("button", { name: "Create account" }),
      ).toBeEnabled(),
    { timeout: 2500 },
  );
  expect(screen.getByLabelText("New password")).toHaveValue("Password1!");
});
