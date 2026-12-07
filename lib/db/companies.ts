import "server-only";
import {
  COMPANIES_PAGE,
  EMPTY_SUMMARY,
  weightedProbability,
  type CompanySummary,
} from "@/lib/companies";
import { withOrg, type Tx } from "@/lib/db/client";
import { insertNotification } from "@/lib/db/notifications";

/**
 * Companies, with their pipeline figures computed from deals.
 *
 * ## What changed from the prototype
 *
 * `openDeals`, `pipelineValue` and `winProbability` used to be columns in a
 * fixture file, and `companyHealth` / `companyActivity` multiplied one of
 * them by constants — `winProbability * 0.372`, `openDeals * 15` — to fill a
 * dashboard. Every one of those numbers is now an aggregate over real rows.
 *
 * The per-account versions of the last two live in `lib/db/company-detail.ts`,
 * because the detail panel reads them over a window this list has no notion
 * of.
 *
 * They are derived on read rather than stored. A stored count is a count that
 * disagrees with the deals behind it the first time one moves, and then
 * somebody has to decide which number is true.
 *
 * ## The fan-out trap
 *
 * Joining companies to deals *and* activities in one query multiplies the
 * rows: a company with 3 deals and 10 activities produces 30, and SUM over
 * that counts every deal ten times. The aggregates are therefore lateral
 * subqueries, each independent, each counting its own table once.
 */

export type CompanyRow = {
  revision: number;
  id: number;
  name: string;
  segment: string | null;
  logoUrl: string | null;
  ownerId: number | null;
  ownerName: string | null;
  ownerAvatar: string | null;
  ownerEmail: string | null;
  openDeals: number;
  /** Minor units. Formatted at the edge, never summed as a float. */
  pipelineValueMinor: number;
  currency: string;
  /** 0–100, weighted by deal value: a big deal at 20% outranks a small one at 90%. */
  winProbability: number;
  lastActivityAt: Date | null;
  lastActivityKind: string | null;
  /** Activity count per week over the window. Zeros included, so a quiet
   *  stretch is a flat line rather than a gap the chart joins across. */
  trend: number[];
  /** Null when nothing has ever happened, which is different from zero. */
  daysSinceActivity: number | null;
  stages: string[];
};

export type CompanyQuery = {
  ownerId?: number | null;
  /** The "Unassigned" owner filter, which is not an id and not "any". */
  unassignedOwner?: boolean;
  /**
   * A segment, or the name of a stage one of the open deals sits in.
   *
   * One parameter for both because that is what the chips on a row are: the
   * segment followed by the stages of its open deals, so "filter by this
   * chip" has to test both. Matching by name rather than by stage id is
   * deliberate too — two pipelines each have a "Discovery", the row shows
   * one chip for it, and a filter that picked one pipeline's id would hide
   * accounts whose chip the user is looking at.
   */
  stage?: string | null;
  /** Days. Companies with no activity at all are excluded when this is set. */
  activityWindow?: number | null;
  sortBy?:
    | "pipelineValue"
    | "name"
    | "openDeals"
    | "winProbability"
    | "lastActivity";
  search?: string | null;
  /**
   * How many rows to return, capped at `COMPANIES_PAGE`.
   *
   * The screen never sets this — it takes the cap. It exists so the
   * truncation path can be exercised without inserting five hundred and one
   * companies, and a test that cannot reach a branch is a branch nobody has
   * checked.
   */
  limit?: number;
  offset?: number;
};

/*
 * Sort expressions, resolved through a map.
 *
 * ORDER BY cannot take a bound parameter, so this is the one value that
 * reaches the statement as text — and it reaches it only by matching a key
 * here. Anything else falls back rather than being interpolated, which is
 * what stops a caller choosing arbitrary SQL.
 *
 * Unqualified, because they are applied to the `base` CTE below rather than
 * to the tables it reads.
 */
const SORTS = {
  pipelineValue: "pipeline_value_minor DESC NULLS LAST",
  name: "name ASC",
  openDeals: "open_deals DESC NULLS LAST",
  winProbability: "win_probability DESC NULLS LAST",
  lastActivity: "last_activity_at DESC NULLS LAST",
} as const;

export type CompanyPage = {
  rows: CompanyRow[];
  /**
   * Every company the filters match. Larger than `rows.length` when the page
   * is capped, which is the only way the screen can know to say so.
   */
  matched: number;
  summary: CompanySummary;
};

type DbCompany = {
  revision: number;
  id: string;
  name: string;
  segment: string | null;
  logo_url: string | null;
  owner_id: string | null;
  owner_name: string | null;
  owner_avatar: string | null;
  owner_email: string | null;
  open_deals: number | null;
  pipeline_value_minor: string | null;
  currency: string | null;
  win_probability: number | null;
  last_activity_at: Date | null;
  last_activity_kind: string | null;
  days_since_activity: number | null;
  stages: string[] | null;
  trend: number[] | null;
  /*
   * Window aggregates over the whole filtered set, repeated on every row
   * because that is what `OVER ()` does. Read off the first row; identical
   * on all of them.
   */
  matched: string;
  total_pipeline_minor: string | null;
  total_open_deals: string | null;
  probability_by_value: string | null;
  probability_sum: string | null;
  largest_pipeline_minor: string | null;
  unassigned_count: string;
  quiet_count: string;
};

