import { initialRead } from "@/server/review-read";
import { isSamplePreview } from "@/lib/sample-preview/mode";
import { sampleCreator } from "@/lib/sample-preview/account";
import { getPrivatePageMetadata } from "@/server/metadata";
import { requirePageAccount } from "@/app/protected-page";
import { getCreatorProfile } from "@/server/account/creator-profile/service";
import { usesAutomaticReplacement } from "@/server/account/service";
import { hasOperatorAccess } from "@/server/auth/guards";
import { PageHero } from "@/components/PageHero";
import { CreatorProfileForm } from "@/components/account/CreatorProfileForm";
import { CapacityWarnings } from "@/components/account/CapacityWarnings";
import { AccountPanel } from "@/components/account/AccountPanel";
import styles from "@/components/account/Account.module.css";

export const metadata = getPrivatePageMetadata("Account settings");

export default async function AccountPage({
  searchParams,
}: {
  searchParams: Promise<{ password?: string }>;
}) {
  const sample = isSamplePreview();
  const viewer = sample ? sampleCreator : await requirePageAccount("/account");
  const [query, profile, operatorAccess, automatic] = await Promise.all([
    searchParams,
    !sample && viewer.role === "creator"
      ? getCreatorProfile().catch(() => null)
      : null,
    sample ? false : hasOperatorAccess().catch(() => null),
    sample
      ? null
      : initialRead("preferences-initial", () =>
          usesAutomaticReplacement(viewer.id),
        ).catch(() => null),
  ]);
  return (
    <main className={`product ${styles.page}`}>
      <PageHero
        title="Account settings"
        description={
          sample
            ? "Your preview workspace is saved in this browser."
            : "Manage your sign-in, creator profile and practice preferences."
        }
      />
      <AccountPanel
        key={viewer.id}
        viewer={viewer}
        sample={sample}
        passwordUpdated={!sample && query.password === "updated"}
        operatorAccess={operatorAccess === true}
        operatorAccessUnavailable={operatorAccess === null}
        profile={
          profile && (
            <CreatorProfileForm initial={profile} viewerId={viewer.id} />
          )
        }
      >
        {!sample && (
          <CapacityWarnings viewerId={viewer.id} automatic={automatic} />
        )}
      </AccountPanel>
    </main>
  );
}
