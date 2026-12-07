"use client";
import {
  Table,
  TableHeader,
  TableBody,
  TableRow,
  TableHead,
  TableCell,
} from "@/components/_ui/table";

import { useState, useTransition } from "react";
import { Input } from "@/components/_ui/input";
import SegmentBar from "@/components/_common/segment-bar";
import { setForecastTargetAction } from "@/app/actions/forecast";
import type { Forecast, ForecastPeriod } from "@/lib/db/forecast";
import { formatCompactMinor, formatMinor } from "@/lib/deals";
import { cn } from "@/lib/utils";

/**
 * The forecast.
 *
 * ## Projected, not weighted
 *
 * The number compared against the target is what has already closed won
 * plus the weighted open pipeline for the month. Weighted alone understates
 * a month that is mostly in the bag; closed alone understates every month
 * that has not finished. Both halves are printed beside it, because a month
 * at 90% of target made entirely of unweighted hope is a different
 * conversation from one that is already banked.
 *
 * ## Two rows that are not months
 *
 * Overdue sits at the top and has no target: open deals whose close date
 * has passed are not a period, they are a question for this afternoon.
 * Unscheduled sits at the bottom for the same reason in reverse — open
 * pipeline with no date is a data-quality problem, and a forecast that
 * hides it is one that improves whenever somebody skips a field.
 */

function projected(period: ForecastPeriod) {
  return period.wonValueMinor + period.weightedMinor;
}

function attainment(period: ForecastPeriod) {
  if (period.targetMinor === null || period.targetMinor === 0) return null;
  return Math.round((projected(period) / period.targetMinor) * 100);
}

