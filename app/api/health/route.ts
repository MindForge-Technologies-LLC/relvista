import { operationalError } from "@/lib/operational-error";
import { databaseHealth } from "@/lib/db/client";

/**
 * Something an uptime check can point at.
 *
 * Before this there was no way to learn the site was broken other than
 * somebody using it and saying so. "The Worker responds" and "the Worker
 * can serve correct data" are different questions, and in the incident
 * that prompted this they had different answers: every page rendered
 * perfectly while serving the wrong organisation's rows.
 *
 * So this does not just return 200. It opens a real connection and asks
 * whether the role it connected as is one row-level security applies to —
 * the single condition whose failure is a silent cross-tenant disclosure.
 *
 * ## Why the body says almost nothing
 *
 * It is unauthenticated, because a health check a monitor cannot reach is
 * not a health check. So the response is a word: anything more would be
 * telling strangers about the shape of the database when it is unwell.
 * What went wrong goes to the log, which is not public.
 *
 * ## The one extra word
 *
 * `schema: "ahead"` appears when the database has migrations this build has
 * never seen. That is not unwell — it is the state between migrating and
 * releasing, and the build serves through it (lib/release-health.ts) — so it
 * is a 200 and still `ok`. It is shown because the alternative is that a
 * release abandoned halfway looks identical to one that finished. It says
 * nothing about what the migrations are.
 */
export const dynamic = "force-dynamic";

export async function GET() {
  let schema: Awaited<ReturnType<typeof databaseHealth>>;
  try {
    schema = await databaseHealth();
  } catch (error) {
    operationalError("health_failed", error);
    return Response.json(
      { status: "degraded" },
      { status: 503, headers: { "cache-control": "no-store" } },
    );
  }

  return Response.json(
    {
      status: "ok",
      release: process.env.CRM_BUILD_SHA ?? "development",
      build: process.env.CRM_SOURCE_DIGEST ?? "development",
      ...(schema === "ahead" ? { schema } : {}),
    },
    { status: 200, headers: { "cache-control": "no-store" } },
  );
}
