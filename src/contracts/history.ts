export type HistoryScenario = Pick<
  import("./library").LibraryScenarioPreview,
  "editorialOrigin" | "provenance"
> & {
  scenarioId: string;
  sessionId: string;
  title: string;
  topic: string;
  context: string;
  players: string;
  accessedAt: string;
  completed: boolean;
  reviewRevision?: number;
  active: import("./library").ReplayConfirmation | null;
  replayAvailable: boolean;
};
export type HistoryRun = import("./session").SessionSummary & {
  mapsAndAgents?: string[];
  replayAvailable: boolean;
  description: string;
  accessedAt: string;
};
export type ScenarioHistory = {
  runs: HistoryRun[];
  hasSessions: boolean;
  scenarios: HistoryScenario[];
};
