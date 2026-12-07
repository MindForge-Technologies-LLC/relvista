/**
 * The parts of an invitation both sides of the wire need.
 *
 * `lib/db/invitations.ts` is `server-only`, which is right: it holds the
 * token hashing and the queries. But the invite screen is a client component
 * and needs the role list to build its picker and the row shape to render,
 * and importing those from the server module drags the whole thing — crypto,
 * pool and all — into the browser bundle, which `server-only` exists to stop.
 *
 * Same split as `lib/companies.ts` beside `lib/db/companies.ts`.
 */

export const INVITABLE_ROLES = ["admin", "member", "viewer"] as const;
export type InvitableRole = (typeof INVITABLE_ROLES)[number];

export function isInvitableRole(value: unknown): value is InvitableRole {
  return INVITABLE_ROLES.includes(value as InvitableRole);
}

/** How long a link stays good. Long enough to reach a holiday inbox. */
export const INVITE_TTL_DAYS = 14;

export type Invitation = {
  id: number;
  email: string;
  role: InvitableRole;
  invitedBy: string | null;
  createdAt: Date;
  expiresAt: Date;
  /** Derived on read, never stored — see `toView`. */
  status: "pending" | "accepted" | "revoked" | "expired";
};
