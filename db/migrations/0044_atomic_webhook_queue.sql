-- Sequence IDs are allocation order, not commit order. A polling high-water
-- mark alone can skip an older ID whose transaction commits late. Enqueue in
-- the event transaction so that a committed event always has its delivery.
CREATE FUNCTION app_enqueue_webhook_event() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog,public AS $$
BEGIN
 IF NEW.entity_type IN ('companies','contacts','leads','deals','tasks','sprints') THEN
  INSERT INTO public.webhook_deliveries(org_id,endpoint_id,event_id)
  SELECT NEW.org_id,e.id,NEW.id FROM public.webhook_endpoints e
  WHERE e.org_id=NEW.org_id AND e.deleted_at IS NULL
  ON CONFLICT(endpoint_id,event_id) DO NOTHING;
 END IF;
 RETURN NEW;
END;
$$;
CREATE TRIGGER audit_webhook_queue AFTER INSERT ON audit_events
FOR EACH ROW EXECUTE FUNCTION app_enqueue_webhook_event();
