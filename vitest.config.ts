import { defineConfig } from "vitest/config";
import path from "path";

export default defineConfig({
  test: {
    include: ["tests/**/*.test.ts"],
    // One file at a time. Every test here truncates the same tables, and two
    // files running concurrently would delete each other's fixtures and
    // produce failures that look like isolation bugs.
    fileParallelism: false,
    testTimeout: 20000,
    /*
     * The tests talk to the local cluster as `crm_runtime`, the same unprivileged
     * role the application uses.
     *
     * `DATABASE_URL` is cleared rather than left alone: these tests truncate
     * every table, and a developer's shell pointing at Neon would send that
     * at a real database. An empty value falls back to the local cluster, and
     * `lib/db/client.ts` refuses to fall back at all in production.
     */
    env: { PGDATABASE: "salescrm_test", DATABASE_URL: "" },
  },
  resolve: {
    alias: {
      "@": path.resolve(__dirname),
      // See tests/shims/server-only.ts.
      "server-only": path.resolve(__dirname, "tests/shims/server-only.ts"),
    },
  },
});