/**
 * One page of companies, plus the totals for everything that matched.
 *
 * ## Why this is three stages and not one SELECT
 *
 * `count(*) OVER ()` cannot be answered without visiting every matched row,
 * so the window aggregates defeat any attempt by the planner to stop at the
 * LIMIT. That is unavoidable — a total is a total. What *is* avoidable is
 * paying for the expensive part of each row along the way: the twelve-bucket
 * activity series behind each sparkline is a `generate_series` and a join
 * per company, and running it for ten thousand accounts to display five
 * hundred is waste with no output.
 *
 * So `base` applies the filters and the two cheap aggregates the filters and
 * the totals need, `page` computes the windows and takes the slice, and only
 * then is the trend joined — for the rows that survived.
 *
 * ## Filters are parameters, not interpolated text
 *
 * Every optional filter is bound as `$n` and made inert by a NULL check in
 * the SQL itself, rather than by appending a fragment to the statement. One
 * statement, one plan, and nothing a caller supplies is ever parsed as SQL.
 */
export async function listCompanies(
  orgId: number,
  filters: CompanyQuery = {},
): Promise<CompanyPage> {
  const {
    ownerId = null,
    unassignedOwner = false,
    stage = null,
    activityWindow = null,
    sortBy = "pipelineValue",
    search = null,
    limit = COMPANIES_PAGE,
    offset = 0,
  } = filters;

  const order = SORTS[sortBy] ?? SORTS.pipelineValue;
  // Clamped rather than trusted: a caller asking for more than the cap gets
  // the cap, which is what makes the cap one.
  const take = Math.max(1, Math.min(Math.trunc(limit), COMPANIES_PAGE));

  return withOrg(orgId, async (tx) => {
    const { rows } = await tx.query<DbCompany>(
      `
      WITH base AS (
        SELECT
          c.id, c.revision, c.name, c.segment, c.logo_url,
          c.owner_id, u.name AS owner_name, u.avatar_url AS owner_avatar,
          u.email AS owner_email,
          d.open_deals, d.pipeline_value_minor, d.currency, d.win_probability,
          a.last_activity_at, a.last_activity_kind, a.days_since_activity,
          d.stages
        FROM companies c
        LEFT JOIN users u ON u.id = c.owner_id

        /*
         * Deals, aggregated once. LATERAL rather than a join on the outer
         * query so this subquery runs per company and cannot multiply rows
         * against the activity aggregate below it.
         */
        LEFT JOIN LATERAL (
          SELECT
            count(*)::int AS open_deals,
            coalesce(sum(dl.value_minor), 0) AS pipeline_value_minor,
            coalesce(min(dl.currency), 'USD') AS currency,
            /*
             * Value-weighted, not a plain average. A $500k deal at 20% and a
             * $5k deal at 90% average to 55%, which describes neither — the
             * money is what a forecast is about.
             *
             * Falls back to the unweighted mean when every open deal is worth
             * zero, because dividing by zero value would otherwise be NULL.
             */
            coalesce(
              CASE WHEN sum(dl.value_minor) > 0
                   THEN round(sum(dl.probability * dl.value_minor)::numeric
                              / sum(dl.value_minor))
                   ELSE round(avg(dl.probability))
              END, 0)::int AS win_probability,
            array_remove(array_agg(DISTINCT s.name), NULL) AS stages
          FROM deals dl
          JOIN pipeline_stages s ON s.id = dl.stage_id
          WHERE dl.company_id = c.id
            AND dl.deleted_at IS NULL
            AND dl.closed_at IS NULL
            AND s.outcome = 'open'
        ) d ON true

        /*
         * The last activity, and its age in whole days.
         *
         * The age is computed here, once, because three things downstream
         * have to agree about it: the column the table prints, the window
         * filter, and the quiet count in the footer. When the filter
         * compared raw timestamps instead, an activity logged exactly 30
         * days ago fell outside "last 30 days" — because by the time the
         * query ran it was 30 days and a few seconds old — while the column
         * beside it, floored, still read 30. Flooring once removes the
         * disagreement rather than papering over it.
         */
        LEFT JOIN LATERAL (
          SELECT act.occurred_at AS last_activity_at,
                 act.kind       AS last_activity_kind,
                 floor(extract(epoch FROM now() - act.occurred_at) / 86400)::int
                                AS days_since_activity
          FROM activities act
          WHERE act.company_id = c.id
          ORDER BY act.occurred_at DESC
          LIMIT 1
        ) a ON true

        WHERE c.deleted_at IS NULL
          AND ($1::bigint IS NULL OR c.owner_id = $1::bigint)
          -- "Unassigned" is a third state, not an id and not "any owner".
          AND ($2::boolean IS NOT TRUE OR c.owner_id IS NULL)
          AND ($3::text   IS NULL OR c.name ILIKE '%' || $3::text || '%')
          /*
           * Segment OR open-deal stage name, because the chips on a row are
           * exactly that list and the filter follows the chips. Repeating
           * the lateral's own conditions keeps the two in step: a stage the
           * aggregate would not have put on the row must not match here.
           */
          AND ($4::text   IS NULL
               OR c.segment = $4::text
               OR EXISTS (
                    SELECT 1
                      FROM deals dx
                      JOIN pipeline_stages sx ON sx.id = dx.stage_id
                     WHERE dx.company_id = c.id
                       AND sx.name = $4::text
                       AND sx.outcome = 'open'
                       AND dx.deleted_at IS NULL
                       AND dx.closed_at IS NULL))
          /*
           * An account nobody has ever touched has a NULL day count, and
           * NULL <= anything is NULL rather than true — so it drops out once
           * a window is chosen and stays in when none is. That asymmetry is
           * the whole point: "never" is not a number larger than every
           * window, it is a different answer. A sentinel standing in for it
           * is what hid every untouched company from this table.
           */
          AND ($5::int    IS NULL OR a.days_since_activity <= $5::int)
      ),

      page AS (
        SELECT base.*,
               count(*)                  OVER () AS matched,
               sum(pipeline_value_minor) OVER () AS total_pipeline_minor,
               sum(open_deals)           OVER () AS total_open_deals,
               sum(win_probability::numeric * pipeline_value_minor)
                                         OVER () AS probability_by_value,
               sum(win_probability)      OVER () AS probability_sum,
               max(pipeline_value_minor) OVER () AS largest_pipeline_minor,
               count(*) FILTER (WHERE owner_id IS NULL)
                                         OVER () AS unassigned_count,
               /*
                * Floored days, reusing days_since_activity rather than
                * re-deriving it from the timestamp — an account 30.5 days
                * quiet is 30 whole days quiet, and this figure and the column
                * above have to agree about which it is.
                */
               count(*) FILTER (WHERE days_since_activity IS NULL
                                   OR days_since_activity > 30)
                                         OVER () AS quiet_count
        FROM base
        ORDER BY ${order}, id
        LIMIT $6::int OFFSET $7::int
      )

      /*
       * Twelve weekly buckets for the row sparkline, generated from a series
       * so an empty week is a zero. Without the series the chart would join
       * across missing points and a quiet month would look busy.
       */
      SELECT page.*, t.trend
      FROM page
      LEFT JOIN LATERAL (
        SELECT array_agg(n ORDER BY bucket) AS trend
        FROM (
          SELECT g.bucket, count(act.id)::int AS n
            FROM generate_series(
                   date_trunc('week', now() - interval '11 weeks'),
                   date_trunc('week', now()),
                   interval '1 week') AS g(bucket)
            LEFT JOIN activities act
              ON act.company_id = page.id
             AND date_trunc('week', act.occurred_at) = g.bucket
             /*
              * The series bounds the buckets; this bounds the scan. Without
              * it the join read every activity the company had ever had,
              * computed a week for each and threw away everything older
              * than eleven — for every row on the page. The predicate is
              * on the bare column so activities_company_idx, which is
              * (org_id, company_id, occurred_at DESC), can range on it;
              * date_trunc(week, occurred_at) = bucket alone cannot.
              */
             AND act.occurred_at >= date_trunc('week', now() - interval '11 weeks')
           GROUP BY g.bucket
        ) weekly
      ) t ON true
      -- Again, because a lateral join does not promise to preserve the order
      -- the CTE chose.
      ORDER BY ${order}, id`,
      [
        ownerId,
        unassignedOwner,
        search,
        stage,
        activityWindow,
        take,
        Math.max(0, Math.min(10_000_000, Math.trunc(offset))),
      ],
    );

    const first = rows[0];

    return {
      rows: rows.map((r) => ({
        id: Number(r.id),
        revision: r.revision,
        name: r.name,
        segment: r.segment,
        logoUrl: r.logo_url,
        ownerId: r.owner_id === null ? null : Number(r.owner_id),
        ownerName: r.owner_name,
        ownerAvatar: r.owner_avatar,
        ownerEmail: r.owner_email,
        openDeals: r.open_deals ?? 0,
        pipelineValueMinor: Number(r.pipeline_value_minor ?? 0),
        currency: r.currency ?? "USD",
        winProbability: r.win_probability ?? 0,
        lastActivityAt: r.last_activity_at,
        lastActivityKind: r.last_activity_kind,
        daysSinceActivity: r.days_since_activity,
        stages: r.stages ?? [],
        trend: r.trend ?? [],
      })),
      // No rows means no window values to read, which is zero matched rather
      // than an unknown.
      matched: first ? Number(first.matched) : 0,
      summary: first
        ? {
            pipelineMinor: Number(first.total_pipeline_minor ?? 0),
            openDeals: Number(first.total_open_deals ?? 0),
            weightedProbability: weightedProbability(
              Number(first.total_pipeline_minor ?? 0),
              Number(first.probability_by_value ?? 0),
              Number(first.probability_sum ?? 0),
              Number(first.matched),
            ),
            largestPipelineMinor: Number(first.largest_pipeline_minor ?? 0),
            unassigned: Number(first.unassigned_count),
            quiet: Number(first.quiet_count),
          }
        : EMPTY_SUMMARY,
    };
  });
}

