import Link from "next/link";
import Button from "@/components/_ui/button";
import PageHeader from "@/components/_common/page-header";
import UrlFilters from "@/components/_common/url-filters";
import { requireContext } from "@/lib/auth/context";
import {
  calendarItems,
  monthGrid,
  monthKey,
  parseMonth,
  shiftMonth,
  type CalendarItem,
  type CalendarKind,
} from "@/lib/db/calendar";
import { workspaceSettings } from "@/lib/db/workspace-settings";
import { cn } from "@/lib/utils";

/**
 * The calendar: tasks by due date, open deals by expected close and won deals
 * by renewal date, on one month. From the Twenty comparison, where any list
 * can be shown as a calendar on a date field; these are the three dates a
 * sales team actually plans by.
 *
 * Everything is in the URL — `month`, `show`, `who` — so a calendar can be
 * bookmarked and sent like any other list here.
 */

const SHOW: Record<string, CalendarKind[]> = {
  all: ["task", "deal", "renewal"],
  tasks: ["task"],
  deals: ["deal"],
  renewals: ["renewal"],
};
const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];
const KIND_STYLE: Record<CalendarKind, string> = {
  task: "border-l-sky-500",
  deal: "border-l-violet-500",
  renewal: "border-l-emerald-500",
};

function Item({ item }: { item: CalendarItem }) {
  return (
    <Link
      href={item.href}
      title={`${item.title} — ${item.detail}`}
      className={cn(
        "bg-card hover:bg-muted block rounded border-l-2 px-1.5 py-1 text-[11px] leading-tight transition-colors",
        KIND_STYLE[item.kind],
        item.state === "done" && "text-subtle line-through",
        item.state === "overdue" && "text-danger",
      )}
    >
      <span className="block truncate">{item.title}</span>
      <span className="text-subtle block truncate">{item.detail}</span>
    </Link>
  );
}

export default async function CalendarPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const context = await requireContext();
  if (!context) return null;
  const params = await searchParams;
  const { year, month } = parseMonth(params.month, new Date());
  const show =
    typeof params.show === "string" && params.show in SHOW
      ? params.show
      : "all";
  const who = params.who === "me" ? "me" : "all";
  const settings = await workspaceSettings(context.org.id);
  const weekStart = settings?.weekStartsOn ?? 1;
  const grid = monthGrid(year, month, weekStart);
  const from = grid[0]![0]!;
  const to = grid[grid.length - 1]![6]!;
  const items = await calendarItems(
    context.org.id,
    from,
    to,
    SHOW[show]!,
    who === "me" ? context.user.id : null,
  );
  const byDay = new Map<string, CalendarItem[]>();
  for (const item of items)
    byDay.set(item.day, [...(byDay.get(item.day) ?? []), item]);
  const today = new Date().toISOString().slice(0, 10);
  const current = monthKey(year, month);
  const link = (m: { year: number; month: number }) => {
    const next = new URLSearchParams();
    next.set("month", monthKey(m.year, m.month));
    if (show !== "all") next.set("show", show);
    if (who !== "all") next.set("who", who);
    return `/calendar?${next}`;
  };
  const inMonth = (day: string) => day.startsWith(current);
  const monthDays = grid.flat().filter((d) => inMonth(d) && byDay.has(d));

  return (
    <section className="min-h-0 flex-1 overflow-auto p-4 sm:p-6">
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <div className="mr-auto">
          <PageHeader
            title={`${MONTHS[month - 1]} ${year}`}
            description="Tasks by due date, open deals by expected close, renewals by date."
          />
        </div>
        <Button
          href={link(shiftMonth(year, month, -1))}
          variant="secondary"
          size="sm"
          aria-label="Previous month"
        >
          ←
        </Button>
        <Button
          href={link(parseMonth(undefined, new Date()))}
          variant="secondary"
          size="sm"
        >
          Today
        </Button>
        <Button
          href={link(shiftMonth(year, month, 1))}
          variant="secondary"
          size="sm"
          aria-label="Next month"
        >
          →
        </Button>
      </div>

      <UrlFilters
        className="mb-4"
        resultLabel={`Show ${items.length} items`}
        filters={[
          {
            name: "show",
            label: "Show",
            value: show,
            defaultValue: "all",
            options: [
              { value: "all", label: "Everything" },
              { value: "tasks", label: "Tasks" },
              { value: "deals", label: "Deal close dates" },
              { value: "renewals", label: "Renewals" },
            ],
          },
          {
            name: "who",
            label: "Whose",
            value: who,
            defaultValue: "all",
            options: [
              { value: "all", label: "Everyone" },
              { value: "me", label: "Mine" },
            ],
          },
        ]}
      />

      <p className="text-subtle mb-3 flex flex-wrap gap-4 text-[12px]">
        <span>
          <span
            aria-hidden
            className="mr-1 inline-block h-2 w-2 rounded-sm bg-sky-500"
          />
          Task
        </span>
        <span>
          <span
            aria-hidden
            className="mr-1 inline-block h-2 w-2 rounded-sm bg-violet-500"
          />
          Deal close
        </span>
        <span>
          <span
            aria-hidden
            className="mr-1 inline-block h-2 w-2 rounded-sm bg-emerald-500"
          />
          Renewal
        </span>
        <span className="text-danger">Red: overdue</span>
      </p>

      {/* Month grid from md up. */}
      <div
        className="border-border hidden overflow-hidden rounded-lg border md:block"
        role="grid"
        aria-label="Calendar"
      >
        <div className="bg-muted grid grid-cols-7" role="row">
          {Array.from({ length: 7 }, (_, i) => (
            <div
              key={i}
              role="columnheader"
              className="text-subtle px-2 py-1.5 text-[11px]"
            >
              {WEEKDAYS[(weekStart + i) % 7]}
            </div>
          ))}
        </div>
        {grid.map((week) => (
          <div
            key={week[0]}
            className="border-border grid grid-cols-7 border-t"
            role="row"
          >
            {week.map((day) => {
              const dayItems = byDay.get(day) ?? [];
              return (
                <div
                  key={day}
                  role="gridcell"
                  className={cn(
                    "border-border min-h-[104px] border-r p-1.5 last:border-r-0",
                    !inMonth(day) && "bg-muted/40",
                  )}
                >
                  <div
                    className={cn(
                      "mb-1 text-[11px] tabular-nums",
                      day === today
                        ? "text-foreground font-semibold"
                        : "text-subtle",
                    )}
                  >
                    {Number(day.slice(8))}
                  </div>
                  <div className="flex flex-col gap-1">
                    {dayItems.slice(0, 4).map((item) => (
                      <Item key={`${item.kind}-${item.id}`} item={item} />
                    ))}
                    {dayItems.length > 4 && (
                      <span className="text-subtle text-[11px]">
                        +{dayItems.length - 4} more
                      </span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        ))}
      </div>

      {/* A phone gets the days that have something, as a list. */}
      <div className="flex flex-col gap-4 md:hidden">
        {monthDays.length === 0 && (
          <p className="text-subtle text-[13px]">
            Nothing scheduled this month.
          </p>
        )}
        {monthDays.map((day) => (
          <div key={day}>
            <h3
              className={cn(
                "mb-1.5 text-[13px] font-medium",
                day === today && "underline",
              )}
            >
              {new Date(`${day}T00:00:00Z`).toLocaleDateString("en-US", {
                weekday: "short",
                month: "short",
                day: "numeric",
                timeZone: "UTC",
              })}
            </h3>
            <div className="flex flex-col gap-1.5">
              {byDay.get(day)!.map((item) => (
                <Item key={`${item.kind}-${item.id}`} item={item} />
              ))}
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}
