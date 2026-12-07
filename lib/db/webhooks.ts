import "server-only";
import { withOrg } from "./client";
import { newToken } from "./invitations";
import { seal, unseal } from "@/lib/secrets";
export function allowedWebhook(value: string) {
  try {
    const u = new URL(value);
    const allowed = (process.env.CRM_WEBHOOK_HOSTS ?? "")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    return (
      u.protocol === "https:" &&
      !u.username &&
      !u.password &&
      (!u.port || u.port === "443") &&
      allowed.includes(u.hostname)
    );
  } catch {
    return false;
  }
}
export async function createWebhook(
  org: number,
  actor: number,
  url: string,
  format: "json" | "slack",
) {
  if (
    !allowedWebhook(url) ||
    !["json", "slack"].includes(format) ||
    (format === "slack" && new URL(url).hostname !== "hooks.slack.com")
  )
    return {
      ok: false as const,
      error:
        "Choose an HTTPS destination on the deployment’s approved webhook host list.",
    };
  const secret = newToken();
  await withOrg(
    org,
    async (tx) => {
      await tx.query(
        "INSERT INTO webhook_endpoints(org_id,url,secret,format,cursor) VALUES($1,$2,$3,$4,(SELECT coalesce(max(id),0) FROM audit_events))",
        [org, url, await seal(secret, `webhook:${org}`), format],
      );
    },
    actor,
  );
  return { ok: true as const, token: secret };
}
export async function deliverWebhooks(org: number) {
  return withOrg(org, async (tx) => {
    const endpoints = (
      await tx.query<{
        id: string;
        url: string;
        secret: string;
        format: string;
        cursor: string;
      }>(
        "SELECT * FROM webhook_endpoints WHERE deleted_at IS NULL ORDER BY id FOR UPDATE SKIP LOCKED",
      )
    ).rows;
    let sent = 0;
    for (const endpoint of endpoints) {
      const events = (
        await tx.query<{ id: string }>(
          "SELECT id FROM audit_events WHERE id>$1 AND entity_type IN ('companies','contacts','leads','deals','tasks','sprints') ORDER BY id LIMIT 100",
          [endpoint.cursor],
        )
      ).rows;
      for (const event of events)
        await tx.query(
          "INSERT INTO webhook_deliveries(org_id,endpoint_id,event_id) VALUES($1,$2,$3) ON CONFLICT(endpoint_id,event_id) DO NOTHING",
          [org, endpoint.id, event.id],
        );
      if (events.length)
        await tx.query("UPDATE webhook_endpoints SET cursor=$2 WHERE id=$1", [
          endpoint.id,
          events[events.length - 1].id,
        ]);
      const due = (
        await tx.query<{
          id: string;
          event_id: string;
          attempts: number;
          entity_type: string;
          entity_id: string;
          operation: string;
          before_data: unknown;
          after_data: unknown;
        }>(
          `SELECT d.id,d.event_id,d.attempts,a.entity_type,a.entity_id,a.operation,a.before_data,a.after_data FROM webhook_deliveries d JOIN audit_events a ON a.id=d.event_id WHERE d.endpoint_id=$1 AND d.status='pending' AND d.available_at<=now() ORDER BY d.id LIMIT 10`,
          [endpoint.id],
        )
      ).rows;
      for (const delivery of due) {
        const event = {
          id: delivery.event_id,
          type: `${delivery.entity_type}.${delivery.operation}`,
          recordId: delivery.entity_id,
          before: delivery.before_data,
          after: delivery.after_data,
        };
        const body = JSON.stringify(
          endpoint.format === "slack"
            ? {
                text: `CRM ${event.type} · record ${event.recordId} · event ${event.id}`,
              }
            : event,
        );
        const timestamp = String(Math.floor(Date.now() / 1000));
        let status = 0;
        try {
          if (!allowedWebhook(endpoint.url))
            throw Error("Destination no longer approved");
          const key = await crypto.subtle.importKey(
            "raw",
            new TextEncoder().encode(
              await unseal(endpoint.secret, `webhook:${org}`),
            ),
            { name: "HMAC", hash: "SHA-256" },
            false,
            ["sign"],
          );
          const signature = Buffer.from(
            await crypto.subtle.sign(
              "HMAC",
              key,
              new TextEncoder().encode(`${timestamp}.${body}`),
            ),
          ).toString("hex");
          const response = await fetch(endpoint.url, {
            method: "POST",
            redirect: "error",
            headers: {
              "Content-Type": "application/json",
              "X-CRM-Event": event.id,
              "X-CRM-Timestamp": timestamp,
              "X-CRM-Signature": `sha256=${signature}`,
            },
            body,
            signal: AbortSignal.timeout(10000),
          });
          status = response.status;
          await response.body?.cancel();
        } catch {
          /* Store only a status, never webhook URLs or credentials. */
        }
        const success = status >= 200 && status < 300;
        await tx.query(
          "UPDATE webhook_deliveries SET attempts=attempts+1,last_status=$2,status=CASE WHEN $3 THEN 'sent' WHEN attempts>=7 THEN 'failed' ELSE 'pending' END,available_at=now()+make_interval(secs=>$4) WHERE id=$1",
          [
            delivery.id,
            status,
            success,
            Math.min(3600, 30 * 2 ** delivery.attempts),
          ],
        );
        if (success) sent++;
      }
    }
    return sent;
  });
}
