import type { Company, Tag } from "@/data/companies";
import type { CompanyRow } from "@/lib/db/companies";

/**
 * Database row to the shape the existing screen renders.
 *
 * A deliberate seam. The components were written against the fixture type and
 * they are good components; rewriting seventy files to change where the data
 * comes from would be a large diff with no user-visible result and plenty of
 * room for mistakes.
 *
 * So the row is adapted here instead, in one place. When a screen is next
 * touched for a real reason it can move to `CompanyRow` directly, and this
 * function shrinks. It is scaffolding with a known end, not an abstraction
 * anybody should build on.
 */
export function companyRowToView(row: CompanyRow): Company {
  return {
    // The fixture keyed on a slug; the database keys on bigserial. The UI
    // only ever compares these for equality, so a string of the id is fine.
    id: String(row.id),
    revision: row.revision,
    name: row.name,
    // Segment first, then the stages its open deals sit in — which is what
    // the prototype's tag list was approximating by hand.
    tags: [row.segment, ...row.stages].filter(Boolean) as Tag[],
    // Also on its own, because the edit form needs the one field it may
    // change rather than a list it cannot take apart again.
    segment: row.segment,
    owner: row.ownerName ?? "Unassigned",
    ownerId: row.ownerId,
    ownerAvatar: row.ownerAvatar,
    ownerEmail: row.ownerEmail,
    openDeals: row.openDeals,
    // Minor units are the storage unit; this screen formats whole currency.
    pipelineValue: row.pipelineValueMinor / 100,
    winProbability: row.winProbability,
    trend: row.trend,
    lastInteraction: {
      date: row.lastActivityAt?.toISOString().slice(0, 10) ?? "",
      label: row.lastActivityKind
        ? row.lastActivityKind[0]!.toUpperCase() + row.lastActivityKind.slice(1)
        : "No activity",
    },
    // Null, not a sentinel. See `activityDays` in data/companies.ts: the
    // 9999 that used to stand in here made every untouched account fail the
    // default "last 90 days" filter and vanish from the table.
    activityDays: row.daysSinceActivity,
    ...(row.logoUrl ? { logo: row.logoUrl } : {}),
  };
}
