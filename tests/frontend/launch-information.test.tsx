import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import HelpPage from "@/app/help/page";
import PrivacyPage from "@/app/privacy/page";
import { SiteFooter } from "@/components/SiteFooter";
import { HomePageView } from "@/components/home/HomePageView";
import { homeData } from "./home-fixtures";
import ConfirmEmailPage from "@/app/auth/confirm-email/page";
import { verifyEmailToken } from "@/server/auth/service";
import { getCurrentAccount } from "@/server/auth/guards";
import { viewer } from "./session-fixtures";

const config = vi.hoisted(() => ({
  appOrigin: "https://would-you-peek.example",
  releaseEnvironment: "production",
  supportEmail: "support@example.test" as string | null,
}));
vi.mock("server-only", () => ({}));
const navigation = vi.hoisted(() => ({ pathname: "/help" }));
vi.mock("next/navigation", () => ({ usePathname: () => navigation.pathname }));
vi.mock("@/server/config", () => ({ getServerAppConfig: () => config }));
vi.mock("@/server/auth/service", () => ({ verifyEmailToken: vi.fn() }));
vi.mock("@/server/auth/guards", () => ({ getCurrentAccount: vi.fn() }));
vi.mock("@/app/(auth)/actions", () => ({ confirmEmailAction: vi.fn() }));
afterEach(() => {
  vi.unstubAllEnvs();
});
beforeEach(() => {
  vi.mocked(getCurrentAccount).mockResolvedValue(null);
  navigation.pathname = "/help";
  window.history.replaceState(null, "", "/help");
  config.releaseEnvironment = "production";
  config.supportEmail = "support@example.test";
});

it("closes Home with a single brand, closing line and set of information links", () => {
  navigation.pathname = "/";
  render(
    <>
      <HomePageView data={homeData()} viewer={null} />
      <SiteFooter />
    </>,
  );
  const footer = screen.getByRole("contentinfo");
  expect(footer).toContainElement(
    screen.getByText(/make the call\. then learn why\./i),
  );
  expect(
    within(footer).getByRole("link", { name: "Would You Peek?" }),
  ).toHaveAttribute("href", "#top");
  for (const [name, href] of [
    ["Help", "/help"],
    ["Privacy", "/privacy"],
  ]) {
    const link = screen.getByRole("link", { name });
    expect(footer).toContainElement(link);
    expect(link).toHaveAttribute("href", href);
  }
});

it("keeps linked Help topics open while another topic is opened by keyboard", async () => {
  const user = userEvent.setup();
  render(await HelpPage());
  const first = screen.getByRole("button", {
    name: "Getting started",
    expanded: true,
  });
  for (const name of [
    "Sessions and History",
    "Creating Scenarios",
    "Creating Playlists",
    "Account and sign-in",
    "Playback and reporting",
  ]) {
    expect(screen.getByRole("button", { name, expanded: false })).toBeVisible();
    expect(screen.getByRole("link", { name: `Link to ${name}` })).toBeVisible();
  }
  await user.click(
    screen.getByRole("link", { name: "Link to Sessions and History" }),
  );
  const sessions = await screen.findByRole("button", {
    name: "Sessions and History",
    expanded: true,
  });
  await waitFor(() => expect(sessions).toHaveFocus());
  const scenarios = screen.getByRole("button", { name: "Creating Scenarios" });
  scenarios.focus();
  await user.keyboard("{Enter}");
  expect(scenarios).toHaveAttribute("aria-expanded", "true");
  expect(first).toHaveAttribute("aria-expanded", "true");
  expect(sessions).toHaveAttribute("aria-expanded", "true");
  expect(screen.getByText(/50 unfinished sessions/)).toBeVisible();
});

it("offers guest help, a real configured contact and footer destinations", async () => {
  render(
    <>
      {await HelpPage()}
      <SiteFooter />
    </>,
  );
  expect(screen.getByRole("heading", { name: "Help" })).toBeVisible();
  expect(
    screen.getByRole("link", { name: "support@example.test" }),
  ).toHaveAttribute("href", "mailto:support@example.test");
  expect(
    screen.getByRole("navigation", { name: "Help and information" }),
  ).toBeVisible();
  expect(
    within(screen.getByRole("contentinfo")).getByRole("link", {
      name: "Would You Peek?",
    }),
  ).toHaveAttribute("href", "/");
  expect(screen.getByRole("link", { name: "Privacy" })).toHaveAttribute(
    "href",
    "/privacy",
  );
  expect(
    screen.getByRole("link", { name: "Start the Tutorial" }),
  ).toHaveAttribute("href", "/tutorial");
  await userEvent.click(
    screen.getByRole("button", { name: "Creating Scenarios" }),
  );
  expect(screen.getByText(/uploads are unavailable/i)).toHaveTextContent(
    "YouTube",
  );
  expect(screen.getByRole("link", { name: "Sign in" })).toHaveAttribute(
    "href",
    "/sign-in?returnTo=%2Faccount",
  );
});

