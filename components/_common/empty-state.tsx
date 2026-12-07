import type { ReactNode } from "react";
import Button from "@/components/_ui/button";
import { cn } from "@/lib/utils";

/**
 * What a list shows when it has nothing in it.
 *
 * Every list used to answer an empty workspace with a sentence — "No
 * companies yet." — which is accurate and useless: it describes the absence
 * and leaves the person to work out what to do about it. `GO-LIVE.md` called
 * this out as the difference between a first run that goes somewhere and one
 * that does not, and it is the half of onboarding the activation checklist on
 * the review page cannot cover, because nobody lands there first.
 *
 * So an empty state here carries the action. The first one is the thing most
 * people should do; a second is allowed when there are genuinely two ways in
 * (add one by hand, or import a file), and no more than that, because three
 * buttons under a heading is a menu, not a suggestion.
 *
 * `filtered` is the other case and deliberately offers nothing to create:
 * when filters are what emptied the list, the fix is to clear them, and a
 * "create" button there would be an answer to a question nobody asked.
 */
export type EmptyAction = {
  label: string;
  /** A destination, for server-rendered lists. */
  href?: string;
  /** Or a handler, where creating is a dialog the list already owns. */
  onClick?: () => void;
  /** The first action is primary unless it says otherwise. */
  variant?: "primary" | "secondary";
};

export default function EmptyState({
  title,
  children,
  actions = [],
  className,
}: {
  title: string;
  children?: ReactNode;
  actions?: EmptyAction[];
  className?: string;
}) {
  return (
    <section
      className={cn(
        "flex min-h-0 flex-1 items-center justify-center px-6 py-12",
        className,
      )}
    >
      <div className="max-w-sm text-center">
        <h2 className="caption-style font-medium">{title}</h2>
        {children && (
          <p className="text-subtle mt-2 text-[13px] leading-relaxed">
            {children}
          </p>
        )}
        {actions.length > 0 && (
          <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
            {actions.slice(0, 2).map((action, index) => (
              <Button
                key={action.label}
                href={action.href}
                onClick={action.onClick}
                size="sm"
                variant={
                  action.variant ?? (index === 0 ? "primary" : "secondary")
                }
              >
                {action.label}
              </Button>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
