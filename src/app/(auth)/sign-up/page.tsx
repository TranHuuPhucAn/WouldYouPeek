import Link from "next/link";
import { AuthCard } from "@/components/auth/AuthCard";
import { SignUpForm } from "@/components/auth/SignUpForm";
import { accountEntry } from "@/server/auth/account-entry";
import { getAuthChallengeConfig } from "@/server/auth/challenge";

export default async function SignUpPage({
  searchParams,
}: {
  searchParams: Promise<{ returnTo?: string | string[] }>;
}) {
  const { returnTo, title } = await accountEntry((await searchParams).returnTo);
  return (
    <AuthCard
      heading="Create account"
      intro={
        title ? (
          <>
            After verification, you’ll return to <strong>{title}</strong>.
          </>
        ) : (
          "Save your progress and revisit your decisions."
        )
      }
    >
      <SignUpForm challenge={getAuthChallengeConfig()} returnTo={returnTo} />
      <p className="auth-switch">
        Already have an account?{" "}
        <Link href={`/sign-in?returnTo=${encodeURIComponent(returnTo)}`}>
          Sign in
        </Link>
      </p>
    </AuthCard>
  );
}