it.each([
  ["learner", "Account settings", "/account"],
  ["creator", "Open Creator Studio", "/creator"],
] as const)(
  "offers reachable next steps to a verified %s",
  async (role, action, href) => {
    vi.mocked(getCurrentAccount).mockResolvedValue({ ...viewer, role });
    render(await HelpPage());
    await userEvent.click(
      screen.getByRole("button", { name: "Sessions and History" }),
    );
    expect(screen.getByRole("link", { name: "Open History" })).toHaveAttribute(
      "href",
      "/history",
    );
    await userEvent.click(
      screen.getByRole("button", { name: "Creating Scenarios" }),
    );
    expect(screen.getByRole("link", { name: action })).toHaveAttribute(
      "href",
      href,
    );
  },
);

it("sends an unverified account to verification before saved practice or creation", async () => {
  vi.mocked(getCurrentAccount).mockResolvedValue({
    ...viewer,
    emailVerified: false,
  });
  render(await HelpPage());
  await userEvent.click(
    screen.getByRole("button", { name: "Sessions and History" }),
  );
  expect(
    screen.getByRole("link", { name: "Verify your email" }),
  ).toHaveAttribute("href", "/check-email?returnTo=%2Fhistory");
  expect(screen.queryByRole("link", { name: "Open History" })).toBeNull();
});

it("links directly to each visible Privacy section", () => {
  render(<PrivacyPage />);
  expect(
    screen.getByRole("heading", { level: 1, name: "Privacy" }),
  ).toBeVisible();
  const contents = screen.getByRole("navigation", { name: "Privacy sections" });
  for (const heading of screen.getAllByRole("heading", { level: 2 })) {
    expect(heading).toBeVisible();
    const link = within(contents).getByRole("link", {
      name: heading.textContent!,
    });
    expect(link).toHaveAttribute("href", `#${heading.id}`);
    expect(document.getElementById(heading.id)).toBe(heading);
  }
});

it("describes actual public/private data and support without promising deletion automation", () => {
  config.supportEmail = "privacy.requests.for.would.you.peek@example.test";
  render(<PrivacyPage />);
  expect(screen.getByText(/unfinished Scenario/i)).toHaveTextContent(
    "this browser",
  );
  expect(screen.getByText(/Creator drafts are private/)).toBeVisible();
  expect(screen.getByText(/public creator name/i)).toHaveTextContent(/email/);
  expect(screen.getByText(/original content snapshots/i)).toHaveTextContent(
    /withdraws/,
  );
  expect(screen.getByText(/reporting account/)).toHaveTextContent(
    /private report text/,
  );
  expect(screen.getByText(/upload controls/i)).toHaveTextContent(/YouTube/);
  expect(
    screen.getByText(/no self-service account deletion feature/),
  ).toBeVisible();
  expect(screen.getByText(/Cloudflare Turnstile/)).toBeVisible();
  expect(
    screen.getByRole("link", { name: config.supportEmail }),
  ).toHaveAttribute("href", `mailto:${config.supportEmail}`);
  expect(
    screen.getByRole("link", { name: "Get help using the app →" }),
  ).toHaveAttribute("href", "/help");
});

it("explains existing local recordings and directs data requests to the operator", () => {
  config.releaseEnvironment = "local";
  config.supportEmail = null;
  render(<PrivacyPage />);
  expect(screen.getByText(/existing uploaded recordings/i)).toHaveTextContent(
    /when enabled/i,
  );
  expect(screen.getByText(/local email inbox/i)).toBeVisible();
  expect(screen.getByText(/no support email/i)).toHaveTextContent(
    /person running it/i,
  );
  expect(screen.queryByText(/Turnstile|only YouTube recordings/i)).toBeNull();
  expect(document.querySelector('a[href^="mailto:"]')).toBeNull();
});

