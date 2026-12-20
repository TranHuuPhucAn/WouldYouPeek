import { NEW_PASSWORD_MIN_LENGTH, PASSWORD_MAX_LENGTH } from "@/contracts/auth";

// Supabase Auth's supported symbol set; whitespace alone is not a symbol.
const PASSWORD_SYMBOLS = "!@#$%^&*()_+-=[]{};'\\:\"|<>?,./`~";

export function passwordRequirements(value: string) {
  return [
    {
      label: "8–128 characters",
      met:
        value.length >= NEW_PASSWORD_MIN_LENGTH &&
        value.length <= PASSWORD_MAX_LENGTH,
    },
    { label: "Uppercase", met: /[A-Z]/.test(value) },
    { label: "Lowercase", met: /[a-z]/.test(value) },
    { label: "Number", met: /[0-9]/.test(value) },
    {
      label: "Symbol",
      met: [...value].some((character) => PASSWORD_SYMBOLS.includes(character)),
    },
  ];
}

export function isValidEmail(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.length <= 254 &&
    /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim())
  );
}

export function isValidPassword(
  value: unknown,
  newPassword: boolean,
): value is string {
  return (
    typeof value === "string" &&
    value.length > 0 &&
    value.length <= PASSWORD_MAX_LENGTH &&
    (!newPassword || passwordRequirements(value).every((rule) => rule.met))
  );
}
