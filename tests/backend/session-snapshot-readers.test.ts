import { describe, expect, it } from "vitest";
import {
  parseSessionSnapshot,
  parseSessionSummary,
} from "@/lib/client/session-api";
import {
  toSessionSnapshot,
  toSessionSummary,
} from "@/server/training/projections";
import playlist from "../../supabase/fixtures/curated-playlist.json";
import { reviewSnapshot, snapshot } from "./helpers/session";

function completed() {
  const saved = reviewSnapshot(2);
  saved.phase = saved.status = "completed";
  saved.currentIndex = null;
  saved.completedAt = saved.updatedAt;
  saved.revision = 6;
  return saved;
}
function demo(size: number) {
  const saved = snapshot();
  const item = saved.items[0];
  saved.items = Array.from({ length: size }, (_, position) => ({
    ...item,
    position,
    id: `33333333-3333-4333-8333-${String(position).padStart(12, "0")}`,
    challenge: { ...item.challenge, id: `demo-scenario-${position}` },
  }));
  return saved;
}

function singleScenario() {
  const base = snapshot();
  const [item] = base.items;
  return {
    ...base,
    title: "x".repeat(300),
    target: { kind: "scenario", scenarioId: item.challenge.id },
    items: [item],
  };
}

function singleScenarioSummary() {
  const {
    id,
    target,
    title,
    status,
    createdAt,
    updatedAt,
    completedAt,
    endedAt,
  } = singleScenario();
  return {
    id,
    target,
    title,
    status,
    createdAt,
    updatedAt,
    completedAt,
    endedAt,
    answeredCount: 0,
    totalCount: 1,
  };
}

it("normalizes stored playlist target IDs and preserves browser target IDs", () => {
  const saved = {
    ...snapshot(),
    target: { kind: "playlist", playlistId: playlist.id.toUpperCase() },
    playlist: {
      publicationVersion: playlist.publicationVersion,
      credit: playlist.credit,
      players: [
        { id: "11111111-1111-4111-8111-111111111111", displayName: "TenZ" },
      ],
    },
  };
  const history = {
    ...saved,
    answeredCount: 0,
    totalCount: saved.items.length,
  };
  const storedTarget = { kind: "playlist", playlistId: playlist.id };
  expect(toSessionSnapshot(saved).target).toEqual(storedTarget);
  expect(toSessionSummary(history).target).toEqual(storedTarget);
  expect(parseSessionSnapshot(saved).target).toEqual(saved.target);
  expect(parseSessionSummary(history).target).toEqual(saved.target);
});

