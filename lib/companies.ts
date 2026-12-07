import {
  ACTIVITY_WINDOWS,
  SORT_OPTIONS,
  type Company,
  type SortKey,
} from "@/data/companies";

/**
 * What the companies table is currently showing.
 *
 * ## These live in the URL
 *
 * They used to live in a Zustand store, which made a filtered table a thing
 * you could see and not a thing you could send: no back button, no bookmark,
 * nothing to paste to a colleague, and a reload that silently reset to
 * everything. `parseFilters` and `filtersToQuery` below are the two halves
 * of keeping them in the address bar instead, and the URL is the only copy —
 * a second one in a store is a second answer to "what is on screen".
 *
 * ## And they are applied by Postgres
 *
 * `filterCompanies` was here and is gone. It took the rows the server had
 * already sent and filtered them in the browser, which is correct only while
 * every row fits in one response — and `listCompanies` stops at 500. Past
 * that, filtering the first 500 by pipeline value answers a question nobody
 * asked: "the highest-value 500 accounts, of which the ones owned by Sam".
 * The filters are arguments to the query now, so the answer is drawn from
 * the whole book.
 */
export type CompanyFilters = {
  sortBy: SortKey;
  owner: string;
  stage: string;
  activityWindow: number;
};

export const TODAY = "2026-09-14";

export const ALL_OWNERS = "all";
export const ANY_STAGE = "any";

/*
 * The "Last activity" filter switched off.
 *
 * Zero is free to mean this: a window of nought days would match only
 * accounts touched in the last zero days, which is not a question anybody
 * asks. It is the default, because a filter that is on before the user
 * touches anything hides rows that the sidebar is still counting.
 */
export const ANY_ACTIVITY = 0;

/*
 * The owner filter holds a user id as a string, so this is the one value that
 * is not one. It cannot collide with an id because ids are digits.
 */
export const UNASSIGNED_OWNER = "unassigned";

export const DEFAULT_FILTERS: CompanyFilters = {
  sortBy: "pipelineValue",
  owner: ALL_OWNERS,
  stage: ANY_STAGE,
  activityWindow: ANY_ACTIVITY,
};

export function activeFilterCount({
  owner,
  stage,
  activityWindow,
}: CompanyFilters) {
  return [
    owner !== DEFAULT_FILTERS.owner,
    stage !== DEFAULT_FILTERS.stage,
    activityWindow !== DEFAULT_FILTERS.activityWindow,
  ].filter(Boolean).length;
}

/*
 * The query-string keys, named once so the reader and the writer cannot
 * drift apart. Short, because these end up in links people paste.
 */
export const FILTER_PARAMS = {
  sortBy: "sort",
  owner: "owner",
  stage: "stage",
  activityWindow: "activity",
} as const;

/** Longer than any stage name or segment; a URL past this is not one of ours. */
const STAGE_VALUE_MAX = 100;

const SORT_KEYS: readonly string[] = SORT_OPTIONS.map((option) => option.value);

function one(value: string | string[] | undefined): string | null {
  // `?owner=3&owner=4` is not a thing this screen can mean. Take the first
  // and ignore the rest, which is what URLSearchParams.get does.
  if (Array.isArray(value)) return value[0] ?? null;
  return value ?? null;
}

/**
 * A query string to filters, with every value checked.
 *
 * Anything unrecognised falls back to the default rather than travelling on.
 * The values are bound parameters by the time they reach Postgres and
 * `sortBy` is resolved through a lookup table, so this is not what stops SQL
 * injection — it is what stops a mistyped or stale link rendering an empty
 * table with no explanation. A filter the user cannot see in the toolbar is
 * worse than one that was quietly dropped.
 */
export function parseFilters(
  params: Record<string, string | string[] | undefined>,
): CompanyFilters {
  const sort = one(params[FILTER_PARAMS.sortBy]);
  const owner = one(params[FILTER_PARAMS.owner]);
  const stage = one(params[FILTER_PARAMS.stage]);
  const activity = one(params[FILTER_PARAMS.activityWindow]);

  const window = activity === null ? NaN : Number(activity);

  return {
    sortBy: SORT_KEYS.includes(sort ?? "")
      ? (sort as SortKey)
      : DEFAULT_FILTERS.sortBy,
    /*
     * An id, the literal "unassigned", or nothing. `/^\d+$/` rather than
     * Number(): "3.5", "1e3" and " 3" are all numbers and none of them is a
     * user id, and a non-integer reaching a bigint parameter is an error
     * rather than an empty table.
     */
    owner:
      owner === UNASSIGNED_OWNER || (owner !== null && /^\d+$/.test(owner))
        ? owner
        : DEFAULT_FILTERS.owner,
    /*
     * Segments are a closed set but stage names are rows — anybody can add a
     * stage — so there is no list to check this against. Length is the only
     * honest bound; an unknown name simply matches nothing, which is the
     * right answer for a stage that has been renamed since the link was sent.
     */
    stage:
      stage !== null && stage.length > 0 && stage.length <= STAGE_VALUE_MAX
        ? stage
        : DEFAULT_FILTERS.stage,
    activityWindow: (ACTIVITY_WINDOWS as readonly number[]).includes(window)
      ? window
      : DEFAULT_FILTERS.activityWindow,
  };
}

