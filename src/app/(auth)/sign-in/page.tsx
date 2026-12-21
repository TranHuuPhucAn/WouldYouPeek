import Link from "next/link";
import { AuthCard } from "@/components/auth/AuthCard";
import { SignInForm } from "@/components/auth/SignInForm";
import { accountEntry } from "@/server/auth/account-entry";
import { getAuthChallengeConfig } from "@/server/auth/challenge";

export default async function SignInPage({
  searchParams,
}: {
  searchParams: Promise<{ returnTo?: string | string[] }>;
}) {
  const { returnTo, title } = await accountEntry((await searchParams).returnTo);
  return (
    <AuthCard
      heading="Sign in"
      intro={
        title ? (
          <>
            Sign in to return to <strong>{title}</strong>.
          </>
        ) : (
          "Sign in to play and save your decisions."
        )
      }
    >
      <SignInForm challenge={getAuthChallengeConfig()} returnTo={returnTo} />
      <p className="auth-switch">
        New here?{" "}
        <Link href={`/sign-up?returnTo=${encodeURIComponent(returnTo)}`}>
          Create account
        </Link>
      </p>
    </AuthCard>
  );
}
