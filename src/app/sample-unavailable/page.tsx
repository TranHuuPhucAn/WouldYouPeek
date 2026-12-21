import Link from "next/link";
import { notFound } from "next/navigation";
import { isSamplePreview } from "@/lib/sample-preview/mode";
import { Recovery } from "@/components/Recovery";

export default function SampleUnavailable() {
  if (!isSamplePreview()) notFound();
  return (
    <Recovery
      title="This feature needs a connected workspace."
      description="In the sample workspace you can publish a scenario, practice it and view your History in this browser."
    >
      <Link href="/library" className="primary-action">
        Open Library
      </Link>
      <Link href="/history" className="secondary-action">
        View History
      </Link>
    </Recovery>
  );
}
