import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ScenarioEditor } from "@/components/creator/ScenarioEditor";
import { DecisionFields } from "@/components/creator/DecisionFields";
import { AnalysisFields } from "@/components/creator/AnalysisFields";
import { useState } from "react";
import { ApiClientError } from "@/lib/client/api-response";
import * as api from "@/lib/client/creator-api";
import { creatorSnapshot, validContent } from "./creator-fixtures";
import { createUploadedSource } from "@/lib/creator/content";
import { listCreatorVideos } from "@/lib/client/video-api";
import { VIDEO_ID } from "./video-fixtures";
vi.mock("@/lib/client/video-api", () => ({ listCreatorVideos: vi.fn() }));
vi.mock("@/hooks/use-authoring-video", () => ({
  useAuthoringVideo: () => ({
    hasSource: false,
    ready: false,
    seeking: false,
    time: 0,
    duration: null,
  }),
}));
vi.mock("@/lib/client/creator-api", () => ({
  saveCreatorScenario: vi.fn(),
  getCreatorScenario: vi.fn(),
}));
vi.mock("@/components/auth/AuthStateSync", () => ({
  invalidateAccountView: () =>
    window.dispatchEvent(new Event("wyp:identity-invalidated")),
}));
beforeEach(() => {
  vi.mocked(listCreatorVideos).mockReset();
  vi.mocked(api.saveCreatorScenario)
    .mockReset()
    .mockImplementation(async (_id, input) => {
      const s = creatorSnapshot();
      s.draft.content = input.content;
      s.revision = 2;
      s.draft.revision = 2;
      return { scenario: s, replayed: false, publishedVersion: null };
    });
  vi.mocked(api.getCreatorScenario).mockReset();
});
function openSection(name: string) {
  const tab = screen.getByRole("tab", { name: new RegExp("^" + name) });
  fireEvent.click(tab);
  expect(tab).toHaveAttribute("aria-selected", "true");
}

it("preserves invalid input across sections and takes a save issue back to the field", () => {
  render(<ScenarioEditor initial={creatorSnapshot(false)} viewerId="owner" />);
  expect(screen.getAllByRole("tab")).toHaveLength(5);
  expect(screen.getByRole("tab", { name: /Details.*3 issues/ })).toBeVisible();
  openSection("Timing");
  fireEvent.change(screen.getByLabelText("Decision pause"), {
    target: { value: "1:bad" },
  });
  openSection("Details");
  fireEvent.change(screen.getByLabelText("Scenario title"), {
    target: { value: "Cross tab" },
  });
  expect(
    screen.getByText("Cross tab", { selector: "article *" }),
  ).toBeVisible();
  fireEvent.click(screen.getByRole("link", { name: /Decision pause/ }));
  expect(screen.getByLabelText("Decision pause")).toHaveFocus();
  expect(screen.getByLabelText("Decision pause")).toHaveValue("1:bad");
  expect(
    screen.getByRole("button", { name: "Review saved scenario" }),
  ).toBeDisabled();
  openSection("Details");
  expect(screen.getByLabelText("Scenario title")).toHaveValue("Cross tab");
});

