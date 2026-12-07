import { spawnSync } from "node:child_process";
import { writeFileSync, rmSync, existsSync } from "node:fs";
import { buildIdentity, artifactDigest } from "./lib/release-build.mjs";
const before = buildIdentity();
// A failed build must not leave an old attestation that looks deployable.
rmSync(".open-next/crm-release.json", { force: true });
const result = spawnSync(
  "npx",
  ["--no-install", "opennextjs-cloudflare", "build"],
  {
    stdio: "inherit",
    env: { ...process.env, CRM_SOURCE_DIGEST: before.sourceDigest },
  },
);
if (result.status !== 0) process.exit(result.status ?? 1);
const after = buildIdentity();
if (JSON.stringify(before) !== JSON.stringify(after))
  throw Error("Source changed during build. Build again before deploying.");
writeFileSync(
  ".open-next/crm-release.json",
  JSON.stringify(
    {
      ...after,
      localEnvFilesPresent: [
        ".env.local",
        ".dev.vars",
        ".env.production",
        ".env.production.local",
      ].some((f) => existsSync(f)),
      artifactDigest: artifactDigest(".open-next"),
      builtAt: new Date().toISOString(),
    },
    null,
    2,
  ) + "\n",
);
console.log("Release artifact recorded for " + after.commit);
