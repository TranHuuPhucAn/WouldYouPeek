"use client";
import Link from "next/link";
import { Recovery } from "@/components/Recovery";

export default function ErrorPage({ retry }: { retry: () => void }) {
  return (
    <Recovery
      failed
      title="We couldn’t load this page."
      description="Check your connection and try again."
    >
      <button className="primary-action" onClick={retry}>
        Retry
      </button>
      <Link href="/" className="secondary-action">
        Back to home
      </Link>
    </Recovery>
  );
}