describe("complete explicit-save creator editor", () => {
  it("explains the known-fact review requirement while keeping other lists optional", () => {
    render(
      <ScenarioEditor
        capabilities={{ sourceMode: "youtube-and-upload" }}
        initial={creatorSnapshot()}
        viewerId="owner"
      />,
    );
    openSection("Decision");
    expect(screen.getByLabelText("Known facts")).toHaveAccessibleDescription(
      expect.stringContaining(
        "Add at least one player-visible fact before review or publication",
      ),
    );
    expect(screen.getByLabelText("Known facts")).toHaveAccessibleDescription(
      expect.stringContaining("You can save an incomplete draft without one"),
    );
    expect(
      screen.getByLabelText("Unknown information"),
    ).toHaveAccessibleDescription(
      expect.stringContaining(
        "Leave empty when there are no additional entries",
      ),
    );
    openSection("Result");
    for (const label of [
      "Analysis limitations",
      "Choice 1 risks",
      "Choice 1: defensible when",
    ])
      expect(screen.getByLabelText(label)).toHaveAccessibleDescription(
        expect.stringContaining(
          "Leave empty when there are no additional entries",
        ),
      );
  });
  it("saves incomplete work explicitly, without requiring publication fields", async () => {
    render(
      <ScenarioEditor
        capabilities={{ sourceMode: "youtube-and-upload" }}
        initial={creatorSnapshot(false)}
        viewerId="owner"
      />,
    );
    expect(api.saveCreatorScenario).not.toHaveBeenCalled();
    openSection("Details");
    fireEvent.change(screen.getByLabelText("Scenario title"), {
      target: { value: "Unfinished moment" },
    });
    expect(screen.getByText("Unsaved changes")).toBeInTheDocument();
    expect(
      screen.queryByRole("link", { name: /Review saved/ }),
    ).not.toBeInTheDocument();
    fireEvent.click(screen.getAllByRole("button", { name: "Save draft" })[0]);
    await waitFor(() =>
      expect(api.saveCreatorScenario).toHaveBeenCalledTimes(1),
    );
    expect(
      vi.mocked(api.saveCreatorScenario).mock.calls[0][1].content.title,
    ).toBe("Unfinished moment");
    expect(screen.getByText(/Missing for review/)).toBeInTheDocument();
    expect(await screen.findByText("Draft saved.")).toHaveAttribute(
      "role",
      "status",
    );
    fireEvent.click(
      screen.getByRole("button", { name: "Dismiss notification" }),
    );
    expect(screen.queryByText("Draft saved.")).toBeNull();
    expect(screen.getByText("All changes saved.")).toBeVisible();
    await waitFor(() =>
      expect(
        screen.getByRole("link", { name: /Review saved/ }),
      ).toBeInTheDocument(),
    );
    expect(
      screen.queryByRole("button", { name: "Publish scenario" }),
    ).not.toBeInTheDocument();
  });
  it("shows accessible timestamp errors and blocks malformed input without losing text", () => {
    render(
      <ScenarioEditor
        capabilities={{ sourceMode: "youtube-and-upload" }}
        initial={creatorSnapshot()}
        viewerId="owner"
      />,
    );
    openSection("Timing");
    const input = screen.getByLabelText("Decision pause");
    fireEvent.change(input, { target: { value: "not a time" } });
    fireEvent.click(screen.getAllByRole("button", { name: "Save draft" })[0]);
    expect(api.saveCreatorScenario).not.toHaveBeenCalled();
    const focused = screen.getByLabelText("Decision pause");
    expect(focused).toHaveValue("not a time");
    expect(focused).toHaveAttribute("aria-invalid", "true");
    expect(focused).toHaveFocus();
    expect(focused.getAttribute("aria-describedby")).toContain(
      "creator-media-decisionSeconds-error",
    );
  });
  it("guards unsaved navigation and unload, and permits leaving after confirmation", () => {
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
    render(
      <ScenarioEditor
        capabilities={{ sourceMode: "youtube-and-upload" }}
        initial={creatorSnapshot()}
        viewerId="owner"
      />,
    );
    openSection("Details");
    fireEvent.change(screen.getByLabelText("Scenario title"), {
      target: { value: "Edited" },
    });
    const event = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
    const link = screen.getByRole("link", { name: "← Creator Studio" });
    expect(fireEvent.click(link)).toBe(false);
    expect(confirm).toHaveBeenCalledWith(
      expect.stringContaining("unsaved changes"),
    );
  });
  it("renders text safely and hides all private fields after sign-out", () => {
    const s = creatorSnapshot();
    s.draft.content.title = "<img src=x onerror=alert(1)>";
    const { container } = render(
      <ScenarioEditor
        capabilities={{ sourceMode: "youtube-and-upload" }}
        initial={s}
        viewerId="owner"
      />,
    );
    expect(container.querySelector("img")).toBeNull();
    openSection("Details");
    expect(screen.getByLabelText("Scenario title")).toHaveValue(
      s.draft.content.title,
    );
    act(() => window.dispatchEvent(new Event("wyp:identity-invalidated")));
    expect(screen.queryByLabelText("Scenario title")).not.toBeInTheDocument();
    expect(
      screen.getByRole("heading", {
        name: "Your creator session has changed.",
      }),
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Sign in" })).toHaveAttribute(
      "href",
      "/sign-in?returnTo=" + encodeURIComponent(`/creator/scenarios/${s.id}`),
    );
  });
  it("labels list-item validation at the actual list field", () => {
    const s = creatorSnapshot();
    s.draft.content.knownFacts = ["x".repeat(301)];
    render(
      <ScenarioEditor
        capabilities={{ sourceMode: "youtube-and-upload" }}
        initial={s}
        viewerId="owner"
      />,
    );
    fireEvent.click(screen.getAllByRole("button", { name: "Save draft" })[0]);
    const field = screen.getByLabelText("Known facts");
    expect(field).toHaveAttribute("aria-invalid", "true");
    expect(field).toHaveFocus();
    expect(api.saveCreatorScenario).not.toHaveBeenCalled();
  });
});
describe("stable choice identities", () => {
  function Fields() {
    const [content, setContent] = useState(validContent());
    return (
      <>
        <DecisionFields content={content} onChange={setContent} issues={[]} />
        <AnalysisFields content={content} onChange={setContent} issues={[]} />
        <output aria-label="choice identities">
          {JSON.stringify(content.options.map((o) => o.id))}
        </output>
      </>
    );
  }
  it("retains IDs across reorder and label edits, and clears a removed observed choice", () => {
    render(<Fields />);
    const original = validContent().options.map((o) => o.id);
    fireEvent.click(screen.getByRole("button", { name: "Move choice 1 down" }));
    expect(
      JSON.parse(screen.getByLabelText("choice identities").textContent!),
    ).toEqual([original[1], original[0], original[2]]);
    expect(screen.getByLabelText("Observed pro choice")).toHaveValue(
      original[0],
    );
    fireEvent.change(screen.getByLabelText("Choice 2 label"), {
      target: { value: "Renamed" },
    });
    expect(screen.getByLabelText("Observed pro choice")).toHaveValue(
      original[0],
    );
    fireEvent.click(screen.getByRole("button", { name: "Remove choice 2" }));
    expect(screen.getByLabelText("Observed pro choice")).toHaveValue("");
    expect(
      JSON.parse(screen.getByLabelText("choice identities").textContent!),
    ).toEqual([original[1], original[2]]);
  });
  it("adds independent UUID choices, stops at five and preserves every assessment editor", () => {
    render(<Fields />);
    fireEvent.click(screen.getByRole("button", { name: "Add choice" }));
    fireEvent.click(screen.getByRole("button", { name: "Add choice" }));
    expect(screen.getByRole("button", { name: "Add choice" })).toBeDisabled();
    const ids = JSON.parse(
      screen.getByLabelText("choice identities").textContent!,
    );
    expect(ids).toHaveLength(5);
    expect(new Set(ids).size).toBe(5);
    expect(ids[4]).toMatch(/^[a-f0-9-]{36}$/);
    expect(
      within(screen.getByRole("region", { name: "Choice 5" })).getByLabelText(
        "Choice 5 assessment",
      ),
    ).toBeInTheDocument();
  });
});

