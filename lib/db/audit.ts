import "server-only";
import { withOrg, type Tx } from "./client";

export type AuditEvent = {
  id: string;
  entity_type: string;
  entity_id: string;
  operation: string;
  actor_name: string | null;
  before_data: Record<string, unknown> | null;
  after_data: Record<string, unknown>;
  occurred_at: Date;
};
export async function auditRows(
  tx: Tx,
  entity?: string,
  entityId?: number,
  before?: number,
) {
  const result = await tx.query<AuditEvent>(
    `SELECT id, entity_type, entity_id, operation, actor_name, before_data, after_data, occurred_at
    FROM audit_events WHERE ($1::text IS NULL OR entity_type = $1) AND ($2::bigint IS NULL OR entity_id = $2)
      AND ($3::bigint IS NULL OR id < $3) ORDER BY id DESC LIMIT 100`,
    [entity ?? null, entityId ?? null, before ?? null],
  );
  return result.rows;
}
export async function listAudit(
  orgId: number,
  entity?: string,
  entityId?: number,
  before?: number,
) {
  return withOrg(orgId, (tx) => auditRows(tx, entity, entityId, before));
}
