import "server-only";
import type { Provider, RemoteItem } from "./providers";
type Stream = {
  generation: string;
  full: boolean;
  cursor?: string;
  anchor?: string;
  pending?: string[];
  nextAnchor?: string;
  end?: string;
};
export type SyncState = { mail?: Stream; calendar?: Stream };
export type DeltaResult = {
  items: RemoteItem[];
  removed: { kind: "email" | "meeting"; externalId: string }[];
  state: SyncState;
  sweep: { kind: "email" | "meeting"; generation: string }[];
  mailCursor: null;
  calendarCursor: null;
};
class CursorError extends Error {
  constructor(public status: number) {
    super("Mailbox delta request failed");
  }
}
const calendar =
  "https://www.googleapis.com/calendar/v3/calendars/primary/events";
const graph = "https://graph.microsoft.com/v1.0/me";
function fresh(): Stream {
  return { generation: crypto.randomUUID(), full: true };
}
/** One bounded page per stream. Persist the returned cursor and changes in the
 * same transaction. Full-scan reconciliation is delayed until the final page. */
export async function fetchMailboxDelta(
  provider: Provider,
  token: string,
  previous: SyncState,
  signal = AbortSignal.timeout(45000),
): Promise<DeltaResult> {
  const state = structuredClone(previous),
    items: RemoteItem[] = [],
    removed: DeltaResult["removed"] = [],
    sweep: DeltaResult["sweep"] = [];
  const get = async <T>(url: string): Promise<T> => {
    const u = new URL(url);
    const hosts =
      provider === "google"
        ? ["www.googleapis.com"]
        : ["graph.microsoft.com"];
    if (
      u.protocol !== "https:" ||
      u.username ||
      u.password ||
      u.port ||
      !hosts.includes(u.hostname)
    )
      throw Error("Unexpected provider cursor");
    const r = await fetch(url, {
      headers: {
        Authorization: `Bearer ${token}`,
        Prefer: 'outlook.timezone="UTC", odata.maxpagesize=25',
      },
      redirect: "error",
      signal: AbortSignal.any([signal, AbortSignal.timeout(15000)]),
    });
    if (!r.ok) throw new CursorError(r.status);
    return (await r.json()) as T;
  };
  const done = (s: Stream, kind: "email" | "meeting") => {
    if (s.full) sweep.push({ kind, generation: s.generation });
    s.full = false;
  };
  for (const key of ["mail", "calendar"] as const) {
    const kind = key === "mail" ? "email" : "meeting";
    let s = state[key] ?? fresh();
    // Graph view cursors encode a fixed time window. Start a new snapshot before
    // the horizon expires, preserving the old preview until all pages arrive.
    if (
      provider === "microsoft" &&
      key === "calendar" &&
      s.end &&
      Date.parse(s.end) < Date.now() + 30 * 86400000
    )
      s = fresh();
    state[key] = s;
    try {
      if (provider === "google" && key === "mail") {
        // Gmail inbox reading was removed with the gmail.metadata scope (see
        // providerConfig). Drop any stream left by an earlier connection so a
        // token without that scope never calls the Gmail API.
        delete state.mail;
        continue;
      } else if (provider === "google") {
        const u = new URL(calendar);
        u.searchParams.set("maxResults", "25");
        u.searchParams.set("showDeleted", "true");
        if (s.cursor) u.searchParams.set("pageToken", s.cursor);
        if (!s.full && s.anchor) u.searchParams.set("syncToken", s.anchor);
        const page = await get<{
          items?: {
            id: string;
            status?: string;
            summary?: string;
            etag?: string;
            organizer?: { email?: string };
            start?: { dateTime?: string; date?: string };
            end?: { dateTime?: string; date?: string };
          }[];
          nextPageToken?: string;
          nextSyncToken?: string;
        }>(u.href);
        for (const e of page.items ?? []) {
          if (e.status === "cancelled") {
            removed.push({ kind, externalId: e.id });
            continue;
          }
          if (e.start)
            items.push({
              kind,
              externalId: e.id,
              subject: e.summary ?? "Meeting",
              sender: e.organizer?.email ?? "",
              occurredAt: e.start.dateTime ?? `${e.start.date}T00:00:00Z`,
              endsAt:
                e.end?.dateTime ??
                (e.end?.date ? `${e.end.date}T00:00:00Z` : undefined),
              etag: e.etag,
            });
        }
        s.cursor = page.nextPageToken;
        if (!s.cursor) {
          if (!page.nextSyncToken) throw Error("Missing calendar sync token");
          s.anchor = page.nextSyncToken;
          done(s, kind);
        }
      } else {
        let url = s.cursor ?? s.anchor;
        if (!url) {
          if (key === "mail")
            url = `${graph}/mailFolders/inbox/messages/delta?$select=id,subject,from,receivedDateTime`;
          else {
            const u = new URL(`${graph}/calendarView/delta`);
            u.searchParams.set(
              "startDateTime",
              new Date(Date.now() - 30 * 86400000).toISOString(),
            );
            s.end = new Date(Date.now() + 90 * 86400000).toISOString();
            u.searchParams.set("endDateTime", s.end);
            url = u.href;
          }
        }
        type Entry = {
          id: string;
          "@removed"?: unknown;
          "@odata.etag"?: string;
          subject?: string;
          from?: { emailAddress?: { address?: string } };
          organizer?: { emailAddress?: { address?: string } };
          receivedDateTime: string;
          start?: { dateTime: string };
          end?: { dateTime: string };
          isCancelled?: boolean;
        };
        const page = await get<{
          value: Entry[];
          "@odata.nextLink"?: string;
          "@odata.deltaLink"?: string;
        }>(url);
        const utc = (date: string) =>
          /[zZ]|[+-]\d\d:\d\d$/.test(date) ? date : `${date}Z`;
        for (const e of page.value) {
          if (e["@removed"] || e.isCancelled) {
            removed.push({ kind, externalId: e.id });
            continue;
          }
          items.push({
            kind,
            externalId: e.id,
            subject: e.subject ?? "",
            sender:
              (key === "mail" ? e.from : e.organizer)?.emailAddress?.address ??
              "",
            occurredAt:
              key === "mail" ? e.receivedDateTime : utc(e.start!.dateTime),
            endsAt: e.end ? utc(e.end.dateTime) : undefined,
            etag: e["@odata.etag"],
          });
        }
        s.cursor = page["@odata.nextLink"];
        if (!s.cursor) {
          if (!page["@odata.deltaLink"])
            throw Error("Missing Graph delta link");
          s.anchor = page["@odata.deltaLink"];
          done(s, kind);
        }
      }
    } catch (e) {
      if (
        e instanceof CursorError &&
        e.status === 410
      ) {
        state[key] = fresh();
        continue;
      }
      throw e;
    }
  }
  return {
    items,
    removed,
    state,
    sweep,
    mailCursor: null,
    calendarCursor: null,
  };
}
