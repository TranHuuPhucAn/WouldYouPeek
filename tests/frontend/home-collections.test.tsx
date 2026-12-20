import type { AnchorHTMLAttributes } from "react";
import { render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { HomeHero, HomeMomentCard } from "@/components/home/HomeHero";
import {
  HomePlayerSection,
  HomePlaylistSection,
  HomeMomentSection,
} from "@/components/home/HomeCollections";
import { HomePageView } from "@/components/home/HomePageView";
import SampleWorkspace from "@/components/preview/SampleWorkspace";
import { initialState } from "@/lib/sample-preview/store";
import { homeData, homeScenario, homeViewer } from "./home-fixtures";
import { preview } from "./playlist-fixtures";
import { sessionSummary } from "./session-fixtures";

vi.mock("next/link", () => ({
  default: ({
    prefetch,
    ...props
  }: AnchorHTMLAttributes<HTMLAnchorElement> & { prefetch?: boolean }) => (
    <a
      {...props}
      data-prefetch={prefetch === undefined ? "default" : String(prefetch)}
    />
  ),
}));

describe("Home moments", () => {
  it("offers the same Library preview through the featured action and editorial card", () => {
    const moment = homeScenario({
      topic: "Risk while disadvantaged",
      editorialPrompt:
        "At 35 HP and down a player, how do you contest this smoked approach?",
    });
    const { container } = render(
      <HomeHero featured={{ status: "ready", data: moment }} />,
    );
    const feature = within(
      screen.getByRole("region", { name: "Featured Moment" }),
    );
    expect(
      feature.getByRole("heading", { level: 2, name: moment.title }),
    ).toBeVisible();
    expect(screen.getByText("TenZ · Bind · Clove")).toBeVisible();
    expect(
      feature.getByRole("link", { name: `Explore moment: ${moment.title}` }),
    ).toHaveAttribute("href", `/library/${moment.id}`);
    const card = feature.getByRole("link", {
      name: /At 35 HP and down a player/,
    });
    expect(card).toHaveAttribute("href", `/library/${moment.id}`);
    expect(card).toHaveTextContent(moment.topic);
    expect(card).toHaveTextContent("Curated · AI-authored analysis");
    expect(
      container.querySelector("iframe, video, audio, img, time"),
    ).toBeNull();
  });

  it("uses a replacement's public title and topic in place of the editorial prompt", () => {
    const replacement = {
      ...homeScenario({
        id: "replacement",
        title: "Defend the site",
        topic: "Timing",
      }),
      question: "Private replacement question",
    };
    render(<HomeHero featured={{ status: "ready", data: replacement }} />);
    const card = screen.getByRole("link", { name: /Timing/ });
    expect(card).toHaveAttribute("href", "/library/replacement");
    expect(card).toHaveTextContent("Defend the site");
    expect(card).not.toHaveTextContent(/At 35 HP|Private replacement question/);
  });

  it.each([
    {
      editorialOrigin: "curated" as const,
      provenance: "ai" as const,
      label: "Curated · AI-authored analysis",
    },
    {
      editorialOrigin: "creator" as const,
      provenance: "creator" as const,
      label: "Creator-authored analysis",
    },
    {
      editorialOrigin: "creator" as const,
      provenance: "ai-assisted" as const,
      label: "Creator-reviewed · AI-assisted analysis",
    },
    {
      editorialOrigin: "creator" as const,
      provenance: "ai" as const,
      label: "AI-authored analysis",
    },
  ])(
    "keeps $editorialOrigin/$provenance attribution truthful",
    ({ editorialOrigin, provenance, label }) => {
      render(
        <HomeMomentCard
          moment={homeScenario({ editorialOrigin, provenance })}
        />,
      );
      expect(screen.getByText(label)).toBeVisible();
    },
  );

  it("omits unavailable map/agent cleanly and retains complete long text", () => {
    const title =
      "A particularly long moment title that should remain fully readable without a tooltip";
    render(
      <HomeMomentCard
        moment={homeScenario({ title, map: null, agent: null })}
      />,
    );
    expect(screen.getByRole("heading", { name: title })).toBeVisible();
    expect(screen.getByText("TenZ", { selector: "p" })).toBeVisible();
    expect(screen.queryByText(/null|undefined/)).not.toBeInTheDocument();
  });

  it.each<[string | null, string | null, string]>([
    [null, "Clove", "TenZ · Clove"],
    ["Bind", null, "TenZ · Bind"],
    [null, null, "TenZ"],
  ])(
    "shows only available featured metadata for %s and %s",
    (map, agent, text) => {
      render(
        <HomeHero
          featured={{ status: "ready", data: homeScenario({ map, agent }) }}
        />,
      );
      expect(screen.getByText(text)).toBeVisible();
    },
  );

  it("distinguishes a healthy empty feature from a failed read", () => {
    const view = render(
      <HomeHero featured={{ status: "ready", data: null }} />,
    );
    expect(
      screen.getByText("Published moments will appear here."),
    ).toBeVisible();
    expect(screen.queryByText(/couldn’t load/)).not.toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: /Explore the Library/ }),
    ).toHaveAttribute("href", "/library");
    view.rerender(<HomeHero featured={{ status: "unavailable" }} />);
    expect(
      screen.getByText("The featured moment couldn’t load."),
    ).toBeVisible();
    expect(
      screen.getByRole("link", { name: /Retry featured moment/ }),
    ).toHaveAttribute("href", "/");
    expect(
      screen.queryByText("Published moments will appear here."),
    ).not.toBeInTheDocument();
  });
});