function mediaFieldValues() {
  const read = (name: string) =>
    (screen.getByLabelText(name) as HTMLInputElement).value;
  openSection("Timing");
  const timestamps = [
    "Setup starts",
    "Decision pause",
    "Continuation ends",
  ].map(read);
  openSection("Decision");
  const setup = [read("Setup description"), read("Decision Point description")];
  openSection("Result");
  const values = [...timestamps, ...setup, read("Continuation description")];
  openSection("Source");
  return values;
}
function savedUploadedScenario() {
  const initial = creatorSnapshot();
  if (initial.draft.content.source.kind === "uploaded")
    throw new Error("Expected the original YouTube fixture");
  const { url: _url, ...attribution } = initial.draft.content.source;
  initial.draft.content.source = {
    ...createUploadedSource(VIDEO_ID),
    ...attribution,
    kind: "uploaded",
    assetId: VIDEO_ID,
  };
  return initial;
}

it("cancels source replacement in-page without changing any saved marks or descriptions", () => {
  const initial = creatorSnapshot(),
    nativeConfirm = vi.spyOn(window, "confirm");
  render(
    <ScenarioEditor
      capabilities={{ sourceMode: "youtube-and-upload" }}
      initial={initial}
      viewerId="owner"
    />,
  );
  const originalMedia = mediaFieldValues();
  const original = screen.getByLabelText("YouTube URL") as HTMLInputElement,
    originalUrl = original.value;
  fireEvent.change(original, {
    target: { value: "https://youtu.be/abcdefghijk" },
  });
  const dialog = screen.getByRole("dialog", {
    name: "Change the source recording?",
  });
  expect(
    screen.getByRole("button", { name: "Cancel source change" }),
  ).toHaveFocus();
  expect(original).toHaveValue(originalUrl);
  expect(nativeConfirm).not.toHaveBeenCalled();
  fireEvent.keyDown(dialog, { key: "Escape" });
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  expect(original).toHaveFocus();
  expect(original).toHaveValue(originalUrl);
  expect(mediaFieldValues()).toEqual(originalMedia);
  expect(screen.getByText("All changes saved.")).toBeInTheDocument();
  expect(api.saveCreatorScenario).not.toHaveBeenCalled();
});

