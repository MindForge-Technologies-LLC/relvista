-- Companies, contacts, deals and activities.
--
-- The four entities the sidebar has been advertising. Everything the screen
-- currently shows is derived from these rather than stored alongside them:
-- open-deal counts, pipeline value and win probability are answers to
-- questions about deals, and storing them would create a second version of
-- the truth that drifts the first time a deal moves.
--
-- ## Money is an integer, in minor units
--
-- `value_minor` is cents. Floating point cannot represent 0.1, so a pipeline
-- summed as a float is a pipeline that disagrees with itself by pennies and
-- then by pounds. Every amount in this product is an integer of the
-- currency's smallest unit, formatted only at the edge.
--
-- ## Probability is an integer percentage
--
-- 0 to 100, not 0.0 to 1.0. Half the industry writes one and half the other,
-- and a mismatch is a forecast out by a factor of a hundred.

--------------------------------------------------------------------------------
-- Pipelines and stages
--
-- Configurable, because the sidebar offers "North America", "EMEA Enterprise"
-- and "APAC Expansion" and because every sales team believes its stages are
-- different. A fixed enum would be the first thing a customer asked to change.
--------------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS pipelines (
  id         bigserial PRIMARY KEY,
  org_id     bigint      NOT NULL REFERENCES organisations(id),
  name       text        NOT NULL,
  position   integer     NOT NULL DEFAULT 0,
  is_default boolean     NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz
);

CREATE UNIQUE INDEX IF NOT EXISTS pipelines_one_default
  ON pipelines (org_id) WHERE is_default AND deleted_at IS NULL;

CREATE TABLE IF NOT EXISTS pipeline_stages (
  id          bigserial PRIMARY KEY,
  org_id      bigint      NOT NULL REFERENCES organisations(id),
  pipeline_id bigint      NOT NULL REFERENCES pipelines(id),
  name        text        NOT NULL,
  position    integer     NOT NULL DEFAULT 0,
  /*
   * The default probability a deal inherits on entering this stage. A rep can
   * override it per deal; this is the starting point so a forecast means
   * something before anybody has touched the slider.
   */
  probability integer     NOT NULL DEFAULT 0,
  /*
   * open | won | lost — what reaching this stage means for the deal.
   *
   * Needed as its own column rather than inferred from position, because
   * "Closed Lost" is not the last stage in every team's board and a forecast
   * that guesses gets it wrong.
   */
  outcome     text        NOT NULL DEFAULT 'open',
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  deleted_at  timestamptz
);

ALTER TABLE pipeline_stages DROP CONSTRAINT IF EXISTS pipeline_stages_outcome_check;
ALTER TABLE pipeline_stages ADD CONSTRAINT pipeline_stages_outcome_check
  CHECK (outcome IN ('open', 'won', 'lost'));

ALTER TABLE pipeline_stages DROP CONSTRAINT IF EXISTS pipeline_stages_probability_range;
ALTER TABLE pipeline_stages ADD CONSTRAINT pipeline_stages_probability_range
  CHECK (probability BETWEEN 0 AND 100);

CREATE INDEX IF NOT EXISTS pipeline_stages_pipeline_idx
  ON pipeline_stages (pipeline_id, position) WHERE deleted_at IS NULL;

--------------------------------------------------------------------------------
-- Companies
--------------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS companies (
  id          bigserial PRIMARY KEY,
  org_id      bigint      NOT NULL REFERENCES organisations(id),
  name        text        NOT NULL,
  domain      text,
  -- Enterprise | Mid-Market | SMB | Strategic. Text rather than an enum: a
  -- customer will want a fifth, and ALTER TYPE is a migration they have to
  -- wait for.
  segment     text,
  owner_id    bigint      REFERENCES users(id),
  logo_url    text,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  deleted_at  timestamptz
);

ALTER TABLE companies DROP CONSTRAINT IF EXISTS companies_name_present;
ALTER TABLE companies ADD CONSTRAINT companies_name_present
  CHECK (length(btrim(name)) BETWEEN 1 AND 200);

CREATE INDEX IF NOT EXISTS companies_org_idx
  ON companies (org_id, name) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS companies_owner_idx
  ON companies (org_id, owner_id) WHERE deleted_at IS NULL;

--------------------------------------------------------------------------------
-- Contacts
--
-- People at a company. The badge in the sidebar has claimed 38 of these since
-- the repository was published; this is the first time any exist.
--------------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS contacts (
  id         bigserial PRIMARY KEY,
  org_id     bigint      NOT NULL REFERENCES organisations(id),
  company_id bigint      REFERENCES companies(id),
  name       text        NOT NULL,
  email      text,
  phone      text,
  title      text,
  -- The person who signs. Worth its own flag rather than a job-title string,
  -- because "who decides" is a question every deal review asks.
  is_primary boolean     NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz
);

