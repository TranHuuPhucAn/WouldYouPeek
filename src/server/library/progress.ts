import { isProgress } from "@/contracts/progress";
import { ApiError } from "@/server/http";

export function readProgress(params: URLSearchParams) {
  const value = params.get("progress");
  if (value === null) return undefined;
  if (!isProgress(value) || params.has("untouched"))
    throw new ApiError("INVALID_REQUEST", "Choose a valid progress filter.");
  return value;
}
