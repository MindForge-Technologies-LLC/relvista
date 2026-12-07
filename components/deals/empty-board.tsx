/**
 * Shown when the organisation has no pipeline at all.
 *
 * Distinct from a pipeline whose columns are empty, which is the ordinary
 * state of a new account and renders as the board with nothing in it. This
 * one means the stages themselves are missing, which should not happen —
 * sign-up seeds them and migration 0007 repaired the accounts created while
 * that was broken. It exists so the impossible case is a message rather than
 * a crash.
 */
export default function EmptyBoard() {
  return (
    <section className="flex min-h-0 flex-1 items-center justify-center px-6 py-12">
      <div className="max-w-sm text-center">
        <h2 className="caption-style font-medium">No pipeline yet</h2>
        <p className="text-subtle mt-2 text-[13px] leading-relaxed">
          This workspace has no pipeline stages, so there is nowhere to put a
          deal. Running the database migrations creates the default seven-stage
          pipeline.
        </p>
      </div>
    </section>
  );
}
