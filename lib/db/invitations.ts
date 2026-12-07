import "server-only";
import { unscoped, withOrg } from "./client";
import { deliveryConfigured, emailParts, enqueueDelivery } from "./delivery";
import { renderEmail } from "@/lib/email/layout";
import { insertNotification } from "./notifications";
import {
  INVITE_TTL_DAYS,
  type Invitation,
  type InvitableRole,
} from "@/lib/invitations";

// Re-exported so server callers have one import for invitations.
export {
  INVITABLE_ROLES,
  INVITE_TTL_DAYS,
  isInvitableRole,
  type Invitation,
  type InvitableRole,
} from "@/lib/invitations";

/**
 * Invitations: offering somebody a seat, and redeeming the offer.
 *
 * ## The token never exists in the database
 *
 * `newToken` makes 256 bits of randomness, the caller sends the hex to the
 * person, and only `sha256Hex` of it is stored. Looking an invitation up
 * means hashing what the visitor presented and matching on that, so a dump
 * of the table is a list of who was invited rather than a working set of
 * keys. It is the same reasoning as a password column, for the same kind of
 * secret.
 *
 * This is also why creating an invitation is the only moment the link can be
 * shown. Nothing can reconstruct it afterwards, which is a property worth
 * having rather than a limitation to apologise for.
 */

function hex(bytes: Uint8Array) {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

/**
 * A fresh invitation token.
 *
 * `crypto.getRandomValues` rather than `Math.random`, which is seeded,
 * predictable and not meant for anything anybody has to not guess. 32 bytes
 * is the same order as a session cookie.
 */
export function newToken() {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return hex(bytes);
}

/** Web Crypto, so this is the same code on Node and on Workers. */
export async function hashToken(token: string) {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(token),
  );
  return hex(new Uint8Array(digest));
}

type DbInvitation = {
  id: string;
  email: string;
  role: InvitableRole;
  invited_by_name: string | null;
  created_at: Date;
  expires_at: Date;
  accepted_at: Date | null;
  revoked_at: Date | null;
};

function toView(row: DbInvitation): Invitation {
  return {
    id: Number(row.id),
    email: row.email,
    role: row.role,
    invitedBy: row.invited_by_name,
    createdAt: row.created_at,
    expiresAt: row.expires_at,
    /*
     * Derived on read rather than written on a timer. "Expired" is a fact
     * about the clock, and a stored status would need something to come
     * along and change it — which is a job nobody schedules and everybody
     * forgets.
     */
    status:
      row.accepted_at !== null
        ? "accepted"
        : row.revoked_at !== null
          ? "revoked"
          : row.expires_at.getTime() <= Date.now()
            ? "expired"
            : "pending",
  };
}

/** Everything this workspace has offered, newest first. */
export async function listInvitations(orgId: number): Promise<Invitation[]> {
  return withOrg(orgId, async (tx) => {
    const { rows } = await tx.query<DbInvitation>(
      `SELECT i.id, i.email, i.role, u.name AS invited_by_name,
              i.created_at, i.expires_at, i.accepted_at, i.revoked_at
         FROM invitations i
         LEFT JOIN users u ON u.id = i.invited_by
        WHERE i.org_id = $1
        ORDER BY i.created_at DESC
        LIMIT 100`,
      [orgId],
    );
    return rows.map(toView);
  });
}

export type CreateInvitationResult =
  | { ok: true; token: string; invitation: Invitation }
  | { ok: false; reason: "already-invited" | "already-a-member" };

