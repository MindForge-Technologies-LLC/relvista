import { readFileSync } from "node:fs";
import { basename } from "node:path";
import { renderMigration } from "./lib/migrations.mjs";

// Used by scripts/migrate.sh. The rendering rule (crm_app → crm_runtime for
// immutable 0001–0023 files) lives in lib/migrations.mjs so the automatic
// deploy, which applies migrations without psql, renders identically.
const file = process.argv[2];
if (!file) throw new Error("Expected a migration filename");
process.stdout.write(renderMigration(basename(file), readFileSync(file, "utf8")));
