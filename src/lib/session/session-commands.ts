import type {
  AdvanceSessionRequest,
  AnswerSessionRequest,
  EndSessionRequest,
  SessionSnapshot,
} from "@/contracts/session";
import { validateSessionContinuity } from "@/lib/client/session-api";

export type PendingCommand =
  | { kind: "answer"; itemId: string; input: AnswerSessionRequest }
  | { kind: "advance"; input: AdvanceSessionRequest }
  | { kind: "end"; input: EndSessionRequest };

function commandOutcome(snapshot: SessionSnapshot, command: PendingCommand) {
  if (command.kind === "answer") {
    const saved = snapshot.items.find(
      (item) => item.id === command.itemId,
    )?.answer;
    if (saved && saved.result.selectedOptionId !== command.input.optionId)
      return "different-choice";
    if (saved) return "confirmed";
  }
  if (snapshot.status !== "in_progress") return "confirmed";
  if (
    command.kind === "advance" &&
    snapshot.items.some(
      (item) =>
        item.id === command.input.fromItemId &&
        item.position < snapshot.currentIndex!,
    )
  )
    return "confirmed";
  return "pending";
}

export class SessionCommands {
  private pendingCommand: PendingCommand | null = null;

  constructor(private acceptedSnapshot: SessionSnapshot) {}

  get snapshot() {
    return this.acceptedSnapshot;
  }

  get pending() {
    return this.pendingCommand;
  }

  start(command: PendingCommand) {
    this.pendingCommand = command;
  }

  clearPending() {
    this.pendingCommand = null;
  }

  accept(snapshot: SessionSnapshot, conflict = false) {
    validateSessionContinuity(snapshot, this.snapshot);
    const outcome = this.pending
      ? commandOutcome(snapshot, this.pending)
      : "confirmed";
    const endRevisionChanged =
      this.pending?.kind === "end" &&
      snapshot.revision !== this.pending.input.expectedRevision;
    const competingAnswerItemId =
      outcome === "different-choice" && this.pending?.kind === "answer"
        ? this.pending.itemId
        : null;
    const reconfirmEnd =
      this.pending?.kind === "end" &&
      outcome === "pending" &&
      (conflict || endRevisionChanged) &&
      snapshot.items.some((item) => !item.answer);
    this.acceptedSnapshot = snapshot;
    if (outcome !== "pending" || conflict || endRevisionChanged)
      this.clearPending();
    return { reconfirmEnd, competingAnswerItemId };
  }
}
