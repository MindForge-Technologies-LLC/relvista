import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { app, asOrg, closeAll, migrator, truncateAll, type Sql } from "./harness";
import { endPool } from "@/lib/db/client";
import { loadForecast, setForecastTarget } from "@/lib/db/forecast";

/**
 * The forecast.
 *
 * Dates are built relative to `now()` in SQL rather than written as
 * literals, so these say the same thing in January as in December and do
 * not start failing on the first of a month.
 *
 * The cases worth having are the three buckets that are easy to lose: a
 * deal whose close date has passed must not flatter the current month, a
 * deal with no date at all must appear somewhere, and a won deal belongs to
 * the month it closed rather than the month it was once expected to.
 */

let acme: number;
let rep: number;
let rival: number;
let company: number;
let openStage: number;
let wonStage: number;
let lostStage: number;
let pipeline: number;

/** The first of the current month, as the server sees it. */
async function thisMonth() {
  const [row] = await migrator<{ p: string }[]>`
    SELECT date_trunc('month', now())::date::text AS p`;
  return row!.p;
}

async function monthKey(offset: number) {
  const [row] = await migrator<{ k: string }[]>`
    SELECT to_char(date_trunc('month', now()) + make_interval(months => ${offset}), 'YYYY-MM') AS k`;
  return row!.k;
}

/** A deal closing `months` from now, or with no close date when null. */
async function deal(
  tx: Sql,
  stageId: number,
  valueMinor: number,
  probability: number,
  months: number | null,
  closedMonths?: number,
) {
  const [row] = await tx<{ id: string }[]>`
    INSERT INTO deals (org_id, company_id, pipeline_id, stage_id, name,
                       value_minor, probability, expected_close, closed_at)
    VALUES (${acme}, ${company}, ${pipeline}, ${stageId}, 'Deal',
            ${valueMinor}, ${probability},
            ${months === null ? null : null}::date, NULL)
    RETURNING id`;
  const id = Number(row!.id);

  if (months !== null) {
    await tx`
      UPDATE deals
         SET expected_close = (date_trunc('month', now())
                               + make_interval(months => ${months})
                               + interval '9 days')::date
       WHERE id = ${id}`;
  }
  if (closedMonths !== undefined) {
    await tx`
      UPDATE deals
         SET closed_at = date_trunc('month', now())
                         + make_interval(months => ${closedMonths})
                         + interval '3 days'
       WHERE id = ${id}`;
  }
  return id;
}

beforeEach(async () => {
  await truncateAll();

  const [a] = await app<{ org_id: string; user_id: string }[]>`
    SELECT org_id, user_id FROM app_signup('Acme', 'acme', 'rep@acme.test', 'Acme Rep')`;
  acme = Number(a!.org_id);
  rep = Number(a!.user_id);

  const [r] = await app<{ org_id: string }[]>`
    SELECT org_id FROM app_signup('Rival', 'rival', 'rep@rival.test', 'Rival Rep')`;
  rival = Number(r!.org_id);

  await asOrg(acme, (tx) => tx`SELECT app_seed_default_pipeline(${acme})`);

  const [c] = await migrator<{ id: string }[]>`
    INSERT INTO companies (org_id, name) VALUES (${acme}, 'Acme Customer') RETURNING id`;
  company = Number(c!.id);

  const rows = await migrator<{ id: string; pipeline_id: string; outcome: string; position: number }[]>`
    SELECT s.id, s.pipeline_id, s.outcome, s.position
      FROM pipeline_stages s JOIN pipelines p ON p.id = s.pipeline_id
     WHERE p.org_id = ${acme} ORDER BY s.position`;
  pipeline = Number(rows[0]!.pipeline_id);
  openStage = Number(rows.find((s) => s.outcome === "open")!.id);
  wonStage = Number(rows.find((s) => s.outcome === "won")!.id);
  lostStage = Number(rows.find((s) => s.outcome === "lost")!.id);
});

afterAll(async () => {
  await Promise.all([closeAll(), endPool()]);
});

