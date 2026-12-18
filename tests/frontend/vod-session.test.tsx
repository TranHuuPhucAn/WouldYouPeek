import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, it, vi } from "vitest";
import type {
  VideoBounds,
  YouTubeEvents,
  YouTubePlayer,
} from "@/lib/video/youtube-api";
import { ChallengePlayer } from "@/components/challenge/ChallengePlayer";
import {
  getChallenge,
  listChallenges,
  submitAnswer,
} from "../fixtures/authored-challenges";

vi.mock("server-only", () => ({}));
import { snapshot, viewer } from "./session-fixtures";
import { OWNER_ID, VIDEO_ID } from "./video-fixtures";
afterEach(() => vi.unstubAllEnvs());
const router = vi.hoisted(() => ({ push: vi.fn(), refresh: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));
vi.mock("@/components/auth/AuthStateSync", () => ({
  invalidateAccountView: vi.fn(),
}));

const provider = vi.hoisted(() => ({
  instances: [] as Array<{
    player: YouTubePlayer;
    events: YouTubeEvents;
    time: number;
    state: number;
    bounds: VideoBounds;
  }>,
}));

vi.mock("@/lib/video/youtube-api", () => ({
  loadYouTubeApi: vi.fn(async () => ({})),
  describeYouTubeError: () => "Playback failed.",
  createYouTubePlayer: vi.fn(
    (
      _api,
      element: HTMLElement,
      bounds: VideoBounds,
      events: YouTubeEvents,
    ) => {
      const frame = document.createElement("iframe");
      element.replaceWith(frame);
      const instance = {
        player: {} as YouTubePlayer,
        events,
        time: bounds.startSeconds,
        state: 5,
        bounds,
      };
      function state(next: number) {
        instance.state = next;
        events.onStateChange({ target: instance.player, data: next });
      }
      instance.player = {
        cueVideoById: vi.fn((next: VideoBounds) => {
          instance.bounds = next;
          instance.time = next.startSeconds;
          state(5);
        }),
        loadVideoById: vi.fn((next: VideoBounds) => {
          instance.bounds = next;
          instance.time = next.startSeconds;
          state(1);
        }),
        playVideo: vi.fn(() => state(1)),
        pauseVideo: vi.fn(() => state(2)),
        seekTo: vi.fn((time: number) => {
          instance.time = time;
        }),
        getCurrentTime: () => instance.time,
        getPlayerState: () => instance.state,
        getIframe: () => frame,
        destroy: vi.fn(() => frame.remove()),
      };
      provider.instances.push(instance);
      queueMicrotask(() => events.onReady({ target: instance.player }));
      return instance.player;
    },
  ),
}));

function reachDecisionPoint(
  instance: (typeof provider.instances)[number],
  decisionSeconds: number,
) {
  act(() => {
    instance.time = decisionSeconds - 0.25;
    instance.events.onStateChange({ target: instance.player, data: 1 });
  });
}

it("resumes a standalone attempt at this tab’s Decision Point or pauses at the authored start in a fresh tab", async () => {
  provider.instances.length = 0;
  sessionStorage.clear();
  const initial = snapshot();
  const challenge = getChallenge(listChallenges()[0].id);
  const setup = challenge.setup;
  if (setup.kind !== "youtube") throw new Error("Expected YouTube setup");
  initial.target = { kind: "scenario", scenarioId: challenge.id };
  initial.title = challenge.title;
  initial.items = [{ ...initial.items[0], challenge }];
  const openAttempt = () => (
    <ChallengePlayer initialSession={initial} viewer={viewer} />
  );

  const attempt = render(openAttempt());
  expect(screen.queryByText(challenge.context)).toBeNull();
  expect(screen.queryByText("Your call is coming up.")).toBeNull();
  const header = screen
    .getByRole("heading", { name: challenge.title })
    .closest("header")!;
  expect(within(header).getByText("Report a problem")).toBeVisible();
  expect(within(header).getByText("End session early")).toBeVisible();
  expect(
    screen.getByRole("region", { name: "Watch the setup" }),
  ).toHaveAccessibleDescription(setup.alt);
  const play = screen.getByRole("button", { name: "Play setup" });
  await waitFor(() => expect(play).toBeEnabled());
  await userEvent.click(play);
  reachDecisionPoint(provider.instances.at(-1)!, setup.endSeconds);
  expect(
    screen.getByRole("button", { name: "Lock in your call" }),
  ).toBeVisible();
  attempt.unmount();

  const sameTab = render(openAttempt());
  expect(
    screen.getByRole("region", { name: "Decision paused" }),
  ).toHaveAccessibleDescription(challenge.decision.alt);
  expect(
    screen.getByRole("button", { name: "Lock in your call" }),
  ).toBeVisible();
  sameTab.unmount();

  // A fresh tab has no Decision Point checkpoint for the saved attempt.
  sessionStorage.clear();
  render(openAttempt());
  await waitFor(() =>
    expect(screen.getByRole("button", { name: "Play setup" })).toBeEnabled(),
  );
  const recording = provider.instances.at(-1)!;
  expect(recording.state).toBe(5);
  expect(recording.time).toBe(setup.startSeconds);
  expect(screen.queryByRole("radio")).toBeNull();
});

it("completes the actual three-VOD catalogue with persistent decisions, replay, comparison, recap and reset", async () => {
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      disconnect() {}
    },
  );
  provider.instances.length = 0;
  let canonical = snapshot();
  canonical.items = canonical.items.map((item, index) => ({
    ...item,
    challenge: getChallenge(listChallenges()[index].id),
  }));
  const fetcher = vi.fn<typeof fetch>(async (input, init) => {
    const path = String(input);
    if (init?.method !== "POST") return Response.json(canonical);
    const request = JSON.parse(String(init.body));
    if (path.endsWith("/answer")) {
      const item = canonical.items[canonical.currentIndex!];
      item.answer = {
        id: `44444444-4444-4444-8444-44444444444${item.position}`,
        answeredAt: viewer.createdAt,
        result: submitAnswer(item.challenge.id, { optionId: request.optionId }),
      };
      canonical = {
        ...canonical,
        phase: "review",
        revision: canonical.revision + 1,
      };
    } else if (path.endsWith("/advance")) {
      canonical =
        canonical.currentIndex === canonical.items.length - 1
          ? {
              ...canonical,
              status: "completed",
              phase: "completed",
              currentIndex: null,
              completedAt: viewer.createdAt,
              endedAt: null,
              revision: canonical.revision + 1,
            }
          : {
              ...canonical,
              phase: "setup",
              currentIndex: canonical.currentIndex! + 1,
              revision: canonical.revision + 1,
            };
    } else
      return Response.json({
        session: { ...snapshot(), id: "55555555-5555-4555-8555-555555555555" },
        replayed: false,
        created: true,
      });
    return Response.json({ session: canonical, replayed: false });
  });
  vi.stubGlobal("fetch", fetcher);
  const user = userEvent.setup();
  const view = render(
    <ChallengePlayer
      initialSession={structuredClone(canonical)}
      viewer={viewer}
    />,
  );
  const catalogue = listChallenges();
  // Different-but-defensible, same-but-risky, then a defensible match.
  const choices = ["cover-contact", "contest-short", "clear-forward"];

  for (const [index, summary] of catalogue.entries()) {
    const challenge = getChallenge(summary.id);
    const setup = challenge.setup;
    if (setup.kind !== "youtube")
      throw new Error("Expected approved VOD content");
    await screen.findByRole("heading", { level: 1, name: challenge.title });
    if (index > 0) {
      expect(
        screen.getByRole("group", { name: "Scenario playback" }),
      ).toHaveFocus();
      expect(screen.queryByRole("region", { name: "Results" })).toBeNull();
      expect(screen.queryByRole("button", { name: "Situation" })).toBeNull();
    }
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Play setup" })).toBeEnabled(),
    );
    const instance = provider.instances[index];
    expect(provider.instances).toHaveLength(index + 1);
    expect(
      screen.queryByRole("region", { name: "Answer feedback" }),
    ).not.toBeInTheDocument();
    expect(screen.queryByRole("radio")).not.toBeInTheDocument();
    expect(instance.bounds.endSeconds).toBe(setup.endSeconds);
    await user.click(screen.getByRole("button", { name: "Play setup" }));
    reachDecisionPoint(instance, setup.endSeconds);
    await screen.findByRole("heading", { name: challenge.question });
    expect(
      screen.getByRole("heading", { name: challenge.question }),
    ).toHaveFocus();
    await user.click(screen.getByRole("button", { name: "Source" }));
    expect(screen.getByRole("link", { name: /Source: TenZ/ })).toHaveAttribute(
      "href",
      challenge.source?.kind === "youtube" ? challenge.source.url : undefined,
    );
    expect(instance.player.destroy).not.toHaveBeenCalled();
    const option = challenge.options.find(
      (entry) => entry.id === choices[index],
    )!;
    await user.click(screen.getByRole("radio", { name: option.label }));

    if (index === 0) {
      const replaySetup = screen.getByRole("button", { name: "Replay setup" });
      expect(replaySetup.querySelector("svg")).toBeInTheDocument();
      await user.click(replaySetup);
      expect(instance.state).toBe(1);
      expect(instance.time).toBe(setup.startSeconds);
      expect(instance.bounds.startSeconds).toBe(setup.startSeconds);
      reachDecisionPoint(instance, setup.endSeconds);
      expect(screen.getByRole("radio", { name: option.label })).toBeChecked();
      expect(provider.instances).toHaveLength(1);
    }

    await user.click(screen.getByRole("button", { name: /Lock in your call/ }));
    await waitFor(() =>
      expect(instance.bounds.startSeconds).toBe(setup.endSeconds),
    );
    expect(
      screen.queryByRole("region", { name: "Answer feedback" }),
    ).not.toBeInTheDocument();
    await act(async () => {
      instance.time = instance.bounds.endSeconds - 0.25;
      instance.events.onStateChange({ target: instance.player, data: 1 });
    });
    expect(screen.queryByRole("region", { name: "Results" })).toBeNull();
    await act(async () => {
      instance.time = instance.bounds.endSeconds + 0.05;
      instance.events.onStateChange({ target: instance.player, data: 1 });
    });
    if (index === 0) {
      await screen.findByRole("region", { name: "Results" });
      const replay = screen.getByRole("button", {
        name: "Replay continuation",
      });
      expect(replay.querySelector("svg")).toBeInTheDocument();
      const requestsBeforeReplay = fetcher.mock.calls.length;
      await user.click(replay);
      expect(screen.queryByRole("region", { name: "Results" })).toBeNull();
      expect(instance.state).toBe(1);
      expect(instance.time).toBe(setup.endSeconds);
      act(() => {
        instance.time = instance.bounds.endSeconds;
        instance.events.onStateChange({ target: instance.player, data: 1 });
      });
      await screen.findByRole("region", { name: "Results" });
      expect(fetcher).toHaveBeenCalledTimes(requestsBeforeReplay);
    }
    const results = await screen.findByRole("region", { name: "Results" });
    expect(instance.time).toBe(instance.bounds.endSeconds);
    const rows = within(results).getAllByRole("listitem");
    expect(rows).toHaveLength(challenge.options.length);
    for (const [position, choice] of challenge.options.entries()) {
      expect(within(rows[position]).getByText(choice.label)).toBeVisible();
    }
    const chosenRow = rows[challenge.options.indexOf(option)];
    expect(within(chosenRow).getByText("You")).toBeVisible();
    expect(
      within(chosenRow).getByText(index === 1 ? "Risky" : "Defensible"),
    ).toBeVisible();
    expect(within(chosenRow).queryByText("Pro") !== null).toBe(index !== 0);
    expect(within(results).getByText("Pro")).toBeVisible();
    expect(
      screen.queryByRole("region", { name: "Answer feedback" }),
    ).toBeNull();
    expect(
      screen.queryByRole("button", { name: /Next scenario|Finish session/ }),
    ).toBeNull();

    const proceed = within(results).getByRole("button", { name: "Continue" });
    expect(proceed).toBeEnabled();
    await user.click(proceed);
    const feedback = await screen.findByRole("region", {
      name: "Answer feedback",
    });
    expect(within(feedback).getByRole("heading", { level: 2 })).toHaveFocus();
    expect(screen.getByRole("region", { name: "Results" })).toBe(results);
    expect(proceed).toBeDisabled();
    expect(instance.time).toBe(instance.bounds.endSeconds);
    expect(instance.state).toBe(2);
    for (const optionFeedback of canonical.items[index].answer!.result
      .optionFeedback) {
      expect(
        within(feedback).getByText(optionFeedback.explanation),
      ).toBeVisible();
    }
    expect(screen.queryByRole("radio")).not.toBeInTheDocument();
    expect(
      within(feedback).getByText(
        index === 0
          ? /Different choice from the pro/
          : /Same choice as the pro/,
      ),
    ).toBeVisible();
    expect(
      feedback.querySelector(".decision-comparison .assessment"),
    ).toHaveTextContent(index === 1 ? "Risky" : "Defensible");
    await user.click(
      within(feedback).getByText("Deeper reasoning & limitations"),
    );
    expect(
      within(feedback).getByRole("region", { name: "AI analysis" }),
    ).toBeVisible();
    const video = screen.getByRole("region", { name: "Results backdrop" });
    expect(
      video.compareDocumentPosition(feedback) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();

    await user.click(screen.getByRole("button", { name: "Watch setup" }));
    expect(instance.bounds.endSeconds).toBe(setup.endSeconds);
    await user.click(
      screen.getByRole("button", { name: "Watch continuation" }),
    );
    expect(instance.bounds.startSeconds).toBe(setup.endSeconds);
    expect(provider.instances).toHaveLength(index + 1);
    await user.click(
      screen.getByRole("button", {
        name: index === 2 ? /Finish session/ : /Next scenario/,
      }),
    );
    expect(instance.player.destroy).toHaveBeenCalledOnce();
  }

  await screen.findByRole("heading", { level: 1, name: /Three calls/ });
  expect(document.querySelectorAll("details.recap-card")).toHaveLength(3);
  const firstRecap = screen.getByText(catalogue[0].title).closest("details")!;
  await user.click(within(firstRecap).getByText(catalogue[0].title));
  await user.click(
    within(firstRecap).getByText("Deeper reasoning & limitations"),
  );
  expect(
    within(firstRecap).getByText("AI ANALYSIS · INTERPRETATION"),
  ).toBeVisible();
  expect(
    fetcher.mock.calls.filter(([, init]) => init?.method === "POST"),
  ).toHaveLength(6);
  await user.click(screen.getByRole("button", { name: /Play again/ }));
  expect(router.push).toHaveBeenCalledWith(
    "/play/55555555-5555-4555-8555-555555555555",
  );
  // Reloading the original completed session preserves its historical recap.
  view.unmount();
  render(
    <ChallengePlayer
      initialSession={structuredClone(canonical)}
      viewer={viewer}
    />,
  );
  expect(
    screen.getByRole("heading", { level: 1, name: /Three calls/ }),
  ).toBeVisible();
  expect(document.querySelectorAll("details.recap-card")).toHaveLength(3);
});

