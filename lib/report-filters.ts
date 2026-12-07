export type ReportFilters = {
  stageId?: number | null;
  companyId?: number | null;
  teamId?: number | null;
  minValueMinor?: number | null;
  maxValueMinor?: number | null;
  pipelineId: number | null;
  owner: "all" | "unassigned" | number;
  outcome: "all" | "open" | "won" | "lost";
  close: "any" | "range" | "missing";
  from: string | null;
  to: string | null;
  currency: string | null;
};

export const DEFAULT_REPORT_FILTERS: ReportFilters = {
  pipelineId: null,
  owner: "all",
  outcome: "all",
  close: "any",
  from: null,
  to: null,
  currency: null,
};

export function positiveId(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0;
}

function isDate(value: unknown): value is string {
  if (
    typeof value !== "string" ||
    !/^\d{4}-\d{2}-\d{2}$/.test(value) ||
    value.startsWith("0000")
  )
    return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  return (
    Number.isFinite(parsed.getTime()) &&
    parsed.toISOString().slice(0, 10) === value
  );
}

/** A small, versioned vocabulary, never SQL or arbitrary property names. */
export function parseReportFilters(input: unknown): ReportFilters | null {
  if (!input || typeof input !== "object" || Array.isArray(input)) return null;
  const f = input as Record<string, unknown>;
  const keys = Object.keys(DEFAULT_REPORT_FILTERS);
  if (
    keys.some((key) => !(key in f)) ||
    Object.keys(f).some(
      (key) =>
        ![
          ...keys,
          "stageId",
          "companyId",
          "teamId",
          "minValueMinor",
          "maxValueMinor",
        ].includes(key),
    )
  )
    return null;
  for (const key of ["stageId", "companyId", "teamId"]) {
    if (f[key] !== undefined && f[key] !== null && !positiveId(f[key]))
      return null;
  }
  for (const key of ["minValueMinor", "maxValueMinor"]) {
    const value = f[key];
    if (
      value !== undefined &&
      value !== null &&
      (typeof value !== "number" ||
        !Number.isSafeInteger(value) ||
        value < 0 ||
        value > 100_000_000_000)
    )
      return null;
  }
  if (
    typeof f.minValueMinor === "number" &&
    typeof f.maxValueMinor === "number" &&
    f.minValueMinor > f.maxValueMinor
  )
    return null;
  if (f.pipelineId !== null && !positiveId(f.pipelineId)) return null;
  if (f.owner !== "all" && f.owner !== "unassigned" && !positiveId(f.owner))
    return null;
  if (
    typeof f.outcome !== "string" ||
    !["all", "open", "won", "lost"].includes(f.outcome)
  )
    return null;
  if (
    typeof f.close !== "string" ||
    !["any", "range", "missing"].includes(f.close)
  )
    return null;
  if (
    f.currency !== null &&
    (typeof f.currency !== "string" || !/^[A-Z]{3}$/.test(f.currency))
  )
    return null;
  if (f.from !== null && !isDate(f.from)) return null;
  if (f.to !== null && !isDate(f.to)) return null;
  if (f.close === "range") {
    if (!f.from && !f.to) return null;
    if (f.from && f.to && String(f.from) > String(f.to)) return null;
  } else if (f.from !== null || f.to !== null) return null;
  return {
    ...Object.fromEntries(
      ["stageId", "companyId", "teamId", "minValueMinor", "maxValueMinor"]
        .filter((k) => k in f)
        .map((k) => [k, f[k]]),
    ),
    pipelineId: f.pipelineId,
    owner: f.owner,
    outcome: f.outcome,
    close: f.close,
    from: f.from,
    to: f.to,
    currency: f.currency,
  } as ReportFilters;
}
