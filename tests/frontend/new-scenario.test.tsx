import { creatorSnapshot, creatorSummary } from "./creator-fixtures";
import { invalidateAccountView } from "@/components/auth/AuthStateSync";
import userEvent from "@testing-library/user-event";
import type {
  YouTubeApi,
  YouTubeEvents,
  YouTubePlayer,
} from "@/lib/video/youtube-api";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { CreatorDashboard } from "@/components/creator/CreatorDashboard";

const refresh = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));

function startScenario(creatorId = "first") {
  render(
    <CreatorDashboard
      creatorId={creatorId}
      initial={{ scenarios: [], nextCursor: null }}
    />,
  );
  fireEvent.click(
    screen.getByRole("button", { name: /New scenario|Continue editing/ }),
  );
  return screen.getByLabelText("YouTube URL");
}

it("review can pause one browser save, deny another and reopen later edits", () => {
  vi.stubEnv("NEXT_PUBLIC_REVIEW_CREATION", "1");
  vi.useFakeTimers();
  try {
    const input = startScenario();
    const command = (action: string) => {
      act(() => {
        window.reviewCreation?.(action);
      });
    };
    const edit = (value: string) => fireEvent.change(input, { target: { value } });
    command("hold");
    edit("first edit");
    act(() => vi.advanceTimersByTime(1000));
    expect(screen.getByText("Saving…")).toBeVisible();
    expect(localStorage.length).toBe(0);
    command("release");
    act(() => vi.advanceTimersByTime(500));
    expect(screen.getByText("Saved in this browser")).toBeVisible();
    for (const stop of ["reset", "expiry"]) {
      command("hold");
      edit(stop);
      if (stop === "reset") command("reset");
      else act(() => vi.advanceTimersByTime(120000));
      expect(screen.getByText(/couldn’t save your latest/)).toBeVisible();
      expect(localStorage.getItem(localStorage.key(0)!)).toContain("first edit");
    }
    command("deny");
    edit("second edit");
    expect(screen.getByText(/couldn’t save your latest/)).toBeVisible();
    edit("third edit");
    cleanup();
    expect(startScenario()).toHaveValue("third edit");
  } finally {
    vi.unstubAllEnvs();
  }
});

function useVideo() {
  fireEvent.click(screen.getByRole("button", { name: "Use this video" }));
}

it("only validates on activation and keeps a malformed link editable", () => {
  const input = startScenario();
  fireEvent.change(input, { target: { value: "https://youtu.be/abc" } });
  expect(screen.queryByRole("alert")).toBeNull();
  useVideo();
  expect(screen.getByRole("alert").textContent).toBe(
    "invalid link. Paste the full YouTube watch or share link.",
  );
  expect(input).toHaveValue("https://youtu.be/abc");
  expect(screen.getAllByRole("textbox")).toEqual([input]);
  fireEvent.change(input, {
    target: { value: "https://youtu.be/abcdefghijk" },
  });
  expect(screen.queryByRole("alert")).toBeNull();
  expect(screen.queryByRole("status")).toBeNull();
});

type Options = ConstructorParameters<YouTubeApi["Player"]>[1];

function installPlayer() {
  const players: {
    videoId: string;
    events: YouTubeEvents;
    target: YouTubePlayer;
  }[] = [];
  window.YT = {
    Player: class {
      constructor(mount: HTMLElement, { videoId, events }: Options) {
        const frame = document.createElement("iframe");
        mount.replaceWith(frame);
        const target = {
          getIframe: () => frame,
          mute: vi.fn(),
          setVolume: vi.fn(),
          playVideo: vi.fn(),
          loadVideoById: vi.fn(),
          pauseVideo: vi.fn(),
          destroy: () => frame.remove(),
        } as unknown as YouTubePlayer;
        players.push({ videoId, events, target });
        return target;
      }
    } as YouTubeApi["Player"],
  };
  return players;
}

async function startCheck() {
  const players = installPlayer();
  const input = startScenario();
  const url = "https://youtu.be/abcdefghijk";
  fireEvent.change(input, { target: { value: url } });
  await act(async () => useVideo());
  return { input, url, players };
}

afterEach(() => {
  localStorage.clear();
  delete window.YT;
  vi.useRealTimers();
});

it.each([
  "https://www.youtube.com/watch?v=Z-y_9qK17Ws&list=example",
  "https://youtu.be/Z-y_9qK17Ws?si=example",
])(
  "checks %s only on submission and waits for playback without metadata",
  async (url) => {
    const players = installPlayer();
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    const input = startScenario();
    await act(async () => fireEvent.change(input, { target: { value: url } }));
    expect(players).toHaveLength(0);
    await act(async () => useVideo());
    const [{ videoId, events, target }] = players;
    expect(videoId).toBe("Z-y_9qK17Ws");
    act(() => events.onReady({ target }));
    expect(target.playVideo).toHaveBeenCalled();
    act(() => events.onStateChange({ target, data: 3 }));
    expect(screen.getByRole("status")).toHaveTextContent(/Checking playback/);
    act(() => events.onStateChange({ target, data: 1 }));
    expect(screen.getByRole("status")).toHaveTextContent("Video ready");
    fireEvent.click(
      screen.getByRole("button", { name: /Back to Creator Studio/ }),
    );
    expect(screen.getByText(/No private drafts yet/)).toBeVisible();
    expect(fetch).not.toHaveBeenCalledWith(
      "/api/creator/scenarios",
      expect.objectContaining({ method: "POST" }),
    );
  },
);

it("preserves YouTube audio settings so silent playback does not trigger captions", async () => {
  const {
    players: [{ target, events }],
  } = await startCheck();
  act(() => events.onReady({ target }));
  expect(target.playVideo).toHaveBeenCalled();
  expect(target.mute).not.toHaveBeenCalled();
  expect(target.setVolume).not.toHaveBeenCalled();
});

it("reports a playback failure separately and ignores late events after retry", async () => {
  const { players, input, url } = await startCheck();
  const first = players[0];
  act(() => first.events.onError({ target: first.target, data: 101 }));
  expect(screen.getByRole("alert")).toHaveTextContent(/disabled playback/);
  expect(input).toHaveValue(url);
  await act(async () => useVideo());
  const retry = players[1];
  act(() => first.events.onStateChange({ target: first.target, data: 1 }));
  expect(screen.getByRole("status")).toHaveTextContent(/Checking playback/);
  act(() => retry.events.onStateChange({ target: retry.target, data: 1 }));
  act(() => first.events.onError({ target: first.target, data: 100 }));
  expect(screen.queryByRole("alert")).toBeNull();
  expect(screen.getByRole("status")).toHaveTextContent("Video ready");
});

it("lets the creator start playback in the embedded player when autoplay is blocked", async () => {
  const {
    players: [{ target, events }],
  } = await startCheck();
  act(() => events.onReady({ target }));
  act(() => events.onAutoplayBlocked({ target }));
  expect(screen.getByRole("status")).toHaveTextContent(/Press play/);
  expect(screen.getByTitle("YouTube source recording")).toBeVisible();
  act(() => events.onStateChange({ target, data: 1 }));
  expect(screen.getByRole("status")).toHaveTextContent("Video ready");
});

