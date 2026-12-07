import EmptyState from "@/components/_common/empty-state";
import Avatar from "@/components/_ui/avatar";
import Tag from "@/components/_ui/tag";
import type { ActivityRow } from "@/lib/db/activities";

/**
 * What the team did, newest first.
 *
 * Grouped by day from `occurred_at` rather than `created_at`, so a call logged
 * two days late still reads under the day it happened.
 */

// Tag takes colour names rather than semantic ones. Kept distinguishable at
// a glance rather than meaningful — an activity kind is not good or bad.
const KIND_TONE = {
  call: "green",
  email: "blue",
  meeting: "purple",
  note: "neutral",
  task: "amber",
} as const;

function dayKey(date: Date) {
  return date.toISOString().slice(0, 10);
}

function dayLabel(iso: string) {
  const today = new Date().toISOString().slice(0, 10);
  if (iso === today) return "Today";
  return new Intl.DateTimeFormat("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  }).format(new Date(`${iso}T12:00:00Z`));
}

export default function ActivityFeed({ activities }: { activities: ActivityRow[] }) {
  if (activities.length === 0) {
    return (
      <EmptyState
        title="Nothing logged yet"
        actions={[
          { label: "Log a call, meeting or note", href: "/activities/new" },
        ]}
      >
        Calls, meetings and notes appear here as they happen. Moving a deal
        between stages writes one automatically, so this fills in on its own
        once there is a pipeline — the conversations are the part only you can
        add.
      </EmptyState>
    );
  }

  const days = new Map<string, ActivityRow[]>();
  for (const activity of activities) {
    const key = dayKey(activity.occurredAt);
    const list = days.get(key);
    if (list) list.push(activity);
    else days.set(key, [activity]);
  }

  return (
    <div className="min-h-0 flex-1 overflow-auto px-4 py-3">
      {[...days.entries()].map(([day, items]) => (
        <section key={day} className="mb-5">
          <h2 className="caption-style text-faint sticky top-0 py-1.5 font-medium">
            {dayLabel(day)}
          </h2>
          <ul className="flex flex-col gap-1.5">
            {items.map((activity) => (
              <li
                key={activity.id}
                className="bg-card border-border flex items-start gap-3 rounded-xl border p-3"
              >
                {activity.userAvatar ? (
                  <Avatar src={activity.userAvatar} alt="" className="mt-0.5" />
                ) : (
                  <span aria-hidden className="bg-muted mt-0.5 size-5 shrink-0 rounded-full" />
                )}

                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Tag tone={KIND_TONE[activity.kind as keyof typeof KIND_TONE] ?? "neutral"} size="sm">
                      {activity.kind}
                    </Tag>
                    <span className="truncate text-[13px]">
                      {activity.subject ?? "(no subject)"}
                    </span>
                  </div>

                  {activity.body && (
                    <p className="text-subtle mt-1 text-[12px] leading-relaxed">
                      {activity.body}
                    </p>
                  )}

                  <p className="text-faint mt-1 text-[12px]">
                    {[
                      activity.userName,
                      activity.companyName,
                      activity.contactName,
                      activity.dealName,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </p>
                </div>

                <time
                  dateTime={activity.occurredAt.toISOString()}
                  className="text-faint shrink-0 text-[12px] tabular-nums"
                >
                  {new Intl.DateTimeFormat("en-US", {
                    hour: "numeric",
                    minute: "2-digit",
                    timeZone: "UTC",
                  }).format(activity.occurredAt)}
                </time>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
