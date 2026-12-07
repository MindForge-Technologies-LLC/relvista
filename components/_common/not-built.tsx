/**
 * A destination that exists but has nothing behind it yet.
 *
 * Used while the sidebar is being filled in. It is deliberately not a
 * decorative empty state: it says what the screen is for and what is missing,
 * because a page that implies a feature works is worse than one that admits
 * it does not.
 *
 * Every one of these is meant to be deleted, replaced by the real screen.
 */
export default function NotBuilt({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    <section className="flex min-h-0 flex-1 items-center justify-center px-6 py-12">
      <div className="max-w-md text-center">
        <h2 className="caption-style font-medium">{title}</h2>
        <p className="text-subtle mt-2 text-[13px] leading-relaxed">{children}</p>
      </div>
    </section>
  );
}