it("opens a saved recording at Results and keeps the same Debrief through both rewatches", async () => {
  provider.instances.length = 0;
  const saved = snapshot();
  const challenge = getChallenge(listChallenges()[0].id);
  saved.phase = "review";
  saved.items[0].challenge = challenge;
  saved.items[0].answer = {
    id: "44444444-4444-4444-8444-444444444441",
    answeredAt: viewer.createdAt,
    result: submitAnswer(challenge.id, { optionId: "cover-contact" }),
  };
  const user = userEvent.setup();
  render(<ChallengePlayer initialSession={saved} viewer={viewer} />);
  const feedback = screen.getByRole("region", { name: "Answer feedback" });
  function checkResults() {
    const results = screen.getByRole("region", { name: "Results" });
    expect(
      within(results).getByRole("button", { name: "Continue" }),
    ).toBeDisabled();
    expect(within(results).getByText("You").closest("li")).toHaveTextContent(
      "Keep the rifle ready and cover the next contact",
    );
    expect(feedback).toBeVisible();
  }
  checkResults();
  await screen.findByRole("region", { name: "Results backdrop" });
  await user.click(screen.getByRole("button", { name: "Watch setup" }));
  expect(feedback).toBeVisible();
  await user.click(screen.getByRole("button", { name: "Watch continuation" }));
  expect(feedback).toBeVisible();
  await user.click(screen.getByRole("button", { name: "Skip to results" }));
  checkResults();
});

