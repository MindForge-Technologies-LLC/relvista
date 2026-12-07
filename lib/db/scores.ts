import "server-only";
import { withOrg } from "@/lib/db/client";

/**
 * How a team rates an account.
 *
 * The panel's three cards came from `SCORE_CARDS` in `data/companies.ts`:
 * the same two titles — one of them twice — on every account in every
 * workspace, all four stars, all "High potential SN", all "Updated 2h ago"
 * in perpetuity, each attributed to one of three people who do not exist.
 * The "Save Update" button beside them closed the sheet.
 *
 * ## The newest row wins
 *
 * `company_scores` is append-only, so re-scoring inserts rather than
 * updates and the current score is a DISTINCT ON. The history that falls
 * out of this is the point rather than a side effect: a fit that dropped
 * from four to two is the sentence a deal review wants, and an UPDATE would
 * have deleted it.
 *
 * ## Nothing is written that nobody changed
 *
 * The panel saves all three cards at once, which would otherwise append
 * three rows every time somebody opened it and clicked Save. Each insert
 * carries a NOT EXISTS against the current row, so pressing Save twice
 * writes once — and the second press does not restamp the reviewer and the
 * time on a judgement that is not theirs.
 */

export const SCORE_KINDS = ["business", "technical", "commercial"] as const;

export type ScoreKind = (typeof SCORE_KINDS)[number];

export function isScoreKind(value: string): value is ScoreKind {
  return (SCORE_KINDS as readonly string[]).includes(value);
}

export type CompanyScore = {
  kind: ScoreKind;
  /** 1–5. No row at all means not scored, which is not a low score. */
  stars: number;
  verdict: string | null;
  reviewerName: string | null;
  reviewerAvatar: string | null;
  scoredAt: Date;
};

export type ScoreInput = {
  kind: ScoreKind;
  stars: number;
  verdict: string | null;
};

type DbScore = {
  kind: ScoreKind;
  stars: number;
  verdict: string | null;
  reviewer_name: string | null;
  reviewer_avatar: string | null;
  created_at: Date;
};

const CURRENT_SCORES = `
  SELECT DISTINCT ON (s.kind)
         s.kind, s.stars, s.verdict, s.created_at,
         u.name AS reviewer_name, u.avatar_url AS reviewer_avatar
    FROM company_scores s
    LEFT JOIN users u ON u.id = s.reviewer_id
   WHERE s.company_id = $1::bigint
   -- id breaks the tie when two land in the same transaction, so "current"
   -- is never whichever one the planner happened to read first.
   ORDER BY s.kind, s.created_at DESC, s.id DESC`;

function toScore(r: DbScore): CompanyScore {
  return {
    kind: r.kind,
    stars: r.stars,
    verdict: r.verdict,
    reviewerName: r.reviewer_name,
    reviewerAvatar: r.reviewer_avatar,
    scoredAt: r.created_at,
  };
}

export async function companyScores(
  orgId: number,
  companyId: number,
): Promise<CompanyScore[]> {
  return withOrg(orgId, async (tx) => {
    const { rows } = await tx.query<DbScore>(CURRENT_SCORES, [companyId]);
    return rows.map(toScore);
  });
}

/**
 * Null when the company is not this organisation's.
 *
 * Checked rather than left to the policy. `company_scores` is scoped by its
 * own `org_id`, and the foreign key to `companies` does not consult a
 * policy — so a row stamped with this organisation's id and another's
 * company id satisfies both, and lands. It would leak nothing, but it would
 * put a judgement about somebody else's customer in this workspace's table,
 * and the only moment that is cheap to prevent is before the insert.
 */
export async function saveCompanyScores(
  orgId: number,
  userId: number,
  companyId: number,
  scores: ScoreInput[],
): Promise<CompanyScore[] | null> {
  return withOrg(
    orgId,
    async (tx) => {
      const visible = await tx.query(
        `SELECT 1 FROM companies WHERE id = $1::bigint AND deleted_at IS NULL`,
        [companyId],
      );
      if (visible.rowCount === 0) return null;

      for (const score of scores) {
        await tx.query(
          `INSERT INTO company_scores
             (org_id, company_id, kind, stars, verdict, reviewer_id)
           SELECT $1::bigint, $2::bigint, $3::text, $4::int, $5::text, $6::bigint
            WHERE NOT EXISTS (
              SELECT 1
                FROM (SELECT stars, verdict
                        FROM company_scores
                       WHERE company_id = $2::bigint AND kind = $3::text
                       ORDER BY created_at DESC, id DESC
                       LIMIT 1) current
               WHERE current.stars = $4::int
                 AND current.verdict IS NOT DISTINCT FROM $5::text)`,
          [orgId, companyId, score.kind, score.stars, score.verdict, userId],
        );
      }

      const { rows } = await tx.query<DbScore>(CURRENT_SCORES, [companyId]);
      return rows.map(toScore);
    },
    userId,
  );
}

/**
 * What a score used to be.
 *
 * `company_scores` is insert-only for one reason: "technical fit went from
 * four to two in March, a week before they stalled" is the sentence a deal
 * review wants, and an UPDATE would have destroyed the evidence for it. That
 * reasoning was in the migration and in the comments, and nowhere on screen
 * — the panel showed the newest row per kind and nothing else, so the single
 * benefit of the append-only design was invisible.
 *
 * Returns only superseded rows. The current score is already on the card, and
 * repeating it as the first item of its own history reads like a duplicate.
 */

/** Per company, across all three kinds. Twelve is more revisions than any
 *  account accumulates in practice, and it bounds the panel's payload. */
export const SCORE_HISTORY_SHOWN = 12;

export async function companyScoreHistory(
  orgId: number,
  companyId: number,
): Promise<CompanyScore[]> {
  return withOrg(orgId, async (tx) => {
    const { rows } = await tx.query<DbScore>(
      `SELECT kind, stars, verdict, created_at, reviewer_name, reviewer_avatar
         FROM (
           SELECT s.kind, s.stars, s.verdict, s.created_at, s.id,
                  u.name AS reviewer_name, u.avatar_url AS reviewer_avatar,
                  /*
                   * Ranked within each kind on the same ordering CURRENT_SCORES
                   * uses, so rn = 1 is exactly the row the card is showing and
                   * the two can never disagree about which one is current.
                   */
                  row_number() OVER (
                    PARTITION BY s.kind
                    ORDER BY s.created_at DESC, s.id DESC
                  ) AS rn
             FROM company_scores s
             LEFT JOIN users u ON u.id = s.reviewer_id
            WHERE s.company_id = $1::bigint
         ) ranked
        WHERE rn > 1
        ORDER BY kind, created_at DESC, id DESC
        LIMIT $2::int`,
      [companyId, SCORE_HISTORY_SHOWN * SCORE_KINDS.length],
    );
    return rows.map(toScore);
  });
}