it("confirms a source change, clears only timing and media descriptions, and keeps latest authored text", () => {
  const initial = creatorSnapshot();
  render(
    <ScenarioEditor
      capabilities={{ sourceMode: "youtube-and-upload" }}
      initial={initial}
      viewerId="owner"
    />,
  );
  fireEvent.change(screen.getByLabelText("Player in the recording"), {
    target: { value: "Updated player credit" },
  });
  openSection("Decision");
  fireEvent.change(screen.getByLabelText("Decision question"), {
    target: { value: "Updated question while deciding" },
  });
  openSection("Source");
  fireEvent.change(screen.getByLabelText("YouTube URL"), {
    target: { value: "https://youtu.be/abcdefghijk" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Change source" }));
  expect(screen.getByLabelText("Setup starts")).toHaveFocus();
  openSection("Source");
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  expect(screen.getByLabelText("YouTube URL")).toHaveValue(
    "https://youtu.be/abcdefghijk",
  );
  expect(mediaFieldValues()).toEqual(Array(6).fill(""));
  expect(screen.getByLabelText("Player in the recording")).toHaveValue(
    "Updated player credit",
  );
  openSection("Decision");
  expect(screen.getByLabelText("Decision question")).toHaveValue(
    "Updated question while deciding",
  );
  openSection("Result");
  expect(screen.getByLabelText("Choice 1 explanation")).toHaveValue(
    initial.draft.content.options[0].explanation,
  );
  expect(screen.getByText("Unsaved changes")).toBeInTheDocument();
  expect(api.saveCreatorScenario).not.toHaveBeenCalled();
});

it("keeps the saved recording and timings when editing credit without a recording picker", async () => {
  const initial = savedUploadedScenario();
  render(
    <ScenarioEditor
      capabilities={{ sourceMode: "youtube-and-upload" }}
      initial={initial}
      viewerId="owner"
    />,
  );
  expect(screen.queryByLabelText("Video source")).not.toBeInTheDocument();
  expect(screen.queryByLabelText("Uploaded recording")).not.toBeInTheDocument();
  expect(
    screen.queryByRole("link", { name: /manage videos/i }),
  ).not.toBeInTheDocument();
  expect(listCreatorVideos).not.toHaveBeenCalled();
  fireEvent.change(
    screen.getByLabelText("Original source credit URL (optional)"),
    {
      target: { value: "https://example.com/credit" },
    },
  );
  fireEvent.click(screen.getAllByRole("button", { name: "Save draft" })[0]);
  await screen.findByRole("link", { name: /Review saved/ });
  const saved = vi.mocked(api.saveCreatorScenario).mock.calls[0][1].content;
  expect(saved.source).toEqual({
    ...initial.draft.content.source,
    creditUrl: "https://example.com/credit",
  });
  expect(saved.media).toEqual(initial.draft.content.media);
});

it("clears uploaded recording marks only after confirming a switch to YouTube", () => {
  render(
    <ScenarioEditor
      capabilities={{ sourceMode: "youtube-and-upload" }}
      initial={savedUploadedScenario()}
      viewerId="owner"
    />,
  );
  const originalMedia = mediaFieldValues();
  const replace = screen.getByRole("button", {
    name: "Replace with YouTube link",
  });
  fireEvent.click(replace);
  fireEvent.click(screen.getByRole("button", { name: "Cancel source change" }));
  expect(replace).toHaveFocus();
  expect(mediaFieldValues()).toEqual(originalMedia);
  fireEvent.click(
    screen.getByRole("button", { name: "Replace with YouTube link" }),
  );
  fireEvent.click(screen.getByRole("button", { name: "Change source" }));
  expect(screen.getByLabelText("YouTube URL")).toHaveValue("");
  expect(mediaFieldValues()).toEqual(Array(6).fill(""));
  expect(screen.getByLabelText("YouTube URL")).toHaveValue("");
});

it("warns before detaching an upload even when no frames have been marked", () => {
  const initial = savedUploadedScenario();
  initial.draft.content.media = creatorSnapshot(false).draft.content.media;
  render(
    <ScenarioEditor
      initial={initial}
      viewerId="owner"
      capabilities={{ sourceMode: "youtube-and-upload" }}
    />,
  );
  fireEvent.click(
    screen.getByRole("button", { name: "Replace with YouTube link" }),
  );
  expect(screen.getByRole("dialog")).toHaveAccessibleDescription(
    expect.stringContaining("you can’t select this upload again"),
  );
});

it("preserves an unsupported uploaded draft without loading media and restores focus after cancelling its explicit replacement", async () => {
  const initial = savedUploadedScenario();
  render(
    <ScenarioEditor
      initial={initial}
      viewerId="owner"
      capabilities={{ sourceMode: "youtube-only" }}
    />,
  );
  openSection("Details");
  expect(screen.getByLabelText("Scenario title")).toHaveValue(
    initial.draft.content.title,
  );
  openSection("Source");
  expect(listCreatorVideos).not.toHaveBeenCalled();
  expect(screen.queryByLabelText("Uploaded recording")).not.toBeInTheDocument();
  expect(
    screen.getByText(/Your timestamps and text are preserved/),
  ).toBeVisible();
  fireEvent.click(
    screen.getByRole("button", { name: "Replace with YouTube link" }),
  );
  expect(
    screen.getByRole("dialog", { name: "Change the source recording?" }),
  ).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Cancel source change" }));
  expect(
    screen.getByRole("button", { name: "Replace with YouTube link" }),
  ).toHaveFocus();
  expect(api.saveCreatorScenario).not.toHaveBeenCalled();
  openSection("Details");
  expect(screen.getByLabelText("Scenario title")).toHaveValue(
    initial.draft.content.title,
  );
});

it("keeps writing available and restores the live preview when the missing timestamps are supplied", () => {
  const initial = creatorSnapshot();
  initial.draft.content.media.decisionSeconds = null;
  render(<ScenarioEditor initial={initial} viewerId="owner" />);
  openSection("Decision");
  expect(
    screen.getByText(/Set Setup start and Decision Point in Timing/),
  ).toBeVisible();
  fireEvent.change(screen.getByLabelText("Decision question"), {
    target: { value: "Push or wait?" },
  });
  openSection("Result");
  expect(screen.getByLabelText("Recorded outcome")).toBeEnabled();
  expect(screen.queryByLabelText("Sample Locked Choice")).toBeNull();
  openSection("Timing");
  fireEvent.change(screen.getByLabelText("Decision pause"), {
    target: { value: String(validContent().media.decisionSeconds) },
  });
  openSection("Decision");
  expect(screen.getByRole("button", { name: /Replay setup/i })).toBeEnabled();
  expect(screen.getByLabelText("Decision question")).toHaveValue(
    "Push or wait?",
  );
  openSection("Result");
  expect(screen.getByLabelText("Sample Locked Choice")).toBeVisible();
});

it("keeps a missing source editable and explains why Set and Jump are unavailable", () => {
  render(<ScenarioEditor initial={creatorSnapshot(false)} viewerId="owner" />);
  expect(screen.getByLabelText("YouTube URL")).toBeEnabled();
  openSection("Timing");
  expect(
    screen.getByText(/Add a recording in Source to use Set and Jump/),
  ).toBeVisible();
  expect(screen.getByLabelText("Setup starts")).toBeEnabled();
});

it.each([true, false])(
  "compares changed fields before explicitly choosing whether to keep local edits (%s)",
  async (keep) => {
    const latest = creatorSnapshot();
    latest.revision = latest.draft.revision = 2;
    latest.draft.content.title = "Server title";
    latest.draft.content.options[0].label = "Server choice";
    vi.mocked(api.saveCreatorScenario).mockRejectedValueOnce(
      new ApiClientError("SCENARIO_CONFLICT", "Changed", 409),
    );
    vi.mocked(api.getCreatorScenario).mockResolvedValueOnce(latest);
    render(<ScenarioEditor initial={creatorSnapshot()} viewerId="owner" />);
    openSection("Details");
    fireEvent.change(screen.getByLabelText("Scenario title"), {
      target: { value: "My title" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save draft" }));
    fireEvent.click(
      await screen.findByRole("button", { name: "Compare with latest" }),
    );
    const diff = within(
      await screen.findByRole("region", { name: "Draft differences" }),
    );
    expect(diff.getByText("Server title")).toBeVisible();
    expect(diff.getByText("My title")).toBeVisible();
    expect(diff.getByText("Choice 1 label")).toBeVisible();
    expect(diff.getByText("Server choice")).toBeVisible();
    expect(screen.getByLabelText("Scenario title")).toHaveValue("My title");
    expect(screen.getByRole("button", { name: "Save draft" })).toBeDisabled();
    expect(
      screen.getByRole("button", { name: "Review saved scenario" }),
    ).toBeDisabled();
    fireEvent.click(
      diff.getByRole("button", {
        name: keep ? "Keep my edits" : "Replace my edits with this saved draft",
      }),
    );
    openSection("Details");
    expect(screen.getByLabelText("Scenario title")).toHaveValue(
      keep ? "My title" : "Server title",
    );
    if (keep) {
      await act(async () => {
        fireEvent.click(screen.getByRole("button", { name: "Save draft" }));
      });
      expect(
        vi.mocked(api.saveCreatorScenario).mock.calls[1][1].expectedRevision,
      ).toEqual(2);
    } else
      expect(
        screen.getByRole("link", { name: "Review saved scenario" }),
      ).toBeVisible();
  },
);

it("leaves existing score and round untouched until the score changes, retaining malformed round text", () => {
  const initial = creatorSnapshot();
  initial.draft.content.source.score = "4:6";
  initial.draft.content.source.round = 17;
  render(<ScenarioEditor initial={initial} viewerId="owner" />);
  expect(screen.getByLabelText("Current Score")).toHaveValue("4:6");
  expect(screen.getByLabelText("Round number")).toHaveValue("17");
  fireEvent.change(screen.getByLabelText("Round number"), {
    target: { value: "??" },
  });
  openSection("Result");
  openSection("Source");
  expect(screen.getByLabelText("Round number")).toHaveValue("??");
  fireEvent.click(screen.getByRole("button", { name: "Save draft" }));
  expect(api.saveCreatorScenario).not.toHaveBeenCalled();
  expect(screen.getByLabelText("Round number")).toHaveFocus();
  fireEvent.change(screen.getByLabelText("Current Score"), {
    target: { value: "8-6" },
  });
  expect(screen.getByLabelText("Round number")).toHaveValue("15");
});

it("opens an incomplete review's field link in the right section", () => {
  window.history.replaceState(null, "", "#creator-media-revealAlt");
  try {
    render(
      <ScenarioEditor initial={creatorSnapshot(false)} viewerId="owner" />,
    );
    expect(screen.getByLabelText("Continuation description")).toHaveFocus();
    expect(screen.getByRole("tab", { name: /Result/ })).toHaveAttribute(
      "aria-selected",
      "true",
    );
  } finally {
    window.history.replaceState(null, "", "#");
  }
});
