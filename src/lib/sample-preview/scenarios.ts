import seeds from "../../../supabase/fixtures/demo-scenarios.json";
import type {
  CreatorDraftContent,
  CreatorReviewPreview,
  CreatorScenarioSnapshot,
} from "@/contracts/creator";
import type { AnswerResponse, ChallengeDetail } from "@/contracts/challenge";
import type { LibraryScenarioPreview } from "@/contracts/library";
import {
  parseYouTubeSource,
  validatePublishContent,
} from "@/lib/creator/content";

export function sampleContent(index: number): CreatorDraftContent {
  const seed = seeds[index];
  const { kind, videoId, ...source } = seed.source;
  const options = seed.options.map((option, i) => ({
    ...option,
    id: `c0a9d2fe-9726-4e92-89aa-00000000000${i}`,
  }));
  const content = {
    title: seed.title,
    topic: seed.topic,
    question: seed.question,
    context: seed.context,
    knownFacts: seed.knownFacts,
    unknowns: seed.unknowns,
    source: { ...source, score: source.score.replace("–", "-") },
    media: {
      startSeconds: seed.setup.startSeconds,
      decisionSeconds: seed.decision.atSeconds,
      endSeconds: seed.reveal.endSeconds,
      setupAlt: seed.setup.alt,
      decisionAlt: seed.decision.alt,
      revealAlt: seed.reveal.alt,
    },
    options,
    observedAction: {
      ...seed.observedAction,
      optionId:
        options[
          seed.options.findIndex((o) => o.id === seed.observedAction.optionId)
        ].id,
    },
    analysis: {
      author: "ai-assisted",
      rationale: seed.analysis.rationale,
      limitations: seed.analysis.limitations,
    },
    takeaway: seed.takeaway,
    outcomeText: seed.outcomeText,
  };
  if (validatePublishContent(content).length)
    throw new Error("Invalid sample draft");
  return content as CreatorDraftContent;
}

export type PlayableScenario = Pick<
  CreatorReviewPreview,
  "challenge" | "feedbackByOption"
>;

export function playable(
  id: string,
  contentVersion: string,
  content: CreatorDraftContent,
): PlayableScenario {
  const c = content,
    source = c.source;
  if (source.kind === "uploaded")
    throw new Error("Sample scenarios use YouTube");
  const video = parseYouTubeSource(source.url);
  if (!video || !source.matchType || !source.round || !source.side)
    throw new Error("Incomplete recording");
  const { dateNote, publishedDate, ...attribution } = source;
  const segment = { kind: "youtube" as const, videoId: video.videoId };
  const challenge: ChallengeDetail = {
    id,
    contentVersion,
    title: c.title,
    topic: c.topic,
    order: 1,
    mediaStatus: "ready",
    context: c.context,
    question: c.question,
    knownFacts: c.knownFacts,
    unknowns: c.unknowns,
    source: {
      ...attribution,
      ...video,
      ...segment,
      matchType: source.matchType,
      side: source.side,
      round: source.round,
      ...(dateNote && { dateNote }),
      ...(publishedDate && { publishedDate }),
    },
    setup: {
      ...segment,
      startSeconds: c.media.startSeconds!,
      endSeconds: c.media.decisionSeconds!,
      alt: c.media.setupAlt,
      ...(c.media.openingFrame && { openingFrame: c.media.openingFrame }),
    },
    decision: {
      kind: "paused-video",
      atSeconds: c.media.decisionSeconds!,
      alt: c.media.decisionAlt,
    },
    options: c.options.map(({ id, label }) => ({ id, label })),
  };
  const optionFeedback = c.options.map(
    ({ id, assessment, explanation, acceptableWhen, risks }) => ({
      optionId: id,
      assessment: assessment!,
      explanation,
      acceptableWhen,
      risks,
    }),
  );
  const feedbackByOption = Object.fromEntries(
    optionFeedback.map((option) => [
      option.optionId,
      {
        challengeId: id,
        contentVersion,
        selectedOptionId: option.optionId,
        selectedAssessment: option.assessment,
        recommendedOptionIds: optionFeedback
          .filter((o) => o.assessment === "recommended")
          .map((o) => o.optionId),
        optionFeedback,
        observedAction: {
          ...c.observedAction,
          optionId: c.observedAction.optionId!,
        },
        matchesPro: option.optionId === c.observedAction.optionId,
        analysis: {
          ...c.analysis,
          notice:
            "This analysis interprets the recording from the information available at the pause.",
        },
        takeaway: c.takeaway,
        outcomeText: c.outcomeText,
        reveal: {
          ...segment,
          startSeconds: c.media.decisionSeconds!,
          endSeconds: c.media.endSeconds!,
          alt: c.media.revealAlt,
        },
      } satisfies AnswerResponse,
    ]),
  );
  return { challenge, feedbackByOption };
}

export function makeDraft(
  id: string,
  content: CreatorDraftContent,
  now: string,
): CreatorScenarioSnapshot {
  const issues = validatePublishContent(content);
  return {
    id,
    revision: 1,
    draft: { revision: 1, content, savedAt: now },
    readiness: { issues, canReview: !issues.length },
    review: null,
    publication: {
      state: "never_published",
      currentVersion: null,
      publishedAt: null,
      hasUnpublishedChanges: false,
      operatorVisibility: { hidden: false, reason: null, changedAt: null },
    },
    updatedAt: now,
  };
}

export type Publication = {
  content: CreatorDraftContent;
  version: string;
  publishedAt: string;
  playerId: string;
};
export function libraryEntry(
  id: string,
  publication: Publication,
): LibraryScenarioPreview {
  const { content, version, publishedAt, playerId } = publication;
  const { title, topic, order, mediaStatus, context, source, setup } = playable(
    id,
    version,
    content,
  ).challenge;
  return {
    id,
    title,
    topic,
    order,
    mediaStatus,
    context,
    source,
    setup,
    contentVersion: version,
    player: { id: playerId, displayName: content.source.player },
    publishedAt,
    editorialOrigin: "creator",
    provenance: content.analysis.author,
  };
}
