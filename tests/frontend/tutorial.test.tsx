import {
  act,
  fireEvent,
  render,
  screen,
  within,
  waitForElementToBeRemoved,
} from "@testing-library/react";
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
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      disconnect() {}
    },
  );
  return render(<Tutorial {...getStaticProps().props} />);
}

it("publishes just the teaching example without editorial notes or other questions", () => {
  const pageData = JSON.stringify(getStaticProps().props);
  expect(pageData).toContain(title);
  expect(pageData).toContain(
    "At the pause, both teams still have five players alive.",
  );
  expect(pageData).toContain(
    "Exact enemy positions behind the smoke and cover.",
  );
  expect(pageData).toContain("https://www.youtube.com/watch?v=_yPrykaB2nE");
  expect(pageData).not.toMatch(/reviewedBy|dateNote|evidence|notes/);
  expect(pageData).not.toMatch(/At 35 HP|The round is now 3v1/);
});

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
  expect(screen.getByText("1 of 14")).toBeVisible();
});

it("opens the preview by keyboard, ignores misses and restarts when reopened", async () => {
  const user = userEvent.setup();
  const page = visit();
  const card = screen.getByRole("button", { name: title });
  expect(card).toHaveFocus();
  expect(card).toHaveAccessibleDescription(/Click on the card/);
  await user.keyboard("{Enter}");
  expect(screen.getByText("2 of 14")).toBeVisible();
  expect(screen.getByRole("heading", { name: "Ready to play?" })).toBeVisible();
  expect(screen.getByText(/TenZ \/ Bind \/ Clove/)).toBeVisible();
  const context = within(screen.getByRole("region", { name: "The situation" }));
  expect(context.getByText(/Bind, attacking at 7–3/)).toBeVisible();
  expect(context.getByText("Curated · AI-authored analysis")).toBeVisible();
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
  expect(screen.getByText("1 of 14")).toBeVisible();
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
    block() {
      this.options.events.onAutoplayBlocked({ target: this });
    }
    fail() {
      this.options.events.onError({ target: this, data: 100 });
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
  expect(screen.getByText("3 of 14")).toBeVisible();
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
  expect(screen.getByText("3 of 14")).toBeVisible();
  expect(screen.queryByRole("radio")).toBeNull();
  expect(request).not.toHaveBeenCalled();
});

async function openPlayback() {
  const ready = installYouTube();
  const user = userEvent.setup();
  const page = visit();
  await user.click(screen.getByRole("button", { name: title }));
  await user.click(screen.getByRole("button", { name: "Start Scenario" }));
  const player = await ready();
  act(() => player.change(1, 1705));
  return { user, player, page, ready };
}

it("consumes the explanation click over fullscreen and waits for the Decision Point", async () => {
  const { user, player } = await openPlayback();
  fireEvent.scroll(window);
  expect(screen.getByText("3 of 14")).toBeVisible();
  await user.click(screen.getByRole("button", { name: "Fullscreen" }));
  expect(screen.queryByText(/anywhere to continue/)).toBeNull();
  expect(screen.queryByText(/fullscreen is unavailable/i)).toBeNull();
  expect(player.isMuted()).toBe(false);
  expect(screen.getByRole("link", { name: "Exit tutorial" })).toBeVisible();
  act(() => player.change(1, 1707));
  await user.click(screen.getByRole("button", { name: "Pause video" }));
  expect(player.getPlayerState()).toBe(2);
  expect(screen.queryByRole("radio")).toBeNull();
  expect(screen.queryByText("Skip the video")).toBeNull();
  await user.click(screen.getByRole("button", { name: "Play setup" }));
  act(() => player.change(1, 1712.8));
  expect(player.getPlayerState()).toBe(2);
  expect(screen.getByText("4 of 14")).toBeVisible();
  expect(screen.getByText("Missed something?")).toBeVisible();
  expect(
    screen.getByRole("button", { name: "Left-click anywhere to continue" }),
  ).toHaveFocus();
});

async function reachDecisionPoint() {
  const visit = await openPlayback();
  await visit.user.keyboard("{Enter}");
  act(() => visit.player.change(1, 1712.8));
  return visit;
}

it("teaches all four cards and waits for a separate Enter after Space", async () => {
  const { user } = await reachDecisionPoint();
  await user.keyboard("{Enter}");
  expectStop(5);
  expect(screen.getByText("Need more context?")).toBeVisible();
  const cards = within(
    screen.getByRole("group", { name: "Scenario information" }),
  );
  for (const name of ["Situation", "Known facts", "Unknowns", "Source"]) {
    expect(cards.getByRole("button", { name })).toBeVisible();
  }
  expect(cards.getByRole("button", { name: "Situation" })).toHaveFocus();
  await user.tab();
  expect(cards.getByRole("button", { name: "Known facts" })).toHaveFocus();
  expect(
    screen.getByText("Focus any card and press Enter or Space to open it."),
  ).toBeVisible();
  await user.keyboard(" ");
  expect(screen.getByText(/At the pause, both teams/)).toBeVisible();
  expect(screen.getByText("Well done! Press Enter to continue")).toBeVisible();
  expectStop(5);
  await user.keyboard("{Enter}");
  expectStop(6);
  expect(screen.queryByRole("region", { name: "Known facts" })).toBeNull();
  expect(screen.getAllByRole("radio")[0]).toHaveFocus();
  expect(screen.queryByRole("radio", { checked: true })).toBeNull();
});

it("ignores a cancelled hover and misses, then remembers a preview until a click over an answer", async () => {
  const { user } = await reachDecisionPoint();
  await user.click(screen.getByText("Missed something?"));
  const unknowns = screen.getByRole("button", { name: "Unknowns" });
  const answer = screen.getByText(/Keep the rifle ready/);
  vi.useFakeTimers();
  try {
    fireEvent.pointerOver(unknowns, { pointerType: "mouse" });
    act(() => vi.advanceTimersByTime(100));
    fireEvent.pointerOut(unknowns, { pointerType: "mouse" });
    act(() => vi.advanceTimersByTime(300));
  } finally {
    vi.useRealTimers();
  }
  await user.click(answer);
  expect(screen.getByText("Hover over any card to preview it.")).toBeVisible();
  expect(screen.queryByRole("radio", { checked: true })).toBeNull();
  await user.hover(unknowns);
  const preview = await screen.findByRole("region", { name: "Unknowns" });
  expect(preview).toHaveTextContent(
    "Exact enemy positions behind the smoke and cover.",
  );
  fireEvent.scroll(preview);
  await user.unhover(unknowns);
  await waitForElementToBeRemoved(preview);
  expect(screen.getByText("Well done! Click to continue")).toBeVisible();
  expectStop(5);
  await user.click(answer);
  expectStop(6);
  expect(screen.queryByRole("radio", { checked: true })).toBeNull();
});

it("consumes a click on the open Source link and leaves the question unanswered", async () => {
  const { user } = await reachDecisionPoint();
  await user.click(screen.getByText("Missed something?"));
  await user.click(screen.getByRole("button", { name: "Source" }));
  expectStop(5);
  const link = screen.getByRole("link", { name: /Source: TenZ/ });
  expect(link).toHaveAttribute(
    "href",
    "https://www.youtube.com/watch?v=_yPrykaB2nE",
  );
  expect(fireEvent.click(link)).toBe(false);
  expectStop(6);
  expect(screen.queryByRole("region", { name: "Source" })).toBeNull();
  expect(screen.queryByRole("radio", { checked: true })).toBeNull();
});

async function reachQuestion() {
  const visit = await reachDecisionPoint();
  await visit.user.keyboard("{Enter} {Enter}");
  return visit;
}

async function lockIn(...choices: number[]) {
  const { user, player, page } = await reachQuestion();
  const options = screen.getAllByRole("radio");
  for (const choice of choices) await user.click(options[choice]);
  await user.click(screen.getByRole("button", { name: "Lock in your call" }));
  return { user, player, page };
}

it("skips a blocked Setup once and keeps the situation and question available", async () => {
  const request = vi.fn();
  vi.stubGlobal("fetch", request);
  const { user, player } = await openPlayback();
  await user.keyboard("{Enter}");
  act(() => player.block());
  const skip = screen.getByRole("button", { name: "Skip the video" });
  expect(skip).toHaveFocus();
  expect(screen.queryByText(/retry/i)).toBeNull();
  act(() => player.change(1, 1712.8));
  await user.click(skip);
  act(() => player.change(0, 1713));
  expect(screen.getByText("4 of 14")).toBeVisible();
  expect(screen.getByText("Missed something?")).toBeVisible();
  expect(screen.queryByRole("region", { name: "The situation" })).toBeNull();
  await user.keyboard("{Enter}");
  expectStop(5);
  await user.click(screen.getByRole("button", { name: "Situation" }));
  expect(screen.getByText(/Bind, attacking at 7–3/)).toBeVisible();
  expect(
    screen.getByRole("heading", { name: /finishing your reload/ }),
  ).toBeVisible();
  expect(screen.queryByText("Skip the video")).toBeNull();
  expect(request).not.toHaveBeenCalled();
});

it("remembers failure while preparing the opening frame until the explanation is dismissed", async () => {
  const ready = installYouTube();
  const user = userEvent.setup();
  visit();
  await user.click(screen.getByRole("button", { name: title }));
  await user.click(screen.getByRole("button", { name: "Start Scenario" }));
  const player = await ready();
  act(() => player.fail());
  expect(screen.getByText("3 of 14")).toBeVisible();
  expect(screen.queryByText(/retry|skip the video/i)).toBeNull();
  await user.keyboard("{Enter}");
  expect(screen.getByRole("button", { name: "Skip the video" })).toHaveFocus();
  await user.keyboard("{Enter}");
  expect(screen.getByText("4 of 14")).toBeVisible();
});

it("returns to the unanswered question after a failed replay and allows another replay", async () => {
  const { user, player, ready } = await reachQuestion();
  await user.click(screen.getByRole("button", { name: "Replay setup" }));
  act(() => player.fail());
  expect(screen.queryByText(/retry/i)).toBeNull();
  await user.click(screen.getByRole("button", { name: "Skip the video" }));
  expect(screen.getByText("6 of 14")).toBeVisible();
  expect(screen.queryByRole("radio", { checked: true })).toBeNull();
  expect(screen.getAllByRole("radio")[0]).toHaveFocus();
  await user.click(screen.getByRole("button", { name: "Replay setup" }));
  const replay = await ready();
  act(() => player.change(1, 1712.8));
  expect(screen.queryByText(/of 14/)).toBeNull();
  expect(screen.queryByText("Skip the video")).toBeNull();
  act(() => replay.change(1, 1712.8));
  expect(screen.getByText("6 of 14")).toBeVisible();
});

it("keeps the latest choice editable when a failed replay reports a late ending", async () => {
  const request = vi.fn();
  vi.stubGlobal("fetch", request);
  const { user, player, ready } = await reachQuestion();
  await user.click(screen.getByRole("radio", { name: /Throw Meddle/ }));
  await user.click(screen.getByRole("radio", { name: /Keep the rifle/ }));
  await user.click(screen.getByRole("button", { name: "Replay setup" }));
  act(() => {
    player.change(1, 1710);
    player.fail();
    player.change(0, 1713);
  });
  expect(screen.getByRole("button", { name: "Skip the video" })).toHaveFocus();
  await user.keyboard("{Enter}");
  expect(screen.getByText("7 of 14")).toBeVisible();
  expect(
    screen.getByRole("radio", { checked: true, name: /Keep the rifle/ }),
  ).toHaveFocus();
  await user.keyboard("{ArrowDown}");
  expect(
    screen.getByRole("radio", { name: /Advance with a teammate/ }),
  ).toBeChecked();
  await user.click(screen.getByRole("button", { name: "Lock in your call" }));
  const continuation = await ready();
  act(() => continuation.change(1, 1718));
  expect(screen.getByText("8 of 14")).toBeVisible();
  expect(request).not.toHaveBeenCalled();
});

it("skips a failed Continuation to Results for the confirmed choice, then continues normally", async () => {
  const request = vi.fn();
  vi.stubGlobal("fetch", request);
  const { user, player } = await lockIn(0, 2);
  act(() => player.fail());
  expect(screen.queryByRole("region", { name: "Results" })).toBeNull();
  expect(screen.queryByText(/retry|skip to results/i)).toBeNull();
  await user.click(screen.getByRole("button", { name: "Skip the video" }));
  act(() => player.change(1, 1718));
  expect(screen.getByText("8 of 14")).toBeVisible();
  expect(screen.getByText(differentCall)).toBeVisible();
  expectResultLabels(/Advance with a teammate/);
  await user.keyboard("{Enter}");
  expect(screen.getByText("9 of 14")).toBeVisible();
  expect(screen.getByRole("button", { name: "Continue" })).toHaveFocus();
  expect(request).not.toHaveBeenCalled();
});

it("plays the Continuation locally and keeps Results hidden while paused", async () => {
  const request = vi.fn();
  vi.stubGlobal("fetch", request);
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
  try {
    const { user, player } = await lockIn(0, 1);
    expect(player.getCurrentTime()).toBe(1713);
    act(() => player.change(1, 1715));
    expect(screen.queryByText(/of 14/)).toBeNull();
    expect(screen.queryByRole("radio")).toBeNull();
    expect(screen.getByRole("link", { name: "Exit tutorial" })).toBeVisible();
    expect(screen.queryByRole("button", { name: /Skip/ })).toBeNull();
    await user.click(screen.getByRole("button", { name: "Pause video" }));
    act(() => {
      vi.advanceTimersByTime(8000);
    });
    expect(player.getPlayerState()).toBe(2);
    expect(screen.queryByText(/Defensible|Results|THE DEBRIEF/i)).toBeNull();
    expect(screen.queryByRole("button", { name: /Skip/ })).toBeNull();
    await user.click(screen.getByRole("button", { name: "Play continuation" }));
    expect(player.getPlayerState()).toBe(1);
    expect(request).not.toHaveBeenCalled();
  } finally {
    vi.useRealTimers();
  }
});

function expectResultLabels(answer: RegExp) {
  const results = within(screen.getByRole("region", { name: "Results" }));
  const rows = results.getAllByRole("listitem");
  expect(rows).toHaveLength(3);
  for (const row of rows) {
    const choice = within(row);
    expect(choice.getByText("Defensible")).toBeVisible();
    if (choice.queryByText(answer))
      expect(choice.getByText("You")).toBeVisible();
    else expect(choice.queryByText("You")).toBeNull();
    if (choice.queryByText(/Throw Meddle/))
      expect(choice.getByText("Pro")).toBeVisible();
    else expect(choice.queryByText("Pro")).toBeNull();
  }
  expect(results.getByText("You")).toBeVisible();
  expect(results.getByText("Pro")).toBeVisible();
}

const sameCall =
  "You made the same call as TenZ! Let's find out what made it work.";
const differentCall =
  "You made a different call, and it's still defensible. Let's find out why.";

it.each([
  { choices: [0], answer: /Throw Meddle/, message: sameCall },
  { choices: [0, 1], answer: /Keep the rifle ready/, message: differentCall },
  { choices: [2], answer: /Advance with a teammate/, message: differentCall },
])(
  "shows Results for $answer only at the Continuation boundary",
  async ({ choices, answer, message }) => {
    const request = vi.fn();
    vi.stubGlobal("fetch", request);
    const { player } = await lockIn(...choices);
    act(() => player.change(1, 1717.9));
    expect(screen.queryByText(/Defensible|Results|THE DEBRIEF/i)).toBeNull();
    act(() => player.change(0, 1718));
    expect(screen.getByText("8 of 14")).toBeVisible();
    expect(
      screen.getByRole("heading", { name: "How did you do?" }),
    ).toBeVisible();
    expectResultLabels(answer);
    expect(screen.getByText(message)).toBeVisible();
    expect(
      screen.queryByText(message === sameCall ? differentCall : sameCall),
    ).toBeNull();
    expect(
      screen.queryByRole("region", { name: "Answer feedback" }),
    ).toBeNull();
    expect(
      screen.queryByText(
        /A short protected utility window|Keeping your rifle ready|Moving closer can improve/,
      ),
    ).toBeNull();
    expect(request).not.toHaveBeenCalled();
  },
);

it.each(["pointer", "keyboard"])(
  "dismisses the Results explanation once by %s and focuses Continue",
  async (input) => {
    const { user, player, page } = await lockIn(2);
    act(() => player.change(1, 1718));
    const dismiss = screen.getByRole("button", {
      name: "Left-click anywhere to continue",
    });
    expect(dismiss).toHaveFocus();
    expect(dismiss).toHaveAccessibleDescription(
      /You marks your decision. Pro marks what TenZ actually did./,
    );
    const next = screen.getByRole("button", { name: "Continue" });
    if (input === "pointer") await user.click(next);
    else await user.keyboard("{Enter}");
    expect(screen.getByText("9 of 14")).toBeVisible();
    expect(
      screen.getByRole("heading", { name: "Let's break it down" }),
    ).toBeVisible();
    expect(next).toHaveFocus();
    expect(next).toHaveAccessibleDescription(
      /Click Continue to discover the reasoning/,
    );
    expect(
      screen.queryByRole("region", { name: "Answer feedback" }),
    ).toBeNull();
    await user.click(screen.getByRole("heading", { name: "Results" }));
    expect(screen.getByText("9 of 14")).toBeVisible();
    expect(
      screen.getByRole("button", { name: "Replay continuation" }),
    ).toBeDisabled();
    page.unmount();
    await reachQuestion();
    expect(screen.queryByRole("radio", { checked: true })).toBeNull();
    expect(screen.queryByRole("heading", { name: "Results" })).toBeNull();
  },
);

it("tapping Replay setup at the explanation shows the original question without replay or spoilers", async () => {
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: query === "(pointer: coarse)",
  }));
  const { user, player } = await reachDecisionPoint();
  fireEvent.scroll(window);
  expect(
    screen.getByRole("button", { name: "Tap anywhere to continue" }),
  ).toHaveFocus();
  await user.click(screen.getByRole("button", { name: "Replay setup" }));
  expectStop(5);
  expect(screen.getByText("Tap any card to open it.")).toBeVisible();
  await user.pointer({
    keys: "[TouchA]",
    target: screen.getByRole("button", { name: "Known facts" }),
  });
  expect(screen.getByText("Well done! Tap to continue")).toBeVisible();
  await user.pointer({
    keys: "[TouchA]",
    target: screen.getByRole("button", { name: "Replay setup" }),
  });
  expectStop(6);
  expect(screen.getByText("Tap on an answer to select it.")).toBeVisible();
  expect(player.getPlayerState()).toBe(2);
  expect(
    screen.getByRole("heading", {
      name: "You are finishing your reload while your team takes A. What do you do next?",
    }),
  ).toBeVisible();
  const options = screen.getAllByRole("radio");
  expect(options).toHaveLength(3);
  expect(options[0]).toHaveAccessibleName(
    "Throw Meddle toward site cover, then ready the rifle",
  );
  expect(options[1]).toHaveAccessibleName(
    "Keep the rifle ready and cover the next contact",
  );
  expect(options[2]).toHaveAccessibleName(
    "Advance with a teammate and retain Meddle",
  );
  expect(screen.queryByRole("radio", { checked: true })).toBeNull();
  expect(
    screen.getByRole("button", { name: "Lock in your call" }),
  ).toBeDisabled();
  expect(screen.queryByText(/Defensible|Results|^Pro$/)).toBeNull();
});

