"use client";
import { useState } from "react";
import { resendVerificationAction } from "@/app/(auth)/actions";
import { AuthForm } from "./AuthForm";
import type { AuthChallengeConfig } from "@/contracts/auth";
export function ResendVerificationForm({
  returnTo = "/library",
  challenge,
  requested = false,
}: {
  returnTo?: string;
  challenge?: AuthChallengeConfig;
  requested?: boolean;
}) {
  const [revealed, setRevealed] = useState(false);
  if (!revealed && !requested)
    return (
      <form
        className="auth-form"
        action="/check-email"
        method="get"
        onSubmit={(event) => {
          event.preventDefault();
          setRevealed(true);
        }}
      >
        <input type="hidden" name="returnTo" value={returnTo} />
        <button
          className="primary-action"
          name="resend"
          value="1"
          type="submit"
        >
          Resend verification email
        </button>
      </form>
    );
  return (
    <AuthForm
      focusEmail={revealed}
      challenge={challenge}
      returnTo={returnTo}
      action={resendVerificationAction}
      fields={["email"]}
      label="Resend verification email"
    />
  );
}
