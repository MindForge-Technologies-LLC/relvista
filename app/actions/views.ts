"use server";

import { refresh } from "next/cache";
import { requireContext } from "@/lib/auth/context";
import {
  isFavoriteKind,
  saveView,
  setFavorite,
  updateView,
  type FavoriteKind,
  type ViewVisibility,
} from "@/lib/db/saved-views";

/**
 * Saved views and favorites. Validation and permissions live in
 * lib/db/saved-views.ts; these only resolve who is asking and refresh the
 * page so the sidebar and the view menu show the change.
 */

type Result = { ok: true; id?: number } | { ok: false; error: string };

export async function saveViewAction(input: {
  path: unknown;
  name: unknown;
  query: unknown;
  visibility: unknown;
}): Promise<Result> {
  const context = await requireContext();
  if (!context) return { ok: false, error: "You are not signed in." };
  const result = await saveView(
    context.org.id,
    context.user.id,
    context.org.role,
    input,
  );
  if (result.ok) refresh();
  return result;
}

export async function updateViewAction(
  id: unknown,
  revision: unknown,
  change: unknown,
): Promise<Result> {
  const context = await requireContext();
  if (!context) return { ok: false, error: "You are not signed in." };
  if (
    typeof id !== "number" ||
    !Number.isSafeInteger(id) ||
    typeof revision !== "number" ||
    !Number.isSafeInteger(revision) ||
    !change ||
    typeof change !== "object"
  )
    return { ok: false, error: "Invalid view." };
  const c = change as Record<string, unknown>;
  let parsed: Parameters<typeof updateView>[5];
  if (c.kind === "query" && typeof c.query === "string")
    parsed = { kind: "query", query: c.query };
  else if (c.kind === "rename" && typeof c.name === "string")
    parsed = { kind: "rename", name: c.name };
  else if (
    c.kind === "visibility" &&
    (c.visibility === "workspace" || c.visibility === "private")
  )
    parsed = { kind: "visibility", visibility: c.visibility as ViewVisibility };
  else if (c.kind === "archive") parsed = { kind: "archive" };
  else return { ok: false, error: "Invalid change." };
  const result = await updateView(
    context.org.id,
    context.user.id,
    context.org.role,
    id,
    revision,
    parsed,
  );
  if (result.ok) refresh();
  return result;
}

export async function setFavoriteAction(
  kind: unknown,
  targetId: unknown,
  on: unknown,
): Promise<Result> {
  const context = await requireContext();
  if (!context) return { ok: false, error: "You are not signed in." };
  if (
    !isFavoriteKind(kind) ||
    typeof targetId !== "number" ||
    typeof on !== "boolean"
  )
    return { ok: false, error: "Invalid favorite." };
  const result = await setFavorite(
    context.org.id,
    context.user.id,
    kind as FavoriteKind,
    targetId,
    on,
  );
  if (result.ok) refresh();
  return result;
}
