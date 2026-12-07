import { Suspense } from "react";
import SavedViews from "./saved-views";
import { requireContext } from "@/lib/auth/context";
import { billingFor } from "@/lib/db/billing";
import { listFavorites, listViews, type ViewPath } from "@/lib/db/saved-views";

/**
 * The saved-views menu for one list page, with its data. A server component
 * so each list adds one line rather than three queries and a role check.
 */
export default async function ViewsControl({
  path,
  allLabel,
}: {
  path: ViewPath;
  allLabel: string;
}) {
  const context = await requireContext();
  if (!context) return null;
  const [views, favorites, billing] = await Promise.all([
    listViews(context.org.id, context.user.id, path),
    listFavorites(context.org.id, context.user.id),
    billingFor(context.org.id),
  ]);
  const canEdit = context.org.role !== "viewer" && billing.writable;
  return (
    // useSearchParams needs a boundary; the menu is never worth blocking the list.
    <Suspense fallback={null}>
      <SavedViews
        path={path}
        views={views}
        favoriteViewIds={favorites.filter((f) => f.kind === "view").map((f) => f.targetId)}
        canEdit={canEdit}
        canCurate={context.org.role === "owner" || context.org.role === "admin"}
        allLabel={allLabel}
      />
    </Suspense>
  );
}