export async function createInvitation(
  orgId: number,
  userId: number,
  email: string,
  role: InvitableRole,
): Promise<CreateInvitationResult> {
  const token = newToken();
  const tokenHash = await hashToken(token);

  return withOrg(
    orgId,
    async (tx) => {
      /*
       * Somebody who is already here does not need a link, and issuing one
       * would produce an invitation that can only ever resolve to "you are
       * already a member". Checked before the insert so the message names
       * the real situation.
       */
      const member = await tx.query(
        `SELECT 1
           FROM memberships m
           JOIN users u ON u.id = m.user_id
          WHERE m.org_id = $1 AND lower(u.email) = lower($2)
            AND m.deleted_at IS NULL`,
        [orgId, email],
      );
      if (member.rows.length > 0) {
        return { ok: false, reason: "already-a-member" } as const;
      }

      /*
       * The partial unique index is the real guard against two live links
       * for one address; this is the friendly version of the same rule. The
       * index still decides, which is what makes two simultaneous clicks
       * safe rather than merely unlikely.
       */
      await tx.query(
        "UPDATE invitations SET revoked_at=now() WHERE lower(email)=lower($1) AND accepted_at IS NULL AND revoked_at IS NULL AND expires_at<=now()",
        [email],
      );
      const live = await tx.query(
        `SELECT 1 FROM invitations
          WHERE org_id = $1 AND lower(email) = lower($2)
            AND accepted_at IS NULL AND revoked_at IS NULL`,
        [orgId, email],
      );
      if (live.rows.length > 0) {
        return { ok: false, reason: "already-invited" } as const;
      }

      const { rows } = await tx.query<DbInvitation>(
        `INSERT INTO invitations
           (org_id, email, role, token_hash, invited_by, expires_at)
         VALUES ($1, $2, $3, $4, $5, now() + make_interval(days => $6::int))
         RETURNING id, email, role, created_at, expires_at,
                   accepted_at, revoked_at,
                   (SELECT name FROM users WHERE id = $5) AS invited_by_name`,
        [orgId, email, role, tokenHash, userId, INVITE_TTL_DAYS],
      );

      if (deliveryConfigured()) {
        const workspace =
          (
            await tx.query<{ name: string }>(
              "SELECT name FROM organisations WHERE id = $1",
              [orgId],
            )
          ).rows[0]?.name ?? "a workspace";
        const inviter = rows[0].invited_by_name?.trim() || "A teammate";
        const as = role === "viewer" ? "a viewer" : role === "admin" ? "an admin" : "a member";
        await enqueueDelivery(tx, orgId, {
          kind: "invitation",
          key: `invitation:${rows[0].id}`,
          invitationId: Number(rows[0].id),
          recipient: email,
          subject: `${inviter} invited you to ${workspace} on Relvista`,
          ...emailParts(
            renderEmail({
              preheader: `Join ${workspace} as ${as}. The link works once and expires in ${INVITE_TTL_DAYS} days.`,
              heading: `Join ${workspace} on Relvista`,
              paragraphs: [
                `${inviter} invited you to work in ${workspace} as ${as}.`,
                "Relvista is where the team keeps its accounts, deals, forecast and follow-ups in one place. Accept to sign in, or create your account with this email address.",
              ],
              cta: {
                label: "Accept invitation",
                url: `${process.env.NEXT_PUBLIC_SITE_URL}/join/${token}`,
              },
              footnote: `This invitation was sent to ${email}, works once and expires in ${INVITE_TTL_DAYS} days. If you were not expecting it, you can ignore this email.`,
            }),
          ),
        });
      }
      return { ok: true, token, invitation: toView(rows[0]!) } as const;
    },
    userId,
  );
}

/**
 * Withdrawing an offer.
 *
 * `accepted_at IS NULL` in the WHERE: an invitation that has already been
 * used cannot be un-used, and pretending otherwise would suggest revoking it
 * removes the person it let in. Removing a member is a different action.
 */
export async function revokeInvitation(
  orgId: number,
  userId: number,
  invitationId: number,
): Promise<boolean> {
  return withOrg(
    orgId,
    async (tx) => {
      const { rows } = await tx.query(
        `UPDATE invitations
            SET revoked_at = now()
          WHERE id = $1 AND accepted_at IS NULL AND revoked_at IS NULL
          RETURNING id`,
        [invitationId],
      );
      return rows.length > 0;
    },
    userId,
  );
}

export type InvitationPreview =
  | {
      status: "ok";
      orgId: number;
      orgName: string;
      email: string;
      role: InvitableRole;
    }
  | { status: "missing" | "accepted" | "revoked" | "expired" };

/** What the join page can say before anybody commits to anything. */
export async function previewInvitation(
  token: string,
): Promise<InvitationPreview> {
  const rows = await unscoped.invitationPreview(await hashToken(token));
  const row = rows[0];
  if (!row || row.status !== "ok") {
    return { status: (row?.status ?? "missing") as "missing" };
  }

  return {
    status: "ok",
    orgId: Number(row.org_id),
    orgName: row.org_name!,
    email: row.email!,
    role: row.role as InvitableRole,
  };
}

export type AcceptResult =
  | { status: "ok"; orgId: number; slug: string; role: string }
  | { status: "missing" | "accepted" | "revoked" | "expired" | "wrong-email" };

/**
 * Redeeming one.
 *
 * Everything that matters — the address check, the lock, the membership —
 * happens inside `app_accept_invitation`, in one statement and one
 * transaction. Doing it out here would mean reading the invitation,
 * deciding, and then writing, with a window in between that two tabs can
 * both get through.
 */
export async function acceptInvitation(
  token: string,
  userId: number,
): Promise<AcceptResult> {
  const rows = await unscoped.acceptInvitation(await hashToken(token), userId);
  const row = rows[0];
  if (!row || row.status !== "ok") {
    return { status: (row?.status ?? "missing") as "missing" };
  }

  return {
    status: "ok",
    orgId: Number(row.org_id),
    slug: row.slug!,
    role: row.role!,
  };
}

/**
 * Telling the workspace somebody joined.
 *
 * Separate from `acceptInvitation` because that one runs as definer without
 * a tenant scope, and writing a notification there would be writing to a
 * tenant table from a function that deliberately has no tenant. Here the new
 * member's own membership supplies the scope, so the ordinary policy applies.
 */
export async function announceJoin(
  orgId: number,
  userId: number,
  name: string,
) {
  await withOrg(
    orgId,
    async (tx) => {
      await insertNotification(tx, orgId, {
        kind: "invite",
        actorId: userId,
        message: `${name} joined the workspace`,
      });
    },
    userId,
  );
}
