import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { LibraryScenarioDetail } from "@/components/library/LibraryScenarioDetail";
import type { LibraryScenarioPreview } from "@/contracts/library";
import type { AccountUser } from "@/contracts/auth";
import { libraryEntry } from "./creator-fixtures";
import { viewer } from "./session-fixtures";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
}));

function uploaded(): LibraryScenarioPreview {
  const item = libraryEntry();
  if (item.source?.kind !== "youtube")
    throw new Error("Expected a YouTube fixture");
  const { videoId: _videoId, url, ...source } = item.source;
  return {
    ...item,
    source: {
      ...source,
      kind: "uploaded",
      assetId: "82300000-0000-4000-8000-000000000001",
      creditUrl: url,
    },
    setup: {
      kind: "uploaded-video",
      assetId: "82300000-0000-4000-8000-000000000001",
      startSeconds: 0,
      endSeconds: 6,
      alt: "Setup from an uploaded recording",
    },
  };
}

describe("previewing a Scenario", () => {
  it.each([
    null,
    { ...viewer, emailVerified: false },
  ] as (AccountUser | null)[])(
    "lets an unverified visitor read the situation and credits before starting %#",
    (account) => {
      const scenario = uploaded();
      const fetcher = vi.fn();
      vi.stubGlobal("fetch", fetcher);
      const { container, rerender } = render(
        <LibraryScenarioDetail scenario={scenario} viewer={account} />,
      );
      expect(
        screen.getByRole("dialog", { name: "Scenario preview" }),
      ).toBeVisible();
      expect(screen.getByText(/Current Score/)).toBeVisible();
      expect(
        screen.getByText(/Opening the source can reveal the outcome/),
      ).toBeVisible();
      expect(
        screen.getByRole("heading", { name: scenario.title }),
      ).toBeVisible();
      expect(screen.getByText(scenario.context)).toBeVisible();
      expect(screen.getByRole("link", { name: /Source:/ })).toBeVisible();
      const link = screen.getByRole("link", {
        name: account ? "Verify email to start" : "Sign in to start",
      });
      const url = new URL(link.getAttribute("href")!, "http://localhost");
      expect(url.pathname).toBe(account ? "/check-email" : "/sign-in");
      expect(url.searchParams.get("returnTo")).toBe(`/library/${scenario.id}`);
      expect(fetcher).not.toHaveBeenCalled();
      rerender(<LibraryScenarioDetail scenario={scenario} viewer={viewer} />);
      expect(
        screen.getByRole("button", { name: "Start Scenario" }),
      ).toBeEnabled();
      expect(container.querySelector("video, iframe")).toBeNull();
      expect(fetcher).not.toHaveBeenCalled();
    },
  );
});