it("allows a stalled check to be retried and drops it when the URL changes", async () => {
  vi.useFakeTimers();
  const { players, input } = await startCheck();
  act(() => vi.advanceTimersByTime(30000));
  expect(screen.getByRole("alert")).toHaveTextContent(/playback.*retry/i);
  fireEvent.change(input, {
    target: { value: "https://youtu.be/Z-y_9qK17Ws" },
  });
  expect(screen.queryByRole("alert")).toBeNull();
  await act(async () => useVideo());
  const [old, current] = players;
  act(() => old.events.onStateChange({ target: old.target, data: 1 }));
  expect(screen.getByRole("status")).toHaveTextContent(/Checking playback/);
  act(() => current.events.onStateChange({ target: current.target, data: 1 }));
  act(() => vi.advanceTimersByTime(30000));
  expect(screen.getByRole("status")).toHaveTextContent("Video ready");
});

it("accepts late playback from a slow embed if the source is still selected", async () => {
  vi.useFakeTimers();
  const {
    players: [{ target, events }],
  } = await startCheck();
  act(() => events.onReady({ target }));
  act(() => vi.advanceTimersByTime(30000));
  act(() => events.onStateChange({ target, data: 1 }));
  expect(screen.queryByRole("alert")).toBeNull();
  expect(screen.getByRole("status")).toHaveTextContent("Video ready");
});

it("ignores playback of a replaced source while the new link is being checked", async () => {
  const { players, input } = await startCheck();
  const [previous] = players;
  fireEvent.change(input, {
    target: { value: "https://youtu.be/Z-y_9qK17Ws" },
  });
  await act(async () => useVideo());
  const current = players[1];
  act(() =>
    previous.events.onStateChange({ target: previous.target, data: 1 }),
  );
  expect(screen.getByRole("status")).toHaveTextContent(/Checking playback/);
  act(() => current.events.onStateChange({ target: current.target, data: 1 }));
  expect(screen.getByRole("status")).toHaveTextContent("Video ready");
});

it("clears the source when the signed-in account changes", async () => {
  const {
    players: [current],
  } = await startCheck();
  act(() => invalidateAccountView("second"));
  act(() => current.events.onStateChange({ target: current.target, data: 1 }));
  expect(screen.queryByLabelText("YouTube URL")).toBeNull();
  expect(screen.getByRole("status")).toHaveTextContent(
    /Refreshing creator access/,
  );
});

async function play({
  events,
  target,
}: ReturnType<typeof installPlayer>[number]) {
  await act(async () => events.onStateChange({ target, data: 1 }));
}

it("fills only video credit after playback and leaves the perspective to the creator", async () => {
  const lookup = vi.fn().mockResolvedValue(
    Response.json({
      title: "Match day",
      uploader: "Archive",
      publishedDate: "2025-08-15",
      player: "Channel owner",
      map: "Split",
      round: 12,
    }),
  );
  vi.stubGlobal("fetch", lookup);
  const { players } = await startCheck();
  expect(lookup).not.toHaveBeenCalled();
  expect(screen.queryByLabelText("Video title")).toBeNull();
  await play(players[0]);
  expect(lookup).toHaveBeenCalledWith(
    "/api/creator/youtube?videoId=abcdefghijk",
    expect.anything(),
  );
  expect(screen.getByLabelText("Video title")).toHaveValue("Match day");
  expect(screen.getByLabelText("Channel")).toHaveValue("Archive");
  expect(screen.getByLabelText(/Publication date/)).toHaveValue("2025-08-15");
  for (const label of [
    "Player in the recording",
    "Agent",
    "Map",
    "Match type",
    "Player’s side",
  ])
    expect(screen.getByLabelText(label)).toHaveValue("");
  expect(screen.queryByText(/Round 12/)).toBeNull();
});

function fill(label: string | RegExp, value: string) {
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
}

it("merges a late lookup with manual corrections, including a deliberately cleared date", async () => {
  const lookup = Promise.withResolvers<Response>();
  vi.stubGlobal("fetch", vi.fn().mockReturnValue(lookup.promise));
  const { players } = await startCheck();
  await play(players[0]);
  fill("Video title", "Adjusted title");
  fill(/Publication date/, "2025-08-12");
  fill(/Publication date/, "");
  await act(async () =>
    lookup.resolve(
      Response.json({
        title: "Original title",
        uploader: "Archive",
        publishedDate: "2025-08-15",
      }),
    ),
  );
  expect(screen.getByLabelText("Video title")).toHaveValue("Adjusted title");
  expect(screen.getByLabelText("Channel")).toHaveValue("Archive");
  expect(screen.getByLabelText(/Publication date/)).toHaveValue("");
});

it("keeps partial credits for the replacement even when the first lookup finishes last", async () => {
  const old = Promise.withResolvers<Response>();
  vi.stubGlobal(
    "fetch",
    vi
      .fn()
      .mockReturnValueOnce(old.promise)
      .mockResolvedValueOnce(
        Response.json({ title: "Second match", publishedDate: "2025-08-15" }),
      ),
  );
  const { players } = await startCheck();
  await play(players[0]);
  fill("Channel", "Old channel");
  fill("YouTube URL", "https://youtu.be/Z-y_9qK17Ws");
  await act(async () => useVideo());
  await play(players[1]);
  expect(screen.getByLabelText("Channel")).toHaveValue("");
  fill("Channel", "New channel");
  await act(async () =>
    old.resolve(
      Response.json({
        title: "First match",
        uploader: "Archive",
        publishedDate: "2024-01-01",
      }),
    ),
  );
  expect(screen.getByLabelText("Video title")).toHaveValue("Second match");
  expect(screen.getByLabelText("Channel")).toHaveValue("New channel");
  expect(screen.getByLabelText(/Publication date/)).toHaveValue("2025-08-15");
});

it("shows the round from both teams’ Current Score without a calculation hint", async () => {
  vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("Offline")));
  const { players } = await startCheck();
  await play(players[0]);
  expect(screen.getByRole("group", { name: "Current Score" })).toBeVisible();
  fill("Your team", "7");
  expect(screen.queryByText(/^Round \d+/)).toBeNull();
  fill("Opponents", "3");
  expect(screen.getByText("Round 11")).toBeVisible();
  expect(screen.queryByText(/sum of|scores? plus|\+\s*1/i)).toBeNull();
  fill("Your team", "8");
  expect(screen.getByText("Round 12")).toBeVisible();
  fill("Opponents", "5");
  expect(screen.getByText("Round 14")).toBeVisible();
  fill("Your team", "");
  expect(screen.queryByText(/^Round \d+/)).toBeNull();
  fill("Your team", "0");
  fill("Opponents", "0");
  expect(screen.getByText("Round 1")).toBeVisible();
});

it("flags a Current Score outside the draft round limit until corrected", async () => {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json({})));
  const { players } = await startCheck();
  await play(players[0]);
  fill("Your team", "50");
  fill("Opponents", "50");
  expect(screen.getByRole("alert")).toHaveTextContent(/100/);
  fill("Opponents", "49");
  expect(screen.queryByRole("alert")).toBeNull();
  expect(screen.getByText("Round 100")).toBeVisible();
});

