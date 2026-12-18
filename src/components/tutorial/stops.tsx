export const stops = {
  card: { view: "opening" },
  preview: { view: "preview" },
  controls: { view: "playback", dismissTo: "playing" },
  replaySetup: { view: "decision", dismissTo: "information" },
  information: { view: "decision" },
  choose: { view: "decision" },
  confirm: { view: "decision" },
  results: { view: "results", dismissTo: "continue" },
  continue: { view: "results" },
  debrief: { view: "review", dismissTo: "alternatives" },
  alternatives: { view: "review", dismissTo: "reviewTools" },
  reviewTools: { view: "review", dismissTo: "replayScenario" },
  replayScenario: { view: "review", dismissTo: "finish" },
  finish: { view: "review" },
} as const;

export type Stop = keyof typeof stops;
export const order = Object.keys(stops);

const cardHints = {
  mouse: {
    instruction: "Hover over any card to preview it.",
    success: "Well done! Click to continue",
  },
  touch: {
    instruction: "Tap any card to open it.",
    success: "Well done! Tap to continue",
  },
  keyboard: {
    instruction: "Focus any card and press Enter or Space to open it.",
    success: "Well done! Press Enter to continue",
  },
};

export type CardInput = keyof typeof cardHints;

export function instructions(
  stop: Stop,
  click: string,
  matchesPro: boolean,
  input: CardInput,
  discovered: boolean,
) {
  switch (stop) {
    case "card":
      return (
        <>
          <h1>Let's start your first scenario</h1>
          <p>{click} on the card to get started!</p>
        </>
      );
    case "preview":
      return (
        <>
          <h1>Ready to play?</h1>
          <p>
            You'll be watching a real match from a professional player's
            perspective.
          </p>
          <p>
            {click} <strong>Start Scenario</strong> when you're ready.
          </p>
        </>
      );
    case "controls":
      return (
        <>
          <h1>You're in control</h1>
          <p>
            Here you can adjust the volume, pause the video or enter fullscreen.
          </p>
          <p>
            Pay attention to what's happening. You'll soon have to make a
            decision!
          </p>
        </>
      );
    case "replaySetup":
      return (
        <>
          <h1>Missed something?</h1>
          <p>
            You can replay the footage as many times as you need before making
            your decision.
          </p>
        </>
      );
    case "information":
      return (
        <>
          <h1>Need more context?</h1>
          <p>These cards give you more information about the scenario.</p>
          <p>
            <strong>
              {discovered
                ? cardHints[input].success
                : cardHints[input].instruction}
            </strong>
          </p>
        </>
      );
    case "choose":
      return (
        <>
          <h1>What would you do?</h1>
          <p>
            Put yourself in TenZ's shoes. Read the situation and choose what you
            would do next.
          </p>
          <p>{click} on an answer to select it.</p>
        </>
      );
    case "confirm":
      return (
        <>
          <h1>Happy with your decision?</h1>
          <p>You can still change your answer.</p>
          <p>
            {click} <strong>Lock in your call</strong> to see what TenZ did.
          </p>
        </>
      );
    case "results":
      return (
        <>
          <h1>How did you do?</h1>
          <p>
            <strong>You</strong> marks your decision. <strong>Pro</strong> marks
            what TenZ actually did.
          </p>
          <p>You don't have to match the pro to make a good decision!</p>
          <p>
            {matchesPro
              ? "You made the same call as TenZ! Let's find out what made it work."
              : "You made a different call, and it's still defensible. Let's find out why."}
          </p>
        </>
      );
    case "continue":
      return (
        <>
          <h1>Let's break it down</h1>
          <p>
            {click} <strong>Continue</strong> to discover the reasoning behind
            your decision.
          </p>
        </>
      );
    case "debrief":
      return (
        <>
          <h1>Here's what you can learn</h1>
          <p>
            The Debrief explains why your decision makes sense and what you
            should consider next time.
          </p>
        </>
      );
    case "alternatives":
      return (
        <>
          <h1>There's more than one way to play</h1>
          <p>
            Explore when each decision works, what could go wrong and how the
            alternatives compare.
          </p>
        </>
      );
    case "reviewTools":
      return (
        <>
          <h1>Want another look?</h1>
          <p>
            Use these tools to revisit the footage and return to your analysis
            at any time.
          </p>
        </>
      );
    case "replayScenario":
      return (
        <>
          <h1>Want to try a different decision?</h1>
          <p>Replay Scenario lets you start over and try another approach.</p>
        </>
      );
    case "finish":
      return (
        <>
          <h1>You've completed your first scenario!</h1>
          <p>
            {click} <strong>Finish session</strong> to wrap things up.
          </p>
        </>
      );
  }
}