it("reviews an earlier Playlist answer without offering to change the current item", async () => {
  const saved = snapshot("setup", 1);
  saved.target = { kind: "playlist", playlistId: "training-playlist" };
  const challenge = getChallenge(listChallenges()[0].id);
  saved.items[0].challenge = challenge;
  saved.items[0].answer!.result = submitAnswer(challenge.id, {
    optionId: "cover-contact",
  });
  render(
    <ChallengePlayer
      initialSession={saved}
      viewer={viewer}
      reviewScenarioId={challenge.id}
    />,
  );
  expect(screen.getByRole("heading", { name: challenge.title })).toBeVisible();
  expect(screen.getByRole("button", { name: "Continue" })).toBeDisabled();
  expect(
    screen.queryByRole("button", {
      name: /Next scenario|End session early|Replay Scenario/,
    }),
  ).toBeNull();
  expect(screen.getByRole("link", { name: "Resume playlist" })).toHaveAttribute(
    "href",
    `/play/${saved.id}`,
  );
});

async function reachRecordedDecision() {
  provider.instances.length = 0;
  const initial = snapshot();
  const challenge = getChallenge(listChallenges()[0].id);
  const setup = challenge.setup;
  if (setup.kind !== "youtube") throw new Error("Expected YouTube setup");
  initial.items[0].challenge = challenge;
  const saved = structuredClone(initial);
  saved.phase = "review";
  saved.revision++;
  saved.items[0].answer = {
    id: "44444444-4444-4444-8444-444444444441",
    answeredAt: viewer.createdAt,
    result: submitAnswer(challenge.id, { optionId: "cover-contact" }),
  };
  const user = userEvent.setup();
  render(<ChallengePlayer initialSession={initial} viewer={viewer} />);
  const play = screen.getByRole("button", { name: "Play setup" });
  await waitFor(() => expect(play).toBeEnabled());
  const instance = provider.instances[0];
  await user.click(play);
  reachDecisionPoint(instance, setup.endSeconds);
  const choice = screen.getByRole("radio", {
    name: challenge.options.find(({ id }) => id === "cover-contact")!.label,
  });
  await user.click(choice);
  return { user, instance, choice, saved };
}

