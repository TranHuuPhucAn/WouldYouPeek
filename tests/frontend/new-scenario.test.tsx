import type {
  YouTubeApi,
  YouTubeEvents,
  YouTubePlayer,
} from "@/lib/video/youtube-api";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { CreatorDashboard } from "@/components/creator/CreatorDashboard";

function startScenario() {
  render(<CreatorDashboard initial={{ scenarios: [], nextCursor: null }} />);
  fireEvent.click(screen.getByRole("button", { name: /New scenario/ }));
  return screen.getByLabelText("YouTube URL");
}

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
          playVideo: vi.fn(),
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
    fireEvent.click(screen.getByRole("button", { name: /Back to dashboard/ }));
    expect(screen.getByText(/Your first scenario/)).toBeVisible();
    expect(fetch).not.toHaveBeenCalledWith(
      "/api/creator/scenarios",
      expect.objectContaining({ method: "POST" }),
    );
  },
);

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
  act(() => window.dispatchEvent(new Event("wyp:identity-invalidated")));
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