function TargetCell({
  period,
  canEdit,
  onError,
}: {
  period: ForecastPeriod;
  canEdit: boolean;
  onError: (message: string | null) => void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const [saving, startSaving] = useTransition();

  if (period.startsOn === null) {
    return <span className="text-faint">—</span>;
  }

  const saved =
    period.targetMinor === null
      ? ""
      : String(Math.round(period.targetMinor / 100));

  if (!canEdit) {
    return (
      <span className={period.targetMinor === null ? "text-faint" : undefined}>
        {period.targetMinor === null
          ? "Not set"
          : formatMinor(period.targetMinor)}
      </span>
    );
  }

  function commit(value: string) {
    setDraft(null);
    onError(null);

    const whole = Math.max(0, Math.round(Number(value) || 0));
    // Unchanged, or cleared back to nothing when nothing was there: the
    // table is append-only and this would be a row recording no decision.
    if (String(whole) === saved || (value.trim() === "" && saved === ""))
      return;

    startSaving(async () => {
      const result = await setForecastTargetAction(period.startsOn!, whole);
      if (!result.ok) onError(result.error);
    });
  }

  return (
    <span className="relative flex items-center">
      <span
        aria-hidden
        className="text-subtle pointer-events-none absolute left-2 text-[12px] leading-none"
      >
        $
      </span>
      <Input
        type="number"
        min={0}
        step={1000}
        inputMode="numeric"
        disabled={saving}
        value={draft ?? saved}
        placeholder="Not set"
        aria-label={`Target for ${period.label}`}
        onChange={(event) => setDraft(event.target.value)}
        onBlur={(event) => commit(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter") event.currentTarget.blur();
          if (event.key === "Escape") setDraft(null);
        }}
        className="h-7 w-[120px] pl-5 text-[12px] tabular-nums"
      />
    </span>
  );
}

export default function ForecastTable({
  forecast,
  canEdit,
}: {
  forecast: Forecast;
  canEdit: boolean;
}) {
  const [error, setError] = useState<string | null>(null);

  const totals = forecast.periods.reduce(
    (sum, period) => ({
      openValueMinor: sum.openValueMinor + period.openValueMinor,
      weightedMinor: sum.weightedMinor + period.weightedMinor,
      wonValueMinor: sum.wonValueMinor + period.wonValueMinor,
      targetMinor: sum.targetMinor + (period.targetMinor ?? 0),
    }),
    { openValueMinor: 0, weightedMinor: 0, wonValueMinor: 0, targetMinor: 0 },
  );

  return (
    <section
      aria-label="Forecast by month"
      className="flex min-h-0 min-w-0 flex-1 flex-col"
    >
      <div className="border-border flex shrink-0 flex-wrap items-baseline gap-3 border-b px-4 py-3">
        <h2 className="caption-style font-medium">Forecast</h2>
        <p className="text-subtle text-[12px] tabular-nums">
          {formatCompactMinor(totals.wonValueMinor)} won ·{" "}
          {formatCompactMinor(totals.weightedMinor)} weighted ·{" "}
          {formatCompactMinor(totals.openValueMinor)} open
        </p>
        {error && (
          <p role="alert" className="text-danger ml-auto text-[12px]">
            {error}
          </p>
        )}
      </div>

      <div className="min-h-0 flex-1 overflow-auto">
        <Table className="min-w-[820px] border-collapse">
          <TableHeader>
            <TableRow className="caption-style text-subtle border-border border-b text-left">
              <TableHead scope="col" className="px-4 py-2 font-normal">
                Period
              </TableHead>
              <TableHead
                scope="col"
                className="px-4 py-2 text-right font-normal"
              >
                Open
              </TableHead>
              <TableHead
                scope="col"
                className="px-4 py-2 text-right font-normal"
              >
                Weighted
              </TableHead>
              <TableHead
                scope="col"
                className="px-4 py-2 text-right font-normal"
              >
                Closed won
              </TableHead>
              <TableHead
                scope="col"
                className="px-4 py-2 text-right font-normal"
              >
                Projected
              </TableHead>
              <TableHead scope="col" className="px-4 py-2 font-normal">
                Target
              </TableHead>
              <TableHead scope="col" className="px-4 py-2 font-normal">
                Attainment
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {forecast.periods.map((period) => {
              const percent = attainment(period);

              return (
                <TableRow
                  key={period.key}
                  className={cn(
                    "border-border border-b",
                    period.key === "overdue" && "bg-danger/8",
                  )}
                >
                  <TableHead
                    scope="row"
                    className="px-4 py-2.5 text-left font-normal"
                  >
                    {period.label}
                    <span className="text-subtle ml-2 font-normal tabular-nums">
                      {period.openDeals > 0 && `${period.openDeals} open`}
                      {period.openDeals > 0 && period.wonDeals > 0 && " · "}
                      {period.wonDeals > 0 && `${period.wonDeals} won`}
                    </span>
                  </TableHead>
                  <TableCell className="px-4 py-2.5 text-right tabular-nums">
                    {formatMinor(period.openValueMinor, forecast.currency)}
                  </TableCell>
                  <TableCell className="px-4 py-2.5 text-right tabular-nums">
                    {formatMinor(period.weightedMinor, forecast.currency)}
                  </TableCell>
                  <TableCell className="px-4 py-2.5 text-right tabular-nums">
                    {formatMinor(period.wonValueMinor, forecast.currency)}
                  </TableCell>
                  <TableCell className="text-foreground px-4 py-2.5 text-right font-medium tabular-nums">
                    {period.startsOn === null
                      ? "—"
                      : formatMinor(projected(period), forecast.currency)}
                  </TableCell>
                  <TableCell className="px-4 py-2.5">
                    <TargetCell
                      period={period}
                      canEdit={canEdit}
                      onError={setError}
                    />
                  </TableCell>
                  <TableCell className="px-4 py-2.5">
                    {percent === null ? (
                      <span className="text-faint text-[12px]">
                        {period.startsOn === null ? "—" : "No target"}
                      </span>
                    ) : (
                      <span className="flex items-center gap-2">
                        <SegmentBar
                          percent={Math.min(100, percent)}
                          segments={24}
                          tone={
                            percent >= 100
                              ? "success"
                              : percent >= 70
                                ? "warning"
                                : "danger"
                          }
                          size="compact"
                          className="w-[90px]"
                        />
                        <span className="w-[5ch] text-right tabular-nums">
                          {percent}%
                        </span>
                      </span>
                    )}
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
          <tfoot>
            <TableRow className="caption-style text-soft">
              <TableHead
                scope="row"
                className="px-4 py-3 text-left font-normal"
              >
                Total
              </TableHead>
              <TableCell className="px-4 py-3 text-right tabular-nums">
                {formatMinor(totals.openValueMinor, forecast.currency)}
              </TableCell>
              <TableCell className="px-4 py-3 text-right tabular-nums">
                {formatMinor(totals.weightedMinor, forecast.currency)}
              </TableCell>
              <TableCell className="px-4 py-3 text-right tabular-nums">
                {formatMinor(totals.wonValueMinor, forecast.currency)}
              </TableCell>
              <TableCell className="text-foreground px-4 py-3 text-right tabular-nums">
                {formatMinor(
                  totals.wonValueMinor + totals.weightedMinor,
                  forecast.currency,
                )}
              </TableCell>
              <TableCell className="px-4 py-3 tabular-nums">
                {totals.targetMinor > 0
                  ? formatMinor(totals.targetMinor, forecast.currency)
                  : "—"}
              </TableCell>
              <TableCell className="px-4 py-3" />
            </TableRow>
          </tfoot>
        </Table>
      </div>
    </section>
  );
}
