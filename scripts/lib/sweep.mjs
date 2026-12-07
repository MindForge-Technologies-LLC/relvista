/**
 * One scheduler sweep: page through every workspace for each task, through
 * `/api/jobs/run`, until the cursor runs out.
 *
 * Shared by the Worker's own Cron Trigger (`worker.mjs`, the normal path) and
 * `scripts/run-jobs.mjs` (by hand, against any origin), so the two cannot
 * drift. `call(task, after)` returns the route's Response; how it reaches the
 * route — a service binding or a public URL — is the caller's business.
 *
 * Each batch is its own request, so each gets its own CPU budget: the cron
 * invocation itself only waits on I/O, which is what keeps this inside the
 * Workers free plan's per-invocation CPU limit as well as the paid one.
 */
export const SWEEP_TASKS = ["deliveries", "mailboxes"];
export const MAX_BATCHES = 1000;

export async function sweep({ call, tasks = SWEEP_TASKS, log = () => {} }) {
  const summary = { processed: 0, sent: 0, failures: 0, batches: 0 };
  for (const task of tasks) {
    let after = 0;
    for (let batch = 0; ; batch++) {
      if (batch >= MAX_BATCHES) throw new Error("Sweep exceeds batch budget");
      const response = await call(task, after);
      if (!response.ok) throw new Error(`Scheduler HTTP ${response.status} on ${task}`);
      const result = await response.json();
      summary.batches += 1;
      summary.processed += result.processed;
      summary.sent += result.sent ?? 0;
      summary.failures += result.failures.length;
      log({ task, processed: result.processed, sent: result.sent ?? 0, failed: result.failures.length });
      if (result.nextCursor === null) break;
      after = result.nextCursor;
    }
  }
  return summary;
}
