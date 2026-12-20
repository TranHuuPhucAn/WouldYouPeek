import { AuthCard } from "@/components/auth/AuthCard";
import { ConfirmEmailForm } from "@/components/auth/ConfirmEmailForm";
import { publicReturnTitle } from "@/server/auth/account-entry";
import { parseConfirmationRequest } from "@/server/auth/confirmation";
import { ApiError } from "@/server/http";
import AuthErrorPage from "../error/page";

export default async function ConfirmEmailPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const query = await searchParams;
  const parameters = new URLSearchParams();
  for (const [name, values] of Object.entries(query)) {
    for (const value of Array.isArray(values)
      ? values
      : values === undefined
        ? []
        : [values])
      parameters.append(name, value);
  }
  let confirmation;
  try {
    confirmation = parseConfirmationRequest(parameters);
  } catch (error) {
    if (!(error instanceof ApiError)) throw error;
    return AuthErrorPage({
      searchParams: Promise.resolve({ returnTo: query.next, type: query.type }),
    });
  }
  const recovery = confirmation.type === "recovery";
  const title = !recovery && (await publicReturnTitle(confirmation.returnTo));
  return (
    <AuthCard
      heading={recovery ? "Reset your password" : "Confirm your email"}
      intro={
        recovery ? (
          "Continue below to choose a new password for your account."
        ) : title ? (
          <>
            Verify your email to return to <strong>{title}</strong>. You can
            decide when to start.
          </>
        ) : (
          "Select Verify email to activate your account."
        )
      }
    >
      <ConfirmEmailForm {...confirmation} />
    </AuthCard>
  );
}
