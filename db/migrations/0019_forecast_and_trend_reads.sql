-- The two reads that get slower the longer a workspace is used.
--
-- Both were found by measuring the hot paths rather than by a failure: they
-- are correct today and were going to get worse every week, which is the
-- kind of problem that is cheap now and an incident later.
--
-- ## The forecast's closed deals had no index to use
--
-- `loadForecast` asks for every closed deal, grouped by month:
--
--   WHERE d.deleted_at IS NULL AND d.closed_at IS NOT NULL
--
-- The three indexes on `deals` are `(org_id, company_id)`, `(org_id,
-- stage_id)` and `(org_id, expected_close) WHERE closed_at IS NULL`. The
-- first two key on the wrong column and the third is partial on exactly the
-- rows this query excludes, so none of them can serve it. Every load of the
-- forecast screen therefore scanned every deal the organisation had ever
-- closed — a set that only grows, and grows fastest for the customers who
-- use the product most.
--
-- The partial predicate repeats the query's own WHERE clause so the planner
-- can prove the index covers it, and keeps the index to the closed deals,
-- which is the minority of rows in a healthy pipeline.

CREATE INDEX IF NOT EXISTS deals_closed_idx
  ON deals (org_id, closed_at)
  WHERE closed_at IS NOT NULL AND deleted_at IS NULL;

COMMENT ON INDEX deals_closed_idx IS
  'The forecast''s closed-deal aggregate. Complements deals_open_idx, which is partial on the opposite condition.';

-- ## The sparkline read a company's whole history to draw twelve weeks
--
-- The activity trend joins `activities` to a twelve-bucket `generate_series`
-- on `date_trunc('week', occurred_at) = bucket`. The series bounds the
-- buckets; it does not bound the scan. So for every row on the page the
-- lateral read every activity that company had ever had, computed a week
-- for each, and discarded everything older than eleven weeks.
--
-- The query now states the lower bound as well, which is a change in
-- `lib/db/companies.ts`. This index is what makes that bound cheap: ordered
-- on the column being ranged, under the company it belongs to.
--
-- `activities_company_idx` is `(org_id, company_id, occurred_at DESC)` and
-- already exists, so this is only worth adding if it differs — it does not.
-- Left here as a comment rather than a duplicate index, because a second
-- index on the same columns costs writes and buys nothing.

