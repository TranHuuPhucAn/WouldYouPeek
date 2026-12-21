"use client";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import Link from "next/link";
import type {
  CreatorScenarioSnapshot,
  ValidationIssue,
} from "@/contracts/creator";
import type { DeploymentCapabilities } from "@/contracts/deployment";
import {
  normalizeDraftContent,
  validateDraftContent,
  reviewRequirements,
  parseYouTubeSource,
  createEmptyDraft,
} from "@/lib/creator/content";
import type { PreviewRecording } from "./WritingWorkspace";
import { getTimingSummary } from "@/lib/creator/timestamps";
import type { TimingState } from "@/lib/creator/timing-state";
import { useScenarioEditor } from "@/hooks/use-scenario-editor";
import { ConfirmationDialog } from "../ConfirmationDialog";
import { SaveToolbar } from "./SaveToolbar";
import { roundNumber } from "./SourceAndRound";
import { SourceFields } from "./SourceFields";
import { SourceRecording, VideoTimingEditor } from "./VideoTimingEditor";
import { BasicInformation } from "./BasicInformation";
import { SetupAndDecision } from "./SetupAndDecision";
import { ContinuationAndResult } from "./ContinuationAndResult";
import { CreatorStatus } from "./CreatorStatus";
import { fieldId } from "./EditorFields";
import {
  draftDifferences,
  fieldLabel,
  pathFromHash,
  sectionFor,
  sections,
  type Section,
} from "./scenario-sections";
import creation from "./creation.module.css";
import styles from "./ScenarioEditor.module.css";
import { Recovery } from "@/components/Recovery";
import { safeReturnTo } from "@/lib/auth/return-to";

export function ScenarioEditor({
  initial,
  viewerId,
  capabilities = { sourceMode: "youtube-only" },
}: {
  initial: CreatorScenarioSnapshot;
  viewerId: string;
  capabilities?: DeploymentCapabilities;
}) {
  const editor = useScenarioEditor(initial, viewerId);
  if (editor.state.invalid)
    return (
      <Recovery
        inline
        title="Your creator session has changed."
        description="Sign in again to return to your saved draft."
      >
        <Link
          href={`/sign-in?returnTo=${encodeURIComponent(safeReturnTo("/creator/scenarios/" + initial.id))}`}
          className="primary-action"
        >
          Sign in
        </Link>
      </Recovery>
    );
  return (
    <Draft
      key={editor.state.resetKey}
      editor={editor}
      capabilities={capabilities}
    />
  );
}

