/**
 * Formatting for money held as integer minor units.
 *
 * Values arrive as cents, because a pipeline summed as floats disagrees with
 * itself. They are divided only here, at the edge, for display.
 *
 * The locale is pinned to `en-US` rather than taken from the browser: these
 * run during the server render and again on the client, and a locale that
 * differs between the two is a hydration mismatch on every figure on the
 * board.
 */

/** `$530,111` — whole units, which is how a pipeline is read and discussed. */
export function formatMinor(valueMinor: number, currency = "USD") {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency,
    maximumFractionDigits: 0,
  }).format(valueMinor / 100);
}

/** `$5.1M` — for column headers, where the exact cent is noise. */
export function formatCompactMinor(valueMinor: number, currency = "USD") {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency,
    notation: "compact",
    maximumFractionDigits: 1,
  }).format(valueMinor / 100);
}

/** `Dec 14`, or `Dec 14, 2027` when it is not the current year. */
export function formatCloseDate(iso: string, now = new Date()) {
  // Parsed as UTC noon: a bare `2026-12-14` is midnight UTC, which in a
  // negative offset renders as the 13th.
  const date = new Date(`${iso}T12:00:00Z`);
  const sameYear = date.getUTCFullYear() === now.getUTCFullYear();
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    year: sameYear ? undefined : "numeric",
    timeZone: "UTC",
  }).format(date);
}

/** Whole days until `iso`; negative once it is in the past. */
export function daysUntil(iso: string, now = new Date()) {
  const target = Date.parse(`${iso}T12:00:00Z`);
  return Math.round((target - now.getTime()) / 86_400_000);
}
