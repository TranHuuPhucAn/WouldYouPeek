import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it, vi } from "vitest";
import { SiteHeader } from "@/components/navigation/SiteHeader";
import NotFound from "@/app/not-found";
import ErrorPage from "@/app/error";
import SampleUnavailable from "@/app/sample-unavailable/page";
import { viewer } from "./session-fixtures";
const navigation = vi.hoisted(() => ({ pathname: "/library" }));
vi.mock("next/navigation", () => ({
  usePathname: () => navigation.pathname,
  useSearchParams: () => new URLSearchParams(location.search),
}));
it("offers a keyboard retry of the failed route without exposing the cause", async () => {
  const retry = vi.fn();
  const user = userEvent.setup();
  render(<ErrorPage retry={retry} />);
  expect(screen.getByRole("alert")).toHaveTextContent(
    "We couldn’t load this page.",
  );
  await user.tab();
  expect(screen.getByRole("button", { name: "Retry" })).toHaveFocus();
  await user.keyboard("{Enter}");
  expect(retry).toHaveBeenCalledOnce();
});
it("explains connected-only features and offers Library first in the sample workspace", () => {
  vi.stubEnv("VERCEL_ENV", "preview");
  vi.stubEnv("VERCEL_GIT_COMMIT_REF", "sample");
  try {
    render(<SampleUnavailable />);
    expect(screen.getByRole("heading")).toHaveTextContent(/connected/i);
    expect(screen.getAllByRole("link")[0]).toHaveAccessibleName("Open Library");
    expect(screen.getByRole("link", { name: "Open Library" })).toHaveAttribute(
      "href",
      "/library",
    );
    expect(screen.getByRole("link", { name: "Get help" })).toHaveAttribute(
      "href",
      "/help",
    );
  } finally {
    vi.unstubAllEnvs();
  }
});
it("uses neutral unavailable-page copy and puts Home before Library and Help", () => {
  render(<NotFound />);
  expect(
    screen.getByRole("heading", { name: "This page isn’t available." }),
  ).toBeVisible();
  for (const [name, href] of [
    ["Back to home", "/"],
    ["Open Library", "/library"],
    ["Get help", "/help"],
  ])
    expect(screen.getByRole("link", { name })).toHaveAttribute("href", href);
  expect(screen.getAllByRole("link")[0]).toHaveAccessibleName("Back to home");
});
it("offers guests preview and authentication navigation", () => {
  render(<SiteHeader viewer={null} />);
  expect(
    screen.getByRole("link", { name: "Would You Peek? home" }),
  ).toHaveAttribute("href", "/");
  expect(screen.getByRole("link", { name: "Tutorial" })).toHaveAttribute(
    "href",
    "/tutorial",
  );
  expect(screen.getByRole("link", { name: "Library" })).toHaveAttribute(
    "href",
    "/library",
  );
  expect(screen.getByRole("link", { name: "Sign in" })).toHaveAttribute(
    "href",
    "/sign-in",
  );
  expect(screen.getByRole("link", { name: "Create account" })).toHaveAttribute(
    "href",
    "/sign-up",
  );
  expect(
    screen.queryByRole("link", { name: "History" }),
  ).not.toBeInTheDocument();
});
it("tabs from the primary destinations to sign-in and registration on desktop", async () => {
  const user = userEvent.setup();
  render(<SiteHeader viewer={null} />);
  screen.getByRole("link", { name: "Home" }).focus();
  for (const name of ["Library", "Tutorial", "Sign in", "Create account"]) {
    await user.tab();
    expect(screen.getByRole("link", { name })).toHaveFocus();
  }
});
it.each([
  ["/sign-in", "Sign in"],
  ["/sign-up", "Create account"],
])("indicates the current guest destination at %s", (pathname, name) => {
  navigation.pathname = pathname;
  render(<SiteHeader viewer={null} />);
  expect(screen.getByRole("link", { current: "page" })).toHaveAccessibleName(
    name,
  );
});
it("announces the menu state and returns focus on Escape from a link", async () => {
  const user = userEvent.setup();
  render(<SiteHeader viewer={viewer} />);
  const trigger = screen.getByRole("button", { name: "Menu", expanded: false });
  trigger.focus();
  await user.keyboard("{Enter}");
  expect(trigger).toHaveAttribute("aria-expanded", "true");
  await user.tab();
  expect(screen.getByRole("link", { name: "Home" })).toHaveFocus();
  await user.tab();
  expect(screen.getByRole("link", { name: "Library" })).toHaveFocus();
  await user.keyboard("{Escape}");
  expect(trigger).toHaveAttribute("aria-expanded", "false");
  expect(trigger).toHaveFocus();
});
it("keeps focus in navigation when a tap opens Menu without focusing it first", () => {
  render(<SiteHeader viewer={viewer} />);
  const trigger = screen.getByRole("button", { name: "Menu" });
  fireEvent.click(trigger);
  expect(trigger).toHaveFocus();
});
it("dismisses the menu when focus moves into the page", async () => {
  const user = userEvent.setup();
  render(
    <>
      <SiteHeader viewer={viewer} />
      <button>Start Scenario</button>
    </>,
  );
  const trigger = screen.getByRole("button", { name: "Menu" });
  await user.click(trigger);
  expect(trigger).toHaveAttribute("aria-expanded", "true");
  await user.click(screen.getByRole("button", { name: "Start Scenario" }));
  expect(trigger).toHaveAttribute("aria-expanded", "false");
});
it("dismisses the menu immediately when a destination is selected", async () => {
  const user = userEvent.setup();
  render(
    <div onClickCapture={(event) => event.preventDefault()}>
      <SiteHeader viewer={viewer} />
    </div>,
  );
  const trigger = screen.getByRole("button", { name: "Menu" });
  await user.click(trigger);
  expect(trigger).toHaveAttribute("aria-expanded", "true");
  await user.click(screen.getByRole("link", { name: "Library" }));
  expect(trigger).toHaveAttribute("aria-expanded", "false");
});
it("learners retain library/history/account navigation", () => {
  render(<SiteHeader viewer={viewer} />);
  expect(screen.getByRole("link", { name: "Tutorial" })).toHaveAttribute(
    "href",
    "/tutorial",
  );
  expect(screen.getByRole("link", { name: "Library" })).toBeVisible();
  expect(screen.getByRole("link", { name: "History" })).toBeVisible();
  expect(screen.getByRole("link", { name: "Account" })).toHaveAttribute(
    "href",
    "/account",
  );
  expect(
    screen.queryByRole("link", { name: "Creator" }),
  ).not.toBeInTheDocument();
});
it("creators keep learner navigation alongside creator space", () => {
  render(
    <SiteHeader
      viewer={{ ...viewer, role: "creator", capabilities: ["learn", "create"] }}
    />,
  );
  for (const name of [
    "Home",
    "Library",
    "Tutorial",
    "History",
    "Creator",
    "Account",
  ])
    expect(screen.getByRole("link", { name })).toBeVisible();
});

