/** Log only allowlisted fields. Exception messages, stacks, headers, URLs and
 * action arguments may contain tokens, database parameters or customer data. */
export function operationalError(
  event: string,
  error: unknown,
  context: { route?: string; method?: string; kind?: string } = {},
) {
  const digest =
    typeof error === "object" &&
    error !== null &&
    "digest" in error &&
    typeof error.digest === "string" &&
    /^[a-zA-Z0-9_-]{1,80}$/.test(error.digest)
      ? error.digest
      : undefined;
  const sqlCode =
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    typeof error.code === "string" &&
    /^[0-9A-Z]{5}$/.test(error.code)
      ? error.code
      : undefined;
  console.error(
    JSON.stringify({
      event,
      at: new Date().toISOString(),
      release: process.env.CRM_BUILD_SHA ?? "development",
      digest,
      sqlCode,
      ...context,
    }),
  );
}
