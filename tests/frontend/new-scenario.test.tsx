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
    expect(fetch).not.toHaveBeenCalled();
  },
);

it("reports a playback failure separately and ignores late events after retry", async () => {
  const players = installPlayer();
  const input = startScenario();
  const url = "https://youtu.be/abcdefghijk";
  fireEvent.change(input, { target: { value: url } });
  await act(async () => useVideo());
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
  const players = installPlayer();
  fireEvent.change(startScenario(), {
    target: { value: "https://youtu.be/abcdefghijk" },
  });
  await act(async () => useVideo());
  const [{ target, events }] = players;
  act(() => events.onReady({ target }));
  act(() => events.onAutoplayBlocked({ target }));
  expect(screen.getByRole("status")).toHaveTextContent(/Press play/);
  expect(screen.getByTitle("YouTube source recording")).toBeVisible();
  act(() => events.onStateChange({ target, data: 1 }));
  expect(screen.getByRole("status")).toHaveTextContent("Video ready");
});

it("allows a stalled check to be retried and drops it when the URL changes", async () => {
  vi.useFakeTimers();
  const players = installPlayer();
  const input = startScenario();
  fireEvent.change(input, {
    target: { value: "https://youtu.be/abcdefghijk" },
  });
  await act(async () => useVideo());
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
  const players = installPlayer();
  fireEvent.change(startScenario(), {
    target: { value: "https://youtu.be/abcdefghijk" },
  });
  await act(async () => useVideo());
  const [{ target, events }] = players;
  act(() => events.onReady({ target }));
  act(() => vi.advanceTimersByTime(30000));
  act(() => events.onStateChange({ target, data: 1 }));
  expect(screen.queryByRole("alert")).toBeNull();
  expect(screen.getByRole("status")).toHaveTextContent("Video ready");
});

it("drops an in-flight source when the creator changes or edits the link", async () => {
  const players = installPlayer();
  const input = startScenario();
  fireEvent.change(input, {
    target: { value: "https://youtu.be/abcdefghijk" },
  });
  await act(async () => useVideo());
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
  act(() => window.dispatchEvent(new Event("wyp:identity-invalidated")));
  act(() => current.events.onStateChange({ target: current.target, data: 1 }));
  expect(screen.queryByLabelText("YouTube URL")).toBeNull();
  expect(screen.getByRole("status")).toHaveTextContent(
    /Refreshing creator access/,
  );
});
