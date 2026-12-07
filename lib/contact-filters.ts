export type ContactFilters = {
  q: string;
  company: number | "all" | "unlinked";
  primary: boolean;
  archived: boolean;
  sort: "name" | "company" | "recent";
  page: number;
};
export function contactFilters(
  params: Record<string, string | string[] | undefined>,
): ContactFilters {
  const one = (key: string) =>
    typeof params[key] === "string" ? (params[key] as string) : "";
  const company = Number(one("company"));
  return {
    q: one("q").slice(0, 200),
    company:
      one("company") === "unlinked"
        ? "unlinked"
        : Number.isSafeInteger(company) && company > 0
          ? company
          : "all",
    primary: one("primary") === "true",
    archived: one("archived") === "true",
    sort:
      one("sort") === "company"
        ? "company"
        : one("sort") === "recent"
          ? "recent"
          : "name",
    page: Math.max(1, Math.min(100000, Number(one("page")) || 1)) | 0,
  };
}
