import Link from "next/link";
import { Recovery } from "@/components/Recovery";

export default function NotFound() {
  return (
    <Recovery
      title="This page isn’t available."
      description="Check the link, or choose where you’d like to continue."
    >
      <Link href="/" className="primary-action">
        Back to home
      </Link>
      <Link href="/library" className="secondary-action">
        Open Library
      </Link>
    </Recovery>
  );
}
