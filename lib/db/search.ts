import "server-only";
import { withOrg } from "@/lib/db/client";

/**
 * Search across companies, contacts and deals.
 *
 * ## What this replaces
 *
 * The command menu rendered `companies` out of the client store and let cmdk
 * filter the array in the browser. That had two consequences. It could only
 * ever find the rows the companies screen had already loaded — so a contact,
 * a deal, or company 501 of 600 was unfindable — and on every other route the
 * store held the nineteen fixture companies, so ⌘K on the deals board
 * searched a different company list than the one on screen.
 *
 * ## ILIKE, and why that is fine here
 *
 * `'%' || $1 || '%'` cannot use a btree index, so these are sequential scans.
 * At this size that is the right trade: a trigram index would be faster and
 * would also mean `pg_trgm`, an index per searchable column, and a decision
 * about which columns are searchable baked into a migration. When a tenant
 * has enough rows for this to matter, `pg_trgm` on `companies.name` is the
 * first move and nothing above here changes.
 *
 * ## Three statements, one transaction
 *
 * They could be one statement with three CTEs aggregated into JSON, which
 * would be one round trip instead of three. They are not, because each kind
 * has its own natural columns and a union of them is a row type nobody can
 * read. The search is debounced and every statement is capped, so the extra
 * trips are cheaper than the confusion.
 */

/** Deliberately small. A command menu people scan, not a result page. */
const COMPANY_LIMIT = 20;
const CONTACT_LIMIT = 8;
const DEAL_LIMIT = 8;

export type SearchCompany = {
  id: number;
  name: string;
  logoUrl: string | null;
  segment: string | null;
  ownerName: string | null;
  ownerAvatar: string | null;
  openDeals: number;
  pipelineValueMinor: number;
  winProbability: number;
};

export type SearchContact = {
  id: number;
  name: string;
  email: string | null;
  title: string | null;
  companyId: number | null;
  companyName: string | null;
};

export type SearchDeal = {
  id: number;
  name: string;
  valueMinor: number;
  probability: number;
  stageName: string;
  companyId: number;
  companyName: string;
};

export type SearchResults = {
  companies: SearchCompany[];
  contacts: SearchContact[];
  deals: SearchDeal[];
  records: { id: number; label: string; href: string; kind: string }[];
};

