import { ChallengePlayer } from "@/components/challenge/ChallengePlayer";
import { getChallenge, submitAnswer } from "../fixtures/authored-challenges";
import { snapshot, viewer } from "../frontend/session-fixtures";
import { SwitchablePreview } from "./switchable-preview";
import { LibraryScenarioDetail } from "@/components/library/LibraryScenarioDetail";
import { libraryEntry, creatorSnapshot } from "../frontend/creator-fixtures";
import fixture from "./playback-fixture.json";

export default async function PlaybackVerificationPage({
  searchParams,
}: {
  searchParams: Promise<{
    source?: string;
    saved?: string;
    preview?: string;
    sparse?: string;
    long?: string;
    fresh?: string;
    resume?: string;
    header?: string;
  }>;
}) {
  const { source, saved, preview, sparse, long, fresh, resume, header } =
    await searchParams;
  const { assetId } = fixture;
  const original = getChallenge("bind-clove-utility-window");
  const initial = snapshot();
  const review = snapshot("review");
  const answers = original.options.map(({ id }) =>
    submitAnswer(original.id, { optionId: id }),
  );
  let challenge = original;

  if (source === "upload") {
    if (original.source?.kind !== "youtube")
      throw new Error(
        "Expected YouTube source credits in the playback fixture.",
      );
    const { kind, videoId, url, ...credits } = original.source;
    const setup = {
      kind: "uploaded-video" as const,
      assetId,
      startSeconds: 1,
      endSeconds: 3,
      alt: "Setup",
    };
    challenge = {
      ...original,
      setup,
      decision: { kind: "paused-video", atSeconds: 3, alt: "Decision Point" },
      source: {
        ...credits,
        kind: "uploaded",
        assetId,
        creditUrl: "",
      },
    };
    for (const answer of answers) {
      answer.reveal = {
        ...setup,
        startSeconds: 3,
        endSeconds: 5,
        alt: "Continuation",
      };
    }
  }

  challenge = { ...challenge, linkedScenarioId: "bind-clove-smoke-contest" };
  if (sparse) challenge = { ...challenge, unknowns: [] };
  if (long)
    challenge = {
      ...challenge,
      knownFacts: Array(40).fill(
        challenge.knownFacts?.[0] ?? "Five players alive",
      ),
      options: challenge.options.map((option) => ({
        ...option,
        label: Array(5).fill(option.label).join(" "),
      })),
    };
  initial.items[0].challenge = review.items[0].challenge = challenge;
  if (fresh || resume) {
    initial.id = fresh ?? resume!;
    initial.target = { kind: "scenario", scenarioId: challenge.id };
    initial.title = challenge.title;
    initial.items = [initial.items[0]];
  }
  const savedAnswer = review.items[0].answer;
  if (!savedAnswer)
    throw new Error("Expected an answer in the review fixture.");
  savedAnswer.result = answers[0];

  const {
    id,
    title,
    topic,
    context,
    order,
    mediaStatus,
    contentVersion,
    setup,
  } = challenge;
  const publication = {
    ...libraryEntry(),
    id,
    title,
    topic,
    context,
    order,
    mediaStatus,
    contentVersion,
    setup,
    source: challenge.source,
  };
  const data = JSON.stringify({
    publication,
    session: saved === "1" ? review : initial,
    review,
    answers,
    assetId,
    setup: challenge.setup,
    decision: challenge.decision,
  }).replace(/</g, "\\u003c");

  return (
    <>
      <script
        id="verification-data"
        type="application/json"
        dangerouslySetInnerHTML={{ __html: data }}
      />
      {header ? (
        <main style={{ minHeight: "200vh" }}>
          <h1>Browse scenarios</h1>
        </main>
      ) : fresh ? (
        <LibraryScenarioDetail scenario={publication} viewer={viewer} />
      ) : preview ? (
        <div className="creator-review">
          <SwitchablePreview
            preview={{
              scenario: creatorSnapshot(),
              challenge,
              feedbackByOption: Object.fromEntries(
                answers.map((answer) => [answer.selectedOptionId, answer]),
              ),
            }}
          />
        </div>
      ) : (
        <ChallengePlayer
          initialSession={saved === "1" ? review : initial}
          viewer={viewer}
        />
      )}
    </>
  );
}
