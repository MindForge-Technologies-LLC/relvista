-- BCC logging: each member gets a private address on the receiving domain
-- (log+<token>@RESEND_REPLY_DOMAIN). Mail BCC'd to it is logged as an email
-- activity against every recipient who is a contact in the workspace.
--
-- ## Why this exists
--
-- Reading a Gmail inbox needs the gmail.metadata scope, which Google classes
-- as restricted: verification requires a CASA security assessment from a paid
-- lab, renewed yearly. Gmail sync was removed rather than pay for it, and BCC
-- logging replaces it for Gmail users (and works for any provider). Outlook
-- keeps inbox sync, because Mail.ReadBasic has no equivalent review.
--
-- ## Trust
--
-- The token routes mail; it does not authorise it. Anyone who learns the
-- address can send to it, so the application also requires the message's
-- From address to be the member's own sign-in address, the member to still
-- belong to the workspace with a role that may write, and the message not to
-- be automatic. A leaked address is rotated: the old row is revoked and a new
-- one issued, so revoked tokens stop resolving at once.
--
-- No message body is stored, as with sequence replies (0048): the activity
-- holds the subject and who it went to.
--
-- Additive: the live build keeps serving against it.

CREATE TABLE email_log_addresses (
  id         bigserial   PRIMARY KEY,
  org_id     bigint      NOT NULL REFERENCES organisations(id),
  user_id    bigint      NOT NULL REFERENCES users(id),
  token      text        NOT NULL DEFAULT replace(gen_random_uuid()::text, '-', ''),
  created_at timestamptz NOT NULL DEFAULT now(),
  revoked_at timestamptz,
  CONSTRAINT email_log_addresses_token_shape CHECK (token ~ '^[a-f0-9]{32}$')
);
CREATE UNIQUE INDEX email_log_addresses_token ON email_log_addresses (token);
-- One live address per member per workspace; rotation revokes, then inserts.
CREATE UNIQUE INDEX email_log_addresses_active
  ON email_log_addresses (org_id, user_id) WHERE revoked_at IS NULL;

ALTER TABLE email_log_addresses ENABLE ROW LEVEL SECURITY;
ALTER TABLE email_log_addresses FORCE ROW LEVEL SECURITY;
CREATE POLICY email_log_addresses_isolation ON email_log_addresses
  USING (org_id = app_current_org_id()) WITH CHECK (org_id = app_current_org_id());
-- UPDATE only to set revoked_at; no DELETE, as on every tenant table.
GRANT SELECT, INSERT, UPDATE ON email_log_addresses TO crm_runtime;
GRANT USAGE, SELECT ON email_log_addresses_id_seq TO crm_runtime;

-- One row per inbound message logged, so a webhook retried by Resend does not
-- log the same email twice. Append-only: SELECT and INSERT, nothing else.
CREATE TABLE email_log_receipts (
  id                bigserial   PRIMARY KEY,
  org_id            bigint      NOT NULL REFERENCES organisations(id),
  address_id        bigint      NOT NULL REFERENCES email_log_addresses(id),
  provider_event_id text        NOT NULL UNIQUE,
  received_at       timestamptz NOT NULL,
  created_at        timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE email_log_receipts ENABLE ROW LEVEL SECURITY;
ALTER TABLE email_log_receipts FORCE ROW LEVEL SECURITY;
CREATE POLICY email_log_receipts_isolation ON email_log_receipts
  USING (org_id = app_current_org_id()) WITH CHECK (org_id = app_current_org_id());
GRANT SELECT, INSERT ON email_log_receipts TO crm_runtime;
GRANT USAGE, SELECT ON email_log_receipts_id_seq TO crm_runtime;

-- The inbound webhook has no tenant until the token names one, so it gets a
-- function written for that purpose (AGENTS.md rule 3), as sequence replies do.
CREATE FUNCTION app_email_log_identity(token text)
RETURNS TABLE(org_id bigint, user_id bigint, id bigint)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public AS $$
  SELECT a.org_id, a.user_id, a.id FROM public.email_log_addresses a
  WHERE a.token = app_email_log_identity.token AND a.revoked_at IS NULL
$$;
REVOKE ALL ON FUNCTION app_email_log_identity(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_email_log_identity(text) TO crm_runtime;
