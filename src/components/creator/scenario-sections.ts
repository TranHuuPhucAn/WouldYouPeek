import type { CreatorDraftContent } from "@/contracts/creator";
import { fieldId } from "./EditorFields";

export const sections = [
  "Source",
  "Timing",
  "Details",
  "Decision",
  "Result",
] as const;
export type Section = (typeof sections)[number];

const labels: Record<string, string> = {
  title: "Scenario title",
  topic: "Training topic",
  context: "Player-visible context",
  "analysis.author": "Analysis authorship",
  "source.player": "Player in the recording",
  "source.title": "Source video title",
  "source.uploader": "Channel / uploader",
  "source.map": "Map",
  "source.agent": "Agent",
  "source.matchType": "Match type",
  "source.side": "Player’s side",
  "source.score": "Current Score",
  "source.round": "Round number",
  "source.publishedDate": "Source date",
  "source.dateNote": "Source date note",
  "source.url": "YouTube URL",
  "source.creditUrl": "Original source credit URL",
  "source.assetId": "Uploaded recording",
  "media.startSeconds": "Setup starts",
  "media.decisionSeconds": "Decision pause",
  "media.endSeconds": "Continuation ends",
  "media.setupAlt": "Setup description",
  "media.decisionAlt": "Decision Point description",
  "media.revealAlt": "Continuation description",
  question: "Decision question",
  knownFacts: "Known facts",
  unknowns: "Unknown information",
  options: "Choices",
  "observedAction.optionId": "Observed pro choice",
  "observedAction.description": "What the pro actually did",
  outcomeText: "Recorded outcome",
  "analysis.rationale": "Reasoning and assumptions",
  "analysis.limitations": "Analysis limitations",
  takeaway: "Learning takeaway",
};

export function fieldLabel(path: string) {
  const key = path.replace(/\.\d+$/, "");
  const match = /^options\.(\d+)\.(.+)$/.exec(key);
  if (!match) return labels[key] ?? key;
  return `Choice ${Number(match[1]) + 1} ${match[2] === "acceptableWhen" ? "defensible when" : match[2]}`;
}

export function sectionFor(path: string): Section {
  if (path.startsWith("source.")) return "Source";
  if (/^media\.\w+Seconds$/.test(path)) return "Timing";
  if (["title", "topic", "context", "analysis.author"].includes(path))
    return "Details";
  if (
    [
      "media.setupAlt",
      "media.decisionAlt",
      "knownFacts",
      "unknowns",
      "question",
      "options",
    ].includes(path.split(/\.(?=\d+$)/)[0]) ||
    /^options\.\d+\.label$/.test(path)
  )
    return "Decision";
  return "Result";
}

function fieldPaths(content: CreatorDraftContent) {
  return [
    ...Object.keys(labels).filter((key) => key !== "options"),
    ...content.options.flatMap((_, i) =>
      ["label", "assessment", "explanation", "acceptableWhen", "risks"].map(
        (key) => `options.${i}.${key}`,
      ),
    ),
  ];
}

export function pathFromHash(content: CreatorDraftContent) {
  const hash = location.hash.slice(1);
  return ["options", ...fieldPaths(content)].find(
    (path) => fieldId(path) === hash,
  );
}

function displayValue(content: CreatorDraftContent, path: string) {
  if (path === "observedAction.optionId") {
    const i = content.options.findIndex(
      (choice) => choice.id === content.observedAction.optionId,
    );
    return i < 0 ? "" : `Choice ${i + 1} · ${content.options[i].label}`;
  }
  const value = path
    .split(".")
    .reduce<unknown>(
      (field, key) =>
        field && typeof field === "object" && Object.hasOwn(field, key)
          ? (field as Record<string, unknown>)[key]
          : undefined,
      content,
    );
  if (Array.isArray(value)) return value.join("\n");
  if (value === undefined || value === null) return "";
  if (path === "source.assetId") return "Uploaded recording · " + value;
  if (path.endsWith("Seconds")) return value + " seconds";
  return String(value);
}

export function draftDifferences(
  local: CreatorDraftContent,
  latest: CreatorDraftContent,
) {
  const paths = fieldPaths(
    local.options.length > latest.options.length ? local : latest,
  );
  return paths.flatMap((path) => {
    const mine = displayValue(local, path);
    const saved = displayValue(latest, path);
    return mine === saved ? [] : [{ label: fieldLabel(path), mine, saved }];
  });
}
