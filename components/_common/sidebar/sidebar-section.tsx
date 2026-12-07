import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

type SidebarSectionProps = {
  title?: string;
  /** A control belonging to the section as a whole, shown beside its title. */
  action?: ReactNode;
  children: ReactNode;
  className?: string;
};

export default function SidebarSection({
  title,
  action,
  children,
  className,
}: SidebarSectionProps) {
  return (
    <div className={cn("flex flex-col gap-1 p-4", className)}>
      {(title || action) && (
        <div className="flex min-h-5 items-center justify-between gap-2">
          {title && (
            <span className="eyebrow-style text-faint block font-medium">{title}</span>
          )}
          {action}
        </div>
      )}
      <ul className="flex flex-col">{children}</ul>
    </div>
  );
}
