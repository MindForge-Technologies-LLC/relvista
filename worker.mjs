/**
 * The Worker's entry point: OpenNext's handler, plus a Cron Trigger.
 *
 * ## Why the scheduler lives here now
 *
 * It used to be `.github/workflows/scheduled-jobs.yml`, every fifteen
 * minutes. On a private repository every one of those runs bills at least a
 * minute per job — about 190 minutes a day — so the account's free Actions
 * minutes ran out within days. From then on GitHub refused to start *any*
 * workflow, CI included, and every run showed "startup failure". It also
 * needed `CRM_JOB_ORIGIN` set, which it never was, so for all that cost it
 * delivered nothing.
 *
 * A Cron Trigger costs nothing extra, needs no URL and no second copy of the
 * job secret, and runs beside the code it schedules.
 *
 * ## Why it calls itself through a service binding
 *
 * `SELF` is a service binding to this same Worker. Each batch therefore runs
 * as a separate request with its own CPU budget, exactly as the GitHub job's
 * HTTP calls did, instead of the whole sweep competing for one cron
 * invocation's CPU limit. The route, its auth and its batching are unchanged:
 * `/api/jobs/run` with `CRM_JOB_SECRET`.
 *
 * Without `CRM_JOB_SECRET` the cron logs that it skipped and does nothing, the
 * same 503 the route would give.
 */
// The built OpenNext worker. Present after `npm run build`; wrangler bundles
// this file, so it is never imported by Next.js or the type checker.
import handler from "./.open-next/worker.js";
import { sweep } from "./scripts/lib/sweep.mjs";

export {
  DOQueueHandler,
  DOShardedTagCache,
  BucketCachePurge,
} from "./.open-next/worker.js";

/**
 * The canonical host. Page requests that arrive on the workers.dev origin are
 * sent here with a 308, so old links, bookmarks and Google's existing index
 * follow to the custom domain (attached 20 Nov 2026).
 *
 * `/api/*` is deliberately not redirected: webhook senders (Stripe, the mail
 * providers) and API clients configured with the old URL do not follow
 * redirects, and a 308 to them is a silently dropped event. Those move when
 * their configuration is updated, not by redirect.
 */
// CANONICAL_HOST in wrangler vars overrides it; the public export (scripts/oss-export.mjs) sets the default to
// null, so a self-hosted Worker redirects nowhere unless its operator sets CANONICAL_HOST.
const CLOUD_CANONICAL_HOST = null;

function redirectToCanonical(request, env) {
  const CANONICAL_HOST = env?.CANONICAL_HOST || CLOUD_CANONICAL_HOST;
  if (!CANONICAL_HOST) return null;
  const url = new URL(request.url);
  if (!url.hostname.endsWith(".workers.dev")) return null;
  if (url.pathname.startsWith("/api/")) return null;
  if (request.method !== "GET" && request.method !== "HEAD") return null;
  url.hostname = CANONICAL_HOST;
  url.protocol = "https:";
  url.port = "";
  return Response.redirect(url.toString(), 308);
}

const worker = {
  fetch(request, env, ctx) {
    return redirectToCanonical(request, env) ?? handler.fetch(request, env, ctx);
  },

  async scheduled(controller, env) {
    const secret = env.CRM_JOB_SECRET;
    if (!secret || secret.length < 32) {
      console.log(
        JSON.stringify({ event: "scheduler_skipped", reason: "CRM_JOB_SECRET is not set" }),
      );
      return;
    }
    if (!env.SELF) {
      console.log(
        JSON.stringify({ event: "scheduler_skipped", reason: "SELF service binding missing" }),
      );
      return;
    }
    // The host is irrelevant to a service binding; the site URL keeps logs
    // and any absolute links the route builds pointing at the real origin.
    const origin = env.NEXT_PUBLIC_SITE_URL || "https://scheduler.internal";
    const summary = await sweep({
      call: (task, after) =>
        env.SELF.fetch(
          new Request(
            `${origin}/api/jobs/run?task=${task}&after=${after}`,
            { method: "POST", headers: { Authorization: `Bearer ${secret}` } },
          ),
        ),
    });
    console.log(
      JSON.stringify({ event: "scheduler_run", cron: controller.cron, ...summary }),
    );
    // A thrown error marks this cron invocation failed in the dashboard and
    // in Workers Logs, which is where a failed tenant should be visible.
    if (summary.failures > 0)
      throw new Error(`Scheduled sweep: ${summary.failures} workspace(s) failed`);
  },
};

export default worker;
