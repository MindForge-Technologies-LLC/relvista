import "server-only";
import { withOrg } from "@/lib/db/client";

/** Built-in risk and win/loss reports, derived on read from deals.
 * Structured date-change reporting lives in slippage.ts; saved deal-filter
 * definitions and their queries live in saved-reports.ts.
 */

/** An open deal is "quiet" when its account has not been touched in this long. */
export const QUIET_DAYS = 30;

export type AtRiskReason = "overdue" | "no-close-date" | "quiet";

export type AtRiskDeal = {
  id: number;
  name: string;
  companyId: number;
  companyName: string;
  ownerName: string | null;
  stageName: string;
  valueMinor: number;
  probability: number;
  /** `YYYY-MM-DD`, or null when nobody has set one. */
  expectedClose: string | null;
  /** Days past the expected close, or null when there is no date to be past. */
  daysOverdue: number | null;
  /** Days since the account's last activity; null means it has never had one. */
  daysQuiet: number | null;
  reasons: AtRiskReason[];
};

export type AtRiskReport = {
  deals: AtRiskDeal[];
  /** Open value across every deal listed, in minor units. */
  valueMinor: number;
  counts: Record<AtRiskReason, number>;
};

/*
 * A report is read, not paged through. The cap is here so one organisation's
 * worst quarter cannot return fifty thousand rows into a server component.
 */
const REPORT_LIMIT = 200;

/**
 * Open deals that need somebody to look at them.
 *
 * Three reasons, each of which is a fact about a row rather than a judgement:
 *
 *   overdue        the expected close date has passed and the deal is open
 *   no-close-date  there is no expected close, so it cannot be forecast
 *   quiet          the account behind it has had no activity in QUIET_DAYS
 *
 * A deal can be more than one of these, and the ones that are several are
 * the ones to look at first — which is why the reasons come back as a list
 * rather than as a single worst-case label.
 *
 * Quietness is measured on the *account*, not the deal. Most activities are
 * logged against a company and carry no deal id, so a deal-level measure
 * would report almost every deal as never touched and the report would say
 * nothing.
 */
export async function dealsAtRisk(
  orgId: number,
  quietDays: number = QUIET_DAYS,
): Promise<AtRiskReport> {
  return withOrg(orgId, async (tx) => {
    const { rows } = await tx.query<{
      id: string;
      name: string;
      company_id: string;
      company_name: string;
      owner_name: string | null;
      stage_name: string;
      value_minor: string;
      probability: number;
      expected_close: string | null;
      days_overdue: number | null;
      days_quiet: number | null;
    }>(
      `WITH open_deals AS (
         SELECT d.id, d.name, d.company_id, d.value_minor, d.probability,
                to_char(d.expected_close, 'YYYY-MM-DD') AS expected_close,
                c.name AS company_name,
                s.name AS stage_name,
                u.name AS owner_name,
                (CURRENT_DATE - d.expected_close)::int AS days_overdue,
                q.days_quiet
           FROM deals d
           JOIN companies c ON c.id = d.company_id AND c.deleted_at IS NULL
           JOIN pipeline_stages s ON s.id = d.stage_id
           LEFT JOIN users u ON u.id = d.owner_id
           /*
            * Aggregated inside the lateral, so a company with a hundred
            * activities contributes one row rather than a hundred copies
            * of its deal — the fan-out that makes every sum wrong.
            */
           LEFT JOIN LATERAL (
             SELECT floor(extract(epoch FROM now() - max(act.occurred_at)) / 86400)::int
                      AS days_quiet
               FROM activities act
              WHERE act.company_id = d.company_id
           ) q ON true
          WHERE d.deleted_at IS NULL
            AND d.closed_at IS NULL
            AND s.outcome = 'open'
       )
       SELECT * FROM open_deals
        WHERE expected_close IS NULL
           OR days_overdue > 0
           OR days_quiet IS NULL
           OR days_quiet > $1::int
        ORDER BY value_minor DESC, id
        LIMIT $2::int`,
      [quietDays, REPORT_LIMIT],
    );

    const counts: Record<AtRiskReason, number> = {
      overdue: 0,
      "no-close-date": 0,
      quiet: 0,
    };
    let valueMinor = 0;

    const deals = rows.map((row) => {
      const daysQuiet = row.days_quiet;
      const reasons: AtRiskReason[] = [];

      if (row.expected_close === null) reasons.push("no-close-date");
      else if ((row.days_overdue ?? 0) > 0) reasons.push("overdue");
      // Never touched counts as the quietest of all, which is why null is
      // tested as well as a number — the same rule the companies list uses.
      if (daysQuiet === null || daysQuiet > quietDays) reasons.push("quiet");

      for (const reason of reasons) counts[reason] += 1;
      valueMinor += Number(row.value_minor);

      return {
        id: Number(row.id),
        name: row.name,
        companyId: Number(row.company_id),
        companyName: row.company_name,
        ownerName: row.owner_name,
        stageName: row.stage_name,
        valueMinor: Number(row.value_minor),
        probability: row.probability,
        expectedClose: row.expected_close,
        daysOverdue: row.days_overdue,
        daysQuiet,
        reasons,
      };
    });

    return { deals, valueMinor, counts };
  });
}

