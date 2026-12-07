import "server-only";
import { withOrg, type Tx } from "@/lib/db/client";

/**
 * The bell.
 *
 * It used to render five rows from `data/notifications.ts` — the same five
 * for everybody, about companies no account contained — and "read" lived in a
 * client store, so it lasted until the next reload.
 *
 * A notification is one row; who has read it is another. See 0013 for why.
 */

export type NotificationRow = {
  id: number;
  kind: string;
  message: string;
  quote: string | null;
  createdAt: Date;
  companyId: number | null;
  companyName: string | null;
  dealId: number | null;
  actorName: string | null;
  actorAvatar: string | null;
  unread: boolean;
};

export type NewNotification = {
  kind: "mention" | "stage" | "alert" | "update" | "invite";
  message: string;
  quote?: string | null;
  companyId?: number | null;
  dealId?: number | null;
  /** The person it is for, or omitted for the whole organisation. */
  userId?: number | null;
  actorId?: number | null;
};

/**
 * Writes a notification inside somebody else's transaction.
 *
 * Takes the `tx` rather than opening its own, so telling people about an
 * event commits with the event. A notification about a deal move that
 * survived a rolled-back move would be a lie, and one that failed on its own
 * would silently lose the message.
 */
export async function insertNotification(
  tx: Tx,
  orgId: number,
  notification: NewNotification,
) {
  await tx.query(
    `INSERT INTO notifications
       (org_id, user_id, actor_id, kind, message, quote, company_id, deal_id)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
    [
      orgId,
      notification.userId ?? null,
      notification.actorId ?? null,
      notification.kind,
      notification.message,
      notification.quote ?? null,
      notification.companyId ?? null,
      notification.dealId ?? null,
    ],
  );
}

/**
 * What this person should see, newest first.
 *
 * Addressed to them or to the whole organisation. `unread` is the absence of
 * a row in `notification_reads` for this user, which is why a teammate
 * clearing their bell does not clear anybody else's.
 */
export async function listNotifications(
  orgId: number,
  userId: number,
  limit = 50,
): Promise<NotificationRow[]> {
  return withOrg(
    orgId,
    async (tx) => {
      const { rows } = await tx.query<{
        id: string;
        kind: string;
        message: string;
        quote: string | null;
        created_at: Date;
        company_id: string | null;
        company_name: string | null;
        deal_id: string | null;
        actor_name: string | null;
        actor_avatar: string | null;
        unread: boolean;
      }>(
        `SELECT n.id, n.kind, n.message, n.quote, n.created_at,
                n.company_id, c.name AS company_name, n.deal_id,
                a.name AS actor_name, a.avatar_url AS actor_avatar,
                (r.user_id IS NULL) AS unread
           FROM notifications n
           LEFT JOIN companies c ON c.id = n.company_id
           LEFT JOIN users a     ON a.id = n.actor_id
           LEFT JOIN notification_reads r
                  ON r.notification_id = n.id AND r.user_id = $1
          WHERE n.user_id IS NULL OR n.user_id = $1
          ORDER BY n.created_at DESC, n.id DESC
          LIMIT $2`,
        [userId, limit],
      );

      return rows.map((r) => ({
        id: Number(r.id),
        kind: r.kind,
        message: r.message,
        quote: r.quote,
        createdAt: r.created_at,
        companyId: r.company_id === null ? null : Number(r.company_id),
        companyName: r.company_name,
        dealId: r.deal_id === null ? null : Number(r.deal_id),
        actorName: r.actor_name,
        actorAvatar: r.actor_avatar,
        unread: r.unread,
      }));
    },
    userId,
  );
}

/**
 * Marks notifications read for one person.
 *
 * `ON CONFLICT DO NOTHING` because reading twice is not an error, and because
 * `notification_reads` has no UPDATE grant to fall back on. With no ids it
 * marks everything currently visible, which is what "mark all read" means —
 * everything they can see now, not anything that arrives later.
 */
export async function markNotificationsRead(
  orgId: number,
  userId: number,
  ids?: number[],
) {
  return withOrg(
    orgId,
    async (tx) => {
      if (ids && ids.length === 0) return { marked: 0 };

      const result = ids
        ? await tx.query(
            `INSERT INTO notification_reads (org_id, notification_id, user_id)
             SELECT $1, n.id, $2 FROM notifications n
              WHERE n.id = ANY($3::bigint[])
                AND (n.user_id IS NULL OR n.user_id = $2)
             ON CONFLICT DO NOTHING`,
            [orgId, userId, ids],
          )
        : await tx.query(
            `INSERT INTO notification_reads (org_id, notification_id, user_id)
             SELECT $1, n.id, $2 FROM notifications n
              WHERE n.user_id IS NULL OR n.user_id = $2
             ON CONFLICT DO NOTHING`,
            [orgId, userId],
          );

      return { marked: result.rowCount ?? 0 };
    },
    userId,
  );
}
