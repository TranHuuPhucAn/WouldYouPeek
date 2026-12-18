import type { ReplacementConfirmation } from "@/contracts/session";
export function setReplacementHeaders(
  rpc: { setHeader(name: string, value: string): unknown },
  replacement: ReplacementConfirmation,
) {
  rpc.setHeader("x-replace-session", replacement.replaceSessionId);
  if (replacement.rememberReplacement)
    rpc.setHeader("x-remember-replacement", "true");
}