it("lets a player choose and reconsider every answer without submitting or saving", async () => {
  const request = vi.fn();
  vi.stubGlobal("fetch", request);
  const { user, player } = await reachQuestion();
  const options = screen.getAllByRole("radio");
  expect(options[0]).toHaveFocus();
  await user.click(screen.getByRole("heading", { name: title }));
  expect(screen.getByText("6 of 14")).toBeVisible();
  for (const index of [1, 0, 2]) {
    await user.click(options[index]);
    expect(screen.getByText("7 of 14")).toBeVisible();
    expect(screen.getByRole("radio", { checked: true })).toBe(options[index]);
    expect(
      screen.getByRole("button", { name: "Lock in your call" }),
    ).toBeEnabled();
  }
  await user.keyboard("{ArrowUp}");
  expect(options[1]).toBeChecked();
  await user.click(screen.getByText("Happy with your decision?"));
  expect(screen.getByText("7 of 14")).toBeVisible();
  expect(screen.queryByText(/Defensible|Results|^Pro$/)).toBeNull();
  expect(player.getPlayerState()).toBe(2);
  expect(request).not.toHaveBeenCalled();
});

it("lets players pin, switch and dismiss cards before and after selecting, and closes cards on replay", async () => {
  const { user, player } = await reachQuestion();
  const choice = screen.getByRole("radio", { name: /Keep the rifle ready/ });
  for (const stop of [6, 7]) {
    if (stop === 7) await user.click(choice);
    const facts = screen.getByRole("button", { name: "Known facts" });
    await user.hover(facts);
    expect(
      await screen.findByRole("region", { name: "Known facts" }),
    ).toBeVisible();
    await user.click(facts);
    expect(facts).toHaveAttribute("aria-pressed", "true");
    await user.click(screen.getByRole("button", { name: "Unknowns" }));
    expect(screen.getByRole("region", { name: "Unknowns" })).toBeVisible();
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("region", { name: "Unknowns" })).toBeNull();
    expectStop(stop);
    if (stop === 7) expect(choice).toBeChecked();
    else expect(choice).not.toBeChecked();
  }
  await user.click(screen.getByRole("button", { name: "Source" }));
  await user.click(screen.getByRole("button", { name: "Replay setup" }));
  act(() => player.change(1, 1712.8));
  expectStop(7);
  expect(screen.queryByRole("region", { name: "Source" })).toBeNull();
  expect(
    screen.getByRole("radio", { name: /Keep the rifle ready/ }),
  ).toBeChecked();
});

