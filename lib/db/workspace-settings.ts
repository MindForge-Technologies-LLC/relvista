import "server-only";
import { withOrg } from "./client";
export type WorkspaceSettings = {
  name: string;
  slug: string;
  timezone: string;
  weekStartsOn: number;
  revision: number;
};
export async function workspaceSettings(orgId: number) {
  return withOrg(
    orgId,
    async (tx) =>
      (
        await tx.query<WorkspaceSettings>(
          'SELECT name,slug,timezone,week_starts_on AS "weekStartsOn",revision FROM organisations WHERE id=$1',
          [orgId],
        )
      ).rows[0],
  );
}
export async function updateWorkspaceSettings(
  orgId: number,
  actor: number,
  input: WorkspaceSettings,
) {
  return withOrg(
    orgId,
    async (tx) => {
      const zone = await tx.query(
        "SELECT 1 FROM pg_timezone_names WHERE name=$1",
        [input.timezone],
      );
      if (!zone.rowCount)
        return {
          ok: false as const,
          error: "Choose a valid IANA time zone, such as Africa/Cairo.",
        };
      // Slugs remain stable because invitations, bookmarks and workspace preferences use them.
      const result = await tx.query(
        "UPDATE organisations SET name=$1,timezone=$2,week_starts_on=$3 WHERE id=$4 AND revision=$5",
        [
          input.name.trim(),
          input.timezone,
          input.weekStartsOn,
          orgId,
          input.revision,
        ],
      );
      return result.rowCount
        ? { ok: true as const }
        : {
            ok: false as const,
            error: "Settings changed in another tab. Reload before saving.",
          };
    },
    actor,
  );
}
export async function renameTeam(
  orgId: number,
  actor: number,
  teamId: number,
  name: string,
  revision: number,
) {
  return withOrg(
    orgId,
    async (tx) => {
      const result = await tx.query(
        "UPDATE teams SET name=$1 WHERE id=$2 AND revision=$3 AND deleted_at IS NULL",
        [name.trim(), teamId, revision],
      );
      return result.rowCount
        ? { ok: true as const }
        : {
            ok: false as const,
            error: "This team changed. Reload before saving.",
          };
    },
    actor,
  );
}
