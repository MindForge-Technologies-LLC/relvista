/**
 * A tagged-template adapter over `pg`, for development tooling only.
 *
 * ## Why this exists
 *
 * `pg` takes `$1` placeholders and an argument list, and returns `{ rows }`.
 * The seed script and the database tests were written against a
 * tagged-template driver, where a value sits inline in the statement.
 *
 * Moving ~60 interpolations by hand into argument lists is precisely where a
 * transposed pair makes a seed write the wrong owner, or a tenancy test pass
 * for the wrong reason. So the template survives as an adapter: it builds the
 * placeholders from the interpolations and returns `rows` directly, which is
 * what the existing call sites expect.
 *
 * Values still reach Postgres as bound parameters. The template is sugar over
 * the placeholder list, not string interpolation — nothing a caller passes is
 * ever parsed as SQL.
 *
 * ## Not for the application
 *
 * `lib/db/client.ts` deliberately exposes only `.query()` inside `withOrg`.
 * One surface there means one place where the tenant scope is set, and no
 * second way to reach a tenant table. This module is for the scripts and
 * tests that run as the migrator, outside that boundary by design.
 *
 * It does not compose fragments. A conditional WHERE clause belongs in the
 * SQL as a NULL check on a parameter, which is how `lib/db/companies.ts`
 * does it.
 */
import type { Pool, PoolClient } from "pg";

/**
 * The generic is the *array* type, so call sites read
 * `sql<{ id: string }[]>\`SELECT id FROM ...\``.
 */
export type Sql = <T extends readonly unknown[] = Record<string, unknown>[]>(
  strings: TemplateStringsArray,
  ...values: unknown[]
) => Promise<T>;

/** Wraps anything with `pg`'s `query` — a pool or a single checked-out client. */
export function tagged(queryable: Pool | PoolClient): Sql {
  return ((strings: TemplateStringsArray, ...values: unknown[]) => {
    /*
     * Interpolation i becomes $(i+1). The placeholder is appended only while
     * a value remains, because the template's final fragment has nothing
     * after it.
     */
    const text = strings.reduce(
      (acc, part, i) => acc + part + (i < values.length ? `$${i + 1}` : ""),
      "",
    );
    return queryable.query(text, values as unknown[]).then((res) => res.rows);
  }) as Sql;
}
