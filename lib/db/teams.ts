import "server-only";
import { withOrg } from "@/lib/db/client";
import { insertNotification } from "@/lib/db/notifications";

/**
 * Teams: a named group of the organisation's members.
 *
 * Not a visibility boundary. Everything a team can see, its members could
 * already see — scope is the organisation, and adding a second one would
 * mean every query gaining a second clause, which is the kind of change
 * that is either complete or actively misleading.
 *
 * What a team is for is the question the sidebar was pretending to answer:
 * who works together, and how is that group doing. So the figures here are
 * the group's open pipeline, taken from the deals its members own.
 */

export type TeamSummary = {
  id: number;
  name: string;
  slug: string;
  members: number;
  /** Open pipeline owned by this team's members, in minor units. */
  pipelineMinor: number;
  openDeals: number;
};

export type TeamMember = {
  id: number;
  name: string;
  email: string;
  avatarUrl: string | null;
  role: string;
  /** This person's own open pipeline, in minor units. */
  pipelineMinor: number;
  openDeals: number;
};

export type TeamDetail = TeamSummary & { people: TeamMember[] };

/*
 * The aggregate behind both the list and the detail.
 *
 * Aggregated per owner *before* being attached, so a member with twelve
 * open deals contributes one row rather than twelve copies of themselves —
 * the fan-out that makes a team's member count wrong at the same time as
 * its pipeline.
 */
const OWNER_PIPELINE = `
  LEFT JOIN LATERAL (
    SELECT count(*)::int AS open_deals,
           coalesce(sum(d.value_minor), 0) AS pipeline_minor
      FROM deals d
      JOIN pipeline_stages s ON s.id = d.stage_id
     WHERE d.owner_id = tm.user_id
       AND d.deleted_at IS NULL AND d.closed_at IS NULL
       AND s.outcome = 'open'
  ) p ON true`;

export async function listTeams(orgId: number): Promise<TeamSummary[]> {
  return withOrg(orgId, async (tx) => {
    const { rows } = await tx.query<{
      id: string;
      name: string;
      slug: string;
      members: number;
      open_deals: number;
      pipeline_minor: string;
    }>(
      `SELECT t.id, t.name, t.slug,
              coalesce(m.members, 0)        AS members,
              coalesce(m.open_deals, 0)     AS open_deals,
              coalesce(m.pipeline_minor, 0) AS pipeline_minor
         FROM teams t
         LEFT JOIN LATERAL (
           SELECT count(*)::int                       AS members,
                  coalesce(sum(p.open_deals), 0)::int AS open_deals,
                  coalesce(sum(p.pipeline_minor), 0)  AS pipeline_minor
             FROM team_members tm
             ${OWNER_PIPELINE}
            WHERE tm.team_id = t.id AND tm.deleted_at IS NULL
         ) m ON true
        WHERE t.deleted_at IS NULL
        ORDER BY t.name`,
    );

    return rows.map((row) => ({
      id: Number(row.id),
      name: row.name,
      slug: row.slug,
      members: row.members,
      openDeals: row.open_deals,
      pipelineMinor: Number(row.pipeline_minor),
    }));
  });
}

export async function teamBySlug(
  orgId: number,
  slug: string,
): Promise<TeamDetail | null> {
  return withOrg(orgId, async (tx) => {
    const team = await tx.query<{ id: string; name: string; slug: string }>(
      `SELECT id, name, slug FROM teams
        WHERE slug = $1 AND deleted_at IS NULL`,
      [slug],
    );
    // Null for a slug in another organisation and for one that does not
    // exist, deliberately the same answer: which teams exist elsewhere is
    // not this caller's business.
    if (!team.rows[0]) return null;
    const teamId = Number(team.rows[0].id);

    const { rows } = await tx.query<{
      id: string;
      name: string;
      email: string;
      avatar_url: string | null;
      role: string;
      open_deals: number;
      pipeline_minor: string;
    }>(
      `SELECT u.id, u.name, u.email, u.avatar_url, ms.role,
              coalesce(p.open_deals, 0)     AS open_deals,
              coalesce(p.pipeline_minor, 0) AS pipeline_minor
         FROM team_members tm
         JOIN users u ON u.id = tm.user_id
         /*
          * The organisation role, which is what decides what they may do.
          * Being on a team grants nothing by itself.
          */
         JOIN memberships ms ON ms.user_id = tm.user_id AND ms.deleted_at IS NULL
         ${OWNER_PIPELINE}
        WHERE tm.team_id = $1 AND tm.deleted_at IS NULL
        ORDER BY u.name`,
      [teamId],
    );

    const people = rows.map((row) => ({
      id: Number(row.id),
      name: row.name,
      email: row.email,
      avatarUrl: row.avatar_url,
      role: row.role,
      openDeals: row.open_deals,
      pipelineMinor: Number(row.pipeline_minor),
    }));

    return {
      id: teamId,
      name: team.rows[0].name,
      slug: team.rows[0].slug,
      members: people.length,
      openDeals: people.reduce((total, person) => total + person.openDeals, 0),
      pipelineMinor: people.reduce(
        (total, person) => total + person.pipelineMinor,
        0,
      ),
      people,
    };
  });
}

export function teamSlug(name: string) {
  const slug = name
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
  // The column's CHECK wants three or more characters, alphanumeric at both
  // ends. A name of nothing but punctuation gets a stable fallback.
  return slug.length >= 3 ? slug : "team";
}