/**
 * Gives a new organisation a working board.
 *
 * Scoped, and it has to be. `app_seed_default_pipeline` writes rows into
 * `pipelines` and `pipeline_stages`, both of which carry the ordinary policy
 * — so it needs a scope like any other tenant write.
 *
 * It used to sit on the `unscoped` object beside `app_signup`, which looked
 * right because both run during sign-up. It was not: `app_signup` sets the
 * scope inside its own transaction, and that setting is transaction-local by
 * design, so it is gone by the time a *separate* statement runs. Sign-up then
 * failed on the second call with "new row violates row-level security policy
 * for table pipelines".
 *
 * The manual check missed it because psql ran both inside one BEGIN/COMMIT,
 * and the test missed it because it called the function inside `asOrg`.
 * Neither resembled what the application actually does.
 */
export async function seedDefaultPipeline(orgId: number) {
  return withOrg(orgId, (tx) =>
    tx.query("SELECT app_seed_default_pipeline($1)", [orgId]),
  );
}

/**
 * The deals a pipeline figure actually describes.
 *
 * Shared by creating one company and importing several, because the split
 * has a property worth keeping in one place: the value divides evenly with
 * the remainder on the first deal, so the deals add back up to the figure
 * that was typed, to the cent. Two copies of that arithmetic is how one of
 * them ends up a few cents out, and then every later check of "does the
 * pipeline match" is ambiguous.
 */