it.each(["pending", "failed"])(
  "can proceed with a %s lookup and return to the same source and round",
  async (state) => {
    const lookup = vi.fn();
    if (state === "failed") lookup.mockRejectedValue(new Error("Offline"));
    else lookup.mockReturnValue(new Promise(() => {}));
    vi.stubGlobal("fetch", lookup);
    const { url, players } = await startCheck();
    const [{ events, target }] = players;
    act(() => events.onReady({ target }));
    await play(players[0]);
    const fields = {
      "Video title": "Mid hold",
      Channel: "Archive",
      "Player in the recording": "Echo",
      Agent: "Clove",
      Map: "Bind",
      "Your team": "7",
      Opponents: "3",
      "Match type": "ranked",
      "Player’s side": "attack",
    };
    for (const [label, value] of Object.entries(fields)) fill(label, value);

    fireEvent.click(screen.getByRole("button", { name: /Next/ }));
    expect(
      screen.getByRole("group", { name: /02.*Mark and review/ }),
    ).toBeVisible();
    expect(screen.getByTitle("YouTube source recording")).toBeVisible();
    expect(screen.queryByLabelText("Video title")).toBeNull();
    fireEvent.click(
      screen.getByRole("button", { name: /Back.*Source and round/ }),
    );
    expect(screen.getByLabelText("YouTube URL")).toHaveValue(url);
    for (const [label, value] of Object.entries(fields))
      expect(screen.getByLabelText(label)).toHaveValue(value);
    expect(screen.getByLabelText(/Publication date/)).toHaveValue("");
    expect(screen.getByText("Round 11")).toBeVisible();
    expect(players).toHaveLength(1);
  },
);

it("keeps title and channel already available in the player when the lookup is unavailable", async () => {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json({})));
  const { players } = await startCheck();
  Object.assign(players[0].target, {
    getVideoData: () => ({
      video_id: "abcdefghijk",
      title: "Match day",
      author: "Archive",
    }),
  });
  await play(players[0]);
  expect(screen.getByLabelText("Video title")).toHaveValue("Match day");
  expect(screen.getByLabelText("Channel")).toHaveValue("Archive");
  expect(screen.getByLabelText(/Publication date/)).toHaveValue("");
});

function click(name: string | RegExp) {
  fireEvent.click(screen.getByRole("button", { name }));
}

async function startMarking() {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json({})));
  const { players } = await startCheck();
  const { target, events } = players[0];
  const recording = { time: 10.125, state: 2 };
  function change(state: number, time = recording.time) {
    recording.state = state;
    recording.time = time;
    act(() => events.onStateChange({ target, data: state }));
  }
  Object.assign(target, {
    getPlayerState: () => recording.state,
    getDuration: () => 500,
    getCurrentTime: () => recording.time,
    seekTo: vi.fn(),
  });
  await play(players[0]);
  click(/Next/);
  return { change, target, events, recording, players };
}

it("shows only a proposal until confirmation and keeps the shared boundary across visits", async () => {
  const { change } = await startMarking();
  click("Set Setup start");
  expect(
    screen.getByRole("group", { name: "Proposed mark" }),
  ).toHaveTextContent("Setup start · 0:10.125");
  click("Cancel");
  expect(screen.getByText("Setup start · Unset")).toBeVisible();
  click("Set Setup start");
  click("Confirm mark");
  change(2, 15);
  click("Set Decision Point");
  click("Confirm mark");
  change(2, 25);
  click("Set Continuation end");
  click("Confirm mark");
  click(/Back.*Source and round/);
  click(/Next/);
  change(2, 20);
  click("Replace Decision Point");
  expect(
    screen.getByRole("group", { name: "Proposed mark" }),
  ).not.toHaveTextContent("0:15");
  click("Cancel");
  expect(screen.getByText("Setup · 0:10.125 – 0:15")).toBeVisible();
  expect(screen.getByText("Continuation · 0:15 – 0:25")).toBeVisible();
  click("Replace Decision Point");
  click("Confirm mark");
  expect(screen.getByText("Setup · 0:10.125 – 0:20")).toBeVisible();
  expect(screen.getByText("Continuation · 0:20 – 0:25")).toBeVisible();
});

it("waits for a settled seek and the actual pause, and discards a failed preview", async () => {
  const { change, events, target, recording } = await startMarking();
  click("Play recording");
  change(1);
  click("Pause recording");
  change(2);
  fill("Seek recording", "10.2");
  const mark = screen.getByRole("button", { name: "Set Setup start" });
  expect(mark).toBeDisabled();
  change(3, 10.2);
  expect(mark).toBeDisabled();
  change(2, 10.2);
  click("Set Setup start");
  recording.time = 11;
  click("Confirm mark");
  expect(screen.getByText("Setup start · Unset")).toBeVisible();
  change(1, 12);
  click("Set Setup start");
  expect(screen.queryByText("Confirm mark")).toBeNull();
  change(2, 12.25);
  expect(screen.getByText("Setup start · 0:12.25")).toBeVisible();
  act(() => events.onError({ target, data: 101 }));
  expect(screen.queryByText("Confirm mark")).toBeNull();
  expect(screen.getByRole("alert")).toHaveTextContent(/disabled playback/);
});

it("identifies invalid proposals and changes only the confirmed outer boundary", async () => {
  const { change } = await startMarking();
  click("Set Setup start");
  click("Confirm mark");
  change(2, 11);
  click("Set Decision Point");
  expect(screen.getByRole("alert")).toHaveTextContent(
    /Decision Point.*2 and 120/,
  );
  expect(screen.queryByText("Confirm mark")).toBeNull();
  click("Cancel");
  change(2, 12.125);
  click("Set Decision Point");
  click("Confirm mark");
  change(2, 9);
  click("Set Continuation end");
  expect(screen.getByRole("alert")).toHaveTextContent(
    /Continuation end.*1 and 120/,
  );
  click("Cancel");
  change(2, 19);
  click("Set Continuation end");
  click("Confirm mark");
  change(2, 0);
  click("Replace Setup start");
  click("Confirm mark");
  expect(screen.getByText("Setup · 0:00 – 0:12.125")).toBeVisible();
  expect(screen.getByText("Continuation · 0:12.125 – 0:19")).toBeVisible();
  change(2, 20);
  click("Replace Continuation end");
  click("Confirm mark");
  expect(screen.getByText("Setup · 0:00 – 0:12.125")).toBeVisible();
  expect(screen.getByText("Continuation · 0:12.125 – 0:20")).toBeVisible();
});

it("waits for the duration even on a stationary frame and rejects a mark beyond the recording", async () => {
  vi.useFakeTimers();
  const { target, change } = await startMarking();
  let duration = 0;
  target.getDuration = () => duration;
  change(2, 12.123);
  const mark = screen.getByRole("button", { name: "Set Setup start" });
  expect(mark).toBeDisabled();
  duration = 12;
  act(() => vi.advanceTimersByTime(250));
  expect(mark).toBeEnabled();
  click("Set Setup start");
  expect(screen.getByRole("alert")).toHaveTextContent(/within the recording/);
  expect(screen.queryByText("Confirm mark")).toBeNull();
});

it("pauses autoplaying seeks and settles precise steps at both recording bounds", async () => {
  const { target, change } = await startMarking();
  const mark = screen.getByRole("button", { name: "Set Setup start" });
  for (const [start, action, expected] of [
    [10.125, "Forward 0.1s", 10.225],
    [499.25, "Forward 1s", 500],
    [500, "Back 0.1s", 499.9],
    [0.025, "Back 1s", 0],
  ] as const) {
    change(2, start);
    click(action);
    expect(target.seekTo).toHaveBeenLastCalledWith(expected, true);
    expect(
      screen.getByText(/Waiting for the recording to pause/),
    ).toBeVisible();
    expect(mark).toBeDisabled();
    vi.mocked(target.pauseVideo).mockClear();
    change(1, expected);
    expect(target.pauseVideo).toHaveBeenCalled();
    expect(mark).toBeDisabled();
    change(2, expected);
    expect(mark).toBeEnabled();
  }
});