it("returns from every Setup replay to the same decision and restores keyboard focus", async () => {
  const request = vi.fn();
  vi.stubGlobal("fetch", request);
  const { user, player } = await reachQuestion();
  for (const stop of [6, 7]) {
    if (stop === 7) await user.keyboard("{ArrowDown}");
    for (let replay = 0; replay < 2; replay++) {
      await user.tab({ shift: true });
      expect(
        screen.getByRole("button", { name: "Replay setup" }),
      ).toHaveFocus();
      await user.keyboard("{Enter}");
      expect(player.getCurrentTime()).toBe(1705);
      act(() => player.change(1, 1709));
      expect(screen.queryByText(/of 14/)).toBeNull();
      expect(screen.queryByRole("radio")).toBeNull();
      act(() => player.change(0, 1713));
      expect(screen.getByText(`${stop} of 14`)).toBeVisible();
      expect(screen.queryByText("Missed something?")).toBeNull();
      if (stop === 6) {
        expect(screen.queryByRole("radio", { checked: true })).toBeNull();
        expect(screen.getAllByRole("radio")[0]).toHaveFocus();
      } else {
        expect(
          screen.getByRole("radio", { checked: true }),
        ).toHaveAccessibleName(/Keep the rifle ready/);
        expect(screen.getByRole("radio", { checked: true })).toHaveFocus();
        expect(
          screen.getByRole("button", { name: "Lock in your call" }),
        ).toBeEnabled();
      }
    }
  }
  expect(request).not.toHaveBeenCalled();
});