type DealShape = {
  name: string;
  ownerId: number | null;
  /** Minor units, already converted at the edge. */
  pipelineValueMinor: number;
  openDeals: number;
  winProbability: number;
  stageId: number | null;
  dealLabel: string;
};

async function insertDeals(
  tx: Tx,
  orgId: number,
  companyId: number,
  input: DealShape,
) {
  if (input.openDeals <= 0 || input.stageId === null) return;

  const stage = await tx.query<{ pipeline_id: string }>(
    `SELECT pipeline_id FROM pipeline_stages
      WHERE id = $1 AND deleted_at IS NULL AND outcome = 'open'`,
    [input.stageId],
  );

  // RLS already refused another tenant's stage; this catches a stage id
  // that is closed or deleted, which a policy cannot know is wrong.
  if (!stage.rows[0]) throw new Error("That pipeline stage is not available.");
  const pipelineId = Number(stage.rows[0].pipeline_id);

  const per = Math.floor(input.pipelineValueMinor / input.openDeals);
  const remainder = input.pipelineValueMinor - per * input.openDeals;

  for (let i = 0; i < input.openDeals; i += 1) {
    await tx.query(
      `INSERT INTO deals (org_id, company_id, pipeline_id, stage_id, owner_id,
                          name, value_minor, currency, probability)
       VALUES ($1, $2, $3, $4, $5, $6, $7, 'USD', $8)`,
      [
        orgId,
        companyId,
        pipelineId,
        input.stageId,
        input.ownerId,
        input.openDeals === 1
          ? `${input.name} — ${input.dealLabel}`
          : `${input.name} — ${input.dealLabel} ${i + 1}`,
        per + (i === 0 ? remainder : 0),
        input.winProbability,
      ],
    );
  }
}

/**
 * Creating a company, and the deals the form's numbers actually describe.
 *
 * ## Why this writes more than one table
 *
 * The form asks for a pipeline value, a number of open deals and a win
 * probability. None of those is a column on `companies` — they are aggregates
 * over `deals`, which is the whole reason the dashboard stopped being
 * fiction. So "create a company worth $400k across 3 deals" has to create
 * three deals, or the company appears with $0 and the form lied.
 *
 * The value is split evenly with the remainder on the first deal, so the
 * total matches to the cent. A seed that is a few cents out makes every later
 * arithmetic check ambiguous.
 *
 * ## One transaction
 *
 * Company, deals and the opening activity commit together. A company with no
 * deals because the second statement failed is worse than no company: it
 * looks like real, empty account rather than a failed submission.
 */
export type NewCompanyInput = {
  name: string;
  segment: string | null;
  ownerId: number | null;
  logoUrl: string | null;
  /** Minor units, already converted at the edge. */
  pipelineValueMinor: number;
  openDeals: number;
  winProbability: number;
  stageId: number | null;
  dealLabel: string;
  interactionDate: string | null;
  interactionLabel: string | null;
};

