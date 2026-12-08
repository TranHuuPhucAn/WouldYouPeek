import Link from "next/link";
import { notFound } from "next/navigation";
import { isSamplePreview } from "@/lib/sample-preview/mode";

export default function SampleUnavailable() {
  if (!isSamplePreview()) notFound();
  return (
    <main className="page-shell">
      <h1>This feature needs a connected deployment.</h1>
      <p>
        In this preview you can publish a scenario, practice it, and view your
        History.
      </p>
      <Link href="/library">Open Library →</Link>
    </main>
  );
}
