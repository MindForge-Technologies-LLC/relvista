// A bounded scheduled sweep, run by hand against any origin. The normal
// schedule is the Worker's own Cron Trigger (worker.mjs); both use the same
// sweep. Nonzero exit makes a failed tenant visible instead of reporting a
// green run with silently skipped work.
import { sweep } from "./lib/sweep.mjs";

const origin = process.env.CRM_JOB_ORIGIN,
  secret = process.env.CRM_JOB_SECRET;
if (!origin || !secret)
  throw new Error("Set CRM_JOB_ORIGIN and CRM_JOB_SECRET");

const summary = await sweep({
  call: (task, after) => {
    const url = new URL("/api/jobs/run", origin);
    url.searchParams.set("after", String(after));
    url.searchParams.set("task", task);
    return fetch(url, {
      method: "POST",
      headers: { Authorization: `Bearer ${secret}` },
      signal: AbortSignal.timeout(task === "mailboxes" ? 180000 : 120000),
    });
  },
  log: (line) => console.log(JSON.stringify(line)),
});
if (summary.failures > 0) process.exitCode = 1;