export async function createCompany(
  orgId: number,
  userId: number,
  input: NewCompanyInput,
): Promise<{ id: number }> {
  return withOrg(
    orgId,
    async (tx) => {
      const company = await tx.query<{ id: string }>(
        `INSERT INTO companies (org_id, name, segment, owner_id, logo_url)
         VALUES ($1, $2, $3, $4, $5)
         RETURNING id`,
        [orgId, input.name, input.segment, input.ownerId, input.logoUrl],
      );
      const companyId = Number(company.rows[0]!.id);

      await insertDeals(tx, orgId, companyId, input);

      if (input.interactionLabel) {
        await tx.query(
          `INSERT INTO activities (org_id, company_id, user_id, kind, subject, occurred_at)
           VALUES ($1, $2, $3, 'note', $4, coalesce($5::timestamptz, now()))`,
          [
            orgId,
            companyId,
            userId,
            input.interactionLabel,
            input.interactionDate,
          ],
        );
      }

      await insertNotification(tx, orgId, {
        kind: "update",
        actorId: userId,
        companyId,
        message: `added ${input.name}`,
      });

      return { id: companyId };
    },
    userId,
  );
}

/**
 * Re-assigning a set of accounts to one owner, or to nobody.
 *
 * The companies table has had a checkbox on every row and one in its header
 * since the prototype. Ticking them moved `selectedIds` in a client store
 * that nothing else read, so selecting a hundred accounts and selecting none
 * did exactly the same amount. This is what a selection is for.
 *
 * ## IS DISTINCT FROM, not =
 *
 * Rows already owned by this person are left alone, so re-assigning a
 * selection that is half already-correct touches half of it, reports half,
 * and does not tell the new owner twice. `<>` would have skipped the rows
 * going from NULL to somebody, which is the common case.
 *
 * ## The notification goes to the new owner
 *
 * They are the person for whom this is news. One notification for the batch
 * rather than one per account: being handed twelve accounts is one event,
 * and twelve bell entries for it is how people stop reading the bell.
 */
export async function assignOwner(
  orgId: number,
  userId: number,
  companyIds: number[],
  ownerId: number | null,
): Promise<number> {
  if (companyIds.length === 0) return 0;

  return withOrg(
    orgId,
    async (tx) => {
      /*
       * `= ANY($1::bigint[])` rather than an IN list built by hand: one
       * statement and one plan whatever the size of the selection, and
       * nothing the caller sends is ever parsed as SQL. Another tenant's id
       * in the array matches no row, because the policy has already removed
       * those rows from this statement's view.
       */
      const { rows } = await tx.query<{ id: string; name: string }>(
        `UPDATE companies
            SET owner_id = $2::bigint, updated_at = now()
          WHERE id = ANY($1::bigint[])
            AND deleted_at IS NULL
            AND owner_id IS DISTINCT FROM $2::bigint
          RETURNING id, name`,
        [companyIds, ownerId],
      );

      if (rows.length > 0 && ownerId !== null && ownerId !== userId) {
        await insertNotification(tx, orgId, {
          kind: "update",
          userId: ownerId,
          actorId: userId,
          // Only when it is one account, because a notification that links
          // to one of twelve has picked a favourite for no reason.
          companyId: rows.length === 1 ? Number(rows[0]!.id) : null,
          message:
            rows.length === 1
              ? `assigned you ${rows[0]!.name}`
              : `assigned you ${rows.length} accounts`,
        });
      }

      return rows.length;
    },
    userId,
  );
}

/**
 * Names and ids, for a picker.
 *
 * `listCompanies` is the wrong query for a dropdown: it runs four lateral
 * aggregates and a twelve-bucket series per row to build a table nobody is
 * looking at while they choose which account a deal belongs to.
 */
export type CompanyOption = { id: number; name: string };

export async function listCompanyOptions(
  orgId: number,
  limit = 500,
): Promise<CompanyOption[]> {
  return withOrg(orgId, async (tx) => {
    const { rows } = await tx.query<{ id: string; name: string }>(
      `SELECT id, name FROM companies
        WHERE deleted_at IS NULL
        ORDER BY name
        LIMIT $1::int`,
      [limit],
    );
    return rows.map((row) => ({ id: Number(row.id), name: row.name }));
  });
}

/**
 * Editing an account, and taking one out of circulation.
 *
 * ## The hole this fills
 *
 * Until now the only thing about a company that could change after creation
 * was its owner, and `deleted_at` existed on the table and in every query's
 * WHERE clause while nothing anywhere ever set it. So a name typed wrong was
 * typed wrong permanently, and a company added by mistake stayed on the
 * screen forever. Both are things a person hits in their first ten minutes.
 *
 * ## Archive, not DELETE
 *
 * `crm_app` has no DELETE privilege on companies — `isolation.test.ts`
 * asserts it — and that is deliberate rather than an oversight to work
 * around. A company has deals and activities hanging off it, and a hard
 * delete either destroys that history or fails on a foreign key. Stamping
 * `deleted_at` hides the account from every list while the record of what
 * happened with it survives, and makes the mistake reversible.
 */
