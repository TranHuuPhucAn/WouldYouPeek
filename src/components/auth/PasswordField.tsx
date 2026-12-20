"use client";

import { useState } from "react";
import Link from "next/link";
import { passwordRequirements } from "@/lib/auth/credential-rules";
import {
  NEW_PASSWORD_HINT,
  NEW_PASSWORD_MIN_LENGTH,
  PASSWORD_MAX_LENGTH,
} from "@/contracts/auth";

export function PasswordField({
  id,
  name,
  newPassword,
  error,
}: {
  id: string;
  name: "password" | "confirmPassword";
  newPassword: boolean;
  error?: string;
}) {
  const [value, setValue] = useState("");
  const [visible, setVisible] = useState(false);
  const confirm = name === "confirmPassword";
  const label = confirm
    ? "Confirm password"
    : newPassword
      ? "New password"
      : "Password";
  const guidance = newPassword && !confirm;
  return (
    <div className="form-field">
      <div className="password-label">
        <label htmlFor={id}>{label}</label>
        {!newPassword && <Link href="/forgot-password">Forgot password?</Link>}
      </div>
      <div className="password-control">
        <input
          id={id}
          name={name}
          type={visible ? "text" : "password"}
          value={value}
          onChange={(event) => setValue(event.target.value)}
          required
          minLength={newPassword ? NEW_PASSWORD_MIN_LENGTH : undefined}
          maxLength={PASSWORD_MAX_LENGTH}
          autoComplete={newPassword ? "new-password" : "current-password"}
          aria-invalid={!!error}
          aria-describedby={
            error ? id + "-error" : guidance ? id + "-hint" : undefined
          }
        />
        <button
          type="button"
          aria-label={
            confirm
              ? "Show password confirmation"
              : "Show " + label.toLowerCase()
          }
          aria-pressed={visible}
          aria-controls={id}
          onClick={() => setVisible(!visible)}
        >
          <svg
            aria-hidden="true"
            viewBox="0 0 24 24"
            width="20"
            height="20"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.7"
          >
            <path d="M2 12 Q12 -3 22 12 Q12 27 2 12 Z" />
            <circle cx="12" cy="12" r="3" />
            {visible && <path d="M3 3 21 21" />}
          </svg>
        </button>
      </div>
      {guidance && (
        <>
          <span id={id + "-hint"} className="sr-only">
            {NEW_PASSWORD_HINT}
          </span>
          <ul
            className="password-rules"
            aria-live="polite"
            aria-label="Password requirements"
          >
            {passwordRequirements(value).map(({ label, met }) => (
              <li key={label} data-met={met}>
                <span aria-hidden="true">{met ? "✓" : "○"}</span>
                <span className="sr-only">{met ? "Met " : "Needed "}</span>
                {label}
              </li>
            ))}
          </ul>
        </>
      )}
      {error && (
        <p id={id + "-error"} className="field-error">
          {error}
        </p>
      )}
    </div>
  );
}
