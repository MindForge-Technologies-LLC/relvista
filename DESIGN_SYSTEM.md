# Application UI conventions

Companies and Deals are the reference implementations. Extend their shared
components rather than creating a second visual system for a feature.

| Purpose | Reuse |
| --- | --- |
| Action or action link | `components/_ui/button.tsx` (`href` renders a link) |
| Label, required marker, hint, validation error | `components/_ui/field.tsx` |
| Text, email, date and numeric input | `components/_ui/input.tsx` |
| Interactive form or workspace dropdown | `components/_ui/select.tsx` |
| List/board filter | Companies' `FilterMenu` from `components/_common/filter-menu.tsx`; `UrlFilters` wires URL updates |
| Mobile filters | `MobileFilterSheet`, extracted from Companies; fields use shared `Select` |
| Multiline input | `Textarea` from `components/_ui/control.tsx` |
| Boolean input | `components/_ui/checkbox.tsx` |
| Data table | `Table`, `TableHeader`, `TableBody`, `TableRow`, `TableHead`, `TableCell` |
| Board | Layout, header, columns, cards and metadata in `components/_common/board/` |
| Modal or side panel | Existing `Dialog` / `Sheet` primitives |
| Form and detail sections | Companies' `FormSection` / `DetailSection` |
| Page heading | `components/_common/page-header.tsx`; reports also export `ReportHeader` |
| Counts, status labels, people | Existing `CountBadge`, `Tag`, `Avatar` |
| Proportion bar | `SegmentBar` from `components/_common/segment-bar.tsx`; `size="compact"` is the inline variant |

`Input`, `SelectTrigger` and `Textarea` share `controlClass`.
Change the shared tokens there rather than applying a local border, radius,
background, padding or focus style. Use semantic theme tokens (`bg-card`,
`text-subtle`, `border-border`, `text-danger`) so light and dark themes agree.
Keep numeric alignment and overflow widths specific to the table's data.

Never write a hardcoded alpha such as `bg-white/6` or `border-white/4`. The
default theme is dark, so a white tint looks right while you are writing it and
disappears on `[data-theme="light"]`, which is how seventeen of them reached
main before being converted. Use `bg-secondary`, `bg-muted`, `border-border`,
`border-line-strong` or `var(--hover-surface)`; add a token if none of them
describes what you mean. A modal scrim is the one exception, because `black/60`
is correct in both themes.

When a component is given the same local overrides at three or four call sites,
the overrides belong in the component as a named variant. `SegmentBar`'s
`size="compact"` is there because four screens had each spelled out the same
three classes, which is four places to change and four chances to drift.

Pair `Field.htmlFor` with the input or `SelectTrigger` ID. Use `useId` when a
form can appear more than once. Pass `disabled` to Radix `Select` explicitly:
its menu is portaled and should not rely solely on an outer native fieldset.
Use a named option for empty selections; Radix reserves the empty string.
Convert numeric database IDs to strings for Select and back at the form boundary.

List filters use the same compact `FilterMenu` as Companies and update the URL
immediately with `router.replace`, preserving scroll. `UrlFilters` handles query
parameters, pending controls, dependent filters and pagination resets. On small
screens it uses the Companies mobile filter sheet. Form fields use Radix
`Select`. Do not substitute native dropdowns or form-size selects for filter menus.
Hidden file inputs remain native for browser upload behavior. The shared board
title and existing score-rating dots keep specialized accessible button behavior.

ESLint rejects raw selects, textareas, tables, ordinary inputs and action buttons
outside the primitives. Specialized controls must explain any local exception.
This checks component use; it does not replace browser checks for keyboard
navigation, open menus/dialogs, small viewports, and both themes.

The public landing page composes these same Button, Tag, Tabs, Dialog and board
primitives. Its CSS module owns marketing typography, spacing, decorative
illustrations and responsive composition; it does not override the app palette.
Product previews use explicitly fictional data and local state. Scroll effects
progressively enhance visible server-rendered content and honor reduced motion.
