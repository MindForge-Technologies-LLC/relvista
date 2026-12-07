import { readFileSync } from "node:fs";
import { buildIdentity, artifactDigest } from "./lib/release-build.mjs";
try {
  const record = JSON.parse(
    readFileSync(".open-next/crm-release.json", "utf8"),
  );
  if (process.env.CRM_ENVIRONMENT && record.localEnvFilesPresent)
    throw Error(
      "Release artifacts must be built in a clean checkout without local environment files.",
    );
  const current = buildIdentity();
  for (const key of [
    "commit",
    "sourceDigest",
    "schemaDigest",
    "migrationCount",
  ])
    if (record[key] !== current[key])
      throw Error(
        "Artifact does not match this checkout. Run npm run build again.",
      );
  if (record.artifactDigest !== artifactDigest(".open-next"))
    throw Error("Artifact changed after build. Rebuild before publishing.");
  console.log("Build artifact matches source and migration manifest.");
} catch (error) {
  console.error(
    error instanceof Error ? error.message : "Artifact verification failed",
  );
  process.exitCode = 1;
}
