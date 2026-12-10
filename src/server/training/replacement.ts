export function setReplacementHeaders(
  rpc: { setHeader(name: string, value: string): unknown },
  replacement: { replaceSessionId: string; rememberReplacement?: boolean },
) {
  rpc.setHeader("x-replace-session", replacement.replaceSessionId);
  if (replacement.rememberReplacement)
    rpc.setHeader("x-remember-replacement", "true");
}