it("keeps a stalled short seek blocked until the player acknowledges the pause", async () => {
  vi.useFakeTimers();
  const { recording, change } = await startMarking();
  click("Forward 0.1s");
  const mark = screen.getByRole("button", { name: "Set Setup start" });
  act(() => vi.advanceTimersByTime(11000));
  expect(mark).toBeDisabled();
  change(2);
  expect(mark).toBeDisabled();
  change(3);
  recording.time = 10.225;
  act(() => vi.advanceTimersByTime(500));
  expect(mark).toBeDisabled();
  change(2);
  expect(mark).toBeEnabled();
});

it("ignores a paused result for a nearby superseded slider position", async () => {
  const { change } = await startMarking();
  fill("Seek recording", "30");
  fill("Seek recording", "30.1");
  change(2, 30);
  expect(
    screen.getByRole("button", { name: "Set Setup start" }),
  ).toBeDisabled();
  change(2, 30.1);
  click("Set Setup start");
  expect(screen.getByText("Setup start · 0:30.1")).toBeVisible();
});

it("supports keyboard confirmation and returns focus to the marked time", async () => {
  const user = userEvent.setup();
  const { change } = await startMarking();
  for (const [name, time] of [
    ["Setup start", 10],
    ["Decision Point", 15],
    ["Continuation end", 25],
  ] as const) {
    change(2, time);
    screen.getByRole("button", { name: "Set " + name }).focus();
    await user.keyboard("{Enter}");
    expect(screen.getByRole("button", { name: "Cancel" })).toHaveFocus();
    await user.tab({ shift: true });
    expect(screen.getByRole("button", { name: "Confirm mark" })).toHaveFocus();
    await user.keyboard("{Enter}");
    expect(
      screen.getByRole("button", { name: "Replace " + name }),
    ).toHaveFocus();
  }
});

async function confirmClips() {
  const source = await startMarking();
  for (const [label, seconds] of [
    ["Setup start", 10.125],
    ["Decision Point", 15],
    ["Continuation end", 25],
  ] as const) {
    source.change(2, seconds);
    click("Set " + label);
    click("Confirm mark");
  }
  return source;
}

it("recommends both clips but allows advancing without playing either", async () => {
  await confirmClips();
  expect(screen.getByText(/recommend.*both clips/i)).toBeVisible();
  click(/Next.*Basic information/);
  expect(screen.getByText("03 · Basic information")).toBeVisible();
  click(/Back.*Mark and review/);
  expect(screen.getByText("Setup · 0:10.125 – 0:15")).toBeVisible();
  expect(screen.getByText("Continuation · 0:15 – 0:25")).toBeVisible();
});

it("replays from confirmed marks, pauses before the Continuation and respects a cancelled replacement", async () => {
  const { players, change } = await confirmClips();
  change(2, 20);
  click("Replace Decision Point");
  click("Confirm mark");
  change(2, 18);
  click("Replace Decision Point");
  click("Cancel");
  vi.useFakeTimers();
  vi.mocked(fetch).mockClear();
  await act(async () => click("Play full Setup"));
  const { target, events } = players[1];
  let time = 10.125;
  Object.assign(target, {
    getCurrentTime: () => time,
    getPlayerState: () => 1,
    seekTo: vi.fn(),
  });
  act(() => events.onReady({ target }));
  for (let attempt = 0; attempt < 2; attempt++) {
    if (attempt) click("Play full Setup");
    expect(target.loadVideoById).toHaveBeenCalledTimes(attempt + 1);
    expect(target.loadVideoById).toHaveBeenLastCalledWith({
      videoId: "abcdefghijk",
      startSeconds: 10.125,
      endSeconds: 20,
    });
    time = 10.125;
    await play(players[1]);
    time = 19.69;
    act(() => vi.advanceTimersByTime(100));
    expect(target.pauseVideo).toHaveBeenCalledTimes(attempt);
    time = 19.7;
    act(() => vi.advanceTimersByTime(100));
    expect(target.pauseVideo).toHaveBeenCalledTimes(attempt + 1);
  }
  click("Play full Continuation");
  expect(target.loadVideoById).toHaveBeenLastCalledWith({
    videoId: "abcdefghijk",
    startSeconds: 20,
    endSeconds: 25,
  });
  time = 20;
  await play(players[1]);
  time = 25;
  act(() => vi.advanceTimersByTime(100));
  expect(screen.getByText("Continuation complete.")).toBeVisible();
  click(/Next.*Basic information/);
  expect(screen.getByText("03 · Basic information")).toBeVisible();
  click(/Back.*Mark and review/);
  expect(screen.getByText("Setup · 0:10.125 – 0:20")).toBeVisible();
  expect(screen.getByText("Continuation · 0:20 – 0:25")).toBeVisible();
  expect(fetch).not.toHaveBeenCalled();
});

it("keeps the marks and Next available when an independent Continuation fails", async () => {
  const { players } = await confirmClips();
  await act(async () => click("Play full Continuation"));
  const { target, events } = players[1];
  act(() => events.onReady({ target }));
  expect(target.loadVideoById).toHaveBeenCalledWith({
    videoId: "abcdefghijk",
    startSeconds: 15,
    endSeconds: 25,
  });
  act(() => events.onError({ target, data: 150 }));
  expect(screen.getByRole("alert")).toHaveTextContent(/disabled playback/);
  click("Return to marking");
  expect(screen.getByText("Decision Point · 0:15")).toBeVisible();
  click(/Next.*Basic information/);
  expect(screen.getByText("03 · Basic information")).toBeVisible();
});

it("previews the recorded perspective without saving or changing the video title", async () => {
  await confirmClips();
  click(/Back.*Source and round/);
  fill("Video title", "Match replay");
  fill("Player in the recording", "River");
  fill("Agent", "Sage");
  fill("Map", "Bind");
  click(/Next/);
  vi.mocked(fetch).mockClear();
  click(/Next.*Basic information/);
  const card = screen.getByRole("article");
  expect(card).toHaveTextContent("River · Sage · Bind");
  expect(card.querySelector("a")).toBeNull();
  fill("Scenario title", "Hold the angle");
  fireEvent.blur(screen.getByLabelText("Scenario title"));
  expect(fetch).not.toHaveBeenCalled();
  click(/Back.*Mark and review/);
  click(/Back.*Source and round/);
  expect(screen.getByLabelText("Video title")).toHaveValue("Match replay");
});

it("updates the portrait Library card while typing and keeps the writing through source corrections", async () => {
  await confirmClips();
  click(/Next.*Basic information/);
  const card = screen.getByRole("article");
  for (const [label, value] of [
    ["Scenario title", "Rotate now?"],
    ["Training topic", "Timing"],
    ["Player-visible context", "You hear footsteps near A."],
    ["Analysis authorship", "ai-assisted"],
  ]) {
    fill(label, value);
    const displayed =
      value === "ai-assisted"
        ? "Creator-reviewed · AI-assisted analysis"
        : value;
    if (label === "Scenario title")
      expect(screen.getByText("11/120 characters")).toBeVisible();
    expect(card).toHaveTextContent(displayed);
  }
  click(/Back.*Mark and review/);
  click(/Back.*Source and round/);
  fill("Map", "Haven");
  click(/Next/);
  click(/Next.*Basic information/);
  const refreshed = screen.getByRole("article");
  for (const text of [
    "Haven",
    "Rotate now?",
    "Timing",
    "You hear footsteps near A.",
    "Creator-reviewed · AI-assisted analysis",
  ])
    expect(refreshed).toHaveTextContent(text);
  fill("Analysis authorship", "creator");
  expect(refreshed).not.toHaveTextContent("AI-assisted");
  expect(refreshed).toHaveTextContent("Creator-authored analysis");
});

