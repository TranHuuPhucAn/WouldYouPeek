"use client";
import {
  useActionState,
  useEffect,
  useId,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  INITIAL_AUTH_STATE,
  NEW_PASSWORD_HINT,
  type AuthFormState,
  type AuthChallengeConfig,
} from "@/contracts/auth";
import { isValidEmail, isValidPassword } from "@/lib/auth/credential-rules";
import { PasswordField } from "./PasswordField";
import { AuthChallenge } from "./AuthChallenge";
type Field = "email" | "password" | "confirmPassword";
function validate(data: FormData, newPassword: boolean) {
  const errors: NonNullable<AuthFormState["fieldErrors"]> = {};
  if (data.has("email") && !isValidEmail(data.get("email")))
    errors.email = "Enter a valid email address.";
  if (
    data.has("password") &&
    !isValidPassword(data.get("password"), newPassword)
  )
    errors.password = newPassword ? NEW_PASSWORD_HINT : "Enter your password.";
  if (
    data.has("confirmPassword") &&
    (!data.get("confirmPassword") ||
      data.get("password") !== data.get("confirmPassword"))
  )
    errors.confirmPassword = "Passwords must match.";
  return errors;
}

export function AuthForm({
  action,
  fields,
  label,
  returnTo,
  newPassword = false,
  focusEmail = false,
  retry,
  challenge = { kind: "none" },
}: {
  action: (state: AuthFormState, data: FormData) => Promise<AuthFormState>;
  fields: Field[];
  label: string;
  returnTo?: string;
  newPassword?: boolean;
  focusEmail?: boolean;
  retry?: ReactNode;
  challenge?: AuthChallengeConfig;
}) {
  const [captchaToken, setCaptchaToken] = useState<string | null>(null);
  const [email, setEmail] = useState("");
  const [resetKey, setResetKey] = useState(0);
  const [localError, setLocalError] = useState<AuthFormState>();
  const [result, formAction, pending] = useActionState(
    action,
    INITIAL_AUTH_STATE,
  );
  const state = localError ?? result;
  const labels = {
    email: "Email",
    password: newPassword ? "New password" : "Password",
    confirmPassword: "Confirm password",
  };
  const [cooldown, setCooldown] = useState(0);
  const summary = useRef<HTMLDivElement>(null);
  const id = useId();
  useEffect(() => {
    if (state.status !== "idle") summary.current?.focus();
  }, [state]);
  useEffect(() => {
    if (result.status !== "idle") {
      setCaptchaToken(null);
      setResetKey((value) => value + 1);
    }
    setCooldown(result.retryAfter ?? 0);
  }, [result]);
  useEffect(() => {
    if (!cooldown) return;
    const timer = setTimeout(() => setCooldown((n) => n - 1), 1000);
    return () => clearTimeout(timer);
  }, [cooldown]);
  return (
    <form
      action={formAction}
      noValidate
      onSubmit={(event) => {
        const fieldErrors = validate(
          new FormData(event.currentTarget),
          newPassword,
        );
        if (Object.keys(fieldErrors).length) {
          event.preventDefault();
          setLocalError({
            status: "error",
            message: "Check these fields.",
            fieldErrors,
          });
        } else {
          setLocalError(undefined);
        }
      }}
      className="auth-form"
      aria-label={label}
    >
      {returnTo && <input type="hidden" name="returnTo" value={returnTo} />}
      {challenge.kind === "turnstile" && (
        <input type="hidden" name="captchaToken" value={captchaToken ?? ""} />
      )}
      {fields.map((field) =>
        field === "email" ? (
          <div className="form-field" key={field}>
            <label htmlFor={id + "-email"}>Email</label>
            <input
              id={id + "-email"}
              name="email"
              type="email"
              autoFocus={focusEmail}
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              required
              maxLength={254}
              autoComplete="email"
              aria-invalid={!!state.fieldErrors?.email}
              aria-describedby={
                state.fieldErrors?.email ? id + "-email-error" : undefined
              }
            />
            {state.fieldErrors?.email && (
              <p id={id + "-email-error"} className="field-error">
                {state.fieldErrors.email}
              </p>
            )}
          </div>
        ) : (
          <PasswordField
            key={field}
            id={id + "-" + field}
            name={field}
            newPassword={newPassword}
            error={state.fieldErrors?.[field]}
          />
        ),
      )}
      {challenge.kind === "turnstile" && (
        <AuthChallenge
          siteKey={challenge.siteKey}
          onToken={setCaptchaToken}
          resetKey={resetKey}
        />
      )}
      {!pending && state.status !== "idle" && (
        <div
          ref={summary}
          tabIndex={-1}
          role={state.status === "error" ? "alert" : "status"}
          className={`form-message ${state.status}`}
        >
          {state.message ??
            (state.status === "error"
              ? "Please check the fields above."
              : "Done.")}
          {fields.map(
            (field) =>
              state.fieldErrors?.[field] && (
                <a key={field} href={"#" + id + "-" + field}>
                  {labels[field]}
                </a>
              ),
          )}
          {state.status === "error" && !state.fieldErrors && retry}
        </div>
      )}
      {pending && (
        <span className="sr-only" role="status">
          Please wait…
        </span>
      )}
      <button
        type="submit"
        aria-busy={pending}
        className="button button-primary primary-action"
        disabled={
          pending ||
          cooldown > 0 ||
          (challenge.kind === "turnstile" && !captchaToken)
        }
      >
        {pending
          ? "Please wait…"
          : cooldown
            ? `Try again in ${cooldown}s`
            : label}
      </button>
    </form>
  );
}
