import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { readFileSync, readdirSync, statSync, readlinkSync, realpathSync } from "node:fs";
import path from "node:path";
export const sha256 = (value) =>
  createHash("sha256").update(value).digest("hex");
export function migrationManifest(root = process.cwd()) {
  return readdirSync(path.join(root, "db/migrations"))
    .filter((f) => f.endsWith(".sql"))
    .sort()
    .map((filename) => ({
      filename,
      sha256: sha256(readFileSync(path.join(root, "db/migrations", filename))),
    }));
}
export function buildIdentity(root = process.cwd()) {
  // A Docker build has no .git: use what the builder passed (CRM_BUILD_SHA), and say the digest is unknown
  // rather than inventing one.
  try {
    execFileSync("git", ["rev-parse", "--git-dir"], { cwd: root, stdio: "ignore" });
  } catch {
    const migrations = migrationManifest(root);
    return {
      commit: process.env.CRM_BUILD_SHA?.trim() || "unknown",
      sourceDigest: "unknown",
      schemaDigest: sha256(JSON.stringify(migrations)),
      migrationCount: migrations.length,
    };
  }
  const commit = execFileSync("git", ["rev-parse", "HEAD"], {
    cwd: root,
    encoding: "utf8",
  }).trim();
  const files = execFileSync(
    "git",
    ["ls-files", "--cached", "--others", "--exclude-standard", "-z"],
    { cwd: root, encoding: "utf8" },
  )
    .split("\0")
    .filter(Boolean);
  // Hash names and contents, not mtimes. Include uncommitted/new source files,
  // but never ignored secrets or generated build output.
  const hash = createHash("sha256");
  for (const filename of [...new Set(files)].sort()) {
    hash.update(filename + "\0");
    try {
      if (statSync(path.join(root, filename)).isFile())
        hash.update(readFileSync(path.join(root, filename)));
    } catch (e) {
      if (e.code !== "ENOENT") throw e;
      hash.update("deleted");
    }
    hash.update("\0");
  }
  const migrations = migrationManifest(root);
  return {
    commit,
    sourceDigest: hash.digest("hex"),
    schemaDigest: sha256(JSON.stringify(migrations)),
    migrationCount: migrations.length,
  };
}
export function artifactDigest(directory) {
  const hash = createHash("sha256");
  function walk(base) {
    for (const entry of readdirSync(base, { withFileTypes: true }).sort(
      (a, b) => a.name.localeCompare(b.name),
    )) {
      const file = path.join(base, entry.name),
        relative = path.relative(directory, file);
      if (relative === "crm-release.json") continue;
      if(entry.isSymbolicLink()){
        const target=realpathSync(file),root=realpathSync(directory);
        if(!target.startsWith(root+path.sep))throw Error("Artifact symlink escapes build directory");
        hash.update(relative+"\0link\0"+readlinkSync(file)+"\0");
        continue;
      }
      if (entry.isDirectory()) walk(file);
      else {
        hash.update(relative + "\0");
        hash.update(readFileSync(file));
        hash.update("\0");
      }
    }
  }
  walk(directory);
  return hash.digest("hex");
}