/**
 * A team, with the first slug that is free.
 *
 * ## Why the retry catches a violation rather than looking first
 *
 * Exactly the reasoning in `0018_first_organisation_slug.sql`. Selecting a
 * free slug and then inserting it is two statements with a gap, and two
 * admins naming a team "Enterprise" at the same moment both find the slug
 * free and one of them fails. The index is what decides, so the insert is
 * what has to be retried.
 *
 * A savepoint per attempt, because a failed statement aborts the whole
 * transaction otherwise and the retry would have nothing to run in.
 */
export async function createTeam(
  orgId: number,
  userId: number,
  name: string,
): Promise<{ id: number; slug: string }> {
  return withOrg(
    orgId,
    async (tx) => {
      const base = teamSlug(name);
      let slug = base;

      for (let attempt = 1; attempt <= 50; attempt += 1) {
        await tx.query("SAVEPOINT team_slug");
        try {
          const { rows } = await tx.query<{ id: string }>(
            `INSERT INTO teams (org_id, name, slug) VALUES ($1, $2, $3) RETURNING id`,
            [orgId, name, slug],
          );
          await tx.query("RELEASE SAVEPOINT team_slug");

          const id = Number(rows[0]!.id);
          await insertNotification(tx, orgId, {
            kind: "update",
            actorId: userId,
            message: `created the team ${name}`,
          });
          return { id, slug };
        } catch (error) {
          await tx.query("ROLLBACK TO SAVEPOINT team_slug");
          if (!isUniqueViolation(error)) throw error;
          // Truncated and stripped of a trailing dash before the suffix, so
          // the result still satisfies `teams_slug_shape`.
          slug = `${base.slice(0, 44).replace(/-+$/, "")}-${attempt + 1}`;
        }
      }

      throw new Error("Could not find a free slug for that team name.");
    },
    userId,
  );
}

function isUniqueViolation(error: unknown) {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    (error as { code?: unknown }).code === "23505"
  );
}

/**
 * Putting somebody on a team, and taking them off.
 *
 * Both are idempotent and both refuse somebody who is not in this
 * organisation — a foreign key to `users` is satisfied by anybody in the
 * product, which is the same trap the company owner picker fell into.
 */
export async function addTeamMember(
  orgId: number,
  teamId: number,
  userId: number,
  actorId?: number,
): Promise<boolean> {
  return withOrg(
    orgId,
    async (tx) => {
      const member = await tx.query(
        `SELECT 1 FROM memberships WHERE user_id = $1 AND deleted_at IS NULL`,
        [userId],
      );
      if (member.rowCount === 0) return false;

      const team = await tx.query(
        `SELECT 1 FROM teams WHERE id = $1 AND deleted_at IS NULL`,
        [teamId],
      );
      if (team.rowCount === 0) return false;

      /*
       * Re-adding somebody who was removed revives their row rather than
       * writing a second one: the partial unique index only covers the
       * living, so an insert would succeed and leave two rows, one of which
       * is a lie about the past.
       */
      const revived = await tx.query(
        `UPDATE team_members SET deleted_at = NULL
        WHERE team_id = $1 AND user_id = $2 AND deleted_at IS NOT NULL`,
        [teamId, userId],
      );
      if ((revived.rowCount ?? 0) > 0) return true;

      await tx.query(
        `INSERT INTO team_members (org_id, team_id, user_id)
       VALUES ($1, $2, $3)
       ON CONFLICT DO NOTHING`,
        [orgId, teamId, userId],
      );
      return true;
    },
    actorId,
  );
}

export async function removeTeamMember(
  orgId: number,
  teamId: number,
  userId: number,
  actorId?: number,
): Promise<boolean> {
  return withOrg(
    orgId,
    async (tx) => {
      const { rowCount } = await tx.query(
        `UPDATE team_members SET deleted_at = now()
        WHERE team_id = $1 AND user_id = $2 AND deleted_at IS NULL`,
        [teamId, userId],
      );
      return (rowCount ?? 0) > 0;
    },
    actorId,
  );
}

/**
 * Archived, not deleted: the membership history stays answerable.
 *
 * Refused while the team has a sprint in progress. Sprints join their team
 * without asking whether the team is still live — deliberately, so a finished
 * sprint's history survives its team — which means archiving mid-sprint would
 * leave an active commitment on the weekly review belonging to a team nobody
 * can open. Finish the sprint or move its tasks first; the row lock makes that
 * check and the archive one decision rather than two.
 */
export type ArchiveTeamResult = "archived" | "not-found" | "active-sprint";

export async function archiveTeam(
  orgId: number,
  teamId: number,
  actorId?: number,
): Promise<ArchiveTeamResult> {
  return withOrg(
    orgId,
    async (tx) => {
      const team = await tx.query(
        "SELECT 1 FROM teams WHERE id = $1 AND deleted_at IS NULL FOR UPDATE",
        [teamId],
      );
      if (!team.rowCount) return "not-found";
      const active = await tx.query(
        `SELECT 1 FROM sprints
          WHERE team_id = $1 AND status = 'active' AND deleted_at IS NULL`,
        [teamId],
      );
      if (active.rowCount) return "active-sprint";
      await tx.query(
        "UPDATE teams SET deleted_at = now(), updated_at = now() WHERE id = $1",
        [teamId],
      );
      return "archived";
    },
    actorId,
  );
}
