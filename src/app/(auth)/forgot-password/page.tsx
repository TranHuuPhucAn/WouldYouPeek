import { getAuthChallengeConfig } from "@/server/auth/challenge";
import Link from "next/link";
import { AuthCard } from "@/components/auth/AuthCard";
import { ForgotPasswordForm } from "@/components/auth/ForgotPasswordForm";
export default function ForgotPasswordPage() {
  return (
    <AuthCard
      heading="Forgot password"
      intro="Enter your account email to request a password reset link."
    >
      <ForgotPasswordForm challenge={getAuthChallengeConfig()} />
      <p className="auth-switch">
        Remembered your password? <Link href="/sign-in">Sign in</Link>
      </p>
    </AuthCard>
  );
}