ALTER TABLE contacts DROP CONSTRAINT IF EXISTS contacts_email_shape;
ALTER TABLE contacts ADD CONSTRAINT contacts_email_shape
  CHECK (email IS NULL OR email ~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$');

CREATE UNIQUE INDEX IF NOT EXISTS contacts_one_primary
  ON contacts (company_id) WHERE is_primary AND deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS contacts_company_idx
  ON contacts (org_id, company_id) WHERE deleted_at IS NULL;

--------------------------------------------------------------------------------
-- Deals
--
-- The thing a CRM is actually for. Without this table the product is a
-- contact list with a chart on it.
--------------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS deals (
  id          bigserial PRIMARY KEY,
  org_id      bigint      NOT NULL REFERENCES organisations(id),
  company_id  bigint      NOT NULL REFERENCES companies(id),
  pipeline_id bigint      NOT NULL REFERENCES pipelines(id),
  stage_id    bigint      NOT NULL REFERENCES pipeline_stages(id),
  owner_id    bigint      REFERENCES users(id),
  name        text        NOT NULL,
  -- Cents. See the header.
  value_minor bigint      NOT NULL DEFAULT 0,
  currency    text        NOT NULL DEFAULT 'USD',
  -- 0–100. Defaults from the stage on insert; overridable per deal.
  probability integer     NOT NULL DEFAULT 0,
  expected_close date,
  /*
   * Set when the deal reaches a stage whose outcome is won or lost.
   *
   * A timestamp rather than a status column, because the status is already
   * knowable from the stage — and two places to record one fact is two places
   * that can disagree. This records *when*, which the stage cannot.
   */
  closed_at   timestamptz,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  deleted_at  timestamptz
);

ALTER TABLE deals DROP CONSTRAINT IF EXISTS deals_value_nonnegative;
ALTER TABLE deals ADD CONSTRAINT deals_value_nonnegative
  CHECK (value_minor >= 0);

ALTER TABLE deals DROP CONSTRAINT IF EXISTS deals_probability_range;
ALTER TABLE deals ADD CONSTRAINT deals_probability_range
  CHECK (probability BETWEEN 0 AND 100);

ALTER TABLE deals DROP CONSTRAINT IF EXISTS deals_currency_shape;
ALTER TABLE deals ADD CONSTRAINT deals_currency_shape
  CHECK (currency ~ '^[A-Z]{3}$');

CREATE INDEX IF NOT EXISTS deals_company_idx
  ON deals (org_id, company_id) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS deals_stage_idx
  ON deals (org_id, stage_id) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS deals_open_idx
  ON deals (org_id, expected_close) WHERE closed_at IS NULL AND deleted_at IS NULL;

--------------------------------------------------------------------------------
-- Activities
--
-- Calls, emails, meetings and notes. This is what "Activity trend" and
-- "Last interaction" will be computed from once they are no longer
-- `openDeals * 15`.
--
-- Append-only by withheld privilege: the grant at the foot of this file gives
-- SELECT and INSERT and not UPDATE or DELETE. An activity log you can edit is
-- a log nobody can rely on in a deal review.
--------------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS activities (
  id          bigserial PRIMARY KEY,
  org_id      bigint      NOT NULL REFERENCES organisations(id),
  company_id  bigint      REFERENCES companies(id),
  contact_id  bigint      REFERENCES contacts(id),
  deal_id     bigint      REFERENCES deals(id),
  user_id     bigint      REFERENCES users(id),
  -- call | email | meeting | note | task
  kind        text        NOT NULL,
  subject     text,
  body        text,
  /*
   * When it happened, which is not when it was recorded.
   *
   * A rep logging Monday's call on Wednesday must not make the account look
   * touched on Wednesday — the activity window filter would then hide an
   * account that has genuinely gone quiet.
   */
  occurred_at timestamptz NOT NULL DEFAULT now(),
  created_at  timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE activities DROP CONSTRAINT IF EXISTS activities_kind_check;
ALTER TABLE activities ADD CONSTRAINT activities_kind_check
  CHECK (kind IN ('call', 'email', 'meeting', 'note', 'task'));

-- An activity attached to nothing is an activity nobody will ever find.
ALTER TABLE activities DROP CONSTRAINT IF EXISTS activities_has_subject;
ALTER TABLE activities ADD CONSTRAINT activities_has_subject
  CHECK (company_id IS NOT NULL OR contact_id IS NOT NULL OR deal_id IS NOT NULL);

CREATE INDEX IF NOT EXISTS activities_company_idx
  ON activities (org_id, company_id, occurred_at DESC);
CREATE INDEX IF NOT EXISTS activities_deal_idx
  ON activities (org_id, deal_id, occurred_at DESC);

--------------------------------------------------------------------------------
-- Isolation
--
-- Every table above, without exception. A table added to this schema without
-- a policy is a table that leaks, and `tests/isolation` exists to fail the
-- build when one appears.
--------------------------------------------------------------------------------

DO $rls$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'pipelines', 'pipeline_stages', 'companies', 'contacts', 'deals', 'activities'
  ] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE  ROW LEVEL SECURITY', t);
    EXECUTE format('DROP POLICY IF EXISTS %I ON %I', t || '_isolation', t);
    EXECUTE format(
      'CREATE POLICY %I ON %I USING (org_id = app_current_org_id())
         WITH CHECK (org_id = app_current_org_id())',
      t || '_isolation', t
    );
  END LOOP;
END
$rls$;

--------------------------------------------------------------------------------
-- Grants
--
-- No DELETE on anything: rows are soft-deleted so that "what did the pipeline
-- look like in March" stays answerable. `activities` additionally withholds
-- UPDATE, which is what makes it append-only.
--------------------------------------------------------------------------------

GRANT SELECT, INSERT, UPDATE ON
  pipelines, pipeline_stages, companies, contacts, deals TO crm_app;
GRANT SELECT, INSERT ON activities TO crm_app;

GRANT USAGE, SELECT ON
  pipelines_id_seq, pipeline_stages_id_seq, companies_id_seq,
  contacts_id_seq, deals_id_seq, activities_id_seq TO crm_app;

COMMENT ON TABLE deals IS 'The pipeline. Open-deal counts and values are derived from here, never stored.';
COMMENT ON TABLE activities IS 'Append-only: SELECT and INSERT are granted, UPDATE and DELETE are not.';
COMMENT ON COLUMN deals.value_minor IS 'Cents. Never a float — a pipeline summed as one disagrees with itself.';
COMMENT ON COLUMN activities.occurred_at IS 'When it happened, not when it was logged.';