export type CompanyPatch = {
  revision: number;
  name: string;
  segment: string | null;
  ownerId: number | null;
  logoUrl: string | null;
};

export type CompanyWriteResult =
  | { ok: true; companyId: number }
  | { ok: false; reason: "not-found" | "conflict" };

export async function updateCompany(
  orgId: number,
  userId: number,
  companyId: number,
  patch: CompanyPatch,
): Promise<CompanyWriteResult> {
  return withOrg(
    orgId,
    async (tx) => {
      const current = await tx.query<{
        revision: number;
        name: string;
        segment: string | null;
        owner_id: string | null;
        logo_url: string | null;
      }>(
        `SELECT revision, name, segment, owner_id, logo_url
           FROM companies
          WHERE id = $1 AND deleted_at IS NULL FOR UPDATE`,
        [companyId],
      );

      // RLS has already removed another tenant's rows from this statement's
      // view, so "no row" is either a bad id or an archived account.
      const row = current.rows[0];
      if (!row) return { ok: false, reason: "not-found" } as const;

      if (row.revision !== patch.revision)
        return { ok: false, reason: "conflict" } as const;

      const before = {
        name: row.name,
        segment: row.segment,
        ownerId: row.owner_id === null ? null : Number(row.owner_id),
        logoUrl: row.logo_url,
      };

      /*
       * The log says what changed, not that something did. "segment
       * Mid-Market → Enterprise" is a sentence an account review can use;
       * "updated the company" is one it cannot.
       */
      const changes: string[] = [];
      if (before.name !== patch.name) changes.push(`renamed to ${patch.name}`);
      if (before.segment !== patch.segment) {
        changes.push(
          patch.segment === null
            ? "segment cleared"
            : `segment ${before.segment ?? "none"} → ${patch.segment}`,
        );
      }
      if (before.ownerId !== patch.ownerId) {
        changes.push(
          patch.ownerId === null ? "owner cleared" : "owner changed",
        );
      }
      if (before.logoUrl !== patch.logoUrl) {
        changes.push(patch.logoUrl === null ? "logo removed" : "logo replaced");
      }

      // Nothing differs, so nothing is written — no row touched, no activity,
      // no `updated_at` moved. Opening a form and closing it is not an edit.
      if (changes.length === 0) return { ok: true, companyId } as const;

      await tx.query(
        `UPDATE companies
            SET name = $2, segment = $3, owner_id = $4, logo_url = $5,
                updated_at = now()
          WHERE id = $1`,
        [companyId, patch.name, patch.segment, patch.ownerId, patch.logoUrl],
      );

      await tx.query(
        `INSERT INTO activities (org_id, company_id, user_id, kind, subject)
         VALUES ($1, $2, $3, 'note', $4)`,
        [orgId, companyId, userId, changes.join(", ").slice(0, 200)],
      );

      // Being handed an account is news. Renaming one is not.
      if (
        patch.ownerId !== null &&
        patch.ownerId !== before.ownerId &&
        patch.ownerId !== userId
      ) {
        await insertNotification(tx, orgId, {
          kind: "update",
          userId: patch.ownerId,
          actorId: userId,
          companyId,
          message: `assigned you ${patch.name}`,
        });
      }

      return { ok: true, companyId } as const;
    },
    userId,
  );
}

/**
 * Archiving a selection, and putting it back.
 *
 * Plural for the same reason `assignOwner` is: the table has checkboxes, so
 * "archive these eleven" is one thing a person does, and eleven round trips
 * to do it is eleven chances to half-finish.
 *
 * Both return the rows they actually moved. That is what makes undo exact —
 * restoring the ids that were archived, not the ids that were selected, so
 * an account that was already archived before the click is not resurrected
 * by undoing somebody else's work.
 */
export async function archiveCompanies(
  orgId: number,
  userId: number,
  companyIds: number[],
): Promise<{ id: number; name: string }[]> {
  if (companyIds.length === 0) return [];

  return withOrg(
    orgId,
    async (tx) => {
      /*
       * `deleted_at IS NULL` in the WHERE makes this idempotent: archiving
       * twice moves nothing the second time rather than resetting the
       * timestamp, so an undo restores the state before the first click.
       */
      const { rows } = await tx.query<{ id: string; name: string }>(
        `UPDATE companies
            SET deleted_at = now(), updated_at = now()
          WHERE id = ANY($1::bigint[]) AND deleted_at IS NULL
          RETURNING id, name`,
        [companyIds],
      );

      if (rows.length > 0) {
        /*
         * No `companyId` on the notification even when it is a single
         * account. Every link to a company opens a panel that reads a row
         * this organisation can no longer see, so the name goes in the
         * message rather than behind a link that dead-ends.
         */
        await insertNotification(tx, orgId, {
          kind: "update",
          actorId: userId,
          message:
            rows.length === 1
              ? `archived ${rows[0]!.name}`
              : `archived ${rows.length} accounts`,
        });
      }

      return rows.map((row) => ({ id: Number(row.id), name: row.name }));
    },
    userId,
  );
}