it("keeps the selection and Lock instructions available when tabbing back from Replay setup", async () => {
  const { user } = await reachQuestion();
  const third = screen.getByRole("radio", { name: /Advance with a teammate/ });
  await user.click(third);
  await user.tab({ shift: true });
  expect(screen.getByRole("button", { name: "Replay setup" })).toHaveFocus();
  await user.tab();
  expect(third).toHaveFocus();
  expect(third).toBeChecked();
  await user.tab();
  const lock = screen.getByRole("button", { name: "Lock in your call" });
  expect(lock).toHaveFocus();
  expect(lock).toHaveAccessibleDescription(/You can still change your answer/);
});

async function openDebrief(...choices: number[]) {
  const visit = await lockIn(...choices);
  act(() => visit.player.change(1, 1714));
  act(() => visit.player.change(0, 1718));
  await visit.user.keyboard("{Enter}");
  await visit.user.click(screen.getByRole("button", { name: "Continue" }));
  return visit;
}

it("keeps Results paused and cards usable without dismissing Results or Debrief guidance", async () => {
  const { user, player } = await lockIn(1);
  act(() => player.change(1, 1715));
  act(() => player.change(0, 1718));
  for (const stop of [8, 9, 10]) {
    const next = screen.getByRole("button", { name: "Continue" });
    await user.click(screen.getByRole("button", { name: "Situation" }));
    await user.click(screen.getByText(/Bind, attacking at 7–3/));
    expectStop(stop);
    expectResultLabels(/Keep the rifle ready/);
    expect(player.getPlayerState()).not.toBe(1);
    if (stop === 10) expect(next).toBeDisabled();
    else await user.click(next);
  }
});