export async function searchAll(
  orgId: number,
  query: string,
): Promise<SearchResults> {
  /*
   * Wildcards in the term are literal characters.
   *
   * `%` and `_` are LIKE metacharacters, so typing "50%" would otherwise mean
   * "anything containing 50" and a single "_" would match every row with at
   * least one character. Backslash is the default ESCAPE, so it has to be
   * escaped first or it would escape the escapes.
   */
  const term = query
    .trim()
    .slice(0, 100)
    .replace(/[\\%_]/g, (ch) => `\\${ch}`);

  // An empty box is not "match everything through a LIKE". It is the opening
  // state of the menu, which shows the biggest accounts — so the NULL makes
  // the predicate inert rather than building '%%'.
  const pattern = term.length > 0 ? `%${term}%` : null;

  return withOrg(orgId, async (tx) => {
    const { rows: companies } = await tx.query<{
      id: string;
      name: string;
      logo_url: string | null;
      segment: string | null;
      owner_name: string | null;
      owner_avatar: string | null;
      open_deals: number;
      pipeline_value_minor: string;
      win_probability: number;
    }>(
      `SELECT c.id, c.name, c.logo_url, c.segment,
              u.name AS owner_name, u.avatar_url AS owner_avatar,
              coalesce(d.open_deals, 0)  AS open_deals,
              coalesce(d.value_minor, 0) AS pipeline_value_minor,
              CASE WHEN coalesce(d.value_minor, 0) > 0
                   THEN round(d.weighted_minor::numeric / d.value_minor)::int
                   ELSE 0
              END AS win_probability
         FROM companies c
         LEFT JOIN users u ON u.id = c.owner_id
         LEFT JOIN LATERAL (
           SELECT count(*)::int                        AS open_deals,
                  sum(dl.value_minor)                  AS value_minor,
                  sum(dl.value_minor * dl.probability) AS weighted_minor
             FROM deals dl
             JOIN pipeline_stages s ON s.id = dl.stage_id
            WHERE dl.company_id = c.id
              AND dl.deleted_at IS NULL
              AND dl.closed_at IS NULL
              AND s.outcome = 'open'
         ) d ON true
        WHERE c.deleted_at IS NULL
          AND ($1::text IS NULL
               OR c.name ILIKE $1::text
               OR c.segment ILIKE $1::text
               OR u.name ILIKE $1::text)
        ORDER BY d.value_minor DESC NULLS LAST, c.name
        LIMIT $2::int`,
      [pattern, COMPANY_LIMIT],
    );

    /*
     * Contacts and deals only once somebody has typed. With no term the menu
     * is a shortlist of accounts; padding it with eight arbitrary contacts
     * and eight arbitrary deals is noise in the place a shortcut should be
     * fastest.
     */
    const { rows: contacts } = pattern
      ? await tx.query<{
          id: string;
          name: string;
          email: string | null;
          title: string | null;
          company_id: string | null;
          company_name: string | null;
        }>(
          `SELECT ct.id, ct.name, ct.email, ct.title,
                  ct.company_id, co.name AS company_name
             FROM contacts ct
             LEFT JOIN companies co
               ON co.id = ct.company_id AND co.deleted_at IS NULL
            WHERE ct.deleted_at IS NULL
              AND (ct.name ILIKE $1::text
                   OR ct.email ILIKE $1::text
                   OR ct.title ILIKE $1::text)
            ORDER BY ct.is_primary DESC, ct.name
            LIMIT $2::int`,
          [pattern, CONTACT_LIMIT],
        )
      : { rows: [] };

    const { rows: deals } = pattern
      ? await tx.query<{
          id: string;
          name: string;
          value_minor: string;
          probability: number;
          stage_name: string;
          company_id: string;
          company_name: string;
        }>(
          `SELECT dl.id, dl.name, dl.value_minor, dl.probability,
                  s.name AS stage_name,
                  dl.company_id, co.name AS company_name
             FROM deals dl
             JOIN pipeline_stages s ON s.id = dl.stage_id
             JOIN companies co ON co.id = dl.company_id
            WHERE dl.deleted_at IS NULL
              AND co.deleted_at IS NULL
              AND (dl.name ILIKE $1::text OR s.name ILIKE $1::text)
            -- Open first, then by money: a won deal from last quarter is a
            -- worse answer than an open one of the same name.
            ORDER BY (dl.closed_at IS NULL) DESC, dl.value_minor DESC
            LIMIT $2::int`,
          [pattern, DEAL_LIMIT],
        )
      : { rows: [] };

    const records = pattern
      ? (
          await tx.query<{
            id: number;
            label: string;
            href: string;
            kind: string;
          }>(
            `
      (SELECT id::float8 AS id,title AS label,'/tasks/'||id AS href,'Task' AS kind FROM tasks WHERE deleted_at IS NULL AND (title ILIKE $1 OR description ILIKE $1) ORDER BY id DESC LIMIT 8)
      UNION ALL
      (SELECT a.id::float8 AS id,coalesce(a.subject,'Activity') AS label,'/activities/'||a.id AS href,'Activity' AS kind FROM activities a WHERE (a.subject ILIKE $1 OR a.body ILIKE $1) ORDER BY a.occurred_at DESC LIMIT 8)
      UNION ALL
      (SELECT id::float8 AS id,name AS label,'/leads?q='||name AS href,'Lead' AS kind FROM leads WHERE deleted_at IS NULL AND (name ILIKE $1 OR email ILIKE $1 OR notes ILIKE $1) ORDER BY id DESC LIMIT 8)`,
            [pattern],
          )
        ).rows
      : [];
    return {
      records: records.map((r) => ({
        ...r,
        href:
          r.kind === "Lead"
            ? `/leads?q=${encodeURIComponent(r.label)}`
            : r.href,
      })),
      companies: companies.map((r) => ({
        id: Number(r.id),
        name: r.name,
        logoUrl: r.logo_url,
        segment: r.segment,
        ownerName: r.owner_name,
        ownerAvatar: r.owner_avatar,
        openDeals: r.open_deals,
        pipelineValueMinor: Number(r.pipeline_value_minor),
        winProbability: r.win_probability,
      })),
      contacts: contacts.map((r) => ({
        id: Number(r.id),
        name: r.name,
        email: r.email,
        title: r.title,
        companyId: r.company_id === null ? null : Number(r.company_id),
        companyName: r.company_name,
      })),
      deals: deals.map((r) => ({
        id: Number(r.id),
        name: r.name,
        valueMinor: Number(r.value_minor),
        probability: r.probability,
        stageName: r.stage_name,
        companyId: Number(r.company_id),
        companyName: r.company_name,
      })),
    };
  });
}
