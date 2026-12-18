import { isSamplePreview } from "@/lib/sample-preview/mode";
import { SampleView } from "@/components/preview/SampleView";
import { redirect } from "next/navigation";
import { getCurrentAccount } from "@/server/auth/guards";
import { getActiveSessionSummary } from "@/server/training/service";

export default async function PlayPage() {
  if (isSamplePreview()) return <SampleView view="resume" />;
  const viewer = await getCurrentAccount();
  const session = viewer?.emailVerified
    ? await getActiveSessionSummary()
    : null;
  redirect(session ? `/play/${session.id}` : "/library");
}