describe("loadForecast", () => {
  it("buckets open deals by the month they are expected to close", async () => {
    await asOrg(acme, async (tx) => {
      await deal(tx, openStage, 100_000, 50, 0);
      await deal(tx, openStage, 300_000, 20, 2);
    });

    const forecast = await loadForecast(acme);
    const now = await monthKey(0);
    const plusTwo = await monthKey(2);

    const current = forecast.periods.find((p) => p.key === now)!;
    expect(current.openDeals).toBe(1);
    expect(current.openValueMinor).toBe(100_000);
    // 100,000 × 50% — the part of the month to plan on.
    expect(current.weightedMinor).toBe(50_000);

    const later = forecast.periods.find((p) => p.key === plusTwo)!;
    expect(later.openValueMinor).toBe(300_000);
    expect(later.weightedMinor).toBe(60_000);
  });

  it("keeps a passed close date out of the current month", async () => {
    await asOrg(acme, async (tx) => {
      await deal(tx, openStage, 400_000, 50, -2);
    });

    const forecast = await loadForecast(acme);
    const overdue = forecast.periods.find((p) => p.key === "overdue")!;

    expect(overdue.openValueMinor).toBe(400_000);
    // Overdue leads the table: it is a question for today, not a period.
    expect(forecast.periods[0]!.key).toBe("overdue");

    const now = await monthKey(0);
    const current = forecast.periods.find((p) => p.key === now)!;
    expect(current.openValueMinor).toBe(0);
  });

  it("shows open pipeline with no close date rather than dropping it", async () => {
    await asOrg(acme, async (tx) => {
      await deal(tx, openStage, 250_000, 40, null);
    });

    const forecast = await loadForecast(acme);
    const unscheduled = forecast.periods.at(-1)!;

    // A forecast that hides these improves whenever somebody skips a field.
    expect(unscheduled.key).toBe("unscheduled");
    expect(unscheduled.openValueMinor).toBe(250_000);
  });

  it("counts a won deal in the month it closed, not the month it was due", async () => {
    await asOrg(acme, async (tx) => {
      // Expected three months out, actually closed last month.
      await deal(tx, wonStage, 900_000, 100, 3, -1);
      await deal(tx, lostStage, 500_000, 0, 0, -1);
    });

    const forecast = await loadForecast(acme);
    const previous = await monthKey(-1);
    const expected = await monthKey(3);
    const lastMonth = forecast.periods.find((p) => p.key === previous)!;

    expect(lastMonth.wonValueMinor).toBe(900_000);
    expect(lastMonth.lostValueMinor).toBe(500_000);
    /*
     * The month it was expected in is still on the table — it is inside the
     * window — but it holds nothing, because a closed deal is not open
     * pipeline wherever it was once due.
     */
    const due = forecast.periods.find((p) => p.key === expected)!;
    expect(due.openValueMinor).toBe(0);
    expect(due.wonValueMinor).toBe(0);
  });

  it("shows a month outside the window when something is in it", async () => {
    await asOrg(acme, async (tx) => {
      await deal(tx, openStage, 700_000, 30, 18);
    });

    const forecast = await loadForecast(acme);
    const ahead = await monthKey(18);
    const far = forecast.periods.find((p) => p.key === ahead);

    // Hiding it would make the totals disagree with the pipeline.
    expect(far?.openValueMinor).toBe(700_000);
  });

  it("shows the months ahead even when they are empty", async () => {
    const forecast = await loadForecast(acme);
    const months = forecast.periods.filter((p) => p.startsOn !== null);

    expect(months).toHaveLength(6);
    const now = await monthKey(0);
    expect(months[0]!.key).toBe(now);
    expect(months.every((p) => p.openDeals === 0)).toBe(true);
  });

  it("sees nothing of another organisation's pipeline", async () => {
    await asOrg(acme, async (tx) => {
      await deal(tx, openStage, 100_000, 50, 1);
    });

    const forecast = await loadForecast(rival);
    expect(forecast.periods.every((p) => p.openValueMinor === 0)).toBe(true);
  });
});

describe("setForecastTarget", () => {
  it("attaches a target to its month", async () => {
    const period = await thisMonth();
    await setForecastTarget(acme, rep, period, 2_000_000);

    const forecast = await loadForecast(acme);
    const current = forecast.periods.find((p) => p.startsOn === period)!;
    expect(current.targetMinor).toBe(2_000_000);
  });

  it("keeps the old number when it changes, and uses the newest", async () => {
    const period = await thisMonth();
    await setForecastTarget(acme, rep, period, 2_000_000);
    await setForecastTarget(acme, rep, period, 1_500_000);

    const rows = await migrator<{ amount_minor: string }[]>`
      SELECT amount_minor FROM forecast_targets ORDER BY id`;
    // A number quietly moved down late in the quarter is the thing this
    // table exists to remember.
    expect(rows.map((r) => Number(r.amount_minor))).toEqual([2_000_000, 1_500_000]);

    const forecast = await loadForecast(acme);
    expect(forecast.periods.find((p) => p.startsOn === period)!.targetMinor).toBe(
      1_500_000,
    );
  });

  it("writes nothing when the target has not moved", async () => {
    const period = await thisMonth();
    await setForecastTarget(acme, rep, period, 2_000_000);
    await setForecastTarget(acme, rep, period, 2_000_000);

    const rows = await migrator<{ id: string }[]>`SELECT id FROM forecast_targets`;
    expect(rows).toHaveLength(1);
  });

  it("refuses a period that is not the first of a month", async () => {
    await expect(
      setForecastTarget(acme, rep, "2027-03-17", 1_000),
    ).rejects.toThrow(/forecast_targets_period_is_month/);
  });

  it("keeps one tenant's targets out of another's", async () => {
    const period = await thisMonth();
    await setForecastTarget(acme, rep, period, 2_000_000);

    const theirs = await loadForecast(rival);
    expect(theirs.periods.every((p) => p.targetMinor === null)).toBe(true);
  });
});
