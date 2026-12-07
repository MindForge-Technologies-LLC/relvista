import type { ReactNode } from "react";

/** The existing pipeline layout is the single layout for both kinds of board. */
export function BoardLayout({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  return (
    <section
      aria-label={label}
      className="flex min-h-0 min-w-0 flex-1 flex-col"
    >
      {children}
    </section>
  );
}
export function BoardHeader({
  title,
  summary,
  actions,
}: {
  title: string;
  summary: ReactNode;
  actions: ReactNode;
}) {
  return (
    <div className="border-border flex shrink-0 flex-wrap items-baseline gap-3 border-b px-4 py-3">
      <h2 className="caption-style font-medium">{title}</h2>
      <p className="text-subtle text-[12px] tabular-nums">{summary}</p>
      <div className="ml-auto flex items-center gap-2">{actions}</div>
    </div>
  );
}
export function BoardColumns({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-0 flex-1 gap-2 overflow-x-auto overflow-y-auto px-2 py-2">
      {children}
    </div>
  );
}
