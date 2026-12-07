-- A number to measure the forecast against.
--
-- The Forecast tab was an empty state that said, correctly, that a forecast
-- is not the board's weighted total with a different heading: it is that
-- total split by close period and set against a target. The split is a query
-- over deals that already exist. The target is the part with nowhere to live,
-- and this is it.
--
-- ## One row per month, append-only
--
-- SELECT and INSERT are granted; UPDATE and DELETE are not. Changing a
-- target inserts, and the newest row for a month is the number in force.
--
-- The history is the reason. A quarterly number that was quietly moved down
-- in the last week of the quarter is the single most useful thing a forecast
-- table can remember, and an UPDATE would erase it. It also means the person
-- and the date on a target describe the decision that set it rather than the
-- last person to open the screen.
--
-- ## Why `period` is a date and not a year and a month
--
-- The first of the month, constrained to actually be the first. Two integer
-- columns would need their own ordering, their own range checks and a
-- composite key, and every query would rebuild a date from them anyway.

CREATE TABLE IF NOT EXISTS forecast_targets (
  id           bigserial   PRIMARY KEY,
  org_id       bigint      NOT NULL REFERENCES organisations(id),
  -- The first day of the month this target is for.
  period       date        NOT NULL,
  -- Cents, like every other money column here.
  amount_minor bigint      NOT NULL,
  /*
   * Who set it. Nullable so a target outlives the person who set it —
   * the commitment belongs to the team, not to an employment record.
   */
  set_by       bigint      REFERENCES users(id),
  created_at   timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE forecast_targets DROP CONSTRAINT IF EXISTS forecast_targets_period_is_month;
ALTER TABLE forecast_targets ADD CONSTRAINT forecast_targets_period_is_month
  CHECK (period = date_trunc('month', period)::date);

ALTER TABLE forecast_targets DROP CONSTRAINT IF EXISTS forecast_targets_amount_nonnegative;
ALTER TABLE forecast_targets ADD CONSTRAINT forecast_targets_amount_nonnegative
  CHECK (amount_minor >= 0);

-- The read: the newest row per month for one organisation.
CREATE INDEX IF NOT EXISTS forecast_targets_current
  ON forecast_targets (org_id, period, created_at DESC);

--------------------------------------------------------------------------------
-- Isolation, on the same terms as every other tenant table
--------------------------------------------------------------------------------

ALTER TABLE forecast_targets ENABLE ROW LEVEL SECURITY;
ALTER TABLE forecast_targets FORCE  ROW LEVEL SECURITY;
DROP POLICY IF EXISTS forecast_targets_isolation ON forecast_targets;
CREATE POLICY forecast_targets_isolation ON forecast_targets
  USING (org_id = app_current_org_id())
  WITH CHECK (org_id = app_current_org_id());

GRANT SELECT, INSERT ON forecast_targets TO crm_app;
GRANT USAGE, SELECT ON forecast_targets_id_seq TO crm_app;

COMMENT ON TABLE forecast_targets IS
  'What a month is supposed to bring in. Append-only: the newest row per period is the number in force, and the older ones are the record of it being changed.';