async function openDebriefFromRecoveredResults(
  user: ReturnType<typeof userEvent.setup>,
) {
  const results = await screen.findByRole("region", { name: "Results" });
  const picked = within(results).getByText("You").closest("li")!;
  expect(within(picked).getByText("Defensible")).toBeVisible();
  expect(
    within(picked).getByText("Keep the rifle ready and cover the next contact"),
  ).toBeVisible();
  expect(within(results).getAllByText("Defensible")).toHaveLength(3);
  expect(screen.queryByRole("region", { name: "Answer feedback" })).toBeNull();
  expect(screen.queryByRole("button", { name: "Next scenario" })).toBeNull();

  const originalScroll = Object.getOwnPropertyDescriptor(
    Element.prototype,
    "scrollIntoView",
  );
  const scrollIntoView = vi.fn();
  Object.defineProperty(Element.prototype, "scrollIntoView", {
    configurable: true,
    value: scrollIntoView,
  });
  try {
    await user.click(within(results).getByRole("button", { name: "Continue" }));
    const feedback = screen.getByRole("region", { name: "Answer feedback" });
    const heading = within(feedback).getByRole("heading", { level: 2 });
    expect(heading).toHaveFocus();
    expect(scrollIntoView).toHaveBeenCalledWith({ block: "start" });
    expect(scrollIntoView.mock.contexts).toContain(heading);
  } finally {
    if (originalScroll)
      Object.defineProperty(
        Element.prototype,
        "scrollIntoView",
        originalScroll,
      );
    else Reflect.deleteProperty(Element.prototype, "scrollIntoView");
  }
  expect(screen.getByRole("button", { name: "Next scenario" })).toBeVisible();
}