it("explains sample storage, limits and support without claiming connected account services", () => {
  vi.stubEnv("VERCEL_ENV", "preview");
  vi.stubEnv("VERCEL_GIT_COMMIT_REF", "sample");
  render(<PrivacyPage />);
  expect(screen.getByText(/saved only in this browser/i)).toHaveTextContent(
    /clearing site data/i,
  );
  expect(screen.getByText(/publishing/i)).toHaveTextContent(/other visitors/i);
  expect(screen.getByText(/can’t send reports/i)).toHaveTextContent(
    /Playlists/i,
  );
  expect(screen.getByText(/when an embedded video loads/i)).toHaveTextContent(
    "YouTube",
  );
  expect(screen.getByText(/person who shared/i)).toBeVisible();
  expect(
    screen.queryByText(
      /Supabase|Turnstile|support@example|local installation|account cookies/i,
    ),
  ).toBeNull();
});

it("describes local recordings without inventing a support address", async () => {
  config.releaseEnvironment = "local";
  config.supportEmail = null;
  render(await HelpPage());
  await userEvent.click(
    screen.getByRole("button", { name: "Creating Scenarios" }),
  );
  expect(screen.getByText(/uploaded recordings/i)).toHaveTextContent("YouTube");
  expect(screen.getByText(/no support email configured/)).toBeVisible();
  expect(document.querySelector('a[href^="mailto:"]')).toBeNull();
});

it("keeps Help usable in the sample workspace without a backend", async () => {
  vi.stubEnv("VERCEL_ENV", "preview");
  vi.stubEnv("VERCEL_GIT_COMMIT_REF", "sample");
  vi.mocked(getCurrentAccount).mockRejectedValue(new Error("Disconnected"));
  render(await HelpPage());
  for (const button of screen.getAllByRole("button", { expanded: false })) {
    await userEvent.click(button);
  }
  expect(screen.getByText(/saved only in this browser/i)).toBeVisible();
  expect(screen.getByText(/Playlists are unavailable/i)).toBeVisible();
  expect(screen.getByText(/uploads are unavailable/i)).toHaveTextContent(
    "YouTube",
  );
  expect(
    screen.queryByText(/report a problem|local installation|support@example/i),
  ).toBeNull();
  expect(screen.queryByRole("link", { name: "Sign in" })).toBeNull();
  for (const [name, href] of [
    ["Open History", "/history"],
    ["Open Creator Studio", "/creator"],
    ["Account settings", "/account"],
  ]) {
    expect(screen.getByRole("link", { name })).toHaveAttribute("href", href);
  }
});

it("renders a valid confirmation link without consuming the token", async () => {
  render(
    await ConfirmEmailPage({
      searchParams: Promise.resolve({
        type: "signup",
        token_hash: "a".repeat(64),
        next: "/history",
      }),
    }),
  );
  expect(screen.getByRole("button", { name: "Verify email" })).toBeVisible();
  expect(verifyEmailToken).not.toHaveBeenCalled();
  expect(document.querySelector('input[name="returnTo"]')).toHaveValue(
    "/history",
  );
  expect(screen.queryByText("a".repeat(64))).not.toBeInTheDocument();
});

it("recovery landing offers an explicit password-reset step", async () => {
  render(
    await ConfirmEmailPage({
      searchParams: Promise.resolve({
        type: "recovery",
        token_hash: "a".repeat(64),
        next: "/history",
      }),
    }),
  );
  expect(
    screen.getByRole("button", { name: "Continue to reset password" }),
  ).toBeVisible();
  expect(document.querySelector('input[name="returnTo"]')).toHaveValue(
    "/reset-password",
  );
  expect(verifyEmailToken).not.toHaveBeenCalled();
});

it("duplicate token inputs show recovery without rendering a submission token", async () => {
  render(
    await ConfirmEmailPage({
      searchParams: Promise.resolve({
        type: "signup",
        token_hash: ["a".repeat(64), "b".repeat(64)],
        next: "//attacker.example",
      }),
    }),
  );
  expect(
    screen.getByRole("heading", { name: "This link couldn’t be verified." }),
  ).toBeVisible();
  expect(
    screen.queryByRole("button", { name: "Verify email" }),
  ).not.toBeInTheDocument();
  expect(document.querySelector('input[name="token_hash"]')).toBeNull();
  expect(
    screen.getByRole("link", { name: "Resend verification email" }),
  ).toHaveAttribute("href", "/check-email?returnTo=%2Flibrary&resend=1");
  expect(screen.queryByRole("link", { name: /password reset/i })).toBeNull();
  expect(verifyEmailToken).not.toHaveBeenCalled();
  expect(screen.getByRole("link", { name: "Back to sign in" })).toHaveAttribute(
    "href",
    "/sign-in?returnTo=%2Flibrary",
  );
});
