import "server-only";
import { RUNTIME_UNSAFE_SQL } from "@/db/runtime-safety";
import type { Pool as PgPool, PoolClient, QueryResultRow } from "pg";

/**
 * The database connection, and the only way to reach tenant data.
 *
 * ## Why there is no exported raw query function
 *
 * Every table is behind row-level security keyed on a transaction-local
 * setting. A query run without that setting succeeds and returns nothing — it
 * does not error, it does not warn, it looks exactly like an empty account.
 * That is the failure this module exists to make impossible to write by
 * accident.
 *
 * So the pool is private, and the only exported way to read tenant data is
 * `withOrg`, which opens a transaction, sets the scope, and runs the callback
 * inside it. Wanting the bare client means wanting a function in the schema
 * written for that one question — see `app_resolve_clerk_user` in 0008.
 *
 * ## Two drivers, one API
 *
 * Cloudflare Workers cannot open a raw TCP socket, so `pg` cannot run there.
 * `@neondatabase/serverless` reaches Neon over a WebSocket and is
 * API-compatible with `pg`, which is what makes this tolerable: the driver
 * differs, the query code does not.
 *
 * The converse holds too — the WebSocket driver cannot reach a plain local
 * Postgres, because it expects Neon's proxy at the other end. So the choice
 * is made from the host: Neon gets the serverless driver, anything else gets
 * `pg`. Tests run offline against the local cluster and exercise the same SQL
 * and the same transaction semantics production will.
 *
 * The untested gap is the transport, which is Neon's code rather than ours.
 */

declare global {
  var __pool: PgPool | undefined;
}

