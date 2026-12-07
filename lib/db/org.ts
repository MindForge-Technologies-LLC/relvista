import "server-only";
import { withOrg } from "@/lib/db/client";

/**
 * The people in this organisation.
 *
 * The "Account Owner" picker offered nineteen names out of a fixture file,
 * none of which referred to anybody real. An owner has to be a user this
 * organisation actually has, or the foreign key is the only thing standing
 * between the form and a deal owned by a stranger.
 */
export type Member = {
  id: number;
  name: string;
  email: string;
  avatarUrl: string | null;
  role: string;
};

export async function listMembers(orgId: number): Promise<Member[]> {
  return withOrg(orgId, async (tx) => {
    const { rows } = await tx.query<{
      id: string;
      name: string;
      email: string;
      avatar_url: string | null;
      role: string;
    }>(
      `SELECT u.id, u.name, u.email, u.avatar_url, m.role
         FROM memberships m
         JOIN users u ON u.id = m.user_id
        WHERE m.deleted_at IS NULL AND u.deleted_at IS NULL
        ORDER BY u.name`,
    );

    return rows.map((r) => ({
      id: Number(r.id),
      name: r.name,
      email: r.email,
      avatarUrl: r.avatar_url,
      role: r.role,
    }));
  });
}

/** The open stages of the default pipeline, for anything that files a deal. */
export async function listOpenStages(orgId: number) {
  return withOrg(orgId, async (tx) => {
    const { rows } = await tx.query<{
      id: string;
      name: string;
      probability: number;
      pipeline_id: string;
    }>(
      `SELECT s.id, s.name, s.probability, s.pipeline_id
         FROM pipeline_stages s
         JOIN pipelines p ON p.id = s.pipeline_id
        WHERE s.deleted_at IS NULL AND p.deleted_at IS NULL
          AND s.outcome = 'open'
        ORDER BY p.is_default DESC, p.position, s.position
        LIMIT 50`,
    );

    return rows.map((r) => ({
      id: Number(r.id),
      name: r.name,
      probability: r.probability,
      pipelineId: Number(r.pipeline_id),
    }));
  });
}

/**
 * Changing somebody's role, and taking their access away.
 *
 * ## The last owner is the database's rule, not this module's
 *
 * `memberships_keep_one_owner` has refused the last owner being demoted or
 * removed since 0001. These functions do not re-implement that check — they
 * let the write fail and translate the exception, because a copy of the rule
 * up here would be a second place for it to be wrong, and the trigger is the
 * one that holds under a race between two admins.
 *
 * ## Removal is a soft delete
 *
 * `crm_app` has no DELETE on memberships, deliberately. Deals and activities
 * reference the user, and a hard delete would either destroy that history or
 * fail on a foreign key. `deleted_at` ends the access and keeps the record of
 * who did what.
 */

export type MemberWriteResult =
  | { ok: true }
  | { ok: false; reason: "not-found" | "last-owner" };

/** Postgres raises `check_violation` from the keep-one-owner trigger. */
function isLastOwner(error: unknown) {
  return (
    typeof error === "object" &&
    error !== null &&
    "message" in error &&
    String((error as { message: unknown }).message).includes("at least one owner")
  );
}

export async function changeMemberRole(
  orgId: number,
  actorId: number,
  userId: number,
  role: "owner" | "admin" | "member" | "viewer",
): Promise<MemberWriteResult> {
  return withOrg(
    orgId,
    async (tx) => {
      try {
        const { rows } = await tx.query(
          `UPDATE memberships
              SET role = $2, updated_at = now()
            WHERE user_id = $1 AND deleted_at IS NULL
              AND role IS DISTINCT FROM $2
            RETURNING id`,
          [userId, role],
        );

        /*
         * No row means either nobody by that id here — RLS has already
         * removed other tenants' rows — or they already hold that role.
         * Both are "nothing to do", and the caller reports success for the
         * second, so this distinguishes them with one extra read rather
         * than telling somebody their change failed when it was a no-op.
         */
        if (rows.length === 0) {
          const existing = await tx.query(
            `SELECT 1 FROM memberships
              WHERE user_id = $1 AND deleted_at IS NULL`,
            [userId],
          );
          return existing.rows.length > 0
            ? ({ ok: true } as const)
            : ({ ok: false, reason: "not-found" } as const);
        }

        return { ok: true } as const;
      } catch (error) {
        if (isLastOwner(error)) return { ok: false, reason: "last-owner" } as const;
        throw error;
      }
    },
    actorId,
  );
}

export async function removeMember(
  orgId: number,
  actorId: number,
  userId: number,
): Promise<MemberWriteResult> {
  return withOrg(
    orgId,
    async (tx) => {
      try {
        const { rows } = await tx.query(
          `UPDATE memberships
              SET deleted_at = now(), updated_at = now()
            WHERE user_id = $1 AND deleted_at IS NULL
            RETURNING id`,
          [userId],
        );

        return rows.length > 0
          ? ({ ok: true } as const)
          : ({ ok: false, reason: "not-found" } as const);
      } catch (error) {
        if (isLastOwner(error)) return { ok: false, reason: "last-owner" } as const;
        throw error;
      }
    },
    actorId,
  );
}

/** What somebody's role is here, or null if they are not a member. */
export async function memberRole(orgId: number, userId: number) {
  return withOrg(orgId, async (tx) => {
    const { rows } = await tx.query<{ role: string }>(
      `SELECT role FROM memberships
        WHERE user_id = $1 AND deleted_at IS NULL`,
      [userId],
    );
    return rows[0]?.role ?? null;
  });
}
