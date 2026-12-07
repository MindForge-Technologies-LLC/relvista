import { Pool, type PoolClient } from "pg";
import { tagged, type Sql } from "@/db/tagged";

/**
 * Connections for the database tests.
 *
 * ## Two roles, deliberately
 *
 *   `migrator` owns the tables and is used to seed fixtures and to assert
 *   what is really in them, independent of any policy.
 *
 *   `app` is the role the application uses. It owns nothing and has no
 *   BYPASSRLS, so row-level security applies to it — which is the only way
 *   a test of row-level security proves anything. Running these as a
 *   superuser would pass whatever the policies said.
 *
 * ## Why `pg` here and not the serverless driver
 *
 * `@neondatabase/serverless` speaks to Neon's WebSocket proxy and cannot
 * reach a plain local Postgres. `lib/db/client.ts` picks its driver by host
 * for exactly that reason; these tests run against the local cluster, so
 * they get `pg`. The SQL, the policies and the transaction semantics under
 * test are identical either way — what differs is the transport, which is
 * Neon's code rather than ours.
 */

const HOST = process.env.PGHOST ?? "127.0.0.1";
const PORT = Number(process.env.PGPORT ?? 5434);
const DB = process.env.PGDATABASE ?? "salescrm_test";

function pool(user: string) {
  return new Pool({
    host: HOST,
    port: PORT,
    database: DB,
    user,
    password: "dev",
    max: 4,
  });
}

const migratorPool = pool("crm_migrator");
const appPool = pool("crm_runtime");

export const migrator: Sql = tagged(migratorPool);
export const app: Sql = tagged(appPool);
export type { Sql };

/** Runs `fn` with the transaction scoped to one organisation, as the app. */
export async function asOrg<T>(orgId: number | null, fn: (tx: Sql) => Promise<T>): Promise<T> {
  const client: PoolClient = await appPool.connect();

  try {
    await client.query("BEGIN");
    // `true` makes it transaction-local, so it cannot leak to whoever
    // borrows this pooled connection next.
    await client.query("SELECT set_config('app.current_org_id', $1, true)", [
      orgId === null ? "" : String(orgId),
    ]);

    const result = await fn(tagged(client));
    await client.query("COMMIT");
    return result;
  } catch (error) {
    /*
     * A refused statement has already aborted the transaction, and the
     * rollback can itself fail on a dead connection. Either way the original
     * error is the one the test is asserting on, so it has to survive
     * cleanup — a throwing rollback would replace it.
     */
    await client.query("ROLLBACK").catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}

/** Empties every tenant table. Order matters only for the foreign keys. */
export async function truncateAll() {
  await migrator`
    TRUNCATE notification_reads, notifications, company_scores,
             forecast_targets, invitations, tasks, activities, deals, contacts,
             companies, pipeline_stages, pipelines, memberships, users,
             organisations
    RESTART IDENTITY CASCADE`;
}

export async function closeAll() {
  await Promise.all([migratorPool.end(), appPool.end()]);
}
