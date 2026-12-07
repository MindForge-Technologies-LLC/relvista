import "server-only";
import { withOrg } from "./client";

/**
 * The calendar — from the Twenty comparison, where any list can be laid out
 * by a date field. Here it is the three dates a sales team plans by: tasks
 * by due date, open deals by expected close, and won deals by renewal.
 *
 * Read-only and derived: it shows the rows where they already are, so
 * nothing about it can disagree with the task board, the forecast or the
 * renewals list.
 */

export type CalendarKind = "task" | "deal" | "renewal";
export type CalendarItem = {
  kind: CalendarKind;
  id: number;
  day: string;
  title: string;
  detail: string;
  href: string;
  /** Task done, or deal past its close date while still open. */
  state: "done" | "overdue" | "open";
};

export function parseMonth(
  value: unknown,
  today: Date,
): { year: number; month: number } {
  const match =
    typeof value === "string" ? /^(\d{4})-(\d{2})$/.exec(value) : null;
  if (match) {
    const year = Number(match[1]);
    const month = Number(match[2]);
    if (year >= 2000 && year <= 2100 && month >= 1 && month <= 12)
      return { year, month };
  }
  return { year: today.getUTCFullYear(), month: today.getUTCMonth() + 1 };
}

export function monthKey(year: number, month: number) {
  return `${year}-${String(month).padStart(2, "0")}`;
}

export function shiftMonth(year: number, month: number, by: number) {
  const index = year * 12 + (month - 1) + by;
  return { year: Math.floor(index / 12), month: (index % 12) + 1 };
}

/**
 * The weeks of a month as rows of seven ISO dates, padded with the
 * neighbouring months' days, starting on `weekStart` (0 = Sunday, 1 = Monday).
 */
export function monthGrid(year: number, month: number, weekStart = 1) {
  const first = new Date(Date.UTC(year, month - 1, 1));
  const offset = (first.getUTCDay() - weekStart + 7) % 7;
  const start = new Date(first);
  start.setUTCDate(1 - offset);
  const days = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const weeks = Math.ceil((offset + days) / 7);
  const grid: string[][] = [];
  for (let w = 0; w < weeks; w++) {
    const row: string[] = [];
    for (let d = 0; d < 7; d++) {
      const day = new Date(start);
      day.setUTCDate(start.getUTCDate() + w * 7 + d);
      row.push(day.toISOString().slice(0, 10));
    }
    grid.push(row);
  }
  return grid;
}

export async function calendarItems(
  org: number,
  from: string,
  to: string,
  kinds: CalendarKind[],
  assignee: number | null,
): Promise<CalendarItem[]> {
  return withOrg(org, async (tx) => {
    const items: CalendarItem[] = [];
    if (kinds.includes("task")) {
      const { rows } = await tx.query<{
        id: string;
        day: string;
        title: string;
        who: string | null;
        account: string | null;
        done: boolean;
        overdue: boolean;
      }>(
        `SELECT t.id, to_char(t.due_on, 'YYYY-MM-DD') AS day, t.title,
                u.name AS who, c.name AS account,
                t.completed_at IS NOT NULL AS done,
                t.completed_at IS NULL AND t.due_on < current_date AS overdue
           FROM tasks t
           LEFT JOIN users u ON u.id = t.assignee_id
           LEFT JOIN companies c ON c.id = t.company_id
          WHERE t.deleted_at IS NULL AND t.due_on BETWEEN $1::date AND $2::date
            AND ($3::bigint IS NULL OR t.assignee_id = $3)
          ORDER BY t.due_on, t.completed_at NULLS FIRST, t.id
          LIMIT 1000`,
        [from, to, assignee],
      );
      for (const r of rows)
        items.push({
          kind: "task",
          id: Number(r.id),
          day: r.day,
          title: r.title,
          detail: [r.account, r.who ?? "Unassigned"]
            .filter(Boolean)
            .join(" · "),
          href: `/tasks/${r.id}`,
          state: r.done ? "done" : r.overdue ? "overdue" : "open",
        });
    }
    if (kinds.includes("deal")) {
      const { rows } = await tx.query<{
        id: string;
        day: string;
        name: string;
        account: string;
        value: string;
        overdue: boolean;
      }>(
        `SELECT d.id, to_char(d.expected_close, 'YYYY-MM-DD') AS day, d.name,
                c.name AS account, d.value_minor::text AS value,
                d.expected_close < current_date AS overdue
           FROM deals d
           JOIN pipeline_stages s ON s.id = d.stage_id
           JOIN companies c ON c.id = d.company_id
          WHERE d.deleted_at IS NULL AND s.outcome = 'open'
            AND d.expected_close BETWEEN $1::date AND $2::date
            AND ($3::bigint IS NULL OR d.owner_id = $3)
          ORDER BY d.expected_close, d.value_minor DESC, d.id
          LIMIT 1000`,
        [from, to, assignee],
      );
      for (const r of rows)
        items.push({
          kind: "deal",
          id: Number(r.id),
          day: r.day,
          title: r.name,
          detail: `${r.account} · $${minorToWhole(r.value)}`,
          href: `/deals/${r.id}`,
          state: r.overdue ? "overdue" : "open",
        });
    }
    if (kinds.includes("renewal")) {
      const { rows } = await tx.query<{
        id: string;
        day: string;
        name: string;
        account: string;
      }>(
        `SELECT d.id, to_char(d.renewal_on, 'YYYY-MM-DD') AS day, d.name, c.name AS account
           FROM deals d
           JOIN pipeline_stages s ON s.id = d.stage_id
           JOIN companies c ON c.id = d.company_id
          WHERE d.deleted_at IS NULL AND s.outcome = 'won'
            AND d.renewal_on BETWEEN $1::date AND $2::date
            AND ($3::bigint IS NULL OR d.owner_id = $3)
          ORDER BY d.renewal_on, d.id
          LIMIT 1000`,
        [from, to, assignee],
      );
      for (const r of rows)
        items.push({
          kind: "renewal",
          id: Number(r.id),
          day: r.day,
          title: `Renewal: ${r.name}`,
          detail: r.account,
          href: `/deals/${r.id}`,
          state: "open",
        });
    }
    return items;
  });
}

/** Whole dollars with thousands separators, from an exact minor string. */
function minorToWhole(minor: string) {
  const whole = minor.length > 2 ? minor.slice(0, -2) : "0";
  return whole.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
}