it("tabs through Basic information and back to the marks without opening a Scenario", async () => {
  const user = userEvent.setup();
  await confirmClips();
  click(/Next.*Basic information/);
  for (const label of [
    "Scenario title",
    "Training topic",
    "Player-visible context",
    "Analysis authorship",
  ]) {
    expect(screen.getByLabelText(label)).toHaveFocus();
    await user.tab();
  }
  expect(
    screen.getByRole("button", { name: /Back.*Mark and review/ }),
  ).toHaveFocus();
  await user.keyboard("{Enter}");
  expect(screen.getByText("Setup · 0:10.125 – 0:15")).toBeVisible();
});

async function openDecision({ timed = false } = {}) {
  const source = await confirmClips();
  click(/Next.*Basic information/);
  fill("Player-visible context", "Your team is rotating.");
  if (timed) vi.useFakeTimers();
  await act(async () => click(/Next.*Setup and Decision Point/));
  return source;
}

it("switches phone previews without leaving the step or resetting the writing", async () => {
  vi.stubGlobal("matchMedia", () => ({
    matches: true,
    addEventListener() {},
    removeEventListener() {},
  }));
  await confirmClips();
  click(/Next.*Basic information/);
  const context = "The site looks clear. ".repeat(10);
  fill("Player-visible context", context);
  expect(screen.queryByRole("article")).toBeNull();
  click("Preview");
  expect(screen.getByRole("article")).toHaveTextContent(context.trim());
  expect(screen.getByText(/three lines of context/)).toBeVisible();
  expect(screen.queryByRole("textbox")).toBeNull();
  click("Edit");
  expect(screen.getByLabelText("Player-visible context")).toHaveValue(context);
  click(/Next.*Setup and Decision Point/);
  fill("Choice 2 label", "Hold position");
  await act(async () => click("Preview"));
  fireEvent.click(screen.getByRole("radio", { name: "Hold position" }));
  click("Edit");
  expect(screen.getByLabelText("Choice 2 label")).toHaveValue("Hold position");
  click(/Next.*Continuation and Result/);
  fill("Learning takeaway", "Wait for a flash");
  await act(async () => click("Preview"));
  expect(screen.getByLabelText("Sample Locked Choice")).toHaveDisplayValue(
    "Hold position",
  );
  click("Continue");
  expect(screen.getByText("Wait for a flash")).toBeVisible();
  click("Edit");
  expect(screen.getByLabelText("Learning takeaway")).toHaveValue(
    "Wait for a flash",
  );
});

it("follows the tried choice into Results and back without saving an answer", async () => {
  await openDecision();
  vi.mocked(fetch).mockClear();
  fill("Choice 1 label", "Stay");
  fill("Choice 2 label", "Move");
  fireEvent.click(screen.getByRole("radio", { name: "Move" }));
  await act(async () => click(/Next.*Continuation and Result/));
  const sample = screen.getByLabelText("Sample Locked Choice");
  expect(sample).toHaveDisplayValue("Move");
  const results = screen.getByRole("region", { name: "Results" });
  expect(within(results).getAllByRole("listitem")[1]).toHaveTextContent("You");
  await userEvent.setup().selectOptions(sample, "Stay");
  await act(async () => click(/Back.*Setup and Decision Point/));
  click("Move choice 1 down");
  expect(screen.getByRole("radio", { name: "Stay" })).toBeChecked();
  await act(async () => click(/Next.*Continuation and Result/));
  expect(screen.getByLabelText("Sample Locked Choice")).toHaveDisplayValue(
    "Stay",
  );
  expect(fetch).not.toHaveBeenCalled();
});

it("previews the two descriptions, context and facts with optional unknowns", async () => {
  await openDecision();
  const preview = screen.getByRole("region", { name: "Player preview" });
  expect(preview).toHaveTextContent("Your team is rotating.");
  fill("Setup description", "You approach A.");
  fill("Decision Point description", "The entrance is clear.");
  fill("Known facts", "   ");
  expect(
    screen.getByText(/Include at least one player-visible fact/i),
  ).toBeVisible();
  fill("Known facts", "Two teammates remain.");
  expect(
    screen.queryByText(/Include at least one player-visible fact/i),
  ).toBeNull();
  expect(preview).not.toHaveTextContent("What remains unknown");
  fill("Unknown information", "Where is the other team?");
  for (const text of [
    "You approach A.",
    "The entrance is clear.",
    "Two teammates remain.",
    "Where is the other team?",
  ])
    expect(preview).toHaveTextContent(text);
});

it("tries two to five local choices and keeps the selection with the edited action", async () => {
  await openDecision();
  vi.mocked(fetch).mockClear();
  fill("Decision question", "Where next?");
  expect(screen.getByRole("heading", { name: "Where next?" })).toBeVisible();
  fill("Choice 1 label", "Stay");
  fill("Choice 2 label", "Move");
  fireEvent.click(screen.getByRole("radio", { name: "Move" }));
  fill("Choice 2 label", "Rotate");
  click("Move choice 2 up");
  expect(screen.getAllByRole("radio")[0]).toBeChecked();
  expect(screen.getAllByRole("radio")[0]).toHaveAccessibleName("Rotate");
  expect(
    screen.getByRole("button", { name: "Remove choice 1" }),
  ).toBeDisabled();
  for (let i = 3; i <= 5; i++) click("Add choice");
  expect(screen.getByRole("button", { name: "Add choice" })).toBeDisabled();
  click("Remove choice 1");
  expect(screen.getAllByRole("radio")).toHaveLength(4);
  expect(screen.queryByRole("radio", { checked: true })).toBeNull();
  expect(
    screen.queryByText(/Lock in your call|Debrief|assessment|outcome/i),
  ).toBeNull();
  click(/Back.*Basic information/);
  await act(async () => click(/Next.*Setup and Decision Point/));
  expect(screen.getByLabelText("Choice 1 label")).toHaveValue("Stay");
  expect(fetch).not.toHaveBeenCalled();
});

it("restores the Decision Point muted and replays only Setup with the same local choice", async () => {
  const { players } = await openDecision({ timed: true });
  vi.mocked(fetch).mockClear();
  fill("Choice 1 label", "Wait");
  fireEvent.click(screen.getByRole("radio", { name: "Wait" }));
  const { events, target } = players[1];
  let time = 14.7;
  Object.assign(target, {
    getCurrentTime: () => time,
    getPlayerState: () => 1,
    seekTo: vi.fn(),
    unMute: vi.fn(),
  });
  act(() => events.onReady({ target }));
  expect(target.mute).toHaveBeenCalled();
  expect(target.loadVideoById).toHaveBeenCalledWith({
    videoId: "abcdefghijk",
    startSeconds: 14.7,
    endSeconds: 15,
  });
  await play(players[1]);
  click(/Replay setup/);
  expect(screen.getByRole("region", { name: "Player preview" })).toHaveFocus();
  expect(target.unMute).toHaveBeenCalled();
  expect(target.loadVideoById).toHaveBeenLastCalledWith({
    videoId: "abcdefghijk",
    startSeconds: 10.125,
    endSeconds: 15,
  });
  time = 10.125;
  await play(players[1]);
  vi.mocked(target.pauseVideo).mockClear();
  time = 14.7;
  act(() => vi.advanceTimersByTime(100));
  expect(target.pauseVideo).toHaveBeenCalled();
  expect(screen.getByRole("region", { name: "Decision paused" })).toBeVisible();
  expect(screen.getByRole("radio", { name: "Wait" })).toBeChecked();
  expect(fetch).not.toHaveBeenCalled();
});

