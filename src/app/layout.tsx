import { isSamplePreview } from "@/lib/sample-preview/mode";
import { sampleCreator } from "@/lib/sample-preview/account";
import { connection } from "next/server";
import { getCurrentAccount } from "@/server/auth/guards";
import { SiteHeader } from "@/components/navigation/SiteHeader";
import { AuthStateSync } from "@/components/auth/AuthStateSync";
import { SiteFooter } from "@/components/SiteFooter";
import { ToastRegion } from "@/components/Toast";
import { getSiteMetadata } from "@/server/metadata";
import "@fontsource-variable/inter";
import "./globals.css";
import "./product.css";
export const generateMetadata = getSiteMetadata;
export default async function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  const branch = isSamplePreview()
    ? process.env.VERCEL_GIT_COMMIT_REF
    : undefined;
  if (branch) await connection();
  const viewer = branch ? sampleCreator : await getCurrentAccount();
  const shell = (
    <div className="app-shell">
      <SiteHeader viewer={viewer} />
      {children}
      <SiteFooter />
      <ToastRegion />
    </div>
  );
  return (
    <html data-sample-preview={branch} lang="en" data-scroll-behavior="smooth">
      <body>
        {branch ? (
          shell
        ) : (
          <AuthStateSync
            key={viewer?.id ?? "guest"}
            viewerId={viewer?.id ?? null}
            authSnapshotKey={crypto.randomUUID()}
          >
            {shell}
          </AuthStateSync>
        )}
      </body>
    </html>
  );
}