it("guards Continue during fullscreen exit and allows retry after failure", async () => {
  const { user, saved } = await reachRecordedDecision();
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => Response.json({ session: saved, replayed: false })),
  );
  await user.click(screen.getByRole("button", { name: /Lock in your call/ }));
  await user.click(
    await screen.findByRole("button", { name: "Skip to results" }),
  );
  const results = screen.getByRole("region", { name: "Results" });
  const proceed = within(results).getByRole("button", { name: "Continue" });
  const exit = Promise.withResolvers<void>();
  let fullscreen: Element | null = screen.getByRole("group", {
    name: "Scenario playback",
  });
  Object.defineProperties(document, {
    fullscreenElement: { configurable: true, get: () => fullscreen },
    exitFullscreen: {
      configurable: true,
      value: vi
        .fn()
        .mockReturnValueOnce(exit.promise)
        .mockImplementation(async () => {
          fullscreen = null;
        }),
    },
  });
  try {
    await user.click(proceed);
    expect(proceed).toBeDisabled();
    await user.click(proceed);
    expect(document.exitFullscreen).toHaveBeenCalledOnce();
    await act(async () => exit.reject(new Error("Still fullscreen")));
    expect(results).toBeVisible();
    expect(
      screen.queryByRole("region", { name: "Answer feedback" }),
    ).toBeNull();
    expect(proceed).toBeEnabled();
    await user.click(proceed);
    expect(document.fullscreenElement).toBeNull();
    expect(
      screen.getByRole("region", { name: "Answer feedback" }),
    ).toBeVisible();
    expect(proceed).toBeDisabled();
  } finally {
    Reflect.deleteProperty(document, "fullscreenElement");
    Reflect.deleteProperty(document, "exitFullscreen");
  }
});

