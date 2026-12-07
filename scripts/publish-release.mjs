import { spawnSync } from "node:child_process";
const mode = process.env.CRM_ENVIRONMENT;
if (!["staging", "production"].includes(mode))
  throw Error("Set CRM_ENVIRONMENT to staging or production.");
const command = process.argv[2];
if (!["deploy", "upload"].includes(command))
  throw Error("Choose deploy or upload.");
function run(bin, args) {
  const r = spawnSync(bin, args, { stdio: "inherit", env: process.env });
  if (r.status !== 0) process.exit(r.status ?? 1);
}
// No migrations here: the operator must apply reviewed migrations first with
// a separate identity. Every checked-in publishing command uses these gates.
for (const script of ["release:preflight", "release:check", "artifact:check"])
  run("npm", ["run", script]);
run("npm", ["audit", "--omit=dev", "--audit-level=high"]);
run("npx", [
  "--no-install",
  "opennextjs-cloudflare",
  command,
  "--env",
  mode,
  "--var",
  `NEXT_PUBLIC_SITE_URL:${process.env.NEXT_PUBLIC_SITE_URL}`,
  "--var",
  `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY:${process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY}`,
  "--var",
  `CRM_ENVIRONMENT:${mode}`,
]);
if (command === "deploy") run("npm", ["run", "release:smoke"]);
