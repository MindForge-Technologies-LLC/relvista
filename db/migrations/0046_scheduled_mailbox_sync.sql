ALTER TABLE mailbox_connections ADD COLUMN auto_sync boolean NOT NULL DEFAULT false;
ALTER TABLE mailbox_connections ADD COLUMN next_sync_at timestamptz NOT NULL DEFAULT now();
ALTER TABLE mailbox_connections ADD COLUMN sync_lease text;
ALTER TABLE mailbox_connections ADD COLUMN sync_failures integer NOT NULL DEFAULT 0;
ALTER TABLE mailbox_connections ADD COLUMN sync_error text;
-- The authenticated scheduler claims metadata only. Private previews and tokens
-- are still read with BOTH ordinary tenant and user scope by the sync worker.
CREATE FUNCTION app_claim_mailbox_syncs(wanted_org bigint,lease text)
RETURNS TABLE(user_id bigint,provider text)
LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path=pg_catalog,public AS $$
 WITH due AS (
  SELECT c.id FROM public.mailbox_connections c
  JOIN public.memberships m ON m.org_id=c.org_id AND m.user_id=c.user_id AND m.deleted_at IS NULL AND m.role<>'viewer'
  JOIN public.users u ON u.id=c.user_id AND u.deleted_at IS NULL
  WHERE c.org_id=wanted_org AND wanted_org=public.app_current_org_id()
   AND c.auto_sync AND c.deleted_at IS NULL AND c.next_sync_at<=now()
  ORDER BY c.next_sync_at,c.id FOR UPDATE OF c SKIP LOCKED LIMIT 2
 ) UPDATE public.mailbox_connections c SET sync_lease=lease,next_sync_at=now()+interval '5 minutes'
 FROM due WHERE c.id=due.id RETURNING c.user_id,c.provider
$$;
REVOKE ALL ON FUNCTION app_claim_mailbox_syncs(bigint,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_claim_mailbox_syncs(bigint,text) TO crm_runtime;