function connectionString() {
  /*
   * Trimmed, and quotes stripped.
   *
   * On Workers this arrives as a secret somebody pasted into a prompt, and a
   * pasted value picks up a trailing newline or a pair of quotes easily. The
   * result parses as a URL with the wrong hostname, or not at all, and the
   * failure surfaces a long way from the cause.
   */
  // [\s\S] rather than . with the `s` flag, which needs a newer target.
  const raw = process.env.DATABASE_URL?.trim().replace(
    /^(['"])([\s\S]*)\1$/,
    "$2",
  );
  if (raw) return raw;

  if (process.env.NODE_ENV === "production") {
    throw new Error(
      "DATABASE_URL is not set. Production must not fall back to a local default.",
    );
  }

  // Development convenience, deliberately unreachable in production: a
  // default that silently points somewhere is how a deploy writes to the
  // wrong database.
  const db = process.env.PGDATABASE ?? "salescrm_dev";
  return `postgres://crm_runtime:dev@127.0.0.1:5434/${db}`;
}

/**
 * True inside workerd, false in Node.
 *
 * Two things turn on this, and they are not the same thing: which driver can
 * reach the database at all, and how long a connection is allowed to live.
 */
function onWorkers() {
  return (
    typeof navigator !== "undefined" &&
    navigator.userAgent === "Cloudflare-Workers"
  );
}

function isNeon(url: string) {
  let hostname: string;
  try {
    hostname = new URL(url).hostname;
  } catch {
    /*
     * Loud, not silent.
     *
     * This used to return false, which chose `pg` — and `pg` opens a raw TCP
     * socket, which Workers cannot do at all. So a mistyped connection string
     * became "Worker threw exception" with nothing pointing at the string.
     *
     * The message names the problem and deliberately does not include the
     * value, which is a credential.
     */
    throw new Error(
      "DATABASE_URL is not a valid connection URL. Expected " +
        "postgresql://user:password@host/database — check for stray quotes " +
        "or whitespace if it was pasted.",
    );
  }

  if (hostname.endsWith(".neon.tech")) return true;

  /*
   * Anything else gets `pg`, which cannot run on Workers. Better to say so
   * here than to fail inside the driver on the first query.
   */
  if (onWorkers()) {
    throw new Error(
      `DATABASE_URL points at ${hostname}, which is not a Neon host. ` +
        "Workers cannot open raw TCP sockets, so only the Neon serverless " +
        "driver works here.",
    );
  }

  return false;
}

/*
 * Built on first use, not at import.
 *
 * Connecting when the module loads means `next build` needs a reachable
 * database to collect page configuration, and a container that starts before
 * its database is ready crashes on boot. Neither should be true.
 *
 * This builds one; `pool` decides whether to keep it. On Node a pool is
 * meant to be long-lived, and a pool per call is a pool per query whose
 * connections pile up until Postgres refuses new ones. On Workers the
 * opposite is true — see `withClient`.
 */
function newPool(): PgPool {
  const url = connectionString();
  let created: PgPool;

  if (isNeon(url)) {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { Pool, neonConfig } = require("@neondatabase/serverless");

    /*
     * Workers provide a global WebSocket; Node does not. Requiring `ws`
     * unconditionally would pull a Node-only module into the Workers bundle,
     * so it is loaded only when the global is missing.
     */
    if (typeof WebSocket === "undefined") {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      neonConfig.webSocketConstructor = require("ws");
    }

    created = new Pool({ connectionString: url, max: 10 }) as PgPool;
  } else {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { Pool } = require("pg");
    created = new Pool({ connectionString: url, max: 10 }) as PgPool;
  }

  return created;
}

/*
 * The long-lived pool, for runtimes that can have one.
 *
 * globalThis rather than a module variable because the dev server's hot
 * reload re-evaluates the module, which would leak a pool one edit at a time.
 */
function pool(): PgPool {
  if (globalThis.__pool) return globalThis.__pool;
  globalThis.__pool = newPool();
  return globalThis.__pool;
}

/**
 * Borrows a connection for the duration of `fn`.
 *
 * ## Why Workers get a pool of their own, every request
 *
 * A Neon connection is a WebSocket, and on Cloudflare Workers a WebSocket
 * cannot outlive the request that opened it. The driver's own README is
 * blunt about it: connect, use and close "within a single request handler",
 * and "don't create them in one handler and try to reuse them in another".
 *
 * Caching the pool on globalThis did exactly that, and the symptom was
 * confusing rather than obviously fatal: the first request to reach a fresh
 * isolate built the pool and worked, and the next request to land on that
 * same isolate inherited a socket belonging to a finished request and got
 *
 *   Cannot perform I/O on behalf of a different request.
 *
 * followed by the runtime cancelling the request because the driver then sat
 * waiting on a socket that would never answer. So the page loaded, failed,
 * and loaded again depending on which isolate took the request — which reads
 * like flakiness and is in fact a rule being broken every time.
 *
 * Node keeps the shared pool: there the connection reuse is the point, and
 * none of the above applies.
 */
async function withClient<T>(fn: (client: Tx) => Promise<T>): Promise<T> {
  if (!onWorkers()) {
    const client = await pool().connect();
    try {
      return await fn(client);
    } finally {
      client.release();
    }
  }

  const perRequest = newPool();
  try {
    const client = await perRequest.connect();
    try {
      return await fn(client);
    } finally {
      client.release();
    }
  } finally {
    /*
     * Closed before the response, not after. `ctx.waitUntil` would be the
     * cheaper place for it, but OpenNext does not hand the execution context
     * to code this far down; an awaited close costs a little latency and is
     * the difference between releasing the connection and exhausting Neon's
     * limit. It must not mask a real error, hence the catch.
     */
    await perRequest.end().catch(() => {});
  }
}

/**
 * The one thing row-level security cannot defend itself against.
 *
 * Every tenant table here is `ENABLE` *and* `FORCE` row-level security with
 * a policy on it, and that is worth exactly nothing if the role the
 * application connects as holds `BYPASSRLS` or `SUPERUSER`. Postgres skips
 * every policy for those roles — `FORCE` does not help, because it only
 * closes the separate hole of a table owner reading its own table. The
 * result is a database that looks correctly locked down in every catalogue
 * query and serves every organisation's rows to every request.
 *
 * That is not hypothetical. Production was deployed with `DATABASE_URL`
 * pointing at Neon's `neondb_owner`, which has `rolbypassrls`, so an
 * unscoped read returned both tenants' companies while the same read as
 * `crm_app` returned none. The schema was right the whole time and the
 * isolation suite passed the whole time, because the suite connects as
 * `crm_app` and nothing checked what production actually connected as.
 *
 * So the check moved to where it cannot be skipped: the connection itself,
 * on every scoped transaction. It costs nothing — it rides along in the
 * statement that sets the scope — and it fails closed, because a CRM that
 * cannot prove it is isolating tenants must not serve the request.
 */
/**
 * A distinct type, so this can never be caught by accident.
 *
 * The signed-in shell degrades around a failed sidebar query rather than
 * taking the whole product down for it. That swallowing must never extend
 * to this one: a tenancy failure is the single error that has to stop the
 * request, and "we could not read your teams" and "we cannot prove whose
 * data this is" must not be handled by the same catch.
 */
export class TenantIsolationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "TenantIsolationError";
  }
}

const UNSAFE_ROLE =
  "Unsafe crm_runtime privileges or tenant policies: the role may bypass row-level security, " +
  "own schema objects, or rewrite protected history. Run npm run db:verify. " +
  "Refusing to serve tenant data.";

