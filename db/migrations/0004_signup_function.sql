-- One entry point for creating a tenant.
--
-- ## The second half of the signup bug
--
-- 0003 opened INSERT on `organisations` and `users` so a tenant could be
-- created before any scope existed. The insert then still failed:
--
--     new row violates row-level security policy for table "organisations"
--
-- because the statement was `INSERT ... RETURNING id`. On a table with row
-- level security, RETURNING reads the row back, and reading is governed by
-- the SELECT policy — which compares the id against a scope that is still
-- NULL. The write was permitted; getting the new id back was not.
--
-- The application cannot do without that id. It needs it to set the scope
-- for every subsequent statement.
--
-- ## Why this is not SECURITY DEFINER
--
-- The obvious fix is a SECURITY DEFINER function owned by a role with
-- BYPASSRLS. It would work, and it would also put a role that can read every
-- tenant's data one `ALTER FUNCTION` away from the signup path. Somebody will
-- later reuse that role for something that should not have had it.
--
-- None of it is necessary. `currval` reads the value the sequence just
-- produced for this session, and a sequence has no row-level security — so
-- the id comes back without ever reading the row. By the time the membership
-- is written the scope is set, and the ordinary scoped policy applies to it.
--
-- The function therefore runs as the caller, with the caller's privileges,
-- and holds no power the caller does not already have. It exists to make the
-- three writes atomic and to put the ordering in one place, not to escalate.

CREATE OR REPLACE FUNCTION app_signup(
  p_org_name   text,
  p_org_slug   text,
  p_user_email text,
  p_user_name  text
)
RETURNS TABLE (org_id bigint, user_id bigint)
LANGUAGE plpgsql
-- Pinned so a caller cannot put their own `organisations` in front of ours.
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_org  bigint;
  v_user bigint;
BEGIN
  /*
   * No RETURNING, deliberately. See the header: RETURNING would read the row
   * back through a SELECT policy that cannot pass yet. `currval` asks the
   * sequence instead, which answers for this session only and is not subject
   * to row-level security.
   */
  INSERT INTO organisations (name, slug) VALUES (p_org_name, p_org_slug);
  v_org := currval(pg_get_serial_sequence('organisations', 'id'));

  INSERT INTO users (email, name) VALUES (p_user_email, p_user_name);
  v_user := currval(pg_get_serial_sequence('users', 'id'));

  /*
   * From here the transaction is scoped, so everything below runs under the
   * ordinary policies — including the membership insert, which is scoped on
   * purpose because an open one would be privilege escalation.
   *
   * `true` makes it transaction-local: it cannot leak to the next caller to
   * borrow this pooled connection.
   */
  PERFORM set_config('app.current_org_id', v_org::text, true);
  PERFORM set_config('app.current_user_id', v_user::text, true);

  -- The creator owns the organisation. 0001's trigger will not let the last
  -- owner be removed, so this one is load-bearing.
  INSERT INTO memberships (org_id, user_id, role) VALUES (v_org, v_user, 'owner');

  RETURN QUERY SELECT v_org, v_user;
END
$$;

COMMENT ON FUNCTION app_signup(text, text, text, text) IS
  'Creates an organisation, its first user and an owner membership, atomically. Runs as the caller; holds no privilege the caller lacks.';

REVOKE ALL ON FUNCTION app_signup(text, text, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_signup(text, text, text, text) TO crm_app;

--------------------------------------------------------------------------------
-- Default pipeline for a new organisation
--
-- A CRM with no stages has nowhere to put a deal, so every organisation gets
-- a working pipeline at creation rather than an empty board and a setup task.
-- The names are the common default; they are rows, so a team can rename them.
--------------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION app_seed_default_pipeline(p_org_id bigint)
RETURNS bigint
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_pipeline bigint;
BEGIN
  INSERT INTO pipelines (org_id, name, position, is_default)
  VALUES (p_org_id, 'Sales Pipeline', 0, true);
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
$$;

COMMENT ON FUNCTION app_seed_default_pipeline(bigint) IS
  'Gives a new organisation a working board instead of an empty one and a setup task.';

REVOKE ALL ON FUNCTION app_seed_default_pipeline(bigint) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_seed_default_pipeline(bigint) TO crm_app;