it("opens and focuses the Debrief for the confirmed call after changing an answer", async () => {
  await openDebrief(0, 1);
  expect(screen.getByText("10 of 14")).toBeVisible();
  expect(screen.getByText("Here's what you can learn")).toBeVisible();
  const debrief = within(
    screen.getByRole("region", { name: "Answer feedback" }),
  );
  expect(
    debrief.getByRole("heading", { name: "Different call. Still defensible." }),
  ).toHaveFocus();
  expect(debrief.getByText("YOUR CALL")).toBeVisible();
  expect(debrief.getByText("THE TAKEAWAY")).toBeVisible();
  expect(
    debrief.getByText(/Keeping your rifle ready preserves/),
  ).toAppearBefore(debrief.getByText("Other choices"));
});

it.each(["Conditions & risks", "Other choices"])(
  "consumes dismissal over %s without changing the details",
  async (target) => {
    const { user } = await openDebrief(0);
    await user.keyboard("{Enter}");
    expect(screen.getByText("11 of 14")).toBeVisible();
    expect(screen.getByText("There's more than one way to play")).toBeVisible();
    expect(
      screen.getByRole("button", { name: /anywhere to continue/ }),
    ).toHaveFocus();
    await user.click(screen.getByText(target));
    expect(screen.getByText("12 of 14")).toBeVisible();
    const debrief = within(
      screen.getByRole("region", { name: "Answer feedback" }),
    );
    expect(
      debrief.getByText(/A teammate can cover the immediate contact/),
    ).not.toBeVisible();
    expect(
      debrief.getByRole("heading", { name: /Keep the rifle ready/ }),
    ).toBeVisible();
    expect(
      debrief.getByText(/Keeping your rifle ready preserves/),
    ).toBeVisible();
    expect(
      debrief.getByRole("heading", { name: /Advance with a teammate/ }),
    ).toBeVisible();
    expect(debrief.getByText(/Moving closer can improve/)).toBeVisible();
  },
);

