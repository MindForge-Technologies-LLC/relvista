import { formatMoney } from "@/lib/companies";

/**
 * The bits every report shares: a heading, a row of figures, and a table.
 *
 * Kept deliberately plain. A report is read and acted on, not operated —
 * there is nothing to click here, so there is no interactivity to build and
 * these stay server components.
 */
export function money(minor: number) {
  return `$${formatMoney(Math.round(minor / 100))}`;
}

export { default as ReportHeader } from "@/components/_common/page-header";

export function Figures({
  figures,
}: {
  figures: { value: string; label: string }[];
}) {
  return (
    <div className="border-border bg-border grid grid-cols-2 gap-px overflow-hidden rounded-lg border sm:grid-cols-4">
      {figures.map((figure) => (
        <div key={figure.label} className="bg-card p-4">
          <div className="text-foreground text-[20px] tabular-nums">
            {figure.value}
          </div>
          <div className="text-subtle mt-1 text-[12px]">{figure.label}</div>
        </div>
      ))}
    </div>
  );
}

export function Empty({ children }: { children: React.ReactNode }) {
  return (
    <p className="border-border text-subtle rounded-lg border border-dashed px-6 py-12 text-center text-[13px]">
      {children}
    </p>
  );
}
