-- Let an organisation have more than one pipeline, and mean it.
--
-- ## What was already true
--
-- `deals.pipeline_id` has existed since 0002, and `pipelines` has `position`
-- and `is_default`. The schema has always allowed several. Nothing could
-- create one: `app_seed_default_pipeline` makes exactly one, named "Sales
-- Pipeline", marked default — it is the sign-up seed, not a general way to
-- add a board. So the sidebar listed "North America", "EMEA Enterprise" and
-- "APAC Expansion" as decoration over a single pipeline.
--
-- ## app_create_pipeline
--
-- Takes a name, and is where the seven stages now live. `app_seed_default_
-- pipeline` is rewritten to call it, so the stage template exists once: a
-- second copy is a second thing to forget when the template changes, and the
-- two would diverge the first time somebody edited one.
--
-- It runs as the caller, like the function it replaces, so the ordinary
-- tenant policy applies to every row it writes. A scope is required, which is
-- exactly the constraint that caught the sign-up bug in 0007.
--
-- ## One default
--
-- A partial unique index. Two defaults make "the default pipeline" a question
-- with two answers, and whichever the board picked would look arbitrary and
-- change between queries.

CREATE OR REPLACE FUNCTION app_create_pipeline(
  p_org_id     bigint,
  p_name       text,
  p_is_default boolean DEFAULT false
)
RETURNS bigint
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $fn$
DECLARE
  v_pipeline bigint;
  v_position integer;
BEGIN
  IF length(btrim(coalesce(p_name, ''))) = 0 THEN
    RAISE EXCEPTION 'a pipeline needs a name' USING ERRCODE = 'check_violation';
  END IF;

  -- Appended after whatever exists, so a new board does not silently jump
  -- to the front of somebody's sidebar.
  SELECT coalesce(max(position) + 1, 0) INTO v_position
    FROM pipelines WHERE org_id = p_org_id AND deleted_at IS NULL;

  INSERT INTO pipelines (org_id, name, position, is_default)
  VALUES (p_org_id, btrim(p_name), v_position, p_is_default);
  v_pipeline := currval(pg_get_serial_sequence('pipelines', 'id'));

  /*
   * Probabilities climb and the two closed stages are absolute. `outcome` is
   * what the forecast reads — not the position, because "Closed Lost" is not
   * last on every team's board.
   */
  INSERT INTO pipeline_stages (org_id, pipeline_id, name, position, probability, outcome)
  VALUES
    (p_org_id, v_pipeline, 'Discovery',   0,  10, 'open'),
    (p_org_id, v_pipeline, 'Qualified',   1,  25, 'open'),
    (p_org_id, v_pipeline, 'Demo',        2,  40, 'open'),
    (p_org_id, v_pipeline, 'Proposal',    3,  60, 'open'),
    (p_org_id, v_pipeline, 'Negotiation', 4,  80, 'open'),
    (p_org_id, v_pipeline, 'Closed Won',  5, 100, 'won'),
    (p_org_id, v_pipeline, 'Closed Lost', 6,   0, 'lost');

  RETURN v_pipeline;
END
$fn$;

COMMENT ON FUNCTION app_create_pipeline(bigint, text, boolean) IS
  'Creates a pipeline with the default seven stages. The stage template lives here and nowhere else.';

REVOKE ALL ON FUNCTION app_create_pipeline(bigint, text, boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_create_pipeline(bigint, text, boolean) TO crm_app;

--------------------------------------------------------------------------------
-- The sign-up seed now delegates
--------------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION app_seed_default_pipeline(p_org_id bigint)
RETURNS bigint
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $fn$
BEGIN
  RETURN app_create_pipeline(p_org_id, 'Sales Pipeline', true);
END
$fn$;

COMMENT ON FUNCTION app_seed_default_pipeline(bigint) IS
  'Gives a new organisation a working board instead of an empty one and a setup task.';

REVOKE ALL ON FUNCTION app_seed_default_pipeline(bigint) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_seed_default_pipeline(bigint) TO crm_app;

--------------------------------------------------------------------------------
-- At most one default per organisation
--------------------------------------------------------------------------------

CREATE UNIQUE INDEX IF NOT EXISTS pipelines_one_default_per_org
  ON pipelines (org_id) WHERE is_default AND deleted_at IS NULL;
