-- Billing notices go through the same outbox as everything else.
--
-- The workspace owner has to hear that a trial is about to end, that a card
-- was declined, or that the subscription has stopped. Until now the only
-- place any of that appeared was a banner inside the app, which is exactly
-- where an owner who has stopped logging in will never see it.
--
-- A separate kind rather than reusing 'digest' or 'task', because the send-
-- time cancellation in lib/db/delivery.ts treats those kinds specially (a
-- digest is dropped when the weekly digest is turned off; a task reminder is
-- dropped when the task is finished). A billing notice is neither, and
-- borrowing a kind would borrow its cancellation rule with it.
--
-- Additive only: the live build never writes this kind, so it keeps working
-- against a ledger that has this migration (schema "ahead").
ALTER TABLE delivery_outbox DROP CONSTRAINT delivery_outbox_kind_check;
ALTER TABLE delivery_outbox ADD CONSTRAINT delivery_outbox_kind_check
  CHECK (kind IN ('invitation','task','digest','report','sequence','billing'));
