/**
 * Every destination in the application, in one place.
 *
 * The sidebar and the header both read from here, so the label on a nav item
 * and the heading on the page it opens cannot drift apart — they are the same
 * string. Adding a screen means adding a row here and a route file; forgetting
 * either is then visible rather than silent.
 *
 * Icons stay in the sidebar, because importing SVGs here would drag them into
 * every module that only wants a title.
 */

export type NavItem = {
  href: string;
  label: string;
  /** Which live count to show beside it, if any. */
  count?: CountKey;
};

/*
 * There was a `built: boolean` here, set on every row and read by nothing.
 * It had drifted too — Forecast, Activities, Contacts and Invite were all
 * marked false long after they were built — so it was a second place for the
 * truth to be wrong with no screen depending on it being right. The honest
 * signal is the destination itself: a screen that is not built routes to
 * `NotBuilt`, which says so in words.
 */

export type CountKey = "companies" | "contacts" | "deals" | "activities";

export type NavSection = { title?: string; items: NavItem[] };

export const NAV_SECTIONS: NavSection[] = [
  {
    items: [
      { href: "/leads", label: "Lead inbox" },
      { href: "/review", label: "Weekly review" },
      { href: "/companies", label: "Companies", count: "companies" },
      { href: "/deals", label: "Deals Board", count: "deals" },
      { href: "/forecast", label: "Forecast" },
      { href: "/tasks", label: "Tasks" },
      { href: "/calendar", label: "Calendar" },
      { href: "/sprints", label: "Sprints" },
      { href: "/activities", label: "Activities", count: "activities" },
      { href: "/sequences", label: "Email sequences" },
      { href: "/contacts", label: "Contacts", count: "contacts" },
    ],
  },
  {
    title: "Reporting",
    items: [
      { href: "/reports/at-risk", label: "Deals at risk" },
      { href: "/reports/win-loss", label: "Win & loss" },
      { href: "/reports/slipping", label: "Slipping deals" },
      { href: "/reports/conversion", label: "Conversion analytics" },
      { href: "/reports/saved", label: "Saved reports" },
    ],
  },
  /*
   * Pipelines are deliberately absent: they are rows, not constants. The
   * sidebar renders them from the database, because an organisation has
   * however many it has made.
   */
];

export const NAV_FOOTER: NavItem[] = [
  { href: "/settings", label: "Settings" },
  { href: "/invite", label: "Invite teammates" },
  { href: "/help", label: "Help" },
];
const ALL = [...NAV_SECTIONS.flatMap((s) => s.items), ...NAV_FOOTER];

/*
 * Headings for the dynamic segments.
 *
 * The specific name — which pipeline, which team — belongs to the screen,
 * which has loaded the row and can say so. The header only needs to name the
 * section, and guessing a title from a URL slug is how a page ends up headed
 * "North America" for a pipeline that was renamed last week.
 */
const PREFIX_TITLES: [string, string][] = [
  ["/tasks/", "Task"],
  ["/sprints/", "Sprint"],
  ["/contacts/", "Contact"],
  ["/settings/", "Settings"],
  ["/pipelines/", "Pipeline"],
  ["/teams/", "Team"],
  ["/reports/", "Report"],
];

/** The page heading for a path. Falls back rather than throwing on an unknown one. */
export function titleForPath(pathname: string): string {
  const exact = ALL.find((item) => item.href === pathname);
  if (exact) return exact.label;

  const prefix = PREFIX_TITLES.find(([start]) => pathname.startsWith(start));
  return prefix ? prefix[1] : "Relvista";
}

/**
 * Whether a nav item should read as current.
 *
 * Exact match for "/", prefix match for everything else, so /pipelines/x/y
 * still highlights its section. Without the special case for "/", every
 * single route would highlight Companies.
 */
export function isCurrent(pathname: string, href: string): boolean {
  return href === "/" ? pathname === "/" : pathname.startsWith(href);
}
