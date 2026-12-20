import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it, vi } from "vitest";
import { ChallengePlayer } from "@/components/challenge/ChallengePlayer";
import { playlistSession } from "./playlist-fixtures";
import {
  reviewWithSavedPeek,
  snapshot,
  viewer,
  sessionSummary,
} from "./session-fixtures";
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
}));
vi.mock("@/components/auth/AuthStateSync", () => ({
  invalidateAccountView: () =>
    window.dispatchEvent(new Event("wyp:identity-invalidated")),
}));
it("withholds reveal during uncertain saves, retries the same command, and restores the review after reload", async () => {
  let resolve!: (response: Response) => void;
  const fetcher = vi
    .fn<typeof fetch>()
    .mockImplementationOnce(() => new Promise((r) => (resolve = r)))
    .mockRejectedValueOnce(new Error("Offline"))
    .mockResolvedValueOnce(
      Response.json({ session: snapshot("review"), replayed: true }),
    );
  vi.stubGlobal("fetch", fetcher);
  const user = userEvent.setup();
  const view = render(
    <ChallengePlayer initialSession={snapshot()} viewer={viewer} />,
  );
  await user.click(
    screen.getByRole("button", { name: /Continue to decision/ }),
  );
  await user.click(screen.getByRole("radio", { name: "Hold the angle" }));
  await user.click(screen.getByRole("button", { name: /Lock in your call/ }));
  expect(
    screen.queryByRole("region", { name: "Answer feedback" }),
  ).not.toBeInTheDocument();
  expect(screen.queryByAltText("Outcome diagram")).not.toBeInTheDocument();
  await act(async () =>
    resolve(new Response("Connection lost", { status: 503 })),
  );
  await user.click(await screen.findByRole("button", { name: "Retry save" }));
  expect(
    screen.queryByRole("region", { name: "Answer feedback" }),
  ).not.toBeInTheDocument();
  await user.click(
    await screen.findByRole("button", { name: /Read analysis/ }),
  );
  expect(
    await screen.findByRole("region", { name: "Answer feedback" }),
  ).toBeVisible();
  expect(fetcher.mock.calls[2][1]?.body).toBe(fetcher.mock.calls[0][1]?.body);
  view.unmount();
  render(
    <ChallengePlayer initialSession={snapshot("review")} viewer={viewer} />,
  );
  expect(screen.getByRole("region", { name: "Answer feedback" })).toBeVisible();
  expect(screen.queryByRole("radio")).not.toBeInTheDocument();
  expect(fetcher).toHaveBeenCalledTimes(3);
});
it("removes private media and rejects late save results on identity expiry", async () => {
  let resolve!: (response: Response) => void;
  const fetcher = vi
    .fn<typeof fetch>()
    .mockImplementation(() => new Promise((r) => (resolve = r)));
  vi.stubGlobal("fetch", fetcher);
  const user = userEvent.setup();
  render(<ChallengePlayer initialSession={snapshot()} viewer={viewer} />);
  await user.click(
    screen.getByRole("button", { name: /Continue to decision/ }),
  );
  await user.click(screen.getByRole("radio", { name: "Hold the angle" }));
  await user.click(screen.getByRole("button", { name: /Lock in your call/ }));
  act(() => window.dispatchEvent(new Event("wyp:identity-invalidated")));
  expect(
    screen.getByRole("heading", { name: "Sign in to continue." }),
  ).toBeVisible();
  expect(fetcher.mock.calls[0][1]?.signal?.aborted).toBe(true);
  await act(async () =>
    resolve(Response.json({ session: snapshot("review"), replayed: false })),
  );
  expect(
    screen.queryByRole("region", { name: "Answer feedback" }),
  ).not.toBeInTheDocument();
});