it.each(["failed", "stalled"] as const)(
  "can skip a %s Continuation and open the saved Debrief from Results",
  async (failure) => {
    const { user, instance, saved } = await reachRecordedDecision();
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => Response.json({ session: saved, replayed: false })),
    );
    await user.click(screen.getByRole("button", { name: /Lock in your call/ }));
    await screen.findByRole("region", { name: "Pro continuation" });
    act(() => {
      if (failure === "failed") {
        instance.events.onError({ target: instance.player, data: 100 });
      } else {
        instance.state = 3; // YouTube reports buffering but the playhead stops.
        instance.events.onStateChange({ target: instance.player, data: 3 });
      }
    });

    const stage = screen.getByRole("group", { name: "Scenario playback" });
    const skip = within(stage).getByRole("button", { name: "Skip to results" });
    expect(screen.queryByText("Watch what happened next.")).toBeNull();
    expect(skip).toBeVisible();
    await user.click(skip);
    expect(instance.state).toBe(2);
    await openDebriefFromRecoveredResults(user);
  },
);

it("keeps the selected choice paused through an uncertain save and lets the learner play a blocked Continuation", async () => {
  const { user, instance, choice, saved } = await reachRecordedDecision();
  const response = Promise.withResolvers<Response>();
  const fetcher = vi
    .fn<typeof fetch>()
    .mockReturnValueOnce(response.promise)
    .mockRejectedValueOnce(new Error("Offline"))
    .mockResolvedValueOnce(Response.json({ session: saved, replayed: true }));
  vi.stubGlobal("fetch", fetcher);
  const lock = screen.getByRole("button", { name: /Lock in your call/ });
  await user.click(lock);
  expect(lock).toBeDisabled();
  expect(screen.getByRole("button", { name: "Replay setup" })).toBeDisabled();
  expect(choice).toBeChecked();
  expect(instance.state).toBe(2);
  expect(screen.queryByRole("region", { name: "Pro continuation" })).toBeNull();

  await act(async () => response.reject(new Error("Lost save response")));
  const retry = await screen.findByRole("button", { name: "Retry save" });
  expect(choice).toBeChecked();
  expect(instance.state).toBe(2);
  expect(screen.queryByRole("region", { name: "Pro continuation" })).toBeNull();
  await user.click(retry);
  const continuation = await screen.findByRole("region", {
    name: "Pro continuation",
  });
  expect(fetcher.mock.calls[1][1]?.method ?? "GET").toBe("GET");
  expect(fetcher.mock.calls[2][1]?.body).toBe(fetcher.mock.calls[0][1]?.body);

  act(() => {
    instance.state = 2;
    instance.events.onAutoplayBlocked({ target: instance.player });
  });
  await user.click(
    within(continuation).getByRole("button", { name: "Play continuation" }),
  );
  expect(instance.state).toBe(1);
  act(() => {
    instance.time = instance.bounds.endSeconds;
    instance.events.onStateChange({ target: instance.player, data: 1 });
  });
  await openDebriefFromRecoveredResults(user);
});

