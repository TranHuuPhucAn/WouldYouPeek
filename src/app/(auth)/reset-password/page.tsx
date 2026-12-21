import { requirePageAccount } from "@/app/protected-page";
import Link from "next/link";
import { AuthCard } from "@/components/auth/AuthCard";
import { ForgotPasswordForm } from "@/components/auth/ForgotPasswordForm";
import { ResetPasswordForm } from "@/components/auth/ResetPasswordForm";
import { getAuthChallengeConfig } from "@/server/auth/challenge";
import { hasPasswordRecovery } from "@/server/auth/service";
export default async function ResetPasswordPage() {
  await requirePageAccount("/account");
  if (!(await hasPasswordRecovery()))
    return (
      <AuthCard
        heading="Change password"
        intro="For your security, open a fresh reset link from your account email to choose a new password."
      >
        <ForgotPasswordForm challenge={getAuthChallengeConfig()} />
        <p className="auth-switch">
          <Link href="/account">Back to Account settings</Link>
        </p>
      </AuthCard>
    );
  return (
    <AuthCard
      heading="Reset password"
      intro="Choose a new password and enter it again to confirm."
    >
      <ResetPasswordForm />
    </AuthCard>
  );
}
