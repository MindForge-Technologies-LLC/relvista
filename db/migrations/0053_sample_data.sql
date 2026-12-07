-- Sample data for a workspace's first day (roadmap UX-03, GO-LIVE 1.2).
--
-- An empty CRM cannot show anybody what it is for: the forecast has no rows,
-- the review has nothing to review. A small fictional pipeline fixes that,
-- provided it can be told apart from real records and taken away again.
--
-- One flag, on the account. Contacts, deals and tasks all hang off an account
-- already, so "the sample data" is "everything under an account marked as
-- sample" and no second marker can disagree with the first.
--
-- Taking it away is an archive, like every other removal here. The runtime
-- has no DELETE on tenant tables and this does not change that: sample rows
-- are soft-deleted, and what they wrote to the append-only history stays
-- written. The activity feed simply stops listing entries that belong to a
-- removed sample account — hidden from a list, never erased from the record.
ALTER TABLE companies ADD COLUMN is_sample boolean NOT NULL DEFAULT false;
CREATE INDEX companies_sample ON companies(org_id) WHERE is_sample;
