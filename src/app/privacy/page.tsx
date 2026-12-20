import { isSamplePreview } from "@/lib/sample-preview/mode";
import Link from "next/link";
import { PageHero } from "@/components/PageHero";
import { getServerAppConfig } from "@/server/config";
import { getPublicPageMetadata } from "@/server/metadata";
import styles from "./privacy.module.css";

export function generateMetadata() {
  return getPublicPageMetadata({
    title: "Privacy",
    path: "/privacy",
    description:
      "What Would You Peek? stores and which information is public or private.",
  });
}

export default function PrivacyPage() {
  const sample = isSamplePreview();
  const { supportEmail, releaseEnvironment } = sample
    ? { supportEmail: null, releaseEnvironment: "sample" }
    : getServerAppConfig();
  const sections = {
    practice: sample
      ? "Sample workspace and practice"
      : "Accounts and saved practice",
    creators: "Creator content and reports",
    services: "Connected services",
    support: "Support and data requests",
  };
  return (
    <main className={`product ${styles.privacy}`}>
      <PageHero
        title="Privacy"
        description="What we store, what’s public and who can see it."
      />
      <nav aria-label="Privacy sections">
        {Object.entries(sections).map(([id, title]) => (
          <a key={id} href={`#${id}`}>
            {title}
          </a>
        ))}
      </nav>
      <section>
        <h2 id="practice" tabIndex={-1}>
          {sections.practice}
        </h2>
        {sample ? (
          <>
            <p>
              This sample workspace uses an example creator account. You don’t
              need to supply an email address or password.
            </p>
            <p>
              Your sessions, Scenario versions, choices, progress and timestamps
              are saved only in this browser. Anyone using the same browser
              profile can see your work. Clearing site data removes your
              changes.
            </p>
          </>
        ) : (
          <>
            <p>
              Your account includes an email address, verification status, role
              and account identifiers. Supabase Auth handles passwords,
              verification and password recovery. Account cookies keep you
              signed in.
            </p>
            <p>
              Practice sessions store the Scenario versions you played,
              submitted choices, progress and timestamps. You can see your saved
              sessions and answers in your account. They don’t appear in the
              public Library.
            </p>
            <p>
              Saved sessions keep their original content snapshots when a
              creator changes or withdraws a publication. Saved Playlists keep
              their original sequence, Scenario versions and creator credit.
            </p>
          </>
        )}
      </section>
      <section>
        <h2 id="creators" tabIndex={-1}>
          {sections.creators}
        </h2>
        <p>
          Creator Studio saves one unfinished Scenario per creator in this
          browser, including the recording link, entries and last step. Clearing
          site data removes this recovery copy.
        </p>
        {sample ? (
          <>
            <p>
              Drafts and published Scenarios also stay in this browser.
              Publishing adds a Scenario to your sample Library without sharing
              it with other visitors. Saved sessions keep the version you
              played.
            </p>
            <p>
              Playlists are unavailable and you can’t send reports in the sample
              workspace.
            </p>
          </>
        ) : (
          <>
            <p>
              Choose “Create scenario” to save your work to your account.
              Creator drafts are private to their creator and can be reopened on
              another device.
            </p>
            <p>
              Publishing makes the Scenario or Playlist preview, source
              attribution and creator credit visible to visitors. Eligible
              players can play published content. Your account email stays
              private. A published Playlist keeps the public creator name you
              chose at publication even if you later change it.
            </p>
            <p>
              Reports include the Scenario version, reason, submitted text and
              the reporting account’s identifier. The project operator can
              review them and manage content visibility. Creators can see the
              operator’s visibility reason, but are not shown the reporter’s
              identity or private report text through Creator Studio.
            </p>
          </>
        )}
      </section>
      <section>
        <h2 id="services" tabIndex={-1}>
          {sections.services}
        </h2>
        <p>
          Upload controls are paused.{" "}
          {releaseEnvironment === "local"
            ? "New Scenarios use YouTube links. When enabled, existing uploaded recordings can still play in drafts, published Scenarios and saved practice for people with access."
            : "Only YouTube recordings are supported here."}
        </p>
        <p>
          When an embedded video loads, your browser connects to YouTube, which
          processes that interaction under its own policies. Source links also
          take you to the recording provider.
        </p>
        {sample ? (
          <p>
            Vercel hosts this sample and processes connection information when
            you visit. The workspace doesn’t connect to an account service or
            database.
          </p>
        ) : releaseEnvironment !== "local" ? (
          <p>
            The hosted application uses Vercel for application hosting and
            Supabase for accounts and database storage. Cloudflare Turnstile
            checks supported account forms for automated abuse. The configured
            email sender delivers verification and recovery messages. These
            services process the information needed to provide those functions,
            including connection and delivery information.
          </p>
        ) : (
          <p>
            This is a local installation. Its operator controls the configured
            database and email services. Local test accounts may use a local
            email inbox. The hosted release also uses a security check on
            supported account forms.
          </p>
        )}
        <p>
          The app does not include a learner advertising or behavioral analytics
          feature.{" "}
          {sample ? "The hosting service" : "Hosting and account services"} may
          retain operational logs. Application diagnostics are designed to omit
          passwords, tokens, private report text and message bodies.
        </p>
      </section>
      <section>
        <h2 id="support" tabIndex={-1}>
          {sections.support}
        </h2>
        {sample ? (
          <p>
            To remove sample work, clear this site’s data in your browser.
            Contact the person who shared this workspace for help or data
            requests. Keep passwords and verification or reset links private.
          </p>
        ) : (
          <>
            <p>
              There is currently no self-service account deletion feature.
              Contact the operator about your account or data, and avoid sharing
              passwords, reset links or verification links.
            </p>
            {supportEmail ? (
              <p>
                <a href={`mailto:${supportEmail}`}>{supportEmail}</a>
              </p>
            ) : (
              <p>
                No support email is configured for this local installation.
                Contact the person running it.
              </p>
            )}
          </>
        )}
        <p>
          <Link href="/help">Get help using the app →</Link>
        </p>
      </section>
    </main>
  );
}
