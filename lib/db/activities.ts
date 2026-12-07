import "server-only";
import { withOrg } from "@/lib/db/client";

/**
 * The activity feed: what the team did, most recent first.
 *
 * Ordered by `occurred_at`, not `created_at`. A rep logging Monday's call on
 * Wednesday belongs on Monday — that distinction is the whole reason the
 * column exists, and sorting by the wrong one quietly rewrites the week.
 */

export type ActivityRow = {
  id: number;
  kind: string;
  subject: string | null;
  body: string | null;
  occurredAt: Date;
  companyId: number | null;
  companyName: string | null;
  contactName: string | null;
  dealName: string | null;
  userName: string | null;
  userAvatar: string | null;
};

type DbActivity = {
  id: string;
  kind: string;
  subject: string | null;
  body: string | null;
  occurred_at: Date;
  company_id: string | null;
  company_name: string | null;
  contact_name: string | null;
  deal_name: string | null;
  user_name: string | null;
  user_avatar: string | null;
};

export async function listActivities(
  orgId: number,
  limit = 200,
): Promise<ActivityRow[]> {
  return withOrg(orgId, async (tx) => {
    const { rows } = await tx.query<DbActivity>(
      `WITH batches AS (
         SELECT max(id) AS representative, count(*) AS count
           FROM activities GROUP BY coalesce(import_batch_id::text, id::text)
       )
       SELECT a.id, a.kind,
              CASE WHEN b.count>1 THEN 'Imported ' || b.count || ' deals' ELSE a.subject END AS subject,
              CASE WHEN b.count>1 THEN 'Individual entries remain in account and deal histories.' ELSE a.body END AS body,
              a.occurred_at,
              CASE WHEN b.count=1 THEN a.company_id END AS company_id,
              CASE WHEN b.count=1 THEN co.name END AS company_name,
              CASE WHEN b.count=1 THEN ct.name END AS contact_name,
              CASE WHEN b.count=1 THEN d.name END AS deal_name,
              u.name AS user_name, u.avatar_url AS user_avatar
         FROM batches b JOIN activities a ON a.id=b.representative
         LEFT JOIN companies co ON co.id = a.company_id
         LEFT JOIN contacts ct ON ct.id = a.contact_id
         LEFT JOIN deals d ON d.id = a.deal_id
         LEFT JOIN users u ON u.id = a.user_id
        -- Removed sample accounts keep their history — nothing here can
        -- delete it — but the feed stops listing it. Hidden, not erased.
        WHERE NOT coalesce(co.is_sample AND co.deleted_at IS NOT NULL, false)
        ORDER BY a.occurred_at DESC, a.id DESC LIMIT $1`,
      [limit],
    );

    return rows.map((r) => ({
      id: Number(r.id),
      kind: r.kind,
      subject: r.subject,
      body: r.body,
      occurredAt: r.occurred_at,
      companyId: r.company_id === null ? null : Number(r.company_id),
      companyName: r.company_name,
      contactName: r.contact_name,
      dealName: r.deal_name,
      userName: r.user_name,
      userAvatar: r.user_avatar,
    }));
  });
}
