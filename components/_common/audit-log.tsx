import type { AuditEvent } from "@/lib/db/audit";
/** Show changed fields, not an opaque "updated" row. Secrets were excluded by the trigger. */
export default function AuditLog({ events }: { events: AuditEvent[] }) {
  return (
    <div className="flex flex-col gap-3">
      {!events.length && (
        <p className="text-subtle text-[13px]">
          No recorded changes yet. History begins when audit tracking is
          enabled.
        </p>
      )}
      {events.map((event) => (
        <article
          key={event.id}
          className="bg-card border-border rounded-xl border p-3 text-[13px]"
        >
          <p>
            {event.actor_name ?? "System / migration"} · {event.operation} ·{" "}
            {event.entity_type.replaceAll("_", " ")} #{event.entity_id}
          </p>
          <time
            className="text-subtle"
            dateTime={new Date(event.occurred_at).toISOString()}
          >
            {new Date(event.occurred_at)
              .toISOString()
              .replace("T", " ")
              .slice(0, 19)}{" "}
            UTC
          </time>
          <dl className="mt-2 space-y-1">
            {Object.entries(event.after_data)
              .filter(
                ([key, value]) =>
                  !event.before_data ||
                  JSON.stringify(event.before_data[key]) !==
                    JSON.stringify(value),
              )
              .map(([key, value]) => (
                <div key={key} className="break-words">
                  <dt className="inline font-medium">
                    {key.replaceAll("_", " ")}:{" "}
                  </dt>
                  <dd className="inline">
                    {event.before_data && (
                      <>{JSON.stringify(event.before_data[key]) ?? "—"} → </>
                    )}
                    {JSON.stringify(value) ?? "—"}
                  </dd>
                </div>
              ))}
          </dl>
        </article>
      ))}
    </div>
  );
}
