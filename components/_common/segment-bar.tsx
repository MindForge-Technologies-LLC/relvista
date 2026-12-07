import { cn } from "@/lib/utils";

type SegmentTone = "auto" | "danger" | "warning" | "success";

type SegmentBarProps = {
  percent: number;
  segments?: number;
  tone?: SegmentTone;
  /**
   * `compact` is the shorter bar used inside forms and dense tables.
   *
   * Four call sites each spelled it out as `h-3 ... border border-white/4
   * px-px` with `segmentClassName="h-2"` and `trackClassName="bg-white/8"`,
   * identically. Two problems in one: the same three lines copied four times,
   * and a hairline and track written as white at low alpha, which lightens a
   * dark surface and vanishes on a light one. This product ships both themes.
   * It lives here now, in tokens.
   */
  size?: "default" | "compact";
  className?: string;
  segmentClassName?: string;
  trackClassName?: string;
};

const TONE_CLASS: Record<Exclude<SegmentTone, "auto">, string> = {
  danger: "bg-danger",
  warning: "bg-warning",
  success: "bg-success",
};

function autoTone(index: number, filled: number) {
  const red = Math.floor(filled / 3);
  const amber = Math.ceil(filled / 3);
  if (index < red) return TONE_CLASS.danger;
  if (index < red + amber) return TONE_CLASS.warning;
  return TONE_CLASS.success;
}

export default function SegmentBar({
  percent,
  segments = 17,
  tone = "auto",
  size = "default",
  className,
  segmentClassName,
  trackClassName = "bg-track",
}: SegmentBarProps) {
  const filled = Math.round((percent / 100) * segments);
  const compact = size === "compact";

  return (
    <span
      role="meter"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={percent}
      className={cn(
        "flex items-center gap-[2px] overflow-hidden rounded-[2px] bg-track",
        compact ? "border-line-strong h-3 border px-px" : "h-[14px] px-[2px]",
        className,
      )}
    >
      {Array.from({ length: segments }, (_, index) => (
        <span
          key={index}
          className={cn(
            "min-w-px flex-1 rounded-[1px]",
            compact ? "h-2" : "h-[10px]",
            segmentClassName,
            index < filled
              ? tone === "auto"
                ? autoTone(index, filled)
                : TONE_CLASS[tone]
              : trackClassName,
          )}
        />
      ))}
    </span>
  );
}
