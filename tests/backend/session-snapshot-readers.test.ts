import { describe, expect, it } from "vitest";
import { parseSessionSnapshot } from "@/lib/client/session-api";
import { toSessionSnapshot } from "@/server/training/projections";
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

describe.each([
  {
    name: "server projection",
    read: toSessionSnapshot,
    error: "STORAGE_UNAVAILABLE",
  },
  {
    name: "browser parser",
    read: parseSessionSnapshot,
    error: "INVALID_RESPONSE",
  },
])("$name", ({ read, error }) => {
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
  it("accepts 100 demo scenarios and rejects 101", () => {
    const full = demo(100);
    expect(read(full)).toEqual(full);
    expect(() => read(demo(101))).toThrow(
      expect.objectContaining({ code: error }),
    );
  });
});