/**
 * Filters back to a query string, leaving out whatever is already the default.
 *
 * So the unfiltered table is `/companies` and not
 * `/companies?sort=pipelineValue&owner=all&stage=any&activity=0`. A URL that
 * names only what was actually chosen is one somebody can read, and it keeps
 * "no filters" a single address rather than two that render the same screen.
 */
export function filtersToQuery(filters: CompanyFilters): string {
  const params = new URLSearchParams();

  for (const key of ["sortBy", "owner", "stage", "activityWindow"] as const) {
    if (filters[key] === DEFAULT_FILTERS[key]) continue;
    params.set(FILTER_PARAMS[key], String(filters[key]));
  }

  return params.toString();
}

/** `/companies`, or `/companies?…` when anything is set. */
export function companiesHref(filters: CompanyFilters): string {
  const query = filtersToQuery(filters);
  return query ? `/companies?${query}` : "/companies";
}

/**
 * How many rows one response of the table carries.
 *
 * A bound is not optional — an unfiltered list of every account in a large
 * workspace is a response nobody reads and a query that holds a connection
 * open while it builds it. What matters is that the *figures* are not bounded
 * with it: `matched` and every total in `CompanySummary` are computed over
 * the whole filtered set, so a truncated page can say so instead of
 * presenting the top 500 as the pipeline.
 *
 * Here rather than beside the query because the footer needs it to explain
 * itself, and `lib/db/companies.ts` is `server-only`.
 */
export const COMPANIES_PAGE = 500;

/**
 * The totals under the table, over everything the filters match.
 *
 * These used to be reduced over the rows the browser had in hand, which is
 * the same number right up to the point where it silently is not. Money is
 * in minor units here, as everywhere below the edge.
 */
export type CompanySummary = {
  pipelineMinor: number;
  openDeals: number;
  /** 0–100, weighted by value — the same rule every other probability uses. */
  weightedProbability: number;
  largestPipelineMinor: number;
  unassigned: number;
  /** Untouched for over 30 days, or never touched at all. */
  quiet: number;
};

/** What a query that matched nothing reports. */
export const EMPTY_SUMMARY: CompanySummary = {
  pipelineMinor: 0,
  openDeals: 0,
  weightedProbability: 0,
  largestPipelineMinor: 0,
  unassigned: 0,
  quiet: 0,
};

/**
 * Value-weighted, falling back to the plain mean when the matched accounts
 * are collectively worth nothing.
 *
 * A $500k account at 20% and a $5k one at 90% do not average to 55% — the
 * money is what a forecast is about. Dividing by a zero total would be NULL,
 * so the unweighted mean stands in for the case where every account is at
 * zero value but some carry a probability.
 */
export function weightedProbability(
  pipelineMinor: number,
  byValue: number,
  probabilitySum: number,
  matched: number,
): number {
  if (matched === 0) return 0;
  if (pipelineMinor === 0) return Math.round(probabilitySum / matched);
  return Math.round(byValue / pipelineMinor);
}

const TAG_CHAR_BUDGET = 20;

/*
 * `filterCompanies` was here.
 *
 * It filtered and sorted the hydrated rows in the browser. Every one of its
 * four rules is now a predicate in `listCompanies`, and its nine regression
 * tests moved with them to `tests/db/company-list.test.ts` — testing a
 * function nothing calls would have gone on reporting that the bug it was
 * written for could not come back, while the code that could bring it back
 * went unexercised.
 *
 * The one that mattered: an account nobody has touched has `activityDays`
 * null, and null is not "quieter than every window". See the activity
 * predicate in the query, and the test named after it.
 */

export function companiesCsvRows(companies: Company[]) {
  return [
    [
      "Company",
      "Segment & Stage",
      "Account Owner",
      "Open Deals",
      "Pipeline Value",
      "Win Probability (%)",
      "Last Interaction Date",
      "Last Interaction",
    ],
    ...companies.map((company) => [
      company.name,
      company.tags.join("; "),
      company.owner,
      company.openDeals,
      company.pipelineValue,
      company.winProbability,
      company.lastInteraction.date,
      company.lastInteraction.label,
    ]),
  ];
}

export function splitTags(tags: Company["tags"]) {
  let used = 0;
  const visible: Company["tags"] = [];

  for (const tag of tags) {
    if (visible.length === 2 || used + tag.length > TAG_CHAR_BUDGET) break;
    visible.push(tag);
    used += tag.length;
  }

  if (visible.length === 0 && tags.length > 0) visible.push(tags[0]);

  return { visible, hidden: tags.length - visible.length };
}

/*
 * `companyHealth` and `companyActivity` were here.
 *
 * Both were arithmetic on one fixture row — `winProbability * 0.372` for a
 * stage bar, `openDeals * 15` for an activity count — and both are now
 * aggregates over deals and activities in `lib/db/company-detail.ts`, where
 * they can be read for a window and cannot be computed from a number that
 * has nothing to do with them.
 */

export function formatDate(iso: string) {
  const [, month, day] = iso.split("-").map(Number);
  const names = [
    "Jan",
    "Feb",
    "Mar",
    "Apr",
    "May",
    "Jun",
    "Jul",
    "Aug",
    "Sept",
    "Oct",
    "Nov",
    "Dec",
  ];
  return `${names[month - 1]} ${day}`;
}

export function formatMoney(value: number) {
  return value.toLocaleString("en-US");
}

export function daysSince(iso: string) {
  const day = 24 * 60 * 60 * 1000;
  return Math.max(0, Math.round((Date.parse(TODAY) - Date.parse(iso)) / day));
}
