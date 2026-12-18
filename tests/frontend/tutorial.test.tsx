import { act, render, screen } from "@testing-library/react";
import type {
  VideoBounds,
  YouTubeApi,
  YouTubePlayer,
} from "@/lib/video/youtube-api";
import userEvent from "@testing-library/user-event";
import { expect, it, vi } from "vitest";
import Tutorial, { getStaticProps } from "@/pages/tutorial";

const title = "Utility before the next fight";
function visit() {
  return render(<Tutorial {...getStaticProps().props} />);
}

it("opens on a single Scenario Card with a warning and no slideshow navigation", async () => {
  const user = userEvent.setup();
  visit();
  expect(
    screen.getByRole("heading", { name: "Let's start your first scenario" }),
  ).toBeVisible();
  expect(screen.getByText("Click on the card to get started!")).toBeVisible();
  const card = screen.getByRole("button", { name: title });
  expect(screen.getAllByRole("article")).toHaveLength(1);
  expect(card).toAppearBefore(
    screen.getByText(
      "Be careful! There won't be anything saved in the tutorial",
    ),
  );
  expect(screen.getByRole("link", { name: "Exit tutorial" })).toHaveAttribute(
    "href",
    "/",
  );
  expect(
    screen.queryByRole("button", { name: /next stop|previous stop/i }),
  ).toBeNull();
  await user.keyboard("{ArrowRight}");
  await user.click(screen.getByText("Click on the card to get started!"));
  expect(screen.getByText("1 of 13")).toBeVisible();
});

it("opens the preview by keyboard, ignores misses and restarts when reopened", async () => {
  const user = userEvent.setup();
  const page = visit();
  const card = screen.getByRole("button", { name: title });
  expect(card).toHaveFocus();
  expect(card).toHaveAccessibleDescription(/Click on the card/);
  await user.keyboard("{Enter}");
  expect(screen.getByText("2 of 13")).toBeVisible();
  expect(screen.getByRole("heading", { name: "Ready to play?" })).toBeVisible();
  expect(screen.getByText(/TenZ \/ Bind \/ Clove/)).toBeVisible();
  const start = screen.getByRole("button", { name: "Start Scenario" });
  expect(start).toHaveFocus();
  expect(start).toHaveAccessibleDescription(/watching a real match/);
  await user.tab({ shift: true });
  expect(screen.getByRole("link", { name: "Exit tutorial" })).toHaveFocus();
  await user.click(screen.getByRole("heading", { name: title }));
  expect(start).toBeVisible();
  expect(screen.queryByText(/sign in|verify email|resume|replace/i)).toBeNull();
  page.unmount();
  visit();
  expect(screen.getByText("1 of 13")).toBeVisible();
});

it("adapts the opening instructions to touch", async () => {
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: query === "(pointer: coarse)",
  }));
  const user = userEvent.setup();
  visit();
  expect(screen.getByText("Tap on the card to get started!")).toBeVisible();
  await user.click(screen.getByRole("button", { name: title }));
  expect(
    screen.getByRole("button", { name: "Start Scenario" }),
  ).toHaveAccessibleDescription(/Tap Start Scenario/);
});

function installYouTube() {
  class Player implements YouTubePlayer {
    frame = document.createElement("iframe");
    time = 0;
    state = 5;
    muted = false;

    constructor(
      mount: HTMLElement,
      private options: ConstructorParameters<YouTubeApi["Player"]>[1],
    ) {
      mount.replaceWith(this.frame);
      current = this;
    }
    ready() {
      this.options.events.onReady({ target: this });
    }
    change(data: number, time = this.time) {
      this.state = data;
      this.time = time;
      this.options.events.onStateChange({ target: this, data });
    }
    cueVideoById(bounds: VideoBounds) {
      this.change(5, bounds.startSeconds);
    }
    loadVideoById(bounds: VideoBounds) {
      this.change(3, bounds.startSeconds);
    }
    pauseVideo() {
      this.change(2);
    }
    playVideo() {
      this.change(1);
    }
    mute() {
      this.muted = true;
    }
    unMute() {
      this.muted = false;
    }
    isMuted() {
      return this.muted;
    }
    getCurrentTime() {
      return this.time;
    }
    getPlayerState() {
      return this.state;
    }
    getIframe() {
      return this.frame;
    }
    seekTo(time: number) {
      this.time = time;
    }
    destroy() {
      this.frame.remove();
    }
  }
  let current: Player;
  vi.stubGlobal("YT", { Player });
  return async () => {
    await act(async () => {});
    act(() => current.ready());
    return current;
  };
}

it("starts without saved play and holds the Setup at its opening frame while the player reads", async () => {
  const ready = installYouTube();
  const request = vi.fn();
  vi.stubGlobal("fetch", request);
  const user = userEvent.setup();
  visit();
  await user.click(screen.getByRole("button", { name: title }));
  await user.keyboard("{Enter}");
  expect(screen.getByText("3 of 13")).toBeVisible();
  expect(
    screen.getByRole("heading", { name: "You're in control" }),
  ).toBeVisible();
  expect(
    screen.getByRole("button", { name: "Left-click anywhere to continue" }),
  ).toHaveFocus();
  const player = await ready();
  expect(player.getCurrentTime()).toBe(1705);
  expect(player.isMuted()).toBe(true);
  act(() => player.change(1, 1705.1));
  expect(player.getPlayerState()).toBe(2);
  expect(player.getCurrentTime()).toBe(1705);
  expect(screen.getByTitle(/TenZ's Clove POV/)).toBeVisible();
  act(() => player.change(1, 1705.2));
  expect(player.getPlayerState()).toBe(2);
  expect(player.getCurrentTime()).toBe(1705);
  expect(screen.getByText("3 of 13")).toBeVisible();
  expect(screen.queryByRole("radio")).toBeNull();
  expect(request).not.toHaveBeenCalled();
});
