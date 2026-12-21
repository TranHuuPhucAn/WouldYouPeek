import Link from "next/link";
import { PageHero } from "@/components/PageHero";
import { LinkArrow } from "@/components/navigation/LinkArrow";
import { getCurrentAccount } from "@/server/auth/guards";
import { isSamplePreview } from "@/lib/sample-preview/mode";
import { sampleCreator } from "@/lib/sample-preview/account";
import { getServerAppConfig } from "@/server/config";
import { getPublicPageMetadata } from "@/server/metadata";
import { HelpTopic } from "./HelpTopic";
import styles from "./help.module.css";

export function generateMetadata() {
  return getPublicPageMetadata({
    title: "Help",
    path: "/help",
    description:
      "How to practice, create scenarios and get help with Would You Peek?",
  });
}

export default async function HelpPage() {
  const sample = isSamplePreview();
  const { supportEmail, releaseEnvironment } = sample
    ? { supportEmail: null, releaseEnvironment: "sample" }
    : getServerAppConfig();
  const viewer = sample ? sampleCreator : await getCurrentAccount();
  function nextAction(href: string, label: string) {
    const returnTo = encodeURIComponent(href);
    if (!viewer)
      return <Link href={`/sign-in?returnTo=${returnTo}`}>Sign in</Link>;
    if (!viewer.emailVerified)
      return (
        <Link href={`/check-email?returnTo=${returnTo}`}>
          Verify your email
        </Link>
      );
    return <Link href={href}>{label}</Link>;
  }
  const accountAction = nextAction("/account", "Account settings");
  const creatorAction =
    viewer?.role === "creator"
      ? nextAction("/creator", "Open Creator Studio")
      : accountAction;
  return (
    <main className={`product ${styles.help}`}>
      <PageHero
        title="Help"
        description="Find answers about practice, creating and your account."
      />
      <div className={styles.topics}>
        <HelpTopic id="getting-started" title="Getting started" initiallyOpen>
          <p>
            Try the Tutorial without signing in. Watch the Setup, choose what
            you’d do at the pause, then compare your choice with the pro’s play.
          </p>
          <p>
            The Debrief explains when each choice could work. Matching the pro
            isn’t a score, and the analysis may come from someone else.
          </p>
          <div className={styles.actions}>
            <Link href="/tutorial" prefetch={false} className="primary-action">
              Start the Tutorial <LinkArrow />
            </Link>
            <Link href="/library" className="secondary-action">
              Browse the Library
            </Link>
          </div>
        </HelpTopic>
        <HelpTopic id="sessions-and-history" title="Sessions and History">
          <p>
            Leave a session and resume it from Home or History. Open a saved
            decision to read the analysis without replaying the recording.
          </p>
          {sample ? (
            <p>
              Sample sessions and drafts are saved only in this browser.
              Clearing site data removes them.
            </p>
          ) : (
            <p>
              You can keep up to 50 unfinished sessions. Each Playlist uses one
              slot and keeps its original order and versions. Ending a session
              closes it permanently and keeps your submitted answers.
            </p>
          )}
          {nextAction("/history", "Open History")}
        </HelpTopic>
        <HelpTopic id="creating-scenarios" title="Creating Scenarios">
          {viewer?.role !== "creator" && (
            <p>
              Verify your email, then enable creator access in Account settings.
              You’ll keep your saved practice.
            </p>
          )}
          <p>
            {releaseEnvironment === "local"
              ? "Use a YouTube link for new Scenarios. This local installation can also play uploaded recordings when enabled."
              : "Use a YouTube link for new Scenarios. Video uploads are unavailable here."}
          </p>
          <p>
            In Creator Studio, credit the player and recording. Mark the start
            of the Setup, the Decision Point and the end of the Continuation.
          </p>
          <p>
            Write your question, choices and explanations. Save the private
            draft, play through the preview and review it before publishing.
          </p>
          {creatorAction}
        </HelpTopic>
        <HelpTopic id="creating-playlists" title="Creating Playlists">
          {sample ? (
            <p>
              Playlists are unavailable in the sample workspace. You can create
              and play individual Scenarios here.
            </p>
          ) : (
            <>
              <p>
                Choose a public creator name and give your Playlist a title. Add
                up to 20 of your published Scenarios, including different
                players if you like. Arrange them in play order, save the draft
                and review the versions and credits before publishing.
              </p>
              {creatorAction}
            </>
          )}
        </HelpTopic>
        <HelpTopic id="account-and-sign-in" title="Account and sign-in">
          {sample ? (
            <p>
              You’re using a sample creator account. You don’t need a password
              or email verification.
            </p>
          ) : (
            <>
              <p>
                Sign in and verify your email to save decisions. If a
                verification or reset email is missing, check spam and request a
                fresh link. If sending is temporarily limited, wait before
                trying again.
              </p>
              {releaseEnvironment !== "local" && (
                <p>
                  If the security check won’t load, check whether a browser
                  extension is blocking it and try again.
                </p>
              )}
            </>
          )}
          {accountAction}
        </HelpTopic>
        <HelpTopic id="playback-and-reporting" title="Playback and reporting">
          <p>
            Check your connection and try Play or Retry. If the recording is no
            longer available, you can still read the analysis for saved
            decisions.
          </p>
          {sample ? (
            <p>The sample workspace can’t send reports.</p>
          ) : (
            <p>
              Choose Report a problem on the Scenario or saved review to flag
              playback, timing, context or analysis issues for the operator.
            </p>
          )}
        </HelpTopic>
      </div>
      <section className={styles.support}>
        <h2>Still need help?</h2>
        {sample ? (
          <p>
            Contact the person who shared this sample workspace. Include the
            page and what happened.
          </p>
        ) : supportEmail ? (
          <p>
            For account help, data requests or problems you can’t report in the
            app, email <a href={`mailto:${supportEmail}`}>{supportEmail}</a>.
            Include the page and what happened. Keep passwords and verification
            or reset links private.
          </p>
        ) : (
          <p>
            This local installation has no support email configured. Contact the
            person running it.
          </p>
        )}
      </section>
    </main>
  );
}
