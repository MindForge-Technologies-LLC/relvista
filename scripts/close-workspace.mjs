/** Controlled operator-only erasure. No DELETE grants are added to runtime.
 * Dry-run by default. Execution requires a recorded owner request, canceled
 * billing, an exact slug confirmation and a separately supplied privileged URL.
 * Shared user identities remain because they can belong to other workspaces.
 */
import pg from "pg";
const org = Number(process.env.CLOSURE_ORG_ID);
if (!Number.isSafeInteger(org) || org < 1 || !process.env.CLOSURE_DATABASE_URL)
  throw Error("Set CLOSURE_ORG_ID and CLOSURE_DATABASE_URL.");
const client = new pg.Client({
  connectionString: process.env.CLOSURE_DATABASE_URL,
});
const quote = (value) => '"' + value.replaceAll('"', '""') + '"';
await client.connect();
try {
  await client.query("BEGIN ISOLATION LEVEL SERIALIZABLE");
  const role = (await client.query("SELECT current_user AS name")).rows[0];
  if (role.name === "crm_runtime")
    throw Error(
      "Use a separately authorized operator role, never crm_runtime.",
    );
  const workspace = (
    await client.query(
      "SELECT id,slug FROM organisations WHERE id=$1 FOR UPDATE",
      [org],
    )
  ).rows[0];
  if (!workspace) throw Error("Workspace not found.");
  await client.query("SELECT set_config('app.current_org_id',$1,true)", [
    String(org),
  ]);
  const request = (
    await client.query(
      "SELECT r.id FROM closure_requests r JOIN memberships m ON m.org_id=r.org_id AND m.user_id=r.requested_by WHERE r.org_id=$1 AND r.status='requested' AND m.role='owner' AND m.deleted_at IS NULL FOR UPDATE OF r",
      [org],
    )
  ).rows[0];
  if (!request)
    throw Error("No pending request from a current workspace owner.");
  const subscription = (
    await client.query(
      "SELECT status,stripe_subscription_id FROM subscriptions WHERE org_id=$1 FOR UPDATE",
      [org],
    )
  ).rows[0];
  if (
    subscription?.stripe_subscription_id &&
    !["canceled", "incomplete_expired"].includes(subscription.status)
  )
    throw Error(
      "Cancel and reconcile the provider subscription before erasure.",
    );
  const tables = (
    await client.query(
      "SELECT c.relname AS name FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace JOIN pg_attribute a ON a.attrelid=c.oid AND a.attname='org_id' AND NOT a.attisdropped WHERE n.nspname='public' AND c.relkind='r' ORDER BY c.relname",
    )
  ).rows.map((r) => r.name);
  const edges = (
    await client.query(
      "SELECT child.relname AS child,parent.relname AS parent FROM pg_constraint f JOIN pg_class child ON child.oid=f.conrelid JOIN pg_class parent ON parent.oid=f.confrelid WHERE f.contype='f' AND child.relnamespace='public'::regnamespace AND parent.relnamespace='public'::regnamespace AND f.conrelid<>f.confrelid",
    )
  ).rows;
  const remaining = new Set(tables),
    order = [];
  while (remaining.size) {
    const next = [...remaining].find(
      (t) => !edges.some((e) => e.parent === t && remaining.has(e.child)),
    );
    if (!next)
      throw Error(
        "Schema contains a dependency cycle; manual review required.",
      );
    order.push(next);
    remaining.delete(next);
  }
  const counts = {};
  for (const table of order)
    counts[table] = (
      await client.query(
        `SELECT count(*)::text AS n FROM ${quote(table)} WHERE org_id=$1`,
        [org],
      )
    ).rows[0].n;
  const execute = process.argv.includes("--execute");
  if (execute) {
    if (process.env.CLOSURE_CONFIRM_SLUG !== workspace.slug)
      throw Error(
        "CLOSURE_CONFIRM_SLUG must exactly match the reviewed workspace.",
      );
    if (
      process.env.CLOSURE_BACKUP_REFERENCE?.trim().length < 8 ||
      !process.env.CLOSURE_BACKUP_REFERENCE
    )
      throw Error(
        "Record a recoverable backup/retention reference before execution.",
      );
    for (const table of order)
      await client.query(`DELETE FROM ${quote(table)} WHERE org_id=$1`, [org]);
    await client.query("DELETE FROM organisations WHERE id=$1", [org]);
    await client.query("COMMIT");
  } else await client.query("ROLLBACK");
  // This receipt contains no customer records. Save it in the restricted
  // operations ledger; backups expire separately under the retention policy.
  console.log(
    JSON.stringify(
      {
        executed: execute,
        orgId: org,
        requestId: request.id,
        at: new Date().toISOString(),
        counts,
        sharedIdentitiesRetained: true,
      },
      null,
      2,
    ),
  );
} catch (error) {
  await client.query("ROLLBACK").catch(() => {});
  console.error(error instanceof Error ? error.message : "Closure failed");
  process.exitCode = 1;
} finally {
  await client.end();
}
