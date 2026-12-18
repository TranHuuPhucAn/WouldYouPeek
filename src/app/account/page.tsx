import { isSamplePreview } from "@/lib/sample-preview/mode";
import { sampleCreator } from "@/lib/sample-preview/account";
import Link from "next/link";
import { getPrivatePageMetadata } from "@/server/metadata";
export const metadata = getPrivatePageMetadata("Your account");
import { requirePageAccount } from "@/app/protected-page";
import { getCreatorProfile } from "@/server/account/creator-profile/service";
import { CreatorProfileForm } from "@/components/account/CreatorProfileForm";
import { CapacityWarnings } from "@/components/account/CapacityWarnings";
import { usesAutomaticReplacement } from "@/server/account/service";
import { AccountPanel } from "@/components/account/AccountPanel";
import { hasOperatorAccess } from "@/server/auth/guards";
export default async function AccountPage({
  searchParams,
}: {
  searchParams: Promise<{ password?: string }>;
}) {
  if (isSamplePreview())
    return (
      <main className="page-shell">
        <h1>Your account</h1>
        <section className="surface-card">
          <h2>{sampleCreator.email}</h2>
          <p>Preview creator · Changes are saved in this browser.</p>
          <Link href="/creator">Open creator space →</Link>
        </section>
      </main>
    );
  const viewer = await requirePageAccount("/account");
  const query = await searchParams;
  const profile = viewer.role === "creator" ? await getCreatorProfile() : null;
  const operatorAccess = await hasOperatorAccess().catch(() => null);
  return (
    <main className="page-shell">
      <div className="page-heading">
        <span className="eyebrow">THE PERSON BEHIND THE CALL</span>
        <h1>Your account.</h1>
        {query.password === "updated" && (
          <p role="status">Your password has been updated.</p>
        )}
      </div>
      <AccountPanel
        key={viewer.id}
        viewer={viewer}
        operatorAccess={operatorAccess === true}
        operatorAccessUnavailable={operatorAccess === null}
      />
      <CapacityWarnings
        key={viewer.id + "-warnings"}
        viewerId={viewer.id}
        automatic={await usesAutomaticReplacement(viewer.id)}
      />
      {profile && (
        <CreatorProfileForm
          key={viewer.id}
          initial={profile}
          viewerId={viewer.id}
        />
      )}
    </main>
  );
}
