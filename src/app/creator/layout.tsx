import { isSamplePreview } from "@/lib/sample-preview/mode";
import { getPrivatePageMetadata } from "@/server/metadata";
export const metadata = getPrivatePageMetadata("Creator Studio");
import type { ReactNode } from "react";
import { CreatorEditorNav } from "@/components/creator/CreatorSectionNav";
export default function CreatorLayout({ children }: { children: ReactNode }) {
  if (isSamplePreview()) return children;
  return (
    <>
      <CreatorEditorNav />
      {children}
    </>
  );
}