/*
 * Keyed on the connection string, so pointing DATABASE_URL at a different
 * role re-checks rather than trusting a verdict reached about another one.
 * A failed check is not cached: a transient connection error should be
 * retried, and a corrected URL should start working without a redeploy.
 */
let roleSafety: { url: string; checked: Promise<void> } | undefined;

async function assertRoleIsolates() {
  const url = connectionString();
  if (roleSafety?.url === url) return roleSafety.checked;

  const checked = withClient(async (client) => {
    const { rows } = await client.query<{ unsafe: boolean }>(
      `SELECT ${RUNTIME_UNSAFE_SQL} AS unsafe`,
    );
    // No row means the catalogue did not recognise the current role, which
    // is not a state to guess about.
    if (rows[0]?.unsafe !== false) throw new TenantIsolationError(UNSAFE_ROLE);
    // A healthy connection is insufficient when code was deployed before SQL.
    // Next embeds this expected digest into the artifact at build time.
    //
    // Throws when the database is behind this build or disagrees with it. A
    // database that is only *ahead* passes — see lib/release-health.ts for why
    // refusing that turned every migration into an outage. Which of the two
    // passing states this is does not matter here; `databaseHealth` reports it.
    if (process.env.CRM_SCHEMA_DIGEST) {
      const { verifyReleaseSchema } = await import("@/lib/release-health");
      const manifest = await withClient((client) =>
        client.query<{ filename: string; sha256: string }>(
          "SELECT * FROM app_release_manifest()",
        ),
      );
      verifyReleaseSchema(manifest.rows, process.env.CRM_SCHEMA_DIGEST);
    } else if (process.env.NODE_ENV === "production")
      throw Error("Missing build schema identity");
  });

  roleSafety = { url, checked };
  checked.catch(() => {
    if (roleSafety?.checked === checked) roleSafety = undefined;
  });

  return checked;
}

/** One statement, no tenant scope. See `unscoped` for what may use it. */
async function queryUnscoped<R extends QueryResultRow>(
  sql: string,
  params: unknown[],
) {
  await assertRoleIsolates();
  return withClient((client) => client.query<R>(sql, params));
}

export type Tx = PoolClient;

/**
 * Runs `fn` inside a transaction scoped to one organisation.
 *
 * `set_config(..., true)` is transaction-local, so the scope cannot leak to
 * whoever borrows this pooled connection next — the bug that makes
 * connection-pooled multi-tenancy dangerous when the scope is set per session.
 *
 * `userId` is optional and only needed by policies that ask who is acting,
 * such as somebody editing their own profile.
 */
export async function withOrg<T>(
  orgId: number,
  fn: (tx: Tx) => Promise<T>,
  userId?: number,
  options?: { readOnlySnapshot?: boolean },
): Promise<T> {
  if (!Number.isInteger(orgId) || orgId <= 0) {
    // A non-integer becomes an empty setting and therefore a NULL scope,
    // which reads as "no rows" rather than as the mistake it is.
    throw new Error(`withOrg called with an invalid organisation id: ${orgId}`);
  }

  // Releasing the client, and closing the pool it came from when that pool
  // belongs to this request alone, are `withClient`'s job.
  return withClient(async (client) => {
    try {
      await client.query(
        options?.readOnlySnapshot
          ? "BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY"
          : "BEGIN",
      );

      /*
       * The scope and the proof that the scope means something, in one
       * statement. Checking it here rather than once at startup is what
       * makes it unskippable: every read of a tenant table goes through
       * this transaction, so there is no path that sets a scope without
       * first establishing that policies apply to this role at all.
       */
      const scoped = await client.query<{ unsafe: boolean }>(
        `SELECT set_config('app.current_org_id', $1, true) AS scope,
                ${RUNTIME_UNSAFE_SQL} AS unsafe`,
        [String(orgId)],
      );
      if (scoped.rows[0]?.unsafe !== false)
        throw new TenantIsolationError(UNSAFE_ROLE);
      if (userId !== undefined) {
        await client.query(
          "SELECT set_config('app.current_user_id', $1, true)",
          [String(userId)],
        );
      }

      const result = await fn(client);
      await client.query("COMMIT");
      return result;
    } catch (error) {
      /*
       * The rollback can itself fail if the connection died mid-transaction.
       * Letting that throw would replace the real error — the one explaining
       * what actually went wrong — with a confusing one about cleanup.
       */
      await client.query("ROLLBACK").catch(() => {});
      throw error;
    }
  });
}