async function revisitRecording() {
  const { players } = await openDecision();
  fill("Setup description", "First recording");
  fill("Decision Point description", "First pause");
  click(/^Source/);
  return async function replace(url: string, marked = false) {
    fill("YouTube URL", url);
    await act(async () => useVideo());
    if (marked) await act(async () => click("Replace recording"));
    const player = players.at(-1)!;
    let time = 1;
    Object.assign(player.target, {
      getPlayerState: () => 2,
      getDuration: () => 100,
      getCurrentTime: () => time,
      seekTo: vi.fn(),
    });
    await play(player);
    click(/Next.*Mark and review/);
    return (seconds: number) => {
      time = seconds;
      act(() =>
        player.events.onStateChange({ target: player.target, data: 2 }),
      );
    };
  };
}

const originalRecording = "https://www.youtube.com/watch?v=abcdefghijk";
it("keeps descriptions when checking the same recording again", async () => {
  const replace = await revisitRecording();
  await replace(originalRecording);
  expect(screen.queryByRole("dialog")).toBeNull();
  click(/Next.*Basic information/);
  await act(async () => click(/Next.*Setup and Decision Point/));
  expect(screen.getByLabelText("Decision Point description")).toHaveValue(
    "First pause",
  );
});

it("preserves the draft on cancellation and clears timing and descriptions on replacement", async () => {
  const replace = await revisitRecording();
  fill("Video title", "Original");
  fill("Agent", "Sage");
  const replacement = "https://youtu.be/Z-y_9qK17Ws";
  fill("YouTube URL", replacement);
  await act(async () => useVideo());
  expect(screen.getByRole("dialog")).toHaveTextContent(/timing.*descriptions/i);
  expect(screen.getByRole("button", { name: "Cancel" })).toHaveFocus();
  await userEvent.keyboard("{Escape}");
  expect(screen.getByLabelText("YouTube URL")).toHaveValue(
    "https://youtu.be/abcdefghijk",
  );
  expect(screen.getByLabelText("Video title")).toHaveValue("Original");
  click(/^Timing/);
  expect(screen.getByText("Setup · 0:10.125 – 0:15")).toBeVisible();
  await act(async () => click(/^Decision/));
  expect(screen.getByLabelText("Decision Point description")).toHaveValue(
    "First pause",
  );
  click(/^Source/);
  const seek = await replace(replacement, true);
  expect(screen.getByText("Setup start · Unset")).toBeVisible();
  expect(screen.getByRole("button", { name: /^Details/ })).toBeDisabled();
  for (const [label, seconds] of [
    ["Setup start", 1],
    ["Decision Point", 6],
    ["Continuation end", 10],
  ] as const) {
    seek(seconds);
    click("Set " + label);
    click("Confirm mark");
  }
  click(/Next.*Basic information/);
  await act(async () => click(/Next.*Setup and Decision Point/));
  expect(screen.getByLabelText("Setup description")).toHaveValue("");
  expect(screen.getByLabelText("Decision Point description")).toHaveValue("");
  click(/^Details/);
  expect(screen.getByLabelText("Player-visible context")).toHaveValue(
    "Your team is rotating.",
  );
  click(/^Source/);
  expect(screen.getByLabelText("Agent")).toHaveValue("Sage");
});

async function openResult(timed = false) {
  const source = await openDecision();
  fill("Choice 1 label", "Stay");
  fill("Choice 2 label", "Move");
  if (timed) vi.useFakeTimers();
  await act(async () => click(/Next.*Continuation and Result/));
  return source;
}

async function assessObservedMove() {
  await userEvent
    .setup()
    .selectOptions(screen.getByLabelText("Observed pro choice"), "Move");
  fill("Choice 2 assessment", "risky");
  fill("Choice 2 explanation", "Exposed");
}

it("keeps assessments with actions and clears a removed observation", async () => {
  await openResult();
  fill("Continuation description", "A rotation");
  await assessObservedMove();
  await act(async () => click(/Back.*Setup and Decision Point/));
  fill("Choice 2 label", "Rotate");
  click("Move choice 2 up");
  click("Add choice");
  await act(async () => click(/Next.*Continuation and Result/));
  expect(screen.getByLabelText("Observed pro choice")).toHaveDisplayValue(
    "Rotate",
  );
  expect(screen.getByLabelText("Choice 1 assessment")).toHaveDisplayValue(
    "Risky",
  );
  expect(screen.getByLabelText("Choice 1 explanation")).toHaveValue("Exposed");
  await act(async () => click(/Back.*Setup and Decision Point/));
  click("Remove choice 1");
  await act(async () => click(/Next.*Continuation and Result/));
  expect(screen.getByLabelText("Observed pro choice")).toHaveValue("");
  expect(screen.getByLabelText("Choice 1 assessment")).toHaveValue("");
});

it("compares local samples independently of judgment and previews the authored Debrief", async () => {
  await openResult();
  vi.mocked(fetch).mockClear();
  const user = userEvent.setup();
  await user.selectOptions(
    screen.getByLabelText("Observed pro choice"),
    "Move",
  );
  fill("What the pro actually did", "Rotated early");
  fill("Recorded outcome", "The site fell");
  fill("Choice 1 assessment", "recommended");
  fill("Choice 1 explanation", "Keep cover");
  fill("Choice 2 assessment", "risky");
  fill("Choice 2 explanation", "Exposed");
  fill("Choice 2 risks", "No cover");
  fill("Choice 2: defensible when", "Time is short");
  fill("Reasoning and assumptions", "Assume one remains");
  fill("Analysis limitations", "No audio");
  fill("Learning takeaway", "Check before moving");
  const results = screen.getByRole("region", { name: "Results" });
  const rows = within(results).getAllByRole("listitem");
  expect(rows[0]).toHaveTextContent("StayPreferredYou");
  expect(rows[1]).toHaveTextContent("MoveRiskyPro");
  await user.selectOptions(
    screen.getByLabelText("Sample Locked Choice"),
    "Move",
  );
  expect(rows[1]).toHaveTextContent("MoveRiskyYouPro");
  expect(rows[0]).not.toHaveTextContent("You");
  click("Continue");
  const review = within(
    screen.getByRole("region", { name: "Answer feedback" }),
  );
  for (const name of [
    "Conditions & risks",
    "Deeper reasoning & limitations",
    "What remains uncertain",
    "Recorded outcome",
  ])
    fireEvent.click(review.getByText(name));
  for (const text of [
    "Rotated early",
    "The site fell",
    "Keep cover",
    "Exposed",
    "No cover",
    "Time is short",
    "Assume one remains",
    "No audio",
    "Check before moving",
  ])
    expect(review.getByText(text)).toBeVisible();
  expect(fetch).not.toHaveBeenCalled();
});

