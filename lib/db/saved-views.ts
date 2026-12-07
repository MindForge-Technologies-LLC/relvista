import "server-only";
import { withOrg } from "./client";
import { billingWriteError } from "./billing";

/**
 * Saved views and favorites — from the Twenty CRM comparison.
 *
 * A saved view is a named query string for one list page (migration 0055
 * explains why the query rather than a parsed filter). Workspace views are
 * shared; private views are visible only to their creator, enforced by the
 * row policy. Favorites are a person's own sidebar shortcuts to records and
 * views.
 */

export const VIEW_PATHS = [
  "/companies",
  "/contacts",
  "/opportunities",
  "/tasks",
  "/leads",
  "/activities",
] as const;
export type ViewPath = (typeof VIEW_PATHS)[number];
export type ViewVisibility = "workspace" | "private";

export type SavedView = {
  id: number;
  path: ViewPath;
  name: string;
  query: string;
  visibility: ViewVisibility;
  mine: boolean;
  revision: number;
};

export function isViewPath(value: unknown): value is ViewPath {
  return (
    typeof value === "string" &&
    (VIEW_PATHS as readonly string[]).includes(value)
  );
}

/**
 * The part of a list URL worth saving: every filter, sort and search
 * parameter, but never the page number — a view that reopens on page 4 of
 * last week's results is not a view, it is a bookmark that drifts.
 */
export function normaliseViewQuery(input: string): string | null {
  const raw = input.replace(/^\?/, "");
  if (raw.length > 2000) return null;
  const params = new URLSearchParams(raw);
  params.delete("page");
  params.delete("view");
  const entries = [...params.entries()].filter(([, v]) => v !== "");
  entries.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  const query = new URLSearchParams(entries).toString();
  return query.length <= 2000 ? query : null;
}

export async function listViews(
  org: number,
  user: number,
  path?: ViewPath,
): Promise<SavedView[]> {
  return withOrg(
    org,
    async (tx) =>
      (
        await tx.query<{
          id: string;
          path: ViewPath;
          name: string;
          query: string;
          visibility: ViewVisibility;
          created_by: string;
          revision: number;
        }>(
          `SELECT id, path, name, query, visibility, created_by, revision
             FROM saved_views
            WHERE deleted_at IS NULL AND ($1::text IS NULL OR path = $1)
            ORDER BY path, lower(name), id`,
          [path ?? null],
        )
      ).rows.map((r) => ({
        id: Number(r.id),
        path: r.path,
        name: r.name,
        query: r.query,
        visibility: r.visibility,
        mine: Number(r.created_by) === user,
        revision: r.revision,
      })),
    user,
  );
}

type Role = "owner" | "admin" | "member" | "viewer";
type Result = { ok: true; id: number } | { ok: false; error: string };

