import { isScenarioId } from "@/lib/scenario-id";

export const confirmationPage = "/auth/confirm-email";
export const verificationScenarioCookie = (viewerId: string) =>
  `wyp-verify-scenario-${viewerId}`;

/** An already-issued signup email may point to a different Scenario. */
export function rememberVerificationScenario(
  viewerId: string,
  scenarioId: string,
) {
  if (!isScenarioId(scenarioId)) return;
  try {
    document.cookie = `${verificationScenarioCookie(viewerId)}=${scenarioId}; Path=${confirmationPage}; Max-Age=3600; SameSite=Lax${location.protocol === "https:" ? "; Secure" : ""}`;
  } catch {
    // The verification form can still send an email carrying this destination.
  }
}
