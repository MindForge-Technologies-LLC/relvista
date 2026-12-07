import "server-only";
import { withOrg } from "@/lib/db/client";

/**
 * One person in this organisation, and the book of business they carry.
 *
 * ## What this replaces
 *
 * The profile panel read `profileByName()` — a fixture that derived an email
 * from a name (`sarah.nguyen@crm.com`), a phone number from an array index,
 * and a job title from `i % 3`. The four statistics under it were sums over
 * whichever of the nineteen hardcoded companies happened to carry a matching
 * owner string. Clicking an owner in the table showed you a person who did
 * not exist, holding accounts that were not theirs.
 *
 * Everything here is a row. Where the fixture invented a field the database
 * does not have — a phone number, a job title — the panel now shows what it
 * does have: the membership role, and when they joined.
 *
 * ## Identity is the user id, never the name
 *
 * The old call was `openProfile(company.owner)`, a display name. Two
 * colleagues called Chen are then one person, and "Unassigned" is somebody.
 * The id travels instead, and it is still only a *reference*: the scope comes
 * from the session, so an id from another organisation reads nothing.
 *
 * ## Totals are exact, the list is capped
 *
 * `row_number()` caps the accounts list while the window sums run over the
 * whole set, so "Pipeline" is the person's real total rather than the total
 * of the first fifty rows. Summing a truncated list is the kind of wrong that
 * looks plausible for months.
 */

const ACCOUNTS_SHOWN = 50;

export type PersonAccount = {
  id: number;
  name: string;
  logoUrl: string | null;
  segment: string | null;
  openDeals: number;
  pipelineValueMinor: number;
  winProbability: number;
};

export type PersonProfile = {
  id: number;
  name: string;
  email: string;
  avatarUrl: string | null;
  role: string;
  joinedAt: Date;
  accounts: PersonAccount[];
  totals: {
    accounts: number;
    openDeals: number;
    pipelineValueMinor: number;
    winProbability: number;
  };
  lastActivityAt: Date | null;
};

type DbPerson = {
  id: string;
  name: string;
  email: string;
  avatar_url: string | null;
  role: string;
  joined_at: Date;
  last_activity_at: Date | null;
};

type DbAccount = {
  id: string;
  name: string;
  logo_url: string | null;
  segment: string | null;
  open_deals: number;
  value_minor: string;
  weighted_minor: string;
  win_probability: number;
  total_accounts: string;
  total_open_deals: string;
  total_value_minor: string;
  total_weighted_minor: string;
};

export async function personProfile(
  orgId: number,
  userId: number,
): Promise<PersonProfile | null> {
  return withOrg(orgId, async (tx) => {
    /*
     * The membership join is the authorisation, not a decoration. `users` is
     * a global table — it holds everybody who has ever signed in — so
     * selecting from it by id alone would hand out the name and email of a
     * stranger. A row comes back only for somebody this organisation has a
     * membership for, and the policy on `memberships` already restricts that
     * to the scoped organisation.
     */
    const { rows: people } = await tx.query<DbPerson>(
      `SELECT u.id, u.name, u.email, u.avatar_url, m.role,
              m.created_at AS joined_at,
              (SELECT max(act.occurred_at) FROM activities act
                WHERE act.user_id = u.id) AS last_activity_at
         FROM memberships m
         JOIN users u ON u.id = m.user_id
        WHERE m.user_id = $1::bigint
          AND m.deleted_at IS NULL
          AND u.deleted_at IS NULL
        LIMIT 1`,
      [userId],
    );

    const person = people[0];
    if (!person) return null;

    const { rows: accounts } = await tx.query<DbAccount>(
      `
      WITH owned AS (
        SELECT c.id, c.name, c.logo_url, c.segment,
               coalesce(d.open_deals, 0)                  AS open_deals,
               coalesce(d.value_minor, 0)                 AS value_minor,
               coalesce(d.weighted_minor, 0)              AS weighted_minor
          FROM companies c
          /*
           * Same lateral aggregate as the companies list, and for the same
           * reason: joining deals on the outer query would multiply a
           * company by its deals and count each one again per activity.
           */
          LEFT JOIN LATERAL (
            SELECT count(*)::int                          AS open_deals,
                   sum(dl.value_minor)                    AS value_minor,
                   sum(dl.value_minor * dl.probability)   AS weighted_minor
              FROM deals dl
              JOIN pipeline_stages s ON s.id = dl.stage_id
             WHERE dl.company_id = c.id
               AND dl.deleted_at IS NULL
               AND dl.closed_at IS NULL
               AND s.outcome = 'open'
          ) d ON true
         WHERE c.deleted_at IS NULL
           AND c.owner_id = $1::bigint
      )
      SELECT * FROM (
        SELECT id, name, logo_url, segment, open_deals, value_minor,
               weighted_minor,
               -- Value-weighted per company, matching the table's column.
               CASE WHEN value_minor > 0
                    THEN round(weighted_minor::numeric / value_minor)::int
                    ELSE 0
               END                                        AS win_probability,
               count(*)            OVER () AS total_accounts,
               sum(open_deals)     OVER () AS total_open_deals,
               sum(value_minor)    OVER () AS total_value_minor,
               sum(weighted_minor) OVER () AS total_weighted_minor,
               row_number() OVER (ORDER BY value_minor DESC, name) AS rn
          FROM owned
      ) ranked
       WHERE rn <= $2::int
       ORDER BY rn`,
      [userId, ACCOUNTS_SHOWN],
    );

    // Window totals repeat on every row, so any row carries them — and when
    // there are no rows there is nothing to carry, which is zero accounts.
    const first = accounts[0];
    const totalValue = Number(first?.total_value_minor ?? 0);
    const totalWeighted = Number(first?.total_weighted_minor ?? 0);

    return {
      id: Number(person.id),
      name: person.name,
      email: person.email,
      avatarUrl: person.avatar_url,
      role: person.role,
      joinedAt: person.joined_at,
      accounts: accounts.map((a) => ({
        id: Number(a.id),
        name: a.name,
        logoUrl: a.logo_url,
        segment: a.segment,
        openDeals: a.open_deals,
        pipelineValueMinor: Number(a.value_minor),
        winProbability: a.win_probability,
      })),
      totals: {
        accounts: Number(first?.total_accounts ?? 0),
        openDeals: Number(first?.total_open_deals ?? 0),
        pipelineValueMinor: totalValue,
        // Weighted across the person's whole book, not the mean of the
        // per-company percentages — a rep with one large late-stage deal and
        // nine small early ones is not "the average of ten numbers".
        winProbability: totalValue > 0 ? Math.round(totalWeighted / totalValue) : 0,
      },
      lastActivityAt: person.last_activity_at,
    };
  });
}