export async function restoreCompanies(
  orgId: number,
  userId: number,
  companyIds: number[],
): Promise<{ id: number; name: string }[]> {
  if (companyIds.length === 0) return [];

  return withOrg(
    orgId,
    async (tx) => {
      const { rows } = await tx.query<{ id: string; name: string }>(
        `UPDATE companies
            SET deleted_at = NULL, updated_at = now()
          WHERE id = ANY($1::bigint[]) AND deleted_at IS NOT NULL AND merged_into_id IS NULL
          RETURNING id, name`,
        [companyIds],
      );

      if (rows.length > 0) {
        await insertNotification(tx, orgId, {
          kind: "update",
          actorId: userId,
          // Visible again, so this one can carry the link.
          companyId: rows.length === 1 ? Number(rows[0]!.id) : null,
          message:
            rows.length === 1
              ? `restored ${rows[0]!.name}`
              : `restored ${rows.length} accounts`,
        });
      }

      return rows.map((row) => ({ id: Number(row.id), name: row.name }));
    },
    userId,
  );
}

/**
 * Every account name already in the workspace.
 *
 * The import preview needs to tell somebody that forty of their two hundred
 * rows are accounts they already have, before they press the button rather
 * than after. Names only, and not through `listCompanies`: that query caps
 * at five hundred rows and computes six aggregates per row, none of which
 * this needs, and a cap is exactly wrong here — a name past row five hundred
 * is still a name already taken.
 */
/**
 * Accounts as the contacts import needs them: an id and a name.
 *
 * A contacts CSV names the employer as a string, and this is what turns it
 * into a link. Not `listCompanies`, which caps at five hundred rows and
 * computes six aggregates per row — a cap is exactly wrong here, because an
 * account past row five hundred still employs people.
 */
export async function companyChoices(
  orgId: number,
): Promise<{ id: number; name: string }[]> {
  return withOrg(orgId, async (tx) => {
    const { rows } = await tx.query<{ id: string; name: string }>(
      `SELECT id, name FROM companies WHERE deleted_at IS NULL ORDER BY name`,
    );
    return rows.map((row) => ({ id: Number(row.id), name: row.name }));
  });
}

export async function companyNames(orgId: number): Promise<string[]> {
  return withOrg(orgId, async (tx) => {
    const { rows } = await tx.query<{ name: string }>(
      `SELECT name FROM companies WHERE deleted_at IS NULL ORDER BY name`,
    );
    return rows.map((row) => row.name);
  });
}

/**
 * Importing a file of accounts.
 *
 * ## One transaction for the whole file
 *
 * Every company, its deals and its opening note commit together or none of
 * them do. A partial import is the worst outcome available: the person
 * cannot tell which rows landed, re-running the file duplicates whatever
 * did, and the figures in between belong to no version of their data.
 *
 * Rows that cannot be written were removed before this is called — the
 * preview showed them and the action re-checked them. What arrives here is
 * the set the person agreed to.
 *
 * ## One notification, not one per row
 *
 * The same rule as assigning a selection an owner. Importing two hundred
 * accounts is one event; two hundred bell entries for it is how people stop
 * reading the bell.
 *
 * ## The stage is resolved once by the caller
 *
 * A CSV has no pipeline column, so imported deals land in the default
 * pipeline's first open stage — looked up once rather than per row. When the
 * workspace has no open stage at all the companies are still written, just
 * without deals, which is why this takes a nullable stage rather than
 * refusing the file.
 */
export type ImportCompanyInput = {
  name: string;
  segment: string | null;
  ownerId: number | null;
  /** Minor units, already converted at the edge. */
  pipelineValueMinor: number;
  openDeals: number;
  winProbability: number;
  interactionDate: string | null;
  interactionLabel: string | null;
};

