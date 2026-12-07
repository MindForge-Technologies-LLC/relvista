import { validJobAuthorization } from "@/lib/job-auth";
import {
  environmentIdentity,
  environmentProblems,
} from "@/lib/release-environment";
import { databaseHealth, unscoped } from "@/lib/db/client";
import { operationalError } from "@/lib/operational-error";

/**
 * What is deployed here, and what it is configured to do.
 *
 * `/api/health` is public and therefore says almost nothing. This one is
 * behind the scheduler's authorization, so it can answer the question an
 * operator actually has during an incident: which release, against which
 * schema, in which mode, with which capabilities switched on.
 *
 * It reports modes and booleans, never key values. "Stripe is in test mode"
 * and "there is no job secret" are what you need to know; the secrets
 * themselves are not, and a diagnostic endpoint that leaks them is a worse
 * problem than the one it was added to solve.
 */
export const dynamic = "force-dynamic";
export async function GET(request: Request) {
  if (!validJobAuthorization(request.headers.get("authorization")))
    return new Response("Unauthorized", { status: 401 });
  const problems = environmentProblems(process.env);
  let migrations: number | null = null;
  // "current", or "ahead" when the database has migrations this build has not
  // seen. Null when the check threw, which `problems` already says.
  let schema: Awaited<ReturnType<typeof databaseHealth>> | null = null;
  try {
    schema = await databaseHealth();
  } catch (error) {
    operationalError("readiness_failed", error);
    problems.push("Runtime database or release schema verification failed.");
  }
  try {
    // Read separately from the health check: when the schema and the artifact
    // disagree, the count is the first thing worth knowing, and the health
    // check has already thrown by then.
    migrations = await unscoped.appliedMigrationCount();
  } catch (error) {
    operationalError("readiness_manifest_failed", error);
  }
  return Response.json(
    {
      status: problems.length ? "blocked" : "ready",
      ...environmentIdentity(process.env),
      appliedMigrations: migrations,
      schema,
      problems,
    },
    {
      status: problems.length ? 503 : 200,
      headers: { "Cache-Control": "private, no-store" },
    },
  );
}