it.each([
  "/library",
  "/library/players/one",
  "/library/scenario",
  "/play/session",
])("marks Library active at %s without retired tabs", (pathname) => {
  navigation.pathname = pathname;
  render(<SiteHeader viewer={viewer} />);
  expect(screen.getByRole("link", { name: "Library" })).toHaveAttribute(
    "aria-current",
    "page",
  );
  expect(screen.queryByRole("link", { name: "Play" })).not.toBeInTheDocument();
  expect(screen.queryByRole("link", { name: "Demo" })).not.toBeInTheDocument();
});

it.each([
  [
    "/sign-in",
    "returnTo=%2Flibrary%2Fbind-clove-smoke-contest",
    "/library/bind-clove-smoke-contest",
  ],
  ["/sign-up", "returnTo=%2F%2Fexample.org", "/library"],
  ["/check-email", "returnTo=/history&returnTo=/creator", "/library"],
  [
    "/auth/confirm-email",
    "next=/history&type=signup&token_hash=secret",
    "/history",
  ],
])(
  "carries only a validated destination through both guest links on %s",
  (pathname, search, destination) => {
    navigation.pathname = pathname;
    history.replaceState(null, "", pathname + "?" + search);
    render(<SiteHeader viewer={null} />);
    for (const [name, path] of [
      ["Sign in", "/sign-in"],
      ["Create account", "/sign-up"],
    ]) {
      expect(screen.getByRole("link", { name })).toHaveAttribute(
        "href",
        path + "?returnTo=" + encodeURIComponent(destination),
      );
    }
    history.replaceState(null, "", "/");
  },
);