it.each(["Watch setup", "Watch continuation", "View analysis"])(
  "explains %s and Replay Scenario without playing or resetting the decision",
  async (tool) => {
    const { user, player } = await openDebrief(2);
    const pausedAt = player.getCurrentTime();
    await user.keyboard("{Enter}{Enter}");
    expect(screen.getByText("Want another look?")).toBeVisible();
    await user.click(screen.getByText(tool));
    expect(screen.getByText("13 of 14")).toBeVisible();
    expect(screen.getByText("Want to try a different decision?")).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Replay Scenario" }));
    expect(screen.getByText("14 of 14")).toBeVisible();
    expect(
      screen.getByText("You've completed your first scenario!"),
    ).toBeVisible();
    const finish = screen.getByRole("button", { name: "Finish session" });
    expect(finish).toHaveFocus();
    expect(finish).toHaveAccessibleDescription(/Click Finish session/);
    await user.click(screen.getByText("Watch setup"));
    expect(screen.getByText("14 of 14")).toBeVisible();
    expect(screen.getByText(/Moving closer can improve/)).toAppearBefore(
      screen.getByText("Other choices"),
    );
    expect(player.getCurrentTime()).toBe(pausedAt);
    expect(player.getPlayerState()).not.toBe(1);
  },
);

function expectStop(stop: number) {
  expect(screen.getByText(`${stop} of 14`)).toBeVisible();
  const hint = screen.queryByRole("button", { name: /anywhere to continue/ });
  if ([3, 4, 8, 10, 11, 12, 13].includes(stop)) expect(hint).toBeVisible();
  else expect(hint).toBeNull();
}

