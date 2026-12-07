import type { ComponentType, SVGProps } from "react";
import Sparkline from "@/components/_common/sparkline";
import type { CompanyDetail } from "@/lib/db/company-detail";
import CursorClickIcon from "@/public/assets/images/companies/detail/cursor-click.svg";
import MailIcon from "@/public/assets/images/companies/detail/mail-03.svg";
import CalendarIcon from "@/public/assets/images/companies/detail/calendar.svg";
import PhoneCallIcon from "@/public/assets/images/companies/detail/phone-call.svg";

type ActivityTrendProps = {
  detail: CompanyDetail;
};

type Stat = {
  icon: ComponentType<SVGProps<SVGSVGElement>>;
  label: string;
  value: number;
};

/**
 * What the team actually did on this account, over the chosen window.
 *
 * Every figure here was `openDeals` times a constant — 15 for the headline,
 * 4 for touches, +4 for emails, half for meetings — so an account with three
 * deals and no contact in a year reported 45 touches, and the window
 * selector above it changed nothing, because nothing it could have changed
 * was being read.
 *
 * They are counts of `activities` rows now, by kind, between the same bounds
 * the bars are bucketed into — so the headline is exactly the sum of the
 * chart beneath it rather than a rolling window that disagrees with it by a
 * day's worth of rows.
 */
export default function ActivityTrend({ detail }: ActivityTrendProps) {
  const { activity, trend, windowDays, bucket } = detail;

  const stats: Stat[] = [
    { icon: MailIcon, label: "Emails", value: activity.emails },
    { icon: CalendarIcon, label: "Meetings", value: activity.meetings },
    { icon: PhoneCallIcon, label: "Calls", value: activity.calls },
    {
      icon: CursorClickIcon,
      label: "Notes & completions",
      /*
       * Folded rather than dropped: the grid has four cells and the log has
       * five kinds, and a count that appears nowhere is one the headline
       * cannot be reconciled against.
       *
       * Since 0017 a 'task' activity means specifically that a task was
       * completed — open tasks are rows in `tasks` and have their own
       * section below. Calling this "Notes & tasks" beside that section
       * would read as the same list counted twice.
       */
      value: activity.notes + activity.tasks,
    },
  ];

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-col gap-1">
        <div className="flex items-baseline gap-[3px]">
          <span className="block text-[24px] leading-none">
            {activity.total}
          </span>
          {trend.length > 0 && (
            <Sparkline values={trend} className="h-[22px]" />
          )}
        </div>
        <span className="caption-style text-soft block">
          {activity.total === 0
            ? `Nothing logged in the last ${windowDays} days`
            : `Logged in the last ${windowDays} days, by ${bucket}`}
        </span>
      </div>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {stats.map((stat) => (
          <div
            key={stat.label}
            className="border-line-strong flex flex-col gap-3 rounded-lg border p-[11px]"
          >
            <span className="caption-style text-soft flex items-center gap-1">
              <stat.icon aria-hidden className="size-3 shrink-0" />
              {stat.label}
            </span>
            <span className="lead-style block">{stat.value}</span>
          </div>
        ))}
      </div>
    </div>
  );
}