it.each([false, true])(
  "explains the saved choice even if the other tab advanced (%s)",
  async (advanced) => {
    const response = Promise.withResolvers<Response>();
    vi.stubGlobal("fetch", vi.fn().mockReturnValue(response.promise));
    const user = userEvent.setup();
    const view = render(
      <ChallengePlayer initialSession={snapshot()} viewer={viewer} />,
    );
    await user.click(
      screen.getByRole("button", { name: /Continue to decision/ }),
    );
    await user.click(screen.getByRole("radio", { name: "Hold the angle" }));
    await user.click(screen.getByRole("button", { name: /Lock in your call/ }));
    const saved = reviewWithSavedPeek(advanced);
    view.rerender(<ChallengePlayer initialSession={saved} viewer={viewer} />);
    expect(
      screen.getByText(/a different choice was already saved/i),
    ).toBeVisible();
    expect(
      screen.queryByText(/^your choice is saved$/i),
    ).not.toBeInTheDocument();
    await act(async () => response.reject(new Error("Lost response")));
    expect(
      screen.getByText(/a different choice was already saved/i),
    ).toBeVisible();
    if (advanced) {
      await user.click(screen.getByText(/review the saved choice/i));
    } else {
      await user.click(screen.getByRole("button", { name: /Read analysis/ }));
    }
    expect(screen.getByText("Swinging exposes you to a duel.")).toBeVisible();
  },
);

it("discards the earlier capacity consent when a changed candidate is dismissed", async () => {
  const user = userEvent.setup();
  const atLimit = (id: string, title: string) =>
    Response.json(
      {
        error: {
          code: "SESSION_LIMIT_REACHED",
          message: "Session limit reached",
          details: {
            activeSession: { ...sessionSummary("review"), id, title },
          },
        },
      },
      { status: 409 },
    );
  const first = "aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa";
  const second = "bbbbbbbb-bbbb-4bbb-bbbb-bbbbbbbbbbbb";
  const fetcher = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(atLimit(first, "First run"))
    .mockResolvedValueOnce(atLimit(second, "Second run"))
    .mockResolvedValueOnce(atLimit(second, "Second run"));
  vi.stubGlobal("fetch", fetcher);
  render(
    <ChallengePlayer initialSession={snapshot("completed")} viewer={viewer} />,
  );
  const play = screen.getByRole("button", { name: /Play again/ });
  await user.click(play);
  expect(await screen.findByRole("dialog")).toHaveTextContent("First run");
  await user.click(
    screen.getByRole("button", { name: "Continue and do not warn me again" }),
  );
  expect(await screen.findByRole("dialog")).toHaveTextContent("Second run");
  await user.keyboard("{Escape}");
  expect(play).toHaveFocus();
  await user.click(play);
  expect(await screen.findByRole("dialog")).toHaveTextContent("Second run");
  expect(JSON.parse(String(fetcher.mock.calls[2][1]?.body))).toEqual({
    requestId: expect.any(String),
    target: { kind: "demo" },
  });
});

it("asks before clearing the saved Scenario in the player", async () => {
  const user = userEvent.setup();
  const review = snapshot("review");
  render(<ChallengePlayer initialSession={review} viewer={viewer} />);
  const replay = screen.getByRole("button", { name: "Replay Scenario" });
  await user.click(replay);
  expect(screen.getByRole("dialog")).toHaveTextContent(
    review.items[0].challenge.title,
  );
  await user.click(screen.getByRole("button", { name: "Cancel" }));
  expect(replay).toHaveFocus();
  expect(screen.getByRole("region", { name: "Answer feedback" })).toBeVisible();
});

it("keeps Resume available until a Playlist restart is confirmed", async () => {
  const user = userEvent.setup();
  const pending = {
    ...playlistSession(),
    scenarioOwner: { id: viewer.id, revision: 1, title: "Earlier Playlist" },
  };
  render(<ChallengePlayer initialSession={pending} viewer={viewer} />);
  expect(screen.getByRole("button", { name: "Resume" })).toBeVisible();
  expect(screen.getByRole("button", { name: "Restart" })).toBeVisible();
  await user.click(screen.getByRole("button", { name: "Restart" }));
  const dialog = screen.getByRole("dialog", { name: /restart/i });
  expect(dialog).toHaveTextContent("Earlier Playlist");
  expect(dialog).toHaveTextContent(/clear any saved choice/);
  expect(dialog).toHaveTextContent(pending.items[0].challenge.title);
  await user.keyboard("{Escape}");
  expect(screen.getByRole("button", { name: "Restart" })).toHaveFocus();
  expect(screen.getByRole("button", { name: "Resume" })).toBeEnabled();
  expect(
    screen.getByRole("button", { name: "End session early" }),
  ).toBeVisible();
  expect(
    screen.queryByRole("button", { name: /Continue to decision/ }),
  ).toBeNull();
});
