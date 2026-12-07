"use client";

import { useId, useState, useTransition } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import Button from "@/components/_ui/button";
import Field from "@/components/_ui/field";
import { Input } from "@/components/_ui/input";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/_ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/_ui/dropdown-menu";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/_ui/select";
import {
  saveViewAction,
  setFavoriteAction,
  updateViewAction,
} from "@/app/actions/views";
import type { SavedView, ViewPath, ViewVisibility } from "@/lib/db/saved-views";

/**
 * The view menu above a list — Twenty's "views", built on the URL filters
 * every list here already has.
 *
 * Choosing a view navigates to the list with its saved query plus `view=<id>`,
 * so the address bar still says exactly what is shown and a view can be sent
 * as a link. Changing a filter afterwards keeps `view` in the URL, which is
 * how the menu knows to offer "Update view" for the one you started from.
 */

function currentQuery(params: URLSearchParams) {
  const next = new URLSearchParams(params.toString());
  next.delete("page");
  next.delete("view");
  const entries = [...next.entries()].filter(([, v]) => v !== "");
  entries.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return new URLSearchParams(entries).toString();
}

export default function SavedViews({
  path,
  views,
  favoriteViewIds,
  canEdit,
  canCurate,
  allLabel,
}: {
  path: ViewPath;
  views: SavedView[];
  favoriteViewIds: number[];
  /** Members and above, in a writable workspace. */
  canEdit: boolean;
  /** Owners and admins may change anyone's workspace view. */
  canCurate: boolean;
  /** "All companies", "All contacts"… */
  allLabel: string;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const prefix = useId();
  const [pending, start] = useTransition();
  const [error, setError] = useState("");
  const [dialog, setDialog] = useState<null | "save" | "rename">(null);
  const [name, setName] = useState("");
  const [visibility, setVisibility] = useState<ViewVisibility>("workspace");

  const activeId = Number(params.get("view")) || null;
  const active = views.find((v) => v.id === activeId) ?? null;
  const query = currentQuery(params);
  const changed = active !== null && active.query !== query;
  const canChange = active !== null && canEdit && (active.mine || canCurate);
  const starred = active !== null && favoriteViewIds.includes(active.id);

  function open(view: SavedView | null) {
    if (!view) return router.push(pathname);
    router.push(`${path}?${view.query ? `${view.query}&` : ""}view=${view.id}`);
  }

  function run(
    task: () => Promise<{ ok: boolean; error?: string; id?: number }>,
    then?: (id?: number) => void,
  ) {
    setError("");
    start(async () => {
      try {
        const result = await task();
        if (!result.ok) setError(result.error ?? "Could not save the view.");
        else {
          setDialog(null);
          then?.(result.id);
        }
      } catch {
        setError("Request interrupted. Reload before retrying.");
      }
    });
  }

  const shared = views.filter((v) => v.visibility === "workspace");
  const mine = views.filter((v) => v.visibility === "private");

  return (
    <div className="flex flex-wrap items-center gap-2">
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="secondary" size="sm" aria-label="Choose a view">
            <span className="text-subtle">View:</span>
            <span className="max-w-[220px] truncate">
              {active ? active.name : allLabel}
            </span>
            {changed && (
              <span
                className="text-subtle"
                title="Filters changed since this view was saved"
              >
                · edited
              </span>
            )}
            <span aria-hidden className="text-subtle">
              ▾
            </span>
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="min-w-[240px]">
          <DropdownMenuItem onSelect={() => open(null)}>
            {allLabel}
          </DropdownMenuItem>
          {shared.length > 0 && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuLabel>Workspace views</DropdownMenuLabel>
              {shared.map((v) => (
                <DropdownMenuItem key={v.id} onSelect={() => open(v)}>
                  {v.name}
                </DropdownMenuItem>
              ))}
            </>
          )}
          {mine.length > 0 && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuLabel>Only you</DropdownMenuLabel>
              {mine.map((v) => (
                <DropdownMenuItem key={v.id} onSelect={() => open(v)}>
                  {v.name}
                </DropdownMenuItem>
              ))}
            </>
          )}
          {canEdit && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem
                onSelect={() => {
                  setName("");
                  setVisibility("workspace");
                  setDialog("save");
                }}
              >
                Save as new view…
              </DropdownMenuItem>
            </>
          )}
          {active && canChange && (
            <>
              {changed && (
                <DropdownMenuItem
                  onSelect={() =>
                    run(() =>
                      updateViewAction(active.id, active.revision, {
                        kind: "query",
                        query,
                      }),
                    )
                  }
                >
                  Update “{active.name}” with these filters
                </DropdownMenuItem>
              )}
              <DropdownMenuItem
                onSelect={() => {
                  setName(active.name);
                  setDialog("rename");
                }}
              >
                Rename view…
              </DropdownMenuItem>
              {active.mine && (
                <DropdownMenuItem
                  onSelect={() =>
                    run(() =>
                      updateViewAction(active.id, active.revision, {
                        kind: "visibility",
                        visibility:
                          active.visibility === "workspace"
                            ? "private"
                            : "workspace",
                      }),
                    )
                  }
                >
                  {active.visibility === "workspace"
                    ? "Make private"
                    : "Share with the workspace"}
                </DropdownMenuItem>
              )}
              <DropdownMenuItem
                onSelect={() =>
                  run(
                    () =>
                      updateViewAction(active.id, active.revision, {
                        kind: "archive",
                      }),
                    () => router.push(pathname),
                  )
                }
              >
                Delete view
              </DropdownMenuItem>
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>

      {active && (
        <Button
          variant="ghost"
          size="icon"
          disabled={pending}
          aria-pressed={starred}
          aria-label={
            starred ? "Remove view from favorites" : "Add view to favorites"
          }
          title={starred ? "Remove from favorites" : "Add to favorites"}
          onClick={() =>
            run(() => setFavoriteAction("view", active.id, !starred))
          }
        >
          <span
            aria-hidden
            className={starred ? "text-foreground" : "text-subtle"}
          >
            {starred ? "★" : "☆"}
          </span>
        </Button>
      )}

      {error && (
        <p role="alert" className="text-danger text-[13px]">
          {error}
        </p>
      )}

      <Dialog
        open={dialog !== null}
        onOpenChange={(v) => !pending && !v && setDialog(null)}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {dialog === "rename" ? "Rename view" : "Save view"}
            </DialogTitle>
            <DialogDescription>
              {dialog === "rename"
                ? "The filters stay as they are."
                : "Saves the current filters, sort and search for this list."}
            </DialogDescription>
          </DialogHeader>
          <form
            className="flex flex-col"
            onSubmit={(e) => {
              e.preventDefault();
              if (dialog === "rename" && active)
                run(() =>
                  updateViewAction(active.id, active.revision, {
                    kind: "rename",
                    name,
                  }),
                );
              else
                run(
                  () => saveViewAction({ path, name, query, visibility }),
                  (id) =>
                    id &&
                    router.push(
                      `${path}?${query ? `${query}&` : ""}view=${id}`,
                    ),
                );
            }}
          >
            <fieldset disabled={pending} className="space-y-3 px-6 py-5">
              <Field label="Name" htmlFor={`${prefix}-name`}>
                <Input
                  id={`${prefix}-name`}
                  value={name}
                  maxLength={80}
                  required
                  autoFocus
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g. My open deals this quarter"
                />
              </Field>
              {dialog === "save" && (
                <Field label="Who can see it" htmlFor={`${prefix}-visibility`}>
                  <Select
                    value={visibility}
                    onValueChange={(v) => setVisibility(v as ViewVisibility)}
                  >
                    <SelectTrigger id={`${prefix}-visibility`}>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="workspace">
                        Everyone in the workspace
                      </SelectItem>
                      <SelectItem value="private">Only me</SelectItem>
                    </SelectContent>
                  </Select>
                </Field>
              )}
            </fieldset>
            <DialogFooter>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => setDialog(null)}
              >
                Cancel
              </Button>
              <Button
                type="submit"
                variant="primary"
                size="sm"
                disabled={pending || !name.trim()}
              >
                {dialog === "rename" ? "Rename" : "Save view"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
