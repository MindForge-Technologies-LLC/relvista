import { describe, expect, it } from "vitest";
import {
  applyMigrations,
  destructiveStatements,
  migrationFiles,
  planMigrations,
  renderMigration,
  REVIEWED_DESTRUCTIVE,
  sha256,
} from "../../scripts/lib/migrations.mjs";
import { sweep } from "../../scripts/lib/sweep.mjs";

/**
 * The automatic deploy applies migrations with no person watching, so the
 * rules that decide what it may apply are tested on their own: additive is
 * allowed, anything that removes or renames is refused, shipped files must be
 * unchanged, and each migration commits with its ledger row or not at all.
 */

describe("destructiveStatements", () => {
  it("allows additive changes, including a constraint swap like 0054", () => {
    expect(
      destructiveStatements(`
        ALTER TABLE delivery_outbox DROP CONSTRAINT delivery_outbox_kind_check;
        ALTER TABLE delivery_outbox ADD CONSTRAINT delivery_outbox_kind_check CHECK (kind IN ('a'));
        CREATE TABLE things (id bigint);
        ALTER TABLE deals ADD COLUMN renewal_on date;
        DROP POLICY IF EXISTS p ON things; CREATE POLICY p ON things USING (true);
        CREATE OR REPLACE FUNCTION f() RETURNS void LANGUAGE sql AS $$ DELETE FROM x $$;`),
    ).toEqual([]);
  });

  it("refuses drops, renames, type changes and data removal", () => {
    expect(destructiveStatements("DROP TABLE leads;")).toHaveLength(1);
    expect(destructiveStatements("ALTER TABLE deals DROP COLUMN value;")).toHaveLength(1);
    expect(destructiveStatements("ALTER TABLE deals RENAME COLUMN a TO b;")).toHaveLength(1);
    expect(destructiveStatements("ALTER TABLE deals ALTER COLUMN value TYPE text;")).toHaveLength(1);
    expect(destructiveStatements("TRUNCATE activities;")).toHaveLength(1);
    expect(destructiveStatements("DELETE FROM sessions;")).toHaveLength(1);
    expect(destructiveStatements("DROP FUNCTION IF EXISTS old();")).toHaveLength(1);
  });

  it("ignores comments, and honours an explicit reviewed marker", () => {
    expect(destructiveStatements("-- we used to DROP TABLE here\nSELECT 1;")).toEqual([]);
    expect(destructiveStatements(`${REVIEWED_DESTRUCTIVE}\nDROP TABLE sessions;`)).toEqual([]);
  });

  it("finds exactly the two historical migrations that removed things", () => {
    const flagged = migrationFiles("db/migrations")
      .filter((f: { sql: string }) => destructiveStatements(f.sql).length)
      .map((f: { filename: string }) => f.filename);
    expect(flagged).toEqual([
      "0006_session_privileges.sql",
      "0020_drop_dead_auth_functions.sql",
    ]);
  });
});

describe("planMigrations", () => {
  const files = [
    { filename: "0001_a.sql", sha256: "aa", sql: "" },
    { filename: "0002_b.sql", sha256: "bb", sql: "" },
    { filename: "0003_c.sql", sha256: "cc", sql: "" },
  ];

  it("lists pending files in order", () => {
    const plan = planMigrations(files, [{ filename: "0001_a.sql", sha256: "aa" }]);
    expect(plan.pending.map((f: { filename: string }) => f.filename)).toEqual(["0002_b.sql", "0003_c.sql"]);
    expect(plan.changed).toEqual([]);
  });

  it("reports a shipped file whose contents changed", () => {
    const plan = planMigrations(files, [{ filename: "0001_a.sql", sha256: "zz" }]);
    expect(plan.changed.map((f: { filename: string }) => f.filename)).toEqual(["0001_a.sql"]);
  });

  it("matches migrate.sh's checksum of the file bytes", () => {
    const [first] = migrationFiles("db/migrations");
    expect(first!.sha256).toBe(sha256(Buffer.from(first!.sql, "utf8")));
  });
});

it("renders the crm_app substitution for 0001–0023 only", () => {
  expect(renderMigration("0005_x.sql", "GRANT SELECT ON t TO crm_app;")).toContain("crm_runtime");
  expect(renderMigration("0054_x.sql", "-- crm_app")).toBe("-- crm_app");
});

it("commits each migration with its ledger row, and rolls both back on failure", async () => {
  const log: string[] = [];
  const client = {
    async query(sql: string, params?: unknown[]) {
      log.push(params ? `${sql.split(" ")[0]} ${params[0]}` : sql.trim().split(/\s+/)[0]!);
      if (sql.includes("BOOM")) throw new Error("syntax error");
      return { rows: [] };
    },
  };
  await applyMigrations(client, [{ filename: "0055_ok.sql", sha256: "1", sql: "CREATE TABLE t();" }]);
  expect(log).toEqual(["BEGIN", "CREATE", "INSERT 0055_ok.sql", "COMMIT"]);

  log.length = 0;
  await expect(
    applyMigrations(client, [{ filename: "0056_bad.sql", sha256: "2", sql: "BOOM" }]),
  ).rejects.toThrow("syntax error");
  expect(log).toEqual(["BEGIN", "BOOM", "ROLLBACK"]);
});

it("sweeps every page of every task and totals the result", async () => {
  const calls: string[] = [];
  const pages: Record<string, { nextCursor: number | null; failures: number[] }[]> = {
    deliveries: [
      { nextCursor: 5, failures: [] },
      { nextCursor: null, failures: [9] },
    ],
    mailboxes: [{ nextCursor: null, failures: [] }],
  };
  const summary = await sweep({
    call: async (task: string, after: number) => {
      calls.push(`${task}:${after}`);
      const page = pages[task]!.shift()!;
      return new Response(JSON.stringify({ processed: 1, sent: 2, ...page }));
    },
  });
  expect(calls).toEqual(["deliveries:0", "deliveries:5", "mailboxes:0"]);
  expect(summary).toEqual({ processed: 3, sent: 6, failures: 1, batches: 3 });
});

it("stops a sweep on an HTTP error rather than reporting success", async () => {
  await expect(
    sweep({ call: async () => new Response("no", { status: 503 }) }),
  ).rejects.toThrow("Scheduler HTTP 503");
});
