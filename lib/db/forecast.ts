import "server-only";
import { withOrg } from "@/lib/db/client";

/**
 * The forecast: open pipeline by the month it is expected to close, what has
 * already closed in each month, and the number each month was given.
 *
 * ## Why this is not the board with a different heading
 *
 * The Forecast tab was an empty state that said so, and it was right: the
 * board's weighted total answers "how much is in play", which is a different
 * question from "are we going to make the quarter". The split by close
 * period and the comparison with a target are the whole difference, and both
 * needed something that did not exist — the second needed a table.
 *
 * ## Three buckets that are not months
 *
 * `overdue` is open deals whose expected close has already passed. They are
 * the most important rows on the screen and the easiest to lose: bucketed by
 * their own month they would scroll off the top, and folded into this month
 * they would flatter it.
 *
 * `unscheduled` is open deals with no close date at all. A forecast that
 * silently drops them is a forecast that improves every time somebody
 * forgets to fill in a field.
 *
 * Deals already won or lost are counted in the month they *closed*, not the
 * month they were expected to — `closed_at` is when it happened, and
 * attainment is a question about what happened.
 *
 * ## Bucketing is the database's job
 *
 * `date_trunc` runs in the session's time zone, which is UTC on the server
 * and in CI. Doing it in JavaScript instead would bucket by the reader's
 * clock, so the same deal would sit in December for one colleague and
 * January for another, and the two of them would never agree on the number.
 */

/** Months shown, counting the current one. */
export const MONTHS_SHOWN = 6;

export type ForecastPeriod = {
  /** "2027-03" for a month, or "overdue" / "unscheduled". */
  key: string;
  label: string;
  /** The first of the month, ISO. Null for the two buckets that are not one. */
  startsOn: string | null;
  openDeals: number;
  openValueMinor: number;
  /** Sum of value × probability: the part of the open pipeline to plan on. */
  weightedMinor: number;
  wonDeals: number;
  wonValueMinor: number;
  lostDeals: number;
  lostValueMinor: number;
  /** Null when nobody has set one, which is different from a target of zero. */
  targetMinor: number | null;
};

export type Forecast = {
  periods: ForecastPeriod[];
  /** Open pipeline with no close date, and open pipeline already past due. */
  currency: string;
};

type DbOpen = {
  period: string | null;
  overdue: boolean;
  deals: number;
  value_minor: string;
  weighted_minor: string;
};

type DbClosed = {
  period: string;
  outcome: string;
  deals: number;
  value_minor: string;
};

const MONTH_LABEL = new Intl.DateTimeFormat("en-US", {
  month: "short",
  year: "numeric",
  timeZone: "UTC",
});

function monthKey(iso: string) {
  return iso.slice(0, 7);
}

function emptyPeriod(key: string, label: string, startsOn: string | null): ForecastPeriod {
  return {
    key,
    label,
    startsOn,
    openDeals: 0,
    openValueMinor: 0,
    weightedMinor: 0,
    wonDeals: 0,
    wonValueMinor: 0,
    lostDeals: 0,
    lostValueMinor: 0,
    targetMinor: null,
  };
}

