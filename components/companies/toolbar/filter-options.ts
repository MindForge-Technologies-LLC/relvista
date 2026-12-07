import { ACTIVITY_WINDOWS, SEGMENTS, SORT_OPTIONS } from "@/data/companies";
import { ANY_ACTIVITY } from "@/lib/companies";
import type { FilterOption } from "@/components/_common/filter-menu";
import { ALL_OWNERS, ANY_STAGE, UNASSIGNED_OWNER } from "@/lib/companies";
import type { Member } from "@/lib/db/org";

/**
 * The options in the toolbar's filters.
 *
 * Owners and stages are built from rows, which is why they are functions
 * rather than the module constants they used to be.
 *
 * `OWNER_OPTIONS` listed nineteen names out of a fixture file — people the
 * workspace had never heard of, so every one of them filtered the table to
 * nothing. `STAGE_OPTIONS` was worse, because it looked plausible: eleven
 * tags like "New Logo" and "Land & Expand", while the stages a workspace
 * actually gets are Discovery, Qualified, Demo, Proposal and Negotiation.
 * Not one of the eleven could match a row, so the Stage menu was a control
 * whose every setting emptied the table.
 *
 * Segments stay hardcoded, and that is right: they are a closed vocabulary
 * the server validates writes against, not rows somebody can add to.
 */
export type OwnerOption = FilterOption & { avatar?: string | null };

export function ownerOptions(members: Member[]): OwnerOption[] {
  return [
    { value: ALL_OWNERS, label: "All Owners" },
    /*
     * Keyed on the id, labelled with the name. The old options used the name
     * as the value too, which merged two colleagues who share one and made
     * "Unassigned" indistinguishable from a person called that.
     */
    ...members.map((member) => ({
      value: String(member.id),
      label: member.name,
      avatar: member.avatarUrl,
    })),
    { value: UNASSIGNED_OWNER, label: "Unassigned" },
  ];
}

export function stageOptions(stageNames: string[]): FilterOption[] {
  // Deduplicated: a workspace with two pipelines has two "Discovery" stages,
  // and the filter matches on the name the row carries.
  const unique = [...new Set(stageNames)];

  return [
    { value: ANY_STAGE, label: "Any" },
    ...SEGMENTS.map((segment) => ({ value: segment, label: segment })),
    ...unique.map((name) => ({ value: name, label: name })),
  ];
}

/*
 * "Any time" first, and selected by default. Without it the narrowest
 * window on offer was still a filter nobody had asked for.
 */
export const ACTIVITY_OPTIONS: FilterOption[] = [
  { value: String(ANY_ACTIVITY), label: "Any time" },
  ...ACTIVITY_WINDOWS.map((days) => ({
    value: String(days),
    label: `${days} Days`,
  })),
];

export const SORT_MENU_OPTIONS: FilterOption[] = SORT_OPTIONS.map((option) => ({
  value: option.value,
  label: option.label,
}));
