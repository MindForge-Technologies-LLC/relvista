export type MigrationDigest = { filename: string; sha256: string };
/**
 * The deploy-time comparison, used by `npm run release:check`.
 *
 * A newer database also fails: rollback compatibility needs an explicit review.
 *
 * That is deliberately stricter than the running build, which keeps serving
 * when the database is ahead of it (lib/release-health.ts). The two are asked
 * different questions. A build already live, with a migration landing after
 * it, is the first half of a release. An artifact being *shipped* against a
 * database that has moved past it is a rollback, or the wrong checkout — and
 * somebody should decide that on purpose.
 */
export function manifestProblems(
  local: MigrationDigest[],
  applied: MigrationDigest[],
): string[] {
  const expected = new Map(local.map((m) => [m.filename, m.sha256]));
  const found = new Map(applied.map((m) => [m.filename, m.sha256]));
  return [
    ...local.flatMap((m) =>
      !found.has(m.filename)
        ? [`Pending migration: ${m.filename}`]
        : found.get(m.filename) !== m.sha256
          ? [`Changed migration: ${m.filename}`]
          : [],
    ),
    ...applied
      .filter((m) => !expected.has(m.filename))
      .map((m) => `Database ahead of checkout: ${m.filename}`),
  ];
}
