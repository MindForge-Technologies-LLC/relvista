import type { ReactNode } from "react";
/** Shared page heading, extracted from the existing reports and team typography. */
export default function PageHeader({
  title,
  description,
}: {
  title: ReactNode;
  description?: string;
}) {
  return (
    <header>
      <h2 className="text-[18px] font-medium tracking-[-0.01em]">{title}</h2>
      {description && (
        <p className="text-subtle mt-2 max-w-2xl text-[13px] leading-relaxed">
          {description}
        </p>
      )}
    </header>
  );
}
