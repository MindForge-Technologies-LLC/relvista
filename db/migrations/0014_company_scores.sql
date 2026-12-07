-- Account scoring, so the score card is somebody's judgement rather than copy.
--
-- The detail panel showed three cards out of `data/companies.ts`: the same
-- "Business fit" and two identical "Technical fit" cards on every account in
-- every workspace, each four stars, each "High potential SN", each "Updated
-- 2h ago" forever, each reviewed by one of three invented people. The panel's
-- "Save Update" button closed the sheet and wrote nothing, because there was
-- nothing to write to.
--
-- ## Append-only, like activities and notifications
--
-- SELECT and INSERT are granted; UPDATE and DELETE are not. Re-scoring an
-- account inserts a row and the newest one per kind is the current score.
--
-- That is not only consistency with the rest of the schema. An assessment
-- that changes is the interesting part — "technical fit went from four to two
-- in March, a week before they stalled" is the sentence a deal review wants,
-- and an UPDATE would have destroyed the evidence for it. It also means the
-- reviewer and the timestamp on a card are facts about a specific judgement
-- rather than about the last person to touch a row.
--
-- The cost is that reading is a DISTINCT ON rather than a plain select, and
-- that nobody can retract a score — only supersede it. Both are the right way
-- round for a record other people make decisions on.
--
-- ## Three kinds, constrained
--
-- A closed set, like `segment`: the panel has three cards and the names mean
-- something to a sales team. A free-text kind would let two people score
-- "Technical" and "technical fit" and neither would see the other's.

CREATE TABLE IF NOT EXISTS company_scores (
  id          bigserial   PRIMARY KEY,
  org_id      bigint      NOT NULL REFERENCES organisations(id),
  company_id  bigint      NOT NULL REFERENCES companies(id),
  -- business | technical | commercial
  kind        text        NOT NULL,
  -- 1–5. There is no zero: "not scored" is the absence of a row, which is a
  -- different thing from somebody having looked and thought the worst.
  stars       integer     NOT NULL,
  -- The one-line call that goes beside the stars. Optional: a rating with no
  -- words is still a rating.
  verdict     text,
  /*
   * Who made the call. Nullable only so a reviewer who later leaves does not
   * take the score with them — the judgement outlives the employment.
   */
  reviewer_id bigint      REFERENCES users(id),
  created_at  timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE company_scores DROP CONSTRAINT IF EXISTS company_scores_kind_known;
ALTER TABLE company_scores ADD CONSTRAINT company_scores_kind_known
  CHECK (kind IN ('business', 'technical', 'commercial'));

ALTER TABLE company_scores DROP CONSTRAINT IF EXISTS company_scores_stars_range;
ALTER TABLE company_scores ADD CONSTRAINT company_scores_stars_range
  CHECK (stars BETWEEN 1 AND 5);

ALTER TABLE company_scores DROP CONSTRAINT IF EXISTS company_scores_verdict_length;
ALTER TABLE company_scores ADD CONSTRAINT company_scores_verdict_length
  CHECK (verdict IS NULL OR length(btrim(verdict)) BETWEEN 1 AND 120);

-- The read: the newest row per kind for one company. DESC so DISTINCT ON
-- takes the current score without sorting the account's whole history.
CREATE INDEX IF NOT EXISTS company_scores_current
  ON company_scores (org_id, company_id, kind, created_at DESC);

--------------------------------------------------------------------------------
-- Isolation, on the same terms as every other tenant table
--------------------------------------------------------------------------------

ALTER TABLE company_scores ENABLE ROW LEVEL SECURITY;
ALTER TABLE company_scores FORCE  ROW LEVEL SECURITY;
DROP POLICY IF EXISTS company_scores_isolation ON company_scores;
CREATE POLICY company_scores_isolation ON company_scores
  USING (org_id = app_current_org_id())
  WITH CHECK (org_id = app_current_org_id());

GRANT SELECT, INSERT ON company_scores TO crm_app;
GRANT USAGE, SELECT ON company_scores_id_seq TO crm_app;

COMMENT ON TABLE company_scores IS
  'Qualitative assessments of an account. Append-only: the newest row per kind is the current score, and the older ones are the history of how it changed.';
COMMENT ON COLUMN company_scores.stars IS
  '1-5. The absence of a row means not scored, which is not the same as a low score.';
