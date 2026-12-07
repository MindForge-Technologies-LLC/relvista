#!/bin/sh
# Background work (outgoing email, task reminders, report digests, mailbox sync). On Cloudflare a Cron
# Trigger does this (worker.mjs); here it is a loop calling the same /api/jobs/run sweep every 5 minutes.
set -u
sleep 30
while true; do
  node scripts/run-jobs.mjs || echo "scheduler: sweep reported failures (see above)"
  sleep "${RELVISTA_JOB_INTERVAL_SECONDS:-300}"
done
