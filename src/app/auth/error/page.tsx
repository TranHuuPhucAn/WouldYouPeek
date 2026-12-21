import Link from "next/link";
import { AuthCard } from "@/components/auth/AuthCard";
import { publicReturnTitle } from "@/server/auth/account-entry";
import { safeReturnTo } from "@/server/auth/redirects";
export default async function AuthErrorPage({
  searchParams,
}: {
  searchParams?: Promise<{
    returnTo?: string | string[];
    type?: string | string[];
  }>;
}) {
  const query = await searchParams;
  const recovery = query?.type === "recovery";
  const destination = safeReturnTo(query?.returnTo);
  const title = !recovery && (await publicReturnTitle(destination));
  const returnTo = encodeURIComponent(destination);
  return (
    <AuthCard
      heading="This link couldn’t be verified."
      intro={
        <>
          It may have expired or already been used. Request a fresh link
          {title ? (
            <>
              {" "}
              to return to <strong>{title}</strong>.
            </>
          ) : (
            " to continue."
          )}
        </>
      }
    >
      <div className="stack-actions">
        <Link
          href={
            recovery
              ? "/forgot-password"
              : `/check-email?returnTo=${returnTo}&resend=1`
          }
          className="primary-action"
        >
          {recovery ? "Request a password reset" : "Resend verification email"}
        </Link>
      </div>
      <p className="auth-switch">
        <Link href={`/sign-in?returnTo=${returnTo}`}>Back to sign in</Link>
      </p>
    </AuthCard>
  );
}
