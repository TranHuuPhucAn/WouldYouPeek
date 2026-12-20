"use client";
import Link from "next/link";
import { updatePasswordAction } from "@/app/(auth)/actions";
import { AuthForm } from "./AuthForm";
export function ResetPasswordForm() {
  return (
    <AuthForm
      action={updatePasswordAction}
      fields={["password", "confirmPassword"]}
      label="Update password"
      retry={<Link href="/forgot-password">Request a new reset link</Link>}
      newPassword
    />
  );
}
