"use client";

import type { ComponentType, SVGProps } from "react";
import { usePathname } from "next/navigation";
import Button from "@/components/_ui/button";
import CountBadge from "@/components/_ui/count-badge";
import { isCurrent } from "@/lib/navigation";
import { cn } from "@/lib/utils";

type SidebarNavItemProps = {
  /*
   * Optional, and rendered only when present.
   *
   * It used to be required and passed as `ICONS[href]!`, which is a lie the
   * compiler accepts: a destination with no entry in that map arrived here
   * as `undefined`, React was asked to render `<undefined />`, and the
   * whole sidebar threw — on every signed-in page, because the sidebar is
   * on all of them. A nav item added without an icon is a cosmetic gap.
   */
  icon?: ComponentType<SVGProps<SVGSVGElement>>;
  label: string;
  href: string;
  count?: number;
  tone?: "default" | "quiet";
  iconClassName?: string;
};

/**
 * One sidebar destination.
 *
 * It renders a link. Every one of these used to be a `<button>` with no
 * handler — sixteen controls that looked interactive, highlighted on hover,
 * and did nothing at all. "Active" was a prop somebody passed to Companies by
 * hand; it is now derived from the current route, so it cannot be wrong.
 */
export default function SidebarNavItem({
  icon: Icon,
  label,
  href,
  count,
  tone = "default",
  iconClassName,
}: SidebarNavItemProps) {
  const pathname = usePathname();
  const active = isCurrent(pathname, href);

  return (
    <li>
      <Button
        variant="nav"
        size="md"
        href={href}
        data-active={active}
        aria-current={active ? "page" : undefined}
        className={cn(
          "group h-8 gap-2 py-0",
          tone === "quiet" && "text-subtle",
        )}
      >
        {Icon ? (
          <Icon
            aria-hidden
            className={cn(
              "text-subtle ease-power3-out group-hover:text-icon group-data-[active=true]:text-icon size-4 shrink-0 transition-colors duration-150",
              iconClassName,
            )}
          />
        ) : (
          // Keeps the label aligned with its neighbours.
          <span aria-hidden className="size-4 shrink-0" />
        )}
        <span className="min-w-0 flex-1 truncate text-left">{label}</span>
        {count !== undefined && <CountBadge>{count}</CountBadge>}
      </Button>
    </li>
  );
}
