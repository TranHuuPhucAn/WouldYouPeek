import type {
  CreatorSourceAttribution,
  ValidationIssue,
} from "@/contracts/creator";
import { SelectField } from "./EditorFields";

type Match = Pick<CreatorSourceAttribution, "matchType" | "side">;

export function MatchFields({
  source,
  onChange,
  issues,
}: {
  source: Match;
  onChange: (changes: Partial<Match>) => void;
  issues?: ValidationIssue[];
}) {
  return (
    <>
      <SelectField
        path="source.matchType"
        label="Match type"
        value={source.matchType ?? ""}
        onChange={(value) =>
          onChange({
            matchType:
              value === "ranked" || value === "tournament" ? value : null,
          })
        }
        issues={issues}
        choices={[
          { value: "", label: "Choose match type" },
          { value: "ranked", label: "Ranked" },
          { value: "tournament", label: "Tournament" },
        ]}
      />
      <SelectField
        path="source.side"
        label="Player’s side"
        value={source.side ?? ""}
        onChange={(value) =>
          onChange({
            side: value === "attack" || value === "defense" ? value : null,
          })
        }
        issues={issues}
        choices={[
          { value: "", label: "Choose side" },
          { value: "attack", label: "Attack" },
          { value: "defense", label: "Defense" },
        ]}
      />
    </>
  );
}
