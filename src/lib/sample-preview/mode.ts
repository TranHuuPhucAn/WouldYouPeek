/** Only trusted deployment metadata selects the database-free experience. */
export function isSamplePreview(
  environment = process.env.VERCEL_ENV,
  branch = process.env.VERCEL_GIT_COMMIT_REF,
) {
  return (
    environment === "preview" &&
    !!branch?.trim() &&
    branch !== "main" &&
    branch !== "dev" &&
    !branch.startsWith("login/")
  );
}
