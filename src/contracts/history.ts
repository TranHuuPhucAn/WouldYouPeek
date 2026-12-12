export type HistoryScenario = {
  scenarioId: string;
  sessionId: string;
  title: string;
  topic: string;
  context: string;
  players: string;
  accessedAt: string;
  completed: boolean;
  active: import("./library").ReplayConfirmation | null;
  replayAvailable: boolean;
};
export type ScenarioHistory = {
  runs: import("./session").SessionSummary[];
  hasSessions: boolean;
  scenarios: HistoryScenario[];
};
