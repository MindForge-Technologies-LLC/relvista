/**
 * Relative time, in whole units.
 *
 * Client-side only. A server-rendered "2m ago" is wrong by the time it
 * arrives and mismatches on hydration, so anything calling this renders
 * after mount — which both callers do.
 *
 * It lived in `notification-item.tsx`. The score card wants the same words
 * for the same reason, and two copies of a time format are two things that
 * drift.
 */
export function ago(date: Date) {
  const seconds = Math.max(0, Math.round((Date.now() - date.getTime()) / 1000));
  if (seconds < 60) return "just now";
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.round(hours / 24);
  if (days < 7) return `${days}d ago`;
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  }).format(date);
}
