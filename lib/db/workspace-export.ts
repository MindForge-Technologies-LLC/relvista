import "server-only";
import { withOrg } from "./client";
// Deliberate allowlist: invitation hashes, API credentials and OAuth secrets
// must never become customer export fields just because a column was added.
const TABLES = [
  "companies",
  "contacts",
  "leads",
  "lead_forms",
  "lead_form_receipts",
  "deals",
  "deal_changes",
  "deal_stakeholders",
  "activities",
  "tasks",
  "teams",
  "team_members",
  "sprints",
  "pipelines",
  "pipeline_stages",
  "company_scores",
  "forecast_targets",
  "saved_reports",
  "report_schedules",
  "custom_fields",
  "custom_field_values",
  "closure_requests",
  "audit_events",
  "email_sequences",
  "email_suppressions",
  "delivery_preferences",
] as const;
export async function workspaceExport(org: number) {
  return new Response(workspaceExportStream(org)).json();
}

/** Stream complete records in bounded batches from one repeatable-read snapshot.
 * Backpressure pauses database fetching; canceling the download releases the
 * transaction instead of holding a connection for an abandoned export.
 */
export function workspaceExportStream(org: number) {
  let resume: (() => void) | null = null;
  let canceled = false;
  const encoder = new TextEncoder();
  return new ReadableStream<Uint8Array>({
    start(controller) {
      void (async () => {
        const emit = async (value: string) => {
          if (canceled) throw new Error("Export canceled");
          controller.enqueue(encoder.encode(value));
          if ((controller.desiredSize ?? 0) <= 0)
            await new Promise<void>((resolve) => {
              resume = resolve;
            });
          if (canceled) throw new Error("Export canceled");
        };
        try {
          await withOrg(
            org,
            async (tx) => {
              const workspace = (
                await tx.query<{ data: string }>(
                  "SELECT jsonb_build_object('id',id,'name',name,'slug',slug,'timezone',timezone)::text AS data FROM organisations",
                )
              ).rows[0];
              await emit(
                `{"version":1,"exportedAt":${JSON.stringify(new Date().toISOString())},"workspace":${workspace.data}`,
              );
              const sources: [string, string][] = TABLES.map((table) => [
                table,
                `SELECT * FROM ${table} ORDER BY id`,
              ]);
              sources.push([
                "sequence_enrollments",
                "SELECT id,org_id,sequence_id,contact_id,consent_evidence,consented_at,enrolled_by,step_index,next_at,status FROM sequence_enrollments ORDER BY id",
              ]);
              sources.push([
                "members",
                "SELECT u.id AS user_id,u.name,u.email,m.role,m.deleted_at AS removed_at FROM memberships m JOIN users u ON u.id=m.user_id ORDER BY m.id",
              ]);
              for (const [name, query] of sources) {
                await emit(`,${JSON.stringify(name)}:[`);
                await tx.query(
                  `DECLARE export_rows NO SCROLL CURSOR FOR SELECT row_to_json(r)::text AS data FROM (${query}) r`,
                );
                let first = true;
                while (true) {
                  const rows = (
                    await tx.query<{ data: string }>(
                      "FETCH FORWARD 500 FROM export_rows",
                    )
                  ).rows;
                  if (!rows.length) break;
                  for (const row of rows) {
                    await emit(`${first ? "" : ","}${row.data}`);
                    first = false;
                  }
                }
                await tx.query("CLOSE export_rows");
                await emit("]");
              }
              await emit("}");
            },
            undefined,
            { readOnlySnapshot: true },
          );
          controller.close();
        } catch (error) {
          if (!canceled) controller.error(error);
        }
      })();
    },
    pull() {
      resume?.();
      resume = null;
    },
    cancel() {
      canceled = true;
      resume?.();
      resume = null;
    },
  });
}