it("replays the confirmed Continuation and keeps Results through skips and player failure", async () => {
  const { players } = await openResult(true);
  expect(screen.getByText("Results ready.")).toBeVisible();
  const { target, events } = players[2];
  let time = 14.7;
  Object.assign(target, {
    getCurrentTime: () => time,
    getPlayerState: () => 1,
    seekTo: vi.fn(),
    unMute: vi.fn(),
  });
  act(() => events.onReady({ target }));
  await play(players[2]);
  const clip = { videoId: "abcdefghijk", startSeconds: 15, endSeconds: 25 };
  click("Replay continuation");
  expect(target.loadVideoById).toHaveBeenLastCalledWith(clip);
  click("Skip to results");
  expect(screen.getByRole("heading", { name: "Results" })).toBeVisible();
  click("Replay continuation");
  time = 16;
  await play(players[2]);
  vi.mocked(target.pauseVideo).mockClear();
  click("Skip to results");
  expect(target.pauseVideo).toHaveBeenCalled();
  click("Replay continuation");
  await play(players[2]);
  time = 25;
  act(() => vi.advanceTimersByTime(100));
  expect(screen.getByRole("heading", { name: "Results" })).toBeVisible();
  click("Replay continuation");
  expect(target.loadVideoById).toHaveBeenLastCalledWith(clip);
  act(() => events.onError({ target, data: 100 }));
  click("Skip to results");
  expect(screen.getByRole("heading", { name: "Results" })).toBeVisible();
});

it("resumes an unsubmitted link only for its creator without adding a dashboard entry", () => {
  startScenario();
  fill("YouTube URL", "https://youtu.be/unfinished");
  click(/Back to Creator Studio/);
  expect(screen.getByText(/No private drafts yet/)).toBeVisible();
  cleanup();
  expect(startScenario("second")).toHaveValue("");
  fill("YouTube URL", "another recording");
  cleanup();
  expect(startScenario()).toHaveValue("https://youtu.be/unfinished");
});

it("restores source corrections and Current Score across account changes despite late credit", async () => {
  const old = Promise.withResolvers<Response>();
  vi.stubGlobal(
    "fetch",
    vi
      .fn()
      .mockReturnValueOnce(old.promise)
      .mockImplementation(async () => Response.json({ title: "Original" })),
  );
  const { players, url } = await startCheck();
  await play(players[0]);
  fill("Video title", "Private correction");
  fill("Agent", "Sage");
  fill("Your team", "7");
  fill("Opponents", "3");
  act(() => invalidateAccountView("second"));
  expect(screen.queryByDisplayValue("Private correction")).toBeNull();
  cleanup();
  startScenario("second");
  fill("YouTube URL", url);
  await act(async () => useVideo());
  await play(players[1]);
  await act(async () =>
    old.resolve(Response.json({ uploader: "Private channel" })),
  );
  expect(screen.getByLabelText("Channel")).toHaveValue("");
  expect(screen.getByLabelText("Video title")).toHaveValue("Original");
  cleanup();
  startScenario();
  await act(async () => {});
  await play(players[2]);
  expect(screen.getByLabelText("Video title")).toHaveValue(
    "Private correction",
  );
  expect(screen.getByLabelText("Agent")).toHaveValue("Sage");
  expect(screen.getByText("Round 11")).toBeVisible();
});

async function reopenScenario() {
  click(/Back to Creator Studio/);
  await act(async () => click(/New scenario|Continue editing/));
}

it("rechecks a recovered source before revealing match fields or allowing step jumps", async () => {
  const { players } = await confirmClips();
  click(/Next.*Basic information/);
  click(/Source.*completed/);
  fill("Your team", "7");
  fill("Opponents", "3");
  await reopenScenario();
  expect(screen.queryByLabelText("Agent")).toBeNull();
  expect(screen.getByRole("button", { name: /^Timing/ })).toBeDisabled();
  const { target, events } = players[1];
  act(() => events.onError({ target, data: 100 }));
  expect(screen.queryByLabelText("Agent")).toBeNull();
  expect(screen.getByRole("button", { name: /^Details/ })).toBeDisabled();
  await act(async () => click("Retry source player"));
  await play(players[2]);
  expect(screen.getByText("Round 11")).toBeVisible();
  expect(screen.getByRole("button", { name: /^Timing/ })).toBeEnabled();
});

it("reopens Mark and review with confirmed clips instead of a pending replacement", async () => {
  const { change, players, target } = await confirmClips();
  change(2, 20);
  click("Replace Decision Point");
  expect(screen.getByRole("group", { name: "Proposed mark" })).toBeVisible();
  await reopenScenario();
  expect(screen.getByText(/02 · Mark and review/)).toBeVisible();
  Object.assign(players[1].target, {
    getPlayerState: target.getPlayerState,
    getDuration: target.getDuration,
    getCurrentTime: target.getCurrentTime,
  });
  await play(players[1]);
  expect(screen.queryByRole("group", { name: "Proposed mark" })).toBeNull();
  expect(screen.getByText("Setup · 0:10.125 – 0:15")).toBeVisible();
  expect(screen.getByText("Continuation · 0:15 – 0:25")).toBeVisible();
});

it("resumes Results with reordered assessments and keeps earlier answers on backtracking", async () => {
  await openResult();
  await assessObservedMove();
  await act(async () => click(/Back.*Setup and Decision Point/));
  click("Move choice 2 up");
  await act(async () => click(/Next.*Continuation and Result/));
  fill("Learning takeaway", "Stay covered");
  await reopenScenario();
  expect(screen.getByLabelText("Learning takeaway")).toHaveValue(
    "Stay covered",
  );
  expect(screen.getByLabelText("Observed pro choice")).toHaveDisplayValue(
    "Move",
  );
  expect(screen.getByLabelText("Choice 1 assessment")).toHaveDisplayValue(
    "Risky",
  );
  expect(screen.getByLabelText("Choice 1 explanation")).toHaveValue("Exposed");
  await act(async () => click(/Back.*Setup and Decision Point/));
  expect(screen.getByLabelText("Choice 1 label")).toHaveValue("Move");
  click(/Back.*Basic information/);
  expect(screen.getByLabelText("Player-visible context")).toHaveValue(
    "Your team is rotating.",
  );
});

it("keeps unfinished facts that still need correction before submission", async () => {
  await openDecision();
  const text = "a".repeat(301);
  fill("Known facts", text);
  await reopenScenario();
  expect(screen.getByLabelText("Known facts")).toHaveValue(text);
});

async function completeScenario() {
  startScenario("second");
  fill("YouTube URL", "other work");
  cleanup();
  await confirmClips();
  click(/Back.*Source and round/);
  fill("Video title", "Manual title");
  fill("Channel", "Independent channel");
  fill("Player in the recording", "River");
  fill("Agent", "Sage");
  fill("Map", "Bind");
  fill("Your team", "7");
  fill("Opponents", "3");
  fill("Match type", "ranked");
  fill("Player’s side", "attack");
  click(/Next/);
  click(/Next.*Basic information/);
  fill("Scenario title", "Rotate");
  fill("Training topic", "Timing");
  fill("Player-visible context", "Your team is rotating.");
  await act(async () => click(/Next.*Setup and Decision Point/));
  fill("Setup description", "Approach A");
  fill("Decision Point description", "Clear entrance");
  fill("Known facts", "Two remain");
  fill("Decision question", "Where next?");
  fill("Choice 1 label", "Stay");
  fill("Choice 2 label", "Move");
  await act(async () => click(/Next.*Continuation and Result/));
  await assessObservedMove();
  fill("Continuation description", "Crossing");
  fill("What the pro actually did", "Rotated early");
  fill("Recorded outcome", "The site fell");
  fill("Choice 1 assessment", "recommended");
  fill("Choice 1 explanation", "Keep cover");
  fill("Reasoning and assumptions", "Assume one remains");
  fill("Learning takeaway", "Check first");
}

