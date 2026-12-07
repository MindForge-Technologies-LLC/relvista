export const TABLE_COLUMNS = [
  { key: "name", label: "Companies", className: "justify-start" },
  { key: "segment", label: "Segment & Stage", className: "justify-start" },
  { key: "owner", label: "Account Owner", className: "justify-start" },
  {
    key: "openDeals",
    label: "Open Deals",
    className: "justify-end tabular-nums",
  },
  {
    key: "pipelineValue",
    label: "Pipeline Value",
    className: "justify-end tabular-nums",
  },
  {
    key: "winProbability",
    label: "Win Probability",
    className: "justify-end tabular-nums",
  },
  { key: "trend", label: "Activity Trend", className: "justify-center" },
  {
    key: "lastInteraction",
    label: "Last Interaction",
    className: "justify-start",
  },
  { key: "action", label: "Action", className: "justify-center" },
] as const;

export type TableColumnKey = (typeof TABLE_COLUMNS)[number]["key"];

export const TABLE_GRID_CLASS =
  "grid min-w-max grid-cols-[repeat(9,max-content)] justify-between";

export const TABLE_ROW_CLASS = "col-span-full grid grid-cols-subgrid";

export const TABLE_CELL_CLASS = "flex items-center";

export function columnClass(key: TableColumnKey) {
  return TABLE_COLUMNS.find((column) => column.key === key)?.className ?? "";
}

/*
 * Choosing columns — Twenty's "Options → Fields", from the comparison.
 *
 * `cols` in the URL lists the optional columns to show; absent means all of
 * them. Because it is just another query parameter, a saved view keeps its
 * column choice with its filters, and a link to a list shows the same columns
 * to whoever opens it. Name and Action are always shown: one identifies the
 * row and the other is how it is opened.
 */
export const OPTIONAL_COLUMNS = TABLE_COLUMNS.filter(
  (c) => c.key !== "name" && c.key !== "action",
).map((c) => ({ key: c.key, label: c.label }));

export function visibleColumns(param: string | null | undefined): Set<TableColumnKey> {
  const all = new Set<TableColumnKey>(TABLE_COLUMNS.map((c) => c.key));
  if (!param) return all;
  const chosen = new Set(param.split(","));
  return new Set(
    TABLE_COLUMNS.filter(
      (c) => c.key === "name" || c.key === "action" || chosen.has(c.key),
    ).map((c) => c.key),
  );
}

/** The `cols` value for a set, or null when it is every column. */
export function columnsParam(visible: Set<TableColumnKey>): string | null {
  const optional = OPTIONAL_COLUMNS.filter((c) => visible.has(c.key)).map((c) => c.key);
  return optional.length === OPTIONAL_COLUMNS.length ? null : optional.join(",");
}