export async function loadForecast(orgId: number): Promise<Forecast> {
  return withOrg(orgId, async (tx) => {
    /*
     * Open deals. `overdue` is computed in SQL against the same `now()` the
     * month list below is built from, so a deal cannot be both overdue and
     * in the current month — which is what comparing two separately
     * captured clocks would eventually produce.
     */
    const open = await tx.query<DbOpen>(
      `SELECT CASE
                WHEN d.expected_close IS NULL THEN NULL
                WHEN d.expected_close < date_trunc('month', now())::date THEN NULL
                ELSE date_trunc('month', d.expected_close)::date
              END::text AS period,
              (d.expected_close IS NOT NULL
                AND d.expected_close < date_trunc('month', now())::date) AS overdue,
              count(*)::int AS deals,
              coalesce(sum(d.value_minor), 0) AS value_minor,
              coalesce(round(sum(d.value_minor * d.probability)::numeric / 100), 0)
                AS weighted_minor
         FROM deals d
         JOIN pipeline_stages s ON s.id = d.stage_id
        WHERE d.deleted_at IS NULL
          AND d.closed_at IS NULL
          AND s.outcome = 'open'
        GROUP BY 1, 2`,
    );

    const closed = await tx.query<DbClosed>(
      `SELECT date_trunc('month', d.closed_at)::date::text AS period,
              s.outcome,
              count(*)::int AS deals,
              coalesce(sum(d.value_minor), 0) AS value_minor
         FROM deals d
         JOIN pipeline_stages s ON s.id = d.stage_id
        WHERE d.deleted_at IS NULL
          AND d.closed_at IS NOT NULL
          AND s.outcome IN ('won', 'lost')
        GROUP BY 1, 2`,
    );

    const targets = await tx.query<{ period: string; amount_minor: string }>(
      `SELECT DISTINCT ON (period) period::text, amount_minor
         FROM forecast_targets
        ORDER BY period, created_at DESC, id DESC`,
    );

    const months = await tx.query<{ starts_on: string }>(
      `SELECT g::date::text AS starts_on
         FROM generate_series(
                date_trunc('month', now()),
                date_trunc('month', now()) + make_interval(months => $1::int - 1),
                interval '1 month') AS g`,
      [MONTHS_SHOWN],
    );

    const currency = await tx.query<{ currency: string }>(
      `SELECT coalesce(min(currency), 'USD') AS currency
         FROM deals WHERE deleted_at IS NULL`,
    );

    const overdue = emptyPeriod("overdue", "Overdue", null);
    const unscheduled = emptyPeriod("unscheduled", "No close date", null);

    const byMonth = new Map<string, ForecastPeriod>();
    for (const row of months.rows) {
      const key = monthKey(row.starts_on);
      byMonth.set(
        key,
        emptyPeriod(key, MONTH_LABEL.format(new Date(`${row.starts_on}T00:00:00Z`)), row.starts_on),
      );
    }

    /*
     * A month outside the window still has to appear if anything is in it:
     * a deal expected two years out, or a target somebody set ahead. Hiding
     * it would make the column totals disagree with the pipeline.
     */
    function periodFor(startsOn: string): ForecastPeriod {
      const key = monthKey(startsOn);
      let period = byMonth.get(key);
      if (!period) {
        period = emptyPeriod(
          key,
          MONTH_LABEL.format(new Date(`${startsOn}T00:00:00Z`)),
          startsOn,
        );
        byMonth.set(key, period);
      }
      return period;
    }

    for (const row of open.rows) {
      const target =
        row.overdue ? overdue : row.period === null ? unscheduled : periodFor(row.period);
      target.openDeals += row.deals;
      target.openValueMinor += Number(row.value_minor);
      target.weightedMinor += Number(row.weighted_minor);
    }

    for (const row of closed.rows) {
      const period = periodFor(row.period);
      if (row.outcome === "won") {
        period.wonDeals += row.deals;
        period.wonValueMinor += Number(row.value_minor);
      } else {
        period.lostDeals += row.deals;
        period.lostValueMinor += Number(row.value_minor);
      }
    }

    for (const row of targets.rows) {
      periodFor(row.period).targetMinor = Number(row.amount_minor);
    }

    const sorted = [...byMonth.values()].sort((a, b) => a.key.localeCompare(b.key));

    return {
      // Overdue first: it is the part of the forecast that needs an answer
      // today. Unscheduled last, because it is a data-quality problem rather
      // than a period.
      periods: [
        ...(overdue.openDeals > 0 ? [overdue] : []),
        ...sorted,
        ...(unscheduled.openDeals > 0 ? [unscheduled] : []),
      ],
      currency: currency.rows[0]?.currency ?? "USD",
    };
  });
}

/**
 * Sets the number for one month.
 *
 * Append-only, so this inserts. Nothing is written when the amount already
 * matches the one in force — otherwise opening the screen and tabbing
 * through the targets would restamp every month with today's date and the
 * name of whoever looked.
 */
export async function setForecastTarget(
  orgId: number,
  userId: number,
  period: string,
  amountMinor: number,
): Promise<void> {
  await withOrg(
    orgId,
    (tx) =>
      tx.query(
        `INSERT INTO forecast_targets (org_id, period, amount_minor, set_by)
         SELECT $1::bigint, $2::date, $3::bigint, $4::bigint
          WHERE NOT EXISTS (
            SELECT 1
              FROM (SELECT amount_minor
                      FROM forecast_targets
                     WHERE period = $2::date
                     ORDER BY created_at DESC, id DESC
                     LIMIT 1) current
             WHERE current.amount_minor = $3::bigint)`,
        [orgId, period, amountMinor, userId],
      ),
    userId,
  );
}