export async function saveView(
  org: number,
  user: number,
  role: Role,
  input: { path: unknown; name: unknown; query: unknown; visibility: unknown },
): Promise<Result> {
  if (role === "viewer")
    return { ok: false, error: "Viewers cannot save views." };
  const blocked = await billingWriteError(org);
  if (blocked) return { ok: false, error: blocked };
  if (!isViewPath(input.path)) return { ok: false, error: "Unknown list." };
  const name = typeof input.name === "string" ? input.name.trim() : "";
  if (name.length < 1 || name.length > 80)
    return { ok: false, error: "Give the view a name of up to 80 characters." };
  const query =
    typeof input.query === "string" ? normaliseViewQuery(input.query) : null;
  if (query === null)
    return { ok: false, error: "That view is too long to save." };
  const visibility = input.visibility === "private" ? "private" : "workspace";
  return withOrg(
    org,
    async (tx) => {
      const { rows } = await tx.query<{ id: string }>(
        `INSERT INTO saved_views (org_id, path, name, query, visibility, created_by)
         VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
        [org, input.path, name, query, visibility, user],
      );
      return { ok: true as const, id: Number(rows[0]!.id) };
    },
    user,
  );
}

/**
 * Change a view's filters, name or visibility, or archive it.
 *
 * A private view is only ever its creator's (the policy will not show it to
 * anyone else). A workspace view can be changed by its creator or by an owner
 * or admin, who curate what the whole team sees.
 */
export async function updateView(
  org: number,
  user: number,
  role: Role,
  id: number,
  revision: number,
  change:
    | { kind: "query"; query: string }
    | { kind: "rename"; name: string }
    | { kind: "visibility"; visibility: ViewVisibility }
    | { kind: "archive" },
): Promise<Result> {
  if (role === "viewer")
    return { ok: false, error: "Viewers cannot change views." };
  const blocked = await billingWriteError(org);
  if (blocked) return { ok: false, error: blocked };
  return withOrg(
    org,
    async (tx) => {
      const view = (
        await tx.query<{
          created_by: string;
          revision: number;
          visibility: string;
        }>(
          "SELECT created_by, revision, visibility FROM saved_views WHERE id = $1 AND deleted_at IS NULL FOR UPDATE",
          [id],
        )
      ).rows[0];
      if (!view) return { ok: false as const, error: "That view is gone." };
      const mine = Number(view.created_by) === user;
      if (!mine && !(role === "owner" || role === "admin"))
        return {
          ok: false as const,
          error: "Only its creator, an owner or an admin can change this view.",
        };
      if (view.revision !== revision)
        return {
          ok: false as const,
          error: "Someone changed this view. Reload and try again.",
        };
      if (
        change.kind === "visibility" &&
        change.visibility === "private" &&
        !mine
      )
        return {
          ok: false as const,
          error: "Only the creator can make a view private.",
        };
      let sql: string;
      let value: string | null = null;
      switch (change.kind) {
        case "query": {
          value = normaliseViewQuery(change.query);
          if (value === null)
            return {
              ok: false as const,
              error: "That view is too long to save.",
            };
          sql =
            "UPDATE saved_views SET query = $2, updated_at = now() WHERE id = $1";
          break;
        }
        case "rename": {
          value = change.name.trim();
          if (value.length < 1 || value.length > 80)
            return {
              ok: false as const,
              error: "Give the view a name of up to 80 characters.",
            };
          sql =
            "UPDATE saved_views SET name = $2, updated_at = now() WHERE id = $1";
          break;
        }
        case "visibility":
          value = change.visibility;
          sql =
            "UPDATE saved_views SET visibility = $2, updated_at = now() WHERE id = $1";
          break;
        case "archive":
          sql =
            "UPDATE saved_views SET deleted_at = now(), updated_at = now() WHERE id = $1";
          break;
      }
      await tx.query(sql, value === null ? [id] : [id, value]);
      if (change.kind === "archive")
        await tx.query(
          "UPDATE favorites SET deleted_at = now() WHERE kind = 'view' AND target_id = $1 AND deleted_at IS NULL",
          [id],
        );
      return { ok: true as const, id };
    },
    user,
  );
}

/* ---------------------------------------------------------------------------
 * Favorites
 * ------------------------------------------------------------------------ */

export type FavoriteKind = "company" | "contact" | "deal" | "task" | "view";
export type Favorite = {
  kind: FavoriteKind;
  targetId: number;
  label: string;
  href: string;
};

const FAVORITE_KINDS: readonly FavoriteKind[] = [
  "company",
  "contact",
  "deal",
  "task",
  "view",
];

export function isFavoriteKind(value: unknown): value is FavoriteKind {
  return (
    typeof value === "string" &&
    (FAVORITE_KINDS as readonly string[]).includes(value)
  );
}

/**
 * The person's favorites with their current names and links. A favorite
 * whose record has since been archived drops out of the list rather than
 * linking to a page that says it is gone.
 */
export async function listFavorites(
  org: number,
  user: number,
): Promise<Favorite[]> {
  return withOrg(
    org,
    async (tx) =>
      (
        await tx.query<{
          kind: FavoriteKind;
          target_id: string;
          label: string;
          href: string;
        }>(
          `SELECT f.kind, f.target_id, x.label, x.href
             FROM favorites f
             CROSS JOIN LATERAL (
               SELECT c.name AS label, '/companies?company=' || c.id AS href
                 FROM companies c WHERE f.kind = 'company' AND c.id = f.target_id AND c.deleted_at IS NULL
               UNION ALL
               SELECT p.name, '/contacts/' || p.id
                 FROM contacts p WHERE f.kind = 'contact' AND p.id = f.target_id AND p.deleted_at IS NULL
               UNION ALL
               SELECT d.name, '/deals/' || d.id
                 FROM deals d WHERE f.kind = 'deal' AND d.id = f.target_id AND d.deleted_at IS NULL
               UNION ALL
               SELECT t.title, '/tasks/' || t.id
                 FROM tasks t WHERE f.kind = 'task' AND t.id = f.target_id AND t.deleted_at IS NULL
               UNION ALL
               SELECT v.name, v.path || CASE WHEN v.query = '' THEN '?view=' || v.id ELSE '?' || v.query || '&view=' || v.id END
                 FROM saved_views v WHERE f.kind = 'view' AND v.id = f.target_id AND v.deleted_at IS NULL
             ) x
            WHERE f.deleted_at IS NULL
            ORDER BY f.created_at, f.id`,
        )
      ).rows.map((r) => ({
        kind: r.kind,
        targetId: Number(r.target_id),
        label: r.label,
        href: r.href,
      })),
    user,
  );
}

export async function isFavorite(
  org: number,
  user: number,
  kind: FavoriteKind,
  targetId: number,
): Promise<boolean> {
  return withOrg(
    org,
    async (tx) =>
      Boolean(
        (
          await tx.query(
            "SELECT 1 FROM favorites WHERE kind = $1 AND target_id = $2 AND deleted_at IS NULL",
            [kind, targetId],
          )
        ).rowCount,
      ),
    user,
  );
}

/**
 * Pin or unpin. Favorites are personal and are not workspace data, so they
 * stay available in a read-only workspace and to viewers.
 */
export async function setFavorite(
  org: number,
  user: number,
  kind: FavoriteKind,
  targetId: number,
  on: boolean,
): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!isFavoriteKind(kind) || !Number.isSafeInteger(targetId) || targetId <= 0)
    return { ok: false, error: "Unknown favorite." };
  const table = {
    company: "companies",
    contact: "contacts",
    deal: "deals",
    task: "tasks",
    view: "saved_views",
  }[kind];
  return withOrg(
    org,
    async (tx) => {
      if (!on) {
        await tx.query(
          "UPDATE favorites SET deleted_at = now() WHERE kind = $1 AND target_id = $2 AND deleted_at IS NULL",
          [kind, targetId],
        );
        return { ok: true as const };
      }
      // The target must be live and visible in this workspace — RLS hides
      // another workspace's row and another person's private view.
      const exists = await tx.query(
        `SELECT 1 FROM ${table} WHERE id = $1 AND deleted_at IS NULL`,
        [targetId],
      );
      if (!exists.rowCount)
        return { ok: false as const, error: "That record is unavailable." };
      await tx.query(
        `INSERT INTO favorites (org_id, user_id, kind, target_id) VALUES ($1, $2, $3, $4)
         ON CONFLICT (org_id, user_id, kind, target_id) WHERE deleted_at IS NULL DO NOTHING`,
        [org, user, kind, targetId],
      );
      return { ok: true as const };
    },
    user,
  );
}