/**
 * Is the database reachable, and does it still isolate tenants?
 *
 * Deliberately not the cached `assertRoleIsolates`: a health check whose
 * answer is memoised stops being a health check after the first request.
 * This pays a real round trip every time, which is the point — it is the
 * difference between "the Worker is up" and "the Worker can serve correct
 * data", and those failed separately in the incident this guard exists for.
 *
 * Throws rather than returning false, so the caller cannot accidentally
 * treat a failure as a pass.
 *
 * What it returns is the one distinction between two passing states:
 * `"current"` when the ledger is exactly this build's, `"ahead"` when the
 * database also has migrations this build has never seen. Both serve. The
 * second is normal for the minutes between migrating and releasing and worth
 * a look if it lasts, so it is handed back for the caller to show.
 */
export async function databaseHealth(): Promise<
  import("@/lib/release-health").ReleaseSchemaState
> {
  const { rows } = await withClient((client) =>
    client.query<{ unsafe: boolean }>(`SELECT ${RUNTIME_UNSAFE_SQL} AS unsafe`),
  );

  if (rows[0]?.unsafe !== false) throw new TenantIsolationError(UNSAFE_ROLE);
  // A healthy connection is insufficient when code was deployed before SQL.
  // Next embeds this expected digest into the artifact at build time.
  if (process.env.CRM_SCHEMA_DIGEST) {
    const { verifyReleaseSchema } = await import("@/lib/release-health");
    const manifest = await withClient((client) =>
      client.query<{ filename: string; sha256: string }>(
        "SELECT * FROM app_release_manifest()",
      ),
    );
    return verifyReleaseSchema(manifest.rows, process.env.CRM_SCHEMA_DIGEST);
  } else if (process.env.NODE_ENV === "production")
    throw Error("Missing build schema identity");
  // Development and tests carry no baked digest, so there is nothing to be
  // ahead of.
  return "current";
}

/**
 * Closes the pool.
 *
 * For processes that end: the test runner, and a seed or migration script.
 * Without it an open pool keeps the event loop alive and the process hangs
 * after its work is done.
 *
 * Not part of request handling. A server closes its pool when it shuts down,
 * not between requests.
 */
export async function endPool() {
  const open = globalThis.__pool;
  globalThis.__pool = undefined;
  // The verdict belongs to the connection that was checked.
  roleSafety = undefined;
  if (open) await open.end();
}

/**
 * For the handful of calls that must run before a scope exists: resolving a
 * Clerk user, listing their organisations, creating their first one.
 *
 * Every one goes through a function in the schema written for it. Nothing here
 * reads a tenant table directly, and anything added that does is a bug.
 */
