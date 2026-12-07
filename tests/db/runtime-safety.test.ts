import { afterAll, describe, expect, it } from "vitest";
import { closeAll, migrator } from "./harness";
import { databaseHealth, endPool, withOrg } from "@/lib/db/client";
import { execFile } from "node:child_process";
import { promisify } from "node:util";

afterAll(async () => { await Promise.all([closeAll(), endPool()]); });

describe("runtime grants", () => {
  it("refuses unsafe activity privileges in both health and scoped transactions", async () => {
    try {
      await migrator`GRANT UPDATE, DELETE ON activities TO crm_runtime`;
      await expect(databaseHealth()).rejects.toThrow(/Unsafe crm_runtime/);
      await expect(withOrg(1, async () => true)).rejects.toThrow(/Unsafe crm_runtime/);
      await expect(promisify(execFile)(process.execPath,
        ["node_modules/tsx/dist/cli.mjs", "scripts/verify-isolation.ts"], {
          env: { ...process.env, DATABASE_URL: "postgres://crm_runtime:dev@127.0.0.1:5434/salescrm_test" },
        },
      )).rejects.toMatchObject({ code: 1 });
    } finally {
      await migrator`REVOKE UPDATE, DELETE ON activities FROM crm_runtime`;
    }
    // Passing now says which passing state it is; with no baked digest, as
    // here, there is nothing for the database to be ahead of.
    await expect(databaseHealth()).resolves.toBe("current");
  });
});