export async function importCompanies(
  orgId: number,
  userId: number,
  rows: ImportCompanyInput[],
  stageId: number | null,
): Promise<{ companies: { id: number; name: string }[]; deals: number }> {
  if (rows.length === 0) return { companies: [], deals: 0 };

  return withOrg(
    orgId,
    async (tx) => {
      /*
       * Three statements for the whole file, not three or more per row.
       *
       * It was an INSERT per company, a stage lookup and an INSERT per deal,
       * and an INSERT per activity — a 500-row file with three deals each was
       * over two thousand round trips inside one transaction. Triggers,
       * constraints and RLS still apply per row; only the round trips are
       * batched. What each row writes is unchanged: the same names, the same
       * cent-exact split with the remainder on the first deal.
       *
       * ## Ids come back in file order
       *
       * The companies are inserted from `unnest … WITH ORDINALITY` ordered by
       * position, and a bigserial is drawn as each row is produced, so this
       * statement's ids ascend in file order even if another session inserts
       * concurrently. Sorting the returned ids therefore lines them up with
       * `rows`, which is what lets the deals and activities below be built
       * without a name lookup (names are not unique).
       */
      const inserted = await tx.query<{ id: string }>(
        `WITH added AS (
           INSERT INTO companies (org_id, name, segment, owner_id)
           SELECT $1, t.name, t.segment, t.owner_id
             FROM unnest($2::text[], $3::text[], $4::bigint[])
                  WITH ORDINALITY AS t(name, segment, owner_id, ord)
            ORDER BY t.ord
           RETURNING id
         )
         SELECT id FROM added ORDER BY id`,
        [
          orgId,
          rows.map((r) => r.name),
          rows.map((r) => r.segment),
          rows.map((r) => r.ownerId),
        ],
      );
      const ids = inserted.rows.map((r) => Number(r.id));
      if (ids.length !== rows.length)
        throw new Error("Import wrote an unexpected number of companies.");
      const companies = rows.map((row, i) => ({ id: ids[i]!, name: row.name }));

      let deals = 0;
      if (stageId !== null && rows.some((r) => r.openDeals > 0)) {
        const stage = await tx.query<{ pipeline_id: string }>(
          `SELECT pipeline_id FROM pipeline_stages
            WHERE id = $1 AND deleted_at IS NULL AND outcome = 'open'`,
          [stageId],
        );
        // RLS already refused another tenant's stage; this catches a stage id
        // that is closed or deleted, which a policy cannot know is wrong.
        if (!stage.rows[0])
          throw new Error("That pipeline stage is not available.");
        const pipelineId = Number(stage.rows[0].pipeline_id);

        const dealRows: {
          company: number;
          owner: number | null;
          name: string;
          value: number;
          probability: number;
        }[] = [];
        rows.forEach((row, i) => {
          if (row.openDeals <= 0) return;
          const per = Math.floor(row.pipelineValueMinor / row.openDeals);
          const remainder = row.pipelineValueMinor - per * row.openDeals;
          for (let n = 0; n < row.openDeals; n += 1)
            dealRows.push({
              company: ids[i]!,
              owner: row.ownerId,
              // Named for where they came from, so an account imported with
              // three deals and no detail is traceable to the file rather
              // than looking like somebody typed three identical ones.
              name:
                row.openDeals === 1
                  ? `${row.name} — Imported`
                  : `${row.name} — Imported ${n + 1}`,
              value: per + (n === 0 ? remainder : 0),
              probability: row.winProbability,
            });
        });
        await tx.query(
          `INSERT INTO deals (org_id, company_id, pipeline_id, stage_id, owner_id,
                              name, value_minor, currency, probability)
           SELECT $1, d.company_id, $2, $3, d.owner_id, d.name, d.value_minor, 'USD', d.probability
             FROM unnest($4::bigint[], $5::bigint[], $6::text[], $7::bigint[], $8::int[])
                  WITH ORDINALITY AS d(company_id, owner_id, name, value_minor, probability, ord)
            ORDER BY d.ord`,
          [
            orgId,
            pipelineId,
            stageId,
            dealRows.map((d) => d.company),
            dealRows.map((d) => d.owner),
            dealRows.map((d) => d.name),
            dealRows.map((d) => d.value),
            dealRows.map((d) => d.probability),
          ],
        );
        deals = dealRows.length;
      }

      const notes = rows.flatMap((row, i) =>
        row.interactionLabel
          ? [{ company: ids[i]!, label: row.interactionLabel, date: row.interactionDate }]
          : [],
      );
      if (notes.length)
        await tx.query(
          `INSERT INTO activities (org_id, company_id, user_id, kind, subject, occurred_at)
           SELECT $1, a.company_id, $2, 'note', a.subject, coalesce(a.occurred::timestamptz, now())
             FROM unnest($3::bigint[], $4::text[], $5::text[])
                  WITH ORDINALITY AS a(company_id, subject, occurred, ord)
            ORDER BY a.ord`,
          [
            orgId,
            userId,
            notes.map((n) => n.company),
            notes.map((n) => n.label),
            notes.map((n) => n.date),
          ],
        );

      await insertNotification(tx, orgId, {
        kind: "update",
        actorId: userId,
        // Deliberately not tied to one company: the event is the import, and
        // pinning it to whichever row happened to be first would send anyone
        // who clicked the notification to an arbitrary account.
        companyId: null,
        message:
          companies.length === 1
            ? `imported ${companies[0]!.name}`
            : `imported ${companies.length} companies`,
      });

      return { companies, deals };
    },
    userId,
  );
}
