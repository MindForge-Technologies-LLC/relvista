import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { NAV_FOOTER, NAV_SECTIONS } from "@/lib/navigation";

/**
 * Every sidebar destination has an icon.
 *
 * `sidebar-content.tsx` has always claimed this — "a destination with no
 * icon here is a build error rather than a blank space" — and it was not
 * true. The map was keyed on `string` and read as `ICONS[item.href]!`, so
 * adding `/reports/slipping` to the navigation without an icon compiled,
 * deployed, and rendered `<undefined />`. React threw "Element type is
 * invalid", and because the sidebar is on every signed-in screen, every
 * signed-in screen went down.
 *
 * The component no longer crashes without one — the icon is optional and a
 * missing one leaves a gap. This is the other half: the gap should never
 * ship either.
 *
 * ## Why this reads the file
 *
 * The map lives in a client component that imports a dozen SVGs, which the
 * test runner has no loader for. Reading the source is less elegant than
 * importing the object and more honest than not checking at all — and the
 * thing being checked is a fact about the source, not about a runtime.
 */
const SIDEBAR = join(
  process.cwd(),
  "components/_common/sidebar/sidebar-content.tsx",
);

function iconHrefs(): string[] {
  const source = readFileSync(SIDEBAR, "utf8");
  const map = source.slice(
    source.indexOf("const ICONS"),
    source.indexOf("};", source.indexOf("const ICONS")),
  );
  return [...map.matchAll(/"(\/[^"]*)":/g)].map((match) => match[1]!);
}

describe("the sidebar icon map", () => {
  it("covers every navigation destination", () => {
    const destinations = [
      ...NAV_SECTIONS.flatMap((section) => section.items),
      ...NAV_FOOTER,
    ].map((item) => item.href);

    const icons = new Set(iconHrefs());
    const missing = destinations.filter((href) => !icons.has(href));

    expect(
      missing,
      `These sidebar destinations have no icon in sidebar-content.tsx: ${missing.join(", ")}`,
    ).toEqual([]);
  });

  it("has no icons for destinations that no longer exist", () => {
    // The other direction, which is harmless at runtime but means somebody
    // removed a screen and left its icon behind.
    const destinations = new Set(
      [...NAV_SECTIONS.flatMap((section) => section.items), ...NAV_FOOTER].map(
        (item) => item.href,
      ),
    );

    const orphans = iconHrefs().filter((href) => !destinations.has(href));
    expect(orphans, `Icons for destinations that are gone: ${orphans.join(", ")}`).toEqual([]);
  });

  it("actually finds the map, so this test cannot pass vacuously", () => {
    // If the regex or the file layout ever drifts, the two checks above
    // would compare against an empty set and silently stop testing.
    expect(iconHrefs().length).toBeGreaterThan(5);
  });
});