describe.each([
  {
    name: "server projection",
    read: toSessionSnapshot,
    summary: toSessionSummary,
    error: "STORAGE_UNAVAILABLE",
  },
  {
    name: "browser parser",
    read: parseSessionSnapshot,
    summary: parseSessionSummary,
    error: "INVALID_RESPONSE",
  },
])("$name", ({ read, summary, error }) => {
  describe.each([
    { name: "snapshot", parse: read, baseline: singleScenario },
    { name: "summary", parse: summary, baseline: singleScenarioSummary },
  ])("$name", ({ parse, baseline }) => {
    it.each([
      ["a 301-character title", { title: "x".repeat(301) }],
      [
        "playlist details",
        {
          playlist: {
            publicationVersion: playlist.publicationVersion,
            credit: playlist.credit,
            players: [
              {
                id: "11111111-1111-4111-8111-111111111111",
                displayName: "TenZ",
              },
            ],
          },
        },
      ],
    ] as const)("rejects %s on a single-scenario session", (_, change) => {
      const input = baseline();
      expect(parse(input)).toEqual(input);
      expect(() => parse({ ...input, ...change })).toThrow(
        expect.objectContaining({ code: error }),
      );
    });
  });
  it("rejects a completed session with two decisions sharing one answer ID", () => {
    const saved = completed();
    expect(read(saved)).toEqual(saved);
    saved.items[1].answer!.id = saved.items[0].answer!.id;
    expect(() => read(saved)).toThrow(expect.objectContaining({ code: error }));
  });
  it("preserves a unique uppercase saved answer ID and rejects its lowercase duplicate", () => {
    const saved = completed();
    const uppercaseId = "ABCDEF12-3456-4789-ABCD-0123456789AB";
    saved.items[0].answer!.id = uppercaseId;
    expect(read(saved).items[0].answer?.id).toBe(uppercaseId);
    saved.items[1].answer!.id = uppercaseId.toLowerCase();
    expect(() => read(saved)).toThrow(expect.objectContaining({ code: error }));
  });
  it("rejects answers saved in reverse chronological order", () => {
    const saved = completed();
    expect(read(saved)).toEqual(saved);
    saved.items[1].answer!.answeredAt = saved.createdAt;
    expect(() => read(saved)).toThrow(expect.objectContaining({ code: error }));
  });
  it("rejects saved answers reversed by one microsecond and accepts ties", () => {
    const saved = completed();
    saved.items[0].answer!.answeredAt = "2026-01-01T00:00:59.123457Z";
    saved.items[1].answer!.answeredAt = "2026-01-01T01:00:59.123457+01:00";
    expect(read(saved)).toEqual(saved);
    saved.items[1].answer!.answeredAt = "2026-01-01T00:00:59.123456Z";
    expect(() => read(saved)).toThrow(expect.objectContaining({ code: error }));
  });
  it("requires endedAt to match updatedAt to the microsecond", () => {
    const saved = reviewSnapshot();
    saved.status = saved.phase = "ended";
    saved.currentIndex = null;
    saved.revision = 2;
    saved.updatedAt = "2026-01-01T00:01:00.123457Z";
    saved.endedAt = "2026-01-01T01:01:00.123457+01:00";
    const history = {
      ...saved,
      answeredCount: 1,
      totalCount: saved.items.length,
    };
    expect(read(saved)).toEqual(saved);
    expect(summary(history).endedAt).toBe(saved.endedAt);
    const endedAt = "2026-01-01T00:01:00.123456Z";
    expect(() => read({ ...saved, endedAt })).toThrow(
      expect.objectContaining({ code: error }),
    );
    expect(() => summary({ ...history, endedAt })).toThrow(
      expect.objectContaining({ code: error }),
    );
  });
  it("rejects a summary completed one microsecond after its last update", () => {
    const saved = completed();
    const history = {
      ...saved,
      updatedAt: "2026-01-01T00:01:00.123456Z",
      completedAt: "2026-01-01T00:01:00.123456Z",
      answeredCount: saved.items.length,
      totalCount: saved.items.length,
    };
    expect(summary(history).completedAt).toBe(history.completedAt);
    history.completedAt = "2026-01-01T00:01:00.123457Z";
    expect(() => summary(history)).toThrow(
      expect.objectContaining({ code: error }),
    );
  });
  it.each([2, 3])("accepts a partial ending at revision %i", (revision) => {
    const saved = reviewSnapshot();
    saved.status = saved.phase = "ended";
    saved.endedAt = saved.updatedAt;
    saved.currentIndex = null;
    saved.revision = revision;
    expect(read(saved)).toEqual(saved);
    // Keep the answer count and revision valid while introducing a gap.
    const gap = reviewSnapshot(1);
    gap.items[0].answer = null;
    expect(() => read({ ...saved, items: gap.items })).toThrow(
      expect.objectContaining({ code: error }),
    );
  });
  it("enforces scenario and player count limits on session summaries", () => {
    const saved = snapshot();
    const demo = { ...saved, answeredCount: 0, totalCount: 100 };
    const single = {
      ...demo,
      target: { kind: "scenario", scenarioId: saved.items[0].challenge.id },
      totalCount: 1,
    };
    const curated = {
      ...demo,
      target: { kind: "playlist", playlistId: playlist.id },
      playlist: {
        publicationVersion: playlist.publicationVersion,
        credit: playlist.credit,
        players: [
          { id: "11111111-1111-4111-8111-111111111111", displayName: "TenZ" },
          { id: "22222222-2222-4222-8222-222222222222", displayName: "Aspas" },
        ],
      },
      totalCount: 20,
    };
    for (const valid of [demo, single, curated, { ...curated, totalCount: 2 }])
      expect(summary(valid).totalCount).toBe(valid.totalCount);
    for (const invalid of [
      { ...demo, totalCount: 101 },
      { ...single, totalCount: 2 },
      { ...curated, totalCount: 21 },
      { ...curated, totalCount: 1 },
    ])
      expect(() => summary(invalid)).toThrow(
        expect.objectContaining({ code: error }),
      );
  });
  it("accepts 100 demo scenarios and rejects 101", () => {
    const full = demo(100);
    expect(read(full)).toEqual(full);
    expect(() => read(demo(101))).toThrow(
      expect.objectContaining({ code: error }),
    );
  });
});