it("replays a fresh Tutorial after finishing with a skipped Continuation", async () => {
  const { user, player } = await lockIn(1);
  act(() => player.fail());
  await user.click(screen.getByRole("button", { name: "Skip the video" }));
  for (const stop of [8, 9, 10, 11, 12, 13, 14]) {
    expectStop(stop);
    await user.keyboard("{Enter}");
  }
  await user.click(screen.getByRole("button", { name: "Replay tutorial" }));
  expectStop(1);
  expect(screen.getByRole("button", { name: title })).toHaveFocus();
  const ready = installYouTube();
  await user.keyboard("{Enter}{Enter}");
  expectStop(3);
  expect(screen.queryByText(/unavailable|Skip the video/)).toBeNull();
  const setup = await ready();
  act(() => setup.change(1, 1705));
  await user.keyboard("{Enter}");
  act(() => setup.change(1, 1712.8));
  await user.keyboard("{Enter}");
  expectStop(5);
  expect(screen.getByText(/Focus any card/)).toBeVisible();
  await user.keyboard(" {Enter}");
  expectStop(6);
  expect(screen.queryByRole("radio", { checked: true })).toBeNull();
  expect(
    screen.queryByText(/Keeping your rifle ready preserves|THE DEBRIEF/),
  ).toBeNull();
});

