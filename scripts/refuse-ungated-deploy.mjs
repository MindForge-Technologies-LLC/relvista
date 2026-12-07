/**
 * Superseded on 17 November 2026 by scripts/auto-deploy.mjs (`npm run
 * deploy:auto`), which gates and deploys instead of refusing. Kept so the old
 * dashboard command still works until it is switched.
 *
 * The deploy command for Cloudflare Workers Builds. It deploys nothing.
 *
 * Three production outages have the same shape: code reached production ahead
 * of the migrations it needed, and every route touching the new table returned
 * 500. The repository answered that with a gate — `npm run deploy` verifies the
 * target database against the artifact's schema digest and refuses a mismatch —
 * and then the gate was never reached, because the dashboard deploys with a
 * bare `npx wrangler deploy`. Every one of those outages shipped through this
 * command.
 *
 * The build above this step still runs, so a push still reports whether the
 * project compiles. What it no longer does is publish.
 *
 * Production goes out through `.github/workflows/release.yml`: it runs CI,
 * publishes the artifact CI built, requires `main` for production, and takes
 * its secrets from a GitHub environment where they can be reviewed. The gate
 * needs a connection to the target database, and giving a build container a
 * production credential to satisfy a check is not an improvement on skipping
 * the check.
 *
 * To deploy by hand, from a checkout with the release environment set:
 *
 *     npm run deploy
 *
 * If you are reading this because a deploy did not happen: that is the intended
 * behaviour, not a failure to configure something.
 *
 * ## Why it exits 0
 *
 * For its first day this exited 1, so that nobody could mistake a build for a
 * release. What it did instead was make every push red. On 14 November the
 * owner pushed a documentation commit, saw a column of failures and reported
 * that all the builds were failing — reasonably, because that is what a red
 * build says. Nothing was wrong: each had compiled and stopped here.
 *
 * A signal that is red whether or not anything is wrong carries no
 * information, and it hides the one case that matters. The lockfile failure
 * of 13 November was a build that genuinely did not compile; under an
 * always-red guard it would have looked like every other push. So the colour
 * now belongs to the build step alone: green means this commit compiles, red
 * means it does not.
 *
 * What green does *not* mean is "live". That is the trade, made on purpose,
 * and the message below says it in capitals. What is actually serving is
 * `release` on `/api/health`, never the colour of a build.
 */
console.log(
  [
    "",
    "================================================================",
    "  NOT DEPLOYED. This build compiled; nothing was published.",
    "================================================================",
    "",
    "A push builds but never releases. Workers Builds would run a bare",
    "`npx wrangler deploy`, which skips the migration gate, and code has",
    "reached production ahead of its schema three times that way; the",
    "incidents are in STATUS.md.",
    "",
    "To release: the 'Guarded CRM release' workflow (Actions -> Guarded",
    "CRM release -> Run workflow -> production), or `npm run deploy` from",
    "a checkout with the release environment configured. docs/RUNBOOK.md",
    "section 2 has the order, and what to do until that environment is",
    "complete.",
    "",
    "What is live right now is the `release` field of /api/health, not",
    "the colour of this build.",
    "",
  ].join("\n"),
);
