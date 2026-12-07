import { readFileSync } from "node:fs";
try {
  const record = JSON.parse(
    readFileSync(".open-next/crm-release.json", "utf8"),
  );
  const origin = new URL(process.env.NEXT_PUBLIC_SITE_URL ?? "");
  if (origin.protocol !== "https:" || origin.username || origin.password)
    throw Error("Use an HTTPS release origin.");
  const health = await fetch(new URL("/api/health", origin), {
    redirect: "error",
    cache: "no-store",
    signal: AbortSignal.timeout(15000),
  });
  const data = await health.json();
  if (
    !health.ok ||
    data.status !== "ok" ||
    data.release !== record.commit ||
    data.build !== record.sourceDigest ||
    // The build tolerates a database that is ahead of it, but the artifact
    // just released should not be the one that finds it so: that means the
    // wrong artifact went out, or a migration landed that nothing here knows.
    data.schema === "ahead"
  )
    throw Error(
      "Deployed health/release does not match the approved artifact.",
    );
  const ready = await fetch(new URL("/api/ops/readiness", origin), {
    headers: { Authorization: `Bearer ${process.env.CRM_JOB_SECRET ?? ""}` },
    redirect: "error",
    cache: "no-store",
    signal: AbortSignal.timeout(15000),
  });
  const result = await ready.json();
  if (!ready.ok || result.environment !== process.env.CRM_ENVIRONMENT)
    throw Error(
      "Runtime configuration check failed. Inspect protected readiness output with an operator credential.",
    );
  console.log(
    "Release smoke passed: matching build, schema, runtime role and release configuration. Signed-in workflow acceptance remains separate.",
  );
} catch {
  console.error(
    "Release smoke failed. Check deployment, runtime secrets and schema; do not send customer traffic until resolved.",
  );
  process.exitCode = 1;
}
