import Link from "next/link";
import { AuthCard } from "@/components/auth/AuthCard";
import { publicReturnTitle } from "@/server/auth/account-entry";
import { getAuthChallengeConfig } from "@/server/auth/challenge";
import { safeReturnTo } from "@/server/auth/redirects";
import { ResendVerificationForm } from "@/components/auth/ResendVerificationForm";
export default async function CheckEmailPage({
  searchParams,
}: {
  searchParams: Promise<{
    returnTo?: string | string[];
    resend?: string | string[];
  }>;
}) {
  const query = await searchParams;
  const returnTo = safeReturnTo(query.returnTo);
  const title = await publicReturnTitle(returnTo);
  return (
    <AuthCard
      heading="Check your email"
      intro={
        <>
          Open the verification link in your inbox. If you can’t find it, check
          your spam folder.
          {title && (
            <>
              {" "}
              After verification, you’ll return to <strong>{title}</strong>.
            </>
          )}
        </>
      }
    >
      <ResendVerificationForm
        key={returnTo}
        challenge={getAuthChallengeConfig()}
        returnTo={returnTo}
        requested={query.resend === "1"}
      />
      <p className="auth-switch">
        Already verified?{" "}
        <Link href={`/sign-in?returnTo=${encodeURIComponent(returnTo)}`}>
          Sign in
        </Link>
      </p>
    </AuthCard>
  );
}