it("dismisses over Finish session without finishing early and keeps Exit accessible", async () => {
  const { user } = await openDebrief(1);
  for (const stop of [11, 12, 13]) {
    await user.click(screen.getByRole("button", { name: "Finish session" }));
    expectStop(stop);
    await user.tab({ shift: true });
    expect(screen.getByRole("link", { name: "Exit tutorial" })).toHaveFocus();
    await user.tab();
    expect(
      screen.getByRole("button", { name: /anywhere to continue/ }),
    ).toHaveFocus();
  }
  await user.click(screen.getByRole("button", { name: "Finish session" }));
  expectStop(14);
  expect(screen.queryByText("You're ready to play!")).toBeNull();
});

it.each([
  [0, /A short protected utility window/],
  [1, /Keeping your rifle ready preserves/],
  [2, /Moving closer can improve/],
] as const)(
  "completes all 14 stops for choice %i without saving progress",
  async (choice, reasoning) => {
    const request = vi.fn();
    vi.stubGlobal("fetch", request);
    const save = vi.spyOn(Storage.prototype, "setItem");
    const ready = installYouTube();
    const user = userEvent.setup();
    visit();
    for (const stop of [1, 2]) {
      expectStop(stop);
      await user.keyboard("{Enter}");
    }
    const player = await ready();
    act(() => player.change(1, 1705));
    expectStop(3);
    await user.keyboard("{Enter}");
    act(() => player.change(1, 1712.8));
    expectStop(4);
    await user.keyboard("{Enter}");
    expectStop(5);
    await user.keyboard("{Enter}");
    expectStop(5);
    await user.keyboard("{Enter}");
    expectStop(6);
    await user.click(screen.getAllByRole("radio")[choice]);
    expectStop(7);
    await user.click(screen.getByRole("button", { name: "Lock in your call" }));
    act(() => player.change(1, 1717.9));
    act(() => player.change(0, 1718));
    for (const stop of [8, 9, 10, 11, 12, 13]) {
      expectStop(stop);
      await user.keyboard("{Enter}");
    }
    expectStop(14);
    expect(screen.getByText(reasoning)).toAppearBefore(
      screen.getByText("Other choices"),
    );
    expect(screen.queryByText("You're ready to play!")).toBeNull();
    await user.keyboard("{Enter}");
    expect(
      screen.getByRole("heading", { name: "You're ready to play!" }),
    ).toHaveFocus();
    expect(
      screen.getByText(
        "Every scenario is an opportunity to make your own call, challenge your thinking and learn from the outcome.",
      ),
    ).toBeVisible();
    expect(screen.queryByText(/of 14|recap|saved|replace/i)).toBeNull();
    expect(
      screen.getByRole("link", { name: "Explore scenarios" }),
    ).toHaveAttribute("href", "/library");
    expect(
      screen.getByRole("button", { name: "Replay tutorial" }),
    ).toBeVisible();
    expect(request).not.toHaveBeenCalled();
    expect(save).not.toHaveBeenCalled();
  },
);