export const unscoped = {
  async sequenceReplyIdentity(token: string) {
    if (!/^[a-f0-9]{32}$/.test(token)) return null;
    const { rows } = await queryUnscoped<{ org_id: string; id: string }>(
      "SELECT * FROM app_sequence_reply_identity($1)",
      [token],
    );
    return rows[0]
      ? { orgId: Number(rows[0].org_id), id: Number(rows[0].id) }
      : null;
  },
  async emailLogIdentity(token: string) {
    if (!/^[a-f0-9]{32}$/.test(token)) return null;
    const { rows } = await queryUnscoped<{
      org_id: string;
      user_id: string;
      id: string;
    }>("SELECT * FROM app_email_log_identity($1)", [token]);
    return rows[0]
      ? {
          orgId: Number(rows[0].org_id),
          userId: Number(rows[0].user_id),
          id: Number(rows[0].id),
        }
      : null;
  },
  async leadFormIdentity(token: string) {
    if (!/^[a-f0-9]{64}$/.test(token)) return null;
    const { rows } = await queryUnscoped<{ org_id: string; id: string }>(
      "SELECT * FROM app_lead_form_identity($1)",
      [token],
    );
    return rows[0]
      ? { orgId: Number(rows[0].org_id), id: Number(rows[0].id) }
      : null;
  },
  async deliveryIdentity(provider: string) {
    const { rows } = await queryUnscoped<{ org_id: string; id: string }>(
      "SELECT * FROM app_delivery_identity($1)",
      [provider],
    );
    return rows[0]
      ? { orgId: Number(rows[0].org_id), id: Number(rows[0].id) }
      : null;
  },
  async unsubscribeIdentity(hash: string) {
    const { rows } = await queryUnscoped<{ org_id: string; id: string }>(
      "SELECT * FROM app_unsubscribe_identity($1)",
      [hash],
    );
    return rows[0]
      ? { orgId: Number(rows[0].org_id), id: Number(rows[0].id) }
      : null;
  },
  async apiIdentity(hash: string) {
    const { rows } = await queryUnscoped<{
      org_id: string;
      user_id: string;
      key_id: string;
    }>("SELECT * FROM app_api_identity($1)", [hash]);
    return rows[0]
      ? {
          orgId: Number(rows[0].org_id),
          userId: Number(rows[0].user_id),
          keyId: Number(rows[0].key_id),
        }
      : null;
  },
  async jobOrganisations(afterId = 0): Promise<number[]> {
    const { rows } = await queryUnscoped<{ id: string }>(
      "SELECT id FROM app_job_organisations($1)",
      [afterId],
    );
    return rows.map((row) => Number(row.id));
  },
  async billingOrg(customerId: string): Promise<number | null> {
    const { rows } = await queryUnscoped<{ org_id: string | null }>(
      "SELECT app_billing_org($1) AS org_id",
      [customerId],
    );
    return rows[0]?.org_id == null ? null : Number(rows[0].org_id);
  },
  async userOrganisations(userId: number) {
    const { rows } = await queryUnscoped<{
      org_id: string;
      slug: string;
      name: string;
      role: string;
    }>("SELECT * FROM app_user_organisations($1)", [userId]);
    return rows;
  },

  /**
   * What Stripe just decided, applied to whichever organisation holds that
   * customer id.
   *
   * Unscoped because a webhook has no session and therefore no tenant to
   * scope to — it carries a Stripe customer id and nothing else this
   * database recognises. The function it calls is written for exactly this
   * and can only ever update the one row already holding that id.
   */
  async applySubscriptionEvent(event: {
    customerId: string;
    subscriptionId: string | null;
    status: string;
    seats: number | null;
    periodEnd: string | null;
    cancelAtPeriodEnd: boolean | null;
  }) {
    const { rows } = await queryUnscoped<{
      app_apply_subscription_event: string | null;
    }>(
      "SELECT app_apply_subscription_event($1, $2, $3, $4, $5::timestamptz, $6)",
      [
        event.customerId,
        event.subscriptionId,
        event.status,
        event.seats,
        event.periodEnd,
        event.cancelAtPeriodEnd,
      ],
    );
    return rows;
  },

  /**
   * Clerk's user id to a local row, creating or linking it on first sight.
   *
   * Unscoped because a request carries a Clerk id and nothing else: there is
   * no organisation yet, so no scope, so an ordinary read of `users` would
   * match nothing and the request would look signed out.
   */
  async resolveClerkUser(
    clerkId: string,
    email: string,
    name: string,
    avatarUrl: string | null,
  ) {
    const { rows } = await queryUnscoped<{
      user_id: string;
      email: string;
      name: string;
      avatar_url: string | null;
    }>("SELECT * FROM app_resolve_clerk_user($1, $2, $3, $4)", [
      clerkId,
      email,
      name,
      avatarUrl,
    ]);
    return rows;
  },

  /** Somewhere to work, for a user who belongs to nothing yet. */
  async createFirstOrganisation(userId: number, name: string, slug: string) {
    const { rows } = await queryUnscoped<{
      app_create_first_organisation: string;
    }>("SELECT app_create_first_organisation($1, $2, $3)", [
      userId,
      name,
      slug,
    ]);
    return rows;
  },

  /*
   * Invitations, which are unscoped for the one reason this list exists: the
   * person redeeming one is not yet a member of the organisation they are
   * joining, so the tenant policy would hide the row from them. Both reach
   * exactly one invitation, by a 256-bit secret the caller had to be given.
   */
  async invitationPreview(tokenHash: string) {
    const { rows } = await queryUnscoped<{
      org_id: string | null;
      org_name: string | null;
      email: string | null;
      role: string | null;
      status: string;
    }>("SELECT * FROM app_invitation_preview($1)", [tokenHash]);
    return rows;
  },

  async acceptInvitation(tokenHash: string, userId: number) {
    const { rows } = await queryUnscoped<{
      org_id: string | null;
      slug: string | null;
      role: string | null;
      status: string;
    }>("SELECT * FROM app_accept_invitation($1, $2)", [tokenHash, userId]);
    return rows;
  },

  /**
   * How many migrations this database has recorded.
   *
   * Unscoped because the release ledger belongs to the deployment rather than
   * to any tenant — it has no `org_id` to scope by, and scoping it would
   * return nothing. It is read by the readiness endpoint so that an operator
   * comparing a database to an artifact gets a number rather than having to
   * open a connection by hand during an incident. The manifest function
   * already exists and returns filenames and checksums; only the count
   * crosses this boundary.
   */
  async appliedMigrationCount() {
    const { rows } = await queryUnscoped<{ count: string }>(
      "SELECT count(*)::text AS count FROM app_release_manifest()",
      [],
    );
    return Number(rows[0]?.count ?? 0);
  },
};