it.each(["play", "skip"] as const)(
  "lets an uploaded recording learner %s after blocked autoplay and reach the Debrief",
  async (recovery) => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "http://localhost");
    const original = getChallenge(listChallenges()[0].id);
    const answer = submitAnswer(original.id, { optionId: "cover-contact" });
    if (original.source?.kind !== "youtube")
      throw new Error("Expected YouTube credits");
    const {
      kind: _kind,
      videoId: _videoId,
      url: _url,
      ...credits
    } = original.source;
    const initial = snapshot();
    const setup = {
      kind: "uploaded-video" as const,
      assetId: VIDEO_ID,
      startSeconds: 1,
      endSeconds: 3,
      alt: "Player setup",
    };
    initial.items[0].challenge = {
      ...original,
      setup,
      decision: { kind: "paused-video", atSeconds: 3, alt: "Decision point" },
      source: {
        ...credits,
        kind: "uploaded",
        assetId: VIDEO_ID,
        creditUrl: "",
      },
    };
    const saved = structuredClone(initial);
    saved.phase = "review";
    saved.revision++;
    saved.items[0].answer = {
      id: "44444444-4444-4444-8444-444444444441",
      answeredAt: viewer.createdAt,
      result: {
        ...answer,
        reveal: {
          ...setup,
          startSeconds: 3,
          endSeconds: 5,
          alt: "Continuation",
        },
      },
    };
    vi.stubGlobal(
      "fetch",
      vi.fn<typeof fetch>(async (input) =>
        String(input).endsWith("/answer")
          ? Response.json({ session: saved, replayed: false })
          : Response.json({
              url: `http://localhost/storage/v1/object/sign/creator-vods/${OWNER_ID}/${VIDEO_ID}/source.mp4?token=fixture`,
              assetId: VIDEO_ID,
              expiresAt: new Date(Date.now() + 60_000).toISOString(),
            }),
      ),
    );
    vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(function (
      this: HTMLMediaElement,
    ) {
      Object.defineProperty(this, "paused", {
        configurable: true,
        value: true,
      });
    });
    const play = vi
      .spyOn(HTMLMediaElement.prototype, "play")
      .mockImplementation(async function (this: HTMLMediaElement) {
        Object.defineProperty(this, "paused", {
          configurable: true,
          value: false,
        });
        this.dispatchEvent(new Event("play"));
      });

    const user = userEvent.setup();
    render(<ChallengePlayer initialSession={initial} viewer={viewer} />);
    const setupVideo =
      await screen.findByLabelText<HTMLVideoElement>("Player setup");
    Object.defineProperty(setupVideo, "readyState", {
      configurable: true,
      value: 4,
    });
    fireEvent.loadedMetadata(setupVideo);
    fireEvent.seeked(setupVideo);
    await user.click(screen.getByRole("button", { name: "Play" }));
    setupVideo.currentTime = setup.endSeconds;
    fireEvent.timeUpdate(setupVideo);
    await user.click(
      screen.getByRole("radio", { name: /Keep the rifle ready/ }),
    );
    play.mockRejectedValueOnce(
      new DOMException("Autoplay blocked", "NotAllowedError"),
    );
    await user.click(screen.getByRole("button", { name: /Lock in your call/ }));
    const continuation = await screen.findByRole("region", {
      name: "Recorded continuation",
    });
    const video = await within(continuation).findByLabelText<HTMLVideoElement>(
      "Watch the continuation",
    );
    Object.defineProperty(video, "readyState", {
      configurable: true,
      value: 4,
    });
    fireEvent.loadedMetadata(video);
    if (
      screen
        .getByRole("button", { name: "Play continuation" })
        .hasAttribute("disabled")
    )
      fireEvent.seeked(video);
    expect(
      await screen.findByText(/Playback needs your permission/),
    ).toBeVisible();
    expect(video.paused).toBe(true);

    if (recovery === "play") {
      await user.click(
        screen.getByRole("button", { name: "Play continuation" }),
      );
      expect(video.paused).toBe(false);
      video.currentTime = 5;
      fireEvent.timeUpdate(video);
    } else {
      const stage = screen.getByRole("group", { name: "Scenario playback" });
      await user.click(
        within(stage).getByRole("button", { name: "Skip to results" }),
      );
    }
    expect(video.paused).toBe(true);
    await openDebriefFromRecoveredResults(user);
    expect(
      screen.getByRole("region", { name: "Results backdrop" }),
    ).toBeVisible();
  },
);
