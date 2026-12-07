"use client";

import { useOptimistic, useTransition } from "react";
import Button from "@/components/_ui/button";
import { setFavoriteAction } from "@/app/actions/views";
import type { FavoriteKind } from "@/lib/db/saved-views";

/**
 * Pin a record to your sidebar. Personal, so it works for viewers and in a
 * read-only workspace too. Optimistic: the star changes at once and falls back
 * if the server refuses.
 */
export default function FavoriteButton({
  kind,
  id,
  on,
  label,
}: {
  kind: FavoriteKind;
  id: number;
  on: boolean;
  /** What is being pinned, for the accessible name: "Acme", "this deal"… */
  label: string;
}) {
  const [pending, start] = useTransition();
  const [starred, setStarred] = useOptimistic(on);
  return (
    <Button
      variant="secondary"
      size="sm"
      disabled={pending}
      aria-pressed={starred}
      aria-label={starred ? `Remove ${label} from favorites` : `Add ${label} to favorites`}
      onClick={() =>
        start(async () => {
          setStarred(!starred);
          await setFavoriteAction(kind, id, !starred);
        })
      }
    >
      <span aria-hidden>{starred ? "★" : "☆"}</span>
      {starred ? "Favorited" : "Favorite"}
    </Button>
  );
}
