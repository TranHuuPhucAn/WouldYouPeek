export type HistoryScenario = {
  scenarioId: string;
  sessionId: string;
  title: string;
  topic: string;
  context: string;
  players: string;
  accessedAt: string;
  completed: boolean;
  activeRevision: number | null;
};
export type ScenarioHistory = {
  runs: import("./session").SessionSummary[];
  hasSessions: boolean;
  scenarios: HistoryScenario[];
};
