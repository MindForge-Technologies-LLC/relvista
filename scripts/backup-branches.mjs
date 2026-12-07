/**
 * A daily backup that this plan can actually take: a dated branch.
 *
 * The first version of this job took Neon snapshots. It never took one. The
 * free plan allows a single manual snapshot, the one made by hand on
 * 13 November held the slot, and every later attempt was refused with
 * `snapshots limit exceeded` — found on 14 November, by trying to take one
 * before a release. (It also sent the snapshot's name in a request body that
 * endpoint ignores, so it could not have pruned what it made either.)
 *
 * A branch is the same thing for this purpose: the parent's data frozen at one
 * moment, copy-on-write, restorable in minutes. The plan allows ten of them.
 * Created without a compute endpoint, a branch costs storage only for what
 * production has changed since.
 *
 * ## What this protects against, and what it does not
 *
 * A bad migration, a bad deploy, a bulk mistake, a bug that corrupts rows:
 * yes, back to any of the last few days. Losing the Neon project or the
 * account: no. Every branch lives inside the thing that was lost. That is what
 * the encrypted dump beside this job is for (`scripts/backup-dump.sh`).
 *
 * ## The rules it keeps
 *
 * - **Create before pruning, always.** A failed create followed by a
 *   successful prune is how a backup schedule quietly becomes no backups.
 * - **Only ever delete what it made.** A branch is this job's to delete when
 *   its name is exactly `auto-YYYY-MM-DD`, its parent is the production
 *   branch, and it is neither the default branch nor protected. A branch
 *   somebody took by hand before doing something frightening is never touched,
 *   whatever it is called.
 * - **Never make room by deleting.** If the project is at its branch limit,
 *   this fails and says which branches are in the way. Choosing which of
 *   somebody else's branches to remove is not a decision for a cron job.
 * - **Running twice is harmless.** Today's branch already existing is success.
 */
import { pathToFileURL } from "node:url";

export const PREFIX = "auto-";
const AUTOMATIC = /^auto-\d{4}-\d{2}-\d{2}$/;

/**
 * Decides what to do, from the branch list alone. No network, so that every
 * rule above can be tested without a Neon project to test it on.
 *
 * `problems` non-empty means do nothing at all.
 */
export function planBackup({ branches, parentId, today, keep, limit }) {
  const problems = [];
  const parent = branches.find((branch) => branch.id === parentId);
  if (!parent) problems.push(`Branch ${parentId} is not in this project.`);

  const name = `${PREFIX}${today}`;
  const mine = branches
    .filter(
      (branch) =>
        AUTOMATIC.test(branch.name ?? "") &&
        branch.parent_id === parentId &&
        branch.default !== true &&
        branch.primary !== true &&
        branch.protected !== true,
    )
    // Newest first, by the date in the name: that is the day the backup is
    // *of*, and unlike `created_at` it cannot be changed by a restore.
    .sort((a, b) => (a.name < b.name ? 1 : a.name > b.name ? -1 : 0));

  const exists = branches.some((branch) => branch.name === name);
  const create = exists ? null : name;
  if (create && branches.length >= limit) {
    const others = branches
      .filter((branch) => !mine.includes(branch) && branch.id !== parentId)
      .map((branch) => branch.name);
    problems.push(
      `The project has ${branches.length} of ${limit} branches, so today's backup cannot be created. ` +
        `Not made by this job: ${others.length ? others.join(", ") : "none"}. ` +
        "Delete one of those, or lower BACKUP_KEEP_DAYS.",
    );
  }

  // What will exist once today's is created, newest first; everything past
  // `keep` goes. Today's is never in the list to delete.
  const after = [name, ...mine.map((b) => b.name).filter((n) => n !== name)];
  const expired = new Set(after.slice(keep));
  const remove = problems.length
    ? []
    : mine.filter((branch) => expired.has(branch.name));

  return { name, create, remove, kept: after.slice(0, keep), problems };
}

async function main() {
  const API = "https://console.neon.tech/api/v2";
  const key = process.env.NEON_API_KEY;
  const project = process.env.NEON_PROJECT_ID;
  const parentId = process.env.NEON_BRANCH_ID;
  const keep = Number(process.env.BACKUP_KEEP_DAYS ?? 7);
  const limit = Number(process.env.NEON_BRANCH_LIMIT ?? 10);

  if (!key || !project || !parentId) {
    console.error(
      "Set NEON_API_KEY, NEON_PROJECT_ID and NEON_BRANCH_ID. Nothing was done.",
    );
    process.exit(2);
  }
  // Seven dailies plus production leaves two of the plan's ten free for a
  // restore drill and a hand-made branch. More than that and the job would
  // starve the very restore it exists to make possible.
  if (!Number.isInteger(keep) || keep < 1 || keep > 7) {
    console.error("BACKUP_KEEP_DAYS must be a whole number of days, 1-7.");
    process.exit(2);
  }

  async function neon(path, init = {}) {
    const response = await fetch(`${API}${path}`, {
      ...init,
      headers: {
        authorization: `Bearer ${key}`,
        "content-type": "application/json",
        ...init.headers,
      },
      signal: AbortSignal.timeout(30000),
    });
    const body = await response.text();
    if (!response.ok)
      // The body can name the project. The status and path are enough to act on.
      throw Error(
        `${init.method ?? "GET"} ${path.replace(project, "<project>")} failed: HTTP ${response.status}`,
      );
    return body ? JSON.parse(body) : null;
  }

  const list = async () =>
    (await neon(`/projects/${project}/branches`))?.branches ?? [];

  const today = new Date().toISOString().slice(0, 10);
  const plan = planBackup({
    branches: await list(),
    parentId,
    today,
    keep,
    limit,
  });
  if (plan.problems.length) {
    for (const problem of plan.problems) console.error(problem);
    process.exit(1);
  }

  if (plan.create) {
    // No `endpoints`: a branch with no compute cannot be connected to, cannot
    // be written to, and costs nothing to keep idle.
    await neon(`/projects/${project}/branches`, {
      method: "POST",
      body: JSON.stringify({ branch: { parent_id: parentId, name: plan.create } }),
    });
  }

  // Believe the list, not the 201. Pruning on the strength of a response that
  // was accepted and then failed is the mistake this whole file is about.
  const made = (await list()).find((branch) => branch.name === plan.name);
  if (!made || made.parent_id !== parentId) {
    console.error(`${plan.name} is not present after creating it. Nothing was pruned.`);
    process.exit(1);
  }
  console.log(
    `${plan.name} ${plan.create ? "created" : "already existed"} at ${made.parent_lsn ?? "unknown LSN"}`,
  );

  for (const branch of plan.remove) {
    await neon(`/projects/${project}/branches/${branch.id}`, { method: "DELETE" });
    console.log(`${branch.name} removed (older than ${keep} days)`);
  }
  console.log(`kept: ${plan.kept.join(", ")}`);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href)
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : "Backup failed.");
    process.exit(1);
  });
