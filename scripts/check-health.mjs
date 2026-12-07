// Run from an external scheduler; a nonzero exit must notify its operator.
try {
  const url = new URL(process.env.HEALTH_URL ?? "");
  if (
    !["https:", "http:"].includes(url.protocol) ||
    url.username ||
    url.password
  )
    throw new Error("Use an HTTP(S) HEALTH_URL without credentials.");
  const response = await fetch(url, {
    signal: AbortSignal.timeout(10000),
    redirect: "error",
    cache: "no-store",
  });
  const body = await response.json();
  if (response.status !== 200 || body.status !== "ok")
    throw new Error("Health endpoint reports degradation.");
  if (
    process.env.EXPECTED_RELEASE &&
    body.release !== process.env.EXPECTED_RELEASE
  )
    throw new Error("Unexpected deployed release.");
  // Not a failure: the build serves while the database is ahead of it, which
  // is every release between its migration and its deploy. But a release left
  // there looks exactly like one that finished unless something says so, and
  // this runs every fifteen minutes.
  if (body.schema === "ahead")
    console.log(
      "::warning title=Database ahead of the deployed build::Migrations have been applied that the live build does not know. Expected during a release; finish the release if this persists.",
    );
  console.log("Health check passed.");
} catch (error) {
  console.error(
    error instanceof Error ? error.message : "Health check failed.",
  );
  process.exitCode = 1;
}
