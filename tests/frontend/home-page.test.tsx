import { render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import HomePage from "@/app/page";
import { HomePageView } from "@/components/home/HomePageView";
import { getCurrentAccount } from "@/server/auth/guards";
import { getHomePageData } from "@/server/home/service";
import type { HomePageData } from "@/contracts/home";
import type { SessionSummary } from "@/contracts/session";
import { homeData, homeScenario, homeViewer } from "./home-fixtures";
import { playlistSession } from "./playlist-fixtures";
import { sessionSummary, viewer } from "./session-fixtures";

vi.mock("server-only", () => ({}));
vi.mock("@/server/auth/guards", () => ({ getCurrentAccount: vi.fn() }));
vi.mock("@/server/home/service", () => ({ getHomePageData: vi.fn() }));

beforeEach(() => {
  vi.mocked(getCurrentAccount).mockReset().mockResolvedValue(null);
  vi.mocked(getHomePageData).mockReset().mockResolvedValue(homeData());
});

describe("Home server route", () => {
  it("passes canonical identity to the service and only role/verification to presentation", async () => {
    vi.mocked(getCurrentAccount).mockResolvedValue(viewer);
    vi.mocked(getHomePageData).mockResolvedValue(
      homeData({ resume: { status: "ready", data: null } }),
    );
    const result = await HomePage();
    expect(getHomePageData).toHaveBeenCalledExactlyOnceWith(viewer);
    expect(result.props.viewer).toEqual({
      role: "learner",
      emailVerified: true,
    });
    expect(Object.keys(result.props.viewer).sort()).toEqual([
      "emailVerified",
      "role",
    ]);
    render(result);
    expect(
      screen.getByRole("heading", {
        level: 1,
        name: "Pro level situation. Make your decision.",
      }),
    ).toBeVisible();
    expect(screen.queryByText(viewer.email)).not.toBeInTheDocument();
  });

  it("serves guests through the same public service without a fabricated account", async () => {
    render(await HomePage());
    expect(getHomePageData).toHaveBeenCalledExactlyOnceWith(null);
    expect(
      screen.getByText(
        "Step into a pro Valorant player’s POV. Make your call before the action unfolds, then see what they did and understand the reasoning behind each choice.",
      ),
    ).toBeVisible();
    expect(
      screen.getByRole("link", { name: "Start with the tutorial" }),
    ).toHaveAttribute("href", "/tutorial");
    expect(
      screen.getByRole("link", { name: "Visit the library" }),
    ).toHaveAttribute("href", "/library");
    expect(
      screen.getByRole("link", {
        name: `Explore moment: ${homeScenario().title}`,
      }),
    ).toHaveAttribute("href", `/library/${homeScenario().id}`);
  });

  it("keeps an unresolved identity failure at the existing error boundary", async () => {
    vi.mocked(getCurrentAccount).mockRejectedValue(
      new Error("identity unavailable"),
    );
    await expect(HomePage()).rejects.toThrow("identity unavailable");
    expect(getHomePageData).not.toHaveBeenCalled();
  });
});

describe("Home account states and saved practice", () => {
  it("offers one unanswered TenZ Decision Point as a link to the start of the Tutorial", () => {
    render(<HomePageView data={homeData()} viewer={null} />);
    const preview = screen.getByRole("link", {
      name: "Start the tutorial with TenZ on Bind",
    });
    expect(preview).toHaveAttribute("href", "/tutorial");
    expect(preview).toHaveTextContent("Clove · Round 11");
    expect(preview).toHaveTextContent(/Watch.*Decide.*Review/);
    expect(
      within(preview).getByRole("img", { name: /TenZ reloading/ }),
    ).toBeVisible();
    for (const text of [
      "You are finishing your reload while your team takes A. What do you do next?",
      "Throw Meddle toward site cover, then ready the rifle",
      "Keep the rifle ready and cover the next contact",
      "Advance with a teammate and retain Meddle",
    ])
      expect(within(preview).getByText(text)).toBeVisible();
    expect(within(preview).queryByRole("button")).toBeNull();
    expect(within(preview).queryByRole("radio")).toBeNull();
    expect(screen.queryByText("Learn how to make your first call.")).toBeNull();
  });

  const creatorMessage =
    "Turn a decision into a scenario. Put your lessons together in a playlist.";
  const verificationMessage =
    "Verify your email to play, save progress, and start creating.";

  it.each([
    {
      label: "guest",
      account: null,
      resume: { status: "guest" } as HomePageData["resume"],
      href: "/sign-up?returnTo=%2Faccount",
      action: "Get started as a creator",
      message: creatorMessage,
    },
    {
      label: "unverified learner",
      account: homeViewer({ emailVerified: false }),
      resume: { status: "unverified" } as HomePageData["resume"],
      href: "/check-email?returnTo=%2Faccount",
      action: "Verify your email",
      message: verificationMessage,
    },
    {
      label: "unverified creator",
      account: homeViewer({ role: "creator", emailVerified: false }),
      resume: { status: "unverified" } as HomePageData["resume"],
      href: "/check-email?returnTo=%2Faccount",
      action: "Verify your email",
      message: verificationMessage,
    },
    {
      label: "learner",
      account: homeViewer(),
      resume: { status: "ready", data: null } as HomePageData["resume"],
      href: "/account",
      action: "Create your own scenarios",
      message: creatorMessage,
    },
    {
      label: "creator",
      account: homeViewer({ role: "creator" }),
      resume: { status: "ready", data: null } as HomePageData["resume"],
      href: "/creator",
      action: "Open Creator",
      message: creatorMessage,
    },
  ])(
    "gives $label the existing account destination and no empty progress card",
    ({ account, resume, href, action, message }) => {
      const fetch = vi.fn();
      vi.stubGlobal("fetch", fetch);
      render(<HomePageView data={homeData({ resume })} viewer={account} />);
      const invitation = within(
        screen.getByRole("region", { name: "Have a moment worth studying?" }),
      );
      expect(invitation.queryByText(/bring your perspective/i)).toBeNull();
      expect(invitation.getByText(message)).toBeVisible();
      const creatorAction = invitation.getByRole("link");
      expect(creatorAction).toHaveAccessibleName(action);
      expect(creatorAction).toHaveAttribute("href", href);
      expect(
        screen.queryByRole("region", { name: "Saved session" }),
      ).not.toBeInTheDocument();
      expect(
        screen.getByRole("link", {
          name: "Start the tutorial with TenZ on Bind",
        }),
      ).toHaveAttribute("href", "/tutorial");
      expect(
        screen.getByRole("link", {
          name: `Explore moment: ${homeScenario().title}`,
        }),
      ).toBeVisible();
      expect(
        screen.queryByRole("heading", { name: "Watch. Decide. Compare." }),
      ).not.toBeInTheDocument();
      expect(fetch).not.toHaveBeenCalled();
    },
  );

  const playlist = playlistSession();
  const playlistSummary: SessionSummary = {
    ...sessionSummary(),
    id: playlist.id,
    target: playlist.target,
    title: playlist.title,
    playlist: playlist.playlist,
    answeredCount: 1,
  };
  it.each([
    { label: "legacy", session: { ...sessionSummary(), answeredCount: 2 } },
    {
      label: "single scenario",
      session: {
        ...sessionSummary(),
        target: { kind: "scenario" as const, scenarioId: homeScenario().id },
        title: "One saved moment",
        totalCount: 1,
      },
    },
    { label: "playlist", session: playlistSummary },
  ])(
    "resumes the actual $label session before the featured moment",
    ({ session }) => {
      const fetch = vi.fn();
      vi.stubGlobal("fetch", fetch);
      render(
        <HomePageView
          data={homeData({ resume: { status: "ready", data: session } })}
          viewer={homeViewer()}
        />,
      );
      const saved = screen.getByRole("region", { name: "Saved session" });
      expect(within(saved).getByText("Continue your session")).toBeVisible();
      expect(
        within(saved).getByRole("heading", { level: 2, name: session.title }),
      ).toBeVisible();
      expect(
        within(saved).getByText(
          `${session.answeredCount} of ${session.totalCount} decisions saved.`,
        ),
      ).toBeVisible();
      expect(
        within(saved).getByRole("link", { name: "Resume session" }),
      ).toHaveAttribute("href", `/play/${session.id}`);
      const preview = screen.getByRole("link", {
        name: "Start the tutorial with TenZ on Bind",
      });
      expect(
        preview.compareDocumentPosition(saved) &
          Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy();
      const feature = screen.getByRole("link", {
        name: `Explore moment: ${homeScenario().title}`,
      });
      expect(
        saved.compareDocumentPosition(feature) &
          Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy();
      if (session.playlist)
        expect(
          within(saved).getByText(
            `Playlist by ${session.playlist.credit.displayName}`,
          ),
        ).toBeVisible();
      expect(fetch).not.toHaveBeenCalled();
    },
  );

  it("keeps discovery usable when saved progress fails, with a real reload and History link", () => {
    render(
      <HomePageView
        data={homeData({ resume: { status: "unavailable" } })}
        viewer={homeViewer()}
      />,
    );
    const recovery = screen.getByRole("region", {
      name: "Your saved session couldn’t load.",
    });
    expect(
      within(recovery).getByRole("link", { name: "Retry saved session" }),
    ).toHaveAttribute("href", "/");
    expect(
      within(recovery).getByRole("link", { name: "View History" }),
    ).toHaveAttribute("href", "/history");
    for (const name of [
      "Study a player",
      "Playlists to study",
      "Explore moments",
    ])
      expect(screen.getByRole("heading", { name })).toBeVisible();
    expect(
      screen.getByRole("link", {
        name: `Explore moment: ${homeScenario().title}`,
      }),
    ).toBeVisible();
    expect(
      screen.getByRole("link", {
        name: "Start the tutorial with TenZ on Bind",
      }),
    ).toBeVisible();
    expect(
      screen.queryByRole("link", { name: /Resume session/ }),
    ).not.toBeInTheDocument();
  });

  it("keeps owned resume useful even when every public feed is unavailable", () => {
    render(
      <HomePageView
        viewer={homeViewer()}
        data={homeData({
          featured: { status: "unavailable" },
          moments: { status: "unavailable" },
          players: { status: "unavailable" },
          playlists: { status: "unavailable" },
          resume: { status: "ready", data: sessionSummary() },
        })}
      />,
    );
    expect(screen.getByRole("link", { name: /Resume session/ })).toBeVisible();
    expect(
      screen.getByRole("link", { name: /Retry featured moment/ }),
    ).toBeVisible();
    expect(screen.getByRole("link", { name: /Retry playlists/ })).toBeVisible();
  });

  it("has one main and H1, ordered section/card headings, and no autoplay or obsolete entry links", () => {
    const { container } = render(
      <HomePageView data={homeData()} viewer={null} />,
    );
    expect(screen.getAllByRole("main")).toHaveLength(1);
    expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
    expect(
      screen.getByRole("heading", { level: 2, name: homeScenario().title }),
    ).toBeVisible();
    expect(
      screen.getByRole("heading", { level: 3, name: "Taking space together" }),
    ).toBeVisible();
    expect(container.querySelector("video, iframe, audio")).toBeNull();
    expect(
      container.querySelector('a[href="/demo"], a[href="/play"]'),
    ).toBeNull();
  });
});
