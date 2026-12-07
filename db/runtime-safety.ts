/** Shared by request transactions, health checks, and the operator verifier.
 * Checking only BYPASSRLS misses an owner that can ALTER its own policies,
 * inherited privileges, and an activity log that can be rewritten.
 */
export const RUNTIME_UNSAFE_SQL = `(
  SELECT r.rolname <> 'crm_runtime' OR r.rolsuper OR r.rolbypassrls
      OR r.rolcreaterole OR r.rolcreatedb OR r.rolreplication
      OR EXISTS (SELECT 1 FROM pg_auth_members m WHERE m.member = r.oid)
      OR EXISTS (
        SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
         WHERE n.nspname = 'public' AND c.relowner = r.oid
      )
      OR EXISTS (SELECT 1 FROM pg_proc p WHERE p.proowner = r.oid)
      OR EXISTS (SELECT 1 FROM pg_type t WHERE t.typowner = r.oid)
      OR EXISTS (SELECT 1 FROM pg_namespace n WHERE n.nspowner = r.oid)
      OR EXISTS (SELECT 1 FROM pg_database d
                  WHERE d.datname = current_database() AND d.datdba = r.oid)
      OR has_schema_privilege(current_user, 'public', 'CREATE')
      OR EXISTS (
        SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
         WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p')
           AND (c.relname IN ('users', 'organisations') OR EXISTS (
             SELECT 1 FROM pg_attribute a WHERE a.attrelid = c.oid
               AND a.attname = 'org_id' AND NOT a.attisdropped
           ))
           AND (NOT c.relrowsecurity OR NOT c.relforcerowsecurity
             OR NOT EXISTS (SELECT 1 FROM pg_policy p WHERE p.polrelid = c.oid)
             OR has_table_privilege(current_user, c.oid, 'DELETE')
             OR has_table_privilege(current_user, c.oid, 'TRUNCATE')
             OR (c.relname IN ('activities', 'company_scores', 'forecast_targets',
                              'notifications', 'notification_reads', 'deal_changes', 'billing_events', 'audit_events', 'task_reminders')
                 AND has_table_privilege(current_user, c.oid, 'UPDATE'))
             OR (c.relname IN ('audit_events', 'deal_changes') AND has_table_privilege(current_user, c.oid, 'INSERT')))
      ) AS unsafe
    FROM pg_roles r WHERE r.rolname = current_user
)`;