function Draft({
  editor,
  capabilities,
}: {
  editor: ReturnType<typeof useScenarioEditor>;
  capabilities: DeploymentCapabilities;
}) {
  const { state, update } = editor;
  const { snapshot, content } = state;
  const { media, source, analysis } = content;
  const [section, setSection] = useState<Section>("Source");
  const [target, setTarget] = useState<{ path: string; request: number }>();
  const [selected, onSelect] = useState<string | null>(null);
  const [roundText, setRoundText] = useState(String(source.round ?? ""));
  const [times, setTimes] = useState<TimingState>();
  const [timeIssues, setTimeIssues] = useState<ValidationIssue[]>([]);
  const [pendingSource, setPendingSource] = useState<string | null>(null);
  const [showReview, setShowReview] = useState(false);
  const error = useRef<HTMLDivElement>(null);
  const normalized = normalizeDraftContent(content);
  const structural = [...validateDraftContent(normalized), ...timeIssues];
  if (roundText && !/^\d+$/.test(roundText))
    structural.push({
      path: "source.round",
      code: "INVALID_FIELD",
      message: "Enter a round number from 1 to 100.",
    });
  const readiness = reviewRequirements(normalized);
  const issues = [...structural, ...readiness].filter(
    (issue, i, list) =>
      list.findIndex((item) => fieldId(item.path) === fieldId(issue.path)) ===
      i,
  );
  const dirty = editor.dirty || !!structural.length;
  const uploaded = source.kind === "uploaded";
  const unavailable = uploaded && capabilities.sourceMode === "youtube-only";
  const videoId = uploaded
    ? ""
    : (parseYouTubeSource(source.url)?.videoId ?? "");
  function focusField(path: string) {
    setSection(sectionFor(path));
    setTarget((previous) => ({ path, request: (previous?.request ?? 0) + 1 }));
    setShowReview(true);
  }
  useLayoutEffect(() => {
    if (!target) return;
    const field = document.getElementById(fieldId(target.path));
    field?.focus({ preventScroll: true });
    field?.scrollIntoView?.({ block: "center" });
  }, [target]);
  useEffect(() => {
    if (state.resetKey) return;
    const path = pathFromHash(snapshot.draft.content);
    if (path) focusField(path);
  }, []);
  useEffect(() => {
    if (state.error && !document.activeElement?.matches("input,textarea"))
      error.current?.focus();
  }, [state.error]);

  function applySource(url: string) {
    const { kind, ...fields } = source;
    let credit;
    if ("assetId" in fields) {
      const { assetId, creditUrl, ...attribution } = fields;
      credit = attribution;
    } else credit = fields;
    update({
      ...content,
      source: { ...credit, url },
      media: createEmptyDraft().media,
    });
    setPendingSource(null);
    setTimes(undefined);
    setTimeIssues([]);
  }
  function replaceSource(url: string) {
    if (
      (uploaded && source.assetId) ||
      Object.values(media).some((value) => value !== null && value !== "") ||
      timeIssues.length
    ) {
      setPendingSource(url);
      return false;
    }
    applySource(url);
    return true;
  }
  function links(list: ValidationIssue[]) {
    return (
      <ul>
        {list.map(({ path, message }) => (
          <li key={path}>
            <a
              href={"#" + fieldId(path)}
              onClick={(event) => {
                event.preventDefault();
                focusField(path);
              }}
            >
              {fieldLabel(path)} · {message}
            </a>
          </li>
        ))}
      </ul>
    );
  }
  const missing = issues.filter((issue) => readiness.includes(issue));
  const recording: PreviewRecording | null = uploaded
    ? !unavailable && source.assetId
      ? { kind: "uploaded-video", assetId: source.assetId }
      : null
    : videoId
      ? { kind: "youtube", videoId }
      : null;
  const { setup, continuation } = getTimingSummary(media);
  const previewIssue = !recording
    ? "Add a supported recording in Source to preview this section."
    : setup === null ||
        setup < 2 ||
        setup > 120 ||
        timeIssues.some((issue) => issue.path !== "media.endSeconds")
      ? "Set Setup start and Decision Point in Timing, 2–120 seconds apart."
      : section === "Result" &&
          (continuation === null ||
            continuation < 1 ||
            continuation > 120 ||
            timeIssues.length)
        ? "Set Continuation end in Timing, 1–120 seconds after the Decision Point."
        : section === "Result" && !content.options.length
          ? "Add a choice in Decision to preview Results."
          : undefined;
  const writing = {
    content,
    onChange: update,
    recording,
    previewIssue,
    selected,
    onSelect,
    savedIssues: showReview ? issues : structural,
  };
  const differences = state.latest
    ? draftDifferences(content, state.latest.draft.content)
    : [];
  return (
    <div className={styles.editor}>
      <header className={creation.header}>
        <Link className={creation.back} prefetch={false} href="/creator">
          ← Creator Studio
        </Link>
        <div className={creation.heading}>
          <h1>{snapshot.draft.content.title || "Untitled scenario"}</h1>
          <CreatorStatus
            publication={snapshot.publication}
            canReview={snapshot.readiness.canReview}
            reviewed={!!snapshot.review}
          />
        </div>
        {snapshot.review && dirty && (
          <p>
            Saving changes requires a fresh review. Any published version stays
            available.
          </p>
        )}
      </header>
      <SaveToolbar
        kind="scenario"
        revision={snapshot.draft.revision}
        savedAt={snapshot.draft.savedAt}
        dirty={dirty}
        pending={state.pending}
        conflict={state.conflict}
        unconfirmed={!!state.command}
        canSave
        reviewHref={`/creator/scenarios/${snapshot.id}/review`}
        onSave={() => {
          if (state.command) void editor.retrySave();
          else if (structural.length) focusField(structural[0].path);
          else void editor.saveDraft();
        }}
      />
      {state.error && (
        <div ref={error} tabIndex={-1} role="alert" className="creator-alert">
          <p>{state.error}</p>
          {state.conflict && !state.latest && (
            <button
              type="button"
              className="secondary-action"
              onClick={() => void editor.fetchLatest()}
            >
              Compare with latest
            </button>
          )}
        </div>
      )}
      {state.latest && (
        <section className={styles.compare} aria-label="Draft differences">
          <h2>Latest saved draft · revision {state.latest.draft.revision}</h2>
          {differences.length === 0 && (
            <p>There are no visible field differences.</p>
          )}
          {differences.map(({ label, mine, saved }) => (
            <div key={label}>
              <h3>{label}</h3>
              <p>
                <strong>My edits</strong>
                {mine || "Empty"}
              </p>
              <p>
                <strong>Latest saved draft</strong>
                {saved || "Empty"}
              </p>
            </div>
          ))}
          <p>
            Keep your edits to continue editing. Your next save will replace the
            entire saved draft. Loading the saved draft discards your edits.
          </p>
          <button
            type="button"
            className="secondary-action"
            onClick={editor.keepEdits}
          >
            Keep my edits
          </button>
          <button
            type="button"
            className="secondary-action"
            onClick={editor.acceptLatest}
          >
            Replace my edits with this saved draft
          </button>
        </section>
      )}
      {structural.length > 0 && (
        <section className={styles.blockers}>
          <h2>Fix these fields before saving</h2>
          {links(structural)}
        </section>
      )}
      {missing.length > 0 && (
        <details className={styles.missing}>
          <summary>
            Missing for review · {missing.length}{" "}
            {missing.length === 1 ? "issue" : "issues"}
          </summary>
          <p>
            Save incomplete drafts now. Complete these fields before marking the
            scenario reviewed.
          </p>
          {links(missing)}
        </details>
      )}
      <div
        className={styles.tabs}
        role="tablist"
        aria-label="Scenario sections"
      >
        {sections.map((name, index) => {
          const count = issues.filter(
            (issue) => sectionFor(issue.path) === name,
          ).length;
          return (
            <button
              type="button"
              key={name}
              id={"tab-" + name}
              role="tab"
              aria-controls="scenario-section"
              aria-selected={section === name}
              tabIndex={section === name ? 0 : -1}
              onClick={() => setSection(name)}
              onKeyDown={(event) => {
                const next = {
                  ArrowLeft: index - 1,
                  ArrowRight: index + 1,
                  Home: 0,
                  End: sections.length - 1,
                }[event.key];
                if (next === undefined) return;
                event.preventDefault();
                const destination =
                  sections[(next + sections.length) % sections.length];
                setSection(destination);
                document.getElementById("tab-" + destination)?.focus();
              }}
            >
              {name}{" "}
              <small data-complete={!count}>
                {count
                  ? count + (count === 1 ? " issue" : " issues")
                  : "Complete"}
              </small>
            </button>
          );
        })}
      </div>
      <div
        role="tabpanel"
        id="scenario-section"
        aria-labelledby={"tab-" + section}
        className={styles.panel}
        key={section + (target?.request ?? 0)}
      >
        {section === "Source" && (
          <div className={styles.source}>
            <SourceFields
              capabilities={capabilities}
              source={source}
              roundText={roundText}
              onRound={(text) => {
                setRoundText(text);
                update({
                  ...content,
                  source: {
                    ...source,
                    round: /^\d+$/.test(text) ? Number(text) : null,
                  },
                });
              }}
              onChange={(next) => {
                const score =
                  next.score !== source.score &&
                  /^(\d{1,2})[-:](\d{1,2})$/.exec(next.score.trim());
                if (score) {
                  const round = roundNumber({
                    team: score[1],
                    opponents: score[2],
                  });
                  setRoundText(String(round));
                  update({ ...content, source: { ...next, round } });
                } else update({ ...content, source: next });
              }}
              issues={writing.savedIssues}
              onReplace={replaceSource}
            />
            {unavailable ? (
              <p>
                Your timestamps and text are preserved. Replace the recording
                with a YouTube link to preview it here.
              </p>
            ) : (
              <SourceRecording source={source} />
            )}
          </div>
        )}
        {section === "Timing" && (
          <VideoTimingEditor
            source={unavailable ? createEmptyDraft().source : source}
            media={media}
            onChange={(media) => update({ ...content, media })}
            issues={writing.savedIssues}
            onInputIssues={setTimeIssues}
            initialRaw={times}
            onRawChange={setTimes}
          />
        )}
        {section === "Details" && (
          <BasicInformation
            details={source}
            value={{
              title: content.title,
              topic: content.topic,
              context: content.context,
              author: analysis.author,
            }}
            issues={writing.savedIssues}
            onChange={({ author, ...details }) =>
              update({
                ...content,
                ...details,
                analysis: { ...analysis, author },
              })
            }
          />
        )}
        {section === "Decision" && <SetupAndDecision {...writing} />}
        {section === "Result" && (
          <ContinuationAndResult {...writing} player={source.player} />
        )}
      </div>
      {pendingSource !== null && (
        <ConfirmationDialog
          title="Change the source recording?"
          returnFocus={document.getElementById(
            fieldId(uploaded ? "source.kind" : "source.url"),
          )}
          description={
            <>
              {uploaded &&
                "Once you save, you can’t select this upload again while uploads are paused. "}
              This clears the three timestamps and media descriptions. Your
              question, choices and analysis stay in the draft.
            </>
          }
          onDismiss={() => setPendingSource(null)}
        >
          <button
            type="button"
            className="secondary-action"
            onClick={() => setPendingSource(null)}
          >
            Cancel source change
          </button>
          <button
            type="button"
            className="primary-action"
            onClick={() => {
              applySource(pendingSource);
              focusField(pendingSource ? "media.startSeconds" : "source.url");
            }}
          >
            Change source
          </button>
        </ConfirmationDialog>
      )}
    </div>
  );
}