describe("Home collections", () => {
  it("keeps the preferred sample Scenario out of Explore and limits the ordered collections", () => {
    const state = initialState();
    const publication = state.publications["bind-classic-contact"];
    const ids = ["a", "b", "bind-clove-smoke-contest", "c", "d"];
    state.publications = Object.fromEntries(
      ids.map((id) => [
        id,
        {
          ...publication,
          playerId: id,
          content: {
            ...publication.content,
            title: `Scenario ${id}`,
            source: { ...publication.content.source, player: `Player ${id}` },
          },
        },
      ]),
    );
    const storage = vi
      .spyOn(Storage.prototype, "getItem")
      .mockReturnValue(JSON.stringify(state));
    try {
      render(<SampleWorkspace view="home" />);
      expect(
        screen.getByRole("region", { name: "Featured Moment" }),
      ).toHaveTextContent("Scenario bind-clove-smoke-contest");
      const titles = (name: string) =>
        within(screen.getByRole("region", { name }))
          .getAllByRole("heading", { level: 3 })
          .map((heading) => heading.textContent);
      expect(titles("Explore moments")).toEqual([
        "Scenario a",
        "Scenario b",
        "Scenario c",
      ]);
      expect(titles("Study a player")).toEqual([
        "Player a",
        "Player b",
        "Player bind-clove-smoke-contest",
        "Player c",
      ]);
    } finally {
      storage.mockRestore();
    }
  });

  it("offers the full collections in order after Featured Moment", () => {
    render(<HomePageView data={homeData()} viewer={null} />);
    const regions = screen.getAllByRole("region", {
      name: /Featured Moment|Study a player|Playlists to study|Explore moments/,
    });
    expect(regions).toHaveLength(4);
    expect(regions[0]).toHaveAccessibleName("Featured Moment");
    const destinations = [
      ["Study a player", "View all players", "/library"],
      ["Playlists to study", "Browse playlists", "/library/playlists"],
      ["Explore moments", "Browse scenarios", "/library"],
    ];
    destinations.forEach(([heading, name, href], index) => {
      const collection = regions[index + 1];
      expect(collection).toHaveAccessibleName(heading);
      expect(within(collection).getByRole("link", { name })).toHaveAttribute(
        "href",
        href,
      );
      expect(collection.querySelector("img, video, iframe, audio")).toBeNull();
    });
  });

  it.each([1, 12])(
    "uses the exact aggregated scenario count of %i and the existing player path",
    (count) => {
      const player = homeScenario().player;
      render(
        <HomePlayerSection
          section={{
            status: "ready",
            data: [{ player, scenarioCount: count }],
          }}
        />,
      );
      expect(screen.getByRole("article")).toHaveTextContent(
        `${count} ${count === 1 ? "scenario" : "scenarios"}`,
      );
      expect(screen.getByRole("link", { name: "TenZ" })).toHaveAttribute(
        "href",
        `/library/players/${player.id}`,
      );
    },
  );

  it("shows an honest empty player state instead of zero-count cards", () => {
    render(<HomePlayerSection section={{ status: "ready", data: [] }} />);
    expect(
      screen.getByText("No player scenarios are published yet."),
    ).toBeVisible();
    expect(screen.queryByRole("heading", { level: 3 })).not.toBeInTheDocument();
  });

  it("preserves mixed playlist identities, credit, decision count and preview destination", () => {
    const playlist = preview();
    render(
      <HomePlaylistSection section={{ status: "ready", data: [playlist] }} />,
    );
    const section = screen.getByRole("region", { name: "Playlists to study" });
    expect(
      within(section).getByRole("heading", { level: 3, name: playlist.title }),
    ).toBeVisible();
    expect(
      within(section).getByText(`By ${playlist.credit.displayName}`),
    ).toBeVisible();
    expect(within(section).getByText(playlist.description)).toBeVisible();
    expect(within(section).getByText("Creator playlist")).toBeVisible();
    expect(
      within(section).getByRole("link", {
        name: `2 decisions: ${playlist.title}`,
      }),
    ).toHaveAttribute("href", `/library/playlists/${playlist.id}`);
    for (const player of playlist.players)
      expect(
        within(section).getByRole("link", { name: player.displayName }),
      ).toHaveAttribute("href", `/library/players/${player.id}?view=playlists`);
    expect(
      within(section).getByRole("link", { name: playlist.title }),
    ).toHaveAttribute("href", `/library/playlists/${playlist.id}`);
  });

  it("keeps editorial starter credit distinct from a creator-owned playlist", () => {
    const playlist = {
      ...preview(),
      credit: { kind: "editorial" as const, displayName: "Would You Peek" },
    };
    render(
      <HomePlaylistSection section={{ status: "ready", data: [playlist] }} />,
    );
    expect(screen.getByText("Curated playlist")).toBeVisible();
    expect(screen.getByText("By Would You Peek")).toBeVisible();
    expect(screen.queryByText(/Creator playlist/i)).not.toBeInTheDocument();
  });

  it("opens an additional Scenario preview from its title and Explore action", () => {
    const moment = homeScenario({
      id: "bind-clove-utility",
      title: "Utility before the next fight",
      topic: "Utility timing",
    });
    render(<HomeMomentSection section={{ status: "ready", data: [moment] }} />);
    expect(screen.getByText(moment.topic)).toBeVisible();
    expect(screen.getByText("TenZ · Bind · Clove")).toBeVisible();
    const action = screen.getByRole("link", {
      name: `Explore moment: ${moment.title}`,
    });
    expect(action).toHaveTextContent(/^Explore$/);
    expect(action).toHaveAttribute("href", "/library/bind-clove-utility");
    expect(screen.getByRole("link", { name: moment.title })).toHaveAttribute(
      "href",
      "/library/bind-clove-utility",
    );
  });

  it("omits healthy empty optional collections", () => {
    render(
      <>
        <HomePlaylistSection section={{ status: "ready", data: [] }} />
        <HomeMomentSection section={{ status: "ready", data: [] }} />
      </>,
    );
    expect(screen.queryByRole("region")).not.toBeInTheDocument();
  });

  it.each([
    ["players", "Study a player", "Retry player scenarios"],
    ["playlists", "Playlists to study", "Retry playlists"],
    ["moments", "Explore moments", "Retry more moments"],
  ])(
    "keeps the other collections usable when %s fail",
    (key, heading, retry) => {
      render(
        <HomePageView
          data={homeData({ [key]: { status: "unavailable" } })}
          viewer={null}
        />,
      );
      const failed = screen.getByRole("region", { name: heading });
      expect(within(failed).getByRole("link", { name: retry })).toHaveAttribute(
        "href",
        "/",
      );
      expect(screen.queryByText(/No player scenarios/)).not.toBeInTheDocument();
      for (const [section, name] of [
        ["Study a player", "TenZ"],
        ["Playlists to study", "Taking space together"],
        ["Explore moments", "Utility before the next fight"],
      ]) {
        if (section === heading) continue;
        const healthy = screen.getByRole("region", { name: section });
        expect(within(healthy).getByRole("link", { name })).toBeVisible();
      }
    },
  );

  it("does not speculatively fetch any Home destination, including shared resume and playlist links", () => {
    render(
      <HomePageView
        data={homeData({ resume: { status: "ready", data: sessionSummary() } })}
        viewer={homeViewer()}
      />,
    );
    // Native preview anchors do not prefetch. Every Next link must explicitly opt out.
    for (const link of screen.getAllByRole("link"))
      expect([null, "false"]).toContain(link.getAttribute("data-prefetch"));
  });
});