it("lets the creator discard conflicting local edits after a lost reply without another create", async () => {
  await completeScenario();
  const create = vi
    .fn()
    .mockRejectedValueOnce(new Error("Lost reply"))
    .mockResolvedValueOnce(
      Response.json(
        {
          error: { code: "IDEMPOTENCY_CONFLICT", message: "Already used" },
        },
        { status: 409 },
      ),
    );
  vi.stubGlobal(
    "fetch",
    vi.fn(async (_, init) =>
      init.method === "POST"
        ? create()
        : Response.json({ scenarios: [], nextCursor: null }),
    ),
  );
  await act(async () => click("Create scenario"));
  fill("Learning takeaway", "Changed after submission");
  await act(async () => click("Create scenario"));
  expect(screen.getByLabelText("Learning takeaway")).toHaveValue(
    "Changed after submission",
  );
  expect(screen.getByRole("alert")).toHaveTextContent(/original draft/);
  await act(async () => click(/Back to Creator Studio/));
  click("Discard local work");
  click("Cancel");
  click("Discard local work");
  fireEvent.click(
    within(screen.getByRole("dialog")).getByRole("button", {
      name: "Discard local work",
    }),
  );
  click(/New scenario/);
  expect(screen.getByLabelText("YouTube URL")).toHaveValue("");
  expect(create).toHaveBeenCalledTimes(2);
});

it("creates a private draft with manual credit after a lost reply and clears only this creator’s work", async () => {
  await completeScenario();
  fill("Learning takeaway", "");
  const submissions: RequestInit[] = [];
  const scenario = creatorSnapshot();
  vi.stubGlobal(
    "fetch",
    vi.fn(async (_url, init) => {
      if (init.method !== "POST")
        return Response.json({
          scenarios: [creatorSummary(scenario)],
          nextCursor: null,
        });
      submissions.push(init);
      if (submissions.length === 1) throw new Error("Lost reply");
      scenario.draft.content = JSON.parse(init.body).content;
      return Response.json({
        scenario,
        replayed: true,
        publishedVersion: null,
      });
    }),
  );
  click("Create scenario");
  expect(submissions).toHaveLength(0);
  expect(screen.getByRole("alert")).toHaveTextContent(
    /Result.*Learning takeaway/,
  );
  expect(screen.getByLabelText("Recorded outcome")).toHaveValue(
    "The site fell",
  );
  fill("Learning takeaway", "Check first");
  await act(async () => click("Create scenario"));
  expect(submissions).toHaveLength(1);
  await reopenScenario();
  expect(screen.getByLabelText("Learning takeaway")).toHaveValue("Check first");
  await act(async () => click("Create scenario"));
  expect(submissions).toHaveLength(2);
  expect(submissions[1].body).toEqual(submissions[0].body);
  expect(scenario.draft.content.source).toMatchObject({
    title: "Manual title",
    uploader: "Independent channel",
    publishedDate: "",
    score: "7-3",
    round: 11,
  });
  expect(scenario.draft.content.observedAction.optionId).toBe(
    scenario.draft.content.options[1].id,
  );
  expect(screen.getByText(/private draft/i)).toBeVisible();
  expect(refresh).toHaveBeenCalledTimes(1);
  for (const [name, suffix] of [
    ["Edit draft", ""],
    ["Review scenario", "/review"],
  ])
    expect(screen.getByRole("link", { name })).toHaveAttribute(
      "href",
      `/creator/scenarios/${scenario.id}${suffix}`,
    );
  await act(async () => click(/Back to Studio/));
  expect(screen.getAllByRole("link", { name: "Rotate" })).toHaveLength(1);
  expect(screen.queryByRole("button", { name: "Continue editing" })).toBeNull();
  click(/New scenario/);
  expect(screen.getByLabelText("YouTube URL")).toHaveValue("");
  cleanup();
  expect(startScenario("second")).toHaveValue("other work");
});

it("can jump between visited steps only while the verified source and marks still apply", async () => {
  await confirmClips();
  click(/Next.*Basic information/);
  fill("Scenario title", "Hold the angle");
  const steps = within(
    screen.getByRole("navigation", { name: "Scenario steps" }),
  );
  expect(steps.getByText("Step 3 of 5")).toBeVisible();
  const step = (name: RegExp) => steps.getByRole("button", { name });
  expect(step(/Details/)).toHaveAttribute("aria-current", "step");
  expect(step(/Decision/)).toBeDisabled();
  expect(step(/Result/)).toBeDisabled();
  fireEvent.click(step(/Source.*completed/i));
  fireEvent.click(step(/Details/));
  expect(screen.getByLabelText("Scenario title")).toHaveValue("Hold the angle");
  fireEvent.click(step(/Timing/));
  click("Replace Decision Point");
  expect(step(/Details/)).toBeDisabled();
  click("Cancel");
  fireEvent.click(step(/Source/));
  fill("YouTube URL", "https://youtu.be/Z-y_9qK17Ws");
  expect(step(/Timing/)).toBeDisabled();
  expect(step(/Details/)).toBeDisabled();
});

it("announces browser saving and keeps failed saves editable", async () => {
  const input = startScenario();
  fill("YouTube URL", "first link");
  expect(screen.getByText("Saving…")).toBeVisible();
  expect(await screen.findByText("Saved in this browser")).toBeVisible();
  const quota = vi
    .spyOn(Storage.prototype, "setItem")
    .mockImplementation(() => {
      throw new Error("storage denied");
    });
  try {
    fill("YouTube URL", "new link");
    expect(screen.getByRole("alert")).toHaveTextContent(/couldn’t save/);
    expect(input).toHaveValue("new link");
    expect(screen.queryByText("Saved in this browser")).toBeNull();
  } finally {
    quota.mockRestore();
  }
  fill("YouTube URL", "fixed link");
  expect(await screen.findByText("Saved in this browser")).toBeVisible();
  expect(screen.queryByRole("alert")).toBeNull();
});

it("recovers the title and last step only for this creator until discard is confirmed", async () => {
  await confirmClips();
  click(/Next.*Basic information/);
  fill("Scenario title", "Hold the angle");
  await act(async () => click(/Next.*Setup/));
  fill("Known facts", "No time left");
  click(/Details.*completed/i);
  const showStudio = (creatorId: string) => {
    cleanup();
    render(
      <CreatorDashboard
        initial={{ scenarios: [], nextCursor: null }}
        creatorId={creatorId}
      />,
    );
  };
  showStudio("second");
  expect(screen.queryByRole("button", { name: "Continue editing" })).toBeNull();
  expect(screen.queryByText("Hold the angle")).toBeNull();
  showStudio("first");
  expect(screen.getByRole("heading", { name: "Hold the angle" })).toBeVisible();
  expect(screen.getByText(/Step 3 of 5 · Details/)).toBeVisible();
  expect(screen.queryByRole("table")).toBeNull();
  click("Discard local work");
  expect(screen.getByRole("dialog")).toHaveTextContent(/private draft/);
  click("Cancel");
  showStudio("first");
  await act(async () => click("Continue editing"));
  expect(screen.getByLabelText("Scenario title")).toHaveValue("Hold the angle");
  await act(async () => click(/^Decision/));
  expect(screen.getByLabelText("Known facts")).toHaveValue("No time left");
  click(/Back to Creator Studio/);
  click("Discard local work");
  fireEvent.click(
    within(screen.getByRole("dialog")).getByRole("button", {
      name: "Discard local work",
    }),
  );
  showStudio("first");
  expect(screen.queryByText("Hold the angle")).toBeNull();
  expect(screen.queryByRole("button", { name: "Continue editing" })).toBeNull();
  click(/New scenario/);
  expect(screen.getByLabelText("YouTube URL")).toHaveValue("");
});
