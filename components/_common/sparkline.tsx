import { cn } from "@/lib/utils";

type SparklineProps = {
  values: number[];
  className?: string;
};

const HEIGHT_CLASS: Record<number, string> = {
  1: "h-px",
  2: "h-[2px]",
  3: "h-[3px]",
  4: "h-1",
  5: "h-[5px]",
  6: "h-1.5",
  7: "h-[7px]",
  8: "h-2",
  9: "h-[9px]",
  10: "h-2.5",
  11: "h-[11px]",
  12: "h-3",
  13: "h-[13px]",
  14: "h-3.5",
};

const STEPS = 14;

/**
 * Activity counts, one bar per bucket.
 *
 * ## Scaled to the series, not to the pixel
 *
 * The height used to be the count itself, clamped to 14. With the fixture's
 * single-digit numbers that read as a chart; with real counts it stops being
 * one. An account with 40, 52 and 38 activities a week is three bars at the
 * ceiling — a flat line on a busy account — and one with 1 and 2 is a flat
 * line at the floor. Either way the shape, which is the only thing a
 * sparkline is for, is gone.
 *
 * Dividing by the series maximum gives back the shape. It also means the
 * bars say nothing about absolute volume, which is correct: the number
 * beside the chart says that, and two sparklines on different rows are not
 * comparable to each other.
 *
 * ## Colour means something now
 *
 * It used to come from TREND_PATTERN, a hardcoded array of booleans — the
 * same stripe on every chart in the application regardless of the data under
 * it. A bucket with nothing in it is muted instead, so a quiet stretch reads
 * as quiet rather than as a decorative gap.
 */
export default function Sparkline({ values, className }: SparklineProps) {
  // Never zero: it is a divisor, and an all-quiet series is all-muted
  // minimum-height bars rather than a row of NaN.
  const max = Math.max(1, ...values);

  return (
    <span
      aria-hidden
      className={cn("flex h-[14px] items-end gap-px", className)}
    >
      {values.map((value, index) => (
        <span
          key={index}
          className={cn(
            "w-1 shrink-0 rounded-[1px]",
            // Rounded up, so one activity is a visible bar beside a hundred
            // rather than indistinguishable from none.
            HEIGHT_CLASS[Math.max(1, Math.ceil((value / max) * STEPS))],
            value > 0 ? "bg-trend" : "bg-trend-muted",
          )}
        />
      ))}
    </span>
  );
}
