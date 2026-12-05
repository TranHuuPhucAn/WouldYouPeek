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

function confirms(snapshot: SessionSnapshot, command: PendingCommand) {
  if (snapshot.status !== "in_progress") return true;
  switch (command.kind) {
    case "answer":
      return snapshot.items.some(
        (item) => item.id === command.itemId && item.answer,
      );
    case "advance":
      return snapshot.items.some(
        (item) =>
          item.id === command.input.fromItemId &&
          item.position < snapshot.currentIndex!,
      );
    case "end":
      return false;
  }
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
    const confirmed = !this.pending || confirms(snapshot, this.pending);
    const endRevisionChanged =
      this.pending?.kind === "end" &&
      snapshot.revision !== this.pending.input.expectedRevision;
    this.acceptedSnapshot = snapshot;
    if (confirmed || conflict || endRevisionChanged) this.clearPending();
    return confirmed;
  }
}