export type WinLossRow = {
  /** `YYYY-MM-DD` for the first of the month, or an owner's name. */
  key: string;
  won: number;
  wonValueMinor: number;
  lost: number;
  lostValueMinor: number;
  /** Won as a share of decided deals, 0–100. Null when nothing was decided. */
  winRate: number | null;
};

export type WinLossReport = {
  byMonth: WinLossRow[];
  byOwner: WinLossRow[];
  totals: WinLossRow;
};

/** Months of history the win/loss report covers, including this one. */
export const WIN_LOSS_MONTHS = 6;

/**
 * What was decided, and how it went.
 *
 * Only deals that actually closed: an open deal has not been won or lost and
 * counting it either way is how a win rate flatters itself. The outcome
 * comes from the stage rather than a status column, because the stage is
 * already the single place that fact lives.
 *
 * Both queries lean on `deals_closed_idx` (0019), which exists precisely
 * because this predicate had no index that could serve it.
 */
export async function winLoss(
  orgId: number,
  months: number = WIN_LOSS_MONTHS,
): Promise<WinLossReport> {
  return withOrg(orgId, async (tx) => {
    const bucket = (expression: string, since: string) =>
      `SELECT ${expression} AS key,
              count(*) FILTER (WHERE s.outcome = 'won')::int  AS won,
              coalesce(sum(d.value_minor) FILTER (WHERE s.outcome = 'won'), 0)  AS won_value,
              count(*) FILTER (WHERE s.outcome = 'lost')::int AS lost,
              coalesce(sum(d.value_minor) FILTER (WHERE s.outcome = 'lost'), 0) AS lost_value
         FROM deals d
         JOIN pipeline_stages s ON s.id = d.stage_id
         LEFT JOIN users u ON u.id = d.owner_id
        WHERE d.deleted_at IS NULL
          AND d.closed_at IS NOT NULL
          AND s.outcome IN ('won', 'lost')
          AND d.closed_at >= ${since}
        GROUP BY 1
        ORDER BY 1`;

    const since = `date_trunc('month', now()) - make_interval(months => $1::int - 1)`;

    const [byMonth, byOwner, totals] = await Promise.all([
      tx.query<DbWinLoss>(
        bucket("to_char(date_trunc('month', d.closed_at), 'YYYY-MM-DD')", since),
        [months],
      ),
      tx.query<DbWinLoss>(bucket("coalesce(u.name, 'Unassigned')", since), [months]),
      tx.query<DbWinLoss>(bucket("'all'", since), [months]),
    ]);

    return {
      byMonth: byMonth.rows.map(toWinLoss),
      byOwner: byOwner.rows.map(toWinLoss),
      totals: totals.rows[0]
        ? toWinLoss(totals.rows[0])
        : { key: "all", won: 0, wonValueMinor: 0, lost: 0, lostValueMinor: 0, winRate: null },
    };
  });
}

type DbWinLoss = {
  key: string;
  won: number;
  won_value: string;
  lost: number;
  lost_value: string;
};

function toWinLoss(row: DbWinLoss): WinLossRow {
  const decided = row.won + row.lost;
  return {
    key: row.key,
    won: row.won,
    wonValueMinor: Number(row.won_value),
    lost: row.lost,
    lostValueMinor: Number(row.lost_value),
    // Null rather than zero: nothing decided is an absence, and a 0% win
    // rate is a claim about performance that the rows do not support.
    winRate: decided === 0 ? null : Math.round((row.won / decided) * 100),
  };
}
